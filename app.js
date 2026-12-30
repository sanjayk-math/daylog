"use strict";
(() => {
/* ---------- small helpers ---------- */
const $ = s => document.querySelector(s);
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "style") Object.assign(el.style, v);
    else if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(9).filter(x => x != null && x !== false).map(x => x instanceof Node ? x : String(x)));
  return el;
}
const MIN = 60000;
const day0 = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const monday = d => { const x = day0(d); return addDays(x, -((x.getDay() + 6) % 7)); };
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const localInput = d => `${ymd(d)}T${hm(d)}`;
const fmtDate = (d, o) => d.toLocaleDateString(undefined, o);
const dur = m => { m = Math.round(m); const H = Math.floor(m / 60), M = m % 60; return H ? (M ? `${H} h ${M} min` : `${H} h`) : `${M} min`; };
const hrs = m => `${(m / 60).toFixed(1)} h`;
const signed = m => (m >= 0 ? "+" : "−") + dur(Math.abs(m));
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const dow = d => (d.getDay() + 6) % 7;

let toastT;
function toast(msg) { $("#toast").replaceChildren(h("div", {}, msg)); clearTimeout(toastT); toastT = setTimeout(() => $("#toast").replaceChildren(), 5000); }
async function attempt(fn) {
  try { return (await fn()) ?? true; }
  catch (e) {
    console.error(e);
    toast(e.code === "23505" ? "That already exists. If it was a timer, it may be running on another device."
      : /fetch|network/i.test(e.message) ? "Couldn't reach the database. Nothing was changed. Check your connection and try again."
      : "Couldn't save: " + e.message);
    return false;
  }
}

/* ---------- state ---------- */
const S = { cats: [], entries: [], view: "today", day: day0(new Date()), month: day0(new Date()), range: "7", hidden: new Set(), rateId: null, loadedAt: 0 };
let store = null, client = null, isDemo = false;

const DEFAULTS = ["Teaching", "Research", "Admin", "Exercise", "Family", "Rest", "Sleep"];
const rowToEntry = r => ({ ...r, start: new Date(r.start_at), end: r.end_at ? new Date(r.end_at) : null });
const ok = ({ data, error }) => { if (error) throw error; return data; };

function remoteStore(sb) {
  return {
    async load() {
      let cats = ok(await sb.from("categories").select("*").order("created_at").order("color"));
      if (!cats.length) {
        ok(await sb.from("categories").upsert(DEFAULTS.map((name, i) => ({ name, color: i + 1 })), { onConflict: "user_id,name", ignoreDuplicates: true }));
        cats = ok(await sb.from("categories").select("*").order("created_at").order("color"));
      }
      const rows = [];
      for (;;) { // the database returns a limited number of rows per request
        const page = ok(await sb.from("entries").select("*").order("start_at").order("id").range(rows.length, rows.length + 499));
        rows.push(...page);
        if (!page.length) break;
      }
      return { cats, entries: rows.map(rowToEntry) };
    },
    addEntry: async r => rowToEntry(ok(await sb.from("entries").insert(r).select().single())),
    updateEntry: async (id, r) => rowToEntry(ok(await sb.from("entries").update(r).eq("id", id).select().single())),
    // only stops a timer that is still running, so an out-of-date tab can't overwrite a finished entry
    stop: async (id, end_at) => ok(await sb.from("entries").update({ end_at }).eq("id", id).is("end_at", null).select()).map(rowToEntry)[0],
    removeEntry: async id => { ok(await sb.from("entries").delete().eq("id", id)); },
    addCat: async r => ok(await sb.from("categories").insert(r).select().single()),
    updateCat: async (id, r) => ok(await sb.from("categories").update(r).eq("id", id).select().single()),
  };
}

function demoStore() {
  let n = 0; const id = () => "demo" + ++n;
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const goals = { Research: 600, Exercise: 180, Teaching: 720 };
  const cats = DEFAULTS.map((name, i) => ({ id: id(), name, color: i + 1, weekly_goal_minutes: goals[name] || null, archived: false }));
  const cid = name => cats.find(c => c.name === name).id;
  const entries = [], today = day0(new Date()), now = new Date();
  const put = (d, H, len, name, title, focus) => {
    const s = new Date(d); s.setHours(0, Math.round(H * 60)); const e = new Date(+s + len * 60 * MIN);
    if (e < now) entries.push(rowToEntry({ id: id(), category_id: cid(name), title, start_at: s.toISOString(), end_at: e.toISOString(), focus, note: "" }));
  };
  for (let i = 62; i >= 0; i--) {
    if (i === 20 || i === 41) continue;
    const d = addDays(today, -i), w = dow(d), j = rnd() / 3, f = b => Math.max(1, Math.min(5, Math.round(b + rnd() * 1.6 - .8)));
    put(addDays(d, -1), 23, 7, "Sleep", "Sleep", null);
    if (rnd() > .4) put(d, 6.3, .7, "Exercise", "Morning walk", f(4));
    if (w < 5) {
      put(d, 9, 1.5, "Teaching", "Lecture", f(4));
      put(d, 10.75, 1.5 + j, "Research", "Reading papers", f(4.4));
      put(d, 14, 1 + j, "Admin", "Email and forms", f(2.4));
      if (w % 2 === 0) put(d, 15.5, 1.5, "Teaching", "Preparing notes", f(3));
    } else put(d, 10, 2, "Research", "Writing", f(4));
    put(d, 18.5, 1.5 + j, "Family", "Dinner and family", null);
    if (rnd() > .3) put(d, 21, 1, "Rest", "Reading", null);
  }
  const all = { cats, entries };
  const merge = (e, r) => rowToEntry({ ...e, ...r });
  return {
    load: async () => ({ cats: [...all.cats], entries: [...all.entries] }),
    addEntry: async r => { const e = rowToEntry({ id: id(), title: "", note: "", focus: null, end_at: null, ...r }); all.entries.push(e); return e; },
    updateEntry: async (i, r) => { const k = all.entries.findIndex(e => e.id === i); return all.entries[k] = merge(all.entries[k], r); },
    async stop(i, end_at) { return this.updateEntry(i, { end_at }); },
    removeEntry: async i => { all.entries = all.entries.filter(e => e.id !== i); },
    addCat: async r => { const c = { id: id(), archived: false, weekly_goal_minutes: null, ...r }; all.cats.push(c); return c; },
    updateCat: async (i, r) => Object.assign(all.cats.find(c => c.id === i), r),
  };
}

