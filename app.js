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
const NS = "http://www.w3.org/2000/svg";
const svgEl = (tag, attrs, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...kids); return e; };
const PATH = { 1: "M4 13l5 5L20 6", 2: "M6 6l12 12M18 6L6 18", 3: "M16 3.5a9 9 0 1 0 0 17a10 10 0 0 1 0-17z" };
const mark = s => s ? svgEl("svg", { viewBox: "0 0 24 24", class: "m m" + s, "aria-hidden": "true" }, svgEl("path", { d: PATH[s] })) : null;
const SAY = { 0: "empty", 1: "done", 2: "not done", 3: "partly done" };
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toDate = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const shift = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return ymd(d); };
const gapDays = (a, b) => Math.round((Date.UTC(...parts(b)) - Date.UTC(...parts(a))) / 864e5);
const parts = s => { const [y, m, d] = s.split("-").map(Number); return [y, m - 1, d]; };
const today = () => ymd(new Date());
const dow = s => (toDate(s).getDay() + 6) % 7;
const monday = s => shift(s, -dow(s));
const nice = (s, o = { weekday: "short", day: "numeric", month: "short" }) => toDate(s).toLocaleDateString(undefined, o);
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const pct = x => x == null ? "–" : Math.round(x * 100) + "%";
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

let toastT;
function toast(msg) { $("#toast").replaceChildren(h("div", {}, msg)); clearTimeout(toastT); toastT = setTimeout(() => $("#toast").replaceChildren(), 5000); }
function explain(e) {
  console.error(e);
  toast(e.code === "23505" ? "That name is already used. It may be in your archived list."
    : /fetch|network/i.test(e.message) ? "Couldn’t reach the database, so that change wasn’t saved. Check your connection and try again."
    : "Couldn’t save: " + e.message);
}
async function attempt(fn) { try { await fn(); return true; } catch (e) { explain(e); return false; } }

/* ---------- state ---------- */
const S = { habits: [], marks: new Map(), goals: [], counts: new Map(), nums: new Map(), set: null, view: "tracker", month: today().slice(0, 7), day: today(), loadedAt: 0 };
let store = null, client = null, isDemo = false;
const HABITS = ["Wake up at 5 AM", "5 prayers on time", "3 h deep work", "Journaling", "10,000 steps", "Sleep at 10 PM", "No sugar", "Healthy eating", "Morning skincare", "Night skincare", "No socials before 5 PM", "Read 10 pages", "Morning affirmations", "Keep space tidy"];
const ok = ({ data, error }) => { if (error) throw error; return data; };

function remoteStore(sb) {
  async function all(table, ...order) { // the database returns a limited number of rows per request
    const rows = [];
    for (;;) {
      let q = sb.from(table).select("*"); for (const o of order) q = q.order(o);
      const page = ok(await q.range(rows.length, rows.length + 999));
      rows.push(...page); if (!page.length) return rows;
    }
  }
  const put = async (table, row, onConflict) => { ok(await sb.from(table).upsert(row, { onConflict })); };
  return {
    async load() {
      let [habits, marks, goals, counts, nums, set] = await Promise.all([all("habits", "position", "id"), all("habit_marks", "habit_id", "day"), all("weekly_goals", "created_at", "id"), all("weekly_counts", "goal_id", "week_start"), all("day_numbers", "day"), all("tracker_settings", "user_id")]);
      if (!set.length) { // first visit: start with an example list
        if (!habits.length) {
          ok(await sb.from("habits").upsert(HABITS.map((name, position) => ({ name, position })), { onConflict: "user_id,name", ignoreDuplicates: true }));
          ok(await sb.from("weekly_goals").upsert({ name: "Workouts", target: 3 }, { onConflict: "user_id,name", ignoreDuplicates: true }));
          habits = await all("habits", "position", "id"); goals = await all("weekly_goals", "created_at", "id");
        }
        ok(await sb.from("tracker_settings").upsert({ start_day: today(), length_days: 180 }, { onConflict: "user_id", ignoreDuplicates: true }));
        set = await all("tracker_settings", "user_id");
      }
      return { habits, marks, goals, counts, nums, set: set[0] };
    },
    async setMark(habit_id, day, state) {
      if (state) await put("habit_marks", { habit_id, day, state }, "habit_id,day");
      else ok(await sb.from("habit_marks").delete().eq("habit_id", habit_id).eq("day", day));
    },
    setCount: (goal_id, week_start, count) => put("weekly_counts", { goal_id, week_start, count }, "goal_id,week_start"),
    setNumber: (day, field, value) => put("day_numbers", { day, [field]: value }, "user_id,day"),
    saveSettings: r => put("tracker_settings", r, "user_id"),
    add: async (table, r) => ok(await sb.from(table).insert(r).select().single()),
    update: async (table, id, r) => ok(await sb.from(table).update(r).eq("id", id).select().single()),
  };
}
function demoStore() {
  let seed = 11, n = 0; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const T = today(), row = r => ({ id: "demo" + ++n, archived: false, ...r });
  const habits = HABITS.map((name, position) => row({ name, position })), goals = [row({ name: "Workouts", target: 3 })];
  const marks = [], nums = [], counts = [];
  for (let i = 46; i >= 0; i--) {
    const day = shift(T, -i), sleep = Math.round((5.2 + rnd() * 3.4) * 2) / 2, lift = (46 - i) / 160 + (sleep >= 7 ? .12 : -.05);
    if (i === 30) continue;
    habits.forEach((x, k) => { if (i === 0 && k > 5) return; const r = rnd(), p = .5 + (k * 7 % 5) / 14 + lift; marks.push({ habit_id: x.id, day, state: r < p ? 1 : r < p + .09 ? 3 : 2 }); });
    nums.push({ day, sleep_hours: sleep, deep_work_minutes: i ? Math.round((60 + rnd() * 130) / 15) * 15 : null });
  }
  for (let w = monday(shift(T, -46)); w <= T; w = shift(w, 7)) counts.push({ goal_id: goals[0].id, week_start: w, count: Math.min(3, 1 + Math.floor(rnd() * 3)) });
  const no = async () => {};
  return { load: async () => ({ habits, marks, goals, counts, nums, set: { start_day: shift(T, -46), length_days: 180 } }), setMark: no, setCount: no, setNumber: no, saveSettings: no,
    add: async (t, r) => row(r), update: async (t, id, r) => ({ ...(t === "habits" ? S.habits : S.goals).find(x => x.id === id), ...r }) };
}
let rev = 0; // counts local changes, so a background refresh never overwrites a tick made meanwhile
async function reload() {
  const r0 = rev, d = await store.load(); if (rev !== r0) return;
  const num = v => v == null ? null : +v;
  S.habits = d.habits; S.goals = d.goals; S.set = d.set;
  S.marks = new Map(d.marks.map(m => [m.habit_id + m.day, m.state]));
  S.counts = new Map(d.counts.map(c => [c.goal_id + c.week_start, c.count]));
  S.nums = new Map(d.nums.map(x => [x.day, { sleep_hours: num(x.sleep_hours), deep_work_minutes: num(x.deep_work_minutes) }]));
  S.loadedAt = Date.now();
}

