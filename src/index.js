import { RULES } from "./rules.js";
import { SCORING_VERSION, fiveZoneMinutes, fiveZones, isStrengthControl, scorePlayer, thresholds } from "./scoring.js";
import { KINDS, isKind, kindGroups, kindOr } from "./activity.js";
import { parseHealthExport } from "./health.js";
import { openFit, parseFit } from "./fit.js";
import { credentials, parseDelivery, signatureOk } from "./rungap.js";
import { parseShortcut } from "./shortcut.js";
import { MAX_TOKENS, METRICS, RACES, describeBet, hasEnded, judge, measure, periods, ranking } from "./bets.js";
import { ensureSchema } from "./schema.js";
import { personalStats } from "./stats.js";

const MAX_BODY = 20 * 1024 * 1024;
const FEED_DAYS = 5; // days per page: keeps a big group inside the free plan's 10 ms
const PRE_LIMIT = 60; // test workouts shown in the feed
const MAX_PROOF = 700 * 1024;
const MAX_PHOTO = 150 * 1024;

class Problem extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
const now = () => Math.floor(Date.now() / 1000);
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: RULES.timezone }).format(Date.now());
const text = (v, max) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);

async function sha256(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const same = async (a, b) => !!a && !!b && (await sha256(a)) === (await sha256(b));
const random = (bytes) =>
  [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
const bearer = (req) => /^Bearer\s+(\S+)$/i.exec(req.headers.get("Authorization") || "")?.[1];

/** Made once and kept in the database, so there is one less secret to set up. */
let secret;
async function serverSecret(env) {
  if (secret) return secret;
  await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('secret', ?)").bind(random(32)).run();
  return (secret = (await env.DB.prepare("SELECT value FROM settings WHERE key='secret'").first()).value);
}

async function requirePlayer(req, env) {
  const token = bearer(req);
  const player = token &&
    (await env.DB.prepare("SELECT * FROM players WHERE token_hash = ?").bind(await sha256(token)).first());
  if (!player) throw new Problem(401, "That personal link isn't valid. Ask the organizer for a new one.");
  return player;
}

const CLOSED = "Entries for this challenge have closed.";
const isClosed = () => Date.now() >= Date.parse(RULES.closesAt);
/** For anything that adds or changes a workout. The organizer can still void and correct. */
async function requireOpenPlayer(req, env) {
  const player = await requirePlayer(req, env);
  if (isClosed()) throw new Problem(403, CLOSED);
  return player;
}

/** Everything about people and workouts is for members: anyone who has joined, or the organizer. */
async function requireMember(req, env) {
  return (await same(bearer(req), env.ADMIN_KEY?.trim())) ? null : requirePlayer(req, env); // null for the organizer
}
/** For pages about yourself. The organizer gets a 403, because the site logs people out on a 401. */
async function requireSelf(req, env) {
  const player = await requireMember(req, env);
  if (!player) throw new Problem(403, "The organizer isn’t a player, so there’s nothing to show here.");
  return player;
}

async function readBytes(req, max = MAX_BODY) {
  if (+(req.headers.get("Content-Length") || 0) > max) throw new Problem(413, "That file is too big.");
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > max) throw new Problem(413, "That file is too big.");
  return bytes;
}
async function readJson(req) {
  let body;
  try { body = JSON.parse(new TextDecoder().decode(await readBytes(req))); }
  catch (e) { if (e instanceof Problem) throw e; }
  if (!body || typeof body !== "object") throw new Problem(400, "That request wasn't valid JSON.");
  return body;
}

const isWatch = (w) => w === "apple" || w === "garmin";
function heartRates(body) {
  const hr_max = Math.round(Number(body.hr_max)), hr_rest = Math.round(Number(body.hr_rest));
  if (!(hr_max >= 120 && hr_max <= 230)) throw new Problem(400, "Max heart rate should be between 120 and 230.");
  if (!(hr_rest >= 30 && hr_rest <= 100)) throw new Problem(400, "Resting heart rate should be between 30 and 100.");
  return { hr_max, hr_rest };
}

// Sending a workout again updates it, but never undoes a corrected activity type or a void.
function saveWorkout(env, player, w) {
  return env.DB.prepare(
    `INSERT INTO workouts (player_id, ext_id, source, kind, title, local_date, start_ts, end_ts, hist,
                           manual_z2, manual_z3, note, proof_id, created_at, updated_at)
     VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?14)
     ON CONFLICT(player_id, ext_id) DO UPDATE SET
       source=excluded.source, kind=excluded.kind, title=excluded.title, local_date=excluded.local_date,
       start_ts=excluded.start_ts, end_ts=excluded.end_ts, hist=excluded.hist, updated_at=excluded.updated_at
     WHERE hist <> excluded.hist OR end_ts <> excluded.end_ts OR kind <> excluded.kind OR title IS NOT excluded.title`,
  ).bind(player.id, w.ext_id, w.source, kindOr(w.kind), w.title || null, w.local_date, w.start_ts, w.end_ts,
    JSON.stringify(w.hist || {}), w.manual_z2 ?? null, w.manual_z3 ?? null, w.note || null, w.proof_id || null, now());
}

const logSync = (env, player, ok, note) =>
  env.DB.batch([
    env.DB.prepare("INSERT INTO sync_log (player_id, at, ok, note) VALUES (?,?,?,?)").bind(player.id, now(), ok ? 1 : 0, note.slice(0, 200)),
    env.DB.prepare(`DELETE FROM sync_log WHERE player_id=?1 AND rowid NOT IN
      (SELECT rowid FROM sync_log WHERE player_id=?1 ORDER BY at DESC, rowid DESC LIMIT 5)`).bind(player.id),
  ]);

// What people can tap under a workout in the feed. A fire is kudos, and adds a point. The others are only for fun.
const REACTIONS = { fire: ["🔥", "Kudos, adds a point"], skull: ["💀", "Dead"], cap: ["🧢", "Cap, I don’t believe you"] };
const publicRules = () => ({ ...RULES, today: today(), kinds: KINDS, groups: kindGroups(RULES), reactions: REACTIONS });
const inMonth = (w) => w.local_date >= RULES.start && w.local_date <= RULES.end;

/** What anyone can see about a workout. Everything needed to settle an argument. */
const describe = (thr) => (w) => ({
  id: w.ext_id, source: w.source, kind: w.kind, type: KINDS[w.kind], date: w.local_date,
  start: w.start_ts, minutes: w.minutes, z2: w.z2, z3: w.z3, easy: w.easy, silent: w.silent, control: w.control, zones: thr,
  // What counted after the daily cap. points = these minutes times their rate.
  // flat is what the flat rate gave a Strength & Control workout, or 0 if it scored on heart rate.
  count2: w.count2, count3: w.count3, countEasy: w.countEasy, flat: w.flat, points: w.points, fires: w.fires, bonus: w.bonus,
  dayPoints: w.dayPoints, dayCapped: w.dayCapped,
  manual: w.source === "manual", note: w.note, proof: w.proof_id, entered: w.created_at,
  typeWas: w.kind_override && w.kind_override !== w.device_kind ? KINDS[kindOr(w.device_kind)] : null,
  noHeartRate: w.source !== "manual" && w.hist === "{}",
  duplicate: w.duplicate, voided: w.voided, counted: inMonth(w),
});

/** For any query on workouts w: how many fires and caps from other people. A pro's don't count. */
const REACTED = `(SELECT COUNT(*) FROM reactions f WHERE f.owner_id = w.player_id AND f.ext_id = w.ext_id AND f.kind = 'fire' AND f.player_id <> w.player_id AND f.player_id NOT IN (SELECT player_id FROM pros)) AS fires,
  (SELECT COUNT(*) FROM reactions c WHERE c.owner_id = w.player_id AND c.ext_id = w.ext_id AND c.kind = 'cap' AND c.player_id <> w.player_id AND c.player_id NOT IN (SELECT player_id FROM pros)) AS caps`;
const FIRES_LOCKED = "The contest is over, so kudos are locked.";

/** Add to any batch that changes a player's workouts or heart rates. */
const touch = (env, id) =>
  env.DB.prepare("INSERT INTO scores (player_id, rev) VALUES (?, 1) ON CONFLICT(player_id) DO UPDATE SET rev = rev + 1").bind(id);

const RULES_KEY = SCORING_VERSION + JSON.stringify(RULES);
const SCORE_AT_ONCE = 5; // keeps one request well inside the free plan's 10 ms

async function rescore(env, p) {
  const { results } = await env.DB.prepare(`SELECT w.*, ${REACTED} FROM workouts w WHERE player_id = ? AND local_date BETWEEN ? AND ?`)
    .bind(p.id, RULES.start, RULES.end).all();
  const { workouts, ...s } = scorePlayer(p, results);
  const data = {
    ...s,
    manualCount: workouts.filter((w) => w.source === "manual" && !w.voided && !w.duplicate).length,
    updated: results.reduce((m, w) => Math.max(m, w.updated_at), 0) || null,
  };
  // If something changed while this ran, scored_rev is already behind and it is scored again.
  await env.DB.prepare(
    `INSERT INTO scores (player_id, rev, scored_rev, rules_key, data) VALUES (?1, ?2, ?2, ?3, ?4)
     ON CONFLICT(player_id) DO UPDATE SET scored_rev=excluded.scored_rev, rules_key=excluded.rules_key, data=excluded.data`)
    .bind(p.id, p.rev ?? 1, RULES_KEY, JSON.stringify(data)).run();
  return data;
}

/** players is everyone competing. Pros come separately, so anything that ranks or adds up players leaves them out. */
async function board(env) {
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.name, p.hr_max, p.hr_rest, s.rev, s.scored_rev, s.rules_key, s.data, f.photo_id, f.goal,
            EXISTS (SELECT 1 FROM pros x WHERE x.player_id = p.id) AS pro
     FROM players p LEFT JOIN scores s ON s.player_id = p.id LEFT JOIN profiles f ON f.player_id = p.id`).all();
  const stale = results.filter((p) => !p.data || p.rev !== p.scored_rev || p.rules_key !== RULES_KEY);
  const fresh = new Map();
  for (const p of stale.slice(0, SCORE_AT_ONCE)) fresh.set(p.id, await rescore(env, p));
  const rows = (pro) => results.filter((p) => !!p.pro === pro).flatMap((p) => {
    const data = fresh.get(p.id) ?? (p.data && JSON.parse(p.data));
    return data ? [{ id: p.id, name: p.name, photo: p.photo_id, goal: p.goal, ...data }] : [];
  }).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  // catchingUp tells the page to come straight back for the rest (after a rule change, say)
  return { rules: publicRules(), players: rows(false), pros: rows(true), catchingUp: stale.length > SCORE_AT_ONCE };
}

/** Works out every open wager, and calls the ones that have ended. Runs on a timer, and whenever the page is opened. */
async function settle(env) {
  const { players, catchingUp } = await board(env);
  const { results } = await env.DB.prepare(BETS + " WHERE b.status IN ('offered','accepted','declined','done') ORDER BY b.id DESC").all();
  const day = today(), calls = [];
  for (const b of results) {
    if (b.status !== "accepted") continue;
    const j = judge(b, players);
    Object.assign(b, { from_score: j.from_score ?? null, to_score: j.to_score ?? null, ahead: j.ahead, podium: j.table && JSON.stringify(j.table) });
    if (!hasEnded(b.end_date, day) || catchingUp) continue;
    b.status = "done"; b.winner = j.over;
    calls.push(env.DB.prepare("UPDATE bets SET status='done', winner=?, from_score=?, to_score=?, podium=? WHERE id=? AND status='accepted'").bind(b.winner, b.from_score, b.to_score, b.podium ?? null, b.id));
  }
  if (calls.length) await env.DB.batch(calls);
  return { players, catchingUp, results, day };
}
const banned = (env, id) => env.DB.prepare("SELECT 1 FROM wager_bans WHERE player_id=?").bind(id).first();
const isPro = async (env, id) => !!(await env.DB.prepare("SELECT 1 FROM pros WHERE player_id=?").bind(id).first());
const PRO = "Pros are only on the leaderboard, so they can’t wager or react.";
const BANNED = "The organizer has banned you from wagers. Ask them about it.";
const BETS = `SELECT b.*, f.name AS from_name, t.name AS to_name, p.name AS pick_name, r.name AS rival_name, x.name AS third_name FROM bets b
  JOIN players f ON f.id = b.from_id JOIN players t ON t.id = b.to_id JOIN players p ON p.id = b.pick_id
  LEFT JOIN players r ON r.id = b.rival_id LEFT JOIN players x ON x.id = b.third_id`;

async function workoutsOf(env, player, monthOnly) {
  const { results } = await env.DB.prepare(
    `SELECT w.*, w.kind AS device_kind, ${REACTED} FROM workouts w WHERE player_id = ?1 ${monthOnly ? "AND local_date BETWEEN ?2 AND ?3" : ""}
     ORDER BY local_date DESC, start_ts DESC LIMIT 400`)
    .bind(...(monthOnly ? [player.id, RULES.start, RULES.end] : [player.id])).all();
  return scorePlayer(player, results);
}

/** Bytes of a JPEG sent as base64, or null if it isn't one or is too big. */
function readJpeg(base64, max) {
  try {
    const jpeg = Uint8Array.from(atob(String(base64)), (c) => c.charCodeAt(0));
    return jpeg[0] === 0xff && jpeg[1] === 0xd8 && jpeg.length <= max ? jpeg : null;
  } catch { return null; }
}
const jpegResponse = (blob, keep = 3600) => new Response(new Uint8Array(blob), { headers: {
  "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff", "Cache-Control": `private, max-age=${keep}`,
} });

async function saveManual(req, env) {
  const player = await requireOpenPlayer(req, env);
  const b = await readJson(req);
  if (!/^\d{4}-\d\d-\d\d$/.test(b.date || "") || Number.isNaN(Date.parse(b.date)) || b.date > today())
    throw new Problem(400, "Pick today or an earlier date.");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.start || "")) throw new Problem(400, "Enter the time you started.");
  if (!isKind(b.kind)) throw new Problem(400, "Pick an activity.");
  const minutes = Math.round(Number(b.minutes));
  if (!(minutes >= 1 && minutes <= 1440)) throw new Problem(400, "Enter how many minutes the workout lasted.");
  if (!Array.isArray(b.zones) || b.zones.length !== 5) throw new Problem(400, "This page is out of date. Reload it, then log the workout again.");
  if (b.zones.some((v) => v == null || v === "")) throw new Problem(400, "Enter your minutes in all five zones. Put 0 if there were none.");
  const zones = b.zones.map((v) => Math.round(Number(v)));
  if (!zones.every((v) => v >= 0)) throw new Problem(400, "Minutes can't be negative.");
  // Zones 3 to 5 score the same. The split is kept for trying out other point systems.
  const [z1, z2] = zones, z3 = zones[2] + zones[3] + zones[4];
  if (!isStrengthControl(b.kind) && z2 + z3 === 0) throw new Problem(400, "Enter your moderate or hard minutes.");
  // A little over is only rounding, once five numbers have each been rounded
  if (z2 + z3 > minutes || z1 + z2 + z3 > minutes + 2) throw new Problem(400, "Your zones can't add up to more than the workout.");

  // The browser sends the exact start; it must agree with the date and time on the form.
  const wall = Date.parse(`${b.date}T${b.start}:00Z`) / 1000;
  const start_ts = Math.round(Number(b.start_ts));
  if (!(Math.abs(start_ts - wall) <= 14 * 3600)) throw new Problem(400, "That start time doesn't look right.");
  if (start_ts + minutes * 60 > now() + 300) throw new Problem(400, "That workout hasn't finished yet. Check the start time and length.");

  if (!b.proof) throw new Problem(400, "Add a screenshot of the workout.");
  const jpeg = readJpeg(b.proof, MAX_PROOF);
  if (!jpeg) throw new Problem(400, "That screenshot couldn't be read. Try a different one.");
  const proof_id = random(16);
  await env.DB.prepare("INSERT INTO proofs (id, player_id, jpeg, created_at) VALUES (?,?,?,?)")
    .bind(proof_id, player.id, jpeg, now()).run();
  const changes = b.ai ? changesFrom(b.read, { ...b, minutes, z1, z2, z3: zones[2], z4: zones[3], z5: zones[4] }) : "";
  const confidence = ["high", "medium", "low"].includes(b.confidence) ? b.confidence : null;
  const note = b.ai
    ? `Read from a screenshot by AI${confidence ? `, ${confidence} confidence` : ""}${changes}`
    : "Typed in by hand";
  const ext_id = "manual:" + crypto.randomUUID();
  await env.DB.batch([saveWorkout(env, player, {
    ext_id, source: "manual", kind: b.kind, title: text(b.title, 60),
    local_date: b.date, start_ts, end_ts: start_ts + minutes * 60, manual_z2: z2, manual_z3: z3, note, proof_id,
  }), env.DB.prepare("INSERT INTO manual_zones (player_id, ext_id, z1, z2, z3, z4, z5) VALUES (?,?,?,?,?,?,?)").bind(player.id, ext_id, ...zones), touch(env, player.id)]);
  return json({ ok: true, id: ext_id });
}

/**
 * The five zones for the export, in minutes. zonesFrom says how far to trust them: "heart rate" is exact, "AI" and
 * "typed" were read off a chart, and "no split" is a manual entry from before all five were asked for.
 */
function exportZones(w) {
  const row = ([zone1, zone2, zone3, zone4, zone5], zonesFrom) => ({ zone1, zone2, zone3, zone4, zone5, zonesFrom });
  if (w.source !== "manual") return row(fiveZoneMinutes(w, w), w.hist === "{}" ? "no heart rate" : "heart rate");
  if (w.split3 == null) return row([w.easy, w.z2], "no split");
  return row([w.split1, w.split2, w.split3, w.split4, w.split5], w.note?.startsWith("Read from") ? "AI" : "typed");
}

/** What someone changed after the AI filled in the form, such as ", then edited by hand: hard minutes 45 → 47". */
function changesFrom(read, entry) {
  if (!read || typeof read !== "object") return entry.edited ? ", then edited by hand" : ""; // a page loaded before this existed
  const day = (v) => /^\d{4}-\d\d-\d\d$/.test(v) ? `${+v.slice(5, 7)}/${+v.slice(8)}` : null;
  const clock = (v) => { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(v); return m && `${m[1] % 12 || 12}:${m[2]} ${m[1] < 12 ? "AM" : "PM"}`; };
  const whole = (v) => /^\d{1,4}$/.test(v) ? String(+v) : null;
  const edited = [], added = [];
  for (const [key, name, show] of [["date", "date", day], ["start", "start time", clock], ["minutes", "length", whole],
    ...[1, 2, 3, 4, 5].map((n) => [`z${n}`, `zone ${n} minutes`, whole])]) {
    const was = show(String(read[key] ?? "")), is = show(String(entry[key]));
    if (was == null) added.push(name);
    else if (was !== is) edited.push(`${name} ${was} → ${is}`);
  }
  return (edited.length ? `, then edited by hand: ${edited.join(", ")}` : "") + (added.length ? `. Not in the AI’s answer, added by hand: ${added.join(", ")}` : "");
}

/** Rows from several people, each scored with their own zones, newest first. */
const feedItems = (rows, me) => [...Map.groupBy(rows, (w) => w.player_id).values()]
  .flatMap((list) => {
    const s = scorePlayer(list[0], list), d = describe(s.thresholds);
    return s.workouts.filter((w) => !w.duplicate).map((w) => ({ owner: w.player_id, name: w.name, photo: w.photo, mine: w.player_id === me || undefined, ...d(w) }));
  })
  .sort((a, b) => b.start - a.start);

/** Adds reactions to feed items, as {fire: {mine, names}}. names leaves out whoever is asking. */
async function withReactions(env, items, me) {
  if (!items.length) return items;
  const dates = items.map((w) => w.date).sort();
  const { results } = await env.DB.prepare(
    `SELECT r.owner_id, r.ext_id, r.kind, r.player_id, p.name FROM workouts w
     JOIN reactions r ON r.owner_id = w.player_id AND r.ext_id = w.ext_id JOIN players p ON p.id = r.player_id
     WHERE w.local_date BETWEEN ? AND ? AND r.player_id NOT IN (SELECT player_id FROM pros) ORDER BY r.at, r.player_id`).bind(dates[0], dates.at(-1)).all();
  const by = Map.groupBy(results, (r) => `${r.owner_id}|${r.ext_id}`);
  for (const w of items) {
    w.reactions = {};
    for (const r of by.get(`${w.owner}|${w.id}`) ?? []) {
      const one = (w.reactions[r.kind] ??= { mine: false, names: [] });
      if (r.player_id === me) one.mine = true; else one.names.push(r.name);
    }
  }
  return items;
}

/** Whose workouts the feed shows: one person's if asked, which is how a pro sees their own, or else everyone's but the pros'. */
const SHOWN = (n) => `(w.player_id = ?${n} OR (?${n} IS NULL AND w.player_id NOT IN (SELECT player_id FROM pros)))`;

const routes = {
  "GET /api/board": async (req, env) => {
    const player = await requireMember(req, env);
    // me lets the page mark your own row. It's null for the organizer, who isn't a player.
    return json({ ...(await board(env)), me: player?.id ?? null });
  },

  "GET /api/player": async (req, env, url) => {
    await requireMember(req, env);
    const player = await env.DB.prepare("SELECT * FROM players WHERE id=?").bind(Number(url.searchParams.get("id")) || 0).first();
    if (!player) throw new Problem(404, "That person isn't on the leaderboard.");
    const s = await workoutsOf(env, player, true);
    return json({ rules: publicRules(), workouts: s.workouts.map(describe(s.thresholds)) });
  },

  // Everyone's workouts, a few active days at a time. ?before=2027-01-10 gets the days earlier than that.
  // ?mine=1 leaves only the workouts of whoever is asking.
  // ?pre=1 gets the newest test workouts from before the contest instead.
  // names is everyone who has joined, so the page can shorten names without mixing two people up.
  "GET /api/feed": async (req, env, url) => {
    const viewer = (await requireMember(req, env))?.id ?? null, only = url.searchParams.has("mine") ? viewer : null;
    const me = viewer && (await isPro(env, viewer)) ? null : viewer; // a pro gets no reaction buttons, like the organizer
    if (url.searchParams.has("pre")) {
      const { results } = await env.DB.prepare(
        `SELECT w.*, w.kind AS device_kind, ${REACTED}, p.name, p.hr_max, p.hr_rest, f.photo_id AS photo FROM workouts w JOIN players p ON p.id = w.player_id LEFT JOIN profiles f ON f.player_id = p.id
         WHERE w.local_date < ?1 AND ${SHOWN(2)} ORDER BY w.start_ts DESC LIMIT ${PRE_LIMIT + 1}`).bind(RULES.start, only).all();
      return json({ me, workouts: await withReactions(env, feedItems(results.slice(0, PRE_LIMIT), viewer), me), more: results.length > PRE_LIMIT });
    }
    const names = (await env.DB.prepare("SELECT name FROM players WHERE id NOT IN (SELECT player_id FROM pros) ORDER BY id").all()).results.map((p) => p.name);
    const asked = url.searchParams.get("before");
    const before = /^\d{4}-\d\d-\d\d$/.test(asked || "") ? asked : "9999-12-31";
    const { results: days } = await env.DB.prepare(
      `SELECT DISTINCT local_date AS d FROM workouts w WHERE local_date BETWEEN ?1 AND ?2 AND local_date < ?3 AND ${SHOWN(4)}
       ORDER BY d DESC LIMIT ${FEED_DAYS + 1}`).bind(RULES.start, RULES.end, before, only).all();
    const shown = days.slice(0, FEED_DAYS).map((r) => r.d);
    if (!shown.length) return json({ rules: publicRules(), me, names, days: [], more: false });
    const { results } = await env.DB.prepare(
      `SELECT w.*, w.kind AS device_kind, ${REACTED}, p.name, p.hr_max, p.hr_rest, f.photo_id AS photo FROM workouts w JOIN players p ON p.id = w.player_id LEFT JOIN profiles f ON f.player_id = p.id
       WHERE w.local_date BETWEEN date(?1, '-1 day') AND date(?2, '+1 day') AND w.local_date BETWEEN ?3 AND ?4
         AND ${SHOWN(5)}`)
      .bind(shown.at(-1), shown[0], RULES.start, RULES.end, only).all(); // a day either side, to catch copies that straddle midnight
    const items = feedItems(results, viewer).filter((w) => shown.includes(w.date));
    const by = Map.groupBy(await withReactions(env, items, me), (w) => w.date);
    return json({
      rules: publicRules(), me, names,
      days: shown.filter((d) => by.has(d)).map((d) => ({ date: d, workouts: by.get(d) })),
      next: shown.at(-1), more: days.length > FEED_DAYS,
    });
  },

  "GET /api/proof": async (req, env, url) => {
    await requireMember(req, env);
    const row = await env.DB.prepare("SELECT jpeg FROM proofs WHERE id=?").bind(url.searchParams.get("id") || "").first();
    if (!row) throw new Problem(404, "That screenshot is gone.");
    return jpegResponse(row.jpeg);
  },

  "GET /api/photo": async (req, env, url) => {
    await requireMember(req, env);
    const row = await env.DB.prepare("SELECT photo FROM profiles WHERE photo_id=?").bind(url.searchParams.get("id") || "").first();
    if (!row) throw new Problem(404, "That photo is gone.");
    return jpegResponse(row.photo, 31536000); // a new photo gets a new id
  },

  "GET /api/rules": async () => json({ rules: publicRules() }, 200, { "Cache-Control": "public, max-age=60" }),

  "POST /api/join": async (req, env) => {
    const body = await readJson(req);
    if (!env.JOIN_CODE) throw new Problem(503, "The organizer hasn't set an invite code yet.");
    if (!(await same(text(body.code, 100), env.JOIN_CODE.trim()))) throw new Problem(403, "That invite code isn't right.");
    if (isClosed()) throw new Problem(403, CLOSED);
    if (body.accept !== RULES.termsVersion) throw new Problem(400, "Read and accept the terms to join.");
    const name = text(body.name, 24);
    if (!name) throw new Problem(400, "Enter the name you want on the leaderboard.");
    if (!isWatch(body.watch)) throw new Problem(400, "Pick your watch. You need an Apple Watch or a Garmin to play.");
    const hr = heartRates(body);
    const token = random(20);
    try {
      const hash = await sha256(token);
      await env.DB.batch([
        env.DB.prepare("INSERT INTO players (name, token_hash, hr_max, hr_rest, created_at) VALUES (?,?,?,?,?)")
          .bind(name, hash, hr.hr_max, hr.hr_rest, now()),
        env.DB.prepare("INSERT OR REPLACE INTO acceptances (player_id, version, at) SELECT id, ?, ? FROM players WHERE token_hash = ?")
          .bind(RULES.termsVersion, now(), hash),
        env.DB.prepare("INSERT OR REPLACE INTO watches (player_id, watch) SELECT id, ? FROM players WHERE token_hash = ?").bind(body.watch, hash),
        env.DB.prepare("INSERT OR REPLACE INTO links (player_id, token) SELECT id, ? FROM players WHERE token_hash = ?").bind(token, hash),
      ]);
    } catch (e) {
      if (/UNIQUE/.test(e.message)) throw new Problem(409, "Someone already joined with that name.");
      throw e;
    }
    return json({ token });
  },

  "GET /api/me": async (req, env, url) => {
    const player = await requireSelf(req, env);
    // Picks up anyone who joined before links were kept
    await env.DB.prepare("INSERT OR IGNORE INTO links (player_id, token) VALUES (?,?)").bind(player.id, bearer(req)).run();
    const [s, log, c, detail, watch, profile] = await Promise.all([
      workoutsOf(env, player, false),
      env.DB.prepare("SELECT at, ok, note FROM sync_log WHERE player_id=? ORDER BY at DESC, rowid DESC").bind(player.id).all(),
      serverSecret(env).then((k) => credentials(k, player)),
      env.DB.prepare("SELECT detail FROM sync_detail WHERE player_id=?").bind(player.id).first(),
      env.DB.prepare("SELECT watch FROM watches WHERE player_id=?").bind(player.id).first(),
      env.DB.prepare("SELECT goal, photo_id FROM profiles WHERE player_id=?").bind(player.id).first(),
    ]);
    return json({
      rules: publicRules(),
      player: { id: player.id, name: player.name, hr_max: player.hr_max, hr_rest: player.hr_rest, watch: watch?.watch ?? "apple", goal: profile?.goal ?? null, photo: profile?.photo_id ?? null },
      thresholds: s.thresholds, total: s.total, days: s.days,
      zones: fiveZones(player),
      canEditHeartRates: today() < RULES.start,
      rungap: { url: url.origin + c.path, passkey: c.passkey, log: log.results, detail: detail && JSON.parse(detail.detail) },
      shortcut: { url: url.origin + c.shortcut },
      workouts: s.workouts.map(describe(s.thresholds)),
    });
  },

  // Only ever about whoever is asking, so there is no id to pass. Nobody else gets heart rate totals, the organizer included.
  "GET /api/stats": async (req, env) => {
    const player = await requireSelf(req, env);
    const { players, catchingUp, results, day } = await settle(env);
    const scored = await workoutsOf(env, player, true);
    const bets = results.filter((b) => b.status === "done");
    return json({ rules: publicRules(), catchingUp, ...personalStats({ player, pro: await isPro(env, player.id), scored, players, bets, today: day, now: Date.now() }) });
  },

  "POST /api/me": async (req, env) => {
    const player = await requirePlayer(req, env);
    if (today() >= RULES.start) throw new Problem(403, "Heart rates locked when the month started. Ask the organizer.");
    const hr = heartRates(await readJson(req));
    await env.DB.batch([
      env.DB.prepare("UPDATE players SET hr_max=?, hr_rest=? WHERE id=?").bind(hr.hr_max, hr.hr_rest, player.id), touch(env, player.id)]);
    return json({ thresholds: thresholds(hr) });
  },

  "POST /api/profile": async (req, env) => {
    const player = await requirePlayer(req, env), b = await readJson(req);
    const name = text(b.name, 24), goal = text(b.goal) || null;
    if (!name) throw new Problem(400, "Enter the name you want on the leaderboard.");
    try {
      await env.DB.batch([
        env.DB.prepare("UPDATE players SET name=? WHERE id=?").bind(name, player.id),
        env.DB.prepare("INSERT INTO profiles (player_id, goal) VALUES (?,?) ON CONFLICT(player_id) DO UPDATE SET goal=excluded.goal").bind(player.id, goal)]);
    } catch (e) {
      if (/UNIQUE/.test(e.message)) throw new Problem(409, "Someone else already has that name.");
      throw e;
    }
    return json({ ok: true });
  },

  "POST /api/photo": async (req, env) => {
    const player = await requirePlayer(req, env), { photo } = await readJson(req);
    const jpeg = photo == null ? null : readJpeg(photo, MAX_PHOTO);
    if (photo != null && !jpeg) throw new Problem(400, "That photo couldn't be read. Try a different one.");
    await env.DB.prepare("INSERT INTO profiles (player_id, photo_id, photo) VALUES (?,?,?) ON CONFLICT(player_id) DO UPDATE SET photo_id=excluded.photo_id, photo=excluded.photo")
      .bind(player.id, jpeg && random(16), jpeg).run();
    return json({ ok: true });
  },

  // Accepting newer terms than the ones they joined under. Accepting twice keeps the first time.
  "POST /api/terms": async (req, env) => {
    const player = await requirePlayer(req, env), { accept } = await readJson(req);
    if (accept !== RULES.termsVersion) throw new Problem(409, "The terms just changed again. Reload the page and read the latest.");
    await env.DB.prepare(`INSERT INTO acceptances (player_id, version, at) VALUES (?,?,?)
      ON CONFLICT(player_id) DO UPDATE SET version=excluded.version, at=excluded.at WHERE version <> excluded.version`).bind(player.id, accept, now()).run();
    return json({ ok: true });
  },

  "POST /api/watch": async (req, env) => {
    const player = await requirePlayer(req, env), { watch } = await readJson(req);
    if (!isWatch(watch)) throw new Problem(400, "Pick Apple Watch or Garmin.");
    await env.DB.prepare("INSERT OR REPLACE INTO watches (player_id, watch) VALUES (?,?)").bind(player.id, watch).run();
    return json({ ok: true });
  },

  // Fix an activity type the watch got wrong. The original stays on record and is shown.
  "POST /api/kind": async (req, env) => {
    const player = await requireOpenPlayer(req, env);
    const { id, kind } = await readJson(req);
    if (!isKind(kind)) throw new Problem(400, "Pick an activity.");
    await env.DB.batch([
      env.DB.prepare("UPDATE workouts SET kind_override = CASE WHEN kind = ?1 THEN NULL ELSE ?1 END WHERE player_id=?2 AND ext_id=?3")
        .bind(kind, player.id, String(id)), touch(env, player.id)]);
    return json({ ok: true });
  },

  // Tap a reaction on or off. Still open after entries close, so people can react to the last day, except fires, which change points.
  "POST /api/react": async (req, env) => {
    const me = await requireSelf(req, env), { owner, id, kind, on } = await readJson(req);
    if (!Object.hasOwn(REACTIONS, kind)) throw new Problem(400, "Pick a reaction.");
    if (await isPro(env, me.id)) throw new Problem(403, PRO);
    if (kind === "fire" && isClosed()) throw new Problem(403, FIRES_LOCKED);
    const key = [Number(owner) || 0, String(id), me.id, kind];
    await (on
      ? env.DB.prepare(`INSERT OR IGNORE INTO reactions (owner_id, ext_id, player_id, kind, at)
          SELECT player_id, ext_id, ?3, ?4, ?5 FROM workouts WHERE player_id=?1 AND ext_id=?2`).bind(...key, now())
      : env.DB.prepare("DELETE FROM reactions WHERE owner_id=? AND ext_id=? AND player_id=? AND kind=?").bind(...key)).run();
    if (kind !== "skull") await env.DB.prepare("UPDATE scores SET rev = rev + 1 WHERE player_id=?").bind(key[0]).run();
    return json({ ok: true });
  },

  "POST /api/manual": saveManual,

  "POST /api/manual/delete": async (req, env) => {
    const player = await requireOpenPlayer(req, env);
    const id = String((await readJson(req)).id);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM proofs WHERE id = (SELECT proof_id FROM workouts WHERE player_id=? AND ext_id=? AND voided IS NULL)").bind(player.id, id),
      env.DB.prepare("DELETE FROM workouts WHERE player_id=? AND ext_id=? AND source='manual' AND voided IS NULL").bind(player.id, id),
      env.DB.prepare("DELETE FROM reactions WHERE owner_id=?1 AND ext_id=?2 AND NOT EXISTS (SELECT 1 FROM workouts WHERE player_id=?1 AND ext_id=?2)").bind(player.id, id),
      env.DB.prepare("DELETE FROM manual_zones WHERE player_id=?1 AND ext_id=?2 AND NOT EXISTS (SELECT 1 FROM workouts WHERE player_id=?1 AND ext_id=?2)").bind(player.id, id),
      touch(env, player.id),
    ]);
    return json({ ok: true });
  },

  // .fit or Garmin .zip, from the upload button or garmin_sync.py
  "POST /api/ingest/file": async (req, env) => {
    const player = await requireOpenPlayer(req, env);
    const bytes = await readBytes(req);
    let w;
    try { w = parseFit(await openFit(bytes), RULES.timezone); }
    catch (e) { throw new Problem(400, e instanceof RangeError ? "That file looks damaged." : e.message); }
    w.source = req.headers.get("X-Source") === "garmin" ? "garmin" : "file";
    w.kind = kindOr(w.kind);
    await env.DB.batch([saveWorkout(env, player, w), touch(env, player.id)]);
    const z = scorePlayer(player, [w]).workouts[0];
    return json({ type: KINDS[w.kind], date: w.local_date, z2: z.z2, z3: z.z3 });
  },

  // Health Auto Export posts here (backup route)
  "POST /api/ingest/health": async (req, env) => {
    const player = await requireOpenPlayer(req, env);
    const workouts = parseHealthExport(await readJson(req));
    if (!workouts) throw new Problem(400, "No workouts found. Set the data type to Workouts and the format to JSON.");
    if (workouts.length) await env.DB.batch([...workouts.slice(0, 200).map((w) => saveWorkout(env, player, w)), touch(env, player.id)]);
    return json({ saved: Math.min(workouts.length, 200) });
  },

  "GET /api/bets": async (req, env) => {
    const me = await requireMember(req, env);
    const out = new Set((await env.DB.prepare("SELECT player_id FROM wager_bans").all()).results.map((r) => r.player_id));
    const { players, catchingUp, results, day } = await settle(env);
    const pros = new Set((await env.DB.prepare("SELECT player_id FROM pros").all()).results.map((r) => r.player_id));
    const show = (b) => ({
      id: b.id, kind: b.kind, text: describeBet(b), from: { id: b.from_id, name: b.from_name, has: b.pick_name, score: b.from_score }, to: { id: b.to_id, name: b.to_name, has: b.rival_name, score: b.to_score },
      others: b.kind !== "duel" || b.pick_id !== b.from_id || b.rival_id !== b.to_id, // about somebody else
      metric: b.metric && METRICS[b.metric].label, target: b.target, flip: !!b.flip, podium: b.podium && JSON.parse(b.podium),
      onPoints: b.kind === "duel" && !!(b.winner ?? b.ahead) && b.from_score === b.to_score,
      since: b.since, start: b.start_date, end: b.end_date,
      amount: b.amount, toAmount: b.to_amount, status: b.status, ahead: b.ahead, winner: b.winner, cancelBy: b.cancel_by,
    });
    // An offer is between two people until it's accepted, and lapses on the day it would have started
    const offer = (b) => b.start_date > day && me;
    const done = results.filter((b) => b.status === "done");
    return json({
      rules: publicRules(), me: me && !pros.has(me.id) ? me.id : null, banned: !!me && out.has(me.id), periods: periods(day),
      metrics: Object.entries(METRICS).map(([key, m]) => ({ key, label: m.label, group: m.group })),
      races: Object.entries(RACES).map(([key, r]) => ({ key, label: r.label, need: r.need, ordered: !!r.ordered })),
      people: players.map((p) => ({ id: p.id, name: p.name, photo: p.photo ?? null, banned: out.has(p.id) })).sort((a, b) => a.name.localeCompare(b.name)), catchingUp,
      waiting: results.filter((b) => b.status === "offered" && offer(b) && b.to_id === me.id).map(show),
      sent: results.filter((b) => ["offered", "declined"].includes(b.status) && offer(b) && b.from_id === me.id).map(show),
      open: results.filter((b) => b.status === "accepted").sort((a, b) => a.end_date.localeCompare(b.end_date)).map(show),
      done: done.sort((a, b) => b.end_date.localeCompare(a.end_date)).map(show), ranking: ranking(done).filter((r) => !pros.has(r.id)),
    });
  },

  // What every page's bars need: how many challenges wait on this person's answer, their photo,
  // and the version of the terms they still have to accept, if they haven't accepted the latest
  "GET /api/bets/waiting": async (req, env) => {
    const me = await requireMember(req, env);
    if (!me) return json({ waiting: 0, me: null }); // the organizer has no wagers or profile
    const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM bets WHERE (to_id=?1 AND status='offered' AND start_date > ?2)
      OR (status='accepted' AND cancel_by IS NOT NULL AND cancel_by <> ?1 AND (from_id=?1 OR to_id=?1))`).bind(me.id, today()).first();
    const f = await env.DB.prepare("SELECT photo_id FROM profiles WHERE player_id=?").bind(me.id).first();
    const accepted = await env.DB.prepare("SELECT version FROM acceptances WHERE player_id=?").bind(me.id).first();
    const terms = accepted?.version === RULES.termsVersion || isClosed() ? null : RULES.termsVersion;
    return json({ waiting: r.n, me: { name: me.name, photo: f?.photo_id ?? null }, terms });
  },

  "POST /api/bets": async (req, env) => {
    const me = await requirePlayer(req, env), b = await readJson(req);
    if (await banned(env, me.id)) throw new Problem(403, BANNED);
    if (await isPro(env, me.id)) throw new Problem(403, PRO);
    const to = await env.DB.prepare("SELECT id FROM players WHERE id=? AND id NOT IN (SELECT player_id FROM pros)").bind(Number(b.to) || 0).first();
    if (!to || to.id === me.id) throw new Problem(400, "Pick someone to wager against.");
    if (await banned(env, to.id)) throw new Problem(400, "That person can’t take wagers right now.");
    const kind = b.kind ?? "duel", flip = kind !== "duel" && !!b.flip, race = kind === "race" && Object.hasOwn(RACES, b.race) ? RACES[b.race] : null;
    if (!["duel", "goal", "race"].includes(kind)) throw new Problem(400, "Pick a kind of wager.");
    if (kind === "race" ? !race : !Object.hasOwn(METRICS, b.metric)) throw new Problem(400, "Pick what you’re wagering on.");
    const open = periods(today()), when = open.find((x) => x.key === b.period);
    if (!open.length) throw new Problem(403, "The contest is over, so there’s nothing left to wager on.");
    if (!when) throw new Problem(400, "Pick a week that hasn’t started yet, or the whole month.");

    // Who it's about, and that nobody gains by doing badly themselves
    const who = kind === "duel" ? [Number(b.pick || me.id), Number(b.rival || to.id)] : [b.pick, b.rival, b.third].slice(0, race?.need ?? 1).map(Number);
    if (new Set(who).size !== who.length) throw new Problem(400, "Pick a different person each time.");
    const real = await env.DB.prepare(`SELECT COUNT(*) AS n FROM players WHERE id IN (${who.map(() => "?").join()}) AND id NOT IN (SELECT player_id FROM pros)`).bind(...who.map((x) => x || 0)).first();
    if (real.n !== who.length) throw new Problem(400, "Pick who it’s about.");
    const against = kind === "duel" ? who[0] === to.id || who[1] === me.id : who.includes(flip ? me.id : to.id);
    if (against) throw new Problem(400, "Nobody can wager on themselves to lose. Change your pick, or who you’re wagering with.");

    const { since, start, end } = when;
    const amount = Number(b.amount), toAmount = Number(b.toAmount || b.amount), target = kind === "goal" ? Number(b.target) : null;
    if ([amount, toAmount].some((n) => !Number.isInteger(n) || n < 1 || n > MAX_TOKENS)) throw new Problem(400, "Enter a whole number of tokens, 1 or more.");
    if (kind === "goal") {
      if (!Number.isInteger(target) || target < 1 || target > 1000000) throw new Problem(400, "Enter the goal as a whole number, 1 or more.");
      const span = Math.round((Date.parse(end) - Date.parse(since)) / 864e5) + 1;
      if (["active", "streak"].includes(b.metric) && target > span) throw new Problem(400, `There are only ${span} days in that. Pick a smaller number.`);
      const p = since <= today() && (await board(env)).players.find((x) => x.id === who[0]);
      if (p && measure(p.days, b.metric, since, end) >= target) throw new Problem(400, `${p.name} is already there. Pick a bigger number.`);
    }
    const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM bets WHERE from_id=? AND status='offered' AND start_date > ?").bind(me.id, today()).first();
    if (n >= 20) throw new Problem(429, "You have 20 challenges waiting for an answer. Take one back first.");
    await env.DB.prepare("INSERT INTO bets (from_id, to_id, kind, metric, race, target, flip, pick_id, rival_id, third_id, since, start_date, end_date, amount, to_amount, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'offered',?)")
      .bind(me.id, to.id, kind, race ? null : b.metric, race ? b.race : null, target, flip ? 1 : 0, who[0], who[1] ?? null, who[2] ?? null, since, start, end, amount, toAmount, now()).run();
    return json({ ok: true });
  },

  // Each change only happens from the state it makes sense in, so two taps at once can't disagree
  "POST /api/bets/answer": async (req, env) => {
    const me = await requirePlayer(req, env), { id, answer } = await readJson(req);
    const b = await env.DB.prepare("SELECT * FROM bets WHERE id=? AND (from_id=? OR to_id=?)").bind(Number(id) || 0, me.id, me.id).first();
    if (!b) throw new Problem(404, "That wager isn’t there anymore.");
    if (answer === "accept" && await banned(env, me.id)) throw new Problem(403, BANNED);
    const change = (set, was) => env.DB.prepare(`UPDATE bets SET ${set} WHERE id=? AND status='${was}'`);
    if (b.status === "offered" && b.start_date <= today()) throw new Problem(409, "Too late. That wager would have started already.");
    if (b.status === "offered" && b.to_id === me.id && ["accept", "decline"].includes(answer)) await change(answer === "accept" ? "status='accepted'" : "status='declined'", "offered").bind(b.id).run();
    else if (b.status === "offered" && b.from_id === me.id && answer === "cancel") await change("status='cancelled'", "offered").bind(b.id).run();
    else if (b.status === "accepted" && ["cancel", "keep"].includes(answer)) {
      if (hasEnded(b.end_date, today())) throw new Problem(409, "That wager is already decided.");
      if (answer === "keep") await change("cancel_by=NULL", "accepted").bind(b.id).run();
      else if (b.cancel_by && b.cancel_by !== me.id) await change("status='cancelled'", "accepted").bind(b.id).run();
      else await change("cancel_by=?", "accepted").bind(me.id, b.id).run();
    } else throw new Problem(409, "That wager has changed. Refresh and look again.");
    return json({ ok: true });
  },

  "POST /api/admin": async (req, env) => {
    if (!(await same(bearer(req), env.ADMIN_KEY?.trim()))) throw new Problem(401, "That organizer key isn't right.");
    const b = await readJson(req);
    const id = Number(b.id);
    if (b.action === "list") {
      const { results } = await env.DB.prepare(
        `SELECT p.id, p.name, p.hr_max, p.hr_rest, COUNT(w.ext_id) AS workouts, MAX(w.updated_at) AS updated,
                COALESCE(SUM(w.source='manual'), 0) AS manual,
                (SELECT token FROM links k WHERE k.player_id = p.id) AS token,
                EXISTS (SELECT 1 FROM wager_bans g WHERE g.player_id = p.id) AS wagerBan,
                EXISTS (SELECT 1 FROM pros x WHERE x.player_id = p.id) AS pro,
                (SELECT version FROM acceptances a WHERE a.player_id = p.id) AS termsVersion,
                (SELECT at FROM acceptances a WHERE a.player_id = p.id) AS termsAt,
                (SELECT note FROM sync_log l WHERE l.player_id = p.id AND l.ok = 0
                   AND l.at >= COALESCE((SELECT MAX(at) FROM sync_log g WHERE g.player_id = p.id AND g.ok = 1), 0)
                 ORDER BY at DESC LIMIT 1) AS problem
         FROM players p LEFT JOIN workouts w ON w.player_id = p.id GROUP BY p.id ORDER BY p.name`).all();
      return json({ players: results, invite: env.JOIN_CODE?.trim() || null });
    }
    if (b.action === "heart") {
      const hr = heartRates(b);
      await env.DB.batch([
        env.DB.prepare("UPDATE players SET hr_max=?, hr_rest=? WHERE id=?").bind(hr.hr_max, hr.hr_rest, id), touch(env, id)]);
      return json({ ok: true });
    }
    if (b.action === "link") {
      const token = random(20);
      await env.DB.batch([env.DB.prepare("UPDATE players SET token_hash=? WHERE id=?").bind(await sha256(token), id),
        env.DB.prepare("INSERT OR REPLACE INTO links (player_id, token) SELECT id, ? FROM players WHERE id=?").bind(token, id)]);
      return json({ token });
    }
    if (b.action === "void") {
      const reason = b.reason == null ? null : text(b.reason, 120) || "Voided by the organizer";
      await env.DB.batch([
        env.DB.prepare("UPDATE workouts SET voided=? WHERE player_id=? AND ext_id=?").bind(reason, id, String(b.workout)), touch(env, id)]);
      return json({ ok: true });
    }
    if (b.action === "export") {
      const { results } = await env.DB.prepare(`SELECT w.*, w.kind AS device_kind, ${REACTED}, p.name, p.hr_max, p.hr_rest, EXISTS (SELECT 1 FROM pros x WHERE x.player_id = p.id) AS pro,
        m.z1 AS split1, m.z2 AS split2, m.z3 AS split3, m.z4 AS split4, m.z5 AS split5
        FROM workouts w JOIN players p ON p.id = w.player_id LEFT JOIN manual_zones m ON m.player_id = w.player_id AND m.ext_id = w.ext_id ORDER BY w.local_date, p.name`).all();
      const rows = [...Map.groupBy(results, (w) => w.player_id).values()].flatMap((list) =>
        {
          const s = scorePlayer(list[0], list), d = describe(s.thresholds);
          return s.workouts.map((w) => ({ name: w.name, pro: !!w.pro, title: w.title, ...d(w), ...exportZones(w) }));
        });
      return json({ rows });
    }
    // A ban also cancels everything of theirs that isn't decided yet
    if (b.action === "ban") {
      await env.DB.batch(b.on
        ? [env.DB.prepare("INSERT OR IGNORE INTO wager_bans (player_id, at) SELECT id, ? FROM players WHERE id=?").bind(now(), id),
          env.DB.prepare("UPDATE bets SET status='cancelled' WHERE status IN ('offered','accepted') AND (from_id=?1 OR to_id=?1)").bind(id)]
        : [env.DB.prepare("DELETE FROM wager_bans WHERE player_id=?").bind(id)]);
      return json({ ok: true });
    }
    // Wagers they are any part of can't be decided anymore, so those are cancelled. Everyone is scored again, since a pro's kudos don't count.
    if (b.action === "pro") {
      await env.DB.batch([...(b.on
        ? [env.DB.prepare("INSERT OR IGNORE INTO pros (player_id, at) SELECT id, ? FROM players WHERE id=?").bind(now(), id),
          env.DB.prepare("UPDATE bets SET status='cancelled' WHERE status IN ('offered','accepted') AND ?1 IN (from_id, to_id, pick_id, rival_id, third_id)").bind(id)]
        : [env.DB.prepare("DELETE FROM pros WHERE player_id=?").bind(id)]),
      env.DB.prepare("UPDATE scores SET rev = rev + 1")]);
      return json({ ok: true });
    }
    if (b.action === "bet") {
      await env.DB.prepare("UPDATE bets SET status='cancelled' WHERE id=?").bind(id).run();
      return json({ ok: true });
    }
    if (b.action === "remove") {
      await env.DB.batch(["workouts", "manual_zones", "proofs", "sync_log", "sync_detail", "scores", "acceptances", "watches", "wager_bans", "pros", "links", "profiles"].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE player_id=?`).bind(id))
        .concat(env.DB.prepare("DELETE FROM reactions WHERE ?1 IN (owner_id, player_id)").bind(id), env.DB.prepare("DELETE FROM bets WHERE ?1 IN (from_id, to_id, pick_id, rival_id, third_id)").bind(id), env.DB.prepare("DELETE FROM players WHERE id=?").bind(id)));
      await env.DB.prepare("UPDATE scores SET rev = rev + 1").run(); // their fires are gone too
      return json({ ok: true });
    }
    throw new Problem(400, "Unknown action.");
  },
};

/** POST /api/rungap/<player>-<private code> */
async function rungap(req, env, url) {
  const id = Number(url.pathname.split("/")[3]?.split("-")[0]) || 0;
  const player = await env.DB.prepare("SELECT * FROM players WHERE id=?").bind(id).first();
  const c = player && (await credentials(await serverSecret(env), player));
  if (!c || !(await same(url.pathname, c.path))) throw new Problem(401, "That upload address isn't valid. Copy it again from your page.");
  if (req.method !== "POST") return json({ ok: true }); // in case the app checks the address first
  if (isClosed()) {
    await logSync(env, player, false, CLOSED);
    throw new Problem(403, CLOSED);
  }
  const bytes = await readBytes(req);
  if (!(await signatureOk(req.headers.get("X-RunGap-HMAC-SHA256"), c.passkey, bytes))) {
    await logSync(env, player, false, "The passkey didn't match. Copy it again from this page into RunGap.");
    throw new Problem(401, "The passkey doesn't match.");
  }
  let w;
  const detail = { signed: req.headers.has("X-RunGap-HMAC-SHA256"), type: (req.headers.get("Content-Type") || "").split(";")[0], bytes: bytes.length };
  const keepDetail = () => env.DB.prepare("INSERT OR REPLACE INTO sync_detail (player_id, at, detail) VALUES (?,?,?)")
    .bind(player.id, now(), JSON.stringify(detail)).run();
  try { w = await parseDelivery(bytes, req.headers.get("Content-Type"), RULES.timezone, detail); }
  catch (e) {
    const why = e instanceof RangeError ? "The file looks damaged." : e.message;
    await Promise.all([logSync(env, player, false, why), keepDetail()]);
    throw new Problem(400, why);
  }
  await env.DB.batch([saveWorkout(env, player, w), touch(env, player.id)]);
  await keepDetail();
  await logSync(env, player, true, `${KINDS[w.kind]} on ${w.local_date}${JSON.stringify(w.hist) === "{}" ? ", but with no heart rate" : ""}`);
  return json({ ok: true });
}

/** POST /api/ingest/shortcut/<player>-<private code> */
async function shortcut(req, env, url) {
  const id = Number(url.pathname.split("/")[4]?.split("-")[0]) || 0;
  const player = await env.DB.prepare("SELECT * FROM players WHERE id=?").bind(id).first();
  const c = player && (await credentials(await serverSecret(env), player));
  if (!c || !(await same(url.pathname, c.shortcut))) throw new Problem(401, "That upload address isn't valid. Copy it again from your page.", "bad_address");
  if (req.method !== "POST") throw new Problem(405, "Send workouts with POST.", "not_post");
  if (isClosed()) throw new Problem(403, CLOSED, "closed");
  let body;
  try { body = await readJson(req); }
  catch (e) { throw new Problem(e.status ?? 400, e.message, e.status === 413 ? "too_big" : "bad_json"); }
  let w;
  try { w = parseShortcut(body); }
  catch (e) { throw new Problem(400, e.message, e.code); }
  if (w.end_ts > now() + 300) throw new Problem(400, "That workout ends in the future. Check the phone's clock.", "future_end");
  // Same start, different end: the start automation didn't run, and this would replace the earlier workout
  const before = await env.DB.prepare("SELECT end_ts FROM workouts WHERE player_id=? AND ext_id=?").bind(player.id, w.ext_id).first();
  if (before && Math.abs(before.end_ts - w.end_ts) > 300)
    throw new Problem(409, "A workout with that start time is already saved. The start automation probably didn't run this time.", "start_conflict");
  await env.DB.batch([saveWorkout(env, player, w), touch(env, player.id)]);
  const z = scorePlayer(player, [w]).workouts[0];
  return json({ ok: true, message: `Saved ${KINDS[w.kind]} on ${w.local_date}: ${z.z3} min hard, ${z.z2} min moderate.` });
}

export default {
  // Midnight Pacific and closing time, from wrangler.jsonc. board() rescoring a few people at a time is why this may go round again.
  async scheduled(_, env) {
    await ensureSchema(env.DB);
    for (let i = 0; i < 6 && (await settle(env)).catchingUp; i++);
  },
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try {
      await ensureSchema(env.DB);
      if (url.pathname.startsWith("/api/rungap/")) return await rungap(req, env, url);
      if (url.pathname.startsWith("/api/ingest/shortcut/")) return await shortcut(req, env, url);
      const route = routes[`${req.method} ${url.pathname}`];
      return route ? await route(req, env, url) : json({ error: "Not found." }, 404);
    } catch (e) {
      if (e instanceof Problem) return json({ error: e.message, ...(e.code && { code: e.code }) }, e.status);
      console.error(e);
      return json({ error: "Something broke on the server. Try again in a minute." }, 500);
    }
  },
};
