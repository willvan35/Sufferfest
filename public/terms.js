// The terms and conditions. Every number comes from src/rules.js, so the terms can't drift from
// the scoring. Change a rule and the wording follows; change what a clause means and bump
// termsVersion in rules.js.
//
// Format: "# Heading" starts an article, "> " is its plain summary, "- " a clause, "  * " a sub-clause.
// "[name]" at the start of a clause labels it and {{name}} anywhere refers to its number.
import { capsNeeded, closeTime, dateRange, isWeekend, niceDate } from "./common.js";
import { EXAMPLES, workOut } from "./examples.js";

const long = (d) => niceDate(d, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
const pct = (x) => Math.round(x * 100) + "%";
const hrs = (min) => `${min / 60} hours`;
const pts = (n) => (n === 1 ? "1 Point" : `${n} Points`);

/** What belongs under each Strength & Control activity. */
const INCLUDES = {
  strength: "free weights, machines, cables, bands, kettlebells, bodyweight strength such as push-ups and pull-ups, core workouts, powerlifting, bodybuilding, and anything a watch calls \"strength\" or \"core\"",
  pilates: "mat and reformer, in a class or alone",
  yoga: "any style, including vinyasa, power, hot, hatha and yin, in a class or alone. The rest at the end of a class is part of the class",
  barre: "any barre class or workout",
};
const and = (list) => (list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0]);