/* ---------- saving ----------
   Ticks show at once and save in the background. Each box has its own queue, so
   quick repeated taps always finish on the last thing you chose. */
const queue = new Map();
function save(key, send, value, before, restore) {
  rev++; const q = queue.get(key);
  if (q) { q.next = { send, value }; return; }
  const job = { saved: before, next: { send, value } }; queue.set(key, job);
  (async () => {
    while (job.next) {
      const n = job.next; job.next = null;
      try { await n.send(n.value); job.saved = n.value; }
      catch (e) { if (!job.next) { explain(e); restore(job.saved); render(); } }
    }
    queue.delete(key);
  })();
}
addEventListener("beforeunload", e => { if (queue.size) e.preventDefault(); });
const getMark = (id, day) => S.marks.get(id + day) || 0;
function setMark(id, day, v) {
  if (day > today()) return;
  const put = x => x ? S.marks.set(id + day, x) : S.marks.delete(id + day), was = getMark(id, day);
  put(v); save("m" + id + day, x => store.setMark(id, day, x), v, was, put); render();
}
function setCount(id, week, v) {
  const was = S.counts.get(id + week) || 0, put = x => S.counts.set(id + week, x);
  put(v); save("c" + id + week, x => store.setCount(id, week, x), v, was, put); render();
}
const getNum = (day, f) => S.nums.get(day)?.[f] ?? null;
function setNum(day, f, v) {
  const put = x => S.nums.set(day, { sleep_hours: null, deep_work_minutes: null, ...S.nums.get(day), [f]: x }), was = getNum(day, f);
  put(v); save("n" + day + f, x => store.setNumber(day, f, x), v, was, put); render();
}

/* ---------- sums ---------- */
const active = () => S.habits.filter(x => !x.archived).sort((a, b) => a.position - b.position);
const WORTH = { 1: 1, 2: 0, 3: .5 };
const monthDays = m => { const [y, k] = m.split("-").map(Number), n = new Date(y, k, 0).getDate(); return Array.from({ length: n }, (_, i) => `${m}-${pad(i + 1)}`); };
const moveMonth = (m, n) => { const [y, k] = m.split("-").map(Number); return ymd(new Date(y, k - 1 + n, 1)).slice(0, 7); };
function score(habits, days) { // share done of the boxes that were filled in; partly counts as half
  let s = 0, n = 0;
  for (const x of habits) for (const d of days) { const v = getMark(x.id, d); if (v) { n++; s += WORTH[v]; } }
  return { n, v: n ? s / n : null };
}
function streak(id) { // days in a row marked done; an empty box today doesn't break it yet
  let d = today(), n = 0; if (!getMark(id, d)) d = shift(d, -1);
  while (getMark(id, d) === 1) { n++; d = shift(d, -1); }
  return n;
}