/* ---------- lookups and sums ---------- */
const cat = id => S.cats.find(c => c.id === id) || { name: "Unknown", archived: true };
const color = c => `var(--c${c.archived ? 0 : c.color})`;
const active = () => S.cats.filter(c => !c.archived).sort((a, b) => a.color - b.color);
const running = () => S.entries.find(e => !e.end);
const endOf = e => e.end || new Date(Math.max(Date.now(), +e.start));
const overlap = (e, a, b) => Math.max(0, (Math.min(endOf(e), b) - Math.max(e.start, a)) / MIN);
function totals(a, b, skipHidden) {
  const m = new Map();
  for (const e of S.entries) {
    if (skipHidden && S.hidden.has(e.category_id)) continue;
    const o = overlap(e, a, b);
    if (o > 0) m.set(e.category_id, (m.get(e.category_id) || 0) + o);
  }
  return m;
}
const sum = m => [...m.values()].reduce((a, b) => a + b, 0);
const inDay = d => S.entries.filter(e => +e.start === +d || (e.start < addDays(d, 1) && endOf(e) > d)).sort((a, b) => a.start - b.start);
function loggedDays() {
  const s = new Set();
  for (const e of S.entries) for (let d = day0(e.start); d < endOf(e); d = addDays(d, 1)) s.add(ymd(d));
  return s;
}
function streak() {
  const s = loggedDays(); let d = day0(new Date()), n = 0;
  if (!s.has(ymd(d))) d = addDays(d, -1);
  while (s.has(ymd(d))) { n++; d = addDays(d, -1); }
  return n;
}
function focusGrid() { // minutes-weighted focus by weekday and 2-hour block, last 12 weeks
  const from = addDays(day0(new Date()), -83), g = Array.from({ length: 7 }, () => Array.from({ length: 12 }, () => ({ w: 0, s: 0 }))), days = new Set();
  for (const e of S.entries) {
    if (!e.focus || !e.end || e.start < from) continue;
    days.add(ymd(e.start));
    for (let t = new Date(e.start); t < e.end;) {
      const b = Math.floor(t.getHours() / 2), nx = new Date(t); nx.setHours(b * 2 + 2, 0, 0, 0);
      const stop = Math.min(nx, e.end), m = (stop - t) / MIN, c = g[dow(t)][b];
      c.w += m; c.s += m * e.focus; t = new Date(stop);
    }
  }
  return { g, days: days.size };
}
const NEED_DAYS = 14, CELL_MIN = 30;
const block = b => `${pad(b * 2)}:00–${pad(b * 2 + 2)}:00`;

/* ---------- actions ---------- */
const swap = (e) => { const i = S.entries.findIndex(x => x.id === e.id); if (i < 0) S.entries.push(e); else S.entries[i] = e; };
async function reload() { const d = await store.load(); S.cats = d.cats; S.entries = d.entries; S.loadedAt = Date.now(); }
let busy = false;
async function act(fn) { if (busy) return false; busy = true; const r = await attempt(fn); busy = false; render(); return r; }
async function stopRunning(at) {
  const r = running(); if (!r) return;
  const done = await store.stop(r.id, new Date(Math.max(+at, +r.start + 1000)).toISOString());
  if (done) { swap(done); S.rateId = done.id; } else await reload();
}
const startTimer = (category_id, title = "") => act(async () => {
  const at = new Date(); await stopRunning(at);
  swap(await store.addEntry({ category_id, title, start_at: at.toISOString() }));
  S.rateId = null;
});

