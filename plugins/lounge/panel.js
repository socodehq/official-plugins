// The chat as people see it. Everything that comes from others is put on the
// page as text (`h` never takes HTML, and the page's policy forbids it too).
// The server decides what is allowed; the checks here only save a round trip.

const post = (op, more) => window.socode.post({ op, ...more });
const ROOMS = {
  general: "Talk about anything while your agents work.",
  showcase: "Show what you made, with a photo or a link.",
  help: "Ask about SOCode, agents or the bug in front of you.",
};
const RULES = [
  "Be kind. Disagree with ideas, not people.",
  "Keep secrets, customer data and private code out, in pictures too.",
  "Show your own work in #showcase. No other ads.",
  "No adult, violent or illegal pictures.",
  "Write in any language. Report what breaks these rules.",
];
const REASONS = { spam: "Spam or an ad", harassment: "Harassment", picture: "A picture that should not be here", secret: "A leaked secret", other: "Something else" };
const EMOJI = ["👍", "❤️", "😂", "🎉", "🔥", "👀"];
const INSERT = ["👍", "😂", "🎉", "🔥", "👀", "☕"];
const SECRET = /\bsk-[\w-]{16,}|\bgh[pousr]_\w{20,}|\bgithub_pat_\w{20,}|\b(?:AKIA|ASIA)[A-Z0-9]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY/;
const MAX_TEXT = 2000;
const MAX_PHOTOS = 4;
const MAX_PHOTO = 250 * 1024;
const PART = 36_000;
const EDIT_FOR = 15 * 60_000;