/* ---------- pieces ---------- */
function tip(el, text) {
  const t = $("#tip");
  const show = () => { t.textContent = text; t.hidden = false; const r = el.getBoundingClientRect(), w = t.offsetWidth, H = t.offsetHeight;
    t.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + "px"; t.style.top = (r.top - H - 6 > 0 ? r.top - H - 6 : r.bottom + 6) + "px"; };
  const hide = () => t.hidden = true;
  el.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") show(); }); el.addEventListener("pointerleave", hide); return el;
}
function pickDay(d) { if (d > today()) return; S.day = d; S.month = d.slice(0, 7); render(); }
const stepper = where => h("div", { class: "step" },
  h("button", { "aria-label": "Previous day", "data-k": "dp" + where, onclick: () => pickDay(shift(S.day, -1)) }, "←"),
  h("span", { class: "hand", "aria-live": "polite" }, S.day === today() ? "Today, " + nice(S.day, { day: "numeric", month: "short" }) : nice(S.day)),
  h("button", { "aria-label": "Next day", "data-k": "dn" + where, disabled: S.day >= today(), onclick: () => pickDay(shift(S.day, 1)) }, "→"));
function setMonth(m) { S.month = m; const T = today(); S.day = m === T.slice(0, 7) ? T : m < T.slice(0, 7) ? monthDays(m).at(-1) : S.day; scrollToDay = true; render(); }
const monthNav = () => h("div", { class: "row" }, h("button", { "aria-label": "Previous month", "data-k": "mp", onclick: () => setMonth(moveMonth(S.month, -1)) }, "←"),
  h("h1", {}, nice(S.month + "-01", { month: "long", year: "numeric" })),
  h("button", { "aria-label": "Next month", "data-k": "mn", disabled: S.month >= today().slice(0, 7), onclick: () => setMonth(moveMonth(S.month, 1)) }, "→"));
