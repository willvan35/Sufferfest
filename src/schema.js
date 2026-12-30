// Tables are created on first use, so there is no database step when deploying.
export const TABLES = [
  `CREATE TABLE IF NOT EXISTS players (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    token_hash TEXT NOT NULL UNIQUE,
    hr_max INTEGER NOT NULL,
    hr_rest INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  // hist is {"bpm": seconds}: never a heart rate trace and never GPS. Keeping it instead of
  // points means the rules can change mid-month and everything re-scores.
  `CREATE TABLE IF NOT EXISTS workouts (
    player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    ext_id TEXT NOT NULL,
    source TEXT NOT NULL,          -- rungap | garmin | file | apple | shortcut | manual
    kind TEXT NOT NULL,            -- activity type from the device, see activity.js
    kind_override TEXT,            -- activity type if the player corrected it
    title TEXT,
    local_date TEXT NOT NULL,      -- day it counts toward: the day it started
    start_ts INTEGER NOT NULL,
    end_ts INTEGER NOT NULL,
    hist TEXT NOT NULL DEFAULT '{}',
    manual_z2 INTEGER,             -- minutes, manual entries only
    manual_z3 INTEGER,
    note TEXT,                     -- how a manual entry was read, for audits
    proof_id TEXT,
    voided TEXT,                   -- organizer's reason, null if it counts
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (player_id, ext_id)
  )`,
  `CREATE INDEX IF NOT EXISTS workouts_date ON workouts(local_date)`,
  `CREATE TABLE IF NOT EXISTS proofs (
    id TEXT PRIMARY KEY, player_id INTEGER NOT NULL, jpeg BLOB NOT NULL, created_at INTEGER NOT NULL
  )`,
  // The last few sync attempts per player, so a friend can see why nothing is arriving
  `CREATE TABLE IF NOT EXISTS sync_log (
    player_id INTEGER NOT NULL, at INTEGER NOT NULL, ok INTEGER NOT NULL, note TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sync_log_player ON sync_log(player_id, at)`,
  `CREATE TABLE IF NOT EXISTS acceptances (player_id INTEGER PRIMARY KEY, version TEXT NOT NULL, at INTEGER NOT NULL)`,
  // What the last RunGap delivery looked like (names and sizes only), for working out problems
  `CREATE TABLE IF NOT EXISTS sync_detail (player_id INTEGER PRIMARY KEY, at INTEGER NOT NULL, detail TEXT NOT NULL)`,
  // Each player's finished score, so showing the leaderboard doesn't re-score the whole month.
  // rev goes up with every change; a score is current when it was worked out from the latest rev.
  `CREATE TABLE IF NOT EXISTS scores (
    player_id INTEGER PRIMARY KEY, rev INTEGER NOT NULL DEFAULT 1,
    scored_rev INTEGER, rules_key TEXT, data TEXT
  )`,
  // apple | garmin: which steps to show them
  `CREATE TABLE IF NOT EXISTS watches (player_id INTEGER PRIMARY KEY, watch TEXT NOT NULL)`,
  // What each column means for each kind of wager is at the top of bets.js.
  // status: offered | accepted | declined | cancelled | done. winner: 1 challenger, 2 the other person, 0 tie.
  // An offer lapses on start_date. Scores count from since, which is earlier for the whole month.
  `CREATE TABLE IF NOT EXISTS bets (
    id INTEGER PRIMARY KEY, from_id INTEGER NOT NULL, to_id INTEGER NOT NULL,
    kind TEXT NOT NULL, metric TEXT, race TEXT, target INTEGER, flip INTEGER NOT NULL DEFAULT 0,
    pick_id INTEGER NOT NULL, rival_id INTEGER, third_id INTEGER,
    since TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT NOT NULL,
    amount INTEGER NOT NULL, to_amount INTEGER NOT NULL, -- what each of them loses if they lose
    status TEXT NOT NULL,
    cancel_by INTEGER, winner INTEGER, from_score INTEGER, to_score INTEGER, podium TEXT, created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS bets_status ON bets(status)`,
  `CREATE TABLE IF NOT EXISTS wager_bans (player_id INTEGER PRIMARY KEY, at INTEGER NOT NULL)`,
  // Each person's login, so the organizer can send it again to someone who lost it
  `CREATE TABLE IF NOT EXISTS links (player_id INTEGER PRIMARY KEY, token TEXT NOT NULL)`,
  // What people add on their Profile page. photo_id changes with each new photo, so browsers can keep the old one forever.
  `CREATE TABLE IF NOT EXISTS profiles (player_id INTEGER PRIMARY KEY, goal TEXT, photo_id TEXT, photo BLOB)`,
  // One of each kind per person per workout. owner_id and ext_id are the workout, player_id is who reacted.
  `CREATE TABLE IF NOT EXISTS reactions (
    owner_id INTEGER NOT NULL, ext_id TEXT NOT NULL, player_id INTEGER NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL,
    PRIMARY KEY (owner_id, ext_id, player_id, kind)
  )`,
  // Workouts docked because enough people capped them. Kept up to date by settlePenalties in index.js.
  `CREATE TABLE IF NOT EXISTS penalties (owner_id INTEGER NOT NULL, ext_id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (owner_id, ext_id))`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
];

let ready;
export function ensureSchema(db) {
  ready ||= db.batch(TABLES.map((t) => db.prepare(t))).catch((e) => { ready = null; throw e; });
  return ready;
}
