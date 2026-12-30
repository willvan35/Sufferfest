import test from "node:test";
import assert from "node:assert/strict";
import { RULES } from "../src/rules.js";
import { scorePlayer } from "../src/scoring.js";
import { personalStats } from "../src/stats.js";

const me = { id: 1, name: "Me", hr_max: 190, hr_rest: 50 }; // zone 2 from 134, zone 3 from 148
const NOON = "T12:00:00-08:00";
let n = 0;
/** A workout from minutes at each bpm. */
const w = (date, hist, more = {}) => {
  const start_ts = Date.parse(date + (more.at || "T06:00:00-08:00")) / 1000, mins = more.mins ?? Object.values(hist).reduce((a, b) => a + b, 0);
  return { ext_id: "w" + n++, source: "rungap", kind: "run", local_date: date, start_ts, end_ts: start_ts + mins * 60, hist: JSON.stringify(Object.fromEntries(Object.entries(hist).map(([b, m]) => [b, m * 60]))), voided: null, ...more };
};
const lift = (date, mins, at = "T18:00:00-08:00") => w(date, { 100: mins }, { kind: "strength", at });
const rival = (id, name, days) => ({ id, name, days, total: Object.values(days).reduce((s, d) => s + d.points, 0) });
const every = (points, from, to) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [`2027-01-${String(from + i).padStart(2, "0")}`, { points }]));
const stats = (today, workouts, { others = [], bets = [], now = today + NOON } = {}) => {
  const scored = scorePlayer(me, workouts);
  return personalStats({ player: me, scored, players: [{ id: 1, name: "Me", total: scored.total, days: scored.days }, ...others], bets, today, now: Date.parse(now) });
};