/* ---------- entry dialog ---------- */
const dlg = $("#dlg");
function openEntry(e, preset = {}) {
  const now = new Date(); now.setSeconds(0, 0);
  const live = e && !e.end;
  const s0 = e ? e.start : preset.start || new Date(now - 30 * MIN), e0 = e ? e.end : preset.end || now;
  let focus = e ? e.focus : null, force = false, sure = false;
  const title = h("input", { value: e ? e.title : "", maxlength: 120, placeholder: "For example, preparing lecture notes" });
  const list = active(); if (e && !list.some(c => c.id === e.category_id)) list.push(cat(e.category_id));
  const sel = h("select", {}, list.map(c => h("option", { value: c.id }, c.name)));
  sel.value = e ? e.category_id : preset.category || list[0]?.id;
  const st = h("input", { type: "datetime-local", value: localInput(s0), required: true });
  const en = h("input", { type: "datetime-local", value: e0 ? localInput(e0) : "", required: !live });
  const note = h("textarea", { rows: 2, maxlength: 2000, value: e ? e.note : "" });
  const msg = h("p", { class: "err", role: "alert" });
  const save = h("button", { class: "primary", type: "submit" }, "Save");
  const reset = () => { force = false; save.textContent = "Save"; msg.textContent = ""; };
  st.oninput = en.oninput = reset;
  const quick = [15, 30, 60, 90].map(m => h("button", { type: "button", onclick() { if (st.value) { en.value = localInput(new Date(+new Date(st.value) + m * MIN)); reset(); } } }, dur(m)));
  const rate = rater(() => focus, v => focus = v);
  const form = h("form", {
    async onsubmit(ev) {
      ev.preventDefault(); msg.textContent = "";
      // keep the original seconds if a time was not edited
      const a = e && st.value === localInput(e.start) ? e.start : new Date(st.value);
      const b = !en.value ? null : e && e.end && en.value === localInput(e.end) ? e.end : new Date(en.value);
      if (isNaN(a) || (b && isNaN(b))) return msg.textContent = "Enter a valid date and time.";
      if (b && b <= a) return msg.textContent = "The end must be after the start.";
      if (a > Date.now() || (b && b > Date.now() + MIN)) return msg.textContent = "This is in the future. Log it once it has happened.";
      const hit = S.entries.find(x => x.id !== e?.id && x.start < (b || new Date()) && endOf(x) > a);
      if (hit && !force) {
        force = true; save.textContent = "Save anyway";
        return msg.textContent = `This overlaps “${hit.title || cat(hit.category_id).name}” (${hm(hit.start)}–${hit.end ? hm(hit.end) : "now"}). The shared time would count twice.`;
      }
      const row = { category_id: sel.value, title: title.value.trim(), start_at: a.toISOString(), end_at: b ? b.toISOString() : null, focus, note: note.value.trim() };
      save.disabled = true;
      const done = await act(async () => { swap(e ? await store.updateEntry(e.id, row) : await store.addEntry(row)); });
      save.disabled = false;
      if (done) dlg.close();
    }
  },
    h("h2", { id: "dlg-title" }, e ? "Edit entry" : "Add an entry"),
    h("label", {}, "Category", sel), h("label", {}, "Activity (optional)", title),
    h("div", { class: "pair" }, h("label", {}, "Start", st), h("label", {}, live ? "End (empty while running)" : "End", en)),
    h("div", { class: "row" }, h("span", { class: "muted" }, "Set length:"), quick),
    h("div", {}, h("p", { class: "muted" }, "Focus (optional)"), rate),
    h("label", {}, "Note (optional)", note), msg,
    h("div", { class: "row" }, save, h("button", { type: "button", onclick: () => dlg.close() }, "Cancel"),
      e && h("button", { type: "button", class: "danger", async onclick() {
        if (!sure) { sure = true; this.textContent = "Delete permanently?"; return; }
        if (await act(async () => { await store.removeEntry(e.id); S.entries = S.entries.filter(x => x.id !== e.id); })) dlg.close();
      } }, "Delete")));
  dlg.replaceChildren(form); dlg.showModal();
}
function rater(get, set) {
  const box = h("div", { class: "row rate", role: "group", "aria-label": "Focus from 1, low, to 5, high" });
  const draw = () => box.replaceChildren(h("span", { class: "muted" }, "Low"), ...[1, 2, 3, 4, 5].map(n =>
    h("button", { type: "button", "aria-label": `Focus ${n} of 5`, "aria-pressed": String(get() === n), onclick() { set(get() === n ? null : n); draw(); box.children[n]?.focus(); } }, n)), h("span", { class: "muted" }, "High"));
  draw(); return box;
}