/** An element. Children are text or other elements. */
function h(tag, props, ...children) {
  const e = document.createElement(tag);
  for (const [name, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith("on")) e.addEventListener(name.slice(2), value);
    else e.setAttribute(name, value === true ? "" : String(value));
  }
  e.append(...children.flat(9).filter((c) => c !== null && c !== undefined && c !== false));
  return e;
}
const icon = (name) => h("span", { class: `mi i-${name}`, "aria-hidden": "true" });
const iconButton = (name, label, onclick, more = {}) => h("button", { ...more, class: `lg-ib ${more.class ?? ""}`, title: label, "aria-label": label, onclick }, icon(name));
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const day = (t) => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86_400_000);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : new Date(t).toLocaleDateString([], { day: "numeric", month: "long" });
};
const minutes = (t) => Math.max(0, Math.floor((Date.now() - t) / 60_000));
const since = (t) => ((m) => (m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`))(minutes(t));
const many = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
const firstLine = (m) => m.text?.split("\n")[0] || "Photo";

// ---- State

const S = {
  auth: { state: "out" }, conn: "off", you: null, photosOn: true, writing: true, online: 0, reports: 0,
  options: {}, blocked: [], seen: {}, agents: [], allAgents: false,
  room: "general", rooms: null, drafts: {}, divider: {}, loadingMore: false, away: 0,
  reply: null, edit: null, warn: null, slow: false, busy: false, revealed: new Set(), waiting: new Map(),
};
for (const room of Object.keys(ROOMS)) S.drafts[room] = { text: "", photos: [] };
const draft = () => S.drafts[S.room];
const root = document.getElementById("lounge");
const head = h("div", { class: "lg-head", role: "tablist", "aria-label": "Rooms" });
const bar = h("div", { class: "lg-bar", hidden: true });
const list = h("div", { class: "lg-list", tabindex: "-1", role: "log", "aria-label": "Messages" });
const jump = h("button", { class: "lg-jump", onclick: () => toEnd() });
const agentBox = h("div");
const composer = h("div", { class: "lg-comp" });
const foot = h("div", { class: "lg-foot" }, agentBox, composer);
const file = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp", multiple: true, hidden: true });
root.append(head, bar, list, jump, foot, file);
let field = null;

const isBlocked = (account) => S.blocked.some((b) => b.account === account);
const mine = (m) => !!S.you && m.account === S.you.id;
const callsMe = (m) => !!S.you && !mine(m) && typeof m.text === "string" && new RegExp(`(^|[^\\w@/.-])@${S.you.login}(?![\\w-])`, "i").test(m.text);
const shown = (room) => (S.rooms?.[room].messages ?? []).filter((m) => !isBlocked(m.account));
const unread = (room) => shown(room).filter((m) => m.id > (S.seen[room] ?? 0) && !mine(m) && !m.deleted && !m.hidden);

// ---- Asking the plugin

async function whole(value) {
  if (!value?.parcel) return value;
  let text = "";
  while (text.length < value.size) {
    const slice = await post("parcel", { id: value.parcel, at: text.length });
    if (!slice) return null;
    text += slice;
  }
  return JSON.parse(text);
}
/** Asks the server; on a refusal says why and answers null. */
async function ask(op, fields = {}, quiet = false) {
  let answer;
  try {
    answer = await whole(await post("ask", { ask: { op, ...fields } }));
  } catch {
    answer = null;
  }
  if (answer?.ok !== undefined) return answer.ok;
  if (quiet) return Promise.reject(answer?.error ?? { code: "offline", message: "You are offline." });
  toast(answer?.error?.message ?? "The Lounge cannot be reached. Try again.");
  return null;
}

/** Pictures come in slices through the plugin, a few at a time, and stay as object URLs. */
const pictures = new Map();
const queue = [];
let loading = 0;
function picture(kind, id) {
  const key = `${kind}/${id}`;
  if (!pictures.has(key)) {
    pictures.set(key, new Promise((resolve) => queue.push(() => loadPicture(kind, id).then(resolve, () => resolve(null)))));
    pump();
  }
  return pictures.get(key).then((url) => {
    if (!url) pictures.delete(key);
    return url;
  });
}
function pump() {
  while (loading < 4 && queue.length) {
    loading++;
    queue.shift()().finally(() => {
      loading--;
      pump();
    });
  }
}
async function loadPicture(kind, id) {
  let data = "";
  let size = 1;
  let mime = "";
  while (data.length < size) {
    const slice = await post("image", { kind, id, at: data.length });
    if (!slice?.data || !/^image\/(webp|png|jpeg)$/.test(slice.mime)) return null;
    ({ mime, size } = slice);
    data += slice.data;
  }
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}
const watcher = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    watcher.unobserve(e.target);
    const { kind, id } = e.target.dataset;
    picture(kind, kind === "avatars" ? Number(id) : id).then((url) => {
      if (url) e.target.src = url;
      else e.target.closest("button, span")?.classList.add("missing");
    });
  }
}, { root: null, rootMargin: "300px" });
function img(kind, id, alt, size) {
  const e = h("img", { alt, "data-kind": kind, "data-id": id, ...(size && { width: size.width, height: size.height }) });
  watcher.observe(e);
  return e;
}
const avatar = (account) => h("span", { class: "lg-av" }, img("avatars", account, ""));

// ---- Text

const TOKEN = /`([^`\n]+)`|(https:\/\/[^\s<>"'`]+)|(^|[^\w@/.-])@([a-z\d][a-z\d-]{0,38})/gi;
function inline(text) {
  const out = [];
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    let [all, code, url, before, name] = m;
    out.push(text.slice(at, m.index));
    at = m.index + all.length;
    if (code) out.push(h("code", null, code));
    else if (url) {
      const tail = url.match(/[.,;:!?)\]}]+$/)?.[0] ?? "";
      url = url.slice(0, url.length - tail.length);
      out.push(link(url, url), tail);
    } else out.push(before, h("span", { class: "lg-at" }, `@${name}`));
  }
  out.push(text.slice(at));
  return out;
}
/** A link whose tooltip is the real address: letters that only look alike show as what they are. */
function link(url, ...children) {
  let real;
  try {
    real = new URL(url).href;
  } catch {
    return h("span", null, ...children);
  }
  return h("a", { href: "#", title: real, onclick: (e) => { e.preventDefault(); post("open", { url: real }); } }, ...children);
}
const CODE = /(\/\/[^\n]*|#[^\n]*)|("[^"\n]*"|'[^'\n]*'|`[^`]*`)|\b(const|let|var|function|return|if|else|for|while|import|from|export|await|async|class|new|fn|pub|use|impl|match|struct|def|in|type|interface)\b|\b(\d+)\b/g;
function paint(code) {
  const out = [];
  let at = 0;
  for (const m of code.matchAll(CODE)) {
    out.push(code.slice(at, m.index), h("i", { class: `k${[1, 2, 3, 4].find((g) => m[g])}` }, m[0]));
    at = m.index + m[0].length;
  }
  return [...out, code.slice(at)];
}
function block(code) {
  const lines = code.split("\n").length;
  const copy = h("button", { class: "cp", onclick: () => { post("copy", { text: code }); copy.textContent = "Copied"; setTimeout(() => (copy.textContent = "Copy"), 1200); } }, "Copy");
  const box = h("div", { class: `lg-pre${lines > 12 ? " long" : ""}` }, h("pre", null, paint(code)), copy);
  if (lines > 12) {
    const more = h("button", { class: "un", onclick: () => { box.classList.remove("long"); more.remove(); } }, `Show all ${lines} lines`);
    box.append(more);
  }
  return box;
}
const rich = (text) => text.split(/```(?:[\w+-]*\n)?([\s\S]*?)```/).flatMap((part, i) => (i % 2 ? [block(part.replace(/\n$/, ""))] : inline(part.replace(/\n$/, ""))));

// ---- Drawing

function drawHead() {
  head.replaceChildren(
    ...Object.keys(ROOMS).map((room) => {
      const news = S.room === room ? [] : unread(room);
      const calls = news.filter(callsMe).length;
      return h("button", { class: `lg-room${calls ? " at" : news.length ? " un" : ""}`, role: "tab", "aria-selected": String(S.room === room), onclick: () => enter(room) },
        h("span", { class: "h" }, "#"), room, calls ? h("span", { class: "lg-n" }, calls) : null);
    }),
    h("span", { class: "lg-sp" }),
    h("button", { class: `lg-online${S.conn === "on" ? "" : " off"}`, title: "People online", "aria-label": "People online", onclick: showPeople }, h("i"), S.conn === "on" ? S.online : "–"),
    iconButton("more", "Lounge options", showMenu, { class: S.you?.moderator && S.reports ? "dot" : "" }),
  );
  bar.hidden = S.conn === "on";
  bar.replaceChildren(h("span", { class: "lg-spin" }), S.rooms ? "Connection lost. Trying again…" : "Connecting…");
}

const atEnd = () => list.scrollHeight - list.scrollTop - list.clientHeight < 40;
function toEnd() {
  list.scrollTop = list.scrollHeight;
  S.away = 0;
  drawJump();
}
function drawJump() {
  jump.classList.toggle("on", S.away > 0);
  jump.textContent = many(S.away, "new message");
  jump.style.bottom = `${foot.offsetHeight + 8}px`;
}

/** Rows that did not change are kept, so pictures do not flicker. */
let rows = new Map();
function drawList(fresh) {
  const end = atEnd();
  const top = list.scrollTop;
  const before = list.scrollHeight;
  if (!S.rooms) {
    list.replaceChildren();
    return;
  }
  const messages = shown(S.room);
  const next = new Map();
  const out = [];
  if (!messages.length) {
    out.push(h("div", { class: "lg-void" }, h("b", null, `It is quiet in #${S.room}`), h("p", null, ROOMS[S.room]), h("p", { class: "lg-here" }, `${many(S.online, "person").replace("persons", "people")} online`)));
  } else {
    out.push(S.rooms[S.room].more
      ? h("button", { class: "lg-older", onclick: older }, "Show older messages")
      : h("div", { class: "lg-intro" }, h("b", null, `#${S.room}`), h("p", null, ROOMS[S.room])));
    let prev = null;
    let divided = false;
    for (const m of messages) {
      if (!prev || day(prev.at) !== day(m.at)) {
        out.push(h("div", { class: "lg-div" }, day(m.at)));
        prev = null;
      }
      if (!divided && S.divider[S.room] && m.id > S.divider[S.room] && !mine(m)) {
        out.push(h("div", { class: "lg-div new" }, "New"));
        divided = true;
        prev = null;
      }
      const same = !!prev && prev.account === m.account && m.at - prev.at < 300_000 && !m.reply && !prev.hidden && !m.hidden;
      prev = m;
      const sign = JSON.stringify([m, same, !!S.you, S.you?.moderator, isBlocked(m.reply?.account), S.waiting.get(m.account), S.revealed.has(m.id)]);
      const old = rows.get(m.id);
      const row = old?.sign === sign ? old.row : message(m, same);
      if (fresh === m.id) row.classList.add("in");
      next.set(m.id, { sign, row });
      out.push(row);
    }
    const last = messages.at(-1);
    if (Date.now() - last.at > 1_800_000) out.push(h("div", { class: "lg-quiet" }, `Last message ${since(last.at)}. ${S.online} online.`));
  }
  rows = next;
  list.replaceChildren(...out);
  list.scrollTop = end ? list.scrollHeight : fresh === "older" ? top + list.scrollHeight - before : top;
}

function message(m, same) {
  const row = h("div", { class: `lg-msg${same ? " same" : ""}${callsMe(m) ? " me-at" : ""}${m.pending ? " pend" : ""}`, "data-id": m.id });
  if (m.hidden && m.text === undefined) {
    row.append(h("span"), h("div", { class: "lg-tx lg-gone" }, "Hidden after several reports"));
    return row;
  }
  const waiting = S.waiting.get(m.account);
  const body = h("div", null,
    same ? null : h("div", { class: "lg-who" }, h("button", { onclick: (e) => showProfile(e, m) }, m.login || "someone"), h("time", { title: new Date(m.at).toLocaleString() }, clock(m.at)), waiting ? h("span", { class: "lg-wait", title: `An agent of ${m.login} is working` }, `waiting ${minutes(waiting)}m`) : null),
    m.reply ? h("button", { class: "lg-q", onclick: () => goTo(m.reply.id) }, h("i"), ...(isBlocked(m.reply.account) ? [h("span", null, "Someone you blocked")] : [m.reply.login ? h("b", null, m.reply.login) : null, h("span", null, m.reply.login ? m.reply.text || "Photo" : "Message deleted")])) : null,
    m.deleted ? h("div", { class: "lg-tx lg-gone" }, "Message deleted") : null,
    m.hidden ? h("div", { class: "lg-gone" }, "Hidden for others after reports") : null,
    m.text ? h("div", { class: "lg-tx" }, rich(m.text), m.edited ? h("span", { class: "lg-ed" }, "edited") : null) : null,
    m.photos?.length ? photos(m) : null,
    m.card ? card(m.card, m) : null,
    m.failed ? h("div", { class: "lg-fail" }, m.failed, " ", h("button", { onclick: () => retry(m) }, "Try again"), h("button", { onclick: () => drop(m) }, "Remove")) : null,
    reactions(m),
  );
  row.append(same ? h("span", { class: "lg-gut" }, clock(m.at).replace(/\s*[AP]M$/i, "")) : h("button", { "aria-label": `${m.login}'s profile`, onclick: (e) => showProfile(e, m) }, avatar(m.account)), body);
  if (!m.deleted && !m.failed && !m.pending) {
    row.append(h("div", { class: "lg-acts" },
      S.you ? h("button", { class: "lg-ib", title: "React", "aria-label": "React", onclick: (e) => showEmoji(e, m) }, icon("smile")) : null,
      S.you ? iconButton("reply", "Reply", () => replyTo(m)) : null,
      iconButton("more", "More actions", (e) => showMore(e, m))));
  }
  return row;
}
function reactions(m) {
  const all = Object.entries(m.reactions ?? {}).filter(([e, r]) => EMOJI.includes(e) && r.n > 0);
  return all.length ? h("div", { class: "lg-re" }, all.map(([e, r]) => h("button", { "aria-pressed": String(r.mine), title: r.who.join(", "), onclick: () => react(m, e, !r.mine) }, `${e} ${r.n}`))) : null;
}
function photos(m) {
  const veiled = m.blurred && !S.revealed.has(m.id);
  // A single photo keeps its shape in at most 300 × 180; several are cut to a grid.
  const fit = (p) => ((k) => ({ width: Math.round(p.width * k), height: Math.round(p.height * k) }))(Math.min(1, 300 / p.width, 180 / p.height));
  return h("div", { class: `lg-ph n${m.photos.length}${veiled ? " blur" : ""}` },
    m.photos.map((p, i) => h("button", { "aria-label": `Open photo ${i + 1}`, onclick: () => showPhoto(m, i) }, p.local ? h("img", { src: p.local, alt: `Photo from ${m.login}` }) : img("photos", p.id, `Photo from ${m.login}`, fit(p)))),
    veiled ? h("button", { class: "veil", onclick: () => { S.revealed.add(m.id); drawList(); } }, h("b", null, "Reported"), "Click to show") : null);
}
function card(c, m) {
  if (m.blurred && !S.revealed.has(m.id)) return null;
  const a = link(c.url, c.picture ? img("photos", c.picture.id, "") : null, h("small", null, c.site), h("b", null, c.title), c.text ? h("p", null, c.text) : null);
  a.className = "lg-link";
  return a;
}

const AGENT = { approval: "needs you", done: "finished", working: "working" };
const agentMark = (state) => h("span", { class: `mk ${state}-t` }, state === "working" ? h("span", { class: "lg-spin" }) : icon(state === "approval" ? "alert" : "check"));
async function agentAsk(op, id) {
  const answer = await post(op, { id });
  if (answer?.error) return toast(answer.error.message);
  S.agents = answer ?? S.agents;
  drawAgents();
}
/** An agent's line: a click opens its chat. `whole` has the line to itself. */
const agentRow = (a, whole) => h("div", { class: `lg-agr ${whole ? "whole" : ""}` },
  h("button", { class: "lg-agb", "data-key": a.id, title: `Open this chat: ${a.title || "Agent"}`, onclick: () => agentAsk("openAgent", a.id) },
    agentMark(a.state),
    h("span", { class: "n" }, a.title || "Agent"),
    a.project ? h("span", { class: "p" }, a.project) : null,
    a.state === "working" ? h("span", { class: "s", "data-from": a.from }, elapsed(a.from)) : h("span", { class: `s ${a.state}-t` }, AGENT[a.state]),
    whole ? icon("chevron") : null),
  whole && a.state === "done" ? iconButton("close", "Dismiss", () => agentAsk("dismiss", a.id)) : null);
function drawAgents() {
  const all = S.agents;
  if (all.length < 2) S.allAgents = false;
  if (!all.length) return agentBox.replaceChildren();
  const end = atEnd();
  const top = agentBox.querySelector(".lg-agl")?.scrollTop ?? 0;
  const key = agentBox.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  const box = h("div", { class: "lg-ag", role: "group", "aria-label": "Your agents" });
  if (all.length === 1) box.append(agentRow(all[0], true));
  else {
    const counts = Object.keys(AGENT).map((state) => [state, all.filter((a) => a.state === state).length]).filter(([, n]) => n);
    const label = `${S.allAgents ? "Hide" : "Show"} all your agents: ${counts.map(([state, n]) => `${n} ${state === "approval" && n > 1 ? "need you" : AGENT[state]}`).join(", ")}`;
    const toggle = () => { S.allAgents = !S.allAgents; drawAgents(); };
    const finished = all.filter((a) => a.state === "done").length;
    box.append(h("div", { class: "lg-agh" },
      S.allAgents ? [h("span", { class: "t" }, many(all.length, "agent")), finished > 1 ? h("button", { class: "lg-more", "data-key": "clear", onclick: () => agentAsk("dismiss") }, "Clear finished") : null, h("span", { class: "lg-sp" })] : agentRow(all[0], false),
      h("button", { class: "lg-agc", "data-key": "all", title: label, "aria-label": label, "aria-expanded": String(S.allAgents), onclick: toggle },
        counts.map(([state, n]) => h("span", { class: `c ${state}-t` }, agentMark(state), n)), icon(S.allAgents ? "chevron up" : "chevron down"))));
    if (S.allAgents) box.append(h("div", { class: "lg-agl" }, all.map((a) => h("div", { class: `lg-agw ${a.state}` }, agentRow(a, true)))));
  }
  agentBox.replaceChildren(box);
  if (S.allAgents) box.querySelector(".lg-agl").scrollTop = top;
  if (key) [...box.querySelectorAll("[data-key]")].find((e) => e.dataset.key === key)?.focus();
  if (end) toEnd();
}
const elapsed = (from) => ((s) => `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`)(Math.max(0, Math.floor((Date.now() - from) / 1000)));
setInterval(() => {
  for (const e of agentBox.querySelectorAll("[data-from]")) e.textContent = elapsed(Number(e.dataset.from));
}, 1000);

function drawComposer(focus = document.activeElement === field) {
  const end = atEnd();
  field = null;
  const notice = (title, text) => composer.replaceChildren(h("div", { class: "lg-hush" }, h("b", null, title), h("span", null, text)));
  if (S.auth.state === "out") composer.replaceChildren(h("div", { class: "lg-guest" }, h("span", null, "Sign in to write"), h("button", { class: "lg-gh", disabled: S.busy, onclick: signIn }, "Sign in with GitHub")));
  else if (S.auth.state === "device") drawDevice();
  else if (!S.you) notice("Connecting…", "You can write in a moment.");
  else if (S.you.banned) notice("You can no longer write here", "A moderator closed the Lounge for your account. You can still read.");
  else if (S.you.mutedUntil) notice(`You are muted until ${new Date(S.you.mutedUntil).toLocaleString([], { weekday: "long", hour: "2-digit", minute: "2-digit" })}`, `Reason: ${(REASONS[S.you.muteReason] ?? "the rules").toLowerCase()}.`);
  else if (!S.writing && !S.you.moderator) notice("The Lounge is read-only for now", "Writing opens again soon. Nothing is lost.");
  else drawField();
  if (focus || (field && S.welcome)) field?.focus();
  if (field) S.welcome = false;
  if (end) toEnd();
}
function drawDevice() {
  composer.replaceChildren(h("div", { class: "lg-dev" },
    h("p", null, "Enter this code on GitHub yourself. Never enter a code someone gave you. The Lounge sees your public profile, never your code."),
    h("div", { class: "lg-code" }, S.auth.code, h("button", { class: "lg-go", onclick: (e) => { post("copy", { text: S.auth.code }); e.currentTarget.textContent = "Copied"; } }, "Copy")),
    h("div", { class: "row" }, h("span", { class: "w" }, h("span", { class: "lg-spin" }), "Waiting for GitHub…"),
      h("button", { class: "lg-go", onclick: async () => { S.auth = await post("cancelSignIn"); drawComposer(); } }, "Cancel"),
      h("button", { class: "lg-gh", onclick: () => post("open", { github: true }) }, "Open GitHub"))));
}
function drawField() {
  const d = draft();
  const send = h("button", { class: "lg-send", title: "Send (Enter)", "aria-label": "Send", onclick: () => submit() }, icon("send"));
  const count = h("span", { class: "lg-cnt", hidden: true });
  field = h("textarea", { rows: 1, maxlength: MAX_TEXT, "aria-label": `Message #${S.room}`, placeholder: `Message #${S.room}` });
  field.value = S.edit ? S.edit.draft : d.text;
  const size = () => {
    field.style.height = "40px";
    field.style.height = `${Math.min(132, field.scrollHeight)}px`;
    send.disabled = S.busy || (!field.value.trim() && !d.photos.length);
    count.hidden = field.value.length < MAX_TEXT - 200;
    count.textContent = String(MAX_TEXT - field.value.length);
  };
  field.addEventListener("input", () => {
    if (S.edit) S.edit.draft = field.value;
    else d.text = field.value;
    size();
    suggestNames();
  });
  field.addEventListener("keydown", fieldKey);
  const top = [];
  if (S.edit) top.push(h("div", { class: "lg-rep" }, h("span", null, h("b", null, "Editing your message")), iconButton("close", "Stop editing (Esc)", stop)));
  if (S.reply) top.push(h("div", { class: "lg-rep" }, h("span", null, "Replying to ", h("b", null, S.reply.login), ` ${firstLine(S.reply)}`), iconButton("close", "Cancel reply (Esc)", stop)));
  if (S.warn) top.push(h("div", { class: "lg-warn" }, h("b", null, "This looks like a secret key."), " Everyone here can read it.", h("div", null, h("button", { class: "lg-go", onclick: () => { S.warn = false; drawComposer(true); } }, "Edit message"), h("button", { class: "lg-go", onclick: () => submit(true) }, "Send anyway"))));
  if (S.slow) top.push(h("div", { class: "lg-warn" }, h("b", null, "That was quick."), " You can send again in a few seconds."));
  if (d.photos.length && !S.edit) top.push(
    h("div", { class: "lg-tray" }, d.photos.map((p, i) => h("span", null, h("img", { src: p.url, alt: `Photo ${i + 1}` }), h("button", { title: "Remove photo", "aria-label": `Remove photo ${i + 1}`, onclick: () => { d.photos.splice(i, 1); drawComposer(true); } }, icon("close"))))),
    h("p", { class: "lg-note" }, "Everyone can see photos here. Check for keys and private code."));
  composer.replaceChildren(...top, field, count, h("div", { class: "lg-tools" },
    S.photosOn && !S.edit ? iconButton("plus", "Add photos", () => file.click()) : null,
    h("button", { class: "lg-ib", title: "Emoji", "aria-label": "Emoji", onclick: showInsert }, icon("smile")), send));
  size();
}

// ---- Popovers and sheets

let pop = null;
function close() {
  pop?.remove();
  pop = null;
}
function open(event, place, cls, ...children) {
  close();
  event?.stopPropagation();
  pop = h("div", { class: `lg-pop ${cls}` }, ...children);
  root.append(pop);
  if (event?.currentTarget && !place) {
    const at = event.currentTarget.getBoundingClientRect();
    const y = at.bottom + 4 + pop.offsetHeight > innerHeight - 8 ? at.top - pop.offsetHeight - 4 : at.bottom + 4;
    place = { left: `${Math.max(8, Math.min(at.left, innerWidth - pop.offsetWidth - 8))}px`, top: `${Math.max(8, y)}px` };
  }
  Object.assign(pop.style, place);
  return pop;
}
const item = (label, onclick, more = {}) => h("button", { class: `lg-it${more.bad ? " bad" : ""}`, onclick: () => { close(); onclick(); } }, more.before, label, more.after ? h("em", null, more.after) : null);
const separator = () => h("div", { class: "lg-sep" });
const corner = { right: "8px", top: "42px" };

let sheetBox = null;
function shut() {
  sheetBox?.remove();
  sheetBox = null;
  field?.focus();
}
function sheet(title, ...children) {
  close();
  sheetBox?.remove();
  sheetBox = h("div", { class: "lg-sheet", role: "dialog", "aria-label": title }, h("div", { class: "lg-sh" }, h("b", null, title), iconButton("close", "Close (Esc)", shut)), h("div", { class: "lg-sb" }, ...children));
  root.append(sheetBox);
  sheetBox.querySelector("button").focus({ preventScroll: true });
}
const buttons = (...all) => h("div", { class: "row end" }, ...all);
const plain = (label, onclick) => h("button", { class: "lg-go", onclick }, label);
const danger = (label, onclick) => h("button", { class: "lg-go danger", onclick }, label);

let toasted = null;
function toast(text) {
  toasted?.remove();
  const e = (toasted = h("div", { class: "lg-toast", role: "status" }, text));
  e.style.bottom = `${foot.offsetHeight + 14}px`;
  root.append(e);
  setTimeout(() => e.remove(), 2600);
}

function showMenu(event) {
  const toggle = (name, label) => h("button", { class: "lg-it", role: "switch", "aria-checked": String(!!S.options[name]), onclick: async (e) => {
    const b = e.currentTarget;
    S.options = { ...S.options, [name]: !S.options[name] };
    b.setAttribute("aria-checked", String(S.options[name]));
    S.options = (await post("options", { options: S.options })) ?? S.options;
  } }, label, h("span", { class: "lg-sw" }));
  const on = S.auth.state === "in";
  open(event, { ...corner, width: "252px" }, "",
    S.you?.moderator ? [
      item("Reports", showReports, { after: S.reports }),
      item(S.photosOn ? "Turn photos off for everyone" : "Turn photos on", () => ask("switch", { name: "photos", on: !S.photosOn })),
      item(S.writing ? "Make the Lounge read-only" : "Open writing again", () => ask("switch", { name: "writing", on: !S.writing })), separator()] : null,
    on ? [toggle("notify", "Tell me when I am mentioned"), toggle("share", "Show that I am waiting"), toggle("shown", "Show me as online"), separator()] : null,
    item("Lounge rules", () => sheet("Lounge rules", rules(), h("p", { class: "lg-fine" }, "Messages stay for 30 days. Agents never read or write here."))),
    S.blocked.length ? item("Blocked people", showBlocked, { after: S.blocked.length }) : null,
    on ? [separator(), item("Sign out", () => post("signOut")), item("Sign out on all devices", async () => {
      const answer = await post("signOutAll");
      if (answer?.error) toast(answer.error.message);
    }), item("Delete my data…", confirmForget, { bad: true })] : null);
}
const rules = () => h("ol", { class: "lg-rules" }, RULES.map((r) => h("li", null, r)));
function confirmForget() {
  sheet("Delete my data", h("p", { class: "lg-p" }, "This removes your messages, photos and reactions from every room and signs you out. It cannot be undone."),
    buttons(plain("Cancel", shut), danger("Delete everything", async () => {
      const answer = await post("forget");
      shut();
      toast(answer?.error ? answer.error.message : "Your data is deleted");
    })));
}
function showBlocked() {
  sheet("Blocked people", S.blocked.map((b) => h("div", { class: "lg-bl" }, avatar(b.account), h("span", null, b.login), plain("Unblock", async () => {
    S.blocked = (await post("block", { account: b.account, on: false })) ?? S.blocked;
    drawAll();
    if (S.blocked.length) showBlocked();
    else shut();
  }))));
}

async function showPeople(event) {
  const at = event.currentTarget;
  event.stopPropagation();
  const found = await ask("people");
  if (!found || !at.isConnected) return;
  S.waiting = new Map(found.people.filter((p) => p.waiting).map((p) => [p.account, p.waiting]));
  const some = found.people.filter((p) => !isBlocked(p.account));
  open(null, { right: "10px", top: "42px" }, "tall", h("h4", null, "Online now"),
    some.map((p) => h("button", { class: "lg-it", onclick: (e) => showProfile(e, p) }, avatar(p.account), p.login, h("em", null, p.account === S.you?.id ? "you" : p.waiting ? `waiting ${minutes(p.waiting)}m` : ""))),
    h("h4", null, `${many(found.guests, "guest")} reading`));
  drawList();
}

function showProfile(event, { account, login, id }) {
  const m = id && S.rooms[S.room].messages.find((x) => x.id === id);
  const other = S.you && account !== S.you.id;
  const waiting = S.waiting.get(account);
  open(event, event.currentTarget.closest(".lg-pop") ? { right: "10px", top: "42px" } : null, "lg-prof",
    h("div", { class: "top" }, avatar(account), h("div", null, h("b", null, login), h("small", null, waiting ? `Waiting on an agent, ${minutes(waiting)}m` : `github.com/${login}`))),
    h("div", { class: "row" }, plain("View on GitHub", () => { close(); post("open", { login }); }), other && field ? plain("Mention", () => { close(); insert(`@${login} `, true); }) : null),
    other ? [separator(), item("Block", () => blockPerson(account, login)),
      S.you.moderator ? moderate(account, login) : m && !m.deleted ? item("Report message…", () => askReason(m), { bad: true }) : null] : null);
}
const moderate = (account, login) => [item("Mute for 24 hours…", () => muteSheet(account, login)), item("Ban…", () => banSheet(account, login), { bad: true }), item("Lift mute and ban", async () => (await ask("unban", { account })) && toast(`${login} can write again`))];

async function blockPerson(account, login) {
  S.blocked = (await post("block", { account, login, on: true })) ?? S.blocked;
  drawAll();
  toast(`You no longer see ${login}`);
}
const reasonList = (pick) => Object.entries(REASONS).map(([reason, label]) => h("button", { class: "lg-it", onclick: () => pick(reason) }, label));
function askReason(m) {
  sheet("What is wrong with it?", reasonList(async (reason) => {
    shut();
    if (await ask("report", { message: m.id, reason })) toast("Reported. A moderator will look at it");
  }));
}
function muteSheet(account, login) {
  sheet(`Mute ${login} for 24 hours`, h("p", { class: "lg-p" }, "They see the reason you choose."), reasonList(async (reason) => {
    shut();
    if (await ask("mute", { account, reason })) toast(`${login} is muted for 24 hours`);
  }));
}
function banSheet(account, login) {
  const wipe = h("input", { type: "checkbox", checked: true });
  sheet(`Ban ${login}`, h("p", { class: "lg-p" }, `${login} can still read, but never write again. The ban follows the GitHub account, even under a new name.`),
    h("label", { class: "lg-ck" }, wipe, "Also delete messages from the last 24 hours"),
    buttons(plain("Cancel", shut), danger("Ban", async () => {
      const done = await ask("ban", { account, wipe: wipe.checked });
      shut();
      if (done) toast(`${login} is banned`);
    })));
}
async function showReports() {
  const reports = await ask("reports");
  if (!reports) return;
  sheet("Reports", reports.length ? reports.map(({ n, reasons, message: m }) => h("div", { class: "lg-rp" },
    h("div", { class: "lg-who" }, h("b", null, m.login), h("time", null, `#${m.room}, ${since(m.at)}`)),
    m.text ? h("div", { class: "lg-tx" }, rich(m.text)) : null,
    m.photos?.length ? photos({ ...m, blurred: !S.revealed.has(m.id) }) : null,
    h("p", null, `${reasons.map((r) => REASONS[r] ?? r).join(", ")}. ${many(n, "report")}. ${m.hidden ? "Hidden for everyone." : m.blurred ? "Blurred for everyone." : ""}`),
    h("div", { class: "row" },
      plain("Keep", async () => { await ask("resolve", { message: m.id, keep: true }); showReports(); }),
      plain("Delete", async () => { await ask("delete", { message: m.id }); showReports(); }),
      plain("Delete and mute", async () => { await ask("delete", { message: m.id }); await ask("mute", { account: m.account, reason: reasons[0] }); showReports(); })))) : h("p", { class: "lg-none" }, "Nothing to review."));
}

function showMore(event, m) {
  const own = mine(m);
  open(event, null, "",
    m.text ? item("Copy text", () => { post("copy", { text: m.text }); toast("Copied"); }, { before: icon("copy") }) : null,
    own && Date.now() - m.at < EDIT_FOR ? item("Edit", () => edit(m), { before: icon("edit") }) : null,
    own ? item("Delete message", () => ask("delete", { message: m.id }), { bad: true, before: icon("close") }) : null,
    !own && S.you ? [separator(), item(`Block ${m.login}`, () => blockPerson(m.account, m.login)),
      S.you.moderator ? [item("Delete message", () => ask("delete", { message: m.id }), { bad: true }), moderate(m.account, m.login)] : item("Report message…", () => askReason(m), { bad: true })] : null);
}
const showEmoji = (event, m) => open(event, null, "lg-emo", EMOJI.map((e) => h("button", { "aria-label": `React ${e}`, onclick: () => { close(); react(m, e, !m.reactions?.[e]?.mine); } }, e)));
const showInsert = (event) => open(event, { right: "10px", bottom: `${composer.offsetHeight + 16}px` }, "lg-emo", INSERT.map((e) => h("button", { "aria-label": `Insert ${e}`, onclick: () => { close(); insert(e); } }, e)));

function showPhoto(m, i) {
  close();
  sheetBox?.remove();
  const p = m.photos[i];
  const n = m.photos.length;
  const turn = (d) => showPhoto(m, (i + d + n) % n);
  const view = (x) => (x.local ? h("img", { src: x.local, alt: "" }) : img("photos", x.id, `Photo from ${m.login}`));
  sheetBox = h("div", { class: "lg-box", role: "dialog", "aria-label": `Photo from ${m.login}`, onkeydown: (e) => { if (n > 1 && e.key === "ArrowLeft") turn(-1); if (n > 1 && e.key === "ArrowRight") turn(1); } },
    h("div", { class: "lg-sh" }, avatar(m.account), h("b", null, m.login), h("time", null, n > 1 ? `${i + 1} of ${n}` : clock(m.at)), h("span", { class: "lg-sp" }),
      p.id && !m.hidden ? iconButton("external", "Open full size in a browser tab", () => post("open", { photo: p.id })) : null, iconButton("close", "Close (Esc)", shut, { "data-first": true })),
    h("div", { class: "lg-bi" }, view(p)),
    n > 1 ? h("div", { class: "lg-bn" }, iconButton("left", "Previous photo", () => turn(-1)), m.photos.map((x, k) => h("button", { class: `t${k === i ? " on" : ""}`, "aria-label": `Photo ${k + 1}`, onclick: () => showPhoto(m, k) }, view(x))), iconButton("right", "Next photo", () => turn(1))) : null);
  root.append(sheetBox);
  sheetBox.querySelector("[data-first]").focus({ preventScroll: true });
}

// ---- Writing

function insert(text, spaced) {
  if (!field) return;
  const at = field.selectionStart;
  const before = field.value.slice(0, at);
  const gap = spaced && before && !/\s$/.test(before) ? " " : "";
  field.value = (before + gap + text + field.value.slice(field.selectionEnd)).slice(0, MAX_TEXT);
  field.selectionStart = field.selectionEnd = at + gap.length + text.length;
  field.dispatchEvent(new Event("input"));
  field.focus();
}
function suggestNames() {
  if (pop?.classList.contains("at")) close();
  const m = /(?:^|\s)@([\w-]*)$/.exec(field.value.slice(0, field.selectionStart));
  if (!m || !S.rooms) return;
  const names = new Map();
  for (const room of [S.room, ...Object.keys(ROOMS)]) for (const x of [...shown(room)].reverse()) if (x.login && !mine(x) && !names.has(x.login)) names.set(x.login, x.account);
  const found = [...names].filter(([login]) => login.toLowerCase().startsWith(m[1].toLowerCase())).slice(0, 5);
  if (!found.length) return;
  open(null, { left: "10px", bottom: `${composer.offsetHeight + 16}px` }, "at", found.map(([login, account], i) => h("button", { class: `lg-it${i ? "" : " on"}`, onclick: () => {
    close();
    const at = field.selectionStart;
    const start = field.value.slice(0, at).replace(/@[\w-]*$/, `@${login} `);
    field.value = start + field.value.slice(at);
    field.selectionStart = field.selectionEnd = start.length;
    field.dispatchEvent(new Event("input"));
    field.focus();
  } }, avatar(account), login)));
}
function fieldKey(e) {
  if (e.isComposing) return;
  if (pop?.classList.contains("at")) {
    const all = [...pop.querySelectorAll(".lg-it")];
    const i = all.findIndex((x) => x.classList.contains("on"));
    if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      return all[i].click();
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      all[i].classList.remove("on");
      return all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length].classList.add("on");
    }
  }
  if (e.key === "ArrowUp" && !field.value && !draft().photos.length && !S.edit) {
    const last = shown(S.room).findLast((m) => mine(m) && m.text && !m.failed && !m.pending && Date.now() - m.at < EDIT_FOR);
    if (last) {
      e.preventDefault();
      edit(last);
    }
  } else if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    submit();
  }
}
function stop() {
  S.edit = S.reply = null;
  S.warn = false;
  drawComposer(true);
}
function edit(m) {
  S.reply = null;
  S.edit = { id: m.id, draft: m.text };
  drawComposer(true);
}
function replyTo(m) {
  S.edit = null;
  S.reply = m;
  drawComposer(true);
}

