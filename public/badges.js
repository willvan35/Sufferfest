// Little rewards next to people's names. They celebrate, and nothing here shows someone slipping. The cap is
// the one tease, and the group hands that out.
// Everything is worked out from the same days the leaderboard shows.
import { dateRange, el, fmt, plural } from "./common.js";

export const STREAK_FROM = 3;
const line = (d) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`;
export const ICONS = {
  streak: '<path fill-rule="evenodd" d="M13.2 1.6C13.6 5 19.6 8.2 19.6 14.6A7.6 7.6 0 0 1 4.4 14.6C4.4 11 6.5 9 7.3 6.8C8.8 7.7 9.5 9 9.7 10.4C11.9 8.2 13.2 5 13.2 1.6ZM12.1 12.4C11.8 14.2 9.3 15 9.3 17.3A2.8 2.8 0 0 0 14.9 17.3C14.9 15.3 13.3 14.3 12.1 12.4Z"/>',
  up: '<path d="M12 3.5 19.5 12H15v8.5H9V12H4.5z"/>',
  hard: '<path d="M13.8 1.8 4.8 13.8h5.7l-1.3 8.4 9.6-12.4h-6z"/>',
  easy: line("M2.5 9c3.2-4 6.3-4 9.5 0s6.3 4 9.5 0M2.5 16c3.2-4 6.3-4 9.5 0s6.3 4 9.5 0"),
  time: line("M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5V12l3 2.2"),
  bestday: '<path d="M1.5 20.5 9.5 5l4 7.2L16 9l6.5 11.5z"/>',
  lifting: '<path d="M1.5 9.5h2v5h-2zM4.5 6.5h3.5v11H4.5zM8.8 10.7h6.4v2.6H8.8zM16 6.5h3.5v11H16zM20.5 9.5h2v5h-2z"/>',
  variety: '<circle cx="7" cy="7" r="4"/><path d="M13.5 3h7.5v8h-7.5zM7 13l4.5 8h-9zM17.2 12.7l4.3 4.3-4.3 4.3-4.3-4.3z"/>',
  best: '<path d="M12 1.8 14.6 9.4 22.2 12l-7.6 2.6L12 22.2l-2.6-7.6L1.8 12l7.6-2.6z"/>',
  better: line("M2.5 17.5 9 11l4 4 8-8.5M15 6.5h6v6"),
  loved: '<path d="M12 21.2C5.6 16.2 2 12.6 2 8.3A5.3 5.3 0 0 1 7.3 3c1.9 0 3.6.9 4.7 2.5C13.1 3.9 14.8 3 16.7 3A5.3 5.3 0 0 1 22 8.3c0 4.3-3.6 7.9-10 12.9z"/>',
  capped: '<path d="M3 15.5a8.3 8.3 0 0 1 14.2-5.9c1.3 1.3 2.2 3 2.4 4.9 1.6.4 2.9 1.3 3.4 2.6.3.9-.4 1.6-1.3 1.4-5.6-1.3-11.6-1.3-17.2 0-.8.2-1.5-.4-1.5-1.2z"/>',
  crown: '<path d="M2.5 7 7.7 11 12 3.5 16.3 11l5.2-4-2 12.5h-15z"/>',
};
const sum = (list, f) => list.reduce((n, d) => n + (f(d) || 0), 0), top = (list, f) => list.reduce((n, d) => Math.max(n, f(d) || 0), 0);
const TITLES = {
  hard: [(l) => sum(l, (d) => d.z3), (n) => `Most hard minutes, ${fmt(n)}`],
  easy: [(l) => sum(l, (d) => d.z2), (n) => `Most moderate minutes, ${fmt(n)}`],
  time: [(l) => sum(l, (d) => d.minutes), (n) => `Most time, ${n >= 60 ? `${Math.floor(n / 60)}h ${n % 60}m` : `${n}m`}`],
  bestday: [(l) => top(l, (d) => d.points), (n) => `Biggest single day, ${plural(n, "point")}`],
  lifting: [(l) => sum(l, (d) => d.lifting), (n) => `Most lifting, ${plural(n, "minute")}`],
  variety: [(l) => { const k = new Set(l.flatMap((d) => d.kinds || [])).size; return k > 1 ? k : 0; }, (n) => `Most variety, ${n} different activities`],
  loved: [(l) => sum(l, (d) => d.fires), (n) => `Most loved, ${plural(n, "fire")}`],
  capped: [(l) => sum(l, (d) => d.caps), (n) => `Most capped, ${plural(n, "cap")}`],
};
const MOST_SHARED = 3; // a title half the group is tied for isn't one

/**
 * Player id -> their badges, as {key, n, text}. days: the dates being ranked, or null for the whole month,
 * so "most hard minutes" means this week when the board shows this week.
 */
export function badges(players, r, days = null) {
  const out = new Map(players.map((p) => [p.id, []])), give = (id, key, text, n) => out.get(id).push({ key, n, text });
  if (r.today < r.start) return out;
  const live = r.today <= r.end, last = live ? r.today : r.end, month = dateRange(r.start, last), pts = (p, d) => p.days[d]?.points || 0;

  for (const p of players) {
    // Today not being in yet doesn't break a streak. Any workout keeps it going, whatever it scored.
    let i = month.length - 1, n = 0;
    if (live && !p.days[month[i]]) i--;
    while (i >= 0 && p.days[month[i]]) { n++; i--; }
    if (n >= STREAK_FROM) give(p.id, "streak", `${n} days in a row`, n);
  }
  if (live && !days) {
    const place = (total) => (p) => 1 + players.filter((o) => total(o) > total(p)).length;
    const now = place((p) => p.total), before = place((p) => p.total - pts(p, r.today));
    for (const p of players) { const n = pts(p, r.today) ? before(p) - now(p) : 0; if (n > 0) give(p.id, "up", `Up ${plural(n, "place")} today`, n); }
  }
  const award = (key, score, text, floor = 0) => {
    const all = players.map((p) => [p.id, score(p)]), best = Math.max(0, ...all.map(([, n]) => n)), won = all.filter(([, n]) => n === best);
    if (best > floor && won.length <= MOST_SHARED) for (const [id] of won) give(id, key, text(best));
  };
  const week = (r.wagerWeeks || []).findLast(([, end]) => end < r.today);
  if (week && live) award("crown", (p) => sum(dateRange(...week), (d) => pts(p, d)), (n) => `Won last week, ${plural(n, "point")}`);
  // Against yourself, so anyone can earn it
  const back = (new Date(r.today + "T12:00:00Z").getUTCDay() + 6) % 7, monday = month.length - 1 - back;
  if (live && monday >= 7) for (const p of players) {
    const now = sum(month.slice(monday), (d) => pts(p, d)), then = sum(month.slice(monday - 7, monday), (d) => pts(p, d));
    if (then && now > then) give(p.id, "better", `Already beat last week, ${fmt(now)} to ${plural(then, "point")}`);
  }
  if (live) for (const p of players) {
    const t = pts(p, r.today), before = month.slice(0, -1).filter((d) => pts(p, d));
    if (before.length >= 2 && before.every((d) => pts(p, d) < t)) give(p.id, "best", `Best day yet, ${plural(t, "point")} today`);
  }
  for (const [key, [score, text]] of Object.entries(TITLES)) award(key, (p) => score((days || month).map((d) => p.days[d]).filter(Boolean)), text);
  return out;
}

const icon = (key) => { const t = document.createElement("template"); t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[key]}</svg>`; return t.content.firstChild; };
const mark = ({ key, n }) => (key === "streak" ? el("b", {}, n) : icon(key)); // a streak is just its number
/** One badge, beside a name. */
export const badge = (b) => el("span", { class: `badge b-${b.key}`, title: b.text, role: "img", "aria-label": b.text }, mark(b), b.key !== "streak" && b.n ? el("b", {}, b.n) : null);
/** What it means, as a line in a list: "Most hard minutes, 44" becomes a label and its number. */
export function meaning(b) {
  const words = b.key === "streak" ? b.text.slice(String(b.n).length + 1) : b.text, cut = words.lastIndexOf(", ");
  const label = cut < 0 ? words : words.slice(0, cut);
  return el("li", { class: `b-${b.key}` }, el("span", { class: "badge", "aria-hidden": b.key === "streak" ? null : "true" }, mark(b)),
    el("span", {}, label[0].toUpperCase() + label.slice(1)), cut >= 0 && el("span", { class: "num" }, words.slice(cut + 2)));
}
