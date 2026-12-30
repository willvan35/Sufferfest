import { $, live, avatar, capFor, closeTime, dateRange, daysBetween, el, fmt, isOver, niceDate, plural, zoneText } from "./common.js";
import { badge, badges } from "./badges.js";

let data, open = null, view = "month";

/** The days being ranked. Weeks run Monday to Sunday, and only days inside the contest count. */
function windowDays(r) {
  if (view === "today") return [r.today];
  if (view === "week") {
    const back = (new Date(r.today + "T12:00:00Z").getUTCDay() + 6) % 7;
    return dateRange(r.start, r.today).slice(-(back + 1));
  }
  return null;
}
for (const b of document.querySelectorAll("[data-view]")) b.onclick = () => { view = b.dataset.view; drawBoard(); };

function level(points) { return points >= 180 ? 4 : points >= 100 ? 3 : points >= 45 ? 2 : points > 0 ? 1 : 0; }

function when(r) {
  if (r.today < r.start) { const n = daysBetween(r.today, r.start); return n === 1 ? "Starts tomorrow" : `Starts in ${n} days`; }
  if (isOver(r)) return "Finished";
  if (r.today === r.end) return `Last day. Closes at ${closeTime(r)} Pacific`;
  return `Day ${daysBetween(r.start, r.today) + 1} of ${daysBetween(r.start, r.end) + 1}`;
}
function ago(ts) {
  if (!ts) return "";
  const m = Math.max(0, Math.round((Date.now() / 1000 - ts) / 60));
  return "Updated " + (m < 2 ? "just now" : m < 60 ? `${m} minutes ago` : m < 2880 ? plural(Math.round(m / 60), "hour") + " ago" : plural(Math.round(m / 1440), "day") + " ago");
}

function detail(p, r, earned) {
  const parts = [`${fmt(p.z3)} min hard`, `${fmt(p.z2)} moderate`];
  if (p.easy) parts.push(`${fmt(p.easy)} easy (Strength & Control)`);
  if (p.bonus) parts.push(`${plural(p.bonus, "point")} from fires`);
  if (p.penalty) parts.push(`−${plural(p.penalty, "point")} from cap penalties`);
  return el("div", { class: "detail", id: "d" + p.id },
    p.goal && el("p", { class: "goal" }, el("span", { class: "quiet" }, "January goal"), p.goal),
    earned.length > 0 && el("div", { class: "earned" }, earned.map((b) => badge(b, true))),
    el("p", {}, parts.join(", ")),
    el("p", { class: "quiet" }, `${zoneText(p.thresholds.zone2, p.thresholds.zone3)} ${ago(p.updated)}`));
}

function drawBoard() {
  const { rules: r } = data, dates = dateRange(r.start, r.end);
  const live = r.today >= r.start && r.today <= r.end;
  if (!live) view = "month";
  $("#views").hidden = !live || !data.players.length;
  for (const b of document.querySelectorAll("[data-view]")) b.setAttribute("aria-pressed", String(b.dataset.view === view));
  const days = windowDays(r);
  const players = data.players.map((p) => ({ ...p, total: days ? days.reduce((s, d) => s + (p.days[d]?.points || 0), 0) : p.total }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const earned = badges(data.players, r, days);
  const list = $("#board");
  const hadFocus = document.activeElement?.dataset?.id;
  list.classList.toggle("unranked", !players.some((p) => p.total)); // no numbers yet, so no gap for them
  let last = null, place = 0;
  // Your total in this view, so everyone above you can show how far ahead they are. null for the organizer.
  // At 0 the gap would just repeat their score, so it isn't shown.
  const myTotal = players.find((p) => p.id === data.me)?.total ?? null;
  list.replaceChildren(...players.map((p, i) => {
    if (p.total !== last) { place = i + 1; last = p.total; }
    const t = p.days[r.today]?.points;
    const strip = el("span", { class: "strip", style: `--days:${dates.length}`, "aria-hidden": "true" }, dates.map((d) => {
      const pts = p.days[d]?.points || 0;
      const manual = p.days[d]?.manual;
      return el("i", { class: [manual && "hand", d > r.today ? "future" : pts ? "l" + level(pts) : "", new Date(d + "T12:00:00Z").getUTCDay() === 1 && "mon"].filter(Boolean).join(" ") || null, title: d > r.today ? null : `${niceDate(d)}: ${plural(pts, "point")}${manual ? ", includes a manual entry" : ""}` });
    }));
    const isOpen = open === p.id;
    const sub = [t && view !== "today" && `+${t} today`, p.manualCount && `${p.manualCount} manual`].filter(Boolean).join(", ");
    return el("li", { class: p.id === data.me ? "mine" : null },
      el("button", { class: "row", "data-id": p.id, "aria-expanded": String(isOpen), "aria-controls": "d" + p.id, onclick: () => { open = isOpen ? null : p.id; drawBoard(); } },
        el("span", { class: "rank num" }, p.total ? place : ""),
        avatar(p),
        el("span", { class: "name" }, p.name),
        el("span", { class: "total" },
          myTotal > 0 && p.total > myTotal && el("small", { class: "ahead", title: `${plural(p.total - myTotal, "point")} ahead of you` }, `+${fmt(p.total - myTotal)}`),
          fmt(p.total)),
        (sub || earned.get(p.id).length > 0) && el("span", { class: "under" }, el("small", {}, sub), el("span", { class: "badges" }, earned.get(p.id).map((b) => badge(b)))), strip),
      isOpen && detail(p, r, earned.get(p.id)));
  }));
  if (!players.length) list.append(el("li", {}, el("p", {}, "Nobody here yet.")));
  if (hadFocus) $(`[data-id="${hadFocus}"]`)?.focus();
}

async function load() {
  try {
    await live("board", (d) => {
      data = d;
      const r = data.rules;
      $("#problem").hidden = true;
      $("#when").textContent = `${when(r)}${r.today >= r.start && r.today <= r.end && !isOver(r) ? `. Today’s cap is ${capFor(r.today, r) / 60} hours` : ""}`;
      drawBoard();
    });
    if (data.catchingUp) setTimeout(load, 700);
  } catch (e) {
    $("#problem").textContent = e.message; $("#problem").hidden = false;
    if (!data) $("#when").textContent = "";
  }
}
document.addEventListener("visibilitychange", () => !document.hidden && load());
setInterval(() => !document.hidden && load(), 60000);
load();
