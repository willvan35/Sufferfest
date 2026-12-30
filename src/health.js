// Backup route, kept in case RunGap lets someone down.
// Reads the JSON that the iPhone app Health Auto Export posts (Workouts, version 2).
import { UNLISTED, kindFromText } from "./activity.js";
import { histogram } from "./scoring.js";

/** "2027-01-04 07:00:00 -0800" -> {t: unixSeconds, date: "2027-01-04"}; tolerates 12-hour clocks. */
export function parseDate(s) {
  const m = /^(\d{4}-\d\d-\d\d)[ T](\d{1,2}):(\d\d):(\d\d)(?:\s*([AP])\.?M\.?)?\s*(Z|[+-]\d\d:?\d\d)$/iu.exec(
    String(s).replace(/\u202f|\u00a0/g, " ").trim(),
  );
  if (!m) return null;
  let h = +m[2];
  if (m[5]) h = (h % 12) + (m[5].toUpperCase() === "P" ? 12 : 0);
  const zone = m[6].toUpperCase() === "Z" ? "Z" : m[6].slice(0, 3) + ":" + m[6].slice(-2);
  const ms = Date.parse(`${m[1]}T${String(h).padStart(2, "0")}:${m[3]}:${m[4]}${zone}`);
  return Number.isNaN(ms) ? null : { t: Math.floor(ms / 1000), date: m[1] };
}

export function parseHealthExport(body) {
  const list = body?.data?.workouts;
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const w of list) {
    const start = parseDate(w.start), end = parseDate(w.end);
    if (!w.id || !start || !end || end.t <= start.t) continue;
    const samples = [];
    for (const s of Array.isArray(w.heartRateData) ? w.heartRateData : []) {
      const at = parseDate(s.date);
      const bpm = Number(s.Avg ?? s.avg ?? s.qty);
      if (at && bpm) samples.push({ t: at.t, bpm });
    }
    const title = String(w.name || "").slice(0, 60);
    out.push({
      ext_id: "apple:" + String(w.id).slice(0, 80),
      source: "apple",
      kind: kindFromText(title) || UNLISTED,
      title,
      local_date: start.date,
      start_ts: start.t,
      end_ts: end.t,
      hist: histogram(samples, start.t, end.t),
    });
  }
  return out;
}
