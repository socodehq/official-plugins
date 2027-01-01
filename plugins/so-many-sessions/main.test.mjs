// node --test main.test.mjs: which project the tab shows, against a small fake host.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("./main.js", import.meta.url), "utf8");
const settle = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
let copies = 0;

async function start({ focused = "/a", slow = {}, visible = true, more = [] } = {}) {
  const { default: activate } = await import(`data:text/javascript,${encodeURIComponent(`${source}\n// ${copies++}`)}`);
  const events = {};
  const removed = [];
  let factory;
  const tree = (type, props, ...children) => ({ type, props: props || {}, children: children.flat(9).filter(Boolean) });
  const session = (id, root, checkout) => ({ id, title: `Session ${id}`, provider: "claude", status: "idle", checkout: checkout || root, updatedAt: 1 });
  const byProject = { "/a": [session("1", "/a"), session("2", "/a", "/wt/a2")], "/b": [session("3", "/b")] };
  byProject["/a"].push(...more);
  let asked = 0;
  const host = {
    ui: { h: tree },
    views: { handle: (_, fn) => (factory = fn) },
    events: { on: (name, fn) => (events[name] = fn) },
    workspace: {
      readContext: async () => ({ project: focused }),
      worktrees: async ({ project }) => ({
        worktrees: [{ path: project, branch: "main", main: true }, ...(project === "/a" ? [{ path: "/wt/a2", branch: "a2", main: false }] : [])],
      }),
      removeWorktree: async (params) => void removed.push(params),
    },
    project: { list: async () => ({ projects: ["/a", "/b"].map((root) => ({ id: root, name: root.slice(1), root })) }) },
    agents: {
      sessions: async ({ project }) => {
        await settle(slow[project] || 0);
        return { sessions: byProject[project] };
      },
      transcript: async ({ session: id }) => ({ messages: id.startsWith("empty") ? [] : [{ role: "user", text: "Do it" }] }),
      ask: async () => (asked++, { text: "can_close\nDone." }),
      archive: async ({ session: id }) => {
        for (const root of Object.keys(byProject)) byProject[root] = byProject[root].filter((s) => s.id !== id);
      },
    },
    settings: { get: async () => ({ values: {} }) },
    storage: { get: async () => ({}), set: async () => ({}), delete: async () => ({}) },
  };
  activate(host);
  const view = { visible, update() {} };
  const handle = factory(view);
  const all = (node, found = []) => {
    if (node && node.type) {
      found.push(node);
      node.children.forEach((child) => all(child, found));
    }
    return found;
  };
  const nodes = () => all(handle.render());
  await settle();
  return {
    view,
    handle,
    removed,
    asked: () => asked,
    labels: () => nodes().map((n) => n.props.label).filter(Boolean),
    go: (project) => events["workspace.changed"]({ project }),
    cards: () => nodes().filter((n) => n.type === "Card").map((n) => n.props.key),
    menu: () => nodes().find((n) => n.type === "Select").props,
    press: (label, card) => {
      const within = card ? all(nodes().find((n) => n.props.key === card)) : nodes();
      within.find((n) => n.props.label === label).props.onPress();
    },
  };
}

test("shows the project the user is in and follows them", async () => {
  const tab = await start();
  assert.deepEqual(tab.cards().sort(), ["s1", "s2"]);
  assert.equal(tab.menu().value, "/a");
  tab.go("/b");
  await settle();
  assert.deepEqual(tab.cards(), ["s3"]);
  assert.equal(tab.menu().value, "/b");
});

test("a chosen project stays until the user moves to another", async () => {
  const tab = await start();
  tab.menu().onChange("/b");
  await settle();
  // The same project again: a file was opened, say.
  tab.go("/a");
  await settle();
  assert.deepEqual(tab.cards(), ["s3"]);
  tab.go("/b");
  tab.go("/a");
  await settle();
  assert.deepEqual(tab.cards().sort(), ["s1", "s2"]);
});

test("a slow answer for the project left behind is dropped", async () => {
  const tab = await start({ slow: { "/a": 80 } });
  tab.go("/b");
  await settle(150);
  assert.deepEqual(tab.cards(), ["s3"]);
});

test("a hidden tab catches up when it shows", async () => {
  const tab = await start();
  tab.view.visible = false;
  tab.go("/b");
  await settle();
  assert.equal(tab.menu().value, "/a");
  tab.view.visible = true;
  tab.handle.visibility(true);
  await settle();
  assert.deepEqual(tab.cards(), ["s3"]);
});

test("outside any project the user chooses one", async () => {
  const tab = await start({ focused: "" });
  assert.deepEqual(tab.cards(), []);
  tab.menu().onChange("/b");
  await settle();
  assert.deepEqual(tab.cards(), ["s3"]);
});

test("a worktree is deleted in its own project after moving on", async () => {
  const tab = await start();
  tab.press("Archive", "s2");
  await settle();
  tab.press("Archive and delete worktree", "s2");
  tab.go("/b");
  await settle();
  assert.deepEqual(tab.removed, [{ project: "/a", path: "/wt/a2" }]);
  assert.deepEqual(tab.cards(), ["s3"]);
});

test("empty sessions are hidden however old they are", async () => {
  const row = (id, title, updatedAt) => ({ id, title, provider: "claude", status: "idle", checkout: "/a", updatedAt });
  const newer = Array.from({ length: 30 }, (_, ix) => row(`n${ix}`, `Work ${ix}`, 1000 + ix));
  const older = Array.from({ length: 12 }, (_, ix) => row(`empty${ix}`, "New session", 0));
  const tab = await start({ more: [...newer, ...older, row("draft", "New session", 0)] });
  // 2 + 30 + the untitled one with a message; none of the 12 empty ones.
  assert.ok(tab.labels().includes("All 33"), tab.labels().join());
  assert.ok(tab.labels().includes("Summarize 8 more"), tab.labels().join());
  assert.equal(tab.asked(), 25);
});
