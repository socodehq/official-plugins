// node --test main.test.mjs: what leaves this Mac and what the page may ask for,
// against a small fake host and server.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const source = read("./main.js");
const wait = setTimeout;
const settle = (ms = 15) => new Promise((resolve) => wait(resolve, ms));
// The plugin's own timers run as long as SOCode does; here they must not hold the test open.
for (const name of ["setTimeout", "setInterval"]) {
  const real = globalThis[name];
  globalThis[name] = (...args) => real(...args).unref();
}
const TOKEN = "t".repeat(43);
const PHOTO = "p".repeat(43);
let copies = 0;

async function start({ token = null, stored = {}, sessions = [], routes = {}, secrets: kept = {}, deaf = false, refuse = {} } = {}) {
  const { default: activate } = await import(`data:text/javascript,${encodeURIComponent(`${source}\n// ${copies++}`)}`);
  const calls = [];
  const sent = [];
  const posted = [];
  const events = {};
  const secrets = new Map([...(token ? [["session", token]] : []), ...Object.entries(kept)]);
  const store = new Map(Object.entries(stored));
  const sockets = [];
  let onMessage;
  const note = (op) => async (params) => (calls.push([op, params]), {});
  activate({
    storage: { get: async ({ key }) => ({ value: store.get(key) ?? null }), set: async ({ key, value }) => void store.set(key, value) },
    secrets: { get: async ({ name }) => ({ value: secrets.get(name) ?? null }), set: async ({ name, value }) => void secrets.set(name, value), delete: async ({ name }) => void secrets.delete(name) },
    agents: {
      sessions: async ({ all }) => ({ sessions: sessions.filter((s) => all || (s.project ?? "/w/front") === "/w/front") }),
      focus: async ({ session }) => {
        calls.push(["focus", session]);
        if (refuse.focus) throw Object.assign(new Error("no"), { code: "not_found" });
        return {};
      },
    },
    events: { on: (name, fn) => (events[name] = fn) },
    statusItem: { update: note("status") },
    notifications: { show: note("notice") },
    clipboard: { write: note("copy") },
    workspace: { openUrl: note("open") },
    log: { warn: note("log"), error: note("log") },
    panel: { post: async ({ message }) => void posted.push(message) },
    panels: { onMessage: (_, fn) => (onMessage = fn) },
    net: {
      fetch: async (request) => {
        calls.push(["fetch", request]);
        const route = routes[`${request.method} ${new URL(request.url).pathname}`];
        return { status: 404, headers: {}, body: "{}", encoding: "utf8", ...(typeof route === "function" ? route(request) : route) };
      },
      connect: async (request) => {
        if (refuse.now) throw Object.assign(new Error("refused"), { code: "action_failed" });
        calls.push(["connect", request]);
        const socket = {
          open: true,
          close: async () => void (socket.open = false),
          send: async (text) => {
            const ask = JSON.parse(text);
            sent.push(ask);
            if (deaf) return;
            const ok = ask.op === "state" ? { rooms: { general: { messages: [], more: false } } } : {};
            queueMicrotask(() => request.onMessage(JSON.stringify({ re: ask.re, ok })));
          },
          hear: (event) => request.onMessage(JSON.stringify(event)),
          drop: (code) => ((socket.open = false), request.onClose({ code })),
        };
        sockets.push(socket);
        return socket;
      },
    },
  });
  await settle();
  const ask = (message) => onMessage(message, { view: "v" });
  return { ask, calls, sent, posted, events, secrets, store, sockets, of: (op) => calls.filter(([name]) => name === op).map(([, params]) => params) };
}

test("a guest connects only once the panel is open", async () => {
  const p = await start();
  assert.equal(p.sockets.length, 0);
  const hello = await p.ask({ op: "hello" });
  await settle();
  assert.deepEqual([hello.auth, p.sockets.length], [{ state: "out" }, 1]);
  assert.equal(p.of("connect")[0].headers, undefined);
});

test("the page never gets the sign-in, and it goes to the Lounge's server only", async () => {
  const p = await start({ token: TOKEN });
  const answers = [await p.ask({ op: "hello" }), await p.ask({ op: "rooms" }), await p.ask({ op: "ask", ask: { op: "people" } })];
  await p.ask({ op: "upload", parts: 1 });
  await settle();
  assert.ok(!JSON.stringify([answers, p.posted]).includes(TOKEN));
  for (const { url } of [...p.of("connect"), ...p.of("fetch")]) assert.equal(new URL(url).host, "chat.socode.dev");
  assert.equal(p.of("connect")[0].headers.Authorization, `Bearer ${TOKEN}`);
});

test("nothing about your agents is sent, and that you wait only when you say so", async () => {
  const p = await start({ token: TOKEN, sessions: [{ id: "s1", title: "Secret project", status: "running" }] });
  const hello = await p.ask({ op: "hello" });
  await settle();
  assert.equal(hello.agents[0].title, "Secret project");
  await p.events["agent.statusChanged"]({ session: "s1", status: "running" });
  await settle();
  assert.ok(p.sent.length && p.sent.every((m) => !m.waiting));
  await p.ask({ op: "options", options: { share: true } });
  await settle();
  assert.equal(p.sent.at(-1).waiting, true);
  const out = JSON.stringify([p.sent, p.of("fetch"), p.of("connect")]);
  assert.ok(!/Secret project|"s1"/.test(out));
});

test("the page may only ask for what is listed, with the fields that belong to it", async () => {
  const p = await start({ token: TOKEN });
  await p.ask({ op: "hello" });
  await settle();
  const before = p.sent.length;
  for (const op of ["state", "__proto__", "constructor", "toString", undefined]) assert.equal((await p.ask({ op: "ask", ask: { op } })).error.code, "invalid");
  assert.equal((await p.ask({ op: "ask" })).error.code, "invalid");
  for (const op of ["constructor", "__proto__", 5, undefined]) assert.equal(await p.ask({ op }), null);
  assert.equal(p.sent.length, before);
  await p.ask({ op: "ask", ask: { op: "send", room: "general", text: "hi", re: 1, visible: false } });
  const { re, ...message } = p.sent.at(-1);
  assert.deepEqual(message, { op: "send", room: "general", text: "hi" });
});

test("only plain https addresses open", async () => {
  const p = await start();
  for (const url of ["http://example.com", "javascript:alert(1)", "file:///etc/passwd", "https://a@example.com/", "https://example.com\\@evil.test", "https://example.com/a b", "socode://x", 5]) {
    assert.equal(await p.ask({ op: "open", url }), false, String(url));
  }
  assert.equal(await p.ask({ op: "open", login: "../x" }), false);
  assert.equal(await p.ask({ op: "open", photo: "../../x" }), false);
  await p.ask({ op: "open", url: "https://example.com/@ada" });
  await p.ask({ op: "open", login: "ada" });
  await p.ask({ op: "open", photo: PHOTO });
  assert.deepEqual(p.of("open").map((o) => o.url), ["https://example.com/@ada", "https://github.com/ada", `https://chat.socode.dev/v1/photos/${PHOTO}`]);
});

test("pictures are asked for by id only, and only pictures come back", async () => {
  const routes = {
    "GET /v1/avatars/7": { status: 200, encoding: "base64", body: "x".repeat(100_000), headers: { "Content-Type": "image/png" } },
    "GET /v1/avatars/8": { status: 200, encoding: "utf8", body: "<svg>", headers: { "content-type": "image/svg+xml" } },
  };
  const p = await start({ routes });
  for (const [kind, id] of [["avatars", "7/../x"], ["avatars", -1], ["photos", "../session"], ["session", 7]]) assert.equal(await p.ask({ op: "image", kind, id, at: 0 }), null);
  assert.equal(p.of("fetch").length, 0);
  const first = await p.ask({ op: "image", kind: "avatars", id: 7, at: 0 });
  const rest = await p.ask({ op: "image", kind: "avatars", id: 7, at: 90_000 });
  assert.deepEqual([first.size, first.data.length, rest.data.length, p.of("fetch").length], [100_000, 45_000, 10_000, 1]);
  assert.equal(await p.ask({ op: "image", kind: "avatars", id: 8, at: 0 }), null);
});

test("a page that opens again gets the rooms as they are now", async () => {
  const p = await start({ token: TOKEN });
  await p.ask({ op: "hello" });
  await settle();
  const states = p.sent.filter((m) => m.op === "state" && m.rooms).length;
  await p.ask({ op: "hello" });
  await settle();
  assert.equal(p.sent.filter((m) => m.op === "state" && m.rooms).length, states + 1);
});

test("a page hidden for a moment keeps its connection, and one that left loses it", async () => {
  const p = await start();
  await p.ask({ op: "hello" });
  await settle();
  const updates = p.of("status").length;
  for (let i = 0; i < 5; i++) {
    await p.ask({ op: "front", on: false });
    await settle();
    await p.ask({ op: "front", on: true });
  }
  await settle(3200);
  assert.deepEqual([p.sockets.length, p.sockets[0].open, p.of("status").length], [1, true, updates]);
  await p.ask({ op: "front", on: false });
  await settle(3200);
  assert.equal(p.sockets[0].open, false);
});

test("an agent that stopped while the page was hidden, or unheard, is not shown as working", async () => {
  const sessions = [{ id: "s1", title: "Fix it", status: "running" }];
  const p = await start({ sessions });
  const shown = () => p.posted.filter((m) => m.ev === "agents").at(-1)?.agents.map((a) => a.state);
  assert.equal((await p.ask({ op: "hello" })).agents[0].state, "working");
  await p.ask({ op: "front", on: false });
  await settle(3200);
  sessions[0].status = "idle";
  await p.events["agent.statusChanged"]({ session: "s1", status: "idle" });
  await p.ask({ op: "front", on: true });
  await settle();
  assert.deepEqual(shown(), ["done"]);
  await p.events["agent.statusChanged"]({ session: "s1", status: "running" });
  assert.deepEqual(shown(), ["working"]);
  await settle(5200);
  assert.deepEqual(shown(), ["done"], "SOCode says so, though no event came");
  await p.events["agent.statusChanged"]({ session: "s1", status: "archived" });
  assert.deepEqual(shown(), []);
});

test("agents of every project show, the most urgent first, and a click opens the chat", async () => {
  const sessions = [
    { id: "s1", title: "Here", status: "running", project: "/w/front" },
    { id: "s2", title: "There", status: "running", project: "/w/other" },
    { id: "s3", title: "Asks", status: "waiting", project: "/w/other" },
    { id: "s4", title: "Quiet", status: "idle", project: "/w/other" },
  ];
  const refuse = {};
  const p = await start({ sessions, refuse });
  const { agents } = await p.ask({ op: "hello" });
  assert.deepEqual(agents.map((a) => [a.id, a.state, a.project]), [["s3", "approval", "other"], ["s1", "working", ""], ["s2", "working", "other"]]);
  for (const s of sessions) s.status = "idle";
  for (const s of ["s1", "s2", "s3"]) await p.events["agent.statusChanged"]({ session: s, status: "idle" });
  const left = (strip) => strip.map((a) => a.id).sort();
  assert.deepEqual(left(await p.ask({ op: "openAgent", id: "s2" })), ["s1", "s3"], "seen, so it leaves");
  assert.deepEqual(p.calls.filter(([op]) => op === "focus"), [["focus", "s2"]]);
  await p.ask({ op: "openAgent", id: "made up" });
  assert.equal(p.calls.filter(([op]) => op === "focus").length, 1, "only agents it shows");
  refuse.focus = true;
  assert.equal((await p.ask({ op: "openAgent", id: "s1" })).error.code, "agent");
  assert.deepEqual(left(await p.ask({ op: "dismiss", id: "s3" })), ["s1"]);
  assert.deepEqual(await p.ask({ op: "dismiss" }), []);
});

test("the rooms come again when the page asks for them", async () => {
  const p = await start();
  await p.ask({ op: "hello" });
  await settle();
  const states = p.sent.length;
  await p.ask({ op: "front", on: true, again: true });
  await settle();
  assert.deepEqual([p.sent.length, p.sent.at(-1).rooms], [states + 1, true]);
});

test("a mention shows a notice and a count, unless you blocked who wrote it", async () => {
  const p = await start({ token: TOKEN, stored: { blocked: [{ account: 9, login: "spam" }] } });
  const mention = (account, login) => p.sockets[0].hear({ ev: "mention", room: "general", message: 1, account, login, text: "hey\n\n@you" });
  mention(9, "spam");
  assert.equal(p.of("notice").length, 0);
  mention(2, "ada");
  assert.deepEqual(p.of("notice"), [{ title: "ada mentioned you in #general", body: "hey @you" }]);
  assert.equal(p.of("status").at(-1).text, "Lounge: 1 mention");
  mention(3, "bob");
  assert.equal(p.of("notice").length, 1, "one notice a minute");
  assert.equal(p.of("status").at(-1).text, "Lounge: 2 mentions");
  await p.ask({ op: "hello" });
  assert.equal(p.of("status").at(-1).text, "Lounge");
});

test("a connection that never brings the rooms is tried ever more slowly", async () => {
  const p = await start({ deaf: true });
  await p.ask({ op: "hello" });
  for (const end = Date.now() + 4500; Date.now() < end; await settle(50)) if (p.sockets.at(-1).open) p.sockets.at(-1).drop(1009);
  assert.ok(p.sockets.length <= 3, String(p.sockets.length));
});

test("a sign-in the server ended is thrown away", async () => {
  const p = await start({ token: TOKEN });
  await p.ask({ op: "hello" });
  await settle();
  p.sockets[0].drop(4001);
  await settle();
  assert.equal(p.secrets.size, 0);
  assert.equal(p.of("connect").at(-1).headers, undefined);
  assert.ok(p.posted.some((m) => m.ev === "auth" && m.auth.state === "out"));
});

test("a sign-in that ended while the Mac was offline is noticed after all", async () => {
  const refuse = {};
  let status = 0;
  const p = await start({ token: TOKEN, refuse, routes: { "POST /v1/photos": () => { if (!status) throw new Error("offline"); return { status }; } } });
  await p.ask({ op: "hello" });
  await settle();
  refuse.now = true;
  p.sockets[0].drop(1006);
  await settle(1400);
  assert.equal(p.secrets.size, 1, "being offline signs nobody out");
  status = 401;
  await settle(2800);
  assert.equal(p.secrets.size, 0);
});

test("signing out without a connection still ends the sign-in on the server later", async () => {
  const p = await start({ token: TOKEN, routes: { "DELETE /v1/session": () => { throw new Error("offline"); } } });
  await p.ask({ op: "signOut" });
  assert.deepEqual([...p.secrets.keys()], ["ended"]);
  assert.equal((await p.ask({ op: "hello" })).auth.state, "out");
  const q = await start({ secrets: { ended: TOKEN }, routes: { "DELETE /v1/session": { status: 204 } } });
  await settle();
  assert.equal(q.of("fetch").find((f) => f.method === "DELETE").headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(q.secrets.size, 0);
  assert.equal((await q.ask({ op: "hello" })).auth.state, "out");
});

test("the seal of a large answer goes back with the next request", async () => {
  const p = await start();
  await p.ask({ op: "hello" });
  await settle();
  p.sockets[0].hear({ re: 999, seal: "s1", ok: {} });
  await p.ask({ op: "ask", ask: { op: "people" } });
  assert.equal(p.sent.at(-1).got, "s1");
});

test("large answers come in slices that fit a panel message", async () => {
  const sessions = Array.from({ length: 20 }, (_, i) => ({ id: `s${i}`, title: "ş".repeat(120), status: "running" }));
  const p = await start({ sessions, stored: { blocked: Array.from({ length: 500 }, (_, i) => ({ account: i + 1, login: "x".repeat(39) })) } });
  const { parcel, size } = await p.ask({ op: "hello" });
  let text = "";
  while (text.length < size) {
    const slice = await p.ask({ op: "parcel", id: parcel, at: text.length });
    assert.ok(Buffer.byteLength(JSON.stringify(slice)) < 64 * 1024);
    text += slice;
  }
  assert.equal(JSON.parse(text).blocked.length, 500);
  assert.equal(await p.ask({ op: "parcel", id: parcel, at: 0 }), null);
});

test("the log never repeats what was written", async () => {
  const p = await start({ routes: { "POST /v1/photos": () => { throw new Error(`private ${TOKEN}`); } } });
  assert.equal((await p.ask({ op: "upload", parts: 1 })).error.code, "offline");
  assert.ok(!JSON.stringify(p.of("log")).includes("private"));
});

test("the page has no way to put HTML or code on itself", () => {
  const page = read("./panel.js");
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|createContextualFragment|\bfetch\(|WebSocket|XMLHttpRequest/.test(page));
  const html = read("./panel.html");
  assert.match(html, /require-trusted-types-for 'script'/);
  assert.match(html, /default-src 'none'; script-src 'self';.* connect-src 'self';/);
});