let locals = 0;
async function submit(sure = false) {
  const text = field?.value.trim() ?? "";
  const d = draft();
  if (S.busy || (!text && !d.photos.length)) return;
  close();
  if (!sure && SECRET.test(text)) {
    S.warn = true;
    return drawComposer(true);
  }
  if (S.edit) {
    try {
      await ask("edit", { message: S.edit.id, text, ...(sure && { sure: true }) }, true);
      stop();
    } catch (error) {
      if (error.code === "secret") S.warn = true;
      else toast(error.message);
      drawComposer(true);
    }
    return;
  }
  if (!S.you.agreed) return askRules("Agree and send", () => submit(sure));
  const m = {
    id: Number.MAX_SAFE_INTEGER - 1e6 + ++locals, room: S.room, account: S.you.id, login: S.you.login, at: Date.now(), text, pending: true, local: true, sure,
    photos: d.photos.map((p) => ({ local: p.url, blob: p.blob })), reply: S.reply && { id: S.reply.id, account: S.reply.account, login: S.reply.login, text: firstLine(S.reply) },
  };
  S.drafts[S.room] = { text: "", photos: [] };
  S.reply = null;
  S.warn = false;
  S.rooms[S.room].messages.push(m);
  drawList(m.id);
  drawComposer(true);
  toEnd();
  deliver(m);
}
async function deliver(m) {
  m.pending = true;
  m.failed = null;
  drawList();
  try {
    for (const p of m.photos) p.id ??= await upload(p.blob);
    const { id } = await ask("send", { room: m.room, text: m.text, ...(m.reply && { reply: m.reply.id }), ...(m.photos.length && { photos: m.photos.map((p) => p.id) }), ...(m.sure && { sure: true }) }, true);
    const all = S.rooms[m.room].messages;
    // The server's own copy is there already, or takes this one's place when it comes.
    if (!all.some((x) => x.id === id)) m.sent = id;
    else if (all.includes(m)) all.splice(all.indexOf(m), 1);
  } catch (error) {
    m.pending = false;
    if (error.code === "secret") {
      m.sure = false;
      m.failed = "This looks like a secret key.";
    } else if (error.code === "slow_down") {
      m.failed = "That was quick.";
      S.slow = true;
      drawComposer();
      setTimeout(() => { S.slow = false; drawComposer(); }, 5000);
    } else m.failed = error.code === "offline" ? "Not sent." : `${error.message}`;
    // An upload the server has let go of is made again.
    if (error.code === "not_found") for (const p of m.photos) delete p.id;
  }
  drawList();
}
function retry(m) {
  if (m.failed === "This looks like a secret key.") {
    S.drafts[m.room] = { text: m.text, photos: m.photos.map((p) => ({ url: p.local, blob: p.blob })) };
    S.warn = true;
    drop(m);
    return drawComposer(true);
  }
  m.at = Date.now();
  deliver(m);
}
function drop(m) {
  const all = S.rooms[m.room].messages;
  if (all.includes(m)) all.splice(all.indexOf(m), 1);
  drawList();
}
function askRules(label, then) {
  sheet("Before your first message", rules(), h("p", { class: "lg-fine" }, "Messages stay for 30 days. You can delete yours at any time."),
    buttons(plain("Not now", shut), h("button", { class: "lg-gh", onclick: async () => {
      if ((await ask("agree")) === null) return;
      S.you = { ...S.you, agreed: true };
      shut();
      then();
    } }, label)));
}

