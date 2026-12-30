import test from "node:test";
import assert from "node:assert/strict";
import { makeFit } from "./make-fit.js";
import { RULES } from "../src/rules.js";
import { capsNeeded, histogram, scorePlayer, thresholds } from "../src/scoring.js";
import { parseDate, parseHealthExport } from "../src/health.js";
import { KINDS, kindFromFit, kindGroups, kindFromText, pickKind } from "../src/activity.js";
import { credentials, parseDelivery, signatureOk } from "../src/rungap.js";
import { parsePasted, buildPrompt } from "../public/ai.js";
import { createHmac } from "node:crypto";
import { openFit, parseFit } from "../src/fit.js";
import { deflateRawSync } from "node:zlib";

const rules = { ...RULES, start: "2027-01-01", end: "2027-01-31", zoneMethod: "reserve", extraWeekendDays: [] };
const me = { hr_max: 190, hr_rest: 50 }; // zone 2 from 134, zone 3 from 148
let n = 0;
const w = (date, hist, start = 1e6 * ++n, mins = 60) =>
  ({ ext_id: "x" + n, source: "rungap", kind: "run", local_date: date, start_ts: start, end_ts: start + mins * 60, hist });
const MON = "2027-01-04", SAT = "2027-01-09";

test("zones come from heart rate reserve", () => assert.deepEqual(thresholds(me, rules), { zone2: 134, zone3: 148 }));

