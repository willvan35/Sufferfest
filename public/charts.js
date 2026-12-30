import { $, live, dateRange, el, fmt, HARD, MODERATE, niceDate } from "./common.js";

let data;
const NS = "http://www.w3.org/2000/svg";
const svg = (t, a = {}, text) => { const n = document.createElementNS(NS, t); for (const k in a) n.setAttribute(k, a[k]); if (text != null) n.textContent = text; return n; };
const niceStep = (max) => [1, 2, 5, 10, 25, 50, 100, 200, 250, 500, 1000, 2000].find((s) => max / s <= 5) || 5000;
/** Highlighted: you, else the first in the list (for the organizer, or before you score). Nobody, if you're only missing from this chart. */
const highlight = (players) => players.find((p) => p.id === data.me) || (data.players.some((p) => p.id === data.me && p.total > 0) ? null : players[0]);

/**
 * One line per person, by day.
 * @param series  [{p, v}], best first, with a value for each date, or null for a day with nothing to show
 * @param from    the value at the top of the chart, and to: the one at the bottom
 */
function drawLines(box, { dates, series, from, to, ticks, height, label }) {
  const me = highlight(series.map((q) => q.p)), dir = Math.sign(to - from);
  const W = box.clientWidth, H = height ?? Math.min(340, Math.max(240, W * 0.55)), top = 12, bottom = 26, left = 40;
  const level = (v) => series.filter((q) => q.v.at(-1) === v.at(-1)).length - 1; // how many others end on the same spot
  const right = Math.min(120, 16 + Math.max(...series.map(({ p }) => Math.min(p.name.length, 14))) * 7.2) + (series.some((q) => level(q.v)) ? 18 : 0);
  const x = (i) => left + (i / Math.max(1, dates.length - 1)) * (W - left - right), y = (v) => top + ((v - from) / (to - from)) * (H - top - bottom);
  const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": label });
  for (const v of ticks) s.append(svg("line", { x1: left, x2: W - right, y1: y(v), y2: y(v), class: v ? "grid" : "axis" }), svg("text", { x: left - 6, y: y(v) + 4, "text-anchor": "end" }, fmt(v)));
  const every = Math.ceil(dates.length / Math.max(2, Math.floor((W - left - right) / 60)));
  dates.forEach((d, i) => i % every === 0 && s.append(svg("text", { x: x(i), y: H - 6, "text-anchor": i ? "middle" : "start" }, niceDate(d, { month: "short", day: "numeric" }))));
  for (const { p, v } of [...series].sort((a, b) => (a.p === me) - (b.p === me))) {
    const points = v.flatMap((n, i) => (n == null ? [] : [`${x(i).toFixed(1)} ${y(n).toFixed(1)}`]));
    s.append(svg("path", { d: `M${points.join("L")}${points.length === 1 ? "h0" : ""}`, class: p === me ? "on" : "" })); // h0: a single day shows as a dot
  }
  // Name line ends, highlighted person first, skipping any that would collide
  const used = [];
  for (const { p, v } of [...series].sort((a, b) => (b.p === me) - (a.p === me))) {
    const at = y(v.at(-1));
    if (used.some((u) => Math.abs(u - at) < 14)) continue;
    used.push(at);
    s.append(svg("text", { x: W - right + 7, y: at + 4, class: p === me ? "who" : "" }, (p.name.length > 14 ? p.name.slice(0, 13) + "…" : p.name) + (level(v) ? ` +${level(v)}` : "")));
  }
  const rule = svg("line", { y1: top, y2: H - bottom, class: "cursor", visibility: "hidden" });
  s.append(rule);
  const tip = el("div", { class: "tip", hidden: true });
  const move = (e) => {
    const px = e.clientX - box.getBoundingClientRect().left;
    const i = Math.max(0, Math.min(dates.length - 1, Math.round(((px - left) / (W - left - right)) * (dates.length - 1))));
    rule.setAttribute("x1", x(i)); rule.setAttribute("x2", x(i)); rule.setAttribute("visibility", "visible");
    const rows = series.filter((q) => q.v[i] != null).sort((a, b) => (a.v[i] - b.v[i]) * dir), mine = rows.find((q) => q.p === me);
    let top8 = rows.slice(0, 8); if (mine && !top8.includes(mine)) top8 = [...rows.slice(0, 7), mine];
    tip.replaceChildren(niceDate(dates[i]), ...top8.map((q) => el("div", { class: q.p === me ? "on" : null }, el("span", {}, q.p.name), el("span", { class: "num" }, fmt(q.v[i])))));
    tip.hidden = false;
    tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, x(i) > W / 2 ? x(i) - tip.offsetWidth - 10 : x(i) + 10)) + "px";
  };
  const leave = () => { tip.hidden = true; rule.setAttribute("visibility", "hidden"); };
  s.addEventListener("pointermove", move); s.addEventListener("pointerdown", move); s.addEventListener("pointerleave", leave);
  box.replaceChildren(s, tip);
}