// ---- Photos

/** Redraws a picture at a fitting size. What the file said about itself (place, camera, name) does not come along. */
async function shrink(blob) {
  const source = await createImageBitmap(blob);
  try {
    for (let side = 1600; side >= 400; side = Math.round(side * 0.75)) {
      const k = Math.min(1, side / Math.max(source.width, source.height));
      const canvas = h("canvas", { width: Math.max(1, Math.round(source.width * k)), height: Math.max(1, Math.round(source.height * k)) });
      canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.86, 0.72, 0.58]) {
        const out = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", quality));
        if (out?.type === "image/webp" && out.size <= MAX_PHOTO) return out;
      }
    }
  } finally {
    source.close();
  }
  throw new Error("too large");
}
async function addFiles(files) {
  if (!field || S.edit) return;
  if (!S.photosOn) return toast("Photos are off for now");
  const room = S.room;
  const good = [...files].filter((f) => /^image\/(png|jpeg|webp)$/.test(f.type) && f.size < 40e6);
  if (good.length < files.length) toast("Only PNG, JPEG and WebP pictures");
  for (const f of good) {
    const d = S.drafts[room];
    if (d.photos.length >= MAX_PHOTOS) return toast("Up to 4 photos in a message");
    try {
      const blob = await shrink(f);
      if (S.drafts[room].photos.length < MAX_PHOTOS) S.drafts[room].photos.push({ blob, url: URL.createObjectURL(blob) });
    } catch {
      toast("This picture could not be read");
    }
    if (S.room === room) drawComposer(true);
  }
}
const must = (answer) => {
  if (answer?.ok) return answer.ok;
  throw answer?.error ?? { code: "offline", message: "You are offline." };
};
async function upload(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const parts = Math.ceil(bytes.length / PART);
  const { upload: id } = must(await post("upload", { parts }));
  for (let n = 0; n < parts; n++) {
    const part = bytes.subarray(n * PART, (n + 1) * PART);
    let binary = "";
    for (let i = 0; i < part.length; i += 8192) binary += String.fromCharCode(...part.subarray(i, i + 8192));
    must(await post("part", { upload: id, n, data: btoa(binary) }));
  }
  return must(await post("finish", { upload: id })).photo.id;
}

