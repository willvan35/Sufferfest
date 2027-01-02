// Runs the real server against an in-memory database, no Cloudflare needed.
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { makeFit } from "./make-fit.js";

// Pretend it is January 20 unless a test says otherwise
const realNow = Date.now;
Date.now = () => Date.parse("2027-01-20T20:00:00Z");
const { default: worker } = await import("../src/index.js");

function d1() {
  const db = new DatabaseSync(":memory:");
  const fix = (v) => (v === undefined ? null : v);
  const prepare = (sql, args = []) => ({
    bind: (...a) => prepare(sql, a.map(fix)),
    run: async () => { prepare.count++; return db.prepare(sql).run(...args); },
    all: async () => { prepare.count++; return { results: db.prepare(sql).all(...args).map((r) => ({ ...r })) }; },
    first: async () => { prepare.count++; const r = db.prepare(sql).get(...args); return r ? { ...r } : null; },
    exec: () => (/^\s*(SELECT|WITH)/i.test(sql) ? { results: db.prepare(sql).all(...args) } : db.prepare(sql).run(...args)),
  });
  prepare.count = 0;
  return {
    raw: db, prepare,
    batch: async (list) => { db.exec("BEGIN"); try { const r = list.map((s) => s.exec()); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; } },
  };
}
const env = { DB: d1(), JOIN_CODE: "code", ADMIN_KEY: "admin" };
const MEMBER = /^\/api\/(board|feed|player|proof)/;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]).toString("base64");
const call = async (path, { method, token, body, headers } = {}) => {
  if (path === "/api/manual" && body) body = { proof: JPEG, zones: [body.minutes - body.z2 - body.z3 || 0, body.z2, body.z3, 0, 0], ...body }; // every manual workout needs a screenshot and five zones. Most tests only care about two
  if (token === undefined && MEMBER.test(path)) token = "admin"; // the organizer can look at everything
  const res = await worker.fetch(new Request("https://x.test" + path, {
    method: method || (body ? "POST" : "GET"),
    headers: { ...(token && { Authorization: "Bearer " + token }), ...headers },
    body: body && !(body instanceof Uint8Array) ? JSON.stringify(body) : body,
  }), env);
  return { status: res.status, ...(await res.json()) };
};
const at = (s) => Date.parse(s) / 1000;
const send = (rg, fit, key = rg.passkey) => call(new URL(rg.url).pathname, {
  body: fit, headers: { "Content-Type": "application/octet-stream", "X-RunGap-HMAC-SHA256": createHmac("sha256", key).update(fit).digest("hex") } });
const total = async (name) => (await call("/api/board")).players.find((p) => p.name === name).total;

