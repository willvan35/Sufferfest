import test from "node:test";
import assert from "node:assert/strict";
import { RULES } from "../src/rules.js";
import { asText, recap, weeks } from "../public/recap-data.js";
const day = (points, x = {}) => ({ points, z2: 0, z3: 0, minutes: 30, longest: 30, workouts: 1, lifting: 0, kinds: ["run"], ...x });
const who = (id, name, days, goal) => ({ id, name, goal, days: Object.fromEntries(Object.entries(days).map(([d, v]) => ["2027-01-" + d, typeof v === "number" ? day(v) : v])) });
const make = (players, today = "2027-01-11") => ({ players, rules: { ...RULES, today, kinds: { run: "Run", row: "Row" } } });
const w = (name, d, points) => ({ name, date: "2027-01-" + d, points, minutes: 60, type: "Run" });

test("weeks: the opening weekend, then the wager weeks", () =>
  assert.deepEqual(weeks(RULES).map((x) => [x.name, x.start.slice(8), x.end.slice(8)]), [["Opening weekend", "01", "03"], ["Week 1", "04", "10"], ["Week 2", "11", "17"], ["Week 3", "18", "24"], ["Week 4", "25", "31"]]));
test("ranks the week and the total as they stood when it ended", () => {
  const b = make([who(1, "Ann", { "01": 100, "05": 20, "12": 500 }), who(2, "Bo", { "01": 50, "05": 90 }), who(3, "Cy", { "02": 60, "06": 90 }), who(4, "Di", {})]);
  const x = recap(b, [w("Bo", "05", 90)], 1);
  assert.deepEqual(x.week.map((p) => [p.place, p.name, p.points]), [[1, "Bo", 90], [1, "Cy", 90], [3, "Ann", 20]]);
  assert.deepEqual(x.overall.map((p) => [p.place, p.name, p.points, p.up]), [[1, "Cy", 150, 1], [2, "Bo", 140, 1], [3, "Ann", 120, 0]]);
  assert.match(asText(x, "S"), /Bo and Cy won the week with 90 points/);
  assert.ok(!asText(x, "S").includes("Di"), "nobody is called out for a quiet week");
});
test("the streak can start before the week, but has to reach it", () => {
  const b = make([who(1, "Ann", { "02": 10, "03": 10, "04": 10, "05": 10 }), who(2, "Bo", { "01": 10, "02": 10, "03": 10, "08": 10, "09": 10 })]);
  const s = recap(b, [], 1).highlights.find((h) => h.key === "streak");
  assert.deepEqual([s.who[0].name, s.text], ["Ann", "4 days in a row"]);
});
test("everyone else who worked out gets a line that is true, compared fairly with a shorter week", () => {
  const star = who(1, "Star", { "05": day(200, { z3: 100, minutes: 300, longest: 300, kinds: ["run", "row"] }), "06": 200, "07": 200 });
  const lines = (days, prior = {}) => recap(make([star, who(2, "Lo", { ...prior, ...days })]), [w("Star", "05", 200)], 1).leveling[0].text;
  assert.equal(lines({ "05": 10 }), "First workout on the board, 10 points");
  assert.equal(lines({ "04": 10, "06": 10, "08": 10, "10": 10 }, { "01": 10 }), "Worked out 4 days, up from 1");
  assert.equal(lines({ "05": 40, "07": 40 }, { "01": 10 }), "Averaged 11 points a day, up from 3"); // 2 of 7 days is not more often than 1 of 3
  assert.equal(lines({ "05": day(5, { longest: 45 }) }, { "01": 30, "02": 30 }), "Longest workout yet, 45 min");
  assert.equal(lines({ "05": day(5, { kinds: ["row"] }) }, { "01": 30, "02": 30 }), "Tried something new: row");
  assert.equal(lines({ "05": 5 }, { "01": 30, "02": 30 }), "30 min of work in the bank");
});
test("goals take turns, and skip anyone who sat the week out", () => {
  const all = { "02": 10, "05": 10, "12": 10 }, p = [1, 2, 3, 4, 5].map((i) => who(i, "P" + i, i === 3 ? { "12": 10 } : all, "Goal " + i));
  const names = (i, skip) => recap(make(p, "2027-01-18"), [], i, skip).goals.map((g) => g.name);
  assert.deepEqual([names(0), names(1), names(2)], [["P1", "P2"], ["P4", "P5"], ["P3", "P1"]]);
  assert.notDeepEqual(names(0, 1), names(0));
});
test("an empty week and a one-person week don't break it", () => {
  assert.deepEqual(recap(make([who(1, "Ann", {})]), [], 1).week, []);
  assert.match(asText(recap(make([who(1, "Ann", { "05": 1 })]), [w("Ann", "05", 1)], 1), "S"), /1 person, 1 workout/);
});
test("a streak a lot of people share still shows, and the opening weekend has one ranking", () => {
  const b = make([1, 2, 3, 4, 5].map((i) => who(i, "P" + i, { "01": 10 * i, "02": 10, "03": 10 })), "2027-01-04"), t = asText(recap(b, [], 0), "S");
  assert.match(t, /Longest streak: 5 people. 3 days in a row/);
  assert.match(t, /P5 won the weekend/);
  for (const i of [1, 2, 3, 4]) assert.match(t.split("Leveling up")[1], new RegExp(`P${i}: `));
  assert.ok(!t.includes("Overall"));
});
test("goals go to people outside the top three first", () => {
  const b = make([1, 2, 3, 4, 5].map((i) => who(i, "P" + i, { "05": 100 - i }, "Goal")));
  assert.deepEqual(recap(b, [], 1).goals.map((g) => g.name).sort(), ["P4", "P5"]);
});
test("fires and caps, given and received, on this week's workouts only", () => {
  const b = { ...make([1, 2, 3, 4].map((i) => who(i, ["Ann", "Bo", "Cy", "Di"][i - 1], { "05": 10 * i }))), me: 4 };
  const x = (name, d, fire, cap = {}) => ({ ...w(name, d, 10), reactions: { fire: { mine: false, names: [], ...fire }, cap: { mine: false, names: [], ...cap } } });
  const r = recap(b, [x("Ann", "05", { mine: true, names: ["Bo", "Cy", "Ann"] }), x("Bo", "06", { mine: true }, { names: ["Cy"] }), x("Bo", "07", {}, { names: ["Cy", "Ann"] }),
    x("Cy", "03", { names: ["Bo", "Ann"], mine: true }, { names: ["Bo", "Ann"], mine: true })], 1);
  assert.deepEqual(r.awards.map((a) => [a.title, a.who.map((p) => p.name).join(), a.text]), [
    ["Biggest celebrity", "Ann", "Got 3 kudos"], // her own doesn't count
    ["Biggest cheerleader", "Di", "Gave 2 kudos"], // Di is the one looking
    ["Biggest cheater", "Bo", "Got 3 caps"], ["Biggest narc", "Cy", "Gave 2 caps"]]);
  assert.match(asText(r, "S"), /The group has spoken\n🌟 Biggest celebrity: Ann. Got 3 kudos/);
});
test("no reactions, no awards, and a tie of more than three is nobody", () => {
  const b = make([1, 2, 3, 4, 5].map((i) => who(i, "P" + i, { "05": i }))), one = (i, by) => ({ ...w("P" + i, "05", 5), reactions: { fire: { mine: false, names: [by] } } });
  assert.deepEqual(recap(b, [w("P1", "05", 5)], 1).awards, []);
  assert.deepEqual(recap(b, [1, 2, 3, 4].map((i) => one(i, "P5")), 1).awards.map((a) => a.title), ["Biggest cheerleader"]);
});
