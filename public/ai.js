// The prompt people copy into their own AI, and the reader for what it sends back.
export function buildPrompt({ thresholds: t, rules: r }) {
  const p = r.pointsPerMinute;
  const special = r.strengthControl.map((k) => r.kinds[k]).join(", ");
  return `I'm logging a workout for a fitness competition. I've attached one or more screenshots from my watch or fitness app that show my heart rate over time. Work out how many minutes I spent in each zone.

My zones, for this competition only:
- Below ${t.zone2} bpm: easy. Don't count these
- ${t.zone2} to ${t.zone3 - 1} bpm: zone 2
- ${t.zone3} bpm and up: zone 3+

How to read it:
- Use the numbers on the chart's axes. Go through the workout in short, even steps, estimate the average heart rate in each step, and add up the time in each zone.
- Ignore the zones my app shows, unless their bpm ranges match mine exactly.
- Leave out pauses and anything after the workout ended.
- If a stretch sits right on a line, count it in the lower zone.
- These activities can also be logged without heart rate: ${special}. If I did one of them and there is no heart rate chart, put 0 for both zones and fill in the rest.
- Zone 2 plus zone 3+ can't be longer than the workout. Round to whole minutes.
- Don't guess. For anything else, if you can't see a heart rate chart with readable numbers, say so and tell me which screenshot to take instead. If one detail is missing, write "unknown" for it.

Today is ${r.today}. My friends can audit this, so accuracy matters more than a high score.

First, tell me in two or three sentences how you read the chart. Then end with exactly this block, filled in:

SUFFERFEST ENTRY
date: YYYY-MM-DD
start: HH:MM (24-hour)
activity: one of ${Object.values(r.kinds).join(", ")}
duration: whole minutes
zone2: whole minutes
zone3: whole minutes
confidence: high, medium or low
END`;
}

/** Returns whatever fields it can find, or null if the text isn't an entry. */
export function parsePasted(text, kinds) {
  const found = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const m = /^(date|start|activity|duration|zone ?2|zone ?3\+?|confidence)\s*:\s*(.+)$/i.exec(raw.replace(/[*_`>#]/g, "").replace(/^\s*[-•]\s*/, "").trim());
    if (m) found[m[1].toLowerCase().replace(/[ +]/g, "")] = m[2].trim();
  }
  const out = {};
  const num = (v) => { const m = /^\D{0,3}(\d+(?:\.\d+)?)/.exec(v || ""); return m ? Math.round(+m[1]) : null; };
  const date = /\d{4}-\d\d-\d\d/.exec(found.date || "");
  if (date) out.date = date[0];
  const time = /(\d{1,2}):(\d\d)\s*([ap])?/i.exec(found.start || "");
  if (time) {
    let h = +time[1];
    if (time[3]) h = (h % 12) + (time[3].toLowerCase() === "p" ? 12 : 0);
    if (h < 24) out.start = `${String(h).padStart(2, "0")}:${time[2]}`;
  }
  const said = (found.activity || "").toLowerCase();
  const kind = Object.keys(kinds).find((k) => said === k || said === kinds[k].toLowerCase());
  if (kind) out.kind = kind;
  for (const [from, to] of [["duration", "minutes"], ["zone2", "z2"], ["zone3", "z3"]]) {
    const n = num(found[from]);
    if (n != null) out[to] = n;
  }
  const sure = /high|medium|low/i.exec(found.confidence || "");
  if (sure) out.confidence = sure[0].toLowerCase();
  return Object.keys(out).filter((k) => k !== "confidence").length >= 2 ? out : null;
}
