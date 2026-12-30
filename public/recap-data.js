// Works out a week's recap from the same days the leaderboard shows. Nobody is called out for a quiet
// week, and everyone who worked out gets a mention. The one exception to good news is the caps, which are the group's doing.
import { dateRange, daysBetween, fmt, niceDate, plural } from "./common.js";

const add = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const sum = (l, f) => l.reduce((n, x) => n + (f(x) || 0), 0), top = (l, f) => l.reduce((n, x) => Math.max(n, f(x) || 0), 0);
export const hours = (m) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m} min`);
export const list = (names) => (names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
/** Names, or just how many when a lot of people tied. */
export const crowd = (who) => (who.length > 3 ? `${who.length} people` : list(who.map((p) => p.name)));

/** The days before the first full week, then the same weeks the wagers use. */
export function weeks(r) {
  const first = r.wagerWeeks[0][0], all = r.wagerWeeks.map(([start, end], i) => ({ name: `Week ${i + 1}`, start, end }));
  if (first > r.start) all.unshift({ name: daysBetween(r.start, first) < 5 ? "Opening weekend" : "Week 0", start: r.start, end: add(first, -1) });
  return all;
}

/** One person's numbers for a stretch of days. */
function tally(p, dates) {
  const days = dates.map((d) => p.days[d]).filter(Boolean);
  return {
    points: sum(days, (d) => d.points), active: days.length, workouts: sum(days, (d) => d.workouts), minutes: sum(days, (d) => d.minutes),
    hard: sum(days, (d) => d.z3), lifting: sum(days, (d) => d.lifting), longest: top(days, (d) => d.longest), best: top(days, (d) => d.points),
    kinds: [...new Set(days.flatMap((d) => d.kinds || []))],
  };
}
/** Longest run of days in a row, up to the end of the week, that includes at least one day of it. */
function streak(p, start, end, from) {
  let best = 0, n = 0;
  for (const d of dateRange(from, end)) { n = p.days[d] ? n + 1 : 0; if (d >= start) best = Math.max(best, n); }
  return best;
}
const ranked = (people, score) => {
  let last = null, place = 0;
  return people.filter((p) => score(p) > 0).sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name))
    .map((p, i) => { if (score(p) !== last) { place = i + 1; last = score(p); } return { id: p.id, name: p.name, photo: p.photo, points: score(p), place }; });
};

/** What got better for someone, best news first. before: everything up to this week; prev: the week before it. */
function better(w, prev, before, days, prevDays, kinds) {
  const out = [], say = (kind, text) => out.push({ kind, text });
  if (before && !before.active) say("first", `First workout on the board, ${plural(w.points, "point")}`);
  if (prev?.active) {
    if (w.active > prev.active && w.active / days > prev.active / prevDays) say("days", `Worked out ${w.active} days, up from ${prev.active}`);
    const now = Math.round(w.points / days), then = Math.round(prev.points / prevDays);
    if (then && now > then) say("points", days === prevDays ? `${fmt(w.points)} points, up from ${fmt(prev.points)}` : `Averaged ${now} points a day, up from ${then}`);
  }
  if (before?.active) {
    if (!prev?.active) say("back", `Back at it with ${plural(w.workouts || w.active, "workout")}`);
    if (w.longest > before.longest) say("longest", `Longest workout yet, ${hours(w.longest)}`);
    if (w.best > before.best) say("best", `Best day yet, ${plural(w.best, "point")}`);
    const fresh = w.kinds.filter((k) => k !== "sport" && !before.kinds.includes(k));
    if (fresh.length) say("new", `Tried something new: ${fresh.slice(0, 2).map((k) => kinds[k].toLowerCase()).join(" and ")}`);
  }
  if (!out.length || !before) {
    if (w.active > 1) say("showed", `Showed up ${w.active} days`);
    if (w.minutes) say("time", `${hours(w.minutes)} of work in the bank`);
    say("score", `Put ${plural(w.points, "point")} on the board`);
  }
  return out;
}

/** Two goals a week, and nobody twice until everyone who has one has been picked. */
function goals(players, all, index, skip) {
  let done = new Set(), pick = [];
  for (let i = 0; i <= index; i++) {
    const { start, end } = all[i], can = players.filter((p) => p.goal && tally(p, dateRange(start, end)).points > 0).sort((a, b) => a.id - b.id);
    // The top three already get plenty of attention, so they go after everyone else
    const pts = (p) => tally(p, dateRange(start, end)).points, high = (p) => players.filter((o) => pts(o) > pts(p)).length < 3;
    can.sort((a, b) => high(a) - high(b));
    const next = () => { let left = can.filter((p) => !done.has(p.id)); if (left.length < Math.min(2, can.length)) { left = [...left, ...can.filter((p) => done.has(p.id))]; done = new Set(); } return left; };
    let left = next();
    if (i === index && left.length) { const n = (skip * 2) % left.length; left = [...left.slice(n), ...left.slice(0, n)]; }
    pick = left.slice(0, 2);
    for (const p of pick) done.add(p.id);
  }
  return pick;
}

/**
 * Who gave and got the most fires and caps, on workouts from this week. Reacting to your own doesn't count.
 * Skipped when nobody did, or when more than three people are level.
 */
function reactionAwards(players, me, workouts) {
  const got = { fire: {}, cap: {} }, gave = { fire: {}, cap: {} }, viewer = players.find((p) => p.id === me)?.name;
  for (const x of workouts) for (const kind of ["fire", "cap"]) {
    const r = x.reactions?.[kind];
    if (!r) continue;
    // The feed leaves whoever is asking out of the names, and says mine instead
    for (const name of [...r.names, ...(r.mine && viewer ? [viewer] : [])]) if (name !== x.name) {
      got[kind][x.name] = (got[kind][x.name] || 0) + 1;
      gave[kind][name] = (gave[kind][name] || 0) + 1;
    }
  }
  const most = (key, title, counts, text) => {
    const n = Math.max(0, ...players.map((p) => counts[p.name] || 0)), who = players.filter((p) => counts[p.name] === n);
    return n && who.length <= 3 ? { key, title, who, text: text(n) } : null;
  };
  return [
    most("celebrity", "Biggest celebrity", got.fire, (n) => `Got ${plural(n, "fire")}`),
    most("cheerleader", "Biggest cheerleader", gave.fire, (n) => `Gave ${plural(n, "fire")}`),
    most("cheater", "Biggest cheater", got.cap, (n) => `Got ${plural(n, "cap")}`),
    most("narc", "Biggest narc", gave.cap, (n) => `Gave ${plural(n, "cap")}`),
  ].filter(Boolean);
}

/** workouts: everyone's, from the feed, for this week. skip: how many times they asked for different goals. */
export function recap({ players, rules: r, me }, workouts, index, skip = 0) {
  const all = weeks(r), { name, start, end } = all[index], dates = dateRange(start, end);
  const prevWeek = all[index - 1], earlier = prevWeek && dateRange(r.start, prevWeek.end), prevDates = prevWeek && dateRange(prevWeek.start, prevWeek.end);
  const T = new Map(players.map((p) => [p.id, { w: tally(p, dates), prev: prevDates && tally(p, prevDates), before: earlier && tally(p, earlier), streak: streak(p, start, end, r.start) }]));
  const w = (p) => T.get(p.id).w, week = ranked(players, (p) => w(p).points);
  const wasOverall = new Map(earlier ? ranked(players, (p) => T.get(p.id).before.points).map((x) => [x.id, x.place]) : []);
  const overall = ranked(players, (p) => sum(dateRange(r.start, end), (d) => p.days[d]?.points)).map((x) => ({ ...x, up: Math.max(0, (wasOverall.get(x.id) ?? x.place) - x.place) }));
  const winners = week.filter((x) => x.place === 1);

  const best = (key, title, score, text, floor = 0, most = 3) => {
    const n = Math.max(0, ...players.map(score)), who = players.filter((p) => score(p) === n);
    return n > floor && who.length <= most ? { key, title, who, text: text(n) } : null;
  };
  const inWeek = workouts.filter((x) => x.points > 0 && x.date >= start && x.date <= end), big = inWeek.reduce((a, b) => (!a || b.points > a.points ? b : a), null);
  const effort = big && { key: "bestday", title: "Biggest effort", who: players.filter((p) => p.name === big.name), text: `${big.type}, ${hours(big.minutes)}, ${plural(big.points, "point")}` };
  const highlights = [effort, best("streak", "Longest streak", (p) => T.get(p.id).streak, (n) => `${n} days in a row`, 1, Infinity)].filter(Boolean);
  // Then two more, spreading them around when someone is running away with it
  const more = [best("hard", "Most hard minutes", (p) => w(p).hard, (n) => `${fmt(n)} minutes in zone 3+`), best("time", "Most time", (p) => w(p).minutes, (n) => hours(n)),
    best("variety", "Most variety", (p) => w(p).kinds.length, (n) => `${n} different activities`, 1), best("lifting", "Most lifting", (p) => w(p).lifting, (n) => hours(n))].filter(Boolean);
  const seen = (h) => sum(h.who, (p) => highlights.filter((x) => x.who.some((q) => q.id === p.id)).length + winners.filter((x) => x.id === p.id).length) / h.who.length;
  while (highlights.length < 4 && more.length) highlights.push(more.splice(more.indexOf(more.reduce((a, b) => (seen(b) < seen(a) ? b : a))), 1)[0]);

  // Being one of "5 people" doesn't count as a mention
  const starred = new Set([...winners.map((x) => x.id), ...highlights.flatMap((h) => (h.who.length > 3 ? [] : h.who.map((p) => p.id)))]), used = {};
  // From the bottom of the week up, so the people doing a little get the pick of the lines
  const leveling = week.filter((x) => !starred.has(x.id)).reverse().map((x) => {
    const t = T.get(x.id), can = better(t.w, t.prev, t.before, dates.length, prevDates?.length, r.kinds);
    const line = can.reduce((a, b) => ((used[b.kind] || 0) < (used[a.kind] || 0) ? b : a));
    used[line.kind] = (used[line.kind] || 0) + 1;
    return { id: x.id, name: x.name, photo: x.photo, text: line.text };
  });
  return {
    name, start, end, span: index || all[0].name.startsWith("Week") ? "week" : "weekend", first: !index, soFar: r.today <= end && Date.now() < Date.parse(r.closesAt), last: index === all.length - 1,
    range: `${niceDate(start, { month: "long", day: "numeric" })} to ${niceDate(end, { day: "numeric" })}`,
    winners, week, overall, highlights, leveling,
    awards: reactionAwards(players, me, workouts.filter((x) => x.date >= start && x.date <= end)),
    goals: goals(players, all, index, skip).map((p) => ({ id: p.id, name: p.name, photo: p.photo, goal: p.goal, text: `This ${index || all[0].name.startsWith("Week") ? "week" : "weekend"}: ${plural(w(p).active, "active day")}, ${hours(w(p).minutes)}, ${plural(w(p).points, "point")}` })),
    moreGoals: players.filter((p) => p.goal && w(p).points > 0).length > 2,
    group: { people: week.length, workouts: sum(players, (p) => w(p).workouts), minutes: sum(players, (p) => w(p).minutes), points: sum(week, (x) => x.points) },
  };
}

export const together = (g) => `${plural(g.people, "person").replace("persons", "people")}, ${plural(g.workouts, "workout")}, ${hours(g.minutes)} of work`;
export const EMOJI = { celebrity: "🌟", cheerleader: "📣", cheater: "🧢", narc: "🚨", bestday: "💥", streak: "🔥", hard: "⚡", time: "⏱️", variety: "🎨", lifting: "🏋️" };
/** The same thing as a message. */
export function asText(x, title) {
  const row = (l) => l.map((p) => `${p.place}. ${p.name} ${fmt(p.points)}`).join("\n");
  return [
    `${title}: ${x.name} recap${x.soFar ? " so far" : ""}\n${x.range}. ${together(x.group)}.`,
    x.winners.length && `👑 ${list(x.winners.map((p) => p.name))} ${x.soFar ? "leading" : "won"} the ${x.span} with ${fmt(x.winners[0].points)} points\n${x.highlights.map((h) => `${EMOJI[h.key]} ${h.title}: ${crowd(h.who)}. ${h.text}`).join("\n")}`,
    x.awards.length && `The group has spoken\n${x.awards.map((h) => `${EMOJI[h.key]} ${h.title}: ${crowd(h.who)}. ${h.text}`).join("\n")}`,
    x.goals.length && `🎯 Goal check\n${x.goals.map((g) => `${g.name}: “${g.goal}” ${g.text}`).join("\n")}`,
    x.leveling.length && `📈 Leveling up\n${x.leveling.map((p) => `${p.name}: ${p.text}`).join("\n")}`,
    x.week.length && `This ${x.span}\n${row(x.week)}`,
    x.overall.length && !x.first && `Overall\n${row(x.overall)}`,
  ].filter(Boolean).join("\n\n");
}
