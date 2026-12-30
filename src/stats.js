// One player's own numbers, for their My stats page. Heart rate totals leave the server only through here.
import { measure, plusDays, ranking } from "./bets.js";
import { RULES } from "./rules.js";
import { isWeekend } from "./scoring.js";

const RATE_FROM = 30; // minutes of an activity before its points an hour mean anything
const PACE_DAYS = 7, PACE_FROM = 3; // pace looks back a week, and waits for three finished days
const daysFrom = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);
const histOf = (w) => (typeof w.hist === "string" ? JSON.parse(w.hist) : w.hist || {});
const capOf = (date, rules) => (isWeekend(date, rules) ? rules.capMinutes.weekend : rules.capMinutes.weekday);

/**
 * @param scored   scorePlayer's answer for this player's workouts
 * @param players  everyone on the board, as {id, name, total, days}
 * @param bets     finished wagers
 */
export function personalStats({ player, scored, players, bets, today, now, rules = RULES }) {
  if (today < rules.start) return { state: "before" };
  const live = today <= rules.end && now < Date.parse(rules.closesAt);
  const counted = scored.workouts.filter((w) => !w.voided && !w.duplicate && w.local_date >= rules.start && w.local_date <= rules.end);
  return {
    state: live ? "live" : "over",
    ...(live && chase({ player, scored, players, today, now, rules })),
    workouts: counted.length,
    heart: heart(scored, counted),
    activities: activities(counted),
    records: records({ player, scored, bets, today, live, rules }),
  };
}

/** The most points still to be had today. Hard minutes push out easier ones once the cap is full. */
function room(day, date, now, rules) {
  const p = rules.pointsPerMinute, cap = capOf(date, rules), { z2 = 0, z3 = 0, easy = 0, points = 0 } = day || {};
  const left = cap - z2 - z3 - easy;
  // A workout counts for the day it started, so only the closing time cuts a day short
  const time = date === rules.end ? Math.max(0, Math.floor((Date.parse(rules.closesAt) - now) / 60000)) : Infinity;
  const hard = Math.min(cap - z3, time);
  return { points, cap, left, hard, most: hard * p.zone3 - Math.max(0, hard - left) * p.zone2 };
}

function chase({ player, scored, players, today, now, rules }) {
  const after = daysFrom(today, rules.end), finished = daysFrom(rules.start, today);
  const back = Math.min(PACE_DAYS, finished);
  const pace = (days) => finished < PACE_FROM ? null
    : Array.from({ length: back }, (_, i) => days[plusDays(today, -1 - i)]?.points || 0).reduce((a, b) => a + b, 0) / back;
  // Where someone ends up at their pace. Today only adds whatever it is still short of it.
  const projected = (total, days, per) => total + Math.max(0, per - (days[today]?.points || 0)) + per * after;

  const { total, days } = scored, day = room(days[today], today, now, rules), mine = pace(days);
  const others = players.filter((p) => p.id !== player.id).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const up = others.findLast((p) => p.total > total), down = others.find((p) => p.total <= total);

  let above = null, below = null;
  if (up) {
    const theirs = pace(up.days);
    above = { name: up.name, gap: up.total - total, pace: theirs };
    if (theirs != null) {
      const short = Math.floor(projected(up.total, up.days, theirs)) + 1 - total;
      let most = day.most;
      for (let i = 1; i <= after; i++) most += capOf(plusDays(today, i), rules) * rules.pointsPerMinute.zone3;
      above.need = Math.max(1, Math.ceil(short / (after + 1)));
      above.reachable = short <= most;
    }
  }
  if (down) {
    const theirs = pace(down.days), gap = total - down.total;
    below = { name: down.name, gap, pace: theirs, gaining: theirs != null && theirs > mine, passes: null };
    if (below.gaining && gap > 0) {
      const date = plusDays(today, Math.floor(gap / (theirs - mine)) + 1);
      if (date <= rules.end) below.passes = date;
    }
  }
  return {
    today: day,
    chase: { place: 1 + others.filter((p) => p.total > total).length, of: players.length, total, pace: mine, above, below,
      projected: mine == null ? null : Math.round(projected(total, days, mine)) },
  };
}