/** Needs what the site sends with the rules: kinds and groups, as well as rules.js itself. */
export function termsText(r) {
  const days = dateRange(r.start, r.end), ends = days.filter((d) => isWeekend(d, r)).length, week = days.length - ends;
  const wd = r.capMinutes.weekday, we = r.capMinutes.weekend, z2 = r.pointsPerMinute.zone2, z3 = r.pointsPerMinute.zone3, ez = r.pointsPerMinute.easy, lim = r.easyMinutes;
  const name = (k) => r.kinds[k], control = and(r.strengthControl.map((k) => (k === "pilates" ? name(k) : name(k).toLowerCase())));
  const dock = pct(r.penalty.dock), share = r.penalty.share === 2 / 3 ? "two-thirds" : pct(r.penalty.share);
  const others = r.groups.filter(([, list]) => list !== r.strengthControl && !r.strengthControl.includes(list[0]));
  const best = (week * wd + ends * we) * z3;
  const extra = r.extraWeekendDays.length
    ? `The following dates also receive the Weekend Cap: ${r.extraWeekendDays.map(long).join("; ")}. No other holiday does.`
    : "Public holidays that fall on a weekday, including New Year's Day and Martin Luther King Jr. Day, are Weekdays. A day off work is not a Weekend Day. A Friday that feels like a Saturday is a Friday.";
  const close = `${closeTime(r)} on ${long(r.end)}`;
  const decided = (end) => new Date(Date.parse(end + "T12:00:00Z") + 864e5).toISOString().slice(0, 10); // midnight after a week, as in src/bets.js
  const before = days.filter((d) => d < r.wagerWeeks[0][0]), md = (d) => niceDate(d, { month: "long", day: "numeric" });
  const loose = before.length > 1 ? `${md(before[0])} through ${md(before.at(-1))}` : "";
  return `
# The short version
> The whole competition on one screen. If you only read one article, read this one.
- Every workout must be recorded with heart rate, on your Apple Watch or Garmin. No heart rate means no Points, in any activity.
- Get each workout onto the Site by syncing it or logging it yourself.
- You earn Points by the minute. Your heart rate decides how much each minute is worth:
  * Hard (Zone 3 and up): ${pts(z3)} a minute, whatever the activity;
  * Moderate (Zone 2): ${pts(z2)} a minute, whatever the activity; and
  * Easy (below Zone 2): ${pts(ez)} a minute in Strength & Control, and 0 in everything else.
- Strength & Control means ${control}. Nothing else is in it.
- Easy minutes in Strength & Control stop earning after ${lim} a day. That is one limit for the whole day, not one for each workout. Moderate and hard minutes don't use it up.
- At most ${wd / 60} hours a day count on Weekdays, and ${we / 60} hours on Saturdays and Sundays. If you go over, your best minutes are the ones that count.
- The zones are your own. They come from your resting and maximum heart rate, not from your watch's settings.
- A workout you log yourself needs a screenshot of its heart rate chart. Everyone can see it.
- Every fire 🔥 someone else puts on a workout adds ${pts(r.firePoints)} to it.
- If ${share} of everyone else puts a cap 🧢 on a workout, it loses ${dock} of its Points.
- Everything must be finished and on the Site before ${close}.
- Most Points wins.
- [short] This article, and the "In short" line at the top of each article below, are here to help. They leave things out. The numbered clauses are the actual rules, and they win if the two ever seem to differ.

# Preamble and acceptance
> Ticking the box when you joined means you agreed to all of this, read or not.
- These Terms and Conditions (the "Terms") govern ${r.title} (the "Challenge"), a fitness competition among friends. They are long on purpose. Nearly every clause exists because somebody, at some point, was going to argue about it.
- [accept] A person accepts these Terms by ticking the box when joining. The Site records the version accepted and the time. Not having read the Terms is not a defense, a mitigating circumstance, or a personality.
- If these Terms change before the Contest Period begins, the Organizer will say so in the Group Chat. Anyone who takes part after that accepts the new version.
- These Terms were available to every Participant before that Participant joined. An objection to a rule that could have been raised before joining, and was not, is waived.
- These are house rules for a friendly competition. They are written like a contract because precision settles arguments, not because anyone intends to go to court. Nobody should.
- Where the short explanations elsewhere on the Site differ from these Terms, these Terms win. Where these Terms differ from how the Site actually scores a workout, see {{bug}}.

# Definitions
> What the capitalized words mean. Easy, Moderate and Hard are the three effort levels.
- "Organizer" means the person running the Challenge, who holds the organizer key to the Site.
- "Participant" means a person who has joined through the Site, accepted these Terms, and not withdrawn or been removed. The Organizer may also be a Participant.
- "Site" means the Challenge website, including the Leaderboard, Feed, Log, Wager, Info and Profile pages.
- "Contest Period" means ${long(r.start)} through ${long(r.end)}, both included, closing early on the last day under {{deadline}}.
- "Contest Time" means the time in the ${r.timezone} time zone, whatever a Participant's own clock, phone or mood says.
- "Workout" means one recording of Eligible Activity with a start and an end, or one Manual Entry.
- "Synced Workout" means a Workout that reaches the Site as data from a device or app, by any route other than a Manual Entry.
- "Manual Entry" means a Workout added by filling in the form on the Log page, whether the numbers came from an AI, a screenshot, or a Participant's own reading.
- "Zone 2" and "Zone 3+" have the meanings given in {{zones}}. The Site also calls Zone 2 "Moderate" and Zone 3+ "Hard". They are the same thing. "Zone 3+" includes every intensity above Zone 3. There is no bonus for Zone 4, Zone 5, or seeing stars.
- "Easy Minutes" means minutes with heart rate recorded, below Zone 2.
- "Zone Minutes" means minutes in Zone 2 or Zone 3+.
- "Strength & Control" means the activities listed in {{control}}: ${control}.
- "Easy Limit" means the ${lim} Easy Minutes a day that can earn Points in Strength & Control, under {{easylimit}}.
- "Daily Cap" means the limit in {{cap}}. "Weekend Cap" means the Daily Cap for a Weekend Day.
- "Weekend Day" means a Saturday or Sunday, and any date listed in {{holidays}}. Every other day is a "Weekday".
- "Point" means a unit of score with no cash value, no exchange value, and an unreasonable amount of emotional value.
- "Group Chat" means the group conversation the Organizer uses for the Challenge.
- "Void" means to mark a Workout as scoring nothing. A Voided Workout stays visible with the reason.
- "Including" means "including but not limited to". Examples are examples, not complete lists.

# Joining
> Adults with an Apple Watch or a Garmin. One entry each. Joining late is fine, but you get no head start.
- The Challenge is by invitation. An invite code may not be passed on without the Organizer's agreement.
- One person, one entry. Nobody may hold two entries, share an entry, or compete as a team, a couple, or a dog.
- A Participant must be an adult, or have a parent or guardian's permission and the Organizer's agreement.
- [watch] Each Participant needs an Apple Watch or a Garmin that measures heart rate. No other device qualifies, and borrowing one for the month is fine.
- Each Participant needs a name on the Leaderboard by which the others can recognize them. The Organizer may require a different name if it is misleading, offensive, or impersonates another Participant. The same goes for profile photos and goals.
- [late] A person may join after the Contest Period starts. Workouts from earlier in the Contest Period count if they are Eligible Activity and can be synced or evidenced like anyone else's. There is no head start, handicap, prorating or sympathy adjustment for joining late.
- Nobody may join after the entry deadline in {{deadline}}.
- A personal link is a login. Without it, nothing on the Site can be seen except the Join and Info pages. A Participant is responsible for what is done with it. If it leaks, the Participant must tell the Organizer, who can replace it. Replacing it also disconnects RunGap and any Apple Shortcut until they are set up again.
- A Participant may withdraw at any time by telling the Organizer. Removal deletes that Participant's workouts and cannot be undone. A Participant who rejoins starts from whatever can be synced or evidenced again.

# The Contest Period and the calendar
> A workout belongs to the day it started, even if it runs past midnight. Anything before the contest is practice.
- [day] A Workout belongs to the calendar day on which it started. The whole Workout counts toward that day, even if it ends on the next one.
- It follows that:
  * a Workout that starts at 11:50 PM on the day before the Contest Period counts for nothing, including the part after midnight;
  * a Workout on the last day counts only if it is finished and on the Site before ${closeTime(r)}, under {{deadline}};
  * a Workout that starts on a Friday night and runs into Saturday is subject to the Weekday cap; and
  * a Workout that starts on a Sunday night and runs into Monday is subject to the Weekend Cap.
- [tz] The start day of a Synced Workout is the local date where the Workout took place, if the recording says what that was. If it does not, the date in Contest Time is used.
- For a Manual Entry, the start day is the date entered, which must be the local date where the Workout took place. The entry should be made while the Participant's phone or computer is set to that same time zone, since the Site uses the device's clock to match it against Synced Workouts.
- The Site will not accept a Manual Entry dated later than today in Contest Time. A Participant who is ahead of Contest Time may need to wait a few hours. This costs nothing, except on the last day, when {{deadline}} applies.
- A Participant who crosses time zones does not gain or lose a day. If travel produces two sessions on the same local date, they share one Daily Cap. If crossing the date line causes a date to be skipped or repeated, no replacement day is given and no second cap is created.
- Workouts dated before the Contest Period are tests. They appear in the Feed under "Pre-period", with the Points they would have earned, and never score. Workouts dated after the Contest Period never score either.
- "Today" and "This week" on the Leaderboard use Contest Time. Weeks run Monday to Sunday. These views are for fun. Only the Month total decides the Challenge.

# Heart rates and zones
> Your zones come from your own resting and maximum heart rate. Enter them honestly. They lock when the contest starts.
- [zones] Zones are set by heart rate reserve, which is the gap between a Participant's resting and maximum heart rate:
  * Zone 2 starts at resting heart rate plus ${pct(r.zone2From)} of the gap; and
  * Zone 3+ starts at resting heart rate plus ${pct(r.zone3From)} of the gap.
- Each starting point is rounded to the nearest whole beat. A minute exactly on a starting point is in the higher zone. For example, a maximum of 190 and a resting rate of 50 gives Zone 2 from ${Math.round(50 + 140 * r.zone2From)} and Zone 3+ from ${Math.round(50 + 140 * r.zone3From)}.
- These are the only zones that matter. Zones shown by a watch, an app, a treadmill, a coach, a lab or a wall poster are irrelevant, even if they are better, more scientific, or cost money.
- [honest] A Participant must enter their heart rates honestly:
  * maximum heart rate is the highest rate the Participant has reliably recorded, or, if unknown, the Site's estimate; and
  * resting heart rate is the recent typical figure from the Participant's watch or app, or counted by hand at rest, or, if neither is possible, the Site's estimate. It is not the reading taken after coffee, on a call, or while reading these Terms.
- Understating a maximum or a resting heart rate lowers the zones and is an advantage. Doing it on purpose is cheating under {{cheating}}.
- [lock] A Participant may change their own heart rates until the Contest Period begins in Contest Time. After that they are locked, and only the Organizer can change them. A Participant who joins later is locked from the moment of joining.
- The Organizer may correct a Participant's heart rates during the Challenge if:
  * they contain a typing mistake;
  * a credible recording shows the real maximum is higher than the one entered, including when that was an estimate; or
  * they were not entered in line with {{honest}}.
- [rescore] A correction applies to the whole Contest Period, not only from that day on. Every one of that Participant's Synced Workouts is scored again with the new zones, and Points may go up or down.
- Manual Entries hold minutes already sorted into zones, so a correction does not change them automatically. After a correction the Participant must remove and re-enter any Manual Entry whose minutes would be different.
- Getting fitter during the month, and so having a lower resting heart rate, is not grounds for a correction. Congratulations.
- [medical] A Participant whose heart rate is affected by medication, pregnancy, a health condition or a device such as a pacemaker may ask the Organizer privately for suitable heart rates. The Organizer will not share the reason. The heart rates themselves are visible in effect, because everyone's zone cutoffs are shown.

# Eligible Activity
> If you did it on purpose, with your own body, as exercise, it counts. Saunas, stress and caffeine do not.
- "Eligible Activity" means deliberate physical exercise by the Participant, in the Participant's own body, recorded as a workout.
- Every kind of exercise can earn Points in Zone 2 and Zone 3+. Running, cycling, swimming, skiing, hiking, walking, rowing, climbing, surfing, dancing, team sports, lifting, Pilates, pickleball and chasing children on purpose are all eligible. The kind of activity matters only for Easy Minutes, under {{easylimit}}.
- Exercise that is also useful is eligible if it is recorded as a workout, including commuting on foot or by bike, shoveling snow, moving furniture and yard work.
- E-bikes, indoor trainers, treadmills and pulled sleds are eligible. Heart rate already accounts for how much help the machine gave.
- [notexercise] The following are not Eligible Activity, whatever the heart rate:
  * saunas, steam rooms, hot tubs, hot weather, cold plunges and fevers;
  * caffeine, nicotine, alcohol, medication or any other substance;
  * stress, anger, fear, public speaking, job interviews, video games, horror films, sporting events watched from a seat, and this Challenge's standings;
  * riding as a passenger, or driving a car, motorcycle, boat, snowmobile or other powered vehicle;
  * chairlifts, gondolas, lodge time and lines, although {{breaks}} applies to short ones inside a recording;
  * meditation, breathing exercises, massage and lying still, unless it is an ordinary part of a class that is otherwise exercise;
  * sleep, including vigorous dreams;
  * intimate activity of any kind, regardless of duration or effort. Nobody wants to audit the screenshot; and
  * leaving a workout running through ordinary daily life to collect stray minutes.
- [breaks] A recording may include ordinary short breaks such as traffic lights, water, a chairlift, or waiting for a friend. Heart rate decides what those minutes are worth, and {{rest}} covers rest in Strength & Control. A recording that is mostly not exercise is not a Workout.
- A device must be worn by the Participant during the Participant's own effort. Putting it on another person, an animal, a metronome or a drill is cheating, however funny.
- A warm-up and cooldown are part of the Workout. They score like any other minute.

# Recording
> Record on your Apple Watch or Garmin. No heart rate means no Points, whatever the activity.
- Workouts must be recorded on the Participant's Apple Watch or Garmin, as required by {{watch}}. A chest strap or arm band of any brand is allowed if it is paired to that Apple Watch or Garmin. Workouts recorded only on another device do not count.
- [nohr] No heart rate means no Points, in every activity, including Strength & Control. Pace, distance, power, calories, step count, perceived effort, how hard it felt, whether the Participant could hold a conversation, sweat and witnesses are not substitutes. Neither is an estimate based on a similar Workout.
- If a device dies or loses signal partway, the part it recorded counts. The missing part does not, unless another device recorded it. This is sad, and it is also the rule.
- A Participant who forgets to start a workout may use heart rate their device recorded in the background, as a Manual Entry with a screenshot showing the readings for that time.
- A Participant who forgets to stop a workout must not benefit. If the extra time earned Points, the Participant must ask the Organizer to Void the Workout and may add the real portion as a Manual Entry.
- [bad] Sensors make mistakes, including locking onto running cadence or spiking in the cold. A Participant who sees that a recording is plainly wrong in their favor must say so. The Organizer may Void it, and the Participant may add a corrected Manual Entry if reliable evidence exists.
- Readings that are too low are not corrected by estimate. If a second device recorded the same session properly, that recording may be used.
- Wearing two devices is allowed. Submitting both to keep whichever scores higher is not. The more reliable recording should be submitted, and a chest strap is presumed more reliable than a wrist.
- Workouts may not be edited to change heart rate, start time, length or type before they are sent, except to trim time that was not part of the Workout.

# How minutes are scored
> Each minute gets your average heart rate for that minute, which makes it easy, moderate or hard. Add up the minutes and that is your score.
- A Synced Workout is scored by clock minutes. For each one, the Site averages all heart rate readings that fall inside the Workout, rounds that average to a whole beat, and gives the minute to the matching zone.
- A minute with at least one valid reading is scored on that reading or readings. A minute with none, such as during a pause, counts for nothing in any activity. Readings below 30 or above 240 beats a minute are ignored.
- The first and last minutes of a Workout count only for the seconds that were part of it.
- [round] Each Workout is rounded to whole minutes: Zone 3+ to the nearest minute, then Zone Minutes in total to the nearest minute, with Zone 2 taking the difference. Easy Minutes are the rest of the minutes that have heart rate, also in whole minutes. No other rounding is applied, and nobody is owed the leftover seconds.
- [rates] What each minute earns:
  * Zone 3+ (Hard): ${pts(z3)}, in any activity;
  * Zone 2 (Moderate): ${pts(z2)}, in any activity;
  * below Zone 2 (Easy), in Strength & Control: ${pts(ez)}, up to the Easy Limit; and
  * below Zone 2 (Easy), in anything else: nothing.
- An Easy Minute that earns nothing uses up none of the Daily Cap.
- [examples] Examples, each as the only Workout that day:
${EXAMPLES.map((x, i) => { const w = workOut(x, r); return `  * ${x.what}: ${w.sum} = ${w.points === 1 ? "1 Point" : w.points + " Points"}${i === EXAMPLES.length - 1 ? "." : ";"}`; }).join("\n")}
- The only bonus is for fires, under {{fire}}. There is no bonus for distance, elevation, speed, streaks, weather, early mornings, personal records, races or suffering. The name of the Challenge does not create an entitlement.
- Because each minute is scored on its average, very short efforts may average into a lower zone. This affects everyone equally.

# Strength & Control
> Lifting, Pilates, yoga and barre are hard in ways a heart rate can miss, so their easy minutes count too, up to ${lim} a day. Moderate and hard minutes score like cardio.
- [control] These activities, and only these, are Strength & Control:
${r.strengthControl.map((k, i, l) => `  * ${name(k)}${INCLUDES[k] ? `: ${INCLUDES[k]}` : ""}${i === l.length - 1 ? "." : ";"}`).join("\n")}
- [notcontrol] Everything else scores on heart rate only, so its Easy Minutes earn nothing. The Log page offers these types:
${others.map(([g, list], i) => `  * ${g}: ${and(list.map(name))}${i === others.length - 1 ? "." : ";"}`).join("\n")}
- These are the ones people ask about. They are not Strength & Control:
  * stretching, mobility work, foam rolling, tai chi and physical therapy exercises, which count as "${name("sport")}" and may not be logged as yoga or Pilates;
  * HIIT, CrossFit, circuits and bootcamps, which are "${name("hiit")}", except under {{hybrid}};
  * climbing, boxing, martial arts and dance, which have their own types; and
  * carrying, shoveling and yard work, which count as "${name("sport")}", however heavy it was.
- [easylimit] In Strength & Control, each Easy Minute earns ${pts(ez)}, for up to ${lim} Easy Minutes a day (the "Easy Limit"). In detail:
  * the Easy Limit is for the whole day. A lift in the morning and Pilates at night share the same ${lim};
  * Zone 2 and Zone 3+ minutes do not use up the Easy Limit, and keep earning after it is reached;
  * Easy Minutes that count do use up the Daily Cap; and
  * unused Easy Minutes do not carry over to another day.
- For example, 40 easy minutes of lifting and 40 easy minutes of yoga on the same day earn ${Math.min(80, lim) * ez} Points, not ${80 * ez}. If 10 more minutes of that yoga had been hard, they would add ${10 * z3} on top.
- [rest] Time runs from the start to the end of the recording. Normal rest between sets is included, and counts for whatever zone it is in. A pause records no heart rate, so it earns nothing. Travel, changing, long conversations and guarding a bench are not part of the Workout, and must not be recorded.
- Strength & Control needs heart rate like everything else, even though its Easy Minutes earn Points. If a watch loses the heart rate partway, the missing minutes earn nothing, under {{nohr}}.
- [hybrid] For sessions that are partly Strength & Control and partly something else:
  * if they were recorded separately, each is scored as what it was;
  * if they were recorded together, the whole recording is whichever took up more of the time;
  * a HIIT, circuit or CrossFit session is Strength & Control only if most of it was lifting in sets with real rest between them; and
  * a class with a blended name, such as Pilates fusion or yoga sculpt, goes by what most of the class was.
- If either the app or the recording describes a session as strength training, the Site treats it as ${name("strength")}.
- Labeling something as Strength & Control to collect Easy Minutes it should not earn, such as logging a walk as yoga, is cheating under {{cheating}}.

# The Daily Cap
> ${wd / 60} hours on weekdays, ${we / 60} on weekends. Go over, and your best minutes are kept.
- [cap] No more than ${hrs(wd)} (${wd} minutes) can count on a Weekday, and no more than ${hrs(we)} (${we} minutes) on a Weekend Day. The cap limits minutes, not Points.
- It follows that, before any fires, the most anyone can score is ${(wd * z3).toLocaleString("en-US")} Points on a Weekday, ${(we * z3).toLocaleString("en-US")} on a Weekend Day, and ${best.toLocaleString("en-US")} over the Contest Period's ${week} Weekdays and ${ends} Weekend Days. Please do not try.
- [holidays] ${extra}
- The Daily Cap applies to the whole day, with every Workout pooled together. Splitting a session up, or joining sessions together, makes no difference to the cap.
- [order] If a day's minutes exceed the Daily Cap, they count in this order until it is full:
  * first, all Zone 3+ minutes;
  * then, all Zone 2 minutes; and
  * last, Easy Minutes in Strength & Control, up to the Easy Limit.
- Within each step, the minutes of the Workout that started earlier count first. This decides only which Workout shows the Points. It does not change the day's total.
- A Workout's Points may therefore go down when a harder Workout is added on the same day. The day's total does not go down as a result.
- Unused cap does not carry over, cannot be banked, borrowed, traded or donated, and is not refunded for illness, travel, work, weddings or hangovers.

# Duplicates and overlaps
> The same workout only counts once, even if it arrives twice.
- [dupes] The same session counts once, however many times or ways it arrives. Two Workouts are treated as the same session if they overlap by more than half the length of the shorter one.
- When that happens, the Site keeps one copy, in this order of preference:
  * a Synced Workout that scores Points over a Manual Entry;
  * then, a copy with a Cap Penalty over one without; and
  * then, the copy that scores more.
- Overlaps of half or less both count automatically. If that means the same minutes scored twice, the Participant must tell the Organizer, who may Void one of them.
- Sending the same Synced Workout again updates it and does not add a second one.
- A Participant should connect only one source to RunGap. Connecting several creates duplicates, and any mess that results is the Participant's to report.
- Doing two things at once is one Workout. A person cannot earn Points for cycling and rowing at the same time.

# Manual Entries
> Logging it yourself is fine and scores the same. Attach a screenshot of the heart rate chart and check the numbers, because they are yours.
- Manual Entries are equal to Synced Workouts for scoring. They are marked "Manual" everywhere because they rest on trust.
- The Participant is responsible for the numbers, even if an AI read them. "The AI said so" is an explanation, not a defense. The Participant must compare the numbers with the screenshot before adding them.
- Zone Minutes must be worked out from a heart rate chart or readings, using the Participant's own zones on the Site. Zone totals from a watch or app may be used only if their ranges match those zones exactly.
- [evidence] A Participant must keep evidence for each Manual Entry until the results are final. Good evidence is a screenshot showing the heart rate chart with readable axes, the date, the start time and the length. This applies to Strength & Control too, even if every minute was easy.
- A screenshot must be attached when adding a Manual Entry, including for Strength & Control. The Site does not accept one without it. A screenshot that is unreadable, or does not show the Workout's heart rate, is not evidence, and {{noevidence}} applies.
- The Site shows how each Manual Entry was made, what was changed in any AI-read numbers, when it was added, and any screenshot. Editing is not suspicious in itself. Fixing a misreading is encouraged.
- A Manual Entry cannot be edited after it is added. The Participant may remove it and add a new one, unless it has been Voided or has a Cap Penalty.
- [tolerance] Reading a chart is imprecise. A Manual Entry stands if its Zone 2 and Zone 3+ minutes are each within 5 minutes or 10% of what the evidence shows, whichever is more. Consistently landing at the generous end of that range is not imprecision.
- If a Workout first added manually later syncs, the Synced Workout takes over under {{dupes}}, even if it scores less, as long as it scores Points.

# Fires, caps and penalties
> Each fire from someone else adds ${pts(r.firePoints)}. If ${share} of the group caps a workout, it loses ${dock} of its Points until they are won over.
- [fire] Each fire 🔥 that another Participant puts on a Workout in the Feed adds ${pts(r.firePoints)} to it. In detail:
  * each person can give a Workout one fire, and can take it back, which takes the Point back too;
  * a fire on your own Workout adds nothing;
  * a Workout that was worth no Points of its own gets nothing from fires; and
  * Points from fires are on top of the Daily Cap and do not use it up.
- Fires belong to the copy of the Workout they were put on. If that copy is removed or replaced by another under {{dupes}}, its fires do not move over.
- Splitting one session into several Workouts to collect more fires is not allowed. The Organizer may Void the extra ones. Agreeing to trade fires, whatever the Workout, is unsporting.
- [penalty] The cap 🧢 in the Feed means "I don't believe this". When enough other Participants have capped a Workout, it is docked ${dock} of the Points it would have had, fires included (a "Cap Penalty"). It happens automatically and the Workout is marked for everyone to see.
- [enough] "Enough" is ${share} of all the other Participants on the Site, rounded up, and never fewer than ${r.penalty.minimum}. In detail:
  * the person whose Workout it is does not count, and capping your own Workout does nothing;
  * everyone else who has joined counts, whether or not they are active; and
  * for example, it takes ${[5, 7, 10, 13].map((n) => `${capsNeeded(n, r)} caps with ${n} Participants`).join(", ")}.
- The number needed follows the number of Participants. If someone joins or leaves, a Cap Penalty can appear or go away.
- The Points lost are rounded down. A Workout worth 45 Points loses ${Math.floor(45 * r.penalty.dock)} and keeps ${45 - Math.floor(45 * r.penalty.dock)}.
- Only Points are docked. The Workout's minutes stay as they are, so they still use up the Daily Cap and the Easy Limit, and still count as minutes for {{ties}} and for wagers about minutes.
- A Workout can only get one Cap Penalty. More caps do not dock it further.
- [uncap] Anyone can take their cap back. If that leaves too few, the Cap Penalty is lifted and the Points return.
- A Participant with a Cap Penalty should show the group their evidence. Anyone convinced by it should take their cap back.
- A Manual Entry with a Cap Penalty cannot be removed, and entering the same session again does not get rid of the penalty. If the same session later syncs from a watch and scores Points, the Synced Workout takes over under {{dupes}}, without the penalty.
- The Organizer cannot give, lift or change a Cap Penalty, but may still Void a Workout, which scores nothing.
- Fires and caps lock at the entry deadline in {{deadline}}. After that none can be added or taken back, and every Cap Penalty in place is final.
- Cap a Workout only if you honestly doubt it. Capping to hurt a rival, or agreeing with others to do so, is cheating under {{cheating}}.
- The skull 💀 is only for fun and changes nothing.

# Activity types
> Pick what you actually did. It matters because Strength & Control scores easy minutes and nothing else does.
- Every Workout needs the type that best describes it. The type matters for Points only because Strength & Control earns Easy Minutes, but it also shows in the Feed, the charts and some wagers.
- The types a Participant can pick, by heading, are:
${r.groups.map(([g, list], i, all) => `  * ${g}: ${and(list.map(name))}${i === all.length - 1 ? "." : ";"}`).join("\n")}
- Watches use their own names. The Site matches them to this list as best it can, and the Participant must check that it did.
- A Participant must correct a type that is wrong in a way that affects Points, in either direction. The Site shows the original type next to the correction.
- Changing a type to gain Points the session did not earn is cheating under {{cheating}}.
- If no type fits, pick the closest one outside Strength & Control, or "${name("sport")}". They all score the same.

# Deadlines
> Finished and on the Site before ${closeTime(r)} on ${md(r.end)}. No extensions for dead phones.
- Workouts may be added at any time during the Contest Period, in any order, and as late as the entry deadline. There is no penalty for being late within it.
- [deadline] The entry deadline is ${close}, in Contest Time. A Workout must be finished and posted to the Site before then to count. What matters is when it reaches the Site. A Workout finished an hour before that arrives a minute after does not count.
- At the entry deadline the Site stops accepting new Workouts, removals and type changes from Participants, by every route. This applies to the Leaderboard and to wagers alike.
- A sync that failed, a phone that died, an app that did not open, or a subscription that lapsed does not extend the deadline. Figure it out by then. A Participant should check the Log page well before it passes and use a Manual Entry if anything is missing.
- The deadline is extended only if the Site itself was down for more than an hour in the final 6. The Organizer then sets a new time that evening, for everyone, in the Group Chat.
- [disputedeadline] The dispute deadline is when the Organizer announces the final results, which is expected to be that same evening. The Organizer will ask for any last disputes before doing so.
- Standings are provisional until then. Taking a victory lap before the announcement is at the Participant's own risk.

# Winning
> Most Points wins. For first place, hard minutes break a tie.
- The winner is the Participant with the most Points for the Contest Period when results are final.
- [ties] If Participants are tied for first, the winner is the one with, in this order:
  * more Zone 3+ minutes counted;
  * then, more days with at least 1 Point;
  * then, fewer Manual Entries counted; and
  * if still tied, they share the win and must be gracious about it.
- Ties for any other place are shared. The Leaderboard shows tied Participants in the same place and does not apply {{ties}} itself. The Organizer does.
- If the winner is removed or disqualified, everyone below moves up.
- [prizes] There is no prize, entry fee, pot or stake unless the Organizer announced one in the Group Chat before the Contest Period began, including how it is paid out. Otherwise the reward is winning.

# Tokens are worthless
> Tokens are for bragging. They are not money and never will be.
- [tokens] Two Participants may wager each other tokens on the Wager page. Tokens exist purely for fun. They are completely worthless, on purpose and forever.
- Tokens are not dollars. They do not stand for dollars, are not pegged to dollars, and are not a nickname, code word or wink for dollars. The same goes for any other currency, cryptocurrency, gift card, goods, services, meals, drinks or favors.
- There is no way to exchange currency on the Site. The Site does not take, hold, send, track or pay out money, and has no feature for doing so.
- Tokens cannot be bought, sold, sent, traded, redeemed, cashed in, inherited or used to pay for anything, on the Site or off it. There is no exchange rate. The exchange rate is not zero. There isn't one.
- There is no token balance. The Wager page only counts who won and lost. A Participant who is down a million tokens has lost nothing except standing.
- A finished wager records who won how many tokens from whom. It is a record of what happened and not a debt. Nobody owes anybody anything, and nobody may ask to be paid.
- Tokens have no effect on Points, the Leaderboard, who wins the Challenge, or anything announced under {{prizes}}. They stop meaning anything at all when the Challenge ends, which is a small change.

# No cash side wagers
> No betting money or anything else of value. The Organizer can ban people from wagers for it.
- [nocash] Using the Wager page, or tokens, to arrange, record, settle or disguise a wager for money or anything else of value is not allowed. This applies whether it is agreed on the Site, in the Group Chat, in another chat, in person, or by meaningful eye contact.
- Agreeing in advance that a token is worth something, or deciding it afterward, breaks {{nocash}} equally. So does "just between us", "as a joke", and "whoever loses gets dinner".
- The Organizer does not run, approve, hold money for, or take a cut of any wager for value, and does not agree to the Site being used for one.
- A Participant who learns that tokens are being used this way should tell the Organizer. Nobody will be penalized for reporting it honestly.
- [suspicion] The Organizer, acting as commissioner, may act on reasonable suspicion. Proof is not required, because this is a fitness competition among friends and not a trial.
- [ban] If the Organizer suspects a breach of {{nocash}}, the Organizer may, at the commissioner's sole discretion, do any or all of these:
  * cancel the wager, and any other wager involving the same people;
  * ban anyone involved from wagers, for a time or for the rest of the Challenge;
  * remove anyone involved from the Challenge;
  * shut down the Wager page for everybody; and
  * say so in the Group Chat.
- A cancelled wager counts for nothing. No tokens are won or lost, and no replacement, refund or sympathy is due. Tokens being worthless, the damages are easy to calculate.
- A person who thinks they were banned unfairly may ask the Organizer to look again. {{conflict}} applies if the Organizer is one of the people in the wager.
- Participants are responsible for following the law where they are. These Terms do not make anything legal that isn't.

# How wagers work
> Two people agree on something, and whoever is right wins the other's tokens. You cannot bet on yourself to lose.
- There are three kinds of wager. In each one, two people make it and only they win or lose tokens. Anyone else it is about does not have to agree and is not part of it.
  * Head to head: one Participant does better than another at something.
  * Goal: one Participant reaches a number. One person says it happens and the other says it does not.
  * Race: Participants finish in particular places, as in a horse race. One person says it happens and the other says it does not.
- [throw] Nobody may wager on themselves to lose, and the Site will not accept it. Doing badly on purpose to swing a wager, or asking someone else to, is unsporting and may be treated under {{ban}}.
- If a person being wagered on leaves or is removed, the wager is cancelled and taken off the page, even if it was already decided.
- A challenge is private to the two people until it is accepted. An accepted wager is public and cannot be changed. A challenge not accepted in time under {{wagerdates}} lapses. Nobody has to accept a wager, or explain why not.
- Points and hard minutes are the counted ones on the Leaderboard, after the Daily Cap. For everything else, a Workout only counts if it was worth 10 or more Points before the Daily Cap, and then it counts in full, so:
  * "activity minutes" and "longest workout" use the whole length of the Workout, start to finish;
  * "lifting minutes" uses the whole length of ${name("strength")} Workouts, not just the minutes that earned Points. Pilates, yoga and barre are not lifting;
  * "workouts" is the number of Workouts, and "variety" is the number of different activity types; and
  * an "active day" is a day that earned 10 or more Points, and a "streak" is active days in a row, inside the dates of the wager.
- [racing] The kinds of race are:
  * win: finishes 1st. Place: finishes in the top 2. Show: finishes in the top 3;
  * exacta: names 1st and 2nd in the right order. Quinella: names the top 2 in any order; and
  * trifecta: names 1st, 2nd and 3rd in the right order. Trifecta box: names the top 3 in any order.
- A race is run on Points over its dates. Level Points are separated by the same steps as {{ties}}, for every place and not only first. Participants still level share the better place, so nobody takes the next one. Nobody places without a Point.
- [betfinal] Wagers are decided the moment they end, at the times in {{wagerdates}}, from what is on the Site at that moment. A decided wager does not change, even if a Workout is later added, corrected or Voided. Forgetting to sync is not grounds for appeal.
- For Weeks 1 to ${r.wagerWeeks.length - 1}, a Workout posted after the week has ended still counts on the Leaderboard but not for that week's wagers. A Workout Voided in a dispute after a wager was decided can change the final standings without changing the wager.
- Each side can risk a different number of tokens, so a long shot can pay more than it costs. The loser loses what they risked and the winner wins that same number.
- If a head to head wager is level, active days, workouts, streaks and variety are decided on Points over the same dates. If it is still level, or it was about something else, it is a tie and nobody wins tokens. Goals and races never tie.
- An accepted wager can be cancelled if both people agree before it is decided. Being behind is not a reason the other person has to accept.
- The Organizer may cancel any wager, except that the Organizer may not cancel their own to avoid losing. Disputes about the Organizer's own wagers follow {{conflict}}.

# Wager dates
> Each wager covers one numbered week or the whole month, and is decided the moment it ends.
- [wagerdates] Every wager covers one of these, and nothing else. All times are Contest Time:
${r.wagerWeeks.map(([a, b], i) => `  * Week ${i + 1}: from 12:00 AM on ${long(a)} through ${b === r.end ? close : `11:59 PM on ${long(b)}`}. It must be accepted before it starts, and is decided ${b === r.end ? "right then" : `at 12:00 AM on ${long(decided(b))}`};`).join("\n")} and
  * Whole month: from 12:00 AM on ${long(r.start)} through ${close}. It is decided right then.
- Which one a Workout falls in goes by the calendar day it started, under {{day}} and {{tz}}. A Workout that starts at 11:50 PM on a Sunday belongs wholly to the week that is ending.
- A week cannot be wagered on once it has started. Whole-month wagers can be made until the day before the Contest Period ends, always count from its first day, and must be accepted within three days.${loose ? ` ${loose} fall outside the numbered weeks and count only toward whole-month wagers.` : ""}
- If this page and the dates shown on the Wager page ever differ, this page wins.

# Disputes
> Say which workout and what is wrong with it. The Organizer decides, except about their own workouts, which everyone else votes on.
- [dispute] Any Participant may dispute a Workout, a set of heart rates or a decision by raising it with the Organizer, in the Group Chat or privately. A dispute must say which Workout or matter it is about and what is wrong with it. "This feels off" is a feeling. A cap is not a dispute. It has its own rules, under {{penalty}}.
- A dispute must be raised before the deadline in {{disputedeadline}}. After that, results stand, except where cheating under {{cheating}} is discovered later.
- The Participant whose Workout is disputed has 48 hours from being asked to provide evidence. The Organizer may allow more time for a good reason.
- [noevidence] If a Manual Entry is disputed and no reasonable evidence is provided in time, it will be Voided. This is not a finding of dishonesty.
- If evidence shows different numbers, and the difference is outside {{tolerance}}, the entry is Voided and may be added again with the right numbers, even if the entry deadline has passed. The Organizer will make that possible.
- A Synced Workout is presumed correct. The person disputing it must point to something specific, such as impossible readings, a wrong type, or activity listed in {{notexercise}}.
- The Organizer decides disputes, should give a short reason, and may ask others for their views. The decision is final.
- [conflict] The Organizer does not decide disputes about the Organizer's own Workouts or heart rates. Those are decided by a majority vote of the other Participants who choose to vote within 48 hours. If the vote is tied, the Workout stands.
- The same matter may be disputed once, unless new evidence appears. Repeating the argument louder is not new evidence.
- [objections] A complaint about a rule, rather than about how it was applied, will be noted, appreciated, and saved for next year. It does not pause, reopen or change anything this year.
- A dispute does not suspend the Challenge, the clock or the Daily Cap.
- Voided Workouts can be restored if the decision was mistaken.

# Fair play
> Do not cheat. Honest mistakes are fine, so just say so.
- [cheating] Cheating means gaining Points, or taking them from somebody else, through deliberate dishonesty. It includes false heart rates, invented or altered evidence, someone else's effort, knowingly mislabeled Workouts, repeated knowing double counting, using another person's link, and tampering with the Site.
- An honest mistake is not cheating. A Participant who reports their own mistake will have it fixed with no penalty, and is entitled to feel superior about it.
- Finding a gap in the rules is not cheating. The Organizer may still decide that a Workout made only to exploit a gap, against the plain purpose of the Challenge, does not count. That purpose is to reward consistent, honest effort.
- For cheating, the Organizer may do any of the following, in proportion to what happened:
  * Void the Workout;
  * Void every Manual Entry by that Participant that lacks evidence;
  * remove the Participant from the Challenge; and
  * bring it up at gatherings for years.
- Participants should be decent to each other. Trash talk is encouraged. Harassment, and comments about anyone's body, weight or health, are not.
- Every Participant is expected to audit their friends in good faith and to be audited without drama.

# The Site and other services
> If the Site gets a score wrong, it is fixed and re-scored for everyone.
- The Site is provided as it is. It may be slow, wrong or unavailable. The Organizer will make a reasonable effort to fix problems but does not promise to.
- [bug] If the Site scores something differently from these Terms, the Terms describe the intended result. The Organizer will fix the Site and score the whole Contest Period again for everyone, whoever it helps or hurts.
- Participants must report errors they notice, including ones in their favor.
- RunGap, Apple Shortcuts, Health Auto Export, Garmin, Apple, any AI app and other services belong to other companies. Their prices, outages, changes and mistakes are not the Organizer's responsibility.
- Participants pay for their own apps, subscriptions, devices and memberships. RunGap's subscription is between the Participant, RunGap and the App Store. The Organizer is not paid any of it. Participants are responsible for cancelling anything that renews. Nothing is reimbursed.
- If a sync route stops working, Participants must use another route or Manual Entries. A Participant is never owed Points for a Workout that did not reach the Site by the entry deadline.
- If the Site loses data, Workouts will be restored from the most recent backup, and Participants may add anything missing again. The entry deadline will be extended as reasonable.
- Participants may not probe, overload, scrape or attack the Site, or try to open anyone else's private page.

# Privacy
> Everyone who joined can see your workouts, zones and screenshots. Nobody outside can. Your location is never stored. Workouts may be kept to plan next year.
- The Site stores each Participant's name, maximum and resting heart rate, acceptance of these Terms, and, for each Workout, its type, title, time, length and the number of seconds spent at each heart rate. It also stores wagers, reactions to Workouts and who left them, any profile photo and goal, any screenshots attached, and a short log of recent RunGap uploads for fixing problems.
- The Site does not store location, routes or a minute-by-minute heart rate trace. Files sent by RunGap or uploaded may contain a route. The Site ignores it and does not keep the file.
- Every Participant can see everyone's names, profile photos, goals, zone cutoffs, Workouts and their times, reactions and who left them, and attached screenshots, including test Workouts. People who have not joined cannot. Participants should crop screenshots accordingly.
- The Organizer can also see maximum and resting heart rates, Workout titles and each Participant's personal link, which is kept so it can be sent again if lost, and can download all Workouts as a backup.
- [keep] After the Challenge, the Organizer may keep Workouts and their heart rate data, to work out fairer rules for next year. Anyone may ask for theirs to be deleted instead.
- Participants should not share others' information from the Site outside the group without asking.
- A screenshot pasted into an AI app is handled under that app's own terms. Nobody is required to use one.
- A Participant may ask to have their data removed at any time. Doing so during the Challenge ends their participation.

# Health and responsibility
> Look after yourself. Stop if something feels wrong, and do not train through illness or injury for Points.
- [risk] Exercise carries risk of injury, illness and, rarely, death. Each Participant chooses to take part, decides what is safe for their own body, and accepts that risk.
- Anyone with a health condition, an injury, a pregnancy, or doubts should speak to a doctor before taking part.
- Participants should stop and get medical help for chest pain, fainting, severe breathlessness or anything else alarming. No number of Points is worth it, and nobody will respect the score.
- The caps are limits, not targets. Reaching the Daily Cap every day would be unwise for almost everyone.
- Nobody should train through illness or injury to keep up, and nobody may pressure someone else to.
- Points are not awarded for days missed through sickness, injury, travel, work, childbirth, bereavement or acts of nature. The Organizer regrets this, sincerely, in every case.
- Participants are responsible for their own safety and conduct outdoors, on roads, in water, on snow and in gyms, including following local laws and rules. Checking the Leaderboard while moving is discouraged.
- To the extent the law allows, the Organizer and other Participants are not responsible for injury, loss, damage or cost arising from taking part.

# The Organizer
> Runs the contest and follows the same rules as everyone else.
- The Organizer may Void and restore Workouts, correct heart rates, replace links, cancel wagers, ban people from wagers under {{ban}}, remove Participants for good reason, and decide anything these Terms leave open.
- The Organizer cannot use the Site to add Points, change a Workout's minutes, or enter Workouts for anyone else.
- When the Organizer competes, the same rules apply to the Organizer as to everyone else, and {{conflict}} covers disputes about them.
- The Organizer should announce corrections to a Participant's heart rates in the Group Chat, without giving any private reason under {{medical}}.
- If the Organizer cannot continue, they may appoint a replacement. If they do not, the Participants may choose one by majority vote.
- The Organizer is an unpaid volunteer and should be thanked at least once.

# Changes and cancellation
> The rules are fixed once the contest starts, apart from fixing mistakes and gaps.
- [changes] Once the Contest Period begins, the rules will not change, except to:
  * fix a genuine mistake, contradiction or bug;
  * settle a situation these Terms do not cover;
  * deal with a safety problem; or
  * make a change every Participant agrees to.
- Any change will be announced in the Group Chat with the reason, and applies to everyone for the whole Contest Period unless that would be plainly unfair.
- A change that happens to help or hurt a particular Participant is not invalid for that reason.
- The Challenge may be paused, shortened or cancelled for something serious, such as a disaster, a widespread outage, or a safety concern. If it is shortened, the standings on the last full day decide it.

# Interpretation
> How to read these Terms if two parts seem to disagree or something is missing.
- Headings and jokes are for convenience. Jokes do not limit the clauses they appear in.
- If two clauses conflict, the more specific one wins. If neither is more specific, the later one wins.
- If a situation is not covered, the Organizer decides it by asking what these Terms would most likely have said, and that decision applies to every similar case.
- Ambiguity is resolved in favor of the reading that treats all Participants alike. It is not resolved in favor of whoever noticed it.
- If part of these Terms turns out to be invalid, the rest stays in force.
- Not enforcing a rule once does not cancel it.
- Last year's rules, scores, customs and grievances have no effect on this year's Challenge.
- These Terms, version ${r.termsVersion}, are the whole agreement about the Challenge. Anything said at a bar is not part of them.
`;
}