function challenge() {
  const n = gapDays(S.set.start_day, today()) + 1, L = S.set.length_days;
  return n < 1 ? `Starts ${nice(S.set.start_day)}` : n > L ? `${L} days complete` : `Day ${n} / ${L}`;
}
const NEXT = { 0: 1, 1: 2, 2: 3, 3: 0 };
let scrollToDay = true;
function grid() {
  const T = today(), days = monthDays(S.month), list = active(), past = days.filter(d => d <= T);
  const cls = d => d === T ? "now" : dow(d) > 4 ? "we" : "";
  const arrows = e => {
    const go = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key], k = e.target.dataset.rc;
    if (!go || !k) return; e.preventDefault(); const [r, c] = k.split(",").map(Number);
    const b = document.querySelector(`[data-rc="${r + go[0]},${c + go[1]}"]:not(:disabled)`); if (b) { e.target.tabIndex = -1; b.tabIndex = 0; b.focus(); }
  };
  const tabCol = days.indexOf(S.day);
  return h("div", { class: "wrap", id: "wrap" }, h("table", { class: "g", onkeydown: arrows },
    h("thead", {}, h("tr", {}, h("th", { class: "n", scope: "col" }, "Daily habits"), days.map((d, i) => h("th", { class: cls(d), scope: "col" }, h("button", { tabindex: -1, disabled: d > T, "aria-label": nice(d), title: nice(d), onclick: () => pickDay(d) }, i + 1))), h("th", { class: "s", scope: "col" }, "Done"), h("th", { class: "s", scope: "col", title: "Days in a row, up to today" }, "Streak"))),
    h("tbody", {}, list.map((x, r) => h("tr", {}, h("th", { class: "n", scope: "row", title: x.name }, x.name), days.map((d, c) => {
      const v = getMark(x.id, d);
      return h("td", { class: cls(d) }, h("button", { "data-k": x.id + d, "data-rc": `${r},${c}`, tabindex: r === 0 && c === tabCol ? 0 : -1, disabled: d > T, "aria-label": `${x.name}, ${nice(d)}: ${SAY[v]}`, onclick: () => setMark(x.id, d, NEXT[v]) }, mark(v)));
    }), h("td", { class: "s" }, pct(score([x], past).v)), h("td", { class: "s" }, streak(x.id) || "–"))))));
}
function weekly() {
  const days = monthDays(S.month), weeks = []; for (let w = monday(days[0]); w <= days.at(-1); w = shift(w, 7)) weeks.push(w);
  return S.goals.filter(g => !g.archived).map(g => h("div", { class: "week" }, h("b", {}, `${g.target} ${g.name} / week`), weeks.map((w, i) => {
    const n = S.counts.get(g.id + w) || 0, range = `${nice(w, { day: "numeric", month: "short" })} – ${nice(shift(w, 6), { day: "numeric", month: "short" })}`;
    return h("div", { class: "wk" + (n >= g.target ? " met" : ""), role: "group", "aria-label": `${g.name}, ${range}: ${n} of ${g.target}` }, h("span", { title: range }, `W${i + 1}${n >= g.target ? " ✓" : ""}`), Array.from({ length: g.target }, (_, j) =>
      h("button", { "data-k": g.id + w + j, disabled: w > today(), title: range, "aria-label": `${j + 1} of ${g.target}`, "aria-pressed": String(j < n), onclick: () => setCount(g.id, w, n === j + 1 ? j : j + 1) }, h("i"))));
  })));
}
function checklist() { // shown on phones, where the grid boxes are small
  return h("section", { class: "today" }, h("div", { class: "row between" }, h("h2", {}, "Tick your day"), stepper("a")), h("ul", {}, active().map(x => { const v = getMark(x.id, S.day);
    return h("li", {}, h("span", {}, x.name), [1, 3, 2].map(s => h("button", { "data-k": "l" + x.id + s, "aria-pressed": String(v === s), "aria-label": `${x.name}: ${SAY[s]}`, onclick: () => setMark(x.id, S.day, v === s ? 0 : s) }, mark(s)))); })));
}
const METRICS = [{ f: "sleep_hours", title: "Sleep, hours", base: 10, step: 2, snap: .5, max: 24, unit: "h" }, { f: "deep_work_minutes", title: "Deep work, minutes", base: 180, step: 30, snap: 15, max: 1440, unit: "min" }];
function axes(top, step, unit) {
  const t = []; for (let v = 0; v <= top; v += step) t.push(v);
  return [h("div", { class: "y", "aria-hidden": "true" }, t.map(v => h("span", { style: { bottom: v / top * 100 + "%" } }, v + unit))), t.slice(1).map(v => h("i", { class: "gl", style: { bottom: v / top * 100 + "%" } }))];
}
const xlab = days => h("div", { class: "x", "aria-hidden": "true" }, days.map((d, i) => h("span", {}, i === 0 || (i + 1) % 5 === 0 ? i + 1 : "")));
function lineChart(m) {
  const days = monthDays(S.month), T = today(), vals = days.map(d => getNum(d, m.f)), hi = Math.max(0, ...vals.filter(v => v != null));
  let step = m.step, top = m.base; if (hi > top) { while (hi / step > 8) step *= 2; top = Math.ceil(hi / step) * step; }
  const [y, lines] = axes(top, step, ""), runs = []; let run = [];
  vals.forEach((v, i) => { if (v == null) { if (run.length) runs.push(run); run = []; } else run.push(`${(i + .5) / days.length * 100},${100 - v / top * 100}`); }); if (run.length) runs.push(run);
  return h("div", { class: "chart" }, h("h2", {}, m.title), h("div", { class: "plot" }, y, h("div", { class: "a", role: "img", "aria-label": `${m.title}: ${vals.filter(v => v != null).length} days recorded this month` }, lines,
    h("div", { class: "cols can" }, days.map((d, i) => { const v = vals[i];
      return tip(h("div", { class: d > T ? "off" : d === S.day ? "sel" : "", onclick(e) {
        if (d > T) return; const r = this.getBoundingClientRect(); S.day = d;
        if (v == null) setNum(d, m.f, Math.max(0, Math.min(top, Math.round((1 - (e.clientY - r.top) / r.height) * top / m.snap) * m.snap))); else render();
      } }), `${nice(d)}: ${v == null ? (d > T ? "not yet" : "click to plot") : v + " " + m.unit}`); })),
    svgEl("svg", { viewBox: "0 0 100 100", preserveAspectRatio: "none", "aria-hidden": "true" }, ...runs.filter(r => r.length > 1).map(r => svgEl("polyline", { points: r.join(" ") }))),
    h("div", { class: "cols", style: { pointerEvents: "none" } }, days.map((d, i) => h("div", { style: { border: "0" } }, vals[i] != null && h("i", { class: "pt", style: { bottom: vals[i] / top * 100 + "%" } }))))), xlab(days)));
}
function numberInput(m) {
  const v = getNum(S.day, m.f);
  return h("label", {}, m.title, h("input", { type: "number", inputmode: "decimal", min: 0, max: m.max, step: "any", value: v ?? "", "data-k": "num" + m.f, onchange() {
    if (this.value === "" && !this.validity.badInput) return v != null && setNum(S.day, m.f, null);
    const x = +this.value; if (!this.validity.valid) { toast(`Enter a number from 0 to ${m.max}.`); this.value = v ?? ""; return; }
    setNum(S.day, m.f, m.f === "sleep_hours" ? Math.round(x * 100) / 100 : Math.round(x));
  } }));
}
const table = (head, rows) => h("details", {}, h("summary", {}, "Show as a table"), h("div", { class: "tw" }, h("table", {}, h("thead", {}, h("tr", {}, head.map(x => h("th", { scope: "col" }, x)))), h("tbody", {}, rows.map(r => h("tr", {}, r.map(x => h("td", {}, x))))))));
function bars(items, days) { // items: {label, v (0-1 or null), tip}
  const [y, lines] = axes(100, 25, "%");
  return h("div", { class: "plot" }, y, h("div", { class: "a" }, lines, h("div", { class: "cols" }, items.map(b => tip(h("div", { role: "img", "aria-label": b.tip }, b.v != null && h("i", { class: "vb", style: { height: Math.max(1, b.v * 100) + "%" } })), b.tip)))), days ? xlab(days) : h("div", { class: "x" }, items.map(b => h("span", {}, b.label))));
}