let ann, rg;
test("join, then sync a run and a lift through RunGap", async () => {
  assert.equal((await call("/api/join", { body: { code: "wrong", name: "Ann", hr_max: 190, hr_rest: 50 } })).status, 403);
  ann = (await call("/api/join", { body: { code: "code", name: "Ann", hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } })).token;
  rg = (await call("/api/me", { token: ann })).rungap;
  assert.equal(await total("Ann"), 0);
  assert.equal((await send(rg, makeFit({ start: at("2027-01-18T07:00:00-08:00"), seconds: 1800, bpm: 160 }))).status, 200);
  assert.equal(await total("Ann"), 60);
  await send(rg, makeFit({ start: at("2027-01-19T07:00:00-08:00"), seconds: 1800, bpm: 100, sport: 10, sub: 20 }));
  assert.equal(await total("Ann"), 90); // all easy, but a lift
});
test("sending the same workout again changes nothing", async () => {
  await send(rg, makeFit({ start: at("2027-01-18T07:00:00-08:00"), seconds: 1800, bpm: 160 }));
  assert.equal(await total("Ann"), 90);
});
test("an Apple Shortcut upload saves once, and only at the private address", async () => {
  const path = new URL((await call("/api/me", { token: ann })).shortcut.url).pathname;
  const body = { kind: "Running", start: "2027-01-17T07:00:00-08:00", end: "2027-01-17T07:10:00-08:00",
    samples: Array.from({ length: 10 }, (_, i) => `2027-01-17T07:0${i}:05-08:00,160`).join("\n") };
  const before = await total("Ann");
  const wrong = await call(path + "0", { body });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.code, "bad_address");
  assert.equal((await call(path, { body: { ...body, end: "2027-01-17T07:10:00-08:00", start: "2027-01-17T07:00:00-08:00", samples: "" } })).code, "no_heart_rate");
  assert.equal((await call(path, { body })).status, 200);
  assert.equal((await call(path, { body })).status, 200);
  assert.equal(await total("Ann"), before + 20);
  assert.equal((await call(path, { body: { ...body, end: "2027-01-25T07:10:00-08:00", start: "2027-01-25T07:00:00-08:00" } })).status, 400);
  // The start automation didn't run, so a later lift arrives with the run's start time
  assert.equal((await call(path, { body: { ...body, kind: "Traditional Strength Training", end: "2027-01-17T09:00:00-08:00" } })).status, 409);
  assert.equal(await total("Ann"), before + 20);
  env.DB.raw.prepare("DELETE FROM workouts WHERE source = 'shortcut'").run();
  env.DB.raw.prepare("UPDATE scores SET rev = rev + 1").run(); // so the board is worked out again
});
test("a wrong passkey is refused and explained on the player's page", async () => {
  assert.equal((await send(rg, makeFit({ start: 1.8e9, seconds: 60, bpm: 160 }), "nope")).status, 401);
  assert.match((await call("/api/me", { token: ann })).rungap.log[0].note, /passkey/);
});
test("the saved delivery details hold no health data or personal title", async () => {
  const d = (await call("/api/me", { token: ann })).rungap.detail;
  assert.equal(d.signed, true);
  assert.deepEqual(d.fit, { sport: 1, sub: 0, minutesWithHeartRate: 30 });
  assert.ok(!JSON.stringify(d).includes("hist"));
});
test("every kind of change reaches the leaderboard", async () => {
  await call("/api/manual", { token: ann, body: { kind: "run", date: "2027-01-20", start: "06:00", start_ts: at("2027-01-20T06:00:00-08:00"), minutes: 30, z2: 10, z3: 5 } });
  assert.equal(await total("Ann"), 110);
  const run = (await call("/api/me", { token: ann })).workouts.find((w) => w.date === "2027-01-18");
  await call("/api/kind", { token: ann, body: { id: run.id, kind: "pilates" } });
  assert.equal(await total("Ann"), 110); // hard minutes are worth the same in anything
  await call("/api/kind", { token: ann, body: { id: run.id, kind: "run" } });
  const lift = (await call("/api/me", { token: ann })).workouts.find((w) => w.date === "2027-01-19");
  await call("/api/kind", { token: ann, body: { id: lift.id, kind: "walk" } });
  assert.equal(await total("Ann"), 80);
  await call("/api/kind", { token: ann, body: { id: lift.id, kind: "strength" } });
  assert.equal(await total("Ann"), 110);
  const id = (await call("/api/board")).players[0].id;
  await call("/api/admin", { token: "admin", body: { action: "void", id, workout: run.id, reason: "test" } });
  assert.equal(await total("Ann"), 50);
  await call("/api/admin", { token: "admin", body: { action: "void", id, workout: run.id, reason: null } });
  await call("/api/admin", { token: "admin", body: { action: "heart", id, hr_max: 210, hr_rest: 80 } });
  assert.equal(await total("Ann"), 30 + 30 + 20); // 160 bpm is now zone 2
  await call("/api/admin", { token: "admin", body: { action: "heart", id, hr_max: 190, hr_rest: 50 } });
  const manual = (await call("/api/me", { token: ann })).workouts.find((w) => w.manual);
  await call("/api/manual/delete", { token: ann, body: { id: manual.id } });
  assert.equal(await total("Ann"), 90);
});
test("players can't change heart rates after the start, or touch anyone else's workouts", async () => {
  assert.equal((await call("/api/me", { token: ann, body: { hr_max: 150, hr_rest: 50 } })).status, 403);
  const bob = (await call("/api/join", { body: { code: "code", name: "Bob", hr_max: 180, hr_rest: 60, accept: "1.6", watch: "apple" } })).token;
  const run = (await call("/api/me", { token: ann })).workouts[0];
  await call("/api/kind", { token: bob, body: { id: run.id, kind: "yoga" } });
  await call("/api/manual/delete", { token: bob, body: { id: run.id } });
  assert.equal(await total("Ann"), 90);
  assert.equal((await call("/api/admin", { token: bob, body: { action: "list" } })).status, 401);
});
test("unchanged scores aren't worked out again", async () => {
  await call("/api/board");
  const before = env.DB.prepare.count;
  await call("/api/board");
  assert.equal(env.DB.prepare.count - before, 1);
});
test("a rule change re-scores everyone, a few at a time", async () => {
  for (let i = 0; i < 8; i++) await call("/api/join", { body: { code: "code", name: "P" + i, hr_max: 180, hr_rest: 60, accept: "1.6", watch: "apple" } });
  env.DB.raw.exec("UPDATE scores SET rules_key = 'old rules'");
  let b, tries = 0;
  do { b = await call("/api/board"); tries++; } while (b.catchingUp && tries < 10);
  assert.equal(b.players.length, 10);
  assert.ok(tries >= 2);
  assert.equal(b.players[0].total, 90);
});
test("the feed groups by day, newest first, and pages back", async () => {
  const cat = (await call("/api/join", { body: { code: "code", name: "Cat", hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } })).token;
  const c = (await call("/api/me", { token: cat })).rungap;
  for (const d of ["04", "05", "06", "07", "08", "18"]) await send(c, makeFit({ start: at(`2027-01-${d}T12:00:00-08:00`), seconds: 600, bpm: 160 }));
  await send(c, makeFit({ start: at("2027-01-18T12:01:00-08:00"), seconds: 580, bpm: 160 })); // a second copy
  await send(c, makeFit({ start: at("2026-12-30T12:00:00-08:00"), seconds: 600, bpm: 160 })); // before the contest
  const one = await call("/api/feed");
  assert.deepEqual(one.days.map((d) => d.date), ["2027-01-19", "2027-01-18", "2027-01-08", "2027-01-07", "2027-01-06"]);
  assert.deepEqual(one.days[1].workouts.map((w) => w.name), ["Cat", "Ann"]);
  assert.equal(one.more, true);
  const people = (await call("/api/board")).players;
  for (const d of one.days) for (const p of people)
    assert.equal(d.workouts.filter((w) => w.name === p.name).reduce((n, w) => n + w.points, 0), p.days[d.date]?.points || 0);
  const two = await call("/api/feed?before=" + one.next);
  assert.deepEqual(two.days.map((d) => d.date), ["2027-01-05", "2027-01-04"]);
  assert.equal(two.more, false);
  assert.ok(!("title" in one.days[0].workouts[0]));
  const id = (await call("/api/board")).players.find((p) => p.name === "Cat").id;
  await call("/api/admin", { token: "admin", body: { action: "remove", id } });
});
test("nothing about people can be read without a login", async () => {
  const id = (await call("/api/board")).players[0].id;
  for (const path of ["/api/board", "/api/feed", "/api/feed?pre=1", "/api/player?id=" + id, "/api/proof?id=x", "/api/me"]) {
    assert.equal((await call(path, { token: null })).status, 401, path);
    assert.equal((await call(path, { token: "0".repeat(40) })).status, 401, path);
  }
  assert.equal((await call("/api/rules", { token: null })).status, 200);
  assert.equal((await call("/api/board", { token: ann })).status, 200);
});
test("workouts from before the start show under pre-period and never count", async () => {
  const before = await total("Ann");
  await send(rg, makeFit({ start: at("2026-12-28T12:00:00-08:00"), seconds: 1200, bpm: 160 }));
  const pre = await call("/api/feed?pre=1", { token: ann });
  assert.deepEqual(pre.workouts.map((w) => [w.name, w.points, w.counted]), [["Ann", 40, false]]);
  assert.ok((await call("/api/feed", { token: ann })).days.every((d) => d.date >= "2027-01-01"));
  assert.equal(await total("Ann"), before);
  const mine = await call("/api/me", { token: ann });
  assert.equal(mine.total, before);
});
test("the export has every workout", async () => {
  const { rows: all } = await call("/api/admin", { token: "admin", body: { action: "export" } });
  assert.equal(all.filter((r) => !r.counted).length, 1);
  const rows = all.filter((r) => r.counted);
  assert.deepEqual(rows.map((r) => [r.name, r.type, r.points]), [["Ann", "Run", 60], ["Ann", "Weight training", 30]].sort((a, b) => rows.findIndex((r) => r.type === a[1]) - rows.findIndex((r) => r.type === b[1])));
});
test("joining needs the current terms, and the organizer can see who accepted", async () => {
  const body = { code: "code", name: "Zed", hr_max: 190, hr_rest: 50 };
  assert.equal((await call("/api/join", { body })).status, 400);
  assert.equal((await call("/api/join", { body: { ...body, accept: "0.1" } })).status, 400);
  const { players } = await call("/api/admin", { token: "admin", body: { action: "list" } });
  assert.ok(players.every((p) => p.termsVersion === "1.6" && p.termsAt > 0));
});
test("after the entry deadline every route is closed to players, but not to the organizer", async () => {
  const was = Date.now;
  const fit = makeFit({ start: at("2027-01-30T07:00:00-08:00"), seconds: 600, bpm: 160 });
  Date.now = () => Date.parse("2027-01-31T16:59:59-08:00");
  assert.equal((await send(rg, fit)).status, 200);
  Date.now = () => Date.parse("2027-01-31T17:00:00-08:00");
  const run = (await call("/api/me", { token: ann })).workouts[0];
  assert.equal((await send(rg, fit)).status, 403);
  for (const [path, body] of [["/api/manual", { kind: "run" }], ["/api/kind", { id: run.id, kind: "yoga" }], ["/api/manual/delete", { id: run.id }], ["/api/ingest/file", fit], ["/api/ingest/health", { data: { workouts: [] } }],
    ["/api/join", { code: "code", name: "Late", hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" }]])
    assert.equal((await call(path, { token: ann, body })).status, 403, path);
  const id = (await call("/api/board")).players.find((p) => p.name === "Ann").id;
  assert.equal((await call("/api/admin", { token: "admin", body: { action: "void", id, workout: run.id, reason: "x" } })).status, 200);
  Date.now = was;
});
test("replacing a link shuts off the old link and the old RunGap address", async () => {
  const id = (await call("/api/board")).players[0].id;
  const { token } = await call("/api/admin", { token: "admin", body: { action: "link", id } });
  assert.equal((await call("/api/me", { token: ann })).status, 401);
  assert.equal((await send(rg, makeFit({ start: 1.8e9, seconds: 60, bpm: 160 }))).status, 401);
  assert.equal((await call("/api/me", { token })).status, 200);
});
test.after(() => { Date.now = realNow; });
test("joining needs an Apple Watch or a Garmin, and the choice can be fixed later", async () => {
  const me = { code: "code", name: "Wanda", hr_max: 190, hr_rest: 50, accept: "1.6" };
  for (const watch of [undefined, "fitbit"]) assert.equal((await call("/api/join", { body: { ...me, watch } })).status, 400);
  const { token } = await call("/api/join", { body: { ...me, watch: "garmin" } });
  assert.equal((await call("/api/me", { token })).player.watch, "garmin");
  assert.equal((await call("/api/watch", { token, body: { watch: "vibes" } })).status, 400);
  await call("/api/watch", { token, body: { watch: "apple" } });
  assert.equal((await call("/api/me", { token })).player.watch, "apple");
});
test("a bet goes from challenge to result, and only the two people can answer it", async () => {
  const was = Date.now, on = (iso) => { Date.now = () => Date.parse(iso); };
  const join = async (name) => (await call("/api/join", { body: { code: "code", name, hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } })).token;
  on("2027-01-03T20:00:00Z");
  const [a, b, c] = [await join("Bea"), await join("Cal"), await join("Dot")];
  const { me: calId } = await call("/api/bets", { token: b });
  const bet = { to: calId, metric: "points", period: "w1", amount: 5000 };
  for (const bad of [{ period: "w5" }, { period: undefined }, { period: "toString" }, { amount: 0 }, { amount: 1.5 }, { amount: "x" }, { metric: "constructor" }, { to: 9999 }])
    assert.equal((await call("/api/bets", { token: a, body: { ...bet, ...bad } })).status, 400, JSON.stringify(bad));
  assert.equal((await call("/api/bets", { token: b, body: bet })).status, 400); // yourself
  assert.equal((await call("/api/bets", { token: "nope" })).status, 401);
  for (const x of [{}, { metric: "workouts" }, { metric: "minutes", amount: 7 }]) assert.equal((await call("/api/bets", { token: a, body: { ...bet, ...x } })).status, 200);
  assert.equal((await call("/api/bets/waiting", { token: b })).waiting, 3);
  const seen = await call("/api/bets", { token: c });
  assert.ok(!seen.waiting.length && !seen.sent.length && !seen.open.length); // offers are private
  const [tie, lifts, points] = (await call("/api/bets", { token: b })).waiting.map((x) => x.id);
  const say = (token, id, answer) => call("/api/bets/answer", { token, body: { id, answer } });
  assert.equal((await say(c, points, "accept")).status, 404);
  assert.equal((await say(a, points, "accept")).status, 409);
  for (const id of [tie, lifts, points]) assert.equal((await say(b, id, "accept")).status, 200);
  assert.equal((await say(b, points, "decline")).status, 409);
  assert.equal((await say(a, lifts, "cancel")).status, 200); // needs both
  assert.equal((await call("/api/bets", { token: c })).open.length, 3);
  assert.equal((await call("/api/bets/waiting", { token: b })).waiting, 1);
  assert.equal((await say(b, lifts, "cancel")).status, 200);
  assert.equal((await call("/api/bets", { token: c })).open.length, 2);
  on("2027-01-07T20:00:00Z");
  const run = (token, z2, z3) => call("/api/manual", { token, body: { kind: "run", date: "2027-01-06", start: "06:00", start_ts: at("2027-01-06T06:00:00-08:00"), minutes: 60, z2, z3 } });
  await run(a, 0, 30); await run(b, 10, 20); // 60 points to 50, and level on minutes
  let now = await call("/api/bets", { token: c });
  assert.deepEqual(now.open.map((x) => [x.from.score, x.to.score, x.ahead]).sort(), [[60, 50, 1], [60, 60, 0]]);
  await call("/api/manual", { token: a, body: { kind: "strength", date: "2027-01-06", start: "17:00", start_ts: at("2027-01-06T17:00:00-08:00"), minutes: 15, z2: 0, z3: 0 } });
  on("2027-01-11T07:59:00Z"); // still January 10 in California
  assert.equal((await call("/api/bets", { token: c })).done.length, 0);
  on("2027-01-11T08:00:00Z");
  await worker.scheduled({}, env); // the midnight timer, before anyone opens the page
  assert.equal(env.DB.raw.prepare("SELECT COUNT(*) AS n FROM bets WHERE status='done'").get().n, 2);
  now = await call("/api/bets", { token: c });
  assert.deepEqual(now.done.map((x) => [x.winner, x.from.score, x.to.score]).sort(), [[1, 75, 50], [1, 75, 60]]);
  assert.deepEqual(now.ranking.map((p) => [p.name, p.net, p.won, p.lost]), [["Bea", 5007, 2, 0], ["Cal", -5007, 0, 2]]);
  assert.equal((await say(b, points, "cancel")).status, 409);
  // A decided bet stays decided
  await call("/api/manual", { token: b, body: { kind: "run", date: "2027-01-06", start: "12:00", start_ts: at("2027-01-06T12:00:00-08:00"), minutes: 60, z2: 0, z3: 60 } });
  assert.deepEqual((await call("/api/bets", { token: c })).ranking.map((p) => p.net), [5007, -5007]);
  // Unanswered offers lapse, and removing someone removes their bets
  assert.equal((await call("/api/bets", { token: a, body: { ...bet, period: "w2" } })).status, 400); // already started
  await call("/api/bets", { token: a, body: { ...bet, period: "w3" } });
  assert.equal((await call("/api/bets", { token: b })).waiting.length, 1);
  on("2027-01-18T20:00:00Z");
  const late = await call("/api/bets", { token: b });
  assert.equal(late.waiting.length, 0);
  await call("/api/admin", { token: "admin", body: { action: "remove", id: calId } });
  assert.equal((await call("/api/bets", { token: "admin" })).done.length, 0);
  Date.now = was;
});
test("weeks end at midnight and the last day at 5 PM", async () => {
  const { hasEnded } = await import("../src/bets.js"), five = at("2027-01-31T17:00:00-08:00") * 1000;
  assert.deepEqual([hasEnded("2027-01-31", "2027-01-31", five - 1), hasEnded("2027-01-31", "2027-01-31", five)], [false, true]);
  assert.deepEqual([hasEnded("2027-01-10", "2027-01-10"), hasEnded("2027-01-10", "2027-01-11")], [false, true]);
});
test("a wager ban cancels what's undecided and blocks new wagers until it's lifted", async () => {
  const was = Date.now; Date.now = () => Date.parse("2027-01-05T20:00:00Z");
  const join = async (name) => (await call("/api/join", { body: { code: "code", name, hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } })).token;
  const [a, b] = [await join("Eve"), await join("Fay")];
  const [ea, eb] = [(await call("/api/bets", { token: a })).me, (await call("/api/bets", { token: b })).me];
  const bet = (token, to) => call("/api/bets", { token, body: { to, metric: "points", period: "w2", amount: 1 } });
  await bet(a, eb); await bet(b, ea);
  await call("/api/bets/answer", { token: b, body: { id: (await call("/api/bets", { token: b })).waiting[0].id, answer: "accept" } });
  assert.equal((await call("/api/admin", { token: a, body: { action: "ban", id: eb, on: true } })).status, 401);
  await call("/api/admin", { token: "admin", body: { action: "ban", id: eb, on: true } });
  const seen = await call("/api/bets", { token: a });
  assert.ok(!seen.open.some((x) => x.from.id === ea) && !seen.waiting.length && seen.people.find((p) => p.id === eb).banned);
  assert.equal((await bet(b, ea)).status, 403);
  assert.equal((await bet(a, eb)).status, 400);
  assert.equal((await call("/api/bets", { token: b })).banned, true);
  await call("/api/admin", { token: "admin", body: { action: "ban", id: eb, on: false } });
  assert.equal((await bet(b, ea)).status, 200);
  Date.now = was;
});
test("a wager can be about two other people, but never on yourself to lose", async () => {
  const was = Date.now, on = (iso) => { Date.now = () => Date.parse(iso); }; on("2027-01-10T20:00:00Z");
  const who = {};
  for (const name of ["Gus", "Hal", "Ivy", "Jan"]) { const { token } = await call("/api/join", { body: { code: "code", name, hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } }); who[name] = { token, id: (await call("/api/bets", { token })).me }; }
  const { Gus, Hal, Ivy, Jan } = who;
  const send = (pick, rival) => call("/api/bets", { token: Gus.token, body: { to: Hal.id, pick: pick.id, rival: rival.id, metric: "points", period: "w2", amount: 100 } });
  for (const [p, r] of [[Ivy, Ivy], [Hal, Ivy], [Ivy, Gus], [Hal, Gus], [Ivy, { id: 9999 }]]) assert.equal((await send(p, r)).status, 400);
  assert.equal((await send(Gus, Ivy)).status, 200); // backing yourself against someone else is fine
  assert.equal((await send(Ivy, Jan)).status, 200);
  const [b] = (await call("/api/bets", { token: Hal.token })).waiting;
  assert.deepEqual([b.from.has, b.to.has, b.others], ["Ivy", "Jan", true]);
  assert.equal((await call("/api/bets/answer", { token: Ivy.token, body: { id: b.id, answer: "accept" } })).status, 404);
  await call("/api/bets/answer", { token: Hal.token, body: { id: b.id, answer: "accept" } });
  on("2027-01-13T20:00:00Z");
  const run = (p, z3) => call("/api/manual", { token: p.token, body: { kind: "run", date: "2027-01-12", start: "06:00", start_ts: at("2027-01-12T06:00:00-08:00"), minutes: 60, z2: 0, z3 } });
  await run(Gus, 50); await run(Ivy, 10); await run(Jan, 20); // Gus's own points don't matter
  on("2027-01-18T08:00:00Z");
  const { ranking, done } = await call("/api/bets", { token: Jan.token });
  const d = done.find((x) => x.id === b.id);
  assert.deepEqual([d.winner, d.from.score, d.to.score], [2, 20, 40]);
  assert.deepEqual(ranking.filter((p) => ["Gus", "Hal", "Ivy", "Jan"].includes(p.name)).map((p) => [p.name, p.net]), [["Hal", 100], ["Gus", -100]]);
  await call("/api/admin", { token: "admin", body: { action: "remove", id: Ivy.id } });
  assert.ok(!(await call("/api/bets", { token: Jan.token })).done.some((x) => x.id === b.id));
  Date.now = was;
});
test("goals and races settle from the same scores, and each side can risk a different amount", async () => {
  const was = Date.now, on = (iso) => { Date.now = () => Date.parse(iso); }; on("2027-01-22T20:00:00Z");
  const who = {};
  for (const name of ["Kit", "Lou", "Max", "Ned"]) { const { token } = await call("/api/join", { body: { code: "code", name, hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } }); who[name] = { token, id: (await call("/api/bets", { token })).me }; }
  const { Kit, Lou, Max, Ned } = who;
  const make = async (x) => { const r = await call("/api/bets", { token: Kit.token, body: { to: Lou.id, period: "w4", amount: 100, toAmount: 500, ...x } }); if (r.status !== 200) return r.error;
    const { waiting } = await call("/api/bets", { token: Lou.token }); await call("/api/bets/answer", { token: Lou.token, body: { id: waiting[0].id, answer: "accept" } }); return waiting[0].id; };
  const refuse = async (x, re) => assert.match(String(await make(x)), re, JSON.stringify(x));
  await refuse({ kind: "goal", metric: "points", target: 10, pick: Lou.id }, /themselves/); // Lou would be paid to rest
  await refuse({ kind: "goal", metric: "points", target: 10, pick: Kit.id, flip: true }, /themselves/);
  await refuse({ kind: "race", race: "quinella", pick: Max.id, rival: Lou.id }, /themselves/);
  await refuse({ kind: "race", race: "trifecta", pick: Max.id, rival: Ned.id, third: Max.id }, /different/);
  await refuse({ kind: "race", race: "exacta", pick: Max.id }, /who it/);
  await refuse({ kind: "race", race: "toString", pick: Max.id }, /wagering on/);
  await refuse({ kind: "goal", metric: "active", target: 8, pick: Max.id }, /only 7 days/);
  await refuse({ kind: "goal", metric: "points", target: 0, pick: Max.id }, /goal/);
  await refuse({ kind: "goal", metric: "points", target: 5, pick: Max.id, toAmount: -4 }, /tokens/);
  const ids = {
    hit: await make({ kind: "goal", metric: "points", target: 40, pick: Max.id }), miss: await make({ kind: "goal", metric: "minutes", target: 61, pick: Max.id }),
    wont: await make({ kind: "goal", metric: "points", target: 41, pick: Max.id, flip: true }),
    win: await make({ kind: "race", race: "win", pick: Max.id }), exacta: await make({ kind: "race", race: "exacta", pick: Ned.id, rival: Max.id }),
    box: await make({ kind: "race", race: "box", pick: Kit.id, rival: Ned.id, third: Max.id }), notwin: await make({ kind: "race", race: "win", pick: Ned.id, flip: true }),
  };
  on("2027-01-27T20:00:00Z");
  const run = (p, z2, z3) => call("/api/manual", { token: p.token, body: { kind: "run", date: "2027-01-26", start: "06:00", start_ts: at("2027-01-26T06:00:00-08:00"), minutes: 60, z2, z3 } });
  await run(Max, 0, 20); await run(Ned, 40, 0); await run(Kit, 11, 0); // Max and Ned are level on 40, and Max has the hard minutes
  assert.equal(await make({ kind: "goal", metric: "points", target: 40, pick: Max.id, period: "month" }), "Max is already there. Pick a bigger number.");
  assert.ok(Number.isInteger(await make({ kind: "race", race: "show", pick: Max.id, period: "month" })));
  on("2027-02-01T01:00:00Z");
  const { done } = await call("/api/bets", { token: Ned.token });
  const by = Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, done.find((d) => d.id === id)?.winner]));
  assert.deepEqual(by, { hit: 1, miss: 2, wont: 1, win: 1, exacta: 2, box: 1, notwin: 1 });
  assert.deepEqual(done.find((d) => d.id === ids.win).podium.map((r) => [r.place, r.name]), [[1, "Max"], [2, "Ned"], [3, "Kit"]]);
  const { ranking } = await call("/api/bets", { token: Ned.token });
  assert.equal(ranking.find((p) => p.name === "Kit").net, 5 * 500 - 3 * 100);
  Date.now = was;
});
test("streaks, variety and level places are worked out right", async () => {
  const { METRICS, measure, standings, RACES } = await import("../src/bets.js");
  const d = (points, x = {}) => ({ points, z3: 0, minutes: points, workouts: 1, longest: points, lifting: 0, kinds: ["run"], manuals: 0, ...x });
  const days = { "2027-01-05": d(30, { kinds: ["ski", "run"] }), "2027-01-02": d(20), "2027-01-03": d(9), "2027-01-04": d(10, { kinds: ["yoga"] }), "2027-01-08": d(50) };
  const m = (k, a = "2027-01-01", b = "2027-01-31") => measure(days, k, a, b);
  assert.deepEqual([m("streak"), m("active"), m("variety"), m("bestday"), m("points"), m("streak", "2027-01-05")], [2, 4, 3, 50, 119, 1]);
  assert.equal(METRICS.streak.goal(7), "a 7-day streak");
  const p = (name, pts, z3 = 0) => ({ id: name, name, days: { "2027-01-02": d(pts, { z3 }) } });
  assert.deepEqual(standings([p("A", 10), p("B", 30), p("C", 30), p("D", 0), p("E", 30, 5)], "2027-01-01", "2027-01-31").map((r) => [r.name, r.place]), [["E", 1], ["B", 2], ["C", 2], ["A", 4], ["D", Infinity]]);
  assert.ok(RACES.exacta.yes([1, 2]) && !RACES.exacta.yes([2, 1]) && RACES.quinella.yes([2, 1]) && !RACES.box.yes([1, 2, 4]) && !RACES.show.yes([Infinity]));
});

test("the wager dates in the terms are the ones the site uses", async () => {
  const { periods } = await import("../src/bets.js"), { RULES } = await import("../src/rules.js"), { termsText } = await import("../public/terms.js"), { niceDate } = await import("../public/common.js");
  const { KINDS, kindGroups } = await import("../src/activity.js"), text = termsText({ ...RULES, kinds: KINDS, groups: kindGroups(RULES) }), long = (d) => niceDate(d, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  assert.deepEqual(periods("2026-12-28").map((p) => p.key), ["w1", "w2", "w3", "w4", "month"]);
  for (const p of periods("2026-12-28")) {
    const line = text.split("\n").find((l) => l.startsWith(`  * ${p.name}:`));
    for (const d of [p.since, p.end]) assert.ok(line.includes(long(d)), `${p.name} ${d}`);
  }
  assert.ok(text.includes("Week 1: from 12:00 AM on Monday, January 4, 2027 through 11:59 PM on Sunday, January 10, 2027. It must be accepted before it starts, and is decided at 12:00 AM on Monday, January 11, 2027;"));
  for (const name of ["Week 4", "Whole month"]) assert.match(text, new RegExp(`${name}: .*through 5:00 PM on Sunday, January 31, 2027`));
  // The second timer fires at closing time
  const { readFileSync } = await import("node:fs"), c = new Date(RULES.closesAt);
  assert.ok(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8").includes(`"${c.getUTCMinutes()} ${c.getUTCHours()} ${c.getUTCDate()} ${c.getUTCMonth() + 1} *"`));
  for (const [a, b] of RULES.wagerWeeks) { assert.equal(new Date(a + "T12:00Z").getUTCDay(), 1); assert.equal((new Date(b) - new Date(a)) / 864e5, 6); }
  assert.deepEqual(periods("2027-01-11").map((p) => p.key), ["w3", "w4", "month"]);
  assert.deepEqual(periods("2027-01-30").map((p) => p.key), ["month"]);
  assert.deepEqual(periods("2027-01-31"), []);
});
test("the organizer can copy someone's login link, including for people who joined before links were kept", async () => {
  const was = Date.now; Date.now = () => Date.parse("2027-01-20T20:00:00Z");
  const { token } = await call("/api/join", { body: { code: "code", name: "Lost", hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } });
  const row = async () => (await call("/api/admin", { token: "admin", body: { action: "list" } })).players.find((p) => p.name === "Lost");
  assert.equal((await row()).token, token);
  env.DB.raw.exec("DELETE FROM links");
  assert.equal((await row()).token, null);
  await call("/api/me", { token });
  assert.equal((await row()).token, token);
  const fresh = (await call("/api/admin", { token: "admin", body: { action: "link", id: (await row()).id } })).token;
  assert.equal((await row()).token, fresh);
  assert.equal((await call("/api/me", { token })).status, 401);
  for (const path of ["/api/board", "/api/feed", "/api/bets"]) assert.ok(!JSON.stringify(await call(path, { token: fresh })).includes(fresh), path);
  Date.now = was;
});
test("a manual workout needs a screenshot, whatever the type", async () => {
  const was = Date.now; Date.now = () => Date.parse("2027-01-20T20:00:00Z");
  const { token } = await call("/api/join", { body: { code: "code", name: "Prover", hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } });
  const add = (over) => call("/api/manual", { token, body: { kind: "run", date: "2027-01-19", start: "07:00", start_ts: at("2027-01-19T07:00:00-08:00"), minutes: 30, z2: 0, z3: 30, ...over } });
  const mine = async () => (await call("/api/me", { token })).workouts;
  for (const over of [{ proof: null }, { proof: "" }, { proof: null, kind: "strength" }, { proof: null, ai: true }]) {
    const r = await add(over);
    assert.equal(r.status, 400);
    assert.match(r.error, /screenshot/);
  }
  assert.equal((await add({ proof: "aGVsbG8=" })).status, 400); // not a picture
  assert.equal((await mine()).length, 0);
  assert.equal((await add({})).status, 200);
  assert.ok((await mine())[0].proof);
  Date.now = was;
});
test("a manual entry needs its zones, but only strength & control can be all easy", async () => {
  const was = Date.now; Date.now = () => Date.parse("2027-01-20T20:00:00Z");
  const { token } = await call("/api/join", { body: { code: "code", name: "Reformer", hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } });
  const add = (kind, over) => call("/api/manual", { token, body: { kind, date: "2027-01-19", start: "07:00", start_ts: at("2027-01-19T07:00:00-08:00"), minutes: 40, z2: "", z3: "", ...over } });
  for (const kind of ["pilates", "run"]) assert.match((await add(kind)).error, /Put 0/);
  const none = { z2: 0, z3: 0 };
  assert.equal((await add("other", none)).error, "Pick an activity.");
  assert.match((await add("sport", none)).error, /moderate or hard/);
  assert.equal((await add("pilates", none)).status, 200);
  assert.equal((await add("barre", { start: "09:00", start_ts: at("2027-01-19T09:00:00-08:00"), z2: 0, z3: 10 })).status, 200);
  const { workouts, rules } = await call("/api/me", { token });
  assert.deepEqual(workouts.map((w) => [w.type, w.easy, w.countEasy, w.points]), [["Barre", 30, 0, 20], ["Pilates", 40, 30, 30]]);
  assert.equal(rules.groups[0][0], "Strength & Control");
  Date.now = was;
});
test("a manual entry shows exactly what was changed after the AI read it", async () => {
  const was = Date.now; Date.now = () => Date.parse("2027-01-20T20:00:00Z");
  const { token } = await call("/api/join", { body: { code: "code", name: "Editor", hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } });
  const read = { date: "2027-01-19", start: "18:10", minutes: 60, z1: 10, z2: 5, z3: 45, z4: 0, z5: 0 };
  const note = async (over, from = read) => {
    const e = { kind: "elliptical", ...read, start: "18:10", ...over };
    const { id } = await call("/api/manual", { token, body: { ...e, zones: [e.z1, e.z2, e.z3, e.z4, e.z5], start_ts: Date.parse(`${e.date}T${e.start}:00-08:00`) / 1000, ai: true, confidence: "medium", read: from } });
    const w = (await call("/api/me", { token })).workouts.find((x) => x.id === id);
    await call("/api/manual/delete", { token, body: { id } });
    assert.equal(w.type, e.kind === "strength" ? "Weight training" : "Elliptical");
    return w.note.replace("Read from a screenshot by AI, medium confidence", "");
  };
  assert.equal(await note({}), "");
  assert.equal(await note({ z3: "47", z2: "3" }), ", then edited by hand: zone 2 minutes 5 → 3, zone 3 minutes 45 → 47");
  assert.equal(await note({ date: "2027-01-18", start: "00:05", minutes: 61 }), ", then edited by hand: date 1/19 → 1/18, start time 6:10 PM → 12:05 AM, length 60 → 61");
  assert.equal(await note({}, { ...read, start: undefined }), ". Not in the AI’s answer, added by hand: start time");
  assert.equal(await note({ z3: 46 }, { ...read, start: undefined }), ", then edited by hand: zone 3 minutes 45 → 46. Not in the AI’s answer, added by hand: start time");
  assert.equal(await note({ kind: "strength" }, { ...read }), "");
  assert.equal(await note({ kind: "strength", z2: 0, z3: 0 }, { ...read, z2: 0, z3: 0 }), "");
  assert.ok(!(await note({}, { ...read, z3: "<b>x</b>" })).includes("<b>"));
  Date.now = was;
});
test("people can change their name, goal and photo, and everyone who joined sees them", async () => {
  const was = Date.now; Date.now = () => Date.parse("2027-01-20T20:00:00Z");
  const join = async (name) => (await call("/api/join", { body: { code: "code", name, hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } })).token;
  const token = await join("Pat"), other = await join("Quinn"), row = async (name) => {
    let b;
    do b = await call("/api/board", { token: other }); while (b.catchingUp); // it scores a few people at a time
    return b.players.find((p) => p.name === name);
  };
  await call("/api/manual", { token, body: { kind: "run", date: "2027-01-19", start: "07:00", minutes: 30, z2: 0, z3: 30, start_ts: at("2027-01-19T07:00:00-08:00") } });
  assert.equal((await row("Pat")).photo, null);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
  assert.equal((await call("/api/photo", { token, body: { photo: jpeg.toString("base64") } })).status, 200);
  assert.equal((await call("/api/profile", { token, body: { name: "  Patty ", goal: " Run 50 miles " } })).status, 200);
  const p = await row("Patty");
  assert.deepEqual([p.goal, p.total], ["Run 50 miles", 60]); // the photo is still there, and so are the points
  assert.match(p.photo, /^[0-9a-f]{32}$/);
  assert.deepEqual((await call("/api/bets/waiting", { token })).me, { name: "Patty", photo: p.photo }); // for the top bar
  assert.deepEqual(await call("/api/bets/waiting", { token: "admin" }), { status: 200, waiting: 0, me: null }); // the organizer stays logged in
  assert.equal((await call("/api/bets/waiting", { token: "nope" })).status, 401);
  assert.equal((await call("/api/feed", { token: other })).days.flatMap((d) => d.workouts).find((w) => w.name === "Patty").photo, p.photo);
  const get = (headers) => worker.fetch(new Request("https://x.test/api/photo?id=" + p.photo, { headers }), env);
  const res = await get({ Authorization: "Bearer " + other });
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), jpeg);
  assert.equal((await get({})).status, 401);
  assert.equal((await call("/api/profile", { token, body: { name: "quinn" } })).status, 409);
  assert.equal((await row("Patty")).goal, "Run 50 miles");
  assert.equal((await call("/api/profile", { token, body: { name: " " } })).status, 400);
  assert.equal((await call("/api/photo", { token, body: { photo: "aGVsbG8=" } })).status, 400);
  assert.equal((await call("/api/photo", { token, body: { photo: Buffer.concat([jpeg, Buffer.alloc(200 * 1024)]).toString("base64") } })).status, 400);
  assert.equal((await call("/api/profile", { body: { name: "Nobody" } })).status, 401);
  assert.equal((await call("/api/photo", { token, body: { photo: null } })).status, 200);
  await call("/api/profile", { token, body: { name: "Patty", goal: "" } });
  assert.deepEqual([(await row("Patty")).photo, (await row("Patty")).goal], [null, null]);
  await call("/api/admin", { token: "admin", body: { action: "remove", id: p.id } });
  assert.equal(env.DB.raw.prepare("SELECT COUNT(*) AS n FROM profiles WHERE player_id=?").get(p.id).n, 0);
  Date.now = was;
});
test("the feed can show only your own workouts, and marks which ones are yours", async () => {
  const was = Date.now; Date.now = () => Date.parse("2027-01-20T20:00:00Z");
  const { token } = await call("/api/join", { body: { code: "code", name: "Solo", hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } });
  for (const date of ["2027-01-19", "2026-12-28"]) await call("/api/manual", { token, body: { kind: "run", date, start: "07:00", minutes: 30, z2: 0, z3: 30, start_ts: at(date + "T07:00:00-08:00") } });
  const flat = (r) => (r.days ? r.days.flatMap((d) => d.workouts) : r.workouts), pick = (w) => [w.name, w.mine, w.points];
  const all = flat(await call("/api/feed", { token }));
  assert.ok(all.length > 1 && all.every((w) => !!w.mine === (w.name === "Solo")));
  assert.deepEqual(flat(await call("/api/feed?mine=1", { token })).map(pick), [["Solo", true, 60]]);
  assert.deepEqual(flat(await call("/api/feed?pre=1&mine=1", { token })).map((w) => w.name), ["Solo"]);
  assert.ok(flat(await call("/api/feed")).every((w) => !w.mine)); // the organizer key belongs to nobody
  Date.now = was;
});
test("reactions: on, off, who left them, and gone with the workout or the player", async () => {
  const was = Date.now; Date.now = () => Date.parse("2027-01-20T20:00:00Z");
  const join = async (name) => (await call("/api/join", { body: { code: "code", name, hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } })).token;
  const wes = await join("Wes"), xia = await join("Xia");
  const add = async (date) => (await call("/api/manual", { token: wes, body: { kind: "run", date, start: "07:00", minutes: 30, z2: 0, z3: 30, start_ts: at(date + "T07:00:00-08:00") } })).id;
  const id = await add("2027-01-19"), early = await add("2026-12-28");
  const find = async (token, which = id) => {
    const r = await call(which === early ? "/api/feed?pre=1" : "/api/feed", { token });
    return (r.days ? r.days.flatMap((d) => d.workouts) : r.workouts).find((w) => w.id === which);
  };
  const owner = (await find(xia)).owner, count = () => env.DB.raw.prepare("SELECT COUNT(*) AS n FROM reactions").get().n;
  const react = async (token, kind, on = true, which = id, whose = owner) => (await call("/api/react", { token, body: { owner: whose, id: which, kind, on } })).status;
  assert.deepEqual((await find(xia)).reactions, {});
  assert.deepEqual((await call("/api/feed", { token: xia })).names.slice(-2), ["Wes", "Xia"]);
  assert.equal(await react(xia, "fire"), 200);
  assert.equal(await react(xia, "fire"), 200); // twice is still one
  assert.equal(await react(wes, "fire"), 200);
  assert.equal(await react(xia, "cap"), 200);
  assert.deepEqual((await find(xia)).reactions, { fire: { mine: true, names: ["Wes"] }, cap: { mine: true, names: [] } });
  assert.deepEqual((await find("admin")).reactions.fire, { mine: false, names: ["Wes", "Xia"] });
  assert.equal((await find(xia)).points, 60); // reactions are only for fun
  assert.equal(await react(xia, "cap", false), 200);
  assert.deepEqual(Object.keys((await find(xia)).reactions), ["fire"]);
  assert.equal(await react(xia, "skull", true, early), 200);
  assert.equal((await find(xia, early)).reactions.skull.mine, true);

  for (const kind of ["nope", "toString", undefined]) assert.equal(await react(xia, kind), 400);
  assert.equal(await react("admin", "fire"), 403); // a 401 would log the organizer out
  assert.equal(await react("nope", "fire"), 401);
  const n = count();
  await react(xia, "fire", true, "no-such-workout");
  assert.equal(count(), n);
  Date.now = () => Date.parse("2027-02-01T12:00:00Z");
  assert.equal(await react(xia, "skull"), 200); // entries have closed, but a skull changes nothing
  assert.equal(await react(xia, "fire", false), 200);
  assert.equal(await react(xia, "fire"), 200);
  Date.now = () => Date.parse("2027-01-20T20:00:00Z");

  // Nobody else can clear them by asking to remove a workout that isn't theirs
  await call("/api/manual/delete", { token: xia, body: { id } });
  assert.equal(count(), n + 1);
  await call("/api/manual/delete", { token: wes, body: { id: early } });
  assert.equal(count(), n);
  await call("/api/admin", { token: "admin", body: { action: "remove", id: (await call("/api/board", { token: xia })).me } });
  assert.deepEqual((await find(wes)).reactions, { fire: { mine: true, names: [] } });
  await call("/api/admin", { token: "admin", body: { action: "remove", id: owner } });
  assert.equal(count(), 0);
  Date.now = was;
});
test("stats belong to whoever is asking, and nobody else gets heart rate totals", async () => {
  const was = Date.now; Date.now = () => Date.parse("2027-01-20T20:00:00Z");
  const join = async (name) => (await call("/api/join", { body: { code: "code", name, hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } })).token;
  const una = await join("Una"), vic = await join("Vic");
  await send((await call("/api/me", { token: una })).rungap, makeFit({ start: at("2027-01-19T07:00:00-08:00"), seconds: 1800, bpm: 160 }));
  for (const token of [null, "nope"]) assert.equal((await call("/api/stats", { token })).status, 401);
  for (const path of ["/api/stats", "/api/me"]) {
    const organizer = await call(path, { token: "admin" });
    assert.deepEqual(Object.keys(organizer), ["status", "error"], path);
    assert.equal(organizer.status, 403, path); // a 401 would log the organizer out
    assert.equal((await call(path, { token: "nope" })).status, 401, path);
  }
  const id = (await call("/api/board", { token: una })).me;
  const a = await call("/api/stats", { token: una }), b = await call("/api/stats?id=" + id, { token: vic });
  assert.deepEqual([a.status, a.state, a.chase.total, a.workouts], [200, "live", 60, 1]);
  assert.equal(a.heart.bands.reduce((s, x) => s + x.minutes, 0), 30);
  assert.deepEqual([b.status, b.chase.total, b.workouts, b.heart.bands], [200, 0, 0, []]);
  for (const path of ["/api/board", "/api/feed", "/api/player?id=" + id]) assert.doesNotMatch(JSON.stringify(await call(path, { token: vic })), /"(hist|bands)"/, path);
  Date.now = was;
});

test("no reaction changes points, but the badges count fires and caps", async () => {
  const was = Date.now; Date.now = () => Date.parse("2027-01-20T20:00:00Z");
  env.DB = d1(); const mod = await import("../src/schema.js"); await env.DB.batch(mod.TABLES.map((t) => env.DB.prepare(t)));
  const join = async (name) => (await call("/api/join", { body: { code: "code", name, hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } })).token;
  const [amy, ...rest] = [await join("Amy"), await join("Bo"), await join("Cy"), await join("Di"), await join("Ed")];
  const log = async (start, minutes, z3) => (await call("/api/manual", { token: amy, body: { kind: "run", date: "2027-01-19", start, start_ts: at(`2027-01-19T${start}:00-08:00`), minutes, z2: 0, z3 } })).id;
  const id = await log("07:00", 150, 150), owner = (await call("/api/board", { token: amy })).me;
  const react = (token, kind, on = true) => call("/api/react", { token, body: { owner, id, kind, on } });
  assert.equal(await total("Amy"), 240);
  const day = async () => (await call("/api/board")).players.find((p) => p.name === "Amy").days["2027-01-19"];
  await react(amy, "fire"); // her own isn't counted
  for (const t of rest.slice(0, 3)) { await react(t, "fire"); await react(t, "cap"); }
  assert.equal(await total("Amy"), 240);
  assert.deepEqual([(await day()).fires, (await day()).caps], [3, 3]);
  await react(rest[0], "fire", false); assert.equal((await day()).fires, 2);
  await call("/api/admin", { token: "admin", body: { action: "remove", id: (await call("/api/board", { token: rest[1] })).me } });
  assert.deepEqual([(await day()).fires, await total("Amy")], [1, 240]); // their fire went with them
  await call("/api/react", { token: rest[0], body: { owner: 999, id: "x", kind: "fire", on: true } });
  assert.equal(env.DB.raw.prepare("SELECT COUNT(*) AS n FROM scores WHERE player_id = 999").get().n, 0);
  Date.now = was;
});
test("someone who accepted older terms is asked for the latest until they accept", async () => {
  const { token } = await call("/api/join", { body: { code: "code", name: "Terry", hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } });
  const asked = async () => (await call("/api/bets/waiting", { token })).terms;
  const record = () => ({ ...env.DB.raw.prepare("SELECT a.version, a.at FROM acceptances a JOIN players p ON p.id = a.player_id WHERE p.name = 'Terry'").get() });
  assert.equal(await asked(), null); // just joined
  env.DB.raw.prepare("UPDATE acceptances SET version = '1.0', at = 5 WHERE player_id = (SELECT id FROM players WHERE name = 'Terry')").run();
  assert.equal(await asked(), "1.6");
  assert.equal((await call("/api/terms", { token, body: { accept: "1.0" } })).status, 409);
  assert.equal((await call("/api/terms", { token: "nope", body: { accept: "1.6" } })).status, 401);
  assert.deepEqual(record(), { version: "1.0", at: 5 });
  assert.equal((await call("/api/terms", { token, body: { accept: "1.6" } })).status, 200);
  assert.equal(await asked(), null);
  assert.equal(record().version, "1.6");
  assert.ok(record().at > 5);
});
test("a pro is on the leaderboard and in the feed, and counts nowhere", async () => {
  const was = Date.now; Date.now = () => Date.parse("2027-01-05T20:00:00Z");
  env.DB = d1(); const mod = await import("../src/schema.js"); await env.DB.batch(mod.TABLES.map((t) => env.DB.prepare(t)));
  const join = async (name) => (await call("/api/join", { body: { code: "code", name, hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } })).token;
  const [amy, bo, max] = [await join("Amy"), await join("Bo"), await join("Max")];
  const idOf = async (token) => (await call("/api/board", { token })).me, [a, b, m] = [await idOf(amy), await idOf(bo), await idOf(max)];
  const log = async (token, date, z3) => (await call("/api/manual", { token, body: { kind: "run", date, start: "07:00", start_ts: at(date + "T07:00:00-08:00"), minutes: 60, z2: 0, z3 } })).id;
  const run = await log(amy, "2027-01-04", 30);
  await log(max, "2027-01-04", 60); await log(max, "2027-01-03", 60); await log(max, "2026-12-30", 60);
  const react = (token, on = true) => call("/api/react", { token, body: { owner: a, id: run, kind: "fire", on } });
  await react(max);
  assert.equal((await call("/api/board")).players.find((p) => p.name === "Amy").days["2027-01-04"].fires, 1);
  const bet = (token, body) => call("/api/bets", { token, body: { metric: "points", period: "w2", amount: 1, ...body } });
  assert.equal((await bet(amy, { to: b, pick: m, rival: b })).status, 200); // only about Max
  assert.equal((await bet(amy, { to: b })).status, 200);
  const pro = (on, token = "admin") => call("/api/admin", { token, body: { action: "pro", id: m, on } });
  assert.equal((await pro(true, max)).status, 401);
  assert.equal((await pro(true)).status, 200);

  const seen = await call("/api/board", { token: max });
  assert.deepEqual([seen.players.map((p) => p.name), seen.pros.map((p) => [p.name, p.total]), seen.me], [["Amy", "Bo"], [["Max", 240]], m]);
  assert.equal(seen.players[0].days["2027-01-04"].fires, 0); // a pro's kudos don't count
  const feed = await call("/api/feed", { token: amy });
  assert.deepEqual(feed.days.map((d) => [d.date, d.workouts.map((w) => [w.name, w.pro]).sort()]), [["2027-01-04", [["Amy", undefined], ["Max", true]]], ["2027-01-03", [["Max", true]]]]);
  assert.deepEqual(feed.names, ["Amy", "Bo", "Max"]);
  assert.deepEqual((await call("/api/feed?pre=1", { token: amy })).workouts.map((w) => [w.name, w.pro]), [["Max", true]]);
  const own = await call("/api/feed?mine=1", { token: max });
  assert.deepEqual([own.me, own.days.map((d) => d.workouts.map((w) => [w.name, w.mine]))], [null, [[["Max", true]], [["Max", true]]]]);
  const bets = await call("/api/bets", { token: amy });
  assert.deepEqual([bets.sent.length, bets.people.map((p) => p.name)], [1, ["Amy", "Bo"]]);
  assert.equal((await bet(max, { to: a })).status, 403);
  assert.equal((await bet(amy, { to: m })).status, 400);
  assert.equal((await bet(amy, { to: b, pick: m, rival: b })).status, 400);
  assert.equal((await react(max)).status, 403);
  const stats = await call("/api/stats", { token: amy }), theirs = await call("/api/stats", { token: max });
  assert.deepEqual([stats.chase.place, stats.chase.of, stats.chase.above], [1, 2, null]);
  assert.deepEqual([theirs.chase, theirs.workouts, theirs.today.points], [null, 2, 0]);
  assert.deepEqual((await call("/api/admin", { token: "admin", body: { action: "list" } })).players.map((p) => p.pro), [0, 0, 1]);

  await pro(false);
  const back = await call("/api/board");
  assert.deepEqual([back.players.map((p) => [p.name, p.total]), back.pros], [[["Max", 240], ["Amy", 60], ["Bo", 0]], []]);
  await pro(true); await call("/api/admin", { token: "admin", body: { action: "remove", id: m } });
  assert.equal(env.DB.raw.prepare("SELECT COUNT(*) AS n FROM pros").get().n, 0);
  Date.now = was;
});

test("the export has all five zones, for synced and manual workouts, and removing one removes its split", async () => {
  const was = Date.now; Date.now = () => Date.parse("2027-01-20T20:00:00Z");
  const { token } = await call("/api/join", { body: { code: "code", name: "Zoner", hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } });
  const mine = (await call("/api/me", { token })).rungap;
  assert.equal((await send(mine, makeFit({ start: at("2027-01-18T07:00:00-08:00"), seconds: 1800, bpm: 165 }))).status, 200);
  const add = (start, over) => call("/api/manual", { token, body: { kind: "run", date: "2027-01-19", start, start_ts: at(`2027-01-19T${start}:00-08:00`), minutes: 45, z2: 10, z3: 29, ai: true, ...over } });
  const zones = ["6", "10", "14", "12", "3"];
  const { id } = await add("07:00", { zones });
  await add("09:00", { zones: [8, 10, 14, 12, 3], ai: false }); // rounded a little over the 45
  for (const [bad, why] of [[undefined, /Reload/], [[6, 10, 29], /Reload/], [[6, 10, 14, "", 3], /all five/], [["", 10, 14, 12, 3], /all five/], [[6, 10, 14, -1, 3], /negative/], [[9, 10, 14, 12, 3], /add up/], [[0, 10, 24, 12, 0], /add up/], [[6, 10, "x", 12, 3], /negative/]]) {
    const r = await add("11:00", { zones: bad });
    assert.equal(r.status, 400); assert.match(r.error, why);
  }
  const { id: early } = await add("13:00", { ai: false });
  env.DB.raw.prepare("DELETE FROM manual_zones WHERE ext_id=?").run(early); // logged before all five were asked for
  const rows = async () => (await call("/api/admin", { token: "admin", body: { action: "export" } })).rows.filter((r) => r.name === "Zoner").sort((a, b) => a.start - b.start);
  assert.deepEqual((await rows()).map((r) => [r.zone1, r.zone2, r.zone3, r.zone4, r.zone5, r.zonesFrom, r.z3]), [
    [0, 0, 0, 30, 0, "heart rate", 30], [6, 10, 14, 12, 3, "AI", 29], [8, 10, 14, 12, 3, "typed", 29], [6, 10, undefined, undefined, undefined, "no split", 29]]);
  const kept = () => env.DB.raw.prepare("SELECT COUNT(*) AS n FROM manual_zones").get().n;
  const before = kept();
  await call("/api/manual/delete", { token, body: { id } });
  assert.equal(kept(), before - 1);
  Date.now = was;
});
test("an uploaded .fit is on its own day, counts once with the synced copy, and anything else is refused", async () => {
  const was = Date.now; Date.now = () => Date.parse("2027-01-20T20:00:00Z");
  const { token } = await call("/api/join", { body: { code: "code", name: "Filer", hr_max: 190, hr_rest: 50, accept: "1.6", watch: "apple" } });
  const fit = makeFit({ start: at("2027-01-18T23:30:00-05:00"), seconds: 1800, bpm: 140, offset: -5 * 3600 });
  const sent = await call("/api/ingest/file", { token, body: fit });
  assert.deepEqual([sent.status, sent.date, sent.z2], [200, "2027-01-18", 30]);
  const mine = async () => (await call("/api/me", { token })).workouts;
  assert.deepEqual((await mine()).map((w) => [w.id, w.manual]), [[sent.id, false]]); // the page finds it by this id
  const rungap = (await call("/api/me", { token })).rungap;
  await send(rungap, makeFit({ start: at("2027-01-18T20:30:01-08:00"), seconds: 1799, bpm: 140 }));
  assert.equal(await total("Filer"), 30);
  const before = (await mine()).length;
  for (const bad of ["Time,HR\n10:25,150 and more", "PK\u0003\u0004 a spreadsheet, not a workout"]) {
    const r = await call("/api/ingest/file", { token, body: new TextEncoder().encode(bad) });
    assert.equal(r.status, 400); assert.ok(r.error);
  }
  assert.equal((await mine()).length, before);
  Date.now = was;
});