/** Bands of about 5 bpm whose edges land on this player's own cutoffs. Both ends gather up the stragglers. */
function edges({ zone2, zone3 }, top) {
  const n = Math.max(1, Math.round((zone3 - zone2) / 5)), out = [];
  for (let i = 4; i > 0; i--) out.push(zone2 - i * 5);
  for (let i = 0; i < n; i++) out.push(Math.round(zone2 + (i * (zone3 - zone2)) / n));
  for (let b = zone3; b <= Math.max(zone3, Math.min(top, zone3 + 45)); b += 5) out.push(b);
  return out;
}

function heart(scored, counted) {
  const thr = scored.thresholds, sum = {};
  const measured = counted.filter((w) => w.source !== "manual");
  for (const w of measured) for (const [bpm, secs] of Object.entries(histOf(w))) sum[bpm] = (sum[bpm] || 0) + secs;
  const all = Object.entries(sum).map(([bpm, secs]) => [+bpm, secs]);
  const minutes = (from, to) => Math.round(all.reduce((s, [b, secs]) => s + (b >= from && b < to ? secs : 0), 0) / 60);
  const starts = edges(thr, Math.max(0, ...all.map(([b]) => b)));
  const bands = !all.length ? [] : [[null, starts[0]], ...starts.map((b, i) => [b, starts[i + 1] ?? null])].map(([from, to]) => ({
    from, to: to && to - 1, minutes: minutes(from ?? 0, to ?? Infinity),
    zone: (from ?? 0) >= thr.zone3 ? "hard" : (from ?? 0) >= thr.zone2 ? "moderate" : "easy",
  }));

  return { thresholds: thr, bands,
    left: { silent: measured.filter((w) => !Object.keys(histOf(w)).length).length, manual: counted.length - measured.length } };
}

/** What each kind of activity has earned, best first. An hour's worth is before the daily cap, so a big day doesn't hide it. */
function activities(counted) {
  const list = [...Map.groupBy(counted, (w) => w.kind)].map(([kind, ws]) => {
    const sum = (f) => ws.reduce((s, w) => s + f(w), 0), minutes = sum((w) => w.minutes);
    return { kind, workouts: ws.length, minutes, points: sum((w) => w.points), hourly: minutes ? Math.round((sum((w) => w.worth) / minutes) * 60) : 0 };
  }).filter((a) => a.points > 0).sort((a, b) => b.points - a.points || b.hourly - a.hourly);
  const fastest = list.filter((a) => a.minutes >= RATE_FROM).sort((a, b) => b.hourly - a.hourly)[0];
  return { list, fastest: fastest?.kind ?? null };
}

function records({ player, scored, bets, today, live, rules }) {
  const { days } = scored, of = (metric, a = rules.start, b = rules.end) => measure(days, metric, a, b);
  const first = plusDays(rules.wagerWeeks[0][0], -1);
  const weeks = [...(first >= rules.start ? [[rules.start, first]] : []), ...rules.wagerWeeks].filter(([a]) => a <= today)
    .map(([start, end]) => ({ start, end, now: live && today <= end, points: of("points", start, end), active: of("active", start, end), hard: of("hard", start, end) }));
  const best = Object.entries(days).filter(([, d]) => d.points > 0).sort(([a, x], [b, y]) => y.points - x.points || (a < b ? -1 : 1))[0];
  const mine = bets.filter((b) => b.from_id === player.id || b.to_id === player.id), row = ranking(mine).find((r) => r.id === player.id);
  return {
    weeks, best: best ? { date: best[0], points: best[1].points } : null,
    longest: of("longest"), streak: of("streak"), active: of("active"), hard: scored.z3, moderate: scored.z2, easy: scored.easy,
    wagers: row ? { won: row.won, lost: row.lost, tied: mine.length - row.won - row.lost, net: row.net } : null,
  };
}
