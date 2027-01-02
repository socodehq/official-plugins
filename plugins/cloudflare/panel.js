// The Cloudflare panel as people see it. It has no network and never sees the
// token: main.js answers what it asks for. Names, logs and data come from
// outside and are only ever put on the page as text.

const SVG = "http://www.w3.org/2000/svg";
const ICONS = {
  down: "M6 9l6 6 6-6", right: "M9 6l6 6-6 6", refresh: "M20 11a8 8 0 1 0-2.3 6M20 5v6h-6", more: "M5 12h.01M5 11.900v.2M12 12h.01M12 11.900v.2M19 12h.01M19 11.900v.2", search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  external: "M14 4h6v6M20 4l-9 9M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4", copy: "M9 9h9a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2zM5 15a1 1 0 0 1-1-1V6a2 2 0 0 1 2-2h8a1 1 0 0 1 1 1",
  alert: "M12 8v5M12 16.5h.01M10.3 4 2.9 17a2 2 0 0 0 1.7 3h14.8a2 2 0 0 0 1.7-3L13.700 4a2 2 0 0 0-3.400 0z", check: "M5 12.500l4.500 4.500L19 7.500", x: "M6 6l12 12M18 6 6 18", back: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3", spark: "M12 3l1.900 5.100L19 10l-5.100 1.900L12 17l-1.900-5.100L5 10l5.100-1.900zM19 16v4M17 18h4",
  rocket: "M12 15l-3-3c1-4 4-8 11-9-1 7-5 10-9 11zM9 12H5l2.500-3.500L11 8M12 15v4l3.500-2.500L16 13M5 16c-1.500 1-2 4-2 5 1 0 4-.5 5-2", eye: "M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  db: "M12 9c4.400 0 7-1.300 7-3s-2.600-3-7-3-7 1.300-7 3 2.600 3 7 3zM5 6v12c0 1.700 2.600 3 7 3s7-1.300 7-3V6M5 12c0 1.700 2.600 3 7 3s7-1.300 7-3", folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", file: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5", play: "M7 5l12 7-12 7z", pause: "M8 5v14M16 5v14",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c3 3 3.500 6 3.500 9s-.5 6-3.500 9c-3-3-3.500-6-3.500-9s.5-6 3.500-9z", clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.500 2", key: "M14 14a5 5 0 1 0-4.600-3L3 17.500V21h3.500v-2.500H9V16l1.500-1.500M15.500 8.500h.01", trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  out: "M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9", list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01", queue: "M4 5h16v5H4zM4 14h16v5H4z", flow: "M6 8a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM18 21a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM6 8v4a3 3 0 0 0 3 3h6a3 3 0 0 1 3 1", undo: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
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
const bytes = (n) => (!Number.isFinite(n) ? "–" : n < 1000 ? `${n} B` : n < 1e6 ? `${trim(n / 1e3)} KB` : n < 1e9 ? `${trim(n / 1e6)} MB` : `${trim(n / 1e9)} GB`);
const ms = (n) => (!n ? "–" : `${n < 10 ? trim(n) : Math.round(n)} ms`);
const many = (n, one, more = `${one}s`) => `${amount(n)} ${n === 1 ? one : more}`;
const percent = (part, whole) => (!whole || !part ? "0%" : (part / whole) * 100 < 0.01 ? "<0.01%" : `${((part / whole) * 100).toFixed(part / whole < 0.01 ? 2 : 1).replace(/\.0+$/, "")}%`);
const short = (id) => String(id || "").slice(0, 8);
const plain = (type) => ({ d1: "D1", kv_namespace: "KV", r2_bucket: "R2", durable_object_namespace: "Durable Object", secret_text: "Secret", plain_text: "Variable", ai: "Workers AI" })[type] || type.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
function ago(t) {
  const d = Date.now() - t;
  return d < MINUTE ? "just now" : d < HOUR ? `${Math.floor(d / MINUTE)}m ago` : d < DAY ? `${Math.floor(d / HOUR)}h ago` : d < 30 * DAY ? `${Math.floor(d / DAY)}d ago` : new Date(t).toLocaleDateString("en-US", { day: "numeric", month: "short", year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}
const when = (t) => h("time", { class: "num", title: new Date(t).toLocaleString(), "data-at": t }, ago(t));
setInterval(() => document.querySelectorAll("time[data-at]").forEach((el) => (el.textContent = ago(+el.dataset.at))), 30_000);

// --- Asking main.js ----------------------------------------------------------

class Trouble extends Error {
  constructor(message, need) {
    super(message);
    this.need = need;
  }
}
async function ask(message) {
  const answer = await window.socode.post(message);
  if (answer.error !== undefined) throw new Trouble(answer.error, answer.need);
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
    toast(error.need ? `The token may not do this. Add “${error.need.replace(": Read", ": Edit")}” to it on Cloudflare.` : error.message, "bad");
    return undefined;
  } finally {
    if (button) button.disabled = false;
  }
}
const press = (work, done) => (event) => void act(event, work, done);
const copy = (value) => press(() => run("copy", { value }), "Copied");
const openUrl = (url) => press(() => run("open", { url }));

// --- State ---------------------------------------------------------------------

const TABS = [["overview", "Overview"], ["deploys", "Deploys"], ["logs", "Logs"], ["data", "Data"], ["jobs", "Jobs"], ["usage", "Usage"]];
const KEEP = `cloudflare:${window.socode.panel?.contribution || ""}`;
let kept = {};
try {
  kept = JSON.parse(localStorage.getItem(KEEP)) || {};
} catch {
  // The first time, or a page without storage.
}
const S = { state: null, tab: kept.tab || "overview", pick: kept.pick || "", span: kept.span || "24h", kind: kept.kind || "d1", logs: "live", chosen: "pick" in kept };
const keep = () => {
  try {
    localStorage.setItem(KEEP, JSON.stringify({ tab: S.tab, pick: S.pick, span: S.span, kind: S.kind }));
  } catch {
    // Kept for this page only.
  }
};
const picked = () => {
  const at = S.pick.indexOf(":");
  return at > 0 ? { pages: S.pick.startsWith("pages:"), name: S.pick.slice(at + 1) } : null;
};
const targetOf = (at) => at && S.state.targets.find((t) => t.name === at.name && (t.kind === "pages") === at.pages);
const watchOf = (at) => at && !at.pages && S.state.watches.find((w) => w.worker === at.name);

const known = new Map(); // the last answer to each question, so a tab opens at once
const slots = new Set();

/** A place on the page that draws one answer: old at once, new when it is there. */
function slot(name, args, draw, { waiting = () => skeleton(3), cls = "" } = {}) {
  const el = h("div", { class: cls });
  const key = `${S.state.account}|${S.state.checkout}|${name}|${JSON.stringify(args)}`;
  let drawn = "";
  const show = (value) => {
    const now = JSON.stringify(value);
    if (now === drawn) return;
    drawn = now;
    el.replaceChildren(...flat([draw(value)]));
  };
  const me = {
    el, name,
    async load(fresh = false) {
      try {
        const value = await look(name, args, fresh);
        known.set(key, value);
        if (known.size > 120) known.delete(known.keys().next().value);
        show(value);
      } catch (error) {
        if (known.has(key) && !error.need) return;
        drawn = "";
        el.replaceChildren(trouble(error, () => {
          el.replaceChildren(waiting());
          void me.load(true);
        }));
      }
    },
  };
  slots.add(me);
  if (known.has(key)) show(known.get(key));
  else el.append(waiting());
  void me.load();
  return el;
}
function trouble(error, again) {
  return error.need
    ? none("key", "The token may not read this", `Add “${error.need}” to it on Cloudflare, then try again.`, btn("Edit the token", openUrl("https://dash.cloudflare.com/profile/api-tokens"), { kind: "sm", glyph: "external" }), btn("Try again", again, { kind: "sm quiet" }))
    : none("alert", "Could not load this", error.message, btn("Try again", again, { kind: "sm" }));
}
const skeleton = (rows, height = 30) => h("div", { class: "stack", "aria-label": "Loading" }, ...Array.from({ length: rows }, (_, n) => h("div", { class: "sk", style: `height:${height}px;width:${100 - n * 11}%` })));
async function reload(names, fresh) {
  for (const s of slots) if (!s.el.isConnected) slots.delete(s);
  await Promise.all([...slots].filter((s) => !names || names.includes(s.name)).map((s) => s.load(fresh)));
}
setInterval(() => document.visibilityState === "visible" && S.state?.signedIn && reload(["metrics", "totals", "deployments", "builds", "queues"]), MINUTE);

// --- Over the page ---------------------------------------------------------------

let toasting = 0;
function toast(message, tone = "") {
  document.querySelector(".toast")?.remove();
  clearTimeout(toasting);
  document.body.append(h("div", { class: `toast ${tone}`, role: "status" }, icon(tone === "bad" ? "alert" : "check"), h("span", { class: "wrapany" }, message)));
  toasting = setTimeout(() => document.querySelector(".toast")?.remove(), tone === "bad" ? 9000 : 2600);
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
      said.replaceChildren(note("bad", error.need ? `The token may not do this. Add “${error.need}” to it on Cloudflare.` : error.message));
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
function spark(values, tone = "--cf") {
  const canvas = h("canvas", { class: "spark", "aria-hidden": "true" });
  requestAnimationFrame(() => canvas.isConnected && area(canvas, values, tone, { line: 1.3, cell: 3, pad: 2 }));
  return canvas;
}
function traffic({ requests, errors, from, step }) {
  const canvas = h("canvas", { role: "img", "aria-label": `Requests over time, at most ${amount(Math.max(...requests))}` });
  const cross = h("div", { class: "cross", hidden: true });
  const tip = h("div", { class: "tip", hidden: true });
  const box = h("div", { class: "chart" }, canvas, cross, tip);
  const draw = () => {
    if (!canvas.isConnected) return;
    area(canvas, requests, "--cf");
    const g = canvas.getContext("2d");
    const top = Math.max(...errors);
    g.fillStyle = color("--red");
    const wide = canvas.clientWidth / Math.max(1, errors.length - 1);
    errors.forEach((n, i) => n && g.fillRect(Math.min(canvas.clientWidth - 4, Math.max(0, i * wide - 2)), canvas.clientHeight - 4 - (n / top) * 20, 4, 4 + (n / top) * 20));
  };
  new ResizeObserver(draw).observe(box);
  const label = (t) => new Date(t).toLocaleString("en-US", step >= 6 * HOUR ? { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false } : { hour: "2-digit", minute: "2-digit", hour12: false });
  box.onmousemove = (event) => {
    const w = box.clientWidth;
    const i = Math.round(((event.clientX - box.getBoundingClientRect().left) / w) * (requests.length - 1));
    const x = (i / Math.max(1, requests.length - 1)) * w;
    cross.hidden = tip.hidden = false;
    cross.style.left = `${x}px`;
    tip.replaceChildren(h("div", { class: "t2" }, label(from + i * step)), h("div", { class: "num strong" }, many(requests[i], "request")), ...(errors[i] ? [h("div", { class: "num red" }, many(errors[i], "error"))] : []));
    tip.style.left = `${Math.min(w - tip.offsetWidth, Math.max(0, x > w / 2 ? x - tip.offsetWidth - 8 : x + 8))}px`;
  };
  box.onmouseleave = () => (cross.hidden = tip.hidden = true);
  const marks = [0, 1, 2, 3].map((n) => label(from + Math.round((n / 3) * (requests.length - 1)) * step));
  return [box, h("div", { class: "axis num" }, ...marks.map((m) => h("span", {}, m)))];
}
window.socode.theme?.onChange?.(() => draw());

// --- The frame ------------------------------------------------------------------------

const app = document.getElementById("app");
const body = h("main", { class: "body" });
let leave = null; // what a tab stops when it goes

function go(changes) {
  Object.assign(S, changes);
  S.chosen = true;
  keep();
  draw();
}

function draw() {
  leave?.();
  leave = null;
  const s = S.state;
  if (!s?.ready) return app.replaceChildren(h("div", { class: "page" }, skeleton(4)));
  if (!s.signedIn) return app.replaceChildren(h("main", { class: "body", style: "display:flex" }, signIn()));
  if (!s.account) {
    return app.replaceChildren(h("main", { class: "body", style: "display:flex" }, h("div", { style: "margin:auto" }, none("alert", "Could not reach Cloudflare", s.problem,
      btn("Try again", press(() => run("retry")), { kind: "main" }), btn("Use another token", press(() => run("signOut")), { kind: "quiet" })))));
  }
  const at = picked();
  app.replaceChildren(top(at), tabs(at), body);
  body.scrollTop = 0;
  const made = { overview, deploys, logs, data, jobs, usage }[S.tab](at);
  body.replaceChildren(made);
}

function top(at) {
  const refresh = ib("refresh", "Refresh", async () => {
    refresh.classList.add("spin");
    try {
      await run("refresh");
      await reload(null, true);
    } catch (error) {
      toast(error.message, "bad");
    }
    refresh.classList.remove("spin");
  });
  return h("div", { class: "top" },
    h("button", { class: "pick", "aria-haspopup": "menu", title: "Choose a Worker", onclick: (event) => void workerMenu(event.currentTarget) }, h("img", { src: "images/mark.svg", alt: "Cloudflare" }), h("span", { class: "cut" }, at ? at.name : "All Workers"), icon("down")),
    h("span", { class: "sp" }), refresh,
    ib("more", "More", (event) => menu(event.currentTarget, [
      { label: "Open on Cloudflare", glyph: "external", run: () => void act(null, () => run("dashboard", at ? { worker: at.name, pages: at.pages } : {})) },
      ...(S.state.accounts.length > 1 ? ["-", { title: "Account" }, ...S.state.accounts.map((a) => ({ label: a.name, on: a.id === S.state.account, run: () => void act(null, () => run("account", { id: a.id })).then(() => go({ pick: "" })) }))] : []),
      "-", { label: "Forget the API token", glyph: "out", run: () => dialog({ title: "Forget the API token?", body: h("p", {}, "It is removed from your keychain. On Cloudflare it stays valid until you delete it there."), label: "Forget", yes: () => run("signOut") }) },
    ], { right: true })));
}

async function workerMenu(anchor) {
  const key = (kind, name) => `${kind}:${name}`;
  const [all, totals] = await Promise.all([look("workers").catch(() => ({ workers: [], pages: [] })), look("totals").catch(() => ({}))]);
  const mine = S.state.targets.map((t) => key(t.kind === "pages" ? "pages" : "worker", t.name));
  const item = (id, name) => ({ label: name, on: id === S.pick, dot: totals[name]?.errors ? "bad" : id.startsWith("pages:") ? "" : totals[name] ? "ok" : "", right: id.startsWith("pages:") ? "Pages" : totals[name] ? amount(totals[name].requests) : "", run: () => go({ pick: id }) });
  const rest = [...all.workers.map((w) => [key("worker", w.name), w.name]), ...all.pages.map((n) => [key("pages", n), n])].filter(([id]) => !mine.includes(id)).sort((a, b) => (totals[b[1]]?.requests || 0) - (totals[a[1]]?.requests || 0));
  if (!anchor.isConnected) return;
  menu(anchor, [{ label: "All Workers", on: !S.pick, glyph: "list", run: () => go({ pick: "" }) },
    ...(mine.length ? [{ title: "This project" }, ...S.state.targets.map((t, n) => item(mine[n], t.name))] : []),
    ...(rest.length ? [{ title: mine.length ? "Others in the account" : "In the account" }, ...rest.map(([id, name]) => item(id, name))] : [])], { search: all.workers.length > 7 });
}

const tabs = (at) => h("nav", { class: "tabs", role: "tablist" }, ...TABS.map(([id, label]) =>
  h("button", { class: "tab", role: "tab", "aria-selected": String(S.tab === id), onclick: () => S.tab !== id && go({ tab: id }) }, label, id === "deploys" && watchOf(at)?.verdict === "errors" && h("b", {}))));

// --- Sign-in ------------------------------------------------------------------------------

function signIn() {
  const readOnly = h("input", { type: "checkbox" });
  const token = h("input", { type: "password", placeholder: "Paste the token", autocomplete: "off", spellcheck: "false", "aria-label": "API token", onkeydown: (event) => event.key === "Enter" && connect.click() });
  const said = h("div", {}, S.state.problem && note("bad", S.state.problem));
  const connect = btn("Connect", async () => {
    connect.disabled = true;
    said.replaceChildren();
    try {
      await run("connect", { token: token.value });
      token.value = "";
    } catch (error) {
      said.replaceChildren(note("bad", error.message));
    }
    connect.disabled = false;
  }, { kind: "main" });
  return h("div", { class: "sign" },
    h("div", {}, h("img", { src: "images/mark.svg", alt: "" }), h("h1", {}, "See your code in production"), h("p", { class: "lead" }, "Deploy, watch what happens, and roll back. Connect with an API token that stays in your keychain.")),
    h("ol", {},
      h("li", {}, h("div", {}, h("div", { class: "strong" }, "Make a token"), h("p", { class: "s t2" }, "The page opens with most permissions filled in. Add these three there:")),
        h("div", {}, ...[["Workers Tail", "Read"], ["Workers Observability", "Read"], ["Workers Builds Configuration", "Edit"]].map(([name, level]) => h("div", { class: "perm" }, h("span", {}, name), h("span", { class: "t3" }, level)))),
        h("div", { class: "row" }, btn("Open the token page", press(() => run("tokenPage", { readOnly: readOnly.checked })), { glyph: "external" }), ib("copy", "Copy the link, to open it in another browser", press(() => run("tokenLink", { readOnly: readOnly.checked }), "Link copied"))),
        h("label", { class: "check" }, readOnly, "Only look: no rollbacks or edits")),
      h("li", {}, h("div", { class: "strong" }, "Paste it here"), h("label", { class: "field" }, icon("key"), token), connect, said)));
}

// --- Overview --------------------------------------------------------------------------------

function everyWorker() {
  const mine = S.state.targets;
  const names = new Set(mine.map((t) => t.name));
  const sum = (totals, key) => Object.values(totals).reduce((n, t) => n + t[key], 0);
  const line = (name, sub, t, pages) => h("button", { class: "li", onclick: () => go({ pick: `${pages ? "pages" : "worker"}:${name}` }) },
    dot(t?.errors ? "bad" : t?.requests ? "ok" : ""), h("span", { class: "main" }, h("b", { class: "cut" }, name), sub && h("span", { class: "s t3 cut" }, sub)),
    t?.requests > 0 && spark(t.series), h("span", { class: "num", style: "width:66px;text-align:right" }, h("span", { class: t ? "" : "t3" }, pages ? "Pages" : t ? amount(t.requests) : "–"), t?.errors > 0 && h("span", { class: "xs red", style: "display:block" }, many(t.errors, "error"))));
  const lists = (totals) => slot("workers", {}, (all) => {
    const there = new Set([...all.workers.map((w) => w.name), ...all.pages]);
    const rest = all.workers.filter((w) => !names.has(w.name)).sort((a, b) => (totals[b.name]?.requests || 0) - (totals[a.name]?.requests || 0) || b.at - a.at);
    return h("div", { class: "col" },
      mine.length > 0 && section("This project", null, h("div", { class: "list" }, ...mine.map((t) => line(t.name, [t.config, t.env && `env ${t.env}`, !there.has(t.name) && "not deployed here yet"].filter(Boolean).join(" · "), totals[t.name], t.kind === "pages")))),
      section(mine.length ? "Others in the account" : "Workers", h("span", { class: "xs t3" }, "Requests, 24 hours"), rest.length || all.pages.length ? h("div", { class: "list" }, ...rest.map((w) => line(w.name, `Changed ${ago(w.at)}`, totals[w.name])), ...all.pages.filter((n) => !names.has(n)).map((n) => line(n, "", null, true))) : none("rocket", "No Workers yet", "Deploy one from a project and it shows here.")));
  }, { waiting: () => skeleton(6, 40) });
  const series = (totals) => Object.values(totals).reduce((all, t) => all.map((n, i) => n + t.series[i]), Array(24).fill(0));
  return h("div", { class: "page" },
    ...S.state.broken.map((b) => note("warn", h("b", { class: "strong" }, b.config), " could not be read: ", b.problem)),
    S.state.scanProblem && note("warn", "The project could not be read: ", S.state.scanProblem),
    slot("totals", {}, (totals) => h("div", { class: "col" },
      h("div", {}, h("div", { class: "hero" }, h("div", {}, h("div", { class: "lbl" }, "Requests, last 24 hours"), h("div", { class: "big num" }, amount(sum(totals, "requests")))), h("span", { class: "sp" }), sum(totals, "errors") ? pill(many(sum(totals, "errors"), "error"), "bad") : pill("No errors", "ok")),
        traffic({ requests: series(totals), errors: Array(24).fill(0), from: (Math.floor(Date.now() / HOUR) - 23) * HOUR, step: HOUR })),
      lists(totals)), { waiting: () => h("div", { class: "col" }, h("div", { class: "sk", style: "height:200px" }), skeleton(5, 40)) }));
}

function metrics(at) {
  const place = h("div", {});
  const show = () => place.replaceChildren(slot("metrics", { worker: at.name, span: S.span }, ({ now, before, requests, errors, from, step, statuses }) => {
    const change = (a, b) => b > 0 && Math.abs(a - b) / b > 0.005 && `${a >= b ? "+" : "−"}${a / b > 10 ? ">900%" : percent(Math.abs(a - b), b)}`;
    return [
      h("div", { class: "hero" }, h("div", {}, h("div", { class: "lbl" }, "Requests"), h("div", { class: "big num" }, amount(now.requests))), h("span", { class: "delta num", title: "Against the period before" }, change(now.requests, before?.requests)), h("span", { class: "sp" }),
        segments(S.span, [["1h", "1h"], ["24h", "24h"], ["7d", "7d"]], (span) => (Object.assign(S, { span }), keep(), show()))),
      traffic({ requests, errors, from, step }),
      h("div", { class: "stats num" },
        h("div", { class: "stat", title: Object.entries(statuses).map(([k, n]) => `${k}: ${n}`).join("\n") }, h("div", { class: "lbl" }, "Errors"), h("div", { class: `val ${now.errors ? "red" : ""}` }, now.errors ? amount(now.errors) : "None"), now.errors > 0 && h("div", { class: "xs t2" }, percent(now.errors, now.requests))),
        h("div", { class: "stat" }, h("div", { class: "lbl" }, "CPU p99"), h("div", { class: "val" }, ms(now.cpu)), h("div", { class: "xs t2" }, now.requests > 0 && `p50 ${ms(now.cpu50)}`)),
        h("div", { class: "stat" }, h("div", { class: "lbl" }, "Subrequests"), h("div", { class: "val" }, amount(now.subrequests)), h("div", { class: "xs t2 num" }, change(now.subrequests, before?.subrequests)))),
    ].flat();
  }, { waiting: () => h("div", { class: "sk", style: "height:290px" }) }));
  show();
  return place;
}

function overview(at) {
  if (!at) return everyWorker();
  const target = targetOf(at);
  if (at.pages) return h("div", { class: "page" }, target && ship(at, target), section("Deployments", null, pagesList(at, 4)));
  return h("div", { class: "page" }, h("div", { class: "cols" },
    h("div", { class: "col" }, watchBox(at), metrics(at)),
    h("div", { class: "col" }, target ? ship(at, target) : liveLine(at), about(at))));
}

const SOURCE = { wrangler: "Wrangler", dash: "the dashboard", api: "the API", workers_ci: "Workers Builds", terraform: "Terraform" };
const liveLine = (at) => slot("deployments", { worker: at.name }, ([live]) => live && h("div", { class: "row s" }, dot("ok"), h("span", { class: "mono strong" }, short(live.versions[0]?.id)), h("span", { class: "t2" }, "live since ", when(live.at))), { waiting: () => skeleton(1, 18) });

/** What a deploy would change, and the button. */
function ship(at, target) {
  const s = S.state;
  const waiting = watchOf(at)?.phase === "waiting";
  const from = s.checkouts.length > 1 && choose(s.checkouts.find((c) => c.path === s.checkout)?.name || "Checkout", () => s.checkouts.map((c) => ({ label: c.name, on: c.path === s.checkout, run: () => void act(null, () => run("checkout", { path: c.path })) })), { search: s.checkouts.length > 8, right: true });
  const deploy = (plan) => btn(waiting ? "Deploying in the terminal" : "Deploy", () => askDeploy(target, plan), { kind: "main", glyph: "rocket", disabled: waiting });
  return h("div", { class: "ship" }, h("div", { class: "row" }, h("div", { class: "cut", style: "flex:1" }, h("div", { class: "strong cut", title: target.config }, target.config), target.env && h("div", { class: "s t3" }, `Environment ${target.env}`)), from),
    at.pages ? deploy(null) : slot("plan", { target: target.id }, (plan) => h("div", { class: "stack" },
      plan.live ? h("div", { class: "row s" }, dot("ok"), h("span", { class: "mono" }, short(plan.live.versions[0]?.id)), h("span", { class: "t2" }, "live since ", when(plan.live.at))) : h("div", { class: "row s t2" }, dot(), "Not deployed in this account yet"),
      plan.files && (plan.changed ? h("button", { class: "row s", onclick: () => filesDialog(plan) }, icon("file"), h("span", { class: "link" }, `${many(plan.changed, "file")} changed since`), h("span", { class: "num" }, h("span", { class: "green" }, `+${plan.files.reduce((n, f) => n + (f.added || 0), 0)}`), " ", h("span", { class: "red" }, `−${plan.files.reduce((n, f) => n + (f.removed || 0), 0)}`))) : h("div", { class: "row s t2" }, icon("check"), "Same code as the live version")),
      ...plan.warnings.map((w) => note("warn", w)),
      deploy(plan),
      h("div", { class: "row", style: "justify-content:center;gap:2px" }, ...plan.migrations.filter((m) => m.pending.length && !m.fresh).map((m) => btn("Apply migrations", () => askMigrate(target, m), { kind: "sm quiet", glyph: "db" })),
        btn("Preview", () => dialog({ title: `Deploy a preview of ${target.name}?`, body: h("p", {}, "It gets its own address and leaves the live version alone. It can use the same databases and buckets, as your config says."), label: "Deploy preview", yes: () => run("preview", { target: target.id }) }), { kind: "sm quiet", glyph: "eye" }))), { waiting: () => skeleton(3, 24) }));
}
const filesDialog = (plan) => dialog({
  title: `${many(plan.changed, "file")} changed`, label: "Done", yes: async () => {},
  body: [!plan.from.sure && h("p", { class: "s" }, "Compared with the commit you were on when the live version was deployed."), h("div", { class: "list", style: "max-height:360px;overflow:auto;padding:0 8px;margin:0 -8px" }, ...plan.files.map((f) => h("button", { class: "li", style: "min-height:32px;padding:4px 0", onclick: press(() => run("source", { file: f.path })) }, h("span", { class: "main mono cut", title: f.path }, f.path), h("span", { class: "num xs" }, h("span", { class: "green" }, `+${f.added || 0}`), " ", h("span", { class: "red" }, `−${f.removed || 0}`)))))],
});
function askDeploy(target, plan) {
  const command = h("input", { value: target.command, spellcheck: "false", "aria-label": "Command", class: "mono" });
  dialog({
    title: `Deploy ${target.name}?`, label: "Deploy", glyph: "rocket",
    body: [h("p", {}, "It runs in a terminal with your own Wrangler sign-in. Then the new version is watched for errors."), h("label", { class: "field", style: "flex:none;height:34px" }, h("span", { class: "mono t3" }, "$"), command), ...(plan?.warnings || []).map((w) => note("warn", w))],
    yes: () => run("deploy", { target: target.id, command: command.value }),
  });
}
const askMigrate = (target, m) => dialog({
  title: `Apply ${many(m.pending.length, "migration")} to ${m.name}?`, label: "Apply", tone: "bad",
  body: [h("p", {}, "This changes the production database. It runs in a terminal."), h("pre", { class: "code" }, m.pending.join("\n"))],
  yes: () => run("migrate", { target: target.id, name: m.name }),
});

const about = (at) => h("div", { class: "col" },
  slot("addresses", { worker: at.name }, ({ urls, crons }) => (urls.length || crons.length) > 0 && section("Reached at", null, h("div", { class: "list" },
    ...urls.map((u) => h("button", { class: "li", style: "min-height:34px", onclick: openUrl(`https://${u}`) }, icon("globe"), h("span", { class: "main cut" }, u), h("span", { class: "acts t3" }, icon("external")))),
    ...crons.map((c) => h("div", { class: "li", style: "min-height:34px" }, icon("clock"), h("span", { class: "main mono" }, c))))), { waiting: () => skeleton(2, 24) }),
  slot("bindings", { worker: at.name }, (list) => list.length > 0 && section("Uses", null, h("dl", { class: "kv" }, ...list.flatMap((b) => [h("dt", { class: "mono cut", title: b.name }, b.name), h("dd", { class: "cut" }, plain(b.type))]))), { waiting: () => skeleton(3, 18) }));

// --- The watch -----------------------------------------------------------------------------------

function watchBox(at) {
  const w = watchOf(at);
  if (!w) return null;
  const waiting = w.phase === "waiting";
  const going = waiting || w.phase === "watching";
  const part = waiting ? 0.25 : w.phase === "watching" ? Math.min(1, Math.max(0.03, (Date.now() - w.deployedAt) / (w.endsAt - w.deployedAt))) : 1;
  const turn = 2 * Math.PI * 14;
  const ring = svg("svg", { class: `ring ${waiting ? "wait" : ""}`, viewBox: "0 0 34 34" }, svg("circle", { cx: 17, cy: 17, r: 14 }), svg("circle", { class: "go", cx: 17, cy: 17, r: 14, "stroke-dasharray": turn, "stroke-dashoffset": turn * (1 - part) }));
  const title = w.phase === "reverted" ? "Rolled back" : waiting ? "Deploying" : w.phase === "ended" ? "No longer watched" : { errors: "More errors than before", slow: "Uses more CPU than before", ok: "Looks fine so far", quiet: "Waiting for traffic" }[w.verdict] || "New version is live";
  const left = Math.max(1, Math.ceil((w.endsAt - Date.now()) / MINUTE));
  const sub = waiting ? "Waiting for the new version to go live" : [`Version ${short(w.version)}`, w.phase === "watching" && `${left} min left`, w.note].filter(Boolean).join(" · ");
  const rate = (m) => (m?.requests ? m.errors / m.requests : 0);
  const most = Math.max(rate(w.before), rate(w.now), 0.0001);
  const compare = (label, m, now) => [h("span", { class: "t2" }, label), h("span", { class: "bar" }, h("i", { class: now ? "now" : "", style: `width:${(rate(m) / most) * 100}%` })), h("span", { class: "num" }, m ? `${percent(m.errors, m.requests)} of ${amount(m.requests)}` : "–")];
  return h("section", { class: `watch ${w.phase === "reverted" ? "" : w.verdict}` },
    h("div", { class: "row", style: "gap:12px" }, ring, h("div", { style: "min-width:0;flex:1" }, h("h2", {}, w.phase === "done" && w.verdict === "ok" ? "The new version looks fine" : title), h("div", { class: "s t2" }, sub)),
      going ? ib("x", "Stop watching", press(() => run("unwatch", { worker: w.worker }))) : ib("x", "Dismiss", press(() => run("dismiss", { worker: w.worker })))),
    w.now && h("div", { class: "versus" }, ...compare("Day before", w.before), ...compare("Since", w.now, true)),
    w.verdict === "slow" && h("p", { class: "s", style: "margin-top:10px" }, `CPU p99 went from ${ms(w.before?.cpu)} to ${ms(w.now?.cpu)}.`),
    w.trouble && h("p", { class: "s t2", style: "margin-top:10px" }, w.trouble),
    w.groups.length > 0 && h("div", { style: "margin-top:12px" }, ...w.groups.map((g) => errorRow(at, g))),
    w.version && w.phase !== "reverted" && h("div", { class: "row wrap", style: "margin-top:13px" }, w.canRollBack && btn("Roll back", () => void askRollback(at), { kind: w.verdict === "errors" ? "bad" : "", glyph: "back" }), w.verdict === "errors" && !w.groups.length && fixButton(at, null)));
}

async function askRollback(at, version) {
  const check = await act(null, () => run("rollbackCheck", { worker: at.name, version }));
  if (!check) return;
  let force = false;
  const more = h("div", { class: "stack" }, check.moved.length > 0 && note("warn", `D1 migrations applied since: ${check.moved.join(", ")}. Check that the old version works with them.`));
  dialog({
    title: `Roll back ${at.name}?`, label: "Roll back", tone: "bad", glyph: "back",
    body: [h("p", {}, "Version ", h("span", { class: "mono" }, short(check.to)), check.at ? [" from ", when(check.at)] : "", " goes live for all traffic, with its code and settings."), note("", "Data in D1, KV, R2 and Durable Objects stays as it is now."), more],
    yes: async () => {
      const answer = await run("rollback", { worker: at.name, version: check.to, force });
      if (!answer.secrets) return void toast(`${short(check.to)} is live`, "ok");
      force = true;
      more.replaceChildren(note("bad", "Secrets changed since that version, and it would run with the old ones. ", answer.secrets, " Press Roll back again to go on."));
      return true;
    },
  });
}

// --- Errors ------------------------------------------------------------------------------------------

function frames(stack) {
  return String(stack || "").split("\n").map((l) => /^\s*at (?:(.*?) \()?(.+?):(\d+):(\d+)\)?\s*$/.exec(l)).filter(Boolean).map((m) => ({ fn: m[1] || "anonymous", file: m[2], line: +m[3], column: +m[4] }));
}
const fixButton = (at, error) => targetOf(at) && btn("Fix with agent", press(() => run("fix", { worker: at.name, error }), "An agent works on it in a new worktree"), { kind: "sm", glyph: "spark" });
function errorRow(at, g) {
  const all = frames(g.stack);
  const box = h("div", { class: "frames" });
  const show = (n) => box.replaceChildren(...all.slice(0, n).map((f) => h("button", { class: "frame", title: `${f.file}:${f.line}`, onclick: press(() => run("source", { worker: at.name, file: f.file, line: f.line, column: f.column })) }, h("span", { class: "cut" }, f.fn), h("span", { class: "at cut" }, `${f.file.split("/").slice(-2).join("/")}:${f.line}`))),
    ...(all.length > n ? [h("button", { class: "frame t3", onclick: () => show(99) }, `${all.length - n} more`)] : []));
  show(3);
  return h("article", { class: "err" },
    h("div", { class: "row", style: "align-items:flex-start;gap:10px" }, h("span", { class: "pill bad num times" }, `${amount(g.count)}×`),
      h("div", { style: "min-width:0;flex:1" }, h("h3", { class: "sel wrapany" }, `${g.name}: ${g.message}`), h("div", { class: "s t2 wrapany" }, [g.url, g.version && short(g.version)].filter(Boolean).join(" · "), " · ", when(g.at)))),
    all.length > 0 && box,
    (targetOf(at) || g.issue) && h("div", { class: "row", style: "margin-top:9px" }, fixButton(at, g), g.issue && btn("Resolve", press(() => run("resolve", { issue: g.issue }), "Marked as resolved"), { kind: "sm quiet", glyph: "check" })));
}

// --- Deploys --------------------------------------------------------------------------------------------

const pickFirst = (glyph, what) => h("div", { class: "page" }, none(glyph, "Choose a Worker", what, btn("Choose", (event) => void workerMenu(event.currentTarget), { kind: "sm" })));
const buildTone = (s) => (/success/.test(s) ? "ok" : /fail/.test(s) ? "bad" : /cancel|skip/.test(s) ? "" : "busy");

function deploys(at) {
  if (!at) return pickFirst("rocket", "Its versions, builds and previews show here.");
  if (at.pages) return h("div", { class: "page" }, section("Deployments", null, pagesList(at, 25)));
  return h("div", { class: "page" }, watchBox(at), h("div", { class: "cols" },
    section("Versions", null, slot("deployments", { worker: at.name }, (list) => list.length ? h("div", { class: "line" }, ...list.map((d, n) => deployment(at, d, n === 0))) : none("rocket", "Nothing deployed yet"), { waiting: () => skeleton(5, 42) })),
    h("div", { class: "col" },
      section("Builds", null, slot("builds", { worker: at.name }, (list) => list.length ? h("div", { class: "list" }, ...list.map((b) => build(at, b))) : h("p", { class: "s t3" }, "Not connected to a repository."))),
      section("Previews", null, slot("previews", { worker: at.name }, (list) => list.length ? h("div", { class: "list" }, ...list.map((p) => h("button", { class: "li", onclick: p.url ? openUrl(p.url) : undefined }, icon("eye"), h("span", { class: "main" }, h("b", { class: "cut" }, p.name), h("span", { class: "s t3" }, when(p.at))), S.state.checkouts.some((c) => c.name === p.name) && pill("Your branch", "busy")))) : h("p", { class: "s t3" }, "None yet."))))));
}

function deployment(at, d, live) {
  const v = d.versions[0]?.id || "";
  const more = h("div", { hidden: true, class: "more" });
  const toggle = () => {
    more.hidden = !more.hidden;
    if (!more.hidden && !more.firstChild) more.append(slot("version", { worker: at.name, version: v }, (one) => h("dl", { class: "kv" }, h("dt", {}, "Version"), h("dd", { class: "mono cut sel" }, one.id), ...one.bindings.flatMap((b) => [h("dt", { class: "mono cut" }, b.name), h("dd", {}, plain(b.type))]))));
  };
  const what = d.message && d.message !== "Automatic deployment on upload." ? d.message : d.trigger === "rollback" ? "Rollback" : d.trigger === "secret" ? "A secret changed" : `Deployed with ${SOURCE[d.source] || d.source || "Cloudflare"}`;
  return h("div", {}, h("div", { class: "li hot" }, h("span", { class: `knot ${live ? "ok" : ""}` }),
    h("button", { class: "main", onclick: toggle, title: "Show details" }, h("b", { class: "cut" }, what), h("span", { class: "s t2 cut" }, h("span", { class: "mono" }, d.versions.length > 1 ? d.versions.map((x) => `${short(x.id)} ${x.percent}%`).join(" + ") : short(v)), " · ", when(d.at), d.author && ` · ${d.author}`)),
    h("span", { class: "acts" }, ib("copy", "Copy the version id", copy(v)), !live && d.versions.length === 1 && ib("back", `Roll back to ${short(v)}`, () => void askRollback(at, v))), live && pill("Live", "ok")), more);
}

function build(at, b) {
  const running = !/success|fail|cancel|skip/.test(b.state);
  return h("div", { class: "li hot" }, dot(buildTone(b.state)), h("button", { class: "main", title: "Show the log", onclick: () => logDialog(`Build ${short(b.commit) || short(b.id)}`, "buildLog", { build: b.id }) }, h("b", { class: "cut" }, b.message || b.branch || "Build"), h("span", { class: "s t2 cut" }, [b.branch, b.state || "queued"].filter(Boolean).join(" · "), " · ", when(b.at))),
    h("span", { class: "acts" }, running ? ib("x", "Cancel this build", press(() => run("cancelBuild", { build: b.id }), "Cancelled")) : ib("refresh", "Build it again", () => dialog({ title: "Build this commit again?", body: h("p", {}, "A build of the production branch deploys when it is done."), label: "Build", yes: () => run("retryBuild", { worker: at.name, build: b.id }) }))));
}
const logDialog = (title, name, args) => dialog({ title, label: "Done", yes: async () => {}, body: slot(name, args, (lines) => h("pre", { class: "code", style: "max-height:60vh" }, lines.join("\n") || "This log is empty.")) });

const pagesList = (at, most) => slot("pages", { worker: at.name }, (list) => list.length ? h("div", { class: "list" }, ...list.slice(0, most).map((d) => h("div", { class: "li hot" }, dot(d.live ? "ok" : buildTone(d.state) === "ok" ? "" : buildTone(d.state)),
  h("button", { class: "main", title: "Show the build log", onclick: () => logDialog(`Build ${d.short}`, "pagesLog", { worker: at.name, build: d.id }) }, h("b", { class: "cut" }, d.message || d.short), h("span", { class: "s t2 cut" }, [d.branch || d.env, short(d.commit), d.state !== "success" && `${d.stage} ${d.state}`].filter(Boolean).join(" · "), " · ", when(d.at))),
  h("span", { class: "acts" }, ib("external", "Open this deployment", openUrl(d.url)), !d.live && d.env === "production" && d.state === "success" && ib("back", `Roll back to ${d.short}`, () => dialog({ title: `Roll back ${at.name}?`, body: [h("p", {}, `Deployment ${d.short} goes live.`), note("", "Data in D1, KV and R2 stays as it is now.")], label: "Roll back", tone: "bad", yes: () => run("pagesRollback", { worker: at.name, id: d.id }) }))), d.live && pill("Live", "ok")))) : none("globe", "Nothing deployed yet"), { waiting: () => skeleton(4, 42) });

// --- Logs -------------------------------------------------------------------------------------------------

const clock = (t) => new Date(t).toLocaleTimeString("en-GB");
let onTail = null;
function logs(at) {
  if (!at) return pickFirst("list", "Live requests, stored logs and errors show here.");
  if (at.pages) S.logs = "live";
  const mode = S.logs;
  let needle = "", only = false;
  const list = h("div", { class: "logs", role: "log" });
  const status = h("span", { class: "row s t2" });
  const change = (to) => (Object.assign(S, { logs: to }), draw());
  const input = h("input", { placeholder: mode === "live" ? "Filter" : "Search the logs", "aria-label": "Search", oninput: () => mode === "live" && ((needle = input.value.toLowerCase()), redo()), onkeydown: (event) => event.key === "Enter" && mode === "history" && ((needle = input.value), redo()) });
  const errorsOnly = h("label", { class: "check" }, h("input", { type: "checkbox", onchange: (event) => ((only = event.target.checked), redo()) }), "Errors only");
  const tools = h("span", { class: "row" });
  const bar = h("div", { class: "bar2" }, !at.pages && segments(mode, [["live", "Live"], ["history", "History"], ["errors", "Errors"]], change), h("span", { class: "sp" }), tools, mode !== "errors" && [h("span", { class: "break" }), h("label", { class: "field" }, icon("search"), input), errorsOnly]);
  let redo = () => {};
  if (mode === "errors") {
    return h("div", { class: "page full" }, bar, h("div", { class: "logs", style: "font:inherit;padding:4px 16px 24px" }, slot("errors", { worker: at.name }, ({ groups }) => groups.length ? h("div", {}, ...groups.map((g) => errorRow(at, g))) : none("check", "No errors in the last 24 hours", "Errors show here when the Worker keeps logs."), { waiting: () => skeleton(4, 50) })));
  }
  if (mode === "history") {
    tools.append(segments(S.span, [["1h", "1h"], ["24h", "24h"], ["7d", "7d"]], (span) => (Object.assign(S, { span }), keep(), draw())));
    redo = () => list.replaceChildren(slot("history", { worker: at.name, span: S.span, search: needle, errorsOnly: only }, (lines) => lines.length ? h("div", {}, ...lines.map((l) => h("div", { class: `lg ${l.level === "error" ? "failed" : ""}`, title: new Date(l.at).toLocaleString() }, h("time", { class: "num" }, clock(l.at)), h("span", { class: "t3" }, ""), h("span", { class: "cut" }, l.what || l.level), h("span", { class: `sub ${l.level}` }, l.stack || l.text)))) : none("list", "No log lines", "A Worker keeps logs when “observability” is on in its Wrangler config. Live works without it."), { waiting: () => h("div", { style: "padding:10px 12px" }, skeleton(7, 18)) }));
    redo();
    return h("div", { class: "page full" }, bar, list);
  }
  const seen = [];
  let paused = false;
  const pause = ib("pause", "Pause", () => {
    paused = !paused;
    pause.replaceChildren(icon(paused ? "play" : "pause"));
    pause.title = paused ? "Go on" : "Pause";
    if (!paused) redo();
  });
  const shows = (e) => (!only || e.failed || e.logs.some((l) => l.level === "error")) && (!needle || JSON.stringify([e.what, e.logs, e.errors, e.status]).toLowerCase().includes(needle));
  const line = (e) => h("div", { class: `lg ${e.failed || e.status >= 500 ? "failed" : ""}` }, h("time", { class: "num" }, clock(e.at)), h("span", { class: `num ${e.failed || e.status >= 500 ? "red" : e.status >= 400 ? "amber" : "t2"}` }, e.status || (e.failed ? "err" : "ok")), h("span", { class: "cut sel", title: e.what }, e.what.replace(/https?:\/\/[^/]+/, "") || "/"),
    ...e.logs.map((l) => h("div", { class: `sub ${l.level}` }, l.text)), ...e.errors.map((x) => h("div", { class: "sub error" }, x.stack || `${x.name}: ${x.message}`)), e.failed && !e.errors.length && h("div", { class: "sub error" }, e.outcome));
  const quiet = () => none("list", "Listening", "Requests show here as they come in.");
  redo = () => {
    const now = seen.filter(shows);
    list.replaceChildren(...(now.length ? now.map(line) : [quiet()]));
    list.scrollTop = list.scrollHeight;
  };
  const say = (tone, text) => status.replaceChildren(dot(tone), text);
  onTail = (message) => {
    if (message.type === "tail") return message.state === "live" ? say("live", "Live") : message.state === "failed" ? (say("bad", "Off"), list.replaceChildren(none("alert", "Live logs are off", message.problem))) : say("busy", "Connecting");
    const end = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    seen.push(...message.events);
    seen.splice(0, seen.length - 1000);
    if (paused) return undefined;
    const fresh = message.events.filter(shows);
    if (fresh.length) list.querySelector(".none")?.remove();
    list.append(...fresh.map(line));
    if (message.missed) list.append(h("div", { class: "lg t3" }, h("span", {}), h("span", {}), many(message.missed, "more request")));
    while (list.childElementCount > 1000) list.firstChild.remove();
    if (end) list.scrollTop = list.scrollHeight;
    return undefined;
  };
  tools.append(status, pause);
  say("busy", "Connecting");
  redo();
  const start = () => ask({ op: "follow", args: { worker: at.name, pages: at.pages } }).catch((error) => (say("bad", "Off"), list.replaceChildren(none("alert", "Live logs are off", error.need ? "Add “Workers Tail: Read” to the token." : error.message))));
  void start();
  followAgain = start;
  leave = () => {
    onTail = followAgain = null;
    void ask({ op: "unfollow" }).catch(() => {});
  };
  return h("div", { class: "page full" }, bar, list);
}
let followAgain = null;

// --- Data --------------------------------------------------------------------------------------------------

const KINDS = [["d1", "D1"], ["kv", "KV"], ["r2", "R2"], ["do", "Objects"]];
const BOUND = { d1: "d1", kv: "kv_namespace", r2: "r2_bucket", do: "durable_object_namespace" };
const NAMES = { d1: "database", kv: "namespace", r2: "bucket", do: "class" };
const last = {}; // the last choice of each kind
function data(at) {
  const kind = S.kind;
  const place = h("div", { class: "stack" });
  const pick = h("span", { class: "row", style: "min-width:0" });
  const list = slot("list", { kind }, (all) => {
    void (async () => {
      const used = new Set(at && !at.pages ? (await look("bindings", { worker: at.name }).catch(() => [])).filter((b) => b.type === BOUND[kind]).map((b) => b.target) : []);
      const mine = (x) => used.has(x.id) || (kind === "do" && at && x.script === at.name);
      const sorted = [...all].sort((a, b) => mine(b) - mine(a) || a.name.localeCompare(b.name));
      if (!sorted.length) return place.replaceChildren(none("db", `No ${NAMES[kind] === "class" ? "Durable Objects" : `${KINDS.find(([k]) => k === kind)[1]} ${NAMES[kind]}s`} yet`));
      const open = (one) => {
        last[kind] = one.id;
        pick.replaceChildren(choose(one.name, () => sorted.map((x) => ({ label: x.name, on: x.id === one.id, right: mine(x) ? "in use here" : x.script || "", run: () => open(x) })), { search: sorted.length > 7 }));
        place.replaceChildren({ d1: database, kv: keyValue, r2: bucket, do: objects }[kind](one));
      };
      return open(sorted.find((x) => x.id === last[kind]) || sorted[0]);
    })();
    return null;
  }, { waiting: () => skeleton(4) });
  return h("div", { class: "page", style: "gap:14px" }, h("div", { class: "row wrap" }, segments(kind, KINDS, (k) => go({ kind: k })), pick), list, place);
}

const grid = (r) => h("div", { class: "grid" }, h("table", {}, h("thead", {}, h("tr", {}, ...r.columns.map((c) => h("th", {}, c)))), h("tbody", {}, ...r.rows.map((cells) => h("tr", {}, ...cells.map((c) => h("td", { class: c === null ? "null" : typeof c === "number" ? "n" : "", title: typeof c === "string" && c.length > 40 ? c : null }, c === null ? "NULL" : String(c))))))));

/** The place to write SQL, shared by D1 and Durable Objects. */
function sqlBox(send, hint, first) {
  const field = h("textarea", { rows: 4, spellcheck: "false", placeholder: "SELECT …", "aria-label": "SQL", onkeydown: (event) => event.key === "Enter" && (event.metaKey || event.ctrlKey) && (event.preventDefault(), go.click()) });
  const out = h("div", {}, first);
  const summary = h("span", { class: "s t2 num" }, hint);
  const show = (r) => {
    summary.textContent = [many(r.total, "row"), r.total > r.rows.length && `first ${r.rows.length} shown`, `${amount(r.read)} read`, r.written > 0 && `${amount(r.written)} written`, r.ms > 0 && `${r.ms} ms`].filter(Boolean).join(" · ");
    out.replaceChildren(r.rows.length ? grid(r) : none("check", "Done", "It returned no rows."));
  };
  const go = btn("Run", async () => {
    if (!field.value.trim()) return field.focus();
    go.disabled = true;
    try {
      const r = await send(field.value, show);
      if (r) show(r);
    } catch (error) {
      out.replaceChildren(note("bad", error.need ? `The token may not do this: ${error.need}` : error.message));
    }
    go.disabled = false;
    return undefined;
  }, { kind: "main sm", glyph: "play" });
  go.title = "Run (⌘↵)";
  return { el: h("div", { class: "stack" }, field, h("div", { class: "row" }, go, summary), out), put: (sql) => ((field.value = sql), go.click()) };
}

function database(db) {
  const box = sqlBox(async (sql, show) => {
    const r = await run("sql", { id: db.id, sql });
    if (!r.ask) return r;
    dialog({ title: `Change ${db.name}?`, label: "Run", tone: "bad", body: [h("p", {}, "This statement writes to the production database."), h("pre", { class: "code" }, sql.slice(0, 2000))], yes: async () => show(await run("sql", { id: db.id, sql, sure: true })) });
    return null;
  }, "Writing asks first", slot("tables", { id: db.id }, (names) => names.length ? h("div", { class: "list" }, ...names.map((n) => h("button", { class: "li", style: "min-height:34px", onclick: () => open(n) }, icon("list"), h("span", { class: "main cut" }, n), icon("right")))) : none("db", "No tables yet")));
  const open = (n) => box.put(`SELECT * FROM "${n.replace(/"/g, '""')}" LIMIT 100`);
  return h("div", { class: "stack" },
    h("div", { class: "row" }, slot("tables", { id: db.id }, (names) => choose(`${many(names.length, "table")}`, () => names.map((n) => ({ label: n, run: () => open(n) })), { search: names.length > 7 }), { waiting: () => h("div", { class: "sk", style: "height:30px;width:90px" }) }), h("span", { class: "sp" }), btn("Time Travel", () => travel(db), { kind: "sm quiet", glyph: "clock" })),
    box.el);
}
function travel(db) {
  const field = h("input", { type: "number", min: "1", value: "60", "aria-label": "Minutes ago" });
  let found = null;
  const more = h("div", {});
  field.oninput = () => ((found = null), more.replaceChildren());
  dialog({
    title: `Restore ${db.name}`, label: "Restore…", tone: "bad", glyph: "undo",
    body: [h("p", {}, "Puts the whole database back to an earlier moment: up to 30 days on the paid plan, 7 on the free one."), h("label", { class: "field", style: "flex:none;height:34px" }, icon("clock"), field, h("span", {}, "minutes ago")), more],
    yes: async () => {
      if (!found) {
        found = await run("bookmark", { id: db.id, minutes: field.value });
        more.replaceChildren(note("bad", `Everything written since ${new Date(found.at).toLocaleString()} will be lost. Press Restore again to do it.`));
        return true;
      }
      const { previous } = await run("restore", { id: db.id, bookmark: found.bookmark });
      dialog({ title: "Restored", label: "Copy the bookmark", body: [h("p", {}, "To undo it, restore this bookmark with Wrangler:"), h("pre", { class: "code" }, previous)], yes: () => run("copy", { value: previous }) });
      return false;
    },
  });
}

function objects(ns) {
  if (!ns.sql) return none("db", "Not readable from here", "This class keeps its data in the older key-value storage.");
  const place = h("div", {});
  const pick = h("div", {});
  return h("div", { class: "stack" }, slot("objects", { id: ns.id }, (ids) => {
    if (!ids.length) return none("db", "No object has data yet");
    const open = (id) => {
      const box = sqlBox((sql) => run("objectSql", { id: ns.id, object: id, sql }), "Reads only");
      pick.replaceChildren(choose(`Object ${short(id)}`, () => ids.map((x) => ({ label: x, on: x === id, run: () => open(x) })), { search: true }));
      place.replaceChildren(box.el);
      box.put("SELECT name, sql FROM sqlite_master WHERE type = 'table'");
    };
    open(ids[0]);
    return pick;
  }), place);
}

function keyValue(ns) {
  let keys = [], cursor = "", prefix = "";
  const list = h("div", { class: "list" });
  const more = h("div", { class: "row", style: "justify-content:center" });
  const load = async (on) => {
    try {
      if (!on) list.replaceChildren(skeleton(5, 24));
      const r = await run("keys", { id: ns.id, prefix, cursor: on ? cursor : "" });
      keys = on ? [...keys, ...r.keys] : r.keys;
      cursor = r.cursor;
      list.replaceChildren(...(keys.length ? keys.map((k) => h("button", { class: "li", style: "min-height:34px", onclick: press(() => valueDialog(ns, k, () => load(false))) }, icon("key"), h("span", { class: "main mono cut" }, k.name), k.expires > 0 && h("span", { class: "xs t3" }, `until ${new Date(k.expires).toLocaleDateString()}`))) : [none("key", prefix ? "No key starts with that" : "No keys yet")]));
      more.replaceChildren(...(cursor && keys.length < 2000 ? [btn("Load more", press(() => load(true)), { kind: "sm quiet" })] : []));
    } catch (error) {
      list.replaceChildren(trouble(error, () => load(false)));
    }
  };
  void load(false);
  return h("div", { class: "stack" }, h("label", { class: "field", style: "flex:none" }, icon("search"), h("input", { placeholder: "Keys that start with…, then Return", "aria-label": "Prefix", onkeydown: (event) => event.key === "Enter" && ((prefix = event.target.value), void load(false)) })), list, more);
}
async function valueDialog(ns, k, again) {
  const v = await run("value", { id: ns.id, key: k.name });
  const field = h("textarea", { rows: 9, spellcheck: "false", "aria-label": "Value", value: v.text });
  const editable = !v.binary && !v.cut;
  const foot = h("div", { class: "row" }, h("span", { class: "s t2" }, `${bytes(v.size)} in production`), h("span", { class: "sp" }), !v.binary && btn("Copy", press(() => run("copy", { value: field.value }), "Copied"), { kind: "sm quiet", glyph: "copy" }),
    btn("Delete", () => dialog({ title: "Delete this key?", body: [h("p", {}, `It is removed from ${ns.name} in production. This cannot be undone.`), h("pre", { class: "code" }, k.name)], label: "Delete", tone: "bad", yes: async () => (await run("deleteKey", { id: ns.id, key: k.name }), document.querySelectorAll(".shade").forEach((x) => x.remove()), again()) }), { kind: "sm quiet", glyph: "trash" }));
  dialog({
    title: k.name, label: editable ? "Save" : "Done", body: [v.binary ? none("file", "This value is not text") : editable ? field : h("pre", { class: "code" }, v.text), v.cut && h("p", { class: "s" }, "Only the start is shown, so it cannot be edited here."), foot],
    yes: async () => {
      if (!editable || field.value === v.text) return;
      await run("saveValue", { id: ns.id, key: k.name, value: field.value, expires: k.expires });
      toast("Saved. Other regions can serve the old value for a minute.", "ok");
    },
  });
}

function bucket(b) {
  let folder = "", cursor = "";
  const crumbs = h("div", { class: "crumbs" });
  const list = h("div", { class: "list" });
  const more = h("div", { class: "row", style: "justify-content:center" });
  const open = (to) => ((folder = to), (cursor = ""), load(false));
  const load = async (on) => {
    const parts = folder.split("/").filter(Boolean);
    crumbs.replaceChildren(h("button", { onclick: () => open("") }, b.name), ...parts.flatMap((p, n) => [h("span", { class: "t3" }, "/"), h("button", { onclick: () => open(`${parts.slice(0, n + 1).join("/")}/`) }, p)]));
    try {
      if (!on) list.replaceChildren(skeleton(5, 24));
      const at = folder;
      const r = await run("files", { id: b.id, folder: at, cursor: on ? cursor : "" });
      if (at !== folder) return;
      cursor = r.cursor;
      const rows = [...r.folders.map((f) => h("button", { class: "li", style: "min-height:34px", onclick: () => open(at + f) }, icon("folder"), h("span", { class: "main cut strong" }, f.replace(/\/$/, "")), icon("right"))),
        ...r.files.map((f) => h("button", { class: "li", style: "min-height:34px", onclick: press(() => fileDialog(b, at + f.name, f)) }, icon("file"), h("span", { class: "main cut" }, f.name), h("span", { class: "xs t3 num" }, bytes(f.size))))];
      if (!on) list.replaceChildren();
      list.append(...(rows.length || on ? rows : [none("folder", "Empty")]));
      more.replaceChildren(...(cursor ? [btn("Load more", press(() => load(true)), { kind: "sm quiet" })] : []));
    } catch (error) {
      list.replaceChildren(trouble(error, () => load(false)));
    }
  };
  void load(false);
  return h("div", { class: "stack" }, crumbs, list, more);
}
async function fileDialog(b, key, f) {
  const r = f.size > 1_000_000 ? { large: true } : await run("file", { id: b.id, key });
  dialog({ title: f.name, label: "Done", yes: async () => {}, body: [h("div", { class: "row s t2" }, h("span", { class: "cut" }, [bytes(f.size), f.type].filter(Boolean).join(" · ")), h("span", {}, when(f.at)), h("span", { class: "sp" }), btn("Copy the key", press(() => run("copy", { value: key }), "Copied"), { kind: "sm quiet", glyph: "copy" })), r.text === undefined ? none("file", r.large ? "Too large to show here" : "Not a text file") : h("pre", { class: "code" }, r.text), r.cut && h("p", { class: "s" }, "Only the start is shown.")] });
}

// --- Jobs -----------------------------------------------------------------------------------------------------

const FLOW = { complete: ["ok", "--green"], running: ["busy", "--blue"], waiting: ["busy", "--blue"], queued: ["", "--t3"], paused: ["warn", "--amber"], errored: ["bad", "--red"], terminated: ["", "--t3"] };
function jobs(at) {
  const mine = (names) => at && !at.pages && names.includes(at.name);
  const order = (list, names) => [...list].sort((a, b) => mine(names(b)) - mine(names(a)) || a.name.localeCompare(b.name));
  return h("div", { class: "page" },
    section("Queues", null, slot("queues", {}, (list) => list.length ? h("div", { class: "list" }, ...order(list, (q) => q.users).map(queue)) : h("p", { class: "s t3" }, "No queues in this account."))),
    section("Workflows", null, slot("workflows", {}, (list) => list.length ? h("div", { class: "list" }, ...order(list, (w) => [w.script]).map(workflow)) : h("p", { class: "s t3" }, "No workflows in this account."))));
}
function queue(q) {
  const late = q.waiting && q.oldest && Date.now() - q.oldest > HOUR;
  return h("button", { class: "li", title: "Peek at messages", onclick: press(async () => {
    const messages = await run("peek", { id: q.id });
    dialog({ title: q.name, label: "Done", yes: async () => {}, body: messages.length ? [h("p", { class: "s" }, "The next messages. Looking does not take them off the queue."), ...messages.map((m) => h("pre", { class: "code" }, m.body))] : none("queue", "No messages are waiting") });
  }) }, icon("queue"), h("span", { class: "main" }, h("b", { class: "cut" }, q.name), h("span", { class: "s t3 cut" }, q.users.join(", ") || "Not used by a Worker")),
    q.paused ? pill("Paused", "warn") : !q.consumers && pill("No consumer"), h("span", { class: "num", style: "text-align:right" }, h("span", { class: late ? "amber strong" : "" }, amount(q.waiting)), h("span", { class: "xs t3", style: "display:block" }, q.waiting && q.oldest ? `oldest ${ago(q.oldest).replace(" ago", "")}` : "waiting")));
}
function workflow(w) {
  const counts = Object.entries(w.instances).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const total = counts.reduce((n, [, c]) => n + c, 0);
  const inner = h("div", { hidden: true, style: "padding:10px 0 14px 25px" });
  let status = "";
  const show = () => inner.replaceChildren(choose(status ? status[0].toUpperCase() + status.slice(1) : "Any status", () => ["", ...Object.keys(FLOW)].map((x) => ({ label: x || "Any status", on: x === status, run: () => ((status = x), show()) }))),
    slot("instances", { name: w.name, status }, (list) => list.length ? h("div", { class: "list" }, ...list.map((i) => h("button", { class: "li", style: "min-height:36px", onclick: () => instance(w, i) }, dot(FLOW[i.status]?.[0]), h("span", { class: "main mono cut" }, i.id), h("span", { class: "s t3" }, when(i.at))))) : h("p", { class: "s t3", style: "margin-top:10px" }, "No runs."), { waiting: () => skeleton(3, 24) }));
  return h("div", {}, h("button", { class: "li", "aria-expanded": "false", onclick: (event) => {
    inner.hidden = !inner.hidden;
    event.currentTarget.setAttribute("aria-expanded", String(!inner.hidden));
    if (!inner.firstChild) show();
  } }, icon("flow"), h("span", { class: "main" }, h("b", { class: "cut" }, w.name),
    total > 0 && h("span", { class: "stacked", style: "display:flex" }, ...counts.map(([state, n]) => h("i", { style: `flex:${n / total};background:var(${FLOW[state]?.[1] || "--t3"})` }))),
    h("span", { class: "s t2 num cut" }, counts.length ? counts.map(([state, n]) => `${amount(n)} ${state}`).join(" · ") : "No runs yet")), icon("down")), inner);
}
function instance(w, i) {
  const change = (status, label, glyph, warn) => btn(label, press(async () => {
    if (!warn) return run("instanceStatus", { name: w.name, id: i.id, status });
    return dialog({ title: `${label} this run?`, body: h("p", {}, warn), label, tone: "bad", yes: () => run("instanceStatus", { name: w.name, id: i.id, status }) });
  }, warn ? "" : "Done"), { kind: "sm", glyph });
  dialog({ title: w.name, label: "Done", yes: async () => {}, body: [h("div", { class: "mono s t2 sel wrapany" }, i.id), slot("instance", { name: w.name, id: i.id }, (one) => {
    const busy = /running|queued|waiting/.test(one.status);
    return h("div", { class: "stack" },
      one.steps.length > 0 && h("div", { class: "line" }, ...one.steps.map((st) => h("div", {}, h("div", { class: "li", style: "min-height:38px" }, h("span", { class: `knot ${st.ok ? "ok" : ""}`, style: st.ok ? "box-shadow:none" : st.ok === false ? "border-color:var(--red);background:var(--red)" : "" }), h("span", { class: "main" }, h("span", { class: "cut" }, st.name), st.error && h("span", { class: "s red wrapany" }, st.error)), st.attempts > 1 && h("span", { class: "xs t3" }, `${st.attempts} tries`))))),
      one.error && !one.steps.some((st) => st.error) && note("bad", one.error), one.output && h("pre", { class: "code" }, one.output),
      h("div", { class: "row wrap" }, busy && change("pause", "Pause", "pause"), one.status === "paused" && change("resume", "Resume", "play"), change("restart", "Restart", "refresh", "It runs again from the first step. What earlier steps already did, they do again."), (busy || one.status === "paused") && change("terminate", "Terminate", "x", "It stops now and cannot go on.")));
  })] });
}

// --- Usage -------------------------------------------------------------------------------------------------------

function usage() {
  return h("div", { class: "page" }, slot("usage", {}, ({ month, part, lines, extra }) => h("div", { class: "col" },
    h("div", {}, h("div", { class: "hero" }, h("div", {}, h("div", { class: "lbl" }, `Over the paid plan by the end of ${new Date(`${month}-15`).toLocaleDateString("en-US", { month: "long" })}`), h("div", { class: "big num" }, `$${extra.toFixed(2)}`)), h("span", { class: "sp" }), btn("Billing", press(() => run("billing")), { kind: "sm quiet", glyph: "external" })),
      h("p", { class: "s t2", style: "margin-top:10px;max-width:62ch;text-wrap:pretty" }, "An estimate for the whole account, from this month so far and the list prices of 2 January 2027. It leaves out the plan's own $5, D1 and KV storage, Durable Object duration and storage, build minutes and taxes. The free plan has daily limits instead.")),
    h("div", { class: "uses" }, ...lines.map((l) => {
      const show = l.key === "r2Bytes" ? bytes : amount;
      const end = l.key === "r2Bytes" ? l.used : l.used / part;
      return h("div", { class: `use ${l.used > l.included ? "over" : end > l.included ? "near" : ""}` }, h("div", { class: "row s" }, h("span", { class: "cut" }, l.title), h("span", { class: "sp" }), h("span", { class: "num" }, show(l.used), h("span", { class: "t3" }, ` of ${show(l.included)}`))),
        h("div", { class: "bar", title: `On course for ${show(end)}` }, h("i", { style: `width:${Math.min(100, (l.used / l.included) * 100)}%` }), end < l.included && end > l.used && h("u", { style: `left:${(end / l.included) * 100}%` })));
    }))), { waiting: () => h("div", { class: "col" }, h("div", { class: "sk", style: "height:90px" }), skeleton(6, 34)) }));
}

// --- Life --------------------------------------------------------------------------------------------------------------

// Parts of the state each tab is drawn from: a change elsewhere leaves it alone.
const shape = (s) => JSON.stringify([s.ready, s.signedIn, s.problem, s.account, s.accounts, s.checkout, s.checkouts, s.targets, s.broken, s.scanProblem]);
const watching = (s) => JSON.stringify(s.watches);
function take(state) {
  const was = S.state;
  S.state = state;
  if (!S.chosen && state.account && !state.scanning) {
    S.chosen = true;
    if (state.targets.length === 1) S.pick = `${state.targets[0].kind === "pages" ? "pages" : "worker"}:${state.targets[0].name}`;
  }
  if (!was || shape(was) !== shape(state)) return draw();
  // Only the watch moved: its box is swapped in place, so nothing else jumps.
  if (watching(was) === watching(state)) return undefined;
  app.querySelector(".tabs")?.replaceWith(tabs(picked()));
  if (["overview", "deploys"].includes(S.tab)) {
    const at = picked();
    const old = body.querySelector(".watch");
    const now = watchBox(at);
    const phase = (s) => s.watches.find((w) => w.worker === at?.name)?.phase;
    if (old && now && phase(was) === phase(state)) old.replaceWith(now);
    else draw();
  }
  return undefined;
}
window.socode.onMessage((message) => {
  if (message.type === "state") take(message.state);
  else if (message.type === "stale") void reload(message.names, true);
  else if (message.type === "log" || message.type === "tail") onTail?.(message);
});
const hello = () => ask({ op: "hello" }).then(take, (error) => app.replaceChildren(h("main", { class: "body" }, none("alert", "The plugin did not answer", error.message, btn("Try again", hello, { kind: "sm" })))));
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") return void ask({ op: "bye" }).catch(() => {});
  void hello();
  return void followAgain?.();
});
setInterval(() => document.visibilityState === "visible" && void ask({ op: "hello" }).then(take, () => {}), 20_000);
draw();
void hello();