test("1 point in zone 2, 2 points in zone 3 and up, 0 below", () => {
  const s = scorePlayer(me, [w(MON, { 133: 600, 134: 600, 147: 600, 148: 600, 185: 600 })], rules);
  assert.equal(s.total, 20 * 1 + 20 * 2);
});
test("weekday cap is 2 hours and keeps the best minutes", () => {
  const s = scorePlayer(me, [w(MON, { 140: 7200, 160: 3600 }, undefined, 180)], rules);
  assert.equal(s.total, 60 * 2 + 60);
  assert.equal(s.days[MON].capped, true);
});
test("weekend cap is 4 hours", () => {
  assert.equal(scorePlayer(me, [w(SAT, { 160: 5 * 3600 }, undefined, 300)], rules).total, 480);
});
test("the cap covers the whole day, not each workout", () => {
  assert.equal(scorePlayer(me, [w(MON, { 160: 5400 }), w(MON, { 160: 5400 })], rules).total, 240);
});
test("days outside the month don't count", () => {
  assert.equal(scorePlayer(me, [w("2026-12-31", { 160: 3600 }), w("2027-02-01", { 160: 3600 })], rules).total, 0);
});
test("the same session from two devices counts once; back-to-back sessions both count", () => {
  assert.equal(scorePlayer(me, [w(MON, { 160: 3600 }, 5e8), w(MON, { 160: 3500 }, 5e8 + 60)], rules).total, 120);
  assert.equal(scorePlayer(me, [w(MON, { 160: 1800 }, 5e8, 30), w(MON, { 160: 1800 }, 5e8 + 1800, 30)], rules).total, 120);
});
const EASY = 100, lift = (date, hist, mins, extra = {}) => ({ ...w(date, hist, undefined, mins), kind: "strength", ...extra });
test("strength & control: easy minutes earn 1 point, up to 45 a day", () => {
  assert.equal(scorePlayer(me, [lift(MON, { [EASY]: 1200 }, 20)], rules).total, 20);
  assert.equal(scorePlayer(me, [lift(MON, { [EASY]: 5400 }, 90)], rules).total, 45);
  for (const kind of ["strength", "pilates", "yoga", "barre"]) assert.equal(scorePlayer(me, [lift(MON, { [EASY]: 1800 }, 30, { kind })], rules).total, 30, kind);
  for (const kind of Object.keys(KINDS).filter((k) => !rules.strengthControl.includes(k))) assert.equal(scorePlayer(me, [lift(MON, { [EASY]: 1800 }, 30, { kind })], rules).total, 0, kind);
});
test("the 45 is shared across the whole day, and starts again the next day", () => {
  const s = scorePlayer(me, [lift(MON, { [EASY]: 1800 }, 30), lift(MON, { [EASY]: 2400 }, 40, { kind: "pilates" }), lift("2027-01-05", { [EASY]: 2700 }, 45)], rules);
  assert.deepEqual(s.workouts.map((x) => x.points), [30, 15, 45]);
  assert.equal(s.days[MON].capped, false); // the easy limit, not the daily cap
});
test("zone 2 and 3 in strength & control score like cardio and don't use up the 45", () => {
  assert.equal(scorePlayer(me, [lift(MON, { [EASY]: 1800, 160: 900 }, 45)], rules).total, 60);
  assert.equal(scorePlayer(me, [lift(MON, { [EASY]: 3600, 140: 600, 160: 900 }, 85)], rules).total, 45 + 10 + 30);
  assert.equal(scorePlayer(me, [lift(MON, { 160: 3600 }, 60)], rules).total, scorePlayer(me, [w(MON, { 160: 3600 })], rules).total);
});
test("no heart rate, no points, in any activity", () => {
  for (const kind of Object.keys(KINDS)) assert.equal(scorePlayer(me, [lift(MON, "{}", 60, { kind })], rules).total, 0, kind);
  const [x] = scorePlayer(me, [lift(MON, { [EASY]: 900, 160: 600 }, 40)], rules).workouts; // lost it for 15 minutes
  assert.deepEqual([x.points, x.easy, x.z3, x.silent], [35, 15, 10, 15]);
});
test("easy minutes are the last to count toward the daily cap", () => {
  const s = scorePlayer(me, [lift(MON, { [EASY]: 2700 }, 45), w(MON, { 160: 6000 }, undefined, 100)], rules);
  assert.deepEqual(s.workouts.map((x) => x.points), [20, 200]);
  assert.equal(s.days[MON].capped, true);
});
test("the rule applies to manual entries and corrected types", () => {
  const typed = (z2, z3) => lift(MON, "{}", 50, { source: "manual", manual_z2: z2, manual_z3: z3 });
  assert.equal(scorePlayer(me, [typed(0, 0)], rules).total, 45);
  assert.equal(scorePlayer(me, [typed(10, 15)], rules).total, 25 + 10 + 30);
  assert.equal(scorePlayer(me, [{ ...w(MON, { [EASY]: 3600 }), kind: "other", kind_override: "pilates" }], rules).total, 45);
});
test("lifting minutes for wagers are weight training only", () => {
  const { days } = scorePlayer(me, [lift(MON, { [EASY]: 3600 }, 60), lift(MON, { [EASY]: 2400 }, 40, { kind: "yoga" })], rules);
  assert.equal(days[MON].lifting, 60);
});
test("a synced workout replaces the manual entry for it, even if the manual one claims more", () => {
  const synced = w(MON, { 140: 3600 }, 5e8), manual = { ...w(MON, "{}", 5e8), source: "manual", manual_z2: 0, manual_z3: 60 };
  const s = scorePlayer(me, [manual, synced], rules);
  assert.equal(s.total, 60);
  assert.equal(s.days[MON].manual, false);
});
test("two copies of a lift: the watch beats a manual entry if it has heart rate, then the higher score wins", () => {
  const silent = { ...lift(MON, "{}", 60), start_ts: 5e8, end_ts: 5e8 + 3600 }, manual = { ...silent, ext_id: "m", source: "manual", manual_z2: 0, manual_z3: 40 };
  assert.equal(scorePlayer(me, [silent, w(MON, { 160: 3600 }, 5e8)], rules).total, 120);
  assert.equal(scorePlayer(me, [silent, manual], rules).total, 80 + 20);
  assert.equal(scorePlayer(me, [manual, { ...silent, hist: { [EASY]: 3600 } }], rules).total, 45);
});
test("a voided workout scores nothing and frees up its twin", () => {
  const s = scorePlayer(me, [{ ...w(MON, { 160: 3600 }, 5e8), voided: "nope" }, w(MON, { 140: 3600 }, 5e8)], rules);
  assert.equal(s.total, 60);
});
test("activity types from every naming style", () => {
  for (const [t, k] of [["Traditional Strength Training", "strength"], ["Functional Strength Training", "strength"], ["strength_training", "strength"],
    ["HKWorkoutActivityTypeTraditionalStrengthTraining", "strength"], ["Weight Training", "strength"], ["weightlifting", "strength"], ["Outdoor Run", "run"], ["treadmill_running", "run"],
    ["Indoor Cycling", "ride"], ["Downhill Skiing", "ski"], ["Cross Country Skiing", "skitour"], ["High Intensity Interval Training", "hiit"],
    ["Pool Swim", "swim"], ["Rower", "row"], ["Pickleball", "pickleball"], ["Hiking", "hike"], ["Surfing", "surf"], ["Yoga", "yoga"], ["Pilates", "pilates"], ["HKWorkoutActivityTypePilates", "pilates"], ["Barre", "barre"], ["HKWorkoutActivityTypeBarre", "barre"],
    ["Core Training", "strength"], ["core_training", "strength"], ["Flexibility", "sport"], ["Cooldown", "sport"], ["Tai Chi", "sport"], ["Volleyball", "sport"], ["Stair Stepper", "stairs"], ["Stairs", "stairs"],
    ["Jump Rope", "hiit"], ["Cardio Dance", "dance"], ["Kickboxing", "boxing"], ["Martial Arts", "boxing"], ["Table Tennis", "tennis"], ["Paddle Sports", "surf"], ["Basketball", "basketball"],
    ["American Football", "sport"], ["Soccer", "soccer"], ["Golf", "golf"], ["Skating", "sport"], ["Rock Climbing", "climb"], ["Crossfit", "hiit"], ["", null], ["Other", null]])
    assert.equal(kindFromText(t), k, t);
  assert.equal(pickKind({ appType: "Other", fitKind: "strength" }), "strength");
  assert.equal(pickKind({ appType: "", fitKind: "run", title: "Run after weights" }), "run");
  assert.equal(pickKind({ appType: "", fitKind: null, title: "" }), "sport");
});
test("per-second and per-minute samples score the same", () => {
  const start = 1800000000 - (1800000000 % 60) + 20, end = start + 1800;
  const secs = Array.from({ length: 1800 }, (_, i) => ({ t: start + i, bpm: 150 }));
  const mins = Array.from({ length: 31 }, (_, i) => ({ t: start - 20 + i * 60, bpm: 150 }));
  assert.deepEqual(histogram(secs, start, end), { 150: 1800 });
  assert.deepEqual(histogram(mins, start, end), { 150: 1800 });
});
test("pauses don't count", () => {
  const s = 1800000000;
  assert.deepEqual(histogram([{ t: s, bpm: 150 }, { t: s + 600, bpm: 150 }], s, s + 660), { 150: 120 });
});
test("dates, including 12-hour clocks", () => {
  assert.equal(parseDate("2027-01-04 07:00:00 -0800").t, Date.parse("2027-01-04T15:00:00Z") / 1000);
  assert.equal(parseDate("2027-01-04 7:00:00\u202fPM -0800").t, Date.parse("2027-01-05T03:00:00Z") / 1000);
  assert.equal(parseDate("2027-01-04 12:05:00 AM +0530").date, "2027-01-04");
  assert.equal(parseDate("nope"), null);
});
test("Health Auto Export payload, ignoring readings after the finish", () => {
  const at = (m) => `2027-01-04 07:${String(m).padStart(2, "0")}:00 -0800`;
  const [out] = parseHealthExport({ data: { workouts: [{
    id: "A", name: "Traditional Strength Training", start: at(0), end: at(30), duration: 1800,
    heartRateData: Array.from({ length: 45 }, (_, i) => ({ date: at(i), Min: 1, Avg: 150.4, Max: 200, units: "count/min" })) }] } });
  assert.deepEqual(out.hist, { 150: 1800 });
  assert.equal(out.kind, "strength");
  assert.equal(parseHealthExport({ data: { metrics: [] } }), null);
});