/* ---------- pieces ---------- */
const dot = c => h("span", { class: "dot", style: { background: color(c) } });
function tip(el, text) {
  const t = $("#tip");
  const show = () => { t.textContent = text; t.hidden = false; const r = el.getBoundingClientRect(), w = t.offsetWidth, H = t.offsetHeight;
    t.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + "px";
    t.style.top = (r.top - H - 8 > 0 ? r.top - H - 8 : Math.min(innerHeight - H - 8, r.bottom + 8)) + "px"; };
  const hide = () => t.hidden = true;
  el.addEventListener("pointerenter", show); el.addEventListener("pointerleave", hide); el.addEventListener("focus", show); el.addEventListener("blur", hide);
  return el;
}
function ribbon(d) {
  const next = addDays(d, 1), span = next - d;
  return h("div", { class: "card" },
    h("div", { class: "row between" }, h("h2", {}, "The day at a glance"), h("span", { class: "muted" }, `${dur(sum(totals(d, next)))} logged`)),
    h("div", { class: "ribbon" }, inDay(d).map(e => {
      const a = Math.max(e.start, d), b = Math.min(endOf(e), next), c = cat(e.category_id), t = `${e.title || c.name}\n${c.name}, ${dur((b - a) / MIN)}`;
      return tip(h("button", { "aria-label": `${t.replace("\n", ". ")}. Edit`, "data-k": "r" + e.id, style: { left: (a - d) / span * 100 + "%", width: `max(4px, ${(b - a) / span * 100}%)`, background: color(c) }, onclick: () => openEntry(e) }), t);
    }), Date.now() > d && Date.now() < next && h("i", { class: "now", style: { left: (Date.now() - d) / span * 100 + "%" } })),
    h("div", { class: "hours", "aria-hidden": "true" }, ["00", "06", "12", "18", "24"].map(x => h("span", {}, x))));
}
function dayLog(d) {
  const next = addDays(d, 1), list = inDay(d), isToday = +d === +day0(new Date()), out = [];
  const gap = (a, b) => { if (b - a >= 15 * MIN) out.push(h("li", { class: "gap" }, h("time", {}, `${hm(a)}–${hm(b)}`), h("span", {}, `${dur((b - a) / MIN)} not logged`), h("button", { onclick: () => openEntry(null, { start: a, end: b }) }, "Fill in"))); };
  let cur = null;
  for (const e of list) {
    if (cur && e.start > cur) gap(cur, e.start);
    const c = cat(e.category_id), a = e.start < d ? d : e.start, b = endOf(e) > next ? next : endOf(e);
    out.push(h("li", {}, h("button", { class: "item", "data-k": "e" + e.id, onclick: () => openEntry(e) },
      h("time", {}, `${e.start < d ? "…" : hm(e.start)}–${!e.end ? "now" : e.end > next ? "…" : hm(e.end)}`),
      h("span", {}, h("b", {}, e.title || c.name), h("span", { class: "muted" }, dot(c), c.name, e.focus ? ` · Focus\u00a0${e.focus}/5` : ""), e.note && h("span", { class: "muted note" }, e.note)),
      h("span", { class: "muted" }, dur((b - a) / MIN)))));
    if (!cur || endOf(e) > cur) cur = endOf(e);
  }
  if (cur && isToday) gap(cur, new Date());
  return h("div", { class: "card" },
    h("div", { class: "row between" }, h("h2", {}, isToday ? "Today’s log" : fmtDate(d, { weekday: "long", day: "numeric", month: "long" })),
      h("button", { "data-k": "add", disabled: d > new Date(), onclick: () => { const n = new Date(); n.setSeconds(0, 0); openEntry(null, isToday ? {} : { start: new Date(+d + 9 * 60 * MIN), end: new Date(+d + 10 * 60 * MIN) }); } }, "Add an entry")),
    out.length ? h("ol", { class: "log" }, out) : h("p", { class: "muted" }, isToday ? "Nothing logged yet. Start a timer, or add something you’ve already done." : "Nothing was logged on this day."));
}
function goals() {
  const list = active().filter(c => c.weekly_goal_minutes), t = totals(monday(new Date()), new Date());
  return h("div", { class: "card" }, h("h2", {}, "This week’s goals"), list.length ? list.map(c => {
    const done = t.get(c.id) || 0, g = c.weekly_goal_minutes;
    return h("div", { class: "goal" }, h("div", { class: "row between" }, h("span", { class: "row" }, dot(c), c.name), h("span", { class: "muted" }, done >= g ? `✓ Met: ${dur(done)} of ${dur(g)}` : `${dur(done)} of ${dur(g)}`)),
      h("div", { class: "meter", role: "progressbar", "aria-label": `${c.name} goal`, "aria-valuenow": Math.round(Math.min(100, done / g * 100)), "aria-valuemin": 0, "aria-valuemax": 100 }, h("i", { style: { width: Math.min(100, done / g * 100) + "%" } })));
  }) : h("p", { class: "muted" }, "No goals yet. Set weekly hours for a category under Settings."));
}