/* ---------- views ---------- */
const views = {
  tracker() {
    const T = today(), list = active();
    return [h("section", { class: "page" },
      h("div", { class: "head" }, monthNav(), h("div", { class: "mid" }, h("div", { class: "hand count" }, challenge())), h("div", { class: "hand right" }, nice(T, { weekday: "long", day: "numeric", month: "short" }))),
      list.length ? [checklist(), grid(), h("div", { class: "key" }, h("span", {}, "Tap a box to change it:"), h("span", {}, mark(1), "Done"), h("span", {}, mark(2), "Not done"), h("span", {}, mark(3), "Partly"), h("span", {}, "then empty again"))]
        : h("p", {}, "You have no habits yet. Add your first one under Settings."), weekly()),
      h("div", { class: "rings", "aria-hidden": "true" }),
      h("section", { class: "page" }, h("div", { class: "nums" }, stepper("b"), METRICS.map(numberInput)), h("p", { class: "muted" }, "Type a value for the day, or click an empty day on a chart to plot it."), METRICS.map(lineChart))];
  },
  analysis() {
    const T = today(), list = active(), days = monthDays(S.month).filter(d => d <= T), cur = score(list, days);
    const partial = S.month === T.slice(0, 7), pm = moveMonth(S.month, -1), pd = monthDays(pm).slice(0, partial ? days.length : 31), prev = score(list, pd);
    const per = list.map(x => ({ x, c: score([x], days), p: score([x], pd), s: streak(x.id) })), ranked = per.filter(r => r.c.n).sort((a, b) => b.c.v - a.c.v);
    const byDay = days.map(d => score(list, [d])), full = byDay.filter((s) => s.n === list.length && s.v === 1).length, best = [...per].sort((a, b) => b.s - a.s)[0];
    const delta = prev.v != null && cur.v != null ? Math.round(cur.v * 100) - Math.round(prev.v * 100) : null, vs = partial ? "same days last month" : "the month before";
    const tile = (l, v, s) => h("div", { class: "tile" }, h("span", { class: "muted" }, l), h("strong", {}, v), h("span", { class: "muted" }, s));
    // weekday pattern and sleep link use the last 12 weeks
    const recent = Array.from({ length: 84 }, (_, i) => shift(T, -i)).map(d => ({ d, s: score(list, [d]), z: getNum(d, "sleep_hours") })).filter(r => r.s.n);
    const mean = a => a.length ? a.reduce((x, r) => x + r.s.v, 0) / a.length : null;
    const wk = DAYS.map((n, i) => { const a = recent.filter(r => dow(r.d) === i); return { n, v: mean(a), c: a.length }; }), enough = recent.length >= 14;
    const pts = [];
    if (ranked.length) { const a = ranked[0], z = ranked.at(-1); pts.push(`Strongest this month: ${a.x.name} (${pct(a.c.v)}).`); if (z !== a && z.c.v < a.c.v) pts.push(`Needs the most attention: ${z.x.name} (${pct(z.c.v)}).`); }
    const moved = per.filter(r => r.c.n >= 5 && r.p.n >= 5).map(r => ({ n: r.x.name, d: Math.round(r.c.v * 100) - Math.round(r.p.v * 100) })).sort((a, b) => b.d - a.d);
    if (moved.length && moved[0].d >= 5) pts.push(`Most improved: ${moved[0].n}, up ${moved[0].d} points on ${vs}.`);
    if (enough) { const w = wk.filter(x => x.c >= 2).sort((a, b) => b.v - a.v); if (w.length > 1 && w[0].v > w.at(-1).v) pts.push(`Over 12 weeks, ${w[0].n} is your best day (${pct(w[0].v)}) and ${w.at(-1).n} the hardest (${pct(w.at(-1).v)}).`); }
    const hi = recent.filter(r => r.z != null && r.z >= 7), lo = recent.filter(r => r.z != null && r.z < 7);
    if (hi.length >= 5 && lo.length >= 5) pts.push(`On days with 7 or more hours of sleep you scored ${pct(mean(hi))}, against ${pct(mean(lo))} with less.`);
    const avg = f => { const a = days.map(d => getNum(d, f)).filter(v => v != null); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; }, sl = avg("sleep_hours"), dw = avg("deep_work_minutes");
    if (sl != null || dw != null) pts.push("Monthly average: " + [sl != null && `${sl.toFixed(1)} hours of sleep`, dw != null && `${Math.round(dw)} minutes of deep work`].filter(Boolean).join(" and ") + ".");
    return [h("section", { class: "page" }, monthNav(),
      h("div", { class: "tiles" }, tile("Month score", pct(cur.v), delta == null ? "No earlier month to compare" : `${delta > 0 ? "+" : delta < 0 ? "−" : ""}${plural(Math.abs(delta), "point")} vs ${vs}`), tile("Boxes filled in", cur.n, `of ${list.length * days.length} so far`), tile("Perfect days", full, "Every habit done"), tile("Longest current streak", best?.s ? plural(best.s, "day") : "–", best?.s ? best.x.name : "Mark a habit done to start")),
      h("p", { class: "muted" }, "Score is the share done of the boxes you filled in. Partly counts as half, and empty boxes are left out."),
      h("h2", {}, "What stands out"), pts.length ? h("ul", { class: "pts" }, pts.map(p => h("li", {}, p))) : h("p", {}, "Nothing is filled in for this month yet.")),
      h("div", { class: "rings", "aria-hidden": "true" }),
      h("section", { class: "page" }, h("div", { class: "chart" }, h("h2", {}, "Score each day"), bars(monthDays(S.month).map((d, i) => ({ v: byDay[i]?.v ?? null, tip: `${nice(d)}: ${byDay[i]?.n ? `${pct(byDay[i].v)}, ${byDay[i].n} of ${list.length} filled in` : "nothing filled in"}` })), monthDays(S.month)), table(["Day", "Score", "Filled in"], days.map((d, i) => [nice(d), pct(byDay[i].v), byDay[i].n]))),
        h("div", { class: "two" }, h("div", { class: "chart" }, h("h2", {}, "Score by habit"), ranked.length ? ranked.map(r => h("div", { class: "hb" }, h("span", { title: r.x.name }, r.x.name), h("div", {}, h("i", { style: { width: `calc((100% - 52px) * ${r.c.v})` } }), pct(r.c.v)))) : h("p", { class: "muted" }, "Nothing filled in yet."), table(["Habit", "This month", partial ? "Same days last month" : "Month before", "Streak"], per.map(r => [r.x.name, pct(r.c.v), pct(r.p.v), r.s]))),
          h("div", { class: "chart" }, h("h2", {}, "Score by weekday, last 12 weeks"), enough ? [bars(wk.map(w => ({ label: w.n.slice(0, 3), v: w.v, tip: `${w.n}: ${pct(w.v)} over ${plural(w.c, "day")}` }))), table(["Weekday", "Score", "Days"], wk.map(w => [w.n, pct(w.v), w.c]))] : h("p", {}, `Not enough data yet: ${recent.length} of the 14 days needed.`))))];
  },
  settings() {
    const list = active(), upd = (t, key, x, r) => attempt(async () => { const n = await store.update(t, x.id, r); S[key] = S[key].map(y => y.id === x.id ? n : y); }).then(render);
    const move = (i, by) => attempt(async () => { // renumber the whole list so positions stay unique
      const a = [...list]; a.splice(i + by, 0, a.splice(i, 1)[0]);
      for (const [p, x] of a.entries()) if (x.position !== p) { const n = await store.update("habits", x.id, { position: p }); S.habits = S.habits.map(y => y.id === n.id ? n : y); }
    }).then(render);
    const rename = (t, key, x) => function () { const v = this.value.trim(); if (v && v !== x.name) upd(t, key, x, { name: v }); else this.value = x.name; };
    const nh = h("input", { maxlength: 40, required: true, "data-k": "newh", placeholder: "For example, drink 3 litres of water" }), ng = h("input", { maxlength: 40, required: true, placeholder: "For example, Runs" }), nt = h("input", { type: "number", min: 1, max: 7, value: 3, required: true });
    const start = h("input", { type: "date", required: true, value: S.set.start_day }), len = h("input", { type: "number", min: 1, max: 1000, required: true, value: S.set.length_days });
    const gone = [...S.habits.filter(x => x.archived).map(x => ["habits", "habits", x]), ...S.goals.filter(x => x.archived).map(x => ["weekly_goals", "goals", x])];
    return [h("section", { class: "page" }, h("h1", {}, "Settings"),
      h("h2", {}, "Daily habits"), h("p", { class: "muted" }, "Click a name to change it. It saves when you leave the box."),
      h("div", {}, list.map((x, i) => h("div", { class: "edit" }, h("input", { value: x.name, maxlength: 40, "aria-label": `Habit ${i + 1}`, "data-k": "h" + x.id, onchange: rename("habits", "habits", x) }), h("button", { "aria-label": `Move ${x.name} up`, "data-k": "u" + x.id, disabled: !i, onclick: () => move(i, -1) }, "↑"), h("button", { "aria-label": `Move ${x.name} down`, "data-k": "w" + x.id, disabled: i === list.length - 1, onclick: () => move(i, 1) }, "↓"), h("button", { onclick: () => upd("habits", "habits", x, { archived: true }) }, "Archive")))),
      h("form", { class: "row", onsubmit(e) { e.preventDefault(); const name = nh.value.trim(); if (name) attempt(async () => { S.habits.push(await store.add("habits", { name, position: Math.max(-1, ...S.habits.map(x => x.position)) + 1 })); }).then(okd => { if (okd) render(); }); } }, h("label", { class: "grow" }, "New habit", nh), h("button", { class: "primary" }, "Add habit")),
      h("h2", {}, "Weekly goals"), h("div", {}, S.goals.filter(g => !g.archived).map(g => h("div", { class: "edit wg" }, h("label", {}, "Name", h("input", { value: g.name, maxlength: 40, onchange: rename("weekly_goals", "goals", g) })), h("label", {}, "Times a week", h("input", { type: "number", min: 1, max: 7, value: g.target, onchange() { if (this.value && this.validity.valid) upd("weekly_goals", "goals", g, { target: +this.value }); else { toast("Enter a whole number from 1 to 7."); this.value = g.target; } } })), h("button", { onclick: () => upd("weekly_goals", "goals", g, { archived: true }) }, "Archive")))),
      h("form", { class: "edit wg", onsubmit(e) { e.preventDefault(); const name = ng.value.trim(); if (name) attempt(async () => { S.goals.push(await store.add("weekly_goals", { name, target: +nt.value })); }).then(okd => { if (okd) render(); }); } }, h("label", {}, "New weekly goal", ng), h("label", {}, "Times a week", nt), h("button", { class: "primary" }, "Add")),
      gone.length > 0 && [h("h2", {}, "Archived"), h("p", { class: "muted" }, "Their past ticks are kept."), h("div", {}, gone.map(([t, key, x]) => h("div", { class: "row between" }, x.name, h("button", { onclick: () => upd(t, key, x, { archived: false }) }, "Restore"))))],
      h("h2", {}, "Challenge"), h("form", { class: "row", onsubmit(e) { e.preventDefault(); const r = { start_day: start.value, length_days: +len.value }; attempt(async () => { await store.saveSettings(r); S.set = { ...S.set, ...r }; }).then(okd => { if (okd) { toast(challenge()); } }); } }, h("label", {}, "First day", start), h("label", {}, "Number of days", len), h("button", { class: "primary", style: { alignSelf: "end" } }, "Save")),
      h("h2", {}, "Your data"), h("div", { class: "row" }, h("button", { onclick: exportCsv }, "Download as CSV"), h("button", { onclick: signOut }, isDemo ? "Leave the demo" : "Sign out")))];
  }
};
function exportCsv() {
  const q = v => { v = String(v ?? ""); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return `"${v.replaceAll('"', '""')}"`; };
  const hs = [...S.habits].sort((a, b) => a.position - b.position), days = new Set(S.nums.keys()); for (const k of S.marks.keys()) days.add(k.slice(-10));
  const rows = [["Day", ...hs.map(x => x.name), "Sleep hours", "Deep work minutes"], ...[...days].sort().map(d => [d, ...hs.map(x => { const v = getMark(x.id, d); return v ? SAY[v] : ""; }), getNum(d, "sleep_hours"), getNum(d, "deep_work_minutes")])];
  if (S.counts.size) { rows.push([], ["Week starting", "Weekly goal", "Times done", "Target"]); for (const [k, n] of [...S.counts].sort((a, b) => a[0].slice(-10) < b[0].slice(-10) ? -1 : 1)) { const g = S.goals.find(x => x.id === k.slice(0, -10)); if (g) rows.push([k.slice(-10), g.name, n, g.target]); } }
  const url = URL.createObjectURL(new Blob(["\ufeff" + rows.map(r => r.map(q).join(",")).join("\r\n")], { type: "text/csv" }));
  h("a", { href: url, download: `daylog-${today()}.csv` }).click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- shell ---------- */
const dlg = $("#dlg");
function render() {
  if (!store || !S.set) return;
  const k = document.activeElement?.dataset?.k, left = $("#wrap")?.scrollLeft; $("#tip").hidden = true;
  $("#app").replaceChildren(
    ...(isDemo ? [h("div", { class: "notice" }, "Demo with made-up ticks. Nothing you do here is saved.")] : []),
    h("header", { class: "bar" }, h("span", { class: "logo hand" }, "Daylog"), h("nav", { "aria-label": "Main" }, [["tracker", "Tracker"], ["analysis", "Analysis"], ["settings", "Settings"]].map(([v, l]) => h("button", { "data-k": "v" + v, "aria-current": S.view === v ? "page" : null, onclick: () => { S.view = v; scrollToDay = true; render(); scrollTo(0, 0); } }, l)))),
    h("main", {}, views[S.view]()));
  const w = $("#wrap");
  if (w) { if (scrollToDay) { const c = w.querySelectorAll("thead th")[+S.day.slice(8)]; w.scrollLeft = c ? c.offsetLeft - w.clientWidth * .65 : 0; scrollToDay = false; } else w.scrollLeft = left || 0; }
  if (k && !dlg.open) document.querySelector(`[data-k="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
}
async function enter(s, demo) {
  store = s; isDemo = demo; S.view = "tracker"; S.day = today(); S.month = S.day.slice(0, 7); S.set = null; scrollToDay = true;
  $("#app").replaceChildren(h("p", { class: "boot" }, "Opening your tracker…"));
  try { await reload(); render(); }
  catch (e) {
    console.error(e); store = null; const missing = e.code === "PGRST205" || e.code === "42P01";
    $("#app").replaceChildren(h("div", { class: "login" }, h("div", { class: "page" }, h("h1", {}, "Couldn’t open your tracker"), h("p", {}, missing ? "The database tables don’t exist yet. Run schema.sql in the Supabase SQL Editor, then try again." : "If your Supabase project is on the free plan, it may be paused. Open your Supabase dashboard, resume it, then try again."), h("p", {}, e.message), h("div", { class: "row" }, h("button", { class: "primary", onclick: () => enter(s, demo) }, "Try again"), h("button", { onclick: signOut }, "Sign out")))));
  }
}
async function signOut() {
  if (client && !isDemo) await client.auth.signOut({ scope: "local" });
  store = null; S.set = null; S.habits = []; S.marks.clear(); uid = null; login();
}
const backHere = () => /^https?:/.test(location.protocol) ? location.origin + location.pathname : undefined;
function login(problem, creating = false, typed = "") {
  const email = h("input", { type: "email", autocomplete: "username", required: true, value: typed });
  const pw = h("input", { type: "password", autocomplete: creating ? "new-password" : "current-password", minlength: creating ? 8 : null, required: true });
  const again = h("input", { type: "password", autocomplete: "new-password", required: true });
  const msg = h("p", { role: "status" }), say = (text, bad = true) => { msg.className = bad ? "err" : ""; msg.textContent = text; };
  const demo = h("button", { onclick: () => enter(demoStore(), true) }, "Try the demo");
  const signIn = async () => {
    const { error } = await client.auth.signInWithPassword({ email: email.value.trim(), password: pw.value });
    if (error) say(/invalid login/i.test(error.message) ? "That email and password don’t match." : /not confirmed/i.test(error.message) ? "Confirm your email first, using the link we sent you." : error.message);
    return !error;
  };
  const signUp = async () => {
    if (pw.value !== again.value) { say("The two passwords don’t match."); return false; }
    const { data, error } = await client.auth.signUp({ email: email.value.trim(), password: pw.value, options: { emailRedirectTo: backHere() } });
    if (error) {
      const c = error.code || "";
      say(c === "signup_disabled" || /not allowed/i.test(error.message) ? "New accounts are turned off for this site. Ask its owner."
        : c === "user_already_exists" || /already registered/i.test(error.message) ? "This email already has an account. Sign in instead."
        : c === "email_address_not_authorized" || /not authorized/i.test(error.message) ? "The site can’t send a confirmation email to this address yet. Ask its owner."
        : /rate limit/i.test(error.message) ? "Too many sign-up emails were sent. Try again in an hour." : error.message);
      return false;
    }
    if (data.session) return true; // signed in straight away; the tracker opens by itself
    say("Check your email for a link to confirm your account, then sign in. If you already have an account, just sign in.", false);
    return false;
  };
  const other = h("button", { type: "button", class: "link", onclick: () => login(null, !creating, email.value) }, creating ? "I already have an account" : "Create a new account");
  $("#app").replaceChildren(h("div", { class: "login" }, h("div", {}, h("span", { class: "logo hand" }, "Daylog"), h("h1", {}, creating ? "Create your account" : "Tick off your day")),
    client ? h("form", { class: "page", async onsubmit(ev) {
      ev.preventDefault(); const b = this.querySelector(".primary"); b.disabled = true; say("");
      let done = false; try { done = await (creating ? signUp() : signIn()); } catch (e) { say("Couldn’t reach the server. Check your connection and try again."); }
      if (!done) b.disabled = false;
    } }, h("label", {}, "Email", email), h("label", {}, creating ? "Password (8 characters or more)" : "Password", pw), creating && h("label", {}, "Type the password again", again), msg,
      h("button", { class: "primary" }, creating ? "Create account" : "Sign in"),
      h("div", { class: "row between" }, other, !creating && h("button", { type: "button", class: "link", async onclick() {
        if (!email.reportValidity()) return;
        const { error } = await client.auth.resetPasswordForEmail(email.value.trim(), { redirectTo: backHere() });
        if (error) say(error.message); else say("If that account exists, a reset link is on its way.", false);
      } }, "Forgot password?")))
      : h("div", { class: "page" }, h("h2", {}, "One step left: connect your database"), h("p", {}, problem || "Put your Supabase project URL and publishable key in config.js. The README lists each step.")),
    h("div", {}, h("p", { class: "muted" }, "Look around with made-up ticks first:"), demo)));
}
function newPassword() {
  const pw = h("input", { type: "password", autocomplete: "new-password", minlength: 8, required: true }), msg = h("p", { class: "err", role: "alert" });
  dlg.replaceChildren(h("form", { async onsubmit(ev) { ev.preventDefault(); const { error } = await client.auth.updateUser({ password: pw.value }); if (error) msg.textContent = error.message; else { dlg.close(); toast("Password changed."); } } },
    h("h2", { id: "dlg-title" }, "Choose a new password"), h("label", {}, "New password (8 characters or more)", pw), msg, h("button", { class: "primary" }, "Save password")));
  if (!dlg.open) dlg.showModal();
}

let uid = null;
// A used or expired email link comes back with the reason in the address
const back = new URLSearchParams(location.hash.slice(1));
let linkProblem = !back.get("error") ? "" : back.get("error_code") === "otp_expired" ? "That email link has expired or was already used. If you’ve confirmed your email, just sign in. To change your password, ask for a new link."
  : "That email link didn’t work: " + (back.get("error_description") || back.get("error"));
if (linkProblem) history.replaceState(null, "", location.pathname + location.search);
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
    if (linkProblem) { if (session) toast(linkProblem); else { const m = $(".login form [role=status]"); m.className = "err"; m.textContent = linkProblem; } linkProblem = ""; }
  }, 0));
}
let seen = today();
setInterval(() => { const t = today(); if (t === seen) return; if (S.day === seen) { S.day = t; S.month = t.slice(0, 7); scrollToDay = true; } seen = t; if (!document.activeElement?.matches("main input")) render(); }, 5000);
document.addEventListener("visibilitychange", async () => { // pick up changes made on another device
  if (document.hidden || !store || isDemo || queue.size || dlg.open || Date.now() - S.loadedAt < 60000 || document.activeElement?.matches("main input")) return;
  try { const before = S.loadedAt; await reload(); if (S.loadedAt !== before) render(); } catch (e) { console.error(e); }
});
})();