test("room today: weekday, weekend, over the cap, and the last day", () => {
  assert.deepEqual(stats("2027-01-20", []).today, { points: 0, cap: 120, left: 120, hard: 120, most: 240 });
  assert.equal(stats("2027-01-23", []).today.most, 480);
  // 60 moderate and 20 lifting: 40 free, then hard minutes push out the 80 easier ones
  assert.deepEqual(stats("2027-01-20", [w("2027-01-20", { 140: 60 }), lift("2027-01-20", 20)]).today, { points: 80, cap: 120, left: 40, hard: 120, most: 160 });
  assert.equal(stats("2027-01-20", [w("2027-01-20", { 140: 150 })]).today.most, 120);
  assert.equal(stats("2027-01-20", [w("2027-01-20", { 160: 130 })]).today.most, 0);
  assert.equal(stats("2027-01-31", [], { now: "2027-01-31T16:00:00-08:00" }).today.most, 120);
});
test("what most says is what scoring would give", () => {
  const had = [w("2027-01-20", { 140: 70, 160: 15 }), lift("2027-01-20", 30)], t = stats("2027-01-20", had).today;
  const then = scorePlayer(me, [...had, w("2027-01-20", { 165: t.hard }, { at: "T20:00:00-08:00" })]);
  assert.equal(then.total, t.points + t.most);
});
test("activities: most points first, and the best rate needs half an hour", () => {
  const a = stats("2027-01-20", [w("2027-01-18", { 140: 60 }), w("2027-01-17", { 140: 60 }), w("2027-01-16", { 160: 40 }, { kind: "row" }),
    w("2027-01-15", { 160: 10 }, { kind: "hiit" }), lift("2027-01-14", 60), w("2027-01-13", { 100: 60 }, { kind: "walk" })]).activities;
  assert.deepEqual(a.list.map((x) => [x.kind, x.workouts, x.points, x.hourly]), [["run", 2, 120, 60], ["row", 1, 80, 120], ["strength", 1, 45, 45], ["hiit", 1, 20, 120]]);
  assert.equal(a.fastest, "row");
  // The cap lowers what a workout earned, not what the activity is worth an hour
  assert.deepEqual(stats("2027-01-20", [w("2027-01-18", { 160: 180 })]).activities.list[0], { kind: "run", workouts: 1, minutes: 180, points: 240, hourly: 120 });
});
test("heart rate bands meet at the cutoffs", () => {
  const h = stats("2027-01-20", [w("2027-01-18", { 100: 5, 128: 1, 129: 10, 133: 10, 142: 1, 143: 7, 147: 7, 148: 3 })]).heart;
  assert.equal(h.bands.reduce((s, b) => s + b.minutes, 0), 44);
  assert.deepEqual(h.bands.map((b) => b.from).filter((b) => b === 134 || b === 148), [134, 148]);
  for (const [i, b] of h.bands.entries()) if (i) assert.equal(h.bands[i - 1].to + 1, b.from);
});
test("a stray high reading doesn't stretch the chart", () => {
  const { bands } = stats("2027-01-20", [w("2027-01-18", { 150: 20, 238: 2 })]).heart;
  assert.ok(bands.length < 20);
  assert.equal(bands.at(-1).minutes, 2);
});
test("voided, duplicate, manual, silent and practice workouts stay out of the chart", () => {
  const s = stats("2027-01-20", [w("2027-01-18", { 160: 30 }), w("2027-01-18", { 150: 29 }), w("2027-01-17", { 160: 40 }, { voided: "no" }),
    w("2026-12-28", { 160: 40 }), w("2027-01-19", {}, { kind: "strength", mins: 30 }), w("2027-01-16", {}, { source: "manual", manual_z2: 5, manual_z3: 20, mins: 30 })]);
  assert.equal(s.heart.bands.reduce((a, b) => a + b.minutes, 0), 30);
  assert.deepEqual(s.heart.left, { silent: 1, manual: 1 });
  assert.equal(s.workouts, 3);
});
test("the chase: the nearest person each way", () => {
  const mine = Array.from({ length: 10 }, (_, i) => w(`2027-01-${String(10 + i).padStart(2, "0")}`, { 160: 20 })); // 40 a day
  const c = stats("2027-01-20", mine, { others: [rival(2, "Far", every(200, 1, 19)), rival(3, "Near", every(50, 10, 19)), rival(4, "Low", { ...every(1, 1, 12), ...every(50, 13, 19) }), rival(5, "Zero", {})] }).chase;
  assert.deepEqual([c.place, c.of, c.total, c.pace], [3, 5, 400, 40]);
  assert.equal(c.projected, 400 + 40 * 12);
  // Near ends on 500 + 50 × 12 = 1100, so 701 more over 12 days
  assert.deepEqual(c.above, { name: "Near", gap: 100, pace: 50, need: 59, reachable: true });
  assert.deepEqual([c.below.name, c.below.gap, c.below.gaining, c.below.passes], ["Low", 38, true, "2027-01-24"]);
});
test("the chase: out of reach, tied, first, last and alone", () => {
  const one = [w("2027-01-29", { 160: 20 })];
  assert.equal(stats("2027-01-30", one, { others: [rival(2, "Far", every(230, 1, 29))] }).chase.above.reachable, false);
  const tied = stats("2027-01-30", one, { others: [rival(2, "Same", { "2027-01-28": { points: 40 } })] }).chase;
  assert.deepEqual([tied.place, tied.above, tied.below.gap, tied.below.passes], [1, null, 0, null]);
  assert.equal(stats("2027-01-30", [], { others: [rival(2, "Up", every(5, 1, 9))] }).chase.below, null);
  const alone = stats("2027-01-30", one).chase;
  assert.deepEqual([alone.place, alone.above, alone.below], [1, null, null]);
});
test("pace waits for three finished days", () => {
  const others = [rival(2, "Up", every(90, 1, 2))];
  assert.deepEqual([stats("2027-01-03", [], { others }).chase.pace, stats("2027-01-03", [], { others }).chase.above.need], [null, undefined]);
  assert.equal(stats("2027-01-04", [], { others }).chase.above.pace, 60);
});
test("before the start and after closing", () => {
  assert.deepEqual(stats("2026-12-31", [w("2026-12-28", { 160: 40 })]), { state: "before" });
  const over = stats("2027-01-31", [w("2027-01-18", { 160: 40 })], { now: RULES.closesAt });
  assert.deepEqual([over.state, over.today, over.chase, over.records.weeks.some((x) => x.now)], ["over", undefined, undefined, false]);
});
test("records add up", () => {
  const bet = (from_id, to_id, winner, amount, to_amount) => ({ from_id, to_id, from_name: "a", to_name: "b", winner, amount, to_amount });
  const r = stats("2027-01-12", [w("2027-01-02", { 160: 20 }), w("2027-01-05", { 160: 50 }), w("2027-01-06", { 140: 60 }), w("2027-01-07", { 140: 5 })],
    { bets: [bet(1, 2, 1, 5, 9), bet(2, 1, 1, 5, 4), bet(1, 3, 0, 1, 1), bet(2, 3, 1, 100, 100)] }).records;
  assert.deepEqual(r.weeks.map((x) => [x.start, x.points, x.active, x.now]), [["2027-01-01", 40, 1, false], ["2027-01-04", 165, 2, false], ["2027-01-11", 0, 0, true]]);
  assert.deepEqual([r.best, r.longest, r.streak, r.active], [{ date: "2027-01-05", points: 100 }, 60, 2, 3]);
  assert.deepEqual(r.wagers, { won: 1, lost: 1, tied: 1, net: 5 });
});
