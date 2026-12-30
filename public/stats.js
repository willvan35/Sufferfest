// Your own numbers. The server works them out from your login, and nobody else can ask for them.
import { $, live, closeTime, el, fmt, niceDate, plural } from "./common.js";

let data;
const NS = "http://www.w3.org/2000/svg";
const svg = (t, a = {}, text) => { const n = document.createElementNS(NS, t); for (const k in a) n.setAttribute(k, a[k]); if (text != null) n.textContent = text; return n; };
const short = (d) => niceDate(d, { month: "short", day: "numeric" });
const per = (n) => fmt(Math.round(n));
const num = (label, value, note) => el("div", {}, el("span", { class: "quiet" }, label), el("strong", { class: "num" }, value), note && el("span", { class: "quiet" }, note));
const tile = (what, value, ...lines) => el("li", {}, el("div", { class: "what" }, el("strong", {}, what), value != null && el("span", { class: "num" }, value)), lines.filter(Boolean).map((t) => el("p", { class: "dim" }, t)));

function drawToday() {
  const { rules: r, today: t, chase: c } = data, last = r.today === r.end;
  $("#room").replaceChildren(
    num("Points today", fmt(t.points)),
    num("Room under the cap", `${fmt(t.left)} min`, `of ${fmt(t.cap)}`),
    num("Most you can still add", fmt(t.most), t.most ? `with ${fmt(t.hard)} hard min` : null));
  $("#roomnote").textContent = [
    t.left <= 0 && t.most > 0 && "You’re at the cap, but hard minutes still replace easier ones.",
    last && `The contest closes at ${closeTime(r)} Pacific.`].filter(Boolean).join(" ");

  $("#pace").replaceChildren(...[
    num("Place", `${c.place} of ${c.of}`), num("Total", fmt(c.total)),
    c.pace != null && num("Your pace", `${per(c.pace)} a day`),
    c.projected != null && num("On pace for", fmt(c.projected), `by ${short(r.end)}`)].filter(Boolean));
  const { above: a, below: b } = c, rows = [], pace = (p) => p.pace != null && `Their pace is ${per(p.pace)} a day.`;
  if (a) rows.push(tile(`Behind ${a.name}`, plural(a.gap, "point"), pace(a),
    a.need != null && (!a.reachable ? "If they keep that up, the daily caps don’t leave enough points to pass them."
      : last ? `Add about ${plural(a.need, "point")} today to pass them, if they keep that up.`
      : `Add about ${plural(a.need, "point")} a day from now on to pass them by ${short(r.end)}, if they keep that up.`)));
  if (b) rows.push(tile(b.gap ? `Ahead of ${b.name}` : `Level with ${b.name}`, b.gap ? plural(b.gap, "point") : null, pace(b),
    b.pace != null && b.gap > 0 && (b.passes ? `They’re gaining, and would pass you around ${short(b.passes)}.` : b.gaining ? "They’re gaining, but not fast enough to pass you." : "They aren’t gaining on you.")));
  if (!a && !b) rows.push(tile("Nobody else is playing yet"));
  $("#rivals").replaceChildren(...rows);
  $("#pacenote").textContent = c.pace == null ? "Pace and projections start once three days are finished." : "Pace is the average of the last 7 finished days, or all of them early on. Rest days count.";
}

const range = (b) => (b.from == null ? `Below ${b.to + 1}` : b.to == null ? `${b.from}+` : b.from === b.to ? `${b.from}` : `${b.from} to ${b.to}`);
const ZONES = { easy: "Easy", moderate: "Moderate", hard: "Hard" };

function drawBars() {
  const { bands, thresholds: z } = data.heart, box = $("#bpm");
  $("#measured").hidden = !bands.length;
  if (!bands.length) return;
  const sum = (k) => bands.reduce((s, b) => s + (b.zone === k ? b.minutes : 0), 0);
  $("#zones").replaceChildren(...Object.entries({ easy: `below ${z.zone2}`, moderate: `${z.zone2} to ${z.zone3 - 1}`, hard: `${z.zone3}+` })
    .map(([k, bpm]) => el("span", {}, el("i", { class: k }), `${ZONES[k]}, ${bpm} bpm: ${fmt(sum(k))} min`)));
  $("#bpmtable").replaceChildren(el("table", {}, el("thead", {}, el("tr", {}, ["Heart rate", "Zone", "Minutes"].map((h) => el("th", { scope: "col" }, h)))),
    el("tbody", {}, bands.map((b) => el("tr", {}, el("td", {}, range(b)), el("td", {}, ZONES[b.zone]), el("td", {}, fmt(b.minutes)))))));

  const W = box.clientWidth, H = 230, top = 10, bottom = 40, left = 40, most = Math.max(1, ...bands.map((b) => b.minutes));
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((s) => most / s <= 4) || 2000, yMax = Math.ceil(most / step) * step;
  const slot = (W - left) / bands.length, wide = Math.min(24, slot - 2), y = (v) => H - bottom - (v / yMax) * (H - top - bottom);
  const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": "Minutes at each heart rate. The same numbers are in the table below." });
  for (let v = 0; v <= yMax; v += step) s.append(svg("line", { x1: left, x2: W, y1: y(v), y2: y(v), class: v ? "grid" : "axis" }), svg("text", { x: left - 6, y: y(v) + 4, "text-anchor": "end" }, fmt(v)));
  const tip = el("div", { class: "tip", hidden: true }), clear = () => { tip.hidden = true; for (const n of s.querySelectorAll("rect.on")) n.classList.remove("on"); };
  const every = Math.ceil(34 / slot), anchor = bands.findIndex((b) => b.zone === "hard"); // so the hard cutoff always has its label
  bands.forEach((b, i) => {
    const x0 = left + i * slot, x = x0 + (slot - wide) / 2, h = y(0) - y(b.minutes), c = Math.min(4, h, wide / 2);
    const hit = svg("rect", { x: x0, y: top, width: slot, height: H - top - bottom });
    if (h > 0) s.append(svg("path", { class: b.zone, d: `M${x} ${y(0)}v${c - h}q0 ${-c} ${c} ${-c}h${wide - 2 * c}q${c} 0 ${c} ${c}v${h - c}z` }));
    if (b.from != null && (i - anchor) % every === 0) s.append(svg("text", { x: x0 + slot / 2, y: H - bottom + 17, "text-anchor": "middle" }, b.from));
    const show = () => {
      clear(); hit.classList.add("on");
      tip.replaceChildren(`${range(b)} bpm`, el("div", { class: "on" }, el("span", {}, ZONES[b.zone]), el("span", { class: "num" }, `${fmt(b.minutes)} min`)));
      tip.hidden = false;
      tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, x0 > W / 2 ? x0 - tip.offsetWidth - 8 : x0 + slot + 8)) + "px";
    };
    hit.addEventListener("pointerenter", show); hit.addEventListener("pointerdown", show);
    s.append(hit);
  });
  s.append(svg("text", { x: left + (W - left) / 2, y: H - 4, "text-anchor": "middle" }, "Beats per minute"));
  s.addEventListener("pointerleave", clear);
  box.replaceChildren(s, tip);
}

