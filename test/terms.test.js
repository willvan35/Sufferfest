// The terms make promises about the scoring. These hold the code to them.
import test from "node:test";
import assert from "node:assert/strict";
import { RULES } from "../src/rules.js";
import { histogram, scorePlayer, thresholds } from "../src/scoring.js";
import { parseFit } from "../src/fit.js";
import { KINDS, kindGroups } from "../src/activity.js";
import { EXAMPLES, workOut } from "../public/examples.js";
import { parseTerms, termsText } from "../public/terms.js";
import { makeFit } from "./make-fit.js";

const me = { hr_max: 190, hr_rest: 50 };
const run = (date, hist, start, secs, extra) => ({ ext_id: date + start, source: "rungap", kind: "run", local_date: date, start_ts: start, end_ts: start + secs, hist, ...extra });
const sent = { ...RULES, kinds: KINDS, groups: kindGroups(RULES) }; // as the site sends them
const text = termsText(sent);

test("every reference points at a clause, and nothing is left unfilled", () => {
  const all = JSON.stringify(parseTerms(text));
  assert.ok(!/\{\{|undefined|NaN|\[object/.test(all));
  assert.ok(!/\u2014/.test(all));
});
test("every article has a plain summary", () => { for (const a of parseTerms(text)) assert.ok(a.short, a.title); });
test("the terms name every activity, and exactly which are Strength & Control", () => {
  const article = parseTerms(text).find((a) => a.title === "Strength & Control");
  assert.deepEqual(article.clauses[0].subs.map((s) => s.split(/[:;.]/)[0]), RULES.strengthControl.map((k) => KINDS[k]));
  for (const k of Object.keys(KINDS)) assert.ok(JSON.stringify(article).includes(KINDS[k]), k);
});
test("every worked example is what the site would score", () => {
  for (const x of EXAMPLES) {
    const mins = x.easy + x.z2 + x.z3, one = run("2027-01-04", { 100: x.easy * 60, 140: x.z2 * 60, 160: x.z3 * 60 }, 5e8, mins * 60, { kind: x.kind });
    assert.equal(x.what.startsWith(`${mins} min`), true, x.what);
    assert.equal(scorePlayer(me, [one]).total, workOut(x, sent).points, x.what);
  }
  // The two sentences in the terms about 40 easy minutes twice, and then 10 more hard ones
  const day = (hard) => scorePlayer(me, [run("2027-01-04", { 100: 2400 }, 5e8, 2400, { kind: "strength" }), run("2027-01-04", { 100: 2400, 160: hard * 60 }, 6e8, 2400 + hard * 60, { kind: "yoga" })]).total;
  assert.ok(text.includes(`earn ${day(0)} Points, not 80`) && text.includes(`would add ${day(10) - day(0)} on top`));
});
test("the example zones and the maximum score are right", () => {
  const t = thresholds(me);
  assert.ok(text.includes(`Zone 2 from ${t.zone2} and Zone 3+ from ${t.zone3}`));
  let best = 0;
  for (let d = new Date(RULES.start + "T12:00Z"); d.toISOString().slice(0, 10) <= RULES.end; d.setUTCDate(d.getUTCDate() + 1)) {
    const date = d.toISOString().slice(0, 10), s = d / 1000 - 30000;
    best += scorePlayer(me, [run(date, { 180: 36000 }, s, 36000)]).total;
  }
  assert.ok(text.includes(`and ${best.toLocaleString("en-US")} over`), String(best));
});
test("a workout belongs to the day it started, at both ends of the month", () => {
  const go = (iso) => { const w = parseFit(makeFit({ start: Date.parse(iso) / 1000, seconds: 1200, bpm: 160 }), RULES.timezone); return scorePlayer(me, [{ ...w, source: "rungap" }]).total; };
  assert.equal(go("2026-12-31T23:50:00-08:00"), 0);
  assert.equal(go("2027-01-31T23:50:00-08:00"), 40);
});
test("overlap of exactly half counts both; a second more counts one", () => {
  const pair = (gap) => scorePlayer(me, [run("2027-01-04", { 160: 1200 }, 5e8, 1200), run("2027-01-04", { 160: 1200 }, 5e8 + gap, 1200)]).total;
  assert.equal(pair(600), 80);
  assert.equal(pair(599), 40);
});
test("one reading is enough for a minute, a minute on the line is in the higher zone, and silly readings are ignored", () => {
  assert.deepEqual(histogram([{ t: 1.8e9 + 30, bpm: 148 }, { t: 1.8e9 + 90, bpm: 250 }, { t: 1.8e9 + 150, bpm: 29 }], 1.8e9, 1.8e9 + 180), { 148: 60 });
  assert.equal(scorePlayer(me, [run("2027-01-04", { 148: 600 }, 5e8, 600)]).total, 20);
  assert.equal(scorePlayer(me, [run("2027-01-04", { 134: 600 }, 5e8, 600)]).total, 10);
});
test("holidays on a weekday get the weekday cap", () => {
  if (RULES.extraWeekendDays.length) return;
  for (const d of ["2027-01-01", "2027-01-18"]) assert.equal(scorePlayer(me, [run(d, { 160: 18000 }, 5e8, 18000)]).total, 240);
});
