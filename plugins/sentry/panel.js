// The Sentry panel as people see it. It has no network and never sees a
// token: main.js answers what it asks for. Error texts come from strangers
// and are only ever put on the page as text.

const SVG = "http://www.w3.org/2000/svg";
const ICONS = {
  down: "M6 9l6 6 6-6", up: "M6 15l6-6 6 6", left: "M15 6l-6 6 6 6", right: "M9 6l6 6-6 6", refresh: "M20 11a8 8 0 1 0-2.3 6M20 5v6h-6", more: "M5.9 12a.9.9 0 1 1-1.8 0 .9.9 0 1 1 1.8 0zM12.9 12a.9.9 0 1 1-1.8 0 .9.9 0 1 1 1.8 0zM19.9 12a.9.9 0 1 1-1.8 0 .9.9 0 1 1 1.8 0z", search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  external: "M14 4h6v6M20 4l-9 9M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4", 
  alert: "M12 8v5M12 16.5h.01M10.3 4 2.9 17a2 2 0 0 0 1.7 3h14.8a2 2 0 0 0 1.7-3L13.700 4a2 2 0 0 0-3.400 0z", check: "M5 12.500l4.500 4.500L19 7.500", x: "M6 6l12 12M18 6 6 18", spark: "M12 3l1.900 5.100L19 10l-5.100 1.900L12 17l-1.900-5.100L5 10l5.100-1.900zM19 16v4M17 18h4",
  
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", file: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5", 
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.500 2", key: "M14 14a5 5 0 1 0-4.600-3L3 17.500V21h3.500v-2.500H9V16l1.500-1.500M15.500 8.500h.01", 
  out: "M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9", list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01", undo: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
  filter: "M4 7h10M18 7h2M4 17h2M10 17h10M16 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM8 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z", plus: "M12 5v14M5 12h14", user: "M12 11.500a3.750 3.750 0 1 0 0-7.500 3.750 3.750 0 0 0 0 7.500zM4.500 20c.8-3.600 3.700-5.500 7.500-5.500s6.700 1.900 7.500 5.500",
  users: "M9 11a3.250 3.250 0 1 0 0-6.500A3.250 3.250 0 0 0 9 11zM2.500 19c.6-3.200 3-5 6.500-5s5.900 1.800 6.500 5M15.500 4.800a3.250 3.250 0 0 1 0 5.900M18 14.300c1.900.7 3.100 2.300 3.500 4.700", archive: "M4 5h16v4H4zM5.500 9v10h13V9M10 13h4",
  branch: "M7 15V5M7 15a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5zM17 9a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM17 9c0 4-4 5-8 7", chat: "M5 5h14a1.500 1.500 0 0 1 1.500 1.500v9A1.500 1.500 0 0 1 19 17h-7l-4.500 3.500V17H5a1.500 1.500 0 0 1-1.500-1.500v-9A1.500 1.500 0 0 1 5 5z",
  diff: "M12 4v9M7.500 8.500h9M7.500 19h9", commit: "M12 15.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM3 12h5.500M15.500 12H21", pen: "M4 20l1-4.500L16 4.500l3.500 3.500L8.500 19zM14 6.500l3.500 3.500", plug: "M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4", package: "M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9", trend: "M4 17l5.500-5.500 4 4L20 9M15 9h5v5",
};

