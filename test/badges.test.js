import test from "node:test";
import assert from "node:assert/strict";
import { badges } from "../public/badges.js";
const R = { start: "2027-01-01", end: "2027-01-31", wagerWeeks: [["2027-01-04", "2027-01-10"]] };
const day = (points, x = {}) => ({ points, z2: 0, z3: 0, minutes: 0, lifting: 0, kinds: [], ...x });
const who = (id, days) => ({ id, days: Object.fromEntries(Object.entries(days).map(([d, v]) => ["2027-01-" + d.padStart(2, "0"), typeof v === "number" ? day(v) : v])), total: Object.values(days).reduce((s, v) => s + (v.points ?? v), 0) });
const get = (players, today, days) => { const b = badges(players, { ...R, today: "2027-01-" + today }, days); return (id, key) => b.get(id).find((x) => x.key === key); };

test("a streak starts at three days, survives until today is over, and counts days that scored nothing", () => {
  const p = [who("a", { "02": 10, "03": 0, "04": 10 }), who("b", { "03": 10, "04": 10 }), who("c", { "01": 5, "02": 5, "04": 5 })];
  assert.equal(get(p, "04")("a", "streak").n, 3);
  assert.equal(get(p, "05")("a", "streak").n, 3);
  assert.equal(get(p, "06")("a", "streak"), undefined);
  assert.equal(get(p, "04")("b", "streak"), undefined);
  assert.equal(get(p, "04")("c", "streak"), undefined);
});
test("places gained today show, places lost never do", () => {
  const p = [who("a", { 1: 100 }), who("b", { 1: 80 }), who("c", { 1: 50, 2: 60 }), who("d", { 1: 10, 2: 5 })];
  const g = get(p, "02");
  assert.equal(g("c", "up").n, 2);
  for (const id of ["a", "b", "d"]) assert.equal(g(id, "up"), undefined);
  assert.equal(get(p, "02", ["2027-01-02"])("c", "up"), undefined); // only on the month board
  const first = get([who("a", { 1: 100 }), who("b", { 1: 80 })], "01"); // everyone starts level, so nobody climbs on day one
  assert.ok(!first("a", "up") && !first("b", "up"));
});
test("titles go to the leader for the days on screen, and not when lots of people tie", () => {
  const p = [who("a", { 1: day(60, { z3: 30, minutes: 40 }) }), who("b", { 1: day(20, { z2: 20, minutes: 90 }), 2: day(80, { z3: 40, minutes: 45, kinds: ["run", "ski"] }) })];
  const month = get(p, "02"), one = get(p, "02", ["2027-01-01"]);
  assert.ok(month("b", "hard") && !month("a", "hard") && month("b", "variety"));
  assert.ok(one("a", "hard") && !one("b", "hard") && one("b", "easy") && !one("b", "variety"));
  assert.equal(month("b", "time").text, "Most time, 2h 15m");
  const tied = ["a", "b", "c", "d"].map((id) => who(id, { 1: day(20, { z3: 10 }) }));
  assert.equal(get(tied, "01")("a", "hard"), undefined);
});
test("last week's winner and a personal best", () => {
  const p = [who("a", { "05": 50, "06": 20, 12: 60 }), who("b", { "04": 90, 12: 20 })];
  const g = get(p, "12");
  assert.ok(g("b", "crown") && !g("a", "crown") && g("a", "best") && !g("b", "best"));
  assert.ok(!get(p, "10")("b", "crown"));
});
test("nothing before the start, and the arrow and daily badges stop after the end", () => {
  const p = [who("a", { 29: 10, 30: 10, 31: 50 }), who("b", { 29: 30 })];
  assert.equal(badges(p, { ...R, today: "2026-12-30" }).get("a").length, 0);
  const b = badges(p, { ...R, today: "2027-02-01" }).get("a").map((x) => x.key);
  assert.ok(b.includes("streak") && !b.includes("up") && !b.includes("best"));
});
test("beating your own last week counts for anyone, and needs a full week before it", () => {
  const p = [who("a", { "05": 200, 12: 50 }), who("b", { "05": 20, 11: 15, 12: 15 }), who("c", { 12: 90 })];
  const g = get(p, "12");
  assert.ok(g("b", "better") && !g("a", "better") && !g("c", "better"));
  assert.ok(!get([who("a", { "02": 5, "05": 90 })], "05")("a", "better")); // January 1 to 3 isn't a whole week
});
test("a heart for the most fires and a cap for the most caps, for the days on screen", () => {
  const p = [who("a", { 1: day(20, { fires: 5 }), 2: day(20, { caps: 1 }) }), who("b", { 1: day(20, { fires: 1, caps: 3 }), 2: day(20, { fires: 3 }) })];
  const g = get(p, "02"), today = get(p, "02", ["2027-01-02"]);
  assert.equal(g("a", "loved").text, "Most loved, 5 fires"); assert.equal(g("b", "capped").text, "Most capped, 3 caps");
  assert.ok(!g("b", "loved") && !g("a", "capped") && today("b", "loved") && today("a", "capped"));
  assert.ok(!get([who("a", { 1: 10 })], "01")("a", "capped"));
});