/* ---------- views ---------- */
const views = {
  today() {
    const d = day0(new Date()), r = running(), rc = r && cat(r.category_id), rated = S.entries.find(e => e.id === S.rateId && e.end);
    const seen = new Map();
    for (const e of S.entries) if (e.title && e.start > addDays(d, -14) && !cat(e.category_id).archived) { const k = e.category_id + "\n" + e.title; seen.set(k, { n: (seen.get(k)?.n || 0) + 1, e }); }
    const often = [...seen.values()].filter(x => x.n > 1).sort((a, b) => b.n - a.n).slice(0, 5);
    return [
      h("h1", {}, fmtDate(d, { weekday: "long", day: "numeric", month: "long" })),
      ribbon(d),
      h("div", { class: "card" },
        r ? [h("div", { class: "row between" },
          h("div", {}, h("p", { class: "row" }, dot(rc), r.title ? `${r.title} · ${rc.name}` : rc.name), h("div", { class: "clock", id: "clock", role: "timer" }, clock(r)), h("p", { class: "muted" }, `Started ${hm(r.start)}`)),
          h("div", { class: "row" }, h("button", { class: "primary", "data-k": "stop", onclick: () => act(() => stopRunning(new Date())) }, "Stop"), h("button", { "data-k": "ed", onclick: () => openEntry(r) }, "Edit"))),
          Date.now() - r.start > 12 * 60 * MIN && h("p", { class: "err" }, "This timer has run for over 12 hours. If you forgot to stop it, use Edit to set the real end time."),
          h("p", { class: "muted" }, "Pick another activity to switch to it.")]
          : [rated ? h("div", {}, h("p", {}, `Logged ${dur((rated.end - rated.start) / MIN)} of ${rated.title || cat(rated.category_id).name}. How was your focus?`),
              rater(() => rated.focus, v => act(async () => { swap(await store.updateEntry(rated.id, { focus: v })); S.rateId = null; }))) : null,
            h("h2", {}, "Start a timer")],
        h("div", { class: "cats" }, active().map(c => h("button", { "data-k": "c" + c.id, onclick: () => startTimer(c.id) }, dot(c), h("span", {}, c.name)))),
        often.length > 0 && [h("p", { class: "muted" }, "Often logged"), h("div", { class: "chips" }, often.map(({ e }) => h("button", { onclick: () => startTimer(e.category_id, e.title) }, dot(cat(e.category_id)), h("span", {}, e.title))))]),
      h("div", { class: "two" }, dayLog(d), goals())];
  },
  history() {
    const m = new Date(S.month.getFullYear(), S.month.getMonth(), 1), first = monday(m), today = day0(new Date()), cells = [];
    for (let i = 0; i < 42; i++) {
      const d = addDays(first, i); if (i % 7 === 0 && i && d.getMonth() !== m.getMonth()) break;
      if (d.getMonth() !== m.getMonth()) { cells.push(h("span")); continue; }
      const t = totals(d, addDays(d, 1)), s = sum(t);
      cells.push(h("button", { class: +d === +today ? "today" : "", "data-k": "d" + ymd(d), "aria-pressed": String(+d === +S.day), "aria-label": `${fmtDate(d, { day: "numeric", month: "long" })}, ${s ? dur(s) + " logged" : "nothing logged"}`, onclick: () => { S.day = d; render(); } },
        h("span", { class: "d" }, d.getDate()), s > 0 && h("span", { class: "h" }, hrs(s)), h("span", { class: "strip" }, [...t].sort((a, b) => cat(a[0]).color - cat(b[0]).color).map(([id, v]) => h("i", { style: { flex: String(v), background: color(cat(id)) } })))));
    }
    const go = n => { S.month = new Date(m.getFullYear(), m.getMonth() + n, 1); render(); };
    return [h("div", { class: "row between" }, h("h1", {}, fmtDate(m, { month: "long", year: "numeric" })),
      h("div", { class: "row" }, h("button", { "data-k": "prev", "aria-label": "Previous month", onclick: () => go(-1) }, "←"), h("button", { "data-k": "tod", onclick: () => { S.month = S.day = today; render(); } }, "Today"), h("button", { "data-k": "next", "aria-label": "Next month", onclick: () => go(1) }, "→"))),
      h("div", { class: "card" }, h("div", { class: "cal" }, DOW.map(x => h("span", { class: "dow" }, x)), cells)), ribbon(S.day), dayLog(S.day)];
  },
  analysis() {
    const now = new Date(), today = day0(now), weekly = S.range === "84", n = +S.range;
    const from = weekly ? addDays(monday(now), -77) : addDays(today, 1 - n);
    const cur = totals(from, now, true), prev = totals(addDays(from, -n), addDays(now, -n), true);
    const had = S.entries.some(e => e.start < addDays(now, -n)), T = sum(cur), P = sum(prev);
    const bins = [];
    for (let d = from; d <= today; d = addDays(d, weekly ? 7 : 1)) { const e = addDays(d, weekly ? 7 : 1); bins.push({ d, t: totals(d, e, true) }); }
    const dayset = new Set(); for (const b of loggedDays()) if (b >= ymd(from) && b <= ymd(today)) dayset.add(b);
    const span = Math.round((today - from) / 864e5) + 1;
    let fw = 0, fs = 0; for (const e of S.entries) if (e.focus && e.end && !S.hidden.has(e.category_id)) { const o = overlap(e, from, now); fw += o; fs += o * e.focus; }
    const tile = (l, v, s) => h("div", { class: "tile" }, h("span", { class: "muted" }, l), h("strong", {}, v), h("span", { class: "muted" }, s));
    const prevName = weekly ? "previous 12 weeks" : `previous ${n} days`;
    const order = [...active(), ...S.cats.filter(c => c.archived)];
    const shown = order.filter(c => cur.get(c.id) || prev.get(c.id));
    return [h("h1", {}, "Analysis"),
      h("div", { class: "seg", role: "group", "aria-label": "Period" }, [["7", "7 days"], ["30", "30 days"], ["84", "12 weeks"]].map(([v, l]) => h("button", { "data-k": "p" + v, "aria-pressed": String(S.range === v), onclick: () => { S.range = v; render(); } }, l))),
      h("div", {}, h("p", { class: "muted" }, "Tap a category to leave it out of the totals and time charts."), h("div", { class: "chips" }, order.filter(c => !c.archived || cur.get(c.id) || S.hidden.has(c.id)).map(c => h("button", { "data-k": "f" + c.id, "aria-pressed": String(!S.hidden.has(c.id)), onclick: () => { S.hidden.has(c.id) ? S.hidden.delete(c.id) : S.hidden.add(c.id); render(); } }, dot(c), h("span", {}, c.name))))),
      h("div", { class: "tiles" }, tile("Time logged", hrs(T), had ? `${signed(T - P)} vs ${prevName}` : "No earlier period to compare"),
        tile("Average per logged day", dayset.size ? hrs(T / dayset.size) : "–", `${dayset.size} of ${span} days logged`),
        tile("Average focus", fw ? (fs / fw).toFixed(1) + " / 5" : "–", fw ? "Longer entries count more" : "Rate an entry to see this"),
        tile("Current streak", streak() === 1 ? "1 day" : `${streak()} days`, "Days in a row with an entry")),
      summary(),
      stacked(bins, weekly, order),
      h("div", { class: "card" }, h("h2", {}, "Hours by category"), shown.length ? hbars(shown, cur, prev, had, prevName) : h("p", { class: "muted" }, "Nothing logged in this period.")),
      heat()];
  },
  settings() {
    const freeColor = () => [1, 2, 3, 4, 5, 6, 7, 8].find(i => !active().some(c => c.color === i));
    const upd = (c, r) => act(async () => { const n = await store.updateCat(c.id, r); S.cats = S.cats.map(x => x.id === c.id ? n : x); });
    const add = h("input", { maxlength: 40, required: true, placeholder: "For example, Reading" });
    return [h("h1", {}, "Settings"),
      h("div", { class: "card" }, h("h2", {}, "Categories and weekly goals"), h("p", { class: "muted" }, "Changes save when you leave a box. Leave a goal empty if you don’t want one. You can have up to 8 active categories."),
        h("div", {}, active().map(c => h("div", { class: "catrow" }, dot(c),
          h("label", {}, "Name", h("input", { value: c.name, maxlength: 40, "data-k": "n" + c.id, onchange() { const v = this.value.trim(); if (v) upd(c, { name: v }); else this.value = c.name; } })),
          h("label", {}, "Weekly hours", h("input", { type: "number", min: 0, max: 168, step: .5, value: c.weekly_goal_minutes ? c.weekly_goal_minutes / 60 : "", "data-k": "g" + c.id, onchange() { const v = +this.value; if (!this.validity.valid && !this.validity.stepMismatch) { toast("Enter between 0 and 168 hours."); this.value = c.weekly_goal_minutes ? c.weekly_goal_minutes / 60 : ""; return; } upd(c, { weekly_goal_minutes: Math.round(v * 60) || null }); } })),
          h("button", { disabled: active().length < 2, onclick: () => upd(c, { archived: true }) }, "Archive")))),
        active().length < 8 ? h("form", { class: "row", onsubmit(ev) { ev.preventDefault(); const name = add.value.trim(); if (name) act(async () => { S.cats.push(await store.addCat({ name, color: freeColor() })); }); } }, h("label", { class: "grow" }, "New category", add), h("button", {}, "Add")) : null,
        S.cats.some(c => c.archived) && h("div", {}, h("h2", {}, "Archived"), h("p", { class: "muted" }, "Past entries are kept and appear in gray."), S.cats.filter(c => c.archived).map(c => h("div", { class: "row between" }, c.name, h("button", { disabled: active().length >= 8, onclick: () => upd(c, { archived: false, color: freeColor() }) }, "Restore"))))),
      h("div", { class: "card" }, h("h2", {}, "Your data"), h("p", { class: "muted" }, `${S.entries.length} ${S.entries.length === 1 ? "entry" : "entries"}. The download opens in Excel or Google Sheets.`), h("div", { class: "row" }, h("button", { onclick: exportCsv }, "Download as CSV"), h("button", { onclick: signOut }, isDemo ? "Leave the demo" : "Sign out")))];
  }
};
const clock = r => { const s = Math.max(0, Math.floor((Date.now() - r.start) / 1000)); return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };

function summary() {
  const now = new Date(), w0 = monday(now), a = totals(w0, now), had = S.entries.some(e => e.start < addDays(now, -7));
  const b = totals(addDays(w0, -7), addDays(now, -7)), out = [], A = sum(a), B = sum(b);
  out.push(had ? `You’ve logged ${dur(A)}, ${Math.round(Math.abs(A - B)) < 1 ? "the same as" : `${dur(Math.abs(A - B))} ${A > B ? "more" : "less"} than`} at this point last week.` : `You’ve logged ${dur(A)}. Comparisons start after your first week.`);
  if (had) {
    const ch = S.cats.map(c => [c, (a.get(c.id) || 0) - (b.get(c.id) || 0)]).sort((x, y) => y[1] - x[1]), up = ch[0], dn = ch.at(-1), bits = [];
    if (up && up[1] >= 15) bits.push(`${up[0].name} rose the most (${signed(up[1])})`);
    if (dn && dn[1] <= -15) bits.push(`${dn[0].name} fell the most (${signed(dn[1])})`);
    if (bits.length) out.push(bits.join("; ") + ".");
  }
  const g = active().filter(c => c.weekly_goal_minutes), miss = g.filter(c => (a.get(c.id) || 0) < c.weekly_goal_minutes);
  if (g.length) out.push(`Goals met: ${g.length - miss.length} of ${g.length}.` + (miss.length ? ` Still to go: ${miss.map(c => `${c.name} ${dur(c.weekly_goal_minutes - (a.get(c.id) || 0))}`).join(", ")}.` : ""));
  const { g: grid, days } = focusGrid();
  if (days >= NEED_DAYS) { let best; grid.forEach((r, d) => r.forEach((c, i) => { if (c.w >= 120 && (!best || c.s / c.w > best.v)) best = { d, i, v: c.s / c.w }; })); if (best) out.push(`Your focus over 12 weeks has been highest on ${DAYS[best.d]}s, ${block(best.i)} (${best.v.toFixed(1)} of 5).`); }
  return h("div", { class: "card" }, h("h2", {}, "This week so far"), h("ul", { class: "sum" }, out.map(x => h("li", {}, x))));
}
const table = (head, rows) => h("details", {}, h("summary", {}, "Show as a table"), h("div", { class: "tw" }, h("table", {}, h("thead", {}, h("tr", {}, head.map(x => h("th", { scope: "col" }, x)))), h("tbody", {}, rows.map(r => h("tr", {}, r.map(x => h("td", {}, x))))))));
function stacked(bins, weekly, order) {
  const H = 220, maxH = Math.max(1, ...bins.map(b => sum(b.t) / 60)), step = [.25, .5, 1, 2, 3, 6, 12, 24, 48].find(s => maxH / s <= 5) || 96, top = Math.ceil(maxH / step) * step;
  const every = bins.length > 14 ? 5 : bins.length > 7 ? 2 : 1, ticks = []; for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
  const lab = d => bins.length <= 7 ? DOW[dow(d)] : fmtDate(d, { day: "numeric", month: "short" }), used = order.filter(c => bins.some(b => b.t.get(c.id)));
  return h("div", { class: "card" }, h("div", {}, h("h2", {}, weekly ? "Hours per week" : "Hours per day"), weekly && h("p", { class: "muted" }, "Labelled by the Monday each week starts. The last week is not finished.")),
    h("div", { class: "plot" }, h("div", { class: "yax" }, ticks.map(v => h("span", { style: { bottom: v / top * 100 + "%" } }, `${v} h`))),
      h("div", { class: "area" }, ticks.slice(1).map(v => h("i", { class: "grid", style: { bottom: v / top * 100 + "%" } })), bins.map(b => {
        let y = 0; const segs = used.filter(c => b.t.get(c.id)), name = (weekly ? "Week of " : "") + fmtDate(b.d, { weekday: weekly ? undefined : "short", day: "numeric", month: "short" });
        const text = `${name}: ${dur(sum(b.t))}\n` + segs.map(c => `${c.name} ${dur(b.t.get(c.id))}`).join("\n");
        return tip(h("div", { class: "col", tabindex: 0, role: "img", "aria-label": text.replaceAll("\n", ", ") }, segs.map((c, i) => { const ht = b.t.get(c.id) / 60 / top * H, el = h("i", { class: i === segs.length - 1 ? "top" : "", style: { bottom: y + "px", height: Math.max(1, ht - (i < segs.length - 1 ? 2 : 0)) + "px", background: color(c) } }); y += ht; return el; })), text.trim());
      })), h("div", { class: "xax", "aria-hidden": "true" }, bins.map((b, i) => h("span", {}, i % every === 0 ? lab(b.d) : "")))),
    table([weekly ? "Week of" : "Day", ...used.map(c => c.name), "Total"], bins.map(b => [fmtDate(b.d, { day: "numeric", month: "short" }), ...used.map(c => hrs(b.t.get(c.id) || 0)), hrs(sum(b.t))])));
}
function hbars(list, cur, prev, had, prevName) {
  const v = c => cur.get(c.id) || 0, L = [...list].sort((a, b) => v(b) - v(a)), max = Math.max(1, ...L.map(v));
  return [L.map(c => { const t = `${c.name}: ${dur(v(c))}` + (had ? `\n${signed(v(c) - (prev.get(c.id) || 0))} vs ${prevName}` : ""); return tip(h("div", { class: "hbar", tabindex: 0, role: "img", "aria-label": t.replace("\n", ", ") }, h("span", { class: "nm" }, c.name), h("div", { class: "t" }, h("i", { style: { width: `calc((100% - 64px) * ${v(c) / max})`, background: color(c) } }), h("span", {}, hrs(v(c))))), t); }),
    table(had ? ["Category", "Hours", "Previous", "Change"] : ["Category", "Hours"], L.map(c => had ? [c.name, hrs(v(c)), hrs(prev.get(c.id) || 0), signed(v(c) - (prev.get(c.id) || 0))] : [c.name, hrs(v(c))]))];
}
function heat() {
  const { g, days } = focusGrid(), head = h("div", {}, h("h2", {}, "When you focus best"), h("p", { class: "muted" }, "Average focus rating by weekday and time, over the last 12 weeks and all categories."));
  if (days < NEED_DAYS) return h("div", { class: "card" }, head, h("p", {}, `Not enough data yet: you’ve rated entries on ${days} of the ${NEED_DAYS} days needed.`));
  return h("div", { class: "card" }, head, h("div", { class: "heat" }, g.map((r, d) => [h("div", {}, DOW[d]), r.map((c, b) => {
    const good = c.w >= CELL_MIN, a = c.s / c.w, t = `${DOW[d]} ${block(b)}\n` + (good ? `Focus ${a.toFixed(1)} of 5, from ${dur(c.w)}` : "Less than 30 min rated");
    return tip(h("div", { class: "cell", tabindex: good ? 0 : null, role: "img", "aria-label": t.replace("\n", ": "), style: good ? { background: `var(--q${Math.round(a)})`, borderColor: "transparent" } : {} }), t);
  })]), h("div", { class: "x" }), Array.from({ length: 12 }, (_, b) => h("div", { class: "x" }, b % 3 === 0 ? pad(b * 2) : ""))),
    h("div", { class: "scale" }, h("span", {}, "1 Low"), [1, 2, 3, 4, 5].map(i => h("i", { style: { background: `var(--q${i})` } })), h("span", {}, "5 High")),
    table(["Day", ...Array.from({ length: 12 }, (_, b) => `${pad(b * 2)}–${pad(b * 2 + 2)}`)], g.map((r, d) => [DOW[d], ...r.map(c => c.w >= CELL_MIN ? (c.s / c.w).toFixed(1) : "–")])));
}
function exportCsv() {
  const q = v => { v = String(v ?? ""); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return `"${v.replaceAll('"', '""')}"`; };
  const rows = [["Start", "End", "Minutes", "Category", "Activity", "Focus", "Note"], ...[...S.entries].sort((a, b) => a.start - b.start).map(e => [localInput(e.start).replace("T", " "), e.end ? localInput(e.end).replace("T", " ") : "", e.end ? Math.round((e.end - e.start) / MIN) : "", cat(e.category_id).name, e.title, e.focus, e.note])];
  const url = URL.createObjectURL(new Blob(["\ufeff" + rows.map(r => r.map(q).join(",")).join("\r\n")], { type: "text/csv" }));
  h("a", { href: url, download: `daylog-${ymd(new Date())}.csv` }).click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- shell ---------- */
function render() {
  if (!store) return;
  const k = document.activeElement?.dataset?.k; $("#tip").hidden = true;
  const nav = [["today", "Today"], ["history", "History"], ["analysis", "Analysis"], ["settings", "Settings"]];
  $("#app").replaceChildren(
    ...(isDemo ? [h("div", { class: "notice" }, "Demo with made-up entries. Nothing you do here is saved.")] : []),
    h("header", { class: "bar" }, h("span", { class: "logo" }, "Daylog"), h("nav", { "aria-label": "Main" }, nav.map(([v, l]) => h("button", { "data-k": "v" + v, "aria-current": S.view === v ? "page" : null, onclick: () => { S.view = v; render(); scrollTo(0, 0); } }, l)))),
    h("main", {}, views[S.view]()));
  if (k && !dlg.open) document.querySelector(`[data-k="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
}
async function enter(s, demo) {
  store = s; isDemo = demo; S.view = "today"; S.hidden.clear(); S.rateId = null; S.day = S.month = day0(new Date());
  $("#app").replaceChildren(h("p", { class: "boot" }, "Loading your log…"));
  try { await reload(); render(); }
  catch (e) {
    console.error(e); store = null;
    const missing = e.code === "PGRST205" || e.code === "42P01";
    $("#app").replaceChildren(h("div", { class: "login" }, h("div", { class: "card" }, h("h1", {}, "Couldn’t load your log"), h("p", {}, missing ? "The database tables don’t exist yet. Run schema.sql in the Supabase SQL Editor, then try again." : "If your Supabase project is on the free plan, it may be paused. Open your Supabase dashboard, resume it, then try again."), h("p", { class: "muted" }, e.message), h("div", { class: "row" }, h("button", { class: "primary", onclick: () => enter(s, demo) }, "Try again"), h("button", { onclick: signOut }, "Sign out")))));
  }
}
async function signOut() {
  if (client && !isDemo) await client.auth.signOut({ scope: "local" });
  store = null; S.cats = []; S.entries = []; uid = null; dlg.close(); login();
}
function login(problem) {
  const email = h("input", { type: "email", autocomplete: "username", required: true }), pw = h("input", { type: "password", autocomplete: "current-password", required: true }), msg = h("p", { class: "err", role: "alert" });
  const demo = h("button", { onclick: () => enter(demoStore(), true) }, "Try the demo");
  $("#app").replaceChildren(h("div", { class: "login" }, h("div", {}, h("span", { class: "logo" }, "Daylog"), h("h1", {}, "See where your day goes")),
    client ? h("form", { class: "card", async onsubmit(ev) {
      ev.preventDefault(); const b = this.querySelector(".primary"); b.disabled = true; msg.textContent = "";
      const { error } = await client.auth.signInWithPassword({ email: email.value.trim(), password: pw.value });
      if (error) { b.disabled = false; msg.textContent = /invalid login/i.test(error.message) ? "That email and password don’t match." : error.message; }
    } }, h("label", {}, "Email", email), h("label", {}, "Password", pw), msg, h("button", { class: "primary" }, "Sign in"),
      h("button", { type: "button", class: "link", async onclick() {
        if (!email.reportValidity()) return;
        const { error } = await client.auth.resetPasswordForEmail(email.value.trim(), { redirectTo: location.origin + location.pathname });
        msg.textContent = error ? error.message : "If that account exists, a reset link is on its way.";
      } }, "Forgot your password?"))
      : h("div", { class: "card" }, h("h2", {}, "One step left: connect your database"), h("p", {}, problem || "Put your Supabase project URL and publishable key in config.js. The README lists each step.")),
    h("div", {}, h("p", { class: "muted" }, "Look around with made-up entries first:"), demo)));
}
function newPassword() {
  const pw = h("input", { type: "password", autocomplete: "new-password", minlength: 8, required: true }), msg = h("p", { class: "err", role: "alert" });
  dlg.replaceChildren(h("form", { async onsubmit(ev) { ev.preventDefault(); const { error } = await client.auth.updateUser({ password: pw.value }); if (error) msg.textContent = error.message; else { dlg.close(); toast("Password changed."); } } },
    h("h2", { id: "dlg-title" }, "Choose a new password"), h("label", {}, "New password (8 characters or more)", pw), msg, h("button", { class: "primary" }, "Save password")));
  if (!dlg.open) dlg.showModal();
}

let uid = null;
const cfg = window.TRACKER_CONFIG || {};
if (/^sb_secret_/.test(cfg.key || "")) login("Stop: config.js contains a SECRET key. Delete that key in Supabase, because anyone may have copied it, then use the publishable key instead.");
else if (!cfg.url || !cfg.key) login();
else if (!window.supabase) login("supabase.js didn’t load. Check that it was uploaded beside index.html.");
else {
  client = window.supabase.createClient(cfg.url.trim().replace(/\/+$/, ""), cfg.key.trim());
  client.auth.onAuthStateChange((event, session) => setTimeout(() => {
    if (event === "PASSWORD_RECOVERY") newPassword();
    if (session && session.user.id !== uid) { uid = session.user.id; enter(remoteStore(client), false); }
    else if (!session && !isDemo && (uid || event === "INITIAL_SESSION")) { uid = null; store = null; login(); }
  }, 0));
}
let shownDay = ymd(new Date());
setInterval(() => {
  const r = store && running(), c = $("#clock"); if (r && c) c.textContent = clock(r);
  if (shownDay !== ymd(new Date())) { shownDay = ymd(new Date()); if (!dlg.open) render(); }
}, 1000);
document.addEventListener("visibilitychange", async () => { // pick up changes made on another device
  if (document.hidden || !store || isDemo || busy || dlg.open || Date.now() - S.loadedAt < 60000 || document.activeElement?.matches("main input")) return;
  try { await reload(); if (!dlg.open) render(); } catch (e) { console.error(e); }
});
})();