// ---- Doing

function read(room) {
  const last = (S.rooms?.[room].messages ?? []).findLast((m) => !m.local);
  if (!last || last.id <= (S.seen[room] ?? 0)) return;
  S.seen = { ...S.seen, [room]: last.id };
  post("seen", { room, message: last.id });
}
function enter(room) {
  close();
  shut();
  S.edit = S.reply = null;
  S.warn = false;
  S.room = room;
  S.away = 0;
  S.divider[room] = unread(room).length ? S.seen[room] ?? 0 : 0;
  read(room);
  rows = new Map();
  drawHead();
  drawList();
  drawComposer(true);
  toEnd();
}
async function older() {
  if (S.loadingMore) return;
  S.loadingMore = true;
  const room = S.room;
  const page = await ask("history", { room, before: S.rooms[room].messages[0].id });
  S.loadingMore = false;
  if (!page) return;
  const have = new Set(S.rooms[room].messages.map((m) => m.id));
  S.rooms[room] = { messages: [...page.messages.filter((m) => !have.has(m.id)), ...S.rooms[room].messages], more: page.more };
  if (S.room === room) drawList("older");
}
function goTo(id) {
  const row = list.querySelector(`[data-id="${Number(id)}"]`);
  if (!row) return toast("That message is further up");
  row.scrollIntoView({ block: "center" });
  row.classList.add("hot");
  setTimeout(() => row.classList.remove("hot"), 1200);
}
async function react(m, emoji, on) {
  if (!S.you) return toast("Sign in to react");
  if (!S.you.agreed) return askRules("Agree and react", () => react(m, emoji, on));
  if (await ask("react", { message: m.id, emoji, on })) close();
}
async function signIn() {
  S.busy = true;
  drawComposer();
  let answer;
  try {
    answer = await post("signIn");
  } catch {
    answer = null;
  }
  S.busy = false;
  if (answer?.ok) S.auth = answer.ok;
  else toast(answer?.error?.message ?? "The Lounge cannot be reached. Try again.");
  drawComposer();
}
function drawAll() {
  drawHead();
  drawList();
  drawAgents();
  drawComposer();
}