test(".fit file: minutes, sport, and the local day it started", () => {
  const start = Date.parse("2027-01-05T06:30:00Z") / 1000; // 10:30pm on the 4th in California
  const f = parseFit(makeFit({ start, seconds: 1800, bpm: 150 }), "UTC");
  assert.equal(f.local_date, "2027-01-04");
  assert.equal(f.kind, "run");
  assert.equal(parseFit(makeFit({ start, seconds: 600, bpm: 100, sport: 10, sub: 20 }), "UTC").kind, "strength");
  assert.deepEqual(f.hist, { 150: 1800 });
});
test("zipped .fit file", async () => {
  const fit = makeFit({ start: 1800000000, seconds: 60, bpm: 150 }), z = deflateRawSync(fit), name = Buffer.from("1_ACTIVITY.fit");
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 8); local.writeUInt16LE(name.length, 26);
  const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(z.length, 20); cen.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + name.length + z.length, 16);
  const zip = new Uint8Array(Buffer.concat([local, name, z, cen, name, end]));
  assert.deepEqual(await openFit(zip), fit);
});
test("junk uploads fail politely", () => {
  assert.throws(() => parseFit(new Uint8Array(100), "UTC"), /isn't a .fit file/);
});

const player = { id: 7, token_hash: "abc" };
const start = Date.parse("2027-01-05T06:30:00Z") / 1000;
function form(parts) {
  const f = new FormData();
  for (const [name, data, file, type] of parts) f.append(name, new Blob([data], { type }), file);
  const r = new Response(f);
  return r.arrayBuffer().then((b) => [new Uint8Array(b), r.headers.get("Content-Type")]);
}
test("RunGap: signed form with a file and a description", async () => {
  const [body, type] = await form([["file", makeFit({ start, seconds: 1200, bpm: 150, sport: 0 }), "a.fit", "application/octet-stream"],
    ["metadata", JSON.stringify({ title: "Push day", activityType: { sourceName: "Traditional Strength Training" }, startTime: { timeZone: "America/New_York" } }), "a.json", "application/json"]]);
  const c = await credentials("s", player);
  const mac = createHmac("sha256", c.passkey).update(body);
  const good = mac.digest();
  assert.ok(await signatureOk(good.toString("hex"), c.passkey, body));
  assert.ok(await signatureOk(good.toString("base64"), c.passkey, body));
  assert.ok(!(await signatureOk("0".repeat(64), c.passkey, body)));
  assert.ok(!(await signatureOk("garbage!", c.passkey, body)));
  const got = await parseDelivery(body, type, "UTC");
  assert.equal(got.kind, "strength");
  assert.equal(got.title, "Push day");
});
// The shape of the first real delivery, from RunGap in December 2026
test("RunGap: real field names are lower case, and give the type, title and time zone", async () => {
  const f = new FormData();
  f.append("metadata", JSON.stringify({ sourceid: "x", activitytypename: "Weight Training", title: "Legs", sport: "Other", timezone: "America/Los_Angeles", starttime: "2027-01-05T06:30:00Z", minlatitude: 1 }));
  f.append("file", new Blob([makeFit({ start, seconds: 1200, bpm: 150, sport: 0 })], { type: "application/vnd.ant.fit" }), "activity.fit");
  const r = new Response(f), bytes = new Uint8Array(await r.arrayBuffer()), detail = {};
  const got = await parseDelivery(bytes, r.headers.get("Content-Type"), "UTC", detail);
  assert.deepEqual([got.kind, got.title, got.local_date], ["strength", "Legs", "2027-01-04"]);
  assert.equal(detail.activityType, "Weight Training");
  assert.ok(!JSON.stringify(detail).includes("06:30")); // names and types only
});
test("RunGap: an offset like GMT-0800 puts the workout on the right day", async () => {
  const day = async (timezone) => { // 06:30 UTC on January 5, in a file whose own clock is no use
    const [body, type] = await form([["file", makeFit({ start, seconds: 600, bpm: 150, offset: 99 * 3600 }), "a.fit", "application/vnd.ant.fit"], ["metadata", JSON.stringify({ timezone }), "m.json", "application/json"]]);
    return (await parseDelivery(body, type, "America/Los_Angeles")).local_date;
  };
  assert.deepEqual(await Promise.all(["GMT-0800", "GMT-0500", "GMT+0100", "GMT+0530", "GMT", "nonsense"].map(day)), ["2027-01-04", "2027-01-05", "2027-01-05", "2027-01-05", "2027-01-05", "2027-01-04"]);
});
test("RunGap: bare file, and a helpful message for the wrong format", async () => {
  assert.equal((await parseDelivery(makeFit({ start, seconds: 600, bpm: 150 }), "application/octet-stream", "UTC")).kind, "run");
  const [body, type] = await form([["file", "<gpx/>", "run.gpx", "application/gpx+xml"]]);
  await assert.rejects(parseDelivery(body, type, "UTC"), /run\.gpx.*Copy error details/);
});
test("RunGap address changes when a personal link is replaced", async () => {
  assert.notEqual((await credentials("s", player)).path, (await credentials("s", { ...player, token_hash: "new" })).path);
});

test("AI answers paste in, however the AI dresses them up", () => {
  const kinds = { run: "Run", strength: "Weight training" };
  const clean = parsePasted("Here you go!\nSUFFERFEST ENTRY\ndate: 2027-01-04\nstart: 07:10\nactivity: run\nduration: 45\nzone2: 10\nzone3: 29\nconfidence: medium\nEND", kinds);
  assert.deepEqual(clean, { date: "2027-01-04", start: "07:10", kind: "run", minutes: 45, z2: 10, z3: 29, confidence: "medium" });
  const messy = parsePasted("**date:** 2027-01-04\n- **Start:** 6:05 PM\n* `activity`: Weight training\n**duration**: 50 minutes\nzone2: unknown\nzone3: 0", kinds);
  assert.deepEqual(messy, { date: "2027-01-04", start: "18:05", kind: "strength", minutes: 50, z3: 0 });
  assert.equal(parsePasted("I can't see a chart in this image.", kinds), null);
});
test("the prompt carries this person's own zones", () => {
  const p = buildPrompt({ thresholds: { zone2: 134, zone3: 148 }, rules: { ...RULES, today: "2027-01-04", kinds: KINDS } });
  assert.match(p, /never in a zone, put 0/); assert.match(p, /134 to 147 bpm/); assert.match(p, /148 bpm and up/); assert.match(p, /2027-01-04/);
});

test("everything adds up, for 500 random months", () => {
  let seed = 11;
  const rnd = (n) => (seed = (seed * 16807) % 2147483647) % n;
  for (let i = 0; i < 500; i++) {
    const list = Array.from({ length: 1 + rnd(12) }, () => {
      const mins = 1 + rnd(200), secs = mins * 60, a = rnd(secs), b = rnd(secs - a), day = 1 + rnd(4);
      const item = w(`2027-01-0${day}`, { 160: a, 140: b, 100: rnd(secs - a - b + 1) }, 1.8e9 + day * 86400 + rnd(80000), mins);
      return { ...item, docked: rnd(4) ? 0 : 1, fires: rnd(6), kind: rnd(3) ? "run" : rnd(2) ? "strength" : "pilates" };
    });
    const s = scorePlayer(me, list, rules);
    for (const x of s.workouts) {
      assert.equal(x.points, x.count2 + 2 * x.count3 + x.countEasy + x.bonus - x.penalty);
      assert.ok(x.z2 >= 0 && x.easy >= 0 && x.silent >= 0 && x.easy + x.silent + x.z2 + x.z3 === x.minutes && x.count2 <= x.z2 && x.count3 <= x.z3 && x.countEasy <= x.easy);
      if (!rules.strengthControl.includes(x.kind)) assert.equal(x.countEasy, 0);
    }
    for (const [d, day] of Object.entries(s.days)) {
      assert.equal(day.points, s.workouts.filter((x) => x.local_date === d).reduce((n, x) => n + x.points, 0));
      assert.ok(day.z2 + day.z3 + day.easy <= (d === "2027-01-02" || d === "2027-01-03" ? 240 : 120));
      assert.ok(day.easy <= 45);
    }
    assert.equal(s.total, Object.values(s.days).reduce((n, d) => n + d.points, 0));
    for (const d of Object.values(s.days)) assert.equal(Object.values(d.by).reduce((n, v) => n + v, 0), d.points);
    assert.equal(s.total, s.z2 + 2 * s.z3 + s.easy + s.bonus - s.penalty);
  }
});
test("over the cap, a later hard workout pushes out earlier easy minutes", () => {
  const s = scorePlayer(me, [w(MON, { 140: 6000 }, 5e8, 100), w(MON, { 160: 3600 }, 6e8, 60)], rules);
  assert.deepEqual(s.workouts.map((x) => x.points), [60, 120]);
  assert.equal(s.days[MON].points, 180);
});

test("elliptical is recognized from a watch file or an app's words", () => {
  for (const t of ["Elliptical", "HKWorkoutActivityTypeElliptical", "indoor_elliptical", "Cross trainer"]) assert.equal(kindFromText(t), "elliptical", t);
  assert.equal(kindFromFit(4, 15), "elliptical");
  assert.equal(kindFromText("Cross training"), kindFromText("cross train"));
});

test("the menu lists every activity once, with strength & control first", () => {
  const groups = kindGroups(RULES);
  assert.deepEqual(groups[0], ["Strength & Control", RULES.strengthControl]);
  assert.deepEqual(groups.flatMap(([, list]) => list).sort(), Object.keys(KINDS).sort());
  // Moving one under the rule moves it in the menu too
  assert.deepEqual(kindGroups({ strengthControl: ["climb"] }).flatMap(([, list]) => list).sort(), Object.keys(KINDS).sort());
});
test("Garmin's numbers for the newer activities", () => {
  for (const [sport, sub, kind] of [[10, 43, "yoga"], [10, 44, "pilates"], [10, 19, "sport"], [64, 84, "pickleball"], [84, 0, "hiit"], [83, 0, "dance"], [4, 16, "stairs"], [75, 0, "sport"], [10, 0, null]])
    assert.equal(kindFromFit(sport, sub), kind);
});
test("a workout saved under a type that was removed is an Other sport, unless it was corrected", () => {
  const old = { ...w(MON, { [EASY]: 1800, 160: 600 }, undefined, 40), kind: "mobility" };
  const [a] = scorePlayer(me, [old], rules).workouts, [b] = scorePlayer(me, [{ ...old, kind_override: "yoga" }], rules).workouts;
  assert.deepEqual([a.kind, a.points, b.kind, b.points], ["sport", 20, "yoga", 50]);
});
test("caps needed: two-thirds of everyone else, at least 3, and the site's sum matches", async () => {
  const { capsNeeded: shown } = await import("../public/common.js");
  assert.deepEqual([2, 3, 4, 5, 6, 7, 10, 13, 16].map((n) => capsNeeded(n)), [3, 3, 3, 3, 4, 4, 6, 8, 10]);
  for (let n = 1; n < 60; n++) assert.equal(shown(n, RULES), capsNeeded(n));
});
test("fires add nothing to a workout that was worth nothing", () => {
  assert.equal(scorePlayer(me, [{ ...w(MON, { [EASY]: 3600 }), fires: 5 }], rules).total, 0);
  assert.equal(scorePlayer(me, [{ ...w(MON, { 140: 600 }), fires: 5 }], rules).total, 15);
});
