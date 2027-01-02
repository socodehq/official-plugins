// The half of the Lounge that talks to the server. The page that draws the
// chat has no network and never gets the sign-in: it asks for named things
// here, and everything it asks for is checked again.

const SERVER = "https://chat.socode.dev";
const GITHUB = "https://github.com/login/device";
const LONG_RUN = 5 * 60_000;
const LEAVE_MS = 3000;
/** A panel message has to stay under 64 KiB, whatever its characters cost. */
const SLICE = 15_000;
const IMAGE_SLICE = 45_000;
const CACHE = 8 * 1024 * 1024;

// What the page may ask the server for, and which fields go along.
const ASKS = {
  agree: [], send: ["room", "text", "reply", "photos", "sure"], edit: ["message", "text", "sure"], delete: ["message"],
  react: ["message", "emoji", "on"], report: ["message", "reason"], history: ["room", "before"], people: [],
  reports: [], resolve: ["message", "keep"], mute: ["account", "reason"], ban: ["account", "wipe"], unban: ["account"], switch: ["name", "on"],
};
const isId = (v) => Number.isSafeInteger(v) && v > 0;
const isToken = (v) => typeof v === "string" && /^[\w-]{22,64}$/.test(v);
const fail = (code, message) => ({ error: { code, message } });

export default function activate(socode) {
  let token = null;
  let socket = null;
  let connecting = false;
  let wanted = false;
  let tries = 0;
  let retry = null;
  let generation = 0;
  let visible = false;
  let lastSeen = 0;
  let device = null;
  let snapshot = null;
  let options = { notify: true, share: false, shown: true };
  let blocked = [];
  let seen = {};
  let unreadMentions = 0;
  let suggested = true;
  let noticed = 0;
  let asks = 0;
  /** What the last large answer carried. Giving it back shows the server that we read it. */
  let got;
  const waits = new Map();
  const parcels = new Map();
  const images = new Map();
  const agents = new Map();
  let inFront = new Set();

  const store = (key, value) => socode.storage.set({ key, value }).catch(() => {});
  const tell = (message) => {
    if (visible) socode.panel.post({ view: "lounge", message }).catch(() => {});
  };

  const loaded = (async () => {
    const get = async (key) => (await socode.storage.get({ key })).value;
    options = { ...options, ...(await get("options")) };
    blocked = (await get("blocked")) ?? [];
    seen = (await get("seen")) ?? {};
    suggested = !!(await get("suggested"));
    token = (await socode.secrets.get({ name: "session" })).value ?? null;
    endSession();
    await refreshAgents();
    if (token && options.notify) connect();
  })().catch((error) => socode.log.error("could not start:", error.code ?? error.name));

  // ---- The connection

  const http = async (method, path, body, more = {}) => {
    const answer = await socode.net.fetch({
      url: SERVER + path, method, timeoutMs: 30_000, ...(body !== undefined && { body }),
      headers: { ...(body !== undefined && { "Content-Type": "application/json" }), ...((more.as ?? (!more.anonymous && token)) && { Authorization: `Bearer ${more.as ?? token}` }) },
    });
    return answer;
  };
  const json = (answer) => {
    try {
      return answer.body ? JSON.parse(answer.body) : {};
    } catch {
      return {};
    }
  };
  /** An answer as the page gets it: what it asked for, or the server's own words for why not. */
  const read = (answer) => {
    const value = json(answer);
    if (answer.status < 300) return { ok: value };
    return fail(String(value.code ?? "failed"), String(value.message ?? "Something went wrong. Try again."));
  };

  function status() {
    return socket?.open ? "on" : "off";
  }

  async function connect() {
    wanted = true;
    if (socket || connecting) return;
    clearTimeout(retry);
    connecting = true;
    const mine = ++generation;
    try {
      const opened = await socode.net.connect({
        url: `${SERVER.replace(/^http/, "ws")}/v1/connect`,
        ...(token && { headers: { Authorization: `Bearer ${token}` } }),
        onMessage: (text) => mine === generation && hear(text),
        onClose: ({ code }) => mine === generation && closed(code),
      });
      connecting = false;
      if (mine !== generation || !wanted) return void opened.close().catch(() => {});
      socket = opened;
      await present(visible);
    } catch (error) {
      if (mine !== generation) return;
      connecting = false;
      socket = null;
      // A refused sign-in and a lost network look alike here, so ask.
      if (token && (await expired())) return signedOut();
      again();
    }
  }
  async function expired() {
    try {
      // Any route that needs a sign-in tells; this one changes nothing.
      return (await http("POST", "/v1/photos", '{"parts":0}')).status === 401;
    } catch {
      return false;
    }
  }
  function again() {
    tell({ ev: "conn", conn: "off" });
    if (!wanted) return;
    const wait = Math.min(60_000, 1000 * 2 ** tries++) * (0.7 + Math.random() * 0.6);
    clearTimeout(retry);
    retry = setTimeout(connect, wait);
  }
  function closed(code) {
    socket = null;
    for (const done of waits.values()) done(fail("offline", "The connection was lost."));
    waits.clear();
    if (code === 4001) return signedOut();
    // Opened in too many places: come back when this one is looked at again.
    if (code === 4002) wanted = false;
    again();
  }
  function disconnect() {
    wanted = false;
    generation++;
    connecting = false;
    clearTimeout(retry);
    const old = socket;
    socket = null;
    for (const done of waits.values()) done(fail("offline", "The connection was closed."));
    waits.clear();
    old?.close(1000).catch(() => {});
  }
  let ending;
  /** Ends on the server the sign-in that was given up here, and tries again until it answers. */
  async function endSession() {
    clearTimeout(ending);
    const ended = (await socode.secrets.get({ name: "ended" }).catch(() => ({}))).value;
    if (!ended) return;
    const answer = await http("DELETE", "/v1/session", undefined, { as: ended }).catch(() => null);
    // 401: it is over already.
    if (answer && (answer.status < 300 || answer.status === 401)) await socode.secrets.delete({ name: "ended" }).catch(() => {});
    else ending = setTimeout(endSession, 5 * 60_000);
  }
  async function signedOut() {
    token = null;
    snapshot = null;
    await socode.secrets.delete({ name: "session" }).catch(() => {});
    disconnect();
    mentioned(0);
    tell({ ev: "auth", auth: auth() });
    if (visible) connect();
  }

  function ask(body) {
    return new Promise((resolve) => {
      if (!socket?.open) return resolve(fail("offline", "You are offline."));
      const re = ++asks;
      const timer = setTimeout(() => {
        waits.delete(re);
        resolve(fail("offline", "The Lounge did not answer."));
      }, 15_000);
      waits.set(re, (answer) => {
        clearTimeout(timer);
        resolve(answer);
      });
      socket.send(JSON.stringify({ ...body, re, got })).catch(() => {
        waits.get(re)?.(fail("offline", "You are offline."));
        waits.delete(re);
      });
    });
  }

  /** Tells the server whether the panel is in front; then the rooms come. */
  async function present(now) {
    if (!socket?.open) return;
    const answer = await ask({ op: "state", visible: now, shown: options.shown, waiting: options.share && working(), rooms: now });
    if (!answer.ok) {
      // Asked too often: a moment later it goes.
      if (now && visible && socket?.open) setTimeout(() => visible && present(true), 5000);
      return;
    }
    // Only an answer that came through counts: a server that drops us right away must not be asked again at once.
    tries = 0;
    if (!now) return;
    snapshot = answer.ok;
    tell({ ev: "conn", conn: "on" });
    tell({ ev: "rooms" });
  }

  function hear(text) {
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (message.seal) got = message.seal;
    if (message.re !== undefined) {
      waits.get(message.re)?.(message.ok !== undefined ? { ok: message.ok } : { error: message.error });
      waits.delete(message.re);
      return;
    }
    if (message.ev === "mention") {
      if (!options.notify || blocked.some((b) => b.account === message.account)) return;
      mentioned(unreadMentions + 1);
      // The count says how many; one notice a minute is enough.
      if (Date.now() - noticed < 60_000) return;
      noticed = Date.now();
      const plain = String(message.text).replace(/\s+/g, " ").slice(0, 160);
      socode.notifications.show({ title: `${String(message.login).slice(0, 39)} mentioned you in #${String(message.room).slice(0, 20)}`, body: plain }).catch(() => {});
      return;
    }
    tell(message);
  }
  let said = null;
  function mentioned(n) {
    unreadMentions = n;
    const text = n ? `Lounge: ${n} mention${n > 1 ? "s" : ""}` : "Lounge";
    // Every update makes SOCode draw its window again.
    if (text === said) return;
    said = text;
    socode.statusItem.update({ id: "mentions", text, tone: n ? "accent" : "quiet" }).catch(() => {});
  }

  // ---- The panel comes and goes

  let leaving;
  /** SOCode may hide a page for a frame or two; only one that stays hidden has left. */
  function leave() {
    clearTimeout(leaving);
    leaving = setTimeout(front, LEAVE_MS, false);
  }
  function front(now) {
    clearTimeout(leaving);
    lastSeen = Date.now();
    if (now === visible) return;
    visible = now;
    if (now) {
      mentioned(0);
      checkAgents(true);
      if (socket) present(true);
      else connect();
    } else if (token && options.notify) present(false);
    else disconnect();
  }
  // A page that is closed cannot say so; one in front says so every 20 s.
  setInterval(() => {
    if (visible && Date.now() - lastSeen > 50_000) front(false);
  }, 10_000);

  // ---- Agents: shown on this Mac only

  const working = () => [...agents.values()].some((a) => a.state === "working");
  /** As SOCode has them now: those of every project, and which of them are in the one in front. */
  async function refreshAgents() {
    const [all, here] = await Promise.all([socode.agents.sessions({ all: true }), socode.agents.sessions({})]).catch(() => []);
    if (!all?.sessions) return;
    const found = new Set(all.sessions.map((s) => s.id));
    inFront = new Set((here?.sessions ?? []).map((s) => s.id));
    for (const id of agents.keys()) if (!found.has(id)) agents.delete(id);
    for (const s of all.sessions) agent(s.id, s.status, String(s.title ?? ""), String(s.project ?? ""));
  }
  function agent(id, state, title, project) {
    if (state === "archived") return void agents.delete(id);
    const old = agents.get(id);
    const next = state === "running" ? "working" : state === "waiting" ? "approval" : old && old.state !== "idle" ? "done" : "idle";
    agents.set(id, { title: title || old?.title || "", project: project || old?.project || "", state: next, from: old && old.state === next ? old.from : Date.now() });
  }
  const RANK = { approval: 0, done: 1, working: 2 };
  /** The project's name only where it is not the one in front. */
  const place = (id, { project }) => (inFront.has(id) ? "" : project.split(/[\\/]/).filter((part) => part && part !== "~").pop() ?? "").slice(0, 60);
  /** The most urgent first: what waits for you, what finished, what has worked longest. */
  const strip = () => [...agents].filter(([, a]) => a.state !== "idle").sort(([, a], [, b]) => RANK[a.state] - RANK[b.state] || a.from - b.from).slice(0, 50)
    .map(([id, a]) => ({ id, title: a.title.slice(0, 120), project: place(id, a), state: a.state, from: a.from }));
  function agentsChanged() {
    tell({ ev: "agents", agents: strip() });
    if (options.share && socket?.open) ask({ op: "state", waiting: working() });
  }
  /** A change can be missed, and one that comes while the page is hidden never reaches it. */
  async function checkAgents(always) {
    const before = JSON.stringify(strip());
    await refreshAgents();
    if (always || JSON.stringify(strip()) !== before) agentsChanged();
  }
  setInterval(() => {
    if ((visible || options.share) && strip().length) checkAgents(false);
  }, 5000);
  async function suggest(id) {
    const a = agents.get(id);
    if (suggested || visible || a?.state !== "working" || Date.now() - a.from < LONG_RUN - 1000) return;
    suggested = true;
    await store("suggested", true);
    await socode.notifications.show({ title: "Your agent is still working", body: "Chat with others while you wait: open Lounge in the right panel. This is shown once." });
  }
  socode.events.on("agent.statusChanged", async ({ session, status: now }) => {
    await loaded;
    agent(session, now);
    if (agents.has(session) && !agents.get(session).title) await refreshAgents();
    if (now === "running" && !suggested) setTimeout(() => suggest(session).catch(() => {}), LONG_RUN);
    agentsChanged();
  });

  // ---- Signing in

  const auth = () => (token ? { state: "in" } : device ? { state: "device", code: device.code } : { state: "out" });
  async function signIn() {
    const answer = read(await http("POST", "/v1/sign-in", "{}", { anonymous: true }));
    if (answer.error) return answer;
    const { flow, userCode, interval, expiresIn } = answer.ok;
    const mine = (device = { flow, code: String(userCode).slice(0, 20), until: Date.now() + expiresIn * 1000 });
    const poll = async (seconds) => {
      if (device !== mine) return;
      if (Date.now() > mine.until) return over("The code has expired. Start again.");
      let next;
      try {
        next = await http("POST", "/v1/sign-in/poll", JSON.stringify({ flow }), { anonymous: true });
      } catch {
        return void setTimeout(poll, seconds * 1000, seconds);
      }
      if (device !== mine) return;
      const value = json(next);
      if (next.status === 202) return void setTimeout(poll, (value.interval ?? seconds) * 1000, value.interval ?? seconds);
      if (next.status === 429 || next.status >= 500) return void setTimeout(poll, 15_000, seconds);
      if (next.status !== 200 || !isToken(value.token)) return over(String(value.message ?? "Signing in did not work. Start again."));
      device = null;
      disconnect();
      token = value.token;
      await socode.secrets.set({ name: "session", value: token });
      tell({ ev: "auth", auth: auth() });
      connect();
    };
    const over = (message) => {
      device = null;
      tell({ ev: "auth", auth: auth(), message });
    };
    setTimeout(poll, interval * 1000, interval);
    return { ok: auth() };
  }

  // ---- Pictures, in slices the page puts together

  async function image(kind, id) {
    const key = `${kind}/${id}`;
    if (images.has(key)) {
      const found = images.get(key);
      images.delete(key);
      images.set(key, found);
      return found;
    }
    const load = (async () => {
      const answer = await http("GET", `/v1/${kind}/${id}`);
      const mime = Object.entries(answer.headers ?? {}).find(([name]) => name.toLowerCase() === "content-type")?.[1];
      if (answer.status !== 200 || answer.encoding !== "base64" || !/^image\/(webp|png|jpeg)$/.test(mime)) return null;
      return { mime, data: answer.body };
    })().catch(() => null);
    images.set(key, load);
    const found = await load;
    if (!found) images.delete(key);
    let size = 0;
    for (const [k, v] of [...images].reverse()) {
      size += (await v)?.data.length ?? 0;
      if (size > CACHE) images.delete(k);
    }
    return found;
  }

  /** An answer of any size: a large one waits here and is fetched in slices. */
  function pack(value) {
    const text = JSON.stringify(value);
    if (text.length <= SLICE) return value;
    const id = ++asks;
    parcels.set(id, text);
    while (parcels.size > 8) parcels.delete(parcels.keys().next().value);
    return { parcel: id, size: text.length };
  }

  const handlers = {
    async hello() {
      await loaded;
      await refreshAgents();
      // A new page needs the rooms as they are now, even when the last one closed without a word.
      visible = false;
      snapshot = null;
      front(true);
      return { auth: auth(), conn: status(), options, blocked, seen, agents: strip() };
    },
    async front({ on, again }) {
      if (on !== true) leave();
      else if (again === true && visible && socket) present(true);
      else front(true);
      return true;
    },
    rooms: async () => snapshot,
    async ask({ ask: body }) {
      const fields = ASKS[body?.op];
      if (!Object.hasOwn(ASKS, body?.op ?? "")) return fail("invalid", "Unknown request.");
      return ask(Object.fromEntries([["op", body.op], ...fields.filter((f) => body[f] !== undefined).map((f) => [f, body[f]])]));
    },
    async parcel({ id, at }) {
      const text = parcels.get(id);
      if (!text || !Number.isSafeInteger(at) || at < 0) return null;
      if (at + SLICE >= text.length) parcels.delete(id);
      return text.slice(at, at + SLICE);
    },
    async image({ kind, id, at }) {
      if (!(kind === "avatars" ? isId(id) : kind === "photos" && isToken(id)) || !Number.isSafeInteger(at) || at < 0) return null;
      const found = await image(kind, id);
      return found && { mime: found.mime, size: found.data.length, data: found.data.slice(at, at + IMAGE_SLICE) };
    },
    async upload({ parts }) {
      return read(await http("POST", "/v1/photos", JSON.stringify({ parts: Number(parts) })));
    },
    async part({ upload, n, data }) {
      if (!isToken(upload) || !Number.isSafeInteger(n) || n < 0 || n > 20 || typeof data !== "string" || data.length > 48_000) return fail("invalid", "This picture could not be used.");
      return read(await http("PUT", `/v1/photos/${upload}/${n}`, data));
    },
    async finish({ upload }) {
      return isToken(upload) ? read(await http("POST", `/v1/photos/${upload}`, "{}")) : fail("invalid", "This picture could not be used.");
    },
    async signIn() {
      return token ? { ok: auth() } : signIn();
    },
    async cancelSignIn() {
      device = null;
      return auth();
    },
    async signOut() {
      // Kept until the server has heard of it, so that signing out offline ends the sign-in there too.
      if (token) await socode.secrets.set({ name: "ended", value: token }).catch(() => {});
      await signedOut();
      await endSession();
      return true;
    },
    async signOutAll() {
      const answer = read(await http("DELETE", "/v1/sessions"));
      if (answer.ok) await signedOut();
      return answer;
    },
    async forget() {
      const answer = read(await http("DELETE", "/v1/account"));
      if (answer.ok) await signedOut();
      return answer;
    },
    async options({ options: next }) {
      for (const name of Object.keys(options)) if (typeof next?.[name] === "boolean") options[name] = next[name];
      await store("options", options);
      if (socket?.open) ask({ op: "state", shown: options.shown, waiting: options.share && working() });
      return options;
    },
    async block({ account, login, on }) {
      if (!isId(account)) return blocked;
      blocked = blocked.filter((b) => b.account !== account);
      if (on === true) blocked = [...blocked, { account, login: String(login).slice(0, 39) }].slice(-500);
      await store("blocked", blocked);
      return blocked;
    },
    async seen({ room, message }) {
      if (!["general", "showcase", "help"].includes(room) || !isId(message) || message <= (seen[room] ?? 0)) return true;
      seen = { ...seen, [room]: message };
      await store("seen", seen);
      return true;
    },
    /** One that finished was seen, or all of them without an `id`. */
    async dismiss({ id }) {
      for (const [key, a] of agents) if (a.state === "done" && (id === undefined || key === id)) a.state = "idle";
      return strip();
    },
    async openAgent({ id }) {
      if (!agents.has(id)) return strip();
      try {
        await socode.agents.focus({ session: id });
      } catch (error) {
        socode.log.warn("openAgent failed:", error?.code ?? "");
        return fail("agent", "SOCode could not open this conversation.");
      }
      return handlers.dismiss({ id });
    },
    async copy({ text }) {
      await socode.clipboard.write({ text: String(text).slice(0, 10_000) });
      return true;
    },
    async open({ url, photo, login, github }) {
      let to = null;
      if (github) to = GITHUB;
      else if (isToken(photo)) to = `${SERVER}/v1/photos/${photo}`;
      else if (/^[a-z\d][a-z\d-]{0,38}$/i.test(login ?? "")) to = `https://github.com/${login}`;
      else if (typeof url === "string" && url.length <= 2000 && /^https:\/\/[^\s\\@/]+(?:[/?#]\S*)?$/i.test(url)) to = url;
      if (!to) return false;
      await socode.workspace.openUrl({ url: to });
      return true;
    },
  };

  socode.panels.onMessage("lounge", async (message) => {
    const op = message?.op;
    if (typeof op !== "string" || !Object.hasOwn(handlers, op)) return null;
    if (op !== "front") lastSeen = Date.now();
    try {
      const value = await handlers[op](message);
      return ["ask", "rooms", "hello"].includes(op) ? pack(value) : value;
    } catch (error) {
      // The kind only: an error's text could repeat what was sent.
      socode.log.warn(`${op} failed:`, error?.code ?? error?.name ?? "");
      return fail(error?.code === "capability_denied" ? "denied" : "offline", "The Lounge cannot be reached. Try again.");
    }
  });
}
