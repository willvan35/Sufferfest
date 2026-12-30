import test from "node:test";
import assert from "node:assert/strict";
import { parseShortcut } from "../src/shortcut.js";

const body = (extra) => ({
  kind: "Running", start: "2027-01-04T07:00:00-08:00", end: "2027-01-04T07:45:00-08:00",
  samples: "2027-01-04T07:00:04-08:00,128\n2027-01-04T07:00:09-08:00,132", ...extra,
});

test("reads a workout and buckets its heart rate", () => {
  const w = parseShortcut(body());
  assert.equal(w.kind, "run");
  assert.equal(w.local_date, "2027-01-04");
  assert.equal(w.end_ts - w.start_ts, 2700);
  assert.deepEqual(w.hist, { 130: 60 });
});
test("a resend has the same ID", () => assert.equal(parseShortcut(body()).ext_id, parseShortcut(body()).ext_id));
test("the date is the local one where it started", () =>
  assert.equal(parseShortcut(body({ start: "2027-01-04T23:50:00-05:00", end: "2027-01-05T00:20:00-05:00", samples: "2027-01-04T23:51:00-05:00,150" })).local_date, "2027-01-04"));
test("bad input is refused", () => {
  assert.throws(() => parseShortcut(body({ start: "" })), /missing/);
  assert.throws(() => parseShortcut(body({ end: "2027-01-04T06:00:00-08:00" })), /after/);
  assert.throws(() => parseShortcut(body({ end: "2027-01-06T07:00:00-08:00" })), /24 hours/);
  assert.throws(() => parseShortcut(body({ samples: "junk" })), /heart rate/);
});
test("a lift needs heart rate too", () =>
  assert.throws(() => parseShortcut(body({ kind: "Traditional Strength Training", samples: "" })), /heart rate/));
test("an old start time is refused, but a real long workout is kept", () => {
  const every = (sec, hours) => Array.from({ length: hours * 3600 / sec }, (_, i) => `${new Date(Date.parse("2027-01-04T07:00:00-08:00") + i * sec * 1000).toISOString().replace(".000", "")},140`).join("\n");
  const end = "2027-01-04T17:00:00-08:00";
  assert.throws(() => parseShortcut(body({ end, samples: every(300, 10) })), /probably old/);
  assert.throws(() => parseShortcut(body({ end, kind: "Traditional Strength Training", samples: "" })), /probably old/);
  assert.equal(parseShortcut(body({ end, samples: every(60, 10) })).hist[140], 36000);
});
test("each refusal has a code the phone can tell apart", () => {
  const code = (b) => { try { parseShortcut(b); } catch (e) { return e.code; } return null; };
  assert.equal(code(body({ start: "" })), "bad_time");
  assert.equal(code(body({ end: "2027-01-04T06:00:00-08:00" })), "bad_time");
  assert.equal(code(body({ end: "2027-01-06T07:00:00-08:00" })), "over_24h");
  assert.equal(code(body({ samples: "junk" })), "no_heart_rate");
  assert.equal(code(body({ end: "2027-01-04T17:00:00-08:00", kind: "Traditional Strength Training", samples: "" })), "stale_start");
  assert.equal(code(body()), null);
});