function drawHeart() {
  const { heart: h } = data, { left } = h;
  drawBars();
  const out = [left.silent && plural(left.silent, "workout") + " with no heart rate", left.manual && (left.manual === 1 ? "1 manual entry" : `${fmt(left.manual)} manual entries`)].filter(Boolean).join(" and ");
  $("#leftout").textContent = [!h.bands.length && "No heart rate from a watch yet.", out && `Not included: ${out}.`].filter(Boolean).join(" ");
}

function drawActivity() {
  const { rules: r, activities: { list, fastest } } = data, name = (a) => r.kinds[a.kind], fast = list.find((a) => a.kind === fastest);
  $("#activity").hidden = !list.length;
  if (!list.length) return;
  $("#top").replaceChildren(...[
    num("Most points", name(list[0]), `${plural(list[0].points, "point")} from ${plural(list[0].workouts, "workout")}`),
    fast && num("Most points an hour", name(fast), `${plural(fast.hourly, "point")} an hour`)].filter(Boolean));
  $("#kinds").replaceChildren(el("table", {}, el("thead", {}, el("tr", {}, ["Activity", "Workouts", "Points", "An hour"].map((h) => el("th", { scope: "col" }, h)))),
    el("tbody", {}, list.map((a) => el("tr", {}, el("td", {}, name(a)), [a.workouts, a.points, a.hourly].map((v) => el("td", {}, fmt(v))))))));
}

function drawRecords() {
  const { records: k } = data, w = k.wagers;
  $("#weeks").replaceChildren(el("table", {}, el("thead", {}, el("tr", {}, ["Week", "Points", "Active days", "Hard min"].map((h) => el("th", { scope: "col" }, h)))),
    el("tbody", {}, k.weeks.map((x) => el("tr", { class: x.now ? "on" : null }, el("td", {}, `${short(x.start)} to ${+x.end.slice(8)}${x.now ? ", so far" : ""}`), [x.points, x.active, x.hard].map((v) => el("td", {}, fmt(v))))))));
  $("#best").replaceChildren(...[
    num("Best day", k.best ? fmt(k.best.points) : "0", k.best && short(k.best.date)),
    num("Longest workout", `${fmt(k.longest)} min`), num("Longest streak", plural(k.streak, "day")), num("Active days", fmt(k.active)),
    num("Hard minutes", fmt(k.hard)), num("Moderate minutes", fmt(k.moderate)), num("Easy minutes", fmt(k.easy), "That earned points"),
    w && num("Wagers", `${w.net > 0 ? "+" : w.net < 0 ? "−" : ""}${plural(Math.abs(w.net), "token")}`, `${w.won} won, ${w.lost} lost${w.tied ? `, ${w.tied} tied` : ""}`)].filter(Boolean));
}

function draw() {
  const { state, rules: r, workouts } = data, before = state === "before";
  $("#lead").textContent = "Only you can see this page. " + (before ? `Your stats start with the contest on ${niceDate(r.start, { month: "long", day: "numeric" })}.`
    : !workouts ? "Your heart rate and records show up after your first workout." : "");
  $("#app").hidden = false;
  $("#today").hidden = state !== "live"; $("#heart").hidden = $("#activity").hidden = $("#records").hidden = before || !workouts;
  if (state === "live") drawToday();
  if (!before && workouts) { drawHeart(); drawActivity(); drawRecords(); }
}

async function load() {
  try {
    await live("stats", (d) => { data = d; $("#problem").hidden = true; draw(); });
    if (data.catchingUp) setTimeout(load, 700);
  } catch (e) { $("#problem").textContent = e.message; $("#problem").hidden = false; }
}
addEventListener("resize", () => data?.workouts && drawBars());
document.addEventListener("visibilitychange", () => !document.hidden && load());
setInterval(() => !document.hidden && load(), 60000);
load();