/** An element. Children are text or other elements. */
function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith("on")) el.addEventListener(name.slice(2), value);
    else if (name === "value") el.value = value;
    else el.setAttribute(name, value === true ? "" : String(value));
  }
  el.append(...flat(children));
  return el;
}
const flat = (children) => children.flat(9).filter((c) => c !== null && c !== undefined && c !== false && c !== "");
function svg(tag, props, ...children) {
  const el = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(props)) el.setAttribute(name, value);
  el.append(...children);
  return el;
}
const icon = (name) => svg("svg", { class: "i", viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", { d: ICONS[name] }));
const ib = (name, label, onclick, cls = "") => h("button", { class: `ib ${cls}`, title: label, "aria-label": label, onclick }, icon(name));
const btn = (label, onclick, { kind = "", glyph, disabled } = {}) => h("button", { class: `btn ${kind}`, onclick, disabled }, glyph && icon(glyph), label);
const pill = (label, tone = "") => h("span", { class: `pill ${tone}` }, label);
const dot = (tone = "") => h("span", { class: `dot ${tone}` });
const none = (glyph, title, more, ...actions) => h("div", { class: "none" }, icon(glyph), h("b", {}, title), more && h("p", {}, more), actions.length > 0 && h("div", { class: "row", style: "margin-top:12px" }, ...actions));
const section = (title, right, ...children) => h("section", { class: "sec" }, h("header", {}, h("h2", {}, title), h("span", { class: "sp" }), right), ...children);

// --- Words and numbers -----------------------------------------------------

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const amount = (n) => (!Number.isFinite(n) ? "–" : n >= 1e9 ? `${trim(n / 1e9)}B` : n >= 1e6 ? `${trim(n / 1e6)}M` : n >= 1e5 ? `${trim(n / 1e3)}K` : Math.round(n).toLocaleString("en-US"));
const trim = (n) => n.toFixed(1).replace(/\.0$/, "");
const many = (n, one, more = `${one}s`) => `${amount(n)} ${n === 1 ? one : more}`;
const percent = (part, whole) => (!whole || !part ? "0%" : (part / whole) * 100 < 0.01 ? "<0.01%" : `${((part / whole) * 100).toFixed(part / whole < 0.01 ? 2 : 1).replace(/\.0+$/, "")}%`);
function ago(t) {
  const d = Date.now() - t;
  return d < MINUTE ? "just now" : d < HOUR ? `${Math.floor(d / MINUTE)}m ago` : d < DAY ? `${Math.floor(d / HOUR)}h ago` : d < 30 * DAY ? `${Math.floor(d / DAY)}d ago` : new Date(t).toLocaleDateString("en-US", { day: "numeric", month: "short", year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}
const when = (t) => h("time", { class: "num", title: new Date(t).toLocaleString(), "data-at": t }, ago(t));
setInterval(() => document.querySelectorAll("time[data-at]").forEach((el) => (el.textContent = ago(+el.dataset.at))), 30_000);

// --- Asking main.js ----------------------------------------------------------

class Trouble extends Error {
  constructor(message, signIn) {
    super(message);
    this.signIn = signIn === true;
  }
}
async function ask(message) {
  const answer = await window.socode.post(message);
  if (answer.error !== undefined) throw new Trouble(answer.error, answer.signIn);
  if (!answer.pieces) return answer.value;
  let json = "";
  for (let n = 0; n < answer.pieces; n++) {
    const { piece } = await window.socode.post({ op: "part", id: answer.id, n });
    if (piece === null) throw new Trouble("The answer got lost on the way. Try again.");
    json += piece;
  }
  return JSON.parse(json);
}
const look = (name, args = {}, fresh = false) => ask({ op: "look", name, args, fresh });
const run = (name, args = {}) => ask({ op: "do", name, args });

/** Runs what a button does: the button waits, and trouble shows at the bottom. */
async function act(event, work, done) {
  const button = event?.currentTarget?.closest?.("button");
  if (button) button.disabled = true;
  try {
    const value = await work();
    if (done) toast(done, "ok");
    return value;
  } catch (error) {
    toast(error.message, "bad");
    return undefined;
  } finally {
    if (button) button.disabled = false;
  }
}
const press = (work, done) => (event) => void act(event, work, done);

// --- Over the page ---------------------------------------------------------------

let toasting = 0;
/** A line at the bottom; `action` is [label, what it does]. */
function toast(message, tone = "", action) {
  const gone = () => document.querySelector(".toast")?.remove();
  gone();
  clearTimeout(toasting);
  document.body.append(h("div", { class: `toast ${tone}`, role: "status" }, icon(tone === "bad" ? "alert" : "check"), h("span", { class: "wrapany" }, message), action && h("button", { class: "link strong", onclick: () => (gone(), void act(null, action[1])) }, action[0])));
  toasting = setTimeout(gone, tone === "bad" || action ? 9000 : 2600);
}

/** A question over the page. `yes` may fail: then it stays open and says why. */
function dialog({ title, body, yes, label, tone = "main", glyph }) {
  const before = document.activeElement;
  const close = () => {
    shade.remove();
    removeEventListener("keydown", keys, true);
    before?.focus?.();
  };
  const said = h("div", {});
  const ok = btn(label, async () => {
    ok.disabled = true;
    try {
      const keepOpen = await yes();
      if (keepOpen !== true) close();
    } catch (error) {
      said.replaceChildren(note("bad", error.message));
    }
    ok.disabled = false;
  }, { kind: tone, glyph });
  const card = h("div", { class: "dlg", role: "dialog", "aria-modal": "true", "aria-label": title }, h("h2", {}, title), ...flat([body]), said, h("div", { class: "foot" }, label !== "Done" && btn("Cancel", close, { kind: "quiet" }), ok));
  const shade = h("div", { class: "shade", onmousedown: (event) => event.target === shade && close() }, card);
  const keys = (event) => {
    if (event.key === "Escape") close();
    else if (event.key === "Tab") {
      const all = [...card.querySelectorAll("button:not(:disabled), input, textarea")];
      const edge = event.shiftKey ? all[0] : all.at(-1);
      if (document.activeElement !== edge) return;
      (event.shiftKey ? all.at(-1) : all[0])?.focus();
    } else return;
    event.preventDefault();
  };
  addEventListener("keydown", keys, true);
  document.body.append(shade);
  (card.querySelector("input, textarea") || ok).focus();
}
const note = (tone, ...content) => h("div", { class: `note ${tone}` }, icon(tone === "ok" ? "check" : "alert"), h("span", { class: "wrapany sel" }, ...content));

/** A menu under a button. Items: { label, run, glyph, on, right, dot }, "-" or { title }. */
function menu(anchor, items, { search = false, right = false } = {}) {
  const box = anchor.getBoundingClientRect();
  const close = () => {
    el.remove();
    removeEventListener("mousedown", away, true);
    removeEventListener("keydown", keys, true);
  };
  const away = (event) => !el.contains(event.target) && close();
  const list = h("div", { class: "scroll", role: "menu" });
  const draw = (needle = "") => {
    const shown = items.filter((item) => !needle || item.label?.toLowerCase().includes(needle));
    list.replaceChildren(...shown.slice(0, 300).map((item) => item === "-" ? h("hr", {}) : item.title ? h("h3", {}, item.title)
      : h("button", { class: `mi ${item.on ? "on" : ""}`, role: "menuitem", onclick: () => (close(), item.run()) }, item.glyph && icon(item.glyph), item.dot !== undefined && dot(item.dot), h("span", { class: "cut" }, item.label), item.right && h("span", { class: "num xs t3" }, item.right))));
    if (!shown.length) list.append(h("div", { class: "none s" }, "Nothing matches"));
  };
  const keys = (event) => {
    const all = [...list.querySelectorAll("button")];
    const at = all.indexOf(document.activeElement);
    if (event.key === "Escape") close(), anchor.focus();
    else if (event.key === "ArrowDown") all[(at + 1) % all.length]?.focus();
    else if (event.key === "ArrowUp") all[(at - 1 + all.length) % all.length]?.focus();
    else if (event.key === "Enter" && at < 0) all[0]?.click();
    else return;
    event.preventDefault();
  };
  const el = h("div", { class: "menu" }, search && h("label", { class: "field" }, icon("search"), h("input", { placeholder: "Search", oninput: (event) => draw(event.target.value.trim().toLowerCase()) })), list);
  draw();
  document.body.append(el);
  if (search) el.style.width = `${Math.min(330, innerWidth - 16)}px`;
  el.style.left = `${Math.max(8, Math.min(right ? box.right - el.offsetWidth : box.left, innerWidth - el.offsetWidth - 8))}px`;
  const below = box.bottom + 5;
  el.style.top = `${below + el.offsetHeight > innerHeight - 8 ? Math.max(8, box.top - el.offsetHeight - 5) : below}px`;
  setTimeout(() => addEventListener("mousedown", away, true));
  addEventListener("keydown", keys, true);
  (el.querySelector("input") || list.querySelector("button"))?.focus();
}
const choose = (label, items, options) => h("button", { class: "choose", "aria-haspopup": "menu", onclick: (event) => menu(event.currentTarget, items(), options) }, h("span", { class: "cut" }, label), icon("down"));
const segments = (now, options, change) => h("div", { class: "seg" }, ...options.map(([id, label]) => h("button", { "aria-pressed": String(id === now), onclick: () => id !== now && change(id) }, label)));

// --- Charts ------------------------------------------------------------------------

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const color = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
function surface(canvas) {
  const scale = devicePixelRatio || 1;
  const { clientWidth: w, clientHeight: height } = canvas;
  canvas.width = w * scale;
  canvas.height = height * scale;
  const g = canvas.getContext("2d");
  g.scale(scale, scale);
  return [g, w, height];
}
/** A smooth height at each x: through every value, never past one (monotone cubic). */
function curve(values, w) {
  if (values.length < 2) return () => values[0] || 0;
  const step = w / (values.length - 1);
  const rise = values.slice(1).map((v, i) => v - values[i]);
  const slope = values.map((_, i) => {
    const [a, b] = [rise[i - 1] ?? 0, rise[i] ?? 0];
    return a * b > 0 ? (2 * a * b) / (a + b) : 0;
  });
  return (x) => {
    const i = Math.min(values.length - 2, Math.max(0, Math.floor(x / step)));
    const t = Math.min(1, Math.max(0, x / step - i));
    return values[i] + t * (slope[i] + t * (3 * rise[i] - 2 * slope[i] - slope[i + 1] + t * (slope[i] + slope[i + 1] - 2 * rise[i])));
  };
}
/** SOCode's own dotted area, thinning out toward the floor. */
function area(canvas, values, tone, { line = 1.8, cell = 4, pad = 6 } = {}) {
  const [g, w, height] = surface(canvas);
  const top = Math.max(...values, 1);
  const at = curve(values, w);
  const y = (x) => height - 1 - (at(x) / top) * (height - pad - 1);
  g.fillStyle = color(tone);
  for (let x = 0, col = 0; x < w; x += cell, col++) {
    const from = y(x + cell / 2);
    for (let py = height - cell, r = 0; py > from; py -= cell, r++) {
      const strength = 1 - (py - from) / Math.max(30, height * 0.95);
      if (strength * 16 > BAYER[(r % 4) * 4 + (col % 4)]) g.globalAlpha = 0.25 + strength * 0.5, g.fillRect(x, py, cell - 1.5, cell - 1.5);
    }
  }
  g.globalAlpha = 1;
  g.strokeStyle = color(tone);
  g.lineWidth = line;
  g.lineJoin = "round";
  g.beginPath();
  for (let x = 0; x <= w; x += 2) g.lineTo(x, y(x));
  g.stroke();
}
function spark(values, tone = "--ac") {
  const canvas = h("canvas", { class: "spark", "aria-hidden": "true" });
  requestAnimationFrame(() => canvas.isConnected && area(canvas, values, tone, { line: 1.3, cell: 3, pad: 2 }));
  return canvas;
}
/** Counts over time as [chart, axis]. The pointer reads single values. */
function histogram({ values, from, step, unit, tone }) {
  const canvas = h("canvas", { role: "img", "aria-label": `${unit}s over time, at most ${amount(Math.max(...values))}` });
  const cross = h("div", { class: "cross", hidden: true });
  const tip = h("div", { class: "tip", hidden: true });
  const box = h("div", { class: "chart" }, canvas, cross, tip);
  new ResizeObserver(() => canvas.isConnected && area(canvas, values, tone)).observe(box);
  const label = (t, exact) => new Date(t).toLocaleString("en-US", step >= DAY ? { day: "numeric", month: "short" } : values.length * step > 2 * DAY ? { day: "numeric", month: "short", ...(exact && { hour: "2-digit", minute: "2-digit", hour12: false }) } : { hour: "2-digit", minute: "2-digit", hour12: false });
  box.onmousemove = (event) => {
    const w = box.clientWidth;
    const i = Math.min(values.length - 1, Math.max(0, Math.round(((event.clientX - box.getBoundingClientRect().left) / w) * (values.length - 1))));
    const x = (i / Math.max(1, values.length - 1)) * w;
    cross.hidden = tip.hidden = false;
    cross.style.left = `${x}px`;
    tip.replaceChildren(h("div", { class: "t2" }, label(from + i * step, true)), h("div", { class: "num strong" }, many(values[i], unit)));
    tip.style.left = `${Math.min(w - tip.offsetWidth, Math.max(0, x > w / 2 ? x - tip.offsetWidth - 8 : x + 8))}px`;
  };
  box.onmouseleave = () => (cross.hidden = tip.hidden = true);
  const marks = [0, 1, 2, 3].map((n) => label(from + Math.round((n / 3) * (values.length - 1)) * step));
  return [box, h("div", { class: "axis num" }, ...marks.map((m) => h("span", {}, m)))];
}

// --- State ---------------------------------------------------------------------

const TABS = [["issues", "Issues"], ["fixes", "Fixes"], ["projects", "Projects"]];
const FILTERS = [["unresolved", "Unresolved"], ["regressed", "Came back"], ["mine", "Assigned to me"], ["resolved", "Resolved"], ["archived", "Archived"]];
const SORTS = [["date", "Last seen"], ["new", "First seen"], ["freq", "Most events"], ["user", "Most users"], ["trends", "Trending"]];
const KINDS = [["all", "All kinds"], ["errors", "Errors"], ["performance", "Performance"]];
const SPANS = [["24h", "24h"], ["7d", "7d"], ["14d", "14d"], ["30d", "30d"]];
const SPOKEN = { "24h": "last 24 hours", "7d": "last 7 days", "14d": "last 14 days", "30d": "last 30 days" };
const MAX_BULK = 5;
// What became of a fix: [label, tone, what it means].
const FIX = {
  planning: ["Planning", "busy", "The agent looks for the cause and writes a plan. It changes nothing until you approve it."],
  working: ["Agent at work", "busy", "It works in its own worktree. You can go on with yours."],
  asks: ["Needs you", "warn", "The agent waits for your answer in its session."],
  planned: ["Plan ready", "warn", "Read it in the session, then approve it or say what to change."],
  ready: ["Ready to review", "ok", "Look at the diff and merge the worktree, then resolve the issue."],
  failed: ["Agent stopped", "bad", "It ended without a result. Its session says why."],
  resolved: ["Resolved", "ok", "You will hear about it if it comes back."],
  returned: ["Came back", "bad", "The fix did not hold. The next agent is told so."],
};
const NEEDS = ["asks", "planned", "ready", "failed", "returned"];

const KEEP = "sentry";
let kept = {};
try {
  kept = JSON.parse(localStorage.getItem(KEEP)) || {};
} catch {
  // The first time, or a page without storage.
}
const S = {
  state: null, tab: kept.tab || "issues", span: kept.span || "14d", filter: kept.filter || "unresolved", sort: kept.sort || "date", kind: kept.kind || "all",
  environment: "", words: "", only: "", looking: null,
  // Over the tabs: null, { issue }, { diff }, { connect } or "signin".
  page: null, back: [],
};
const keep = () => {
  try {
    localStorage.setItem(KEEP, JSON.stringify({ tab: S.tab, span: S.span, filter: S.filter, sort: S.sort, kind: S.kind }));
  } catch {
    // Kept for this page only.
  }
};
const baseName = (path) => String(path || "").split("/").filter(Boolean).pop() || "";
const linkOf = (root) => S.state.links.find((l) => l.root === root);
/** The project on the page: the one in front, or another the user looks at. */
const here = () => (S.looking && linkOf(S.looking) ? S.looking : S.state.focused);
const away = () => Boolean(S.state.focused) && here() !== S.state.focused;
const fixOf = (id) => S.state.fixes.find((f) => f.id === id);
function nameOf(root) {
  const same = S.state.links.filter((l) => baseName(l.root) === baseName(root)).length > 1;
  return same ? root.split("/").slice(-2).join("/") : baseName(root);
}

const known = new Map(); // the last answer to each question, so a page opens at once
const slots = new Set();

/** A place on the page that draws one answer: old at once, new when it is there. */
function slot(name, args, draw_, { waiting = () => skeleton(3), quiet = false } = {}) {
  const el = h("div", {});
  const key = `${name}|${JSON.stringify(args)}`;
  let drawn = "";
  const show = (value) => {
    const now = JSON.stringify(value);
    if (now === drawn) return;
    drawn = now;
    el.replaceChildren(...flat([draw_(value)]));
  };
  const me = {
    el, name,
    async load(fresh = false) {
      try {
        const value = await look(name, args, fresh);
        known.set(key, value);
        if (known.size > 150) known.delete(known.keys().next().value);
        show(value);
      } catch (error) {
        if (known.has(key)) return;
        drawn = "";
        el.replaceChildren(...(quiet ? [] : [trouble(error, () => {
          el.replaceChildren(waiting());
          void me.load(true);
        })]));
      }
    },
  };
  slots.add(me);
  if (known.has(key)) show(known.get(key));
  else el.append(...flat([waiting()]));
  void me.load();
  return el;
}
const trouble = (error, again) => none("alert", "Could not load this", error.message, btn("Try again", again, { kind: "sm" }), error.signIn && btn("Accounts", () => openTab("projects"), { kind: "sm quiet" }));
const skeleton = (rows, height = 30) => h("div", { class: "stack", "aria-label": "Loading" }, ...Array.from({ length: rows }, (_, n) => h("div", { class: "sk", style: `height:${height}px;width:${100 - (n % 4) * 9}%` })));
async function reload(fresh) {
  for (const s of slots) if (!s.el.isConnected) slots.delete(s);
  await Promise.all([...slots].map((s) => s.load(fresh)));
}

// --- The frame ------------------------------------------------------------------------

const app = document.getElementById("app");
const body = h("main", { class: "body" });
const MARK = "M13.91 2.505c-.873-1.448-2.972-1.448-3.844 0L6.904 7.92a15.478 15.478 0 0 1 8.53 12.811h-2.221A13.301 13.301 0 0 0 5.784 9.814l-2.926 5.06a7.65 7.65 0 0 1 4.435 5.848H2.194a.365.365 0 0 1-.298-.534l1.413-2.402a5.16 5.16 0 0 0-1.614-.913L.296 19.275a2.182 2.182 0 0 0 .812 2.999 2.24 2.24 0 0 0 1.086.288h6.983a9.322 9.322 0 0 0-3.845-8.318l1.11-1.922a11.47 11.47 0 0 1 4.95 10.24h5.915a17.242 17.242 0 0 0-7.885-15.28l2.244-3.845a.37.37 0 0 1 .504-.13c.255.14 9.75 16.708 9.928 16.9a.365.365 0 0 1-.327.543h-2.287c.029.612.029 1.223 0 1.831h2.297a2.206 2.206 0 0 0 1.922-3.31z";
const mark = () => svg("svg", { class: "mark", viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", { d: MARK }));

function openTab(tab) {
  S.page = null;
  S.back = [];
  S.tab = tab;
  keep();
  draw();
}
/** Opens a page over the tabs; Back returns to where the user was. */
function openPage(page) {
  S.back.push({ page: S.page, at: body.scrollTop });
  S.page = page;
  draw();
}
function goBack() {
  const last = S.back.pop() || { page: null, at: 0 };
  S.page = last.page;
  draw();
  body.scrollTop = last.at;
}
function showProject(root) {
  S.looking = root === S.state.focused ? null : root;
  S.only = S.words = S.environment = "";
  openTab("issues");
}

function draw() {
  const s = S.state;
  document.querySelector(".dockbar")?.remove();
  if (!s) return app.replaceChildren(h("div", { class: "page" }, skeleton(5)));
  if (!s.accounts.length || S.page === "signin") return app.replaceChildren(...flat([s.accounts.length > 0 && top(), h("main", { class: "body", style: "display:flex" }, signIn())]));
  body.scrollTop = 0;
  const { page } = S;
  const made = page?.connect ? connectPage(page) : page?.diff ? diffPage(page.diff) : page?.issue ? issuePage(page.issue) : { issues: issuesPage, fixes: fixesPage, projects: projectsPage }[S.tab]();
  const foot = page?.connect ? page.foot : null;
  body.replaceChildren(...flat([made]));
  app.replaceChildren(...flat([top(), !page && tabs(), (page?.issue || (!page && S.tab === "issues")) && strip(), body, foot]));
  return undefined;
}

const strip = () => away() && h("div", { class: "strip" }, h("span", { class: "cut" }, `You are in ${nameOf(S.state.focused)}. To open files of ${nameOf(here())}, go to it in SOCode.`), h("span", { class: "sp" }), btn(`Show ${nameOf(S.state.focused)}`, () => showProject(S.state.focused), { kind: "sm quiet" }));

function top() {
  const { page } = S;
  const refresh = ib("refresh", "Refresh", async () => {
    refresh.classList.add("spin");
    await Promise.all([hello(), reload(true), !page && S.tab === "issues" && L.load?.()]);
    refresh.classList.remove("spin");
  });
  if (!page) {
    return h("div", { class: "top" },
      h("button", { class: "pick", "aria-haspopup": "menu", title: "Show another project", onclick: (event) => projectMenu(event.currentTarget) }, mark(), h("span", { class: "cut" }, here() ? nameOf(here()) : "Sentry"), icon("down")),
      h("span", { class: "sp" }), S.tab !== "projects" && refresh, ib("plus", "Connect a project", () => openPage({ connect: true })));
  }
  const title = page === "signin" ? "Add an account" : page.connect ? "Connect a project" : page.diff ? fixOf(page.diff)?.branch || "Diff" : L.issues?.find((i) => i.id === page.issue)?.shortId || fixOf(page.issue)?.shortId || "Issue";
  const ids = page.issue ? (L.issues || []).map((i) => i.id) : [];
  const at = ids.indexOf(page.issue);
  const step = (by) => {
    S.page = { issue: ids[at + by] };
    draw();
  };
  const go = (glyph, label, by) => {
    const button = ib(glyph, label, () => step(by));
    button.disabled = !ids[at + by];
    return button;
  };
  return h("div", { class: "top" }, ib("left", "Back", goBack), h("span", { class: `cut ${page.issue || page.diff ? "mono" : ""}`, style: "font-weight:600;padding-left:4px" }, title), h("span", { class: "sp" }),
    page.issue && [at >= 0 && go("up", "Previous issue", -1), at >= 0 && go("down", "Next issue", 1), refresh, ib("external", "Open in Sentry", press(() => run("openSentry", { project: here(), id: page.issue })))]);
}

function projectMenu(anchor) {
  const { links, focused } = S.state;
  const item = (root) => ({ label: nameOf(root), on: root === here(), glyph: "folder", right: root === focused ? "You are here" : linkOf(root) ? "" : "Not connected", run: () => showProject(root) });
  const rest = links.map((l) => l.root).filter((root) => root !== focused).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  menu(anchor, [...(focused ? [item(focused)] : []), ...(rest.length ? [{ title: "Other connected projects" }, ...rest.map(item)] : []),
    "-", { label: "Connect a project", glyph: "plus", run: () => openPage({ connect: true }) }, { label: "Projects and accounts", glyph: "users", run: () => openTab("projects") }], { search: links.length > 8 });
}

function tabs() {
  const mine = S.state.fixes.filter((f) => f.project === here() && f.state !== "resolved");
  const hot = mine.some((f) => NEEDS.includes(f.state));
  return h("nav", { class: "tabs", role: "tablist" }, ...TABS.map(([id, label]) =>
    h("button", { class: "tab", role: "tab", "aria-selected": String(S.tab === id), onclick: () => S.tab !== id && openTab(id) }, label, id === "fixes" && mine.length > 0 && h("i", { class: hot ? "hot" : "" }, mine.length), id === "projects" && S.state.accounts.some((a) => a.ended) && h("b", { title: "An account has to sign in again" }))));
}

// --- Issues ------------------------------------------------------------------------------

// The list on the page: { key, issues, cursors, partial, signIn, load }.
const L = { key: "", issues: null, chosen: new Set() };
const question = () => ({ project: here(), filter: S.filter, kind: S.kind, words: S.words, sort: S.sort, period: S.span, environment: S.environment, only: S.only });

function issuesPage() {
  const project = here();
  if (!project) return none("folder", "No project is open", "Open one to see its Sentry issues.");
  const link = linkOf(project);
  if (!link) return unconnected(project);
  if (S.only && !link.projects.some((p) => p.key === S.only)) S.only = "";
  const list = h("div", { class: "issues" });
  const counts = h("div", {});
  const chart = h("div", {});
  const showChart = () => chart.replaceChildren(slot("stats", { project, period: S.span, only: S.only }, (found) => {
    if (!S.only) scope(found.by);
    return hero(found);
  }, { waiting: () => h("div", { class: "sk", style: "height:178px" }), quiet: true }));
  const pick = (only) => {
    S.only = only;
    scope(known.get(`stats|${JSON.stringify({ project, period: S.span, only: "" })}`)?.by);
    showChart();
    void load();
  };
  const scope = (by = {}) => counts.replaceChildren(...(link.projects.length < 2 ? [] : [h("div", { class: "scope" },
    h("button", { "aria-pressed": String(!S.only), onclick: () => pick("") }, "All"),
    ...link.projects.map((p) => h("button", { "aria-pressed": String(S.only === p.key), title: p.org, onclick: () => pick(p.key) }, p.slug, by[p.key] > 0 && h("span", { class: "num" }, amount(by[p.key])))))]));
  const hero = ({ series, from, step, total, before }) => series.length < 2 ? [] : [
    h("div", { class: "hero" }, h("div", {}, h("div", { class: "lbl" }, `Errors, ${SPOKEN[S.span]}`), h("div", { class: "row" }, h("div", { class: "big num" }, amount(total)),
      before > 0 && Math.abs(total - before) / before > 0.01 && h("span", { class: `delta num ${total > before ? "up" : "down"}`, title: `${amount(before)} in the period before` }, `${total > before ? "+" : "−"}${total / before > 10 ? ">900%" : percent(Math.abs(total - before), before)}`))),
      h("span", { class: "sp" }), spans()),
    histogram({ values: series, from, step, unit: "error", tone: "--ac" })];
  const spans = () => segments(S.span, SPANS, (span) => {
    S.span = span;
    keep();
    showChart();
    void load();
  });

  const search = h("input", { value: S.words, placeholder: "Search issues", spellcheck: "false", "aria-label": "Search issues", onkeydown: (event) => event.key === "Enter" && find(search.value), oninput: () => {
    clearTimeout(typing);
    typing = setTimeout(() => find(search.value), 450);
  } });
  let typing = 0;
  const find = (words) => {
    clearTimeout(typing);
    if (words.trim() === S.words) return;
    S.words = words.trim();
    void load();
  };
  const change = (changes) => {
    Object.assign(S, changes);
    keep();
    bar();
    void load();
  };
  const tools = h("div", { class: "find" });
  const bar = () => {
    const extra = S.sort !== "date" || S.kind !== "all" || S.environment;
    const filter = h("button", { class: "ib", title: "Sort and filter", "aria-label": "Sort and filter", "aria-haspopup": "menu", onclick: async (event) => {
      const anchor = event.currentTarget;
      const environments = await look("environments", { project }).catch(() => []);
      if (!anchor.isConnected) return;
      const group = (title, options, key) => [{ title }, ...options.map(([id, label]) => ({ label, on: S[key] === id, run: () => change({ [key]: id }) }))];
      menu(anchor, [...group("Sort by", SORTS, "sort"), ...group("Kind", KINDS, "kind"), ...(environments.length > 1 ? group("Environment", [["", "All environments"], ...environments.map((e) => [e, e])], "environment") : [])], { right: true });
    } }, icon("filter"), extra && h("span", { class: "on" }));
    tools.replaceChildren(choose(FILTERS.find(([id]) => id === S.filter)[1], () => FILTERS.map(([id, label]) => ({ label, on: id === S.filter, run: () => change({ filter: id }) }))), h("label", { class: "field" }, icon("search"), search), filter);
  };

  const key = () => JSON.stringify(question());
  let asked = 0;
  const load = async (more = false) => {
    const turn = ++asked;
    const mine = key();
    if (L.key !== mine) {
      Object.assign(L, { key: mine, issues: null, cursors: null, partial: "", failure: null });
      L.chosen.clear();
      show();
    }
    try {
      const found = await look("issues", { ...question(), cursors: more ? L.cursors : null });
      if (turn !== asked || !list.isConnected) return;
      const before = more ? L.issues : [];
      const ids = new Set(before.map((i) => i.id));
      Object.assign(L, found, { issues: [...before, ...found.issues.filter((i) => !ids.has(i.id))], failure: null });
    } catch (error) {
      if (turn !== asked || (L.issues && L.key === mine)) return more && toast(error.message, "bad");
      L.failure = error;
    }
    show();
  };
  let drawn = "";
  const show = () => {
    const now = JSON.stringify([L.issues, L.partial, L.failure?.message, L.cursors, S.state.fixes, S.state.starting]);
    if (now === drawn && list.childNodes.length) return;
    drawn = now;
    list.classList.toggle("choosing", L.chosen.size > 0);
    if (L.failure) return list.replaceChildren(trouble(L.failure, () => void load()));
    if (!L.issues) return list.replaceChildren(h("div", { style: "padding-top:10px" }, skeleton(6, 40)));
    const plain = S.filter === "unresolved" && !S.words && !S.only && !S.environment && S.kind === "all";
    const rows = [];
    let last = "";
    for (const issue of L.issues) {
      const day = S.sort === "date" ? dayOf(issue.lastSeen) : S.sort === "new" ? dayOf(issue.firstSeen) : "";
      if (day && day !== last) rows.push(h("h3", {}, (last = day)));
      rows.push(issueRow(issue, show));
    }
    list.replaceChildren(...flat([
      L.partial && h("div", { style: "padding:10px 0" }, note("warn", h("b", { class: "strong" }, "Some projects are missing here. "), L.partial, L.signIn && [" ", h("button", { class: "link", onclick: () => openTab("projects") }, "Accounts")])),
      rows,
      !L.issues.length && (plain ? none("check", "Nothing is broken", `No unresolved issue was seen in the ${SPOKEN[S.span]}.`) : none("search", "No issue matches", "Try a longer period or fewer filters.")),
      L.cursors && h("div", { class: "row", style: "justify-content:center;padding:14px" }, btn("Show more", (event) => {
        event.currentTarget.disabled = true;
        void load(true);
      }, { kind: "sm" })),
    ]));
    bulkBar(show);
    return undefined;
  };
  L.load = () => load();
  L.show = () => {
    drawn = "";
    show();
  };
  scope(known.get(`stats|${JSON.stringify({ project, period: S.span, only: "" })}`)?.by);
  showChart();
  bar();
  if (L.key === key()) show();
  void load();
  return h("div", { class: "page", style: "gap:10px" }, h("div", {}, chart, counts), h("div", {}, tools, list));
}

function dayOf(iso) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const t = Date.parse(iso);
  return t > Date.now() - HOUR ? "Last hour" : t >= +start ? "Today" : t >= +start - DAY ? "Yesterday" : t >= +start - 6 * DAY ? "This week" : t >= +start - 29 * DAY ? "This month" : "Earlier";
}
const levelTone = (issue) => (issue.issueCategory && issue.issueCategory !== "error" ? "busy still" : { fatal: "bad", error: "bad", warning: "warn" }[issue.level] || "");
function pillsOf(issue) {
  const fix = fixOf(issue.id);
  if (S.state.starting.includes(issue.id)) return [pill("Starting", "busy")];
  return [
    fix ? pill(FIX[fix.state]?.[0] || "Agent at work", FIX[fix.state]?.[1]) : issue.substatus === "regressed" && pill("Came back", "bad"),
    !fix && issue.rising && h("span", { class: "pill warn", title: "Most of the last day's events came in its last six hours" }, "Rising"),
    issue.issueCategory && issue.issueCategory !== "error" && pill(issue.issueCategory.replace(/_/g, " ")),
  ].filter(Boolean);
}

function issueRow(issue, redrawList) {
  const on = L.chosen.has(issue.id);
  const choose_ = (event) => {
    event.stopPropagation();
    L.chosen[on ? "delete" : "add"](issue.id);
    L.show();
    redrawList();
  };
  const open = () => openPage({ issue: issue.id });
  return h("div", { class: `li iss ${on ? "on" : ""}`, role: "button", tabindex: "0", "data-id": issue.id, onclick: (event) => (event.metaKey || L.chosen.size ? choose_(event) : open()), onkeydown: (event) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter") open();
    else if (event.key === "x" || event.key === " ") choose_(event);
    else return;
    event.preventDefault();
  } },
    h("button", { class: "tick", title: on ? "Leave out" : "Select", "aria-label": on ? "Leave out" : "Select", "aria-pressed": String(on), tabindex: "-1", onclick: choose_ }, dot(levelTone(issue)), icon("check")),
    h("span", { class: "main" }, h("b", { class: "cut", title: issue.message }, issue.message || issue.title),
      h("span", { class: "s t3 cut" }, issue.kind && h("span", { class: "kind" }, `${issue.kind}  `), issue.culprit || issue.shortId),
      h("span", { class: "t under" }, ...pillsOf(issue), h("span", { class: "xs t3 cut num" }, `${issue.shortId} · `, when(Date.parse(issue.lastSeen)), issue.assignee && ` · ${issue.assignee}`))),
    issue.spark?.some(Boolean) && spark(issue.spark, "--ac"),
    h("span", { class: "many num", title: `${issue.count.toLocaleString("en-US")} events` }, h("span", {}, amount(issue.count)), h("span", { class: "xs t3" }, issue.userCount ? many(issue.userCount, "user") : "")));
}

const RESOLVE = [["resolve:next", "In the next release", "clock"], ["resolve:current", "In the current release", "package"], ["resolve:now", "Now", "check"]];
const ARCHIVE = [["archive:escalating", "Until it gets worse", "trend"], ["archive:day", "For a day", "clock"], ["archive:forever", "Forever", "archive"]];
/** Changes issues in Sentry. The bottom of the page offers to undo it. */
async function changeIssues(ids, to, after) {
  const project = here();
  try {
    const { ids: changed, said, problem } = await run("change", { project, ids, to });
    const gone = L.issues?.filter((i) => changed.includes(i.id)) || [];
    if (to === "reopen" ? S.filter === "resolved" || S.filter === "archived" : !["resolved", "archived"].includes(S.filter)) if (L.issues) L.issues = L.issues.filter((i) => !changed.includes(i.id));
    L.chosen.clear();
    after?.();
    toast(problem ? `${said}. ${problem}` : `${said} in Sentry`, problem ? "bad" : "ok", to !== "reopen" && ["Undo", async () => {
      await changeIssues(changed, "reopen");
      if (L.issues) L.issues = [...gone, ...L.issues];
      if (!S.page && S.tab === "issues") L.load();
      else if (S.page?.issue) void reload(true);
    }]);
  } catch (error) {
    toast(error.message, "bad");
  }
}
const changeMenu = (options, ids, after) => (event) => menu(event.currentTarget, options().map(([to, label, glyph]) => ({ label, glyph, run: () => void changeIssues(ids(), to, after) })));

function bulkBar(redrawList) {
  document.querySelector(".dockbar")?.remove();
  if (!L.chosen.size) return;
  const ids = () => [...L.chosen];
  const after = () => L.show();
  document.body.append(h("div", { class: "dockbar", role: "toolbar", "aria-label": "Selected issues" }, h("span", { class: "num" }, `${L.chosen.size} selected`),
    h("button", { class: "btn sm main", title: `Each gets an agent and a worktree of its own, at most ${MAX_BULK} at a time`, onclick: press(async () => {
      await run("fixMany", { project: here(), ids: ids().slice(0, MAX_BULK) });
      L.chosen.clear();
      after();
    }, "Starting agents") }, icon("spark"), L.chosen.size > 1 ? `Fix ${Math.min(MAX_BULK, L.chosen.size)}` : "Fix"),
    btn("Resolve", changeMenu(() => RESOLVE, ids, after), { kind: "sm quiet" }), btn("Archive", changeMenu(() => ARCHIVE, ids, after), { kind: "sm quiet" }),
    ib("x", "Clear the selection", () => {
      L.chosen.clear();
      after();
      redrawList();
    })));
}

function unconnected(project) {
  const others = S.state.links;
  return h("div", { class: "page narrow" }, none("plug", `${nameOf(project)} is not connected`, "Choose the Sentry projects it reports to, and see here what breaks in it.", btn(`Connect ${nameOf(project)}`, () => openPage({ connect: project }), { kind: "main" })),
    others.length > 0 && section("Or look at another project", null, h("div", { class: "list" }, ...others.map((l) => h("button", { class: "li proj", onclick: () => showProject(l.root) }, tile(nameOf(l.root)), h("span", { class: "main" }, h("b", { class: "cut" }, nameOf(l.root)), h("span", { class: "s t3 cut" }, l.projects.map((p) => p.slug).join(", "))), icon("right"))))));
}

// --- One issue --------------------------------------------------------------------------------

function issuePage(id) {
  const project = here();
  return h("div", { class: "page" }, slot("issue", { project, id }, (found) => {
    const { issue, event, day, month } = found;
    const fix = h("div", { "data-fix": id }, fixBox(issue, event));
    const files = new Set();
    const trace = h("div", {});
    const drawTrace = () => trace.replaceChildren(...flat([traceOf(event, files, (n) => run("openFrame", { project, id, n }))]));
    drawTrace();
    if (!away()) void look("files", { project, id }).then((all) => {
      all.forEach((n) => files.add(n));
      if (all.length && trace.isConnected) drawTrace();
    }, () => {});
    const open = issue.status === "unresolved";
    const ids = () => [id];
    const after = () => void reload(true);
    return h("div", { class: "col" },
      h("div", { class: "stack" },
        h("div", { class: "ttl" }, h("div", { class: "row wrap s" }, issue.kind && h("span", { class: "kind" }, issue.kind), h("span", { class: "t3 cut" }, issue.culprit), ...pillsOf({ ...issue, substatus: fixOf(id) ? "" : issue.substatus }).filter(() => !fixOf(id))), h("h1", { class: "sel" }, issue.message || issue.title)),
        h("div", { class: "row wrap", style: "gap:5px;margin-top:2px" },
          open ? [btn(["Resolve", icon("down")], changeMenu(() => RESOLVE, ids, after), { kind: "sm", glyph: "check" }), btn(["Archive", icon("down")], changeMenu(() => ARCHIVE, ids, after), { kind: "sm", glyph: "archive" })]
            : [pill(issue.status === "resolved" ? "Resolved" : "Archived", issue.status === "resolved" ? "ok" : ""), btn("Reopen", () => void changeIssues([id], "reopen", after), { kind: "sm", glyph: "undo" })],
          h("button", { class: "btn sm", "aria-haspopup": "menu", onclick: (e) => void assignMenu(e.currentTarget, project, id, issue, after) }, icon("user"), h("span", { class: "cut", style: "max-width:150px" }, issue.assignee || "Assign"), icon("down")))),
      h("div", { class: "one" }, h("div", { class: "a-fix" }, fix),
        h("div", { class: "col a-main" }, activity(issue, day, month),
          event.evidence.length > 0 && section("Evidence", null, h("div", { class: "stack" }, ...event.evidence.map((e) => h("div", {}, h("div", { class: "s t2", style: "margin-bottom:4px" }, e.name), h("pre", { class: "code" }, e.value))))),
          event.exceptions.some((e) => e.frames.length) ? section("Stack trace", event.minified && pill("Minified", "warn"), trace) : !event.evidence.length && none("list", "No stack trace", "Sentry has none for this event."),
          event.crumbs.length > 0 && section("Before it happened", null, trail(event))),
        h("div", { class: "col a-side" },
          slot("commits", { project, id }, (commits) => commits.length > 0 && section("Suspect commits", null, h("div", { class: "list" }, ...commits.map((c) => h("div", { class: "li" }, icon("commit"), h("span", { class: "main" }, h("span", { class: "cut", title: c.message }, c.message || "No message"), h("span", { class: "s t3 cut" }, c.author)), h("span", { class: "mono xs t3" }, c.id.slice(0, 7)))))), { waiting: () => null, quiet: true }),
          found.spread.length > 0 && section("Where it happens", null, h("div", { class: "spread" }, ...found.spread.map((s) => slot("spread", { project, id, key: s.key }, (v) => v.total > 0 && spreadOf(s.label, v), { waiting: () => skeleton(1, 24), quiet: true })))),
          facts(found))));
  }, { waiting: () => h("div", { class: "col" }, skeleton(2, 26), h("div", { class: "sk", style: "height:120px" }), h("div", { class: "sk", style: "height:110px" }), skeleton(5, 28)) }));
}

function activity(issue, day, month) {
  const box = h("div", {});
  const show = (span) => {
    const values = span === "24h" ? day : month;
    const step = span === "24h" ? HOUR : DAY;
    const end = Math.floor(Date.now() / step) * step;
    box.replaceChildren(h("div", { class: "hero" }, h("div", {}, h("div", { class: "lbl" }, span === "24h" ? "Events, last 24 hours" : "Events, last 30 days"), h("div", { class: "big num", style: "font-size:28px" }, amount(values.reduce((a, b) => a + b, 0)))), h("span", { class: "sp" }), segments(span, [["24h", "24h"], ["30d", "30d"]], show)),
      ...histogram({ values, from: end - (values.length - 1) * step, step, unit: "event", tone: "--ac" }));
  };
  if (day.length > 1 && month.length > 1) show(day.some(Boolean) ? "24h" : "30d");
  const stat = (label, value, title) => h("div", { class: "stat", title }, h("div", { class: "lbl" }, label), h("div", { class: "val cut" }, value));
  const at = (iso) => new Date(iso).toLocaleString();
  return h("div", { class: "stack", style: "gap:16px" }, box, h("div", { class: "stats four num" }, stat("Events", amount(issue.count), issue.count.toLocaleString("en-US")), stat("Users", issue.userCount ? amount(issue.userCount) : "–"), stat("Last seen", brief(issue.lastSeen), at(issue.lastSeen)), stat("First seen", brief(issue.firstSeen), at(issue.firstSeen))));
}
const brief = (iso) => ago(Date.parse(iso)).replace(" ago", "").replace("just now", "Now");

/** What an agent can do about the issue, and how far it is. */
function fixBox(issue, event) {
  const { id } = issue;
  const project = here();
  const fix = fixOf(id);
  const starting = S.state.starting.includes(id);
  if (starting) return h("section", { class: "fix busy" }, h("div", { class: "row" }, dot("busy"), h("h2", {}, "Starting an agent")), h("p", { class: "s t2" }, "It gets a worktree of its own."));
  const session = (label, kind = "") => btn(label, press(() => run("session", { id })), { kind, glyph: "chat" });
  const again = (label, kind = "main") => btn(label, press(() => run("fix", { project, id, note: note_?.value || "" })), { kind: `${kind} go`, glyph: "spark" });
  let note_ = null;
  if (!fix) {
    if (issue.status === "resolved") return null;
    note_ = h("input", { placeholder: "Add a hint, if you have one", "aria-label": "A hint for the agent", onkeydown: (e) => e.key === "Enter" && go.click() });
    const go = again(event.minified ? "Fix anyway" : "Fix with agent", event.minified ? "" : "main");
    return h("section", { class: `fix ${event.minified ? "warn" : ""}` },
      h("div", {}, h("h2", {}, event.minified ? "This stack trace is minified" : "Let an agent fix it"), h("p", { class: "s t2", style: "margin-top:2px;text-wrap:pretty" }, event.minified ? "An agent would have to guess. Upload source maps for your releases to Sentry: new events are readable then." : S.state.planFirst ? "It finds the cause and shows you a plan before it changes anything, in a worktree of its own." : "It works in a worktree of its own.")),
      h("label", { class: "field" }, icon("pen"), note_), h("div", { class: "row" }, go));
  }
  const [label, tone, means] = FIX[fix.state] || FIX.working;
  const steps = [...(fix.plan ? ["Plan"] : []), "Fix", "Review", "Resolved"];
  const now = { planning: "Plan", planned: "Plan", working: "Fix", asks: "Fix", failed: "Fix", ready: "Review", returned: "Resolved" }[fix.state];
  const at = fix.state === "resolved" ? steps.length : Math.max(0, steps.indexOf(now));
  const changed = fix.changed?.files > 0;
  const diff = (kind = "") => changed && btn("Review the diff", () => openPage({ diff: id }), { kind: `${kind} ${kind ? "go" : ""}`, glyph: "diff" });
  return h("section", { class: `fix ${tone}` },
    h("div", { class: "row" }, h("h2", {}, label), h("span", { class: "sp" }), h("span", { class: "xs t3" }, when(fix.at))),
    h("div", { class: "steps" }, ...steps.map((name, n) => h("div", { class: `step ${n < at ? "done" : n === at ? "now" : ""}` }, name))),
    h("p", { class: "s t2", style: "text-wrap:pretty" }, means),
    h("div", { class: "meta" }, icon("branch"), h("span", { class: "mono cut" }, fix.branch), h("span", { class: "sp" }), changed && plusMinus(fix.changed)),
    h("div", { class: "row wrap" },
      fix.state === "ready" ? [diff("main"), session("Session")] : ["planned", "asks"].includes(fix.state) ? [session(fix.state === "planned" ? "Read the plan" : "Answer", "main go"), diff()] : ["failed", "returned"].includes(fix.state) ? [again("Fix again"), session("Session")] : [session("Open the session"), diff()]));
}
const plusMinus = (c) => h("span", { class: "num s" }, h("span", { class: "green" }, `+${c.added}`), " ", h("span", { class: "red" }, `−${c.removed}`));

async function assignMenu(anchor, project, id, issue, after) {
  try {
    const { me, all } = await look("people", { project, id });
    if (!anchor.isConnected) return;
    const to = (person, name) => () => void act(null, () => run("assign", { project, id, to: person, name }), person ? `Assigned to ${name}` : "Nobody is assigned").then(after);
    const mine = all.find((p) => p.id === me);
    menu(anchor, [...(me ? [{ label: "Me", glyph: "user", run: to(me, mine?.name || "you") }] : []), ...(issue.assignee ? [{ label: "Nobody", glyph: "x", run: to("", "") }] : []), "-", ...all.filter((p) => p.id !== me).map((p) => ({ label: p.name, glyph: p.id.startsWith("team:") ? "users" : "user", run: to(p.id, p.name) }))], { search: all.length > 8 });
  } catch (error) {
    toast(error.message, "bad");
  }
}

// Which frames the user opened or closed, by exception and frame.
const WORDS = /(\/\/[^\n]*|#(?![\w-]*\{)[^\n]*|\/\*.*?\*\/)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|import|from|export|default|async|await|yield|try|catch|finally|throw|typeof|instanceof|in|of|def|self|this|None|True|False|null|undefined|true|false|lambda|with|as|pass|raise|except|elif|not|and|or|is|fn|pub|impl|struct|enum|match|mut|use|mod|func|type|interface|package|defer|go|range|public|private|protected|static|void|final|end|begin|rescue|unless|nil|val|guard)\b|\b(\d[\d_.]*)\b/g;
/** A line of code with its words, strings and numbers told apart. */
function coloured(code) {
  const out = [];
  let at = 0;
  for (const m of code.matchAll(WORDS)) {
    if (m.index > at) out.push(code.slice(at, m.index));
    out.push(h("span", { class: m[1] ? "c" : m[2] ? "q" : m[3] ? "k" : "d" }, m[0]));
    at = m.index + m[0].length;
  }
  return [...out, code.slice(at)];
}
function dedent(lines) {
  const filled = lines.filter((l) => l.trim());
  const shared = filled.length ? Math.min(...filled.map((l) => /^\s*/.exec(l)[0].length)) : 0;
  return lines.map((l) => l.slice(shared));
}
const source = (frame) => {
  const lines = dedent(frame.code.map(([, code]) => code));
  return h("div", { class: "src" }, ...frame.code.map(([n], ix) => h("div", { class: n === frame.line ? "hit" : "" }, h("i", {}, n || ""), h("span", {}, ...coloured(lines[ix]) , lines[ix] ? "" : " "))));
};

function frameOf(frame, found, open, openFile) {
  const where = `${frame.file || "?"}${frame.line ? `:${frame.line}` : ""}`;
  const el = h("div", { class: `fr ${open ? "open" : ""} ${frame.own ? "" : "lib"}` });
  const has = frame.code.length > 0;
  // `direction: rtl` cuts the path's start; the mark keeps its order.
  const at = h(found ? "button" : "span", { class: `at cut ${found ? "to" : ""}`, title: found ? "Open at this line" : where, onclick: found ? (event) => {
    event.stopPropagation();
    void act(event, () => openFile(frame.n));
  } : undefined }, `\u200e${where}`);
  const toggle = () => {
    const now = !el.classList.contains("open");
    el.classList.toggle("open", now);
    el.querySelector(".src")?.remove();
    if (now) el.append(source(frame));
  };
  el.append(h("div", { class: "hd", role: has ? "button" : undefined, tabindex: has ? "0" : undefined, style: has ? "cursor:pointer" : "", onclick: has ? toggle : undefined, onkeydown: (event) => event.target === event.currentTarget && event.key === "Enter" && has && toggle() },
    has ? svgClass(icon("right"), "fold") : h("span", { style: "width:11px;flex:none" }), h("span", { class: "fn cut", title: frame.fn }, frame.fn || "(anonymous)"), at));
  if (open && has) el.append(source(frame));
  return el;
}
const svgClass = (el, name) => {
  el.classList.add(name);
  return el;
};

function traceOf(event, files, openFile) {
  return event.exceptions.filter((e) => e.frames.length || e.type).map((e, ix) => {
    const own = e.frames.some((f) => f.own);
    const first = e.frames.find((f) => (f.own || !own) && f.code.length);
    const box = h("div", { class: "trace" });
    let run_ = [];
    const flush = () => {
      if (!run_.length) return;
      const frames = run_;
      run_ = [];
      const button = h("button", { class: "fr lib hd", style: "display:flex;width:100%;padding:6px 11px 6px 27px;font-size:12px", onclick: () => button.replaceWith(...frames.map((f) => frameOf(f, false, false, openFile))) }, many(frames.length, "frame"), " from packages");
      box.append(button);
    };
    for (const frame of e.frames) {
      if (own && !frame.own) run_.push(frame);
      else {
        flush();
        box.append(frameOf(frame, files.has(frame.n), frame === first && ix < 2, openFile));
      }
    }
    flush();
    return [
      (ix > 0 || e.value.length > 300) && h("div", { class: "cause" }, ix > 0 && h("span", { class: "xs t3" }, "Caused by"), h("span", { class: "sel wrapany" }, e.type && h("b", { class: "strong" }, e.type), e.value && `${e.type ? ": " : ""}${e.value}`)),
      e.frames.length > 0 && box,
      e.cut > 0 && h("div", { class: "s t3", style: "padding-top:6px" }, `${many(e.cut, "more frame")} in Sentry`),
    ];
  });
}

function trail({ crumbs, at }) {
  const box = h("div", { class: "trail" });
  const show = (all) => {
    const shown = all ? crumbs : crumbs.slice(0, 8);
    box.replaceChildren(...shown.map((c) => h("div", { class: `cr ${c.level}` }, h("time", { class: "num", title: c.at ? new Date(c.at).toLocaleString() : "" }, c.at && at ? earlier(at - c.at) : ""), h("div", {}, h("span", { class: "xs t3" }, c.category), h("div", { class: "what" }, c.message || "–")))),
      ...(shown.length < crumbs.length ? [h("button", { class: "more2", onclick: () => show(true) }, `Show ${crumbs.length - shown.length} more`)] : []));
  };
  show(false);
  return box;
}
const earlier = (d) => (d < 50 ? "0 s" : d < 10_000 ? `−${trim(d / 1000)} s` : d < MINUTE ? `−${Math.round(d / 1000)} s` : d < HOUR ? `−${Math.round(d / MINUTE)} m` : `−${Math.round(d / HOUR)} h`);

function spreadOf(label, { total, values }) {
  const [first] = values;
  return h("div", { title: values.map((v) => `${v.name}: ${percent(v.count, total)}`).join("\n") }, h("div", { class: "row" }, h("span", { class: "t2" }, label), h("span", { class: "sp" }), h("span", { class: "cut" }, first.name), h("span", { class: "num t3" }, percent(first.count, total))),
    h("div", { class: "split" }, ...values.map((v, n) => h("i", { style: `width:${(v.count / total) * 100}%;opacity:${1 - n * 0.2}` }))));
}

function facts({ issue, event, firstRelease, lastRelease }) {
  const taken = new Set(["environment", "release", "browser", "browser.name", "os", "os.name", "level", "handled", "mechanism"]);
  const items = [
    ["Sentry project", issue.project.slug], ["Organization", issue.org], lastRelease && ["Last release", lastRelease], firstRelease && firstRelease !== lastRelease && ["First release", firstRelease],
    ...event.tags.filter((t) => ["handled", "mechanism"].includes(t.key)).map((t) => [t.key.replace(/^./, (c) => c.toUpperCase()), t.value]),
  ].filter(Boolean);
  const rest = event.tags.filter((t) => !taken.has(t.key));
  const box = h("dl", { class: "kv" });
  const pair = ([name, value]) => [h("dt", { class: "cut" }, name), h("dd", { class: "cut sel", title: value }, value)];
  box.append(...items.flatMap(pair));
  const more = rest.length > 0 && h("button", { class: "more2", onclick: () => {
    box.append(...rest.flatMap((t) => pair([t.key, t.value])));
    more.remove();
  } }, `Show ${many(rest.length, "tag")}`);
  return section("Details", null, box, more);
}

// --- Fixes ------------------------------------------------------------------------------------

function fixesPage() {
  const mine = S.state.fixes.filter((f) => f.project === here());
  if (!mine.length) return h("div", { class: "page" }, none("spark", "No fixes yet", "Open an issue and press Fix with agent. Each fix gets its own worktree, and shows here until you resolve it.", btn("See the issues", () => openTab("issues"), { kind: "sm" })));
  const groups = [["Waiting for you", mine.filter((f) => NEEDS.includes(f.state))], ["At work", mine.filter((f) => ["planning", "working"].includes(f.state))], ["Resolved", mine.filter((f) => f.state === "resolved")]];
  return h("div", { class: "page" }, ...groups.filter(([, all]) => all.length).map(([title, all]) => section(title, h("span", { class: "xs t3 num" }, all.length), h("div", { class: "list" }, ...all.slice(0, 40).map((f) => {
    const [label, tone] = FIX[f.state] || FIX.working;
    return h("div", { class: "li iss", role: "button", tabindex: "0", onclick: () => openPage({ issue: f.id }), onkeydown: (event) => event.key === "Enter" && event.target === event.currentTarget && openPage({ issue: f.id }) },
      dot(tone === "busy" ? "busy" : tone), h("span", { class: "main" }, h("span", { class: "t" }, h("b", { class: "cut" }, f.title)), h("span", { class: "s t3 cut mono" }, f.branch), h("span", { class: "xs t3" }, `${f.shortId} · `, when(f.at))),
      f.changed?.files > 0 && plusMinus(f.changed),
      f.state === "ready" ? btn("Review", (event) => (event.stopPropagation(), openPage({ diff: f.id })), { kind: "sm" }) : ["planned", "asks"].includes(f.state) ? btn(f.state === "planned" ? "Read the plan" : "Answer", (event) => (event.stopPropagation(), act(event, () => run("session", { id: f.id }))), { kind: "sm" }) : pill(label, tone));
  })))));
}

function parsePatch(patch) {
  const files = [];
  let file = null;
  let [a, b] = [0, 0];
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff --git ")) files.push((file = { path: / b\/(.*)$/.exec(line)?.[1] || line.slice(11), lines: [], added: 0, removed: 0 }));
    else if (!file) continue;
    else if (line.startsWith("@@")) {
      [, a, b] = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line)?.map(Number) || [0, 0, 0];
      file.lines.push(["at", "", /^@@[^@]+@@ ?(.*)$/.exec(line)?.[1] || "…"]);
    } else if (!file.lines.length) {
      if (line.startsWith("Binary files")) file.binary = true;
    } else if (line[0] === "+") file.lines.push(["add", b++, line.slice(1)]), file.added++;
    else if (line[0] === "-") file.lines.push(["del", a++, line.slice(1)]), file.removed++;
    else if (line[0] === " ") file.lines.push(["", b++, line.slice(1)]), a++;
  }
  return files;
}
function diffPage(id) {
  const fix = fixOf(id);
  if (!fix) return none("diff", "This fix is gone", "Its session was deleted.");
  return h("div", { class: "page" }, slot("diff", { id }, ({ files, patch, cut }) => {
    const sum = (key) => files.reduce((n, f) => n + (f[key] || 0), 0);
    const parsed = patch ? parsePatch(patch) : [];
    return h("div", { class: "stack", style: "gap:14px" },
      h("div", { class: "row wrap" }, h("div", { style: "min-width:0;flex:1" }, h("h2", { class: "strong cut", style: "font-size:15px" }, fix.title), h("div", { class: "s t2" }, `${many(files.length, "file")} changed  `, plusMinus({ added: sum("added"), removed: sum("removed") }))), btn("Session", press(() => run("session", { id })), { kind: "sm", glyph: "chat" })),
      !files.length && none("diff", "Nothing has changed", "The agent has not written anything in its worktree yet."),
      cut && note("warn", "The change is too large to show here. Open the session to review it."),
      cut ? h("div", { class: "list" }, ...files.slice(0, 200).map((f) => h("div", { class: "li", style: "min-height:32px" }, h("span", { class: "main mono cut" }, f.path), plusMinus(f))))
        : parsed.map((f) => {
          const code = h("div", { class: "df" }, ...f.lines.slice(0, 3000).map(([kind, n, line]) => (kind === "at" ? h("div", { class: "at" }, line) : h("div", { class: kind }, h("i", {}, n), h("span", {}, line || " ")))));
          return h("div", { class: "file" }, h("button", { class: "hd", onclick: () => (code.hidden = !code.hidden) }, icon("file"), h("span", { class: "mono cut" }, f.path), h("span", { class: "sp" }), plusMinus(f)), f.binary ? h("div", { class: "s t3", style: "padding:10px 12px" }, "A binary file") : code);
        }));
  }, { waiting: () => skeleton(8, 22) }));
}

// --- Projects and accounts ----------------------------------------------------------------------

const tile = (name, cls = "") => h("span", { class: `tile ${cls}`, "aria-hidden": "true" }, (name.match(/[\p{L}\p{N}]/u)?.[0] || "?").toUpperCase());

function projectsPage() {
  const s = S.state;
  const open = s.projects.filter((p) => !linkOf(p.root)).sort((a, b) => (b.root === s.focused) - (a.root === s.focused) || a.name.localeCompare(b.name));
  const links = [...s.links].sort((a, b) => (b.root === s.focused) - (a.root === s.focused) || nameOf(a.root).localeCompare(nameOf(b.root)));
  const hereNow = (root) => root === s.focused && pill("You are here", "busy");
  const more = (l) => (event) => {
    event.stopPropagation();
    menu(event.currentTarget, [{ label: "Change its Sentry projects", glyph: "pen", run: () => openPage({ connect: l.root }) }, { label: "Disconnect", glyph: "x", run: () => void act(null, () => run("disconnect", { project: l.root })).then(hello).then(() => toast(`${nameOf(l.root)} is no longer connected`, "ok", ["Undo", () => run("reconnect", { project: l.root }).then(hello)])) }], { right: true });
  };
  const connected = links.map((l) => h("div", { class: "li iss proj", role: "button", tabindex: "0", onclick: () => showProject(l.root), onkeydown: (event) => event.key === "Enter" && event.target === event.currentTarget && showProject(l.root) }, tile(nameOf(l.root), "ac"),
    h("span", { class: "main" }, h("span", { class: "t" }, h("b", { class: "cut", title: l.root }, nameOf(l.root)), hereNow(l.root)), h("span", { class: "chips" }, ...l.projects.slice(0, 8).map((p) => h("span", { class: "chip", title: p.org }, h("span", { class: "cut" }, p.slug))), l.projects.length > 8 && h("span", { class: "chip" }, `+${l.projects.length - 8}`), ...l.lost.map((org) => h("span", { class: "chip lost" }, `Sign in to ${org} again`)))),
    ib("more", `More for ${nameOf(l.root)}`, more(l))));
  const rest = open.map((p) => h("div", { class: "li proj", style: "min-height:46px" }, tile(p.name), h("span", { class: "main" }, h("span", { class: "row" }, h("span", { class: "cut", title: p.root }, p.name), hereNow(p.root))), btn("Connect", () => openPage({ connect: p.root }), { kind: "sm" })));
  return h("div", { class: "page" }, h("div", { class: "cols" },
    h("div", { class: "col" },
      links.length > 0 && section("Connected", null, h("div", { class: "list" }, ...connected)),
      rest.length > 0 && section(links.length ? "Not connected" : "Your projects", null, h("div", { class: "list" }, ...rest))),
    h("div", { class: "col" }, section("Sentry accounts", btn("Add", () => openPage("signin"), { kind: "sm quiet", glyph: "plus" }), h("div", { class: "list" }, ...s.accounts.map((a) => h("div", { class: "li proj" }, tile(a.name, "round"),
      h("span", { class: "main" }, h("span", { class: "t" }, h("b", { class: "cut" }, a.name), a.ended && pill("Signed out", "bad")), h("span", { class: "s t3 cut" }, [a.orgs.join(", "), !a.cloud && a.host].filter(Boolean).join(" · ") || a.host)),
      a.ended && btn("Sign in", () => (signAt = a.cloud ? "cloud" : "own", openPage("signin")), { kind: "sm main" }),
      ib("out", `Sign out ${a.name}`, () => dialog({ title: `Sign out ${a.name}?`, body: h("p", {}, "The sign-in is removed from your keychain. Its projects stay connected for the next time you sign in."), label: "Sign out", tone: "bad", yes: () => run("signOut", { id: a.id }).then(hello) })))))))));
}

/** First which of the user's projects, then what it reports to. */
function connectPage(page) {
  const s = S.state;
  const project = page.connect === true ? null : page.connect;
  page.foot = null;
  if (!project) {
    const rows = [...s.projects].sort((a, b) => (b.root === s.focused) - (a.root === s.focused) || Boolean(linkOf(a.root)) - Boolean(linkOf(b.root)) || a.name.localeCompare(b.name));
    return h("div", { class: "page narrow" }, h("div", { class: "lead2" }, h("h1", {}, "Which project do you want to connect?"), h("p", {}, "Each of your projects shows the issues of its own Sentry projects.")),
      rows.length ? h("div", { class: "list" }, ...rows.map((p) => h("button", { class: "li proj", onclick: () => openPage({ connect: p.root }) }, tile(p.name, linkOf(p.root) ? "ac" : ""), h("span", { class: "main" }, h("span", { class: "row" }, h("b", { class: "cut" }, p.name), p.root === s.focused && pill("You are here", "busy")), h("span", { class: "s t3 cut" }, linkOf(p.root) ? linkOf(p.root).projects.map((x) => x.slug).join(", ") : p.root)), icon("right")))) : none("folder", "No project is open", "Open a project in SOCode first."));
  }
  page.chosen ||= new Map((linkOf(project)?.projects || []).map((p) => [p.key, p.slug]));
  page.first ||= new Set(page.chosen.keys());
  page.words ||= "";
  const { chosen } = page;
  const list = h("div", { class: "col", style: "gap:18px" });
  const ok = btn("", async () => {
    ok.disabled = true;
    try {
      await run("connect", { project, keys: [...chosen.keys()] });
      await hello();
      L.key = "";
      known.clear();
      showProject(project);
    } catch (error) {
      toast(error.message, "bad");
      ok.disabled = false;
    }
  }, { kind: "main" });
  const label = () => {
    const names = [...chosen.values()];
    ok.replaceChildren(!names.length ? "Choose a project" : names.length < 3 ? `Connect ${names.join(" and ")}` : `Connect ${names.length} projects`);
    ok.disabled = !names.length;
  };
  label();
  page.foot = h("footer", { class: "foot2" }, btn("Add an account", () => openPage("signin"), { kind: "quiet", glyph: "plus" }), h("span", { class: "sp" }), ok);
  const option = (p, badge, sub) => {
    const el = h("button", { class: `li opt ${chosen.has(p.key) ? "on" : ""}`, role: "checkbox", "aria-checked": String(chosen.has(p.key)), onclick: () => {
      if (!chosen.delete(p.key)) chosen.set(p.key, p.slug);
      el.classList.toggle("on", chosen.has(p.key));
      el.setAttribute("aria-checked", String(chosen.has(p.key)));
      label();
    } }, h("span", { class: "tick" }, icon("check")), h("span", { class: "main" }, h("b", { class: "cut" }, p.slug), sub && h("span", { class: "s t3 cut" }, sub)), badge && pill(badge, "busy"));
    return el;
  };
  const place = slot("offers", { project }, ({ groups, problems, likely }) => {
    const show = () => {
      const wanted = page.words.toLowerCase();
      const all = new Set(groups.flatMap((g) => g.projects.map((p) => p.key)));
      const lost = [...chosen].filter(([key]) => page.first.has(key) && !all.has(key));
      const made = groups.map((g) => [g, g.projects.filter((p) => !wanted || chosen.has(p.key) || `${p.slug} ${g.org}`.toLowerCase().includes(wanted)).sort((a, b) => page.first.has(b.key) - page.first.has(a.key) || (b.key === likely) - (a.key === likely))]).filter(([, ps]) => ps.length);
      list.replaceChildren(...flat([problems.map((p) => note("warn", p)),
        made.map(([g, ps]) => section(g.org, h("span", { class: "xs t3 cut" }, [s.accounts.length > 1 && g.by, g.host].filter(Boolean).join(" · ")), h("div", { class: "list" }, ...ps.slice(0, 80).map((p) => option(p, p.key === likely && "Same name", p.platform))), ps.length > 80 && h("div", { class: "s t3", style: "padding-top:6px" }, `${ps.length - 80} more. Type a part of the name.`))),
        lost.length > 0 && section("Cannot be read now", null, h("div", { class: "list" }, ...lost.map(([key, slug]) => option({ key, slug }, "", "Its account has to sign in again")))),
        !made.length && !lost.length && none("search", wanted ? "No project matches" : "No Sentry projects", wanted ? "" : "These accounts reach none. Add another account.")]));
    };
    show();
    const many_ = groups.reduce((n, g) => n + g.projects.length, 0) > 7;
    return [many_ && h("label", { class: "field", style: "flex:none;height:34px;margin-bottom:16px" }, icon("search"), h("input", { value: page.words, placeholder: "Find a project or an organization", oninput: (event) => {
      page.words = event.target.value.trim();
      show();
    } })), list];
  }, { waiting: () => skeleton(6, 38) });
  return h("div", { class: "page narrow" }, h("div", { class: "lead2" }, h("h1", {}, `What does ${nameOf(project)} report to?`), h("p", {}, "Choose its Sentry project, or several: an app and its server, say. Their issues show as one list.")), place);
}

// --- Sign-in ------------------------------------------------------------------------------

let signAt = ""; // "cloud" or "own"
let wantsToken = false;
function signIn() {
  const s = S.state;
  const more = s.accounts.length > 0;
  const own = Boolean(s.server) && signAt !== "cloud";
  const code = s.device;
  const withToken = own || !s.cloudSignIn || wantsToken;
  const token = h("input", { type: "password", placeholder: "Paste the token", autocomplete: "off", spellcheck: "false", "aria-label": "Token", onkeydown: (event) => event.key === "Enter" && connect.click() });
  const said = h("div", {}, s.signInProblem && note("bad", s.signInProblem));
  const connect = btn("Connect", async () => {
    connect.disabled = true;
    said.replaceChildren();
    try {
      await run("token", { value: token.value, own });
      await signedIn();
    } catch (error) {
      said.replaceChildren(note("bad", error.message));
    }
    connect.disabled = false;
  }, { kind: "main" });
  return h("div", { class: "sign" },
    h("div", {}, mark(), h("h1", {}, more ? "Add a Sentry account" : "See what breaks, and have it fixed"), h("p", { class: "lead" }, more ? "Its projects join the ones you have. You stay signed in to the others." : "Your Sentry issues beside the code. Hand one to an agent, which plans the fix and works in a worktree of its own.")),
    s.server && !code && segments(own ? "own" : "cloud", [["cloud", "sentry.io"], ["own", s.server]], (to) => ((signAt = to), draw())),
    code ? h("div", { class: "stack" }, h("div", { class: "strong" }, "Confirm this code at Sentry"), h("div", { class: "codebox" }, code.code), h("div", { class: "row s t2" }, dot("busy"), "Waiting for you in the browser", h("span", { class: "sp" }), btn("Cancel", press(() => run("cancelSignIn").then(hello)), { kind: "sm quiet" })))
      : withToken ? h("ol", {},
        h("li", {}, h("div", {}, h("div", { class: "strong" }, "Make a token"), h("p", { class: "s t2" }, "A personal token with these scopes:")), h("div", { class: "perms" }, ...["org:read", "project:read", "team:read", "member:read", "event:read", "event:write"].map((p) => h("span", {}, p))),
          h("div", { class: "row" }, btn("Open the token page", press(() => run("tokenPage", { own })), { glyph: "external" }))),
        h("li", {}, h("div", {}, h("div", { class: "strong" }, "Paste it here"), h("p", { class: "s t2" }, "It stays in your keychain.")), h("label", { class: "field" }, icon("key"), token), connect, said))
        : h("div", { class: "stack" }, btn("Sign in with Sentry", press(() => run("signIn").then(hello)), { kind: "main", glyph: "external" }), said, more && h("p", { class: "s t3" }, "Sentry signs in whoever is signed in in your browser. For another person, change there first."), btn("Use a token instead", () => ((wantsToken = true), draw()), { kind: "sm quiet" })),
    !s.server && !code && h("p", { class: "s t3" }, "Sentry on your own server? Enter its address in Plugins, Sentry, Settings first."));
}
async function signedIn() {
  wantsToken = false;
  signAt = "";
  known.clear();
  const was = S.page;
  await hello();
  if (was === "signin") goBack();
  else if (!S.state.links.length) openPage({ connect: true });
  else draw();
}

// --- Life --------------------------------------------------------------------------------------

// What each page is drawn from: a change elsewhere leaves it alone.
const shape = (s) => JSON.stringify([s.accounts, s.server, s.cloudSignIn, s.planFirst, s.device, s.signInProblem, s.focused, s.links, s.projects]);
const work = (s) => JSON.stringify([s.fixes, s.starting]);
function take(state) {
  const was = S.state;
  S.state = state;
  // The user went to another project: the page follows.
  if (was && was.focused !== state.focused) {
    S.looking = null;
    S.only = S.words = S.environment = "";
    if (S.page?.issue || S.page?.diff) Object.assign(S, { page: null, back: [] });
  }
  if (!was && state.accounts.length && !state.links.length) S.page = { connect: true };
  if (!was || shape(was) !== shape(state)) {
    // Someone typing or choosing is not disturbed.
    if (was && (S.page?.connect || (S.page === "signin" && was.device?.code === state.device?.code && was.signInProblem === state.signInProblem))) return;
    const at = body.scrollTop;
    draw();
    if (was && was.focused === state.focused) body.scrollTop = at;
    return;
  }
  if (work(was) === work(state)) return;
  app.querySelector(".tabs")?.replaceWith(tabs());
  if (S.page?.issue) {
    const box = body.querySelector("[data-fix]");
    const found = known.get(`issue|${JSON.stringify({ project: here(), id: S.page.issue })}`);
    if (box && found) box.replaceChildren(...flat([fixBox(found.issue, found.event)]));
  } else if (!S.page && S.tab === "issues") L.show?.();
  else if (!S.page && S.tab === "fixes") draw();
}
const hello = () => look("state").then(take, (error) => void (S.state || app.replaceChildren(h("main", { class: "body" }, none("alert", "The plugin did not answer", error.message, btn("Try again", hello, { kind: "sm" }))))));
window.socode.onMessage((message) => {
  if (message.type === "changed") void hello();
  else if (message.type === "toast") toast(message.text, message.tone);
  else if (message.type === "signedIn") void signedIn();
  else if (message.type === "stale") {
    known.clear();
    void hello().then(() => (reload(true), !S.page && S.tab === "issues" && L.load?.()));
  }
});
const seeing = () => document.visibilityState === "visible";
document.addEventListener("visibilitychange", () => {
  if (!seeing()) return;
  void hello();
  void run("seen").catch(() => {});
});
setInterval(() => {
  if (!seeing() || !S.state?.accounts.length || document.querySelector(".shade, .menu")) return;
  void hello();
  if (!S.page && S.tab === "issues" && !L.chosen.size && (L.issues?.length || 0) <= 25) void L.load?.();
}, MINUTE);
window.socode.theme?.onChange?.(() => draw());
addEventListener("keydown", (event) => {
  if (event.target.closest("input, textarea") || event.metaKey || event.ctrlKey || event.altKey || document.querySelector(".shade, .menu")) return;
  if (event.key === "Escape" && L.chosen.size && !S.page) L.chosen.clear(), L.show();
  else if (event.key === "Escape" && S.page && S.state?.accounts.length) goBack();
  else if (event.key === "/" && !S.page && S.tab === "issues") app.querySelector(".find input")?.focus();
  else if (["j", "k", "ArrowDown", "ArrowUp"].includes(event.key) && !S.page) {
    const rows = [...body.querySelectorAll(".iss")];
    if (!rows.length) return;
    const at = rows.indexOf(document.activeElement);
    const next = rows[Math.min(rows.length - 1, Math.max(0, at + (event.key === "j" || event.key === "ArrowDown" ? 1 : -1)))];
    next.focus();
    next.scrollIntoView({ block: "nearest" });
  } else return;
  event.preventDefault();
});
draw();
void hello();
void run("seen").catch(() => {});
