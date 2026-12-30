// Receives workouts from an Apple Shortcut: JSON with heart rate as one "time,bpm" line per sample.
import { kindFromText } from "./activity.js";
import { parseDate } from "./health.js";
import { histogram, isStrengthControl } from "./scoring.js";

// Each error has a short code (bad_time, over_24h, ...) so the phone can tell the cases apart, beside its message.
const fail = (code, message) => Object.assign(new Error(message), { code });

/** Throws an Error with a message fit to show in the phone's notification, and a code. */
export function parseShortcut(body) {
  const start = parseDate(body.start), end = parseDate(body.end);
  if (!start || !end) throw fail("bad_time", "The start or end time is missing or unreadable.");
  if (end.t <= start.t) throw fail("bad_time", "The end time isn't after the start time.");
  if (end.t - start.t > 24 * 3600) throw fail("over_24h", "That is over 24 hours. The saved start time is probably old.");
  const samples = [];
  for (const line of String(body.samples ?? "").split("\n")) {
    const [time, rate] = line.split(",");
    const at = parseDate(time), bpm = parseFloat(rate);
    if (at && bpm) samples.push({ t: at.t, bpm });
  }
  const kind = kindFromText(body.kind) || "other";
  const hist = histogram(samples, start.t, end.t);
  const mins = (s) => Math.round(s / 60), length = end.t - start.t;
  const covered = Object.values(hist).reduce((a, b) => a + b, 0);
  // If the start automation didn't run, the saved start is from an earlier workout and this would take in the hours between.
  // A watch reads heart rate every few seconds in a workout, but only every few minutes the rest of the day.
  if (length > (isStrengthControl(kind) ? 4 : 3) * 3600 && covered < length / 2)
    throw fail("stale_start", `That is ${mins(length)} minutes, with heart rate for only ${mins(covered)}. The saved start time is probably old.`);
  // Strength & Control scores without heart rate, so it is kept even with none
  if (!isStrengthControl(kind) && !Object.keys(hist).length) throw fail("no_heart_rate", "No heart rate arrived for that time.");
  return {
    ext_id: "shortcut:" + start.t, source: "shortcut", kind, title: "",
    local_date: start.date, start_ts: start.t, end_ts: end.t, hist,
  };
}