/** Everyone who has scored, best first, with their running total for each date. */
const running = (dates, points) => data.players
  .map((p) => { let s = 0; return { p, v: dates.map((d) => (s += (p.days[d] && points(p.days[d])) || 0)) }; })
  .filter((q) => q.v.at(-1) > 0).sort((a, b) => b.v.at(-1) - a.v.at(-1));

/** The activities anyone has scored with, most points first. Keeps the choice through a refresh. */
function fillKinds(dates) {
  const sum = {}, pick = $("#kind"), was = pick.value;
  for (const p of data.players) for (const d of dates) for (const [k, n] of Object.entries(p.days[d]?.by || {})) sum[k] = (sum[k] || 0) + n;
  const kinds = Object.keys(sum).sort((a, b) => sum[b] - sum[a]), key = kinds.join();
  if (pick.dataset.key === key) return; // nothing new, so an open list stays open
  pick.dataset.key = key;
  pick.replaceChildren(el("option", { value: "" }, "All activities"), ...kinds.map((k) => el("option", { value: k }, data.rules.kinds[k])));
  pick.value = kinds.includes(was) ? was : "";
}

function drawRace(dates) {
  const kind = $("#kind").value, series = running(dates, (d) => (kind ? d.by?.[kind] : d.points));
  const max = series[0].v.at(-1), step = niceStep(max), yMax = Math.ceil(max / step) * step;
  $("#racenote").textContent = `${kind ? data.rules.kinds[kind] + " points" : "Total points"} by day, after the daily cap.`;
  drawLines($("#race"), { dates, series, from: yMax, to: 0, ticks: Array.from({ length: yMax / step + 1 }, (_, i) => i * step),
    label: `${kind ? data.rules.kinds[kind] + " points" : "Total points"} by day. ${series.map((q) => `${q.p.name}: ${fmt(q.v.at(-1))}`).join(", ")}.` });
}

function drawVersus(dates, all) {
  $("#versus").hidden = all.length < 2;
  if (all.length < 2) return;
  // Level totals share a place. Nobody has one until they score.
  const place = all.map(({ p, v }) => ({ p, v: v.map((n, i) => (n ? 1 + all.filter((q) => q.v[i] > n).length : null)) }));
  const n = all.length, skip = Math.ceil(n / 12);
  drawLines($("#place"), { dates, series: place, from: 1, to: n, ticks: Array.from({ length: n }, (_, i) => i + 1).filter((v) => (v - 1) % skip === 0),
    height: Math.min(460, Math.max(180, 38 + (n - 1) * 28)), label: `Place by day. Now: ${place.map((q) => `${q.p.name} ${q.v.at(-1)}`).join(", ")}.` });
}

const COLORS = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef"]; // told apart by colorblind readers too, in this order
const REST = "#6b7789"; // every activity past those
let split = "zones"; // or "kinds"

/** What the bars are cut into: {name, color, of: a person's points from it}, in the order they're drawn. */
function partsOf(players) {
  if (split === "zones") {
    const rate = data.rules.pointsPerMinute, part = (name, color, minutes, per) => ({ name, color, of: (p) => minutes(p) * per, sum: (p) => `${fmt(minutes(p))} min × ${per} = ` });
    return [part(HARD, "var(--e4)", (p) => p.z3, rate.zone3), part(MODERATE, "var(--e3)", (p) => p.z2, rate.zone2), part("Easy (Strength & Control)", "var(--e2)", (p) => p.easy, rate.easy)];
  }
  const from = (p, k) => Object.values(p.days).reduce((s, d) => s + (d.by?.[k] || 0), 0), group = (k) => players.reduce((s, p) => s + from(p, k), 0);
  return Object.entries(data.rules.kinds).map(([k, name]) => ({ name, of: (p) => from(p, k), all: group(k) }))
    .filter((k) => k.all).sort((a, b) => b.all - a.all).map((k, i) => ({ ...k, color: COLORS[i] ?? REST }));
}