// ---- What the server tells

async function loadRooms() {
  const got = await whole(await post("rooms"));
  if (!got) return;
  const waiting = S.rooms ? Object.values(S.rooms).flatMap((r) => r.messages.filter((m) => m.local && !m.sent)) : [];
  S.rooms = got.rooms;
  for (const m of waiting) S.rooms[m.room].messages.push(m);
  Object.assign(S, { you: got.you, photosOn: got.photos, writing: got.writing, online: got.online, reports: got.reports, conn: "on" });
  if (S.divider[S.room] === undefined) S.divider[S.room] = S.seen[S.room] && unread(S.room).length ? S.seen[S.room] : 0;
  read(S.room);
  drawAll();
  toEnd();
}
const find = (id) => {
  for (const r of Object.values(S.rooms ?? {})) {
    const m = r.messages.find((x) => x.id === id);
    if (m) return m;
  }
  return null;
};
const unquote = (gone) => {
  for (const r of Object.values(S.rooms)) for (const m of r.messages) if (m.reply && gone(m.reply)) m.reply = { ...m.reply, account: null, login: null, text: null };
};
const on = {
  rooms: () => loadRooms(),
  conn({ conn }) {
    S.conn = conn;
    drawHead();
  },
  auth({ auth, message: why }) {
    S.auth = auth;
    if (auth.state !== "in") S.you = null;
    else S.welcome = document.hasFocus();
    if (why) toast(why);
    rows = new Map();
    drawAll();
  },
  agents({ agents }) {
    S.agents = agents;
    drawAgents();
  },
  online({ online }) {
    S.online = online;
    drawHead();
  },
  you({ you }) {
    S.you = you;
    drawComposer();
  },
  switch({ photos: p, writing }) {
    S.photosOn = p;
    S.writing = writing;
    for (const url of p ? [] : [...pictures.keys()].filter((k) => k.startsWith("photos/"))) pictures.delete(url);
    // The rooms come again, with the pictures or without.
    post("front", { on: true, again: true }).catch(() => {});
  },
  reports({ reports }) {
    S.reports = reports;
    drawHead();
  },
  message({ message: m }) {
    const all = S.rooms?.[m.room]?.messages;
    if (!all || all.some((x) => x.id === m.id)) return;
    const own = mine(m) ? all.findIndex((x) => x.local && (x.sent === m.id || (!x.sent && !x.failed && x.text === m.text))) : -1;
    if (own >= 0) all.splice(own, 1);
    const first = all.findIndex((x) => x.local);
    all.splice(first < 0 ? all.length : first, 0, m);
    if (all.length > 600) {
      all.splice(0, all.length - 500);
      S.rooms[m.room].more = true;
    }
    if (m.room !== S.room) return drawHead();
    const end = atEnd();
    drawList(m.id);
    if (end || mine(m)) toEnd();
    else if (!isBlocked(m.account)) {
      S.away++;
      drawJump();
    }
    read(S.room);
  },
  changed({ message: m }) {
    const old = find(m.id);
    if (!old) return;
    // Names come along, but which reactions are yours only you know.
    for (const [e, r] of Object.entries(m.reactions ?? {})) r.mine = !!old.reactions?.[e]?.mine;
    for (const key of Object.keys(old)) delete old[key];
    Object.assign(old, m);
    if (m.hidden && m.text === undefined) unquote((q) => q.id === m.id);
    drawList();
  },
  deleted({ messages }) {
    if (!S.rooms) return;
    const ids = new Set(messages);
    for (const r of Object.values(S.rooms)) for (const m of r.messages) {
      if (!ids.has(m.id)) continue;
      for (const key of ["text", "photos", "card", "reactions", "hidden", "blurred", "reply"]) delete m[key];
      m.deleted = true;
    }
    unquote((q) => ids.has(q.id));
    if (ids.has(S.reply?.id) || ids.has(S.edit?.id)) stop();
    drawList();
  },
  left({ account }) {
    if (!S.rooms) return;
    for (const r of Object.values(S.rooms)) r.messages = r.messages.filter((m) => m.account !== account);
    unquote((q) => q.account === account);
    if (S.reply?.account === account) stop();
    drawList();
  },
  unreacted({ login, reactions }) {
    for (const [id, emoji] of reactions) {
      const r = find(id)?.reactions?.[emoji];
      if (r) Object.assign(r, { n: r.n - 1, who: r.who.filter((w) => w !== login) });
    }
    drawList();
  },
  reaction({ message: id, emoji, n, who, account, on: added }) {
    const m = find(id);
    if (!m || m.deleted) return;
    const mineToo = account === S.you?.id ? added : !!m.reactions?.[emoji]?.mine;
    m.reactions = { ...m.reactions, [emoji]: { n, who, mine: mineToo } };
    drawList();
  },
};
window.socode.onMessage((message) => {
  if (typeof message?.ev === "string" && Object.hasOwn(on, message.ev)) on[message.ev](message);
});