/** [{n, title, short, clauses: [{n, text, subs: []}]}], with every {{reference}} filled in. */
export function parseTerms(source) {
  const articles = [], labels = {};
  for (const line of source.split("\n")) {
    const article = articles.at(-1);
    if (line.startsWith("# ")) articles.push({ n: String(articles.length + 1), title: line.slice(2), short: null, clauses: [] });
    else if (line.startsWith("> ")) article.short = line.slice(2);
    else if (line.startsWith("- ")) {
      const [, label, text] = /^- (?:\[(\w+)\] )?(.+)$/.exec(line);
      const n = `${article.n}.${article.clauses.length + 1}`;
      if (label) { if (labels[label]) throw new Error("Two clauses are labeled " + label); labels[label] = n; }
      article.clauses.push({ n, text, subs: [] });
    } else if (line.startsWith("  * ")) article.clauses.at(-1).subs.push(line.slice(4));
    else if (line.trim()) throw new Error("Can't read this line of the terms: " + line);
  }
  const fill = (t) => t.replace(/\{\{(\w+)\}\}/g, (_, label) => {
    if (!labels[label]) throw new Error("No clause is labeled " + label);
    return "clause " + labels[label];
  });
  for (const a of articles) for (const c of a.clauses) { c.text = fill(c.text); c.subs = c.subs.map(fill); }
  return articles;
}