/** Each person's total, split by zone or by activity. Either way the parts add up to their points on the leaderboard, once fires are added to the zones and cap penalties come off. */
function drawMix(players) {
  const box = $("#mix"), me = highlight(players), max = players[0].total, parts = partsOf(players), zones = split === "zones", docked = players.some((p) => p.penalty), fired = players.some((p) => p.bonus);
  const dot = (color) => { const i = el("i"); i.style.background = color; return i; };
  const tip = el("div", { class: "tip zones", hidden: true });
  const named = parts.filter((k) => k.color !== REST), rest = parts.length - named.length;
  $("#mixkey").replaceChildren(...named.map((k) => el("span", {}, dot(k.color), k.name)), ...(rest ? [el("span", {}, dot(REST), rest > 1 ? "Everything else" : parts.at(-1).name)] : []));
  const rows = players.map((p) => ({ p, has: parts.map((k) => ({ ...k, points: k.of(p) })).filter((k) => k.points > 0) }));
  box.replaceChildren(...rows.map(({ p, has }) => {
    const bar = el("div", { class: "bar", "aria-hidden": "true" }, has.map((k) => { const i = dot(k.color); i.style.flexGrow = k.points; return i; }));
    bar.style.width = (p.total / max) * 100 + "%";
    const row = el("div", { class: p === me ? "mix on" : "mix" }, el("div", {}, el("span", {}, p.name), el("span", { class: "num" }, fmt(p.total))), bar);
    const show = () => {
      tip.replaceChildren(p.name, ...has.toSorted((a, b) => (zones ? 0 : b.points - a.points)).map((k) => el("div", {}, el("span", {}, dot(k.color), k.name),
        el("span", { class: "num" }, zones && k.sum(p), el("b", {}, fmt(k.points))))),
        ...(zones && p.bonus ? [el("div", {}, el("span", {}, "🔥 Fires"), el("span", { class: "num" }, el("b", {}, fmt(p.bonus))))] : []),
        ...(zones && p.penalty ? [el("div", {}, el("span", {}, "🧢 Cap penalties"), el("span", { class: "num" }, el("b", {}, `−${fmt(p.penalty)}`)))] : []));
      tip.hidden = false;
      tip.style.left = Math.max(0, (box.clientWidth - tip.offsetWidth) / 2) + "px";
      tip.style.top = row.offsetTop + row.offsetHeight + "px";
    };
    row.addEventListener("pointerenter", show); row.addEventListener("pointerdown", show); row.addEventListener("pointerleave", () => { tip.hidden = true; });
    return row;
  }), tip);
  // Zones fit side by side. There can be too many activities for that, so each gets a row.
  const table = (heads, body) => el("table", {}, el("thead", {}, el("tr", {}, heads.map((h) => el("th", { scope: "col" }, h)))), el("tbody", {}, body));
  $("#mixtable").replaceChildren(zones
    ? table(["Player", "Hard", "Moderate", "Easy", ...(fired ? ["Fires"] : []), ...(docked ? ["Penalties"] : [])], players.map((p) => el("tr", {}, el("td", {}, p.name), parts.map((k) => el("td", {}, fmt(k.of(p)))), fired && el("td", {}, fmt(p.bonus || 0)), docked && el("td", {}, p.penalty ? `−${fmt(p.penalty)}` : "0"))))
    : table(["Player", "Activity", "Points"], rows.flatMap(({ p, has }) => has.map((k, i) => el("tr", {}, el("td", {}, i ? el("span", { class: "sr" }, p.name) : p.name), el("td", {}, k.name), el("td", {}, fmt(k.points)))))));
}

function draw() {
  const { rules: r } = data, dates = dateRange(r.start, r.end).filter((d) => d <= r.today);
  const all = running(dates, (d) => d.points), ready = all.length > 0 && dates.length > 1;
  $("#charts").hidden = !ready; $("#empty").hidden = ready;
  if (!ready) return;
  fillKinds(dates);
  drawRace(dates); drawVersus(dates, all); drawMix(all.map((q) => q.p));
}

async function load() {
  try {
    await live("board", (d) => { data = d; $("#problem").hidden = true; draw(); });
    if (data.catchingUp) setTimeout(load, 700);
  } catch (e) { $("#problem").textContent = e.message; $("#problem").hidden = false; }
}
$("#kind").addEventListener("change", () => data && draw());
for (const b of document.querySelectorAll("#split button")) b.addEventListener("click", () => {
  split = b.value;
  for (const o of document.querySelectorAll("#split button")) o.setAttribute("aria-pressed", o === b);
  if (data) draw();
});
addEventListener("resize", () => data && draw());
document.addEventListener("visibilitychange", () => !document.hidden && load());
setInterval(() => !document.hidden && load(), 60000);
load();