// ---- The page itself

file.addEventListener("change", () => {
  addFiles(file.files).finally(() => (file.value = ""));
});
root.addEventListener("paste", (e) => {
  if (e.clipboardData?.files.length) {
    e.preventDefault();
    addFiles([...e.clipboardData.files]);
  }
});
root.addEventListener("dragover", (e) => {
  e.preventDefault();
  if (field && e.dataTransfer.types.includes("Files")) root.classList.add("drop");
});
root.addEventListener("dragleave", (e) => {
  if (!root.contains(e.relatedTarget)) root.classList.remove("drop");
});
root.addEventListener("drop", (e) => {
  e.preventDefault();
  root.classList.remove("drop");
  addFiles([...e.dataTransfer.files]);
});
root.addEventListener("click", (e) => {
  if (pop && !pop.contains(e.target)) close();
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (pop) close();
  else if (sheetBox) shut();
  else if (S.edit || S.reply || S.warn) stop();
});
list.addEventListener("scroll", () => {
  if (S.away && atEnd()) {
    S.away = 0;
    drawJump();
  }
});

const front = () => post("front", { on: document.visibilityState === "visible" }).catch(() => {});
document.addEventListener("visibilitychange", front);
addEventListener("pagehide", () => void post("front", { on: false }).catch(() => {}));
setInterval(() => {
  if (document.visibilityState === "visible") front();
}, 20_000);
// "waiting 4m" and "47m ago" move on.
setInterval(async () => {
  if (document.visibilityState !== "visible" || S.conn !== "on") return;
  try {
    const { people } = await ask("people", {}, true);
    S.waiting = new Map(people.filter((p) => p.waiting).map((p) => [p.account, p.waiting]));
    drawList();
  } catch {
    // The next round tries again.
  }
}, 60_000);

(async () => {
  drawAll();
  const hello = await whole(await post("hello"));
  if (!hello || hello.error) return toast("The Lounge could not start. Close this panel and open it again.");
  Object.assign(S, { auth: hello.auth, options: hello.options, blocked: hello.blocked, seen: hello.seen, agents: hello.agents });
  drawAll();
  await loadRooms();
})();
