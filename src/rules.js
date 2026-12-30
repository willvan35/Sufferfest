// Everything you might want to argue about in the group chat lives here.
// Change a number, run `npm run deploy`, and the whole month re-scores.
export const RULES = {
  title: "SUFFERFEST 2027",
  start: "2027-01-01",
  end: "2027-01-31",
  timezone: "America/Los_Angeles",

  // The one cutoff, on the last day: nothing can be added or changed after it, and the last wagers settle.
  // The results get read out that evening. If you move it, move the second timer in wrangler.jsonc too.
  closesAt: "2027-01-31T17:00:00-08:00",
  // Wagers cover one of these weeks or the whole contest. Monday to Sunday, like "This week" on the
  // leaderboard. January 1 to 3 only count toward whole-month wagers.
  wagerWeeks: [["2027-01-04", "2027-01-10"], ["2027-01-11", "2027-01-17"], ["2027-01-18", "2027-01-24"], ["2027-01-25", "2027-01-31"]],
  // Recorded when someone joins. Raise it if you change what the terms mean.
  termsVersion: "1.3",

  // easy is anything below zone 2. It only earns points in Strength & Control, below.
  pointsPerMinute: { easy: 1, zone2: 1, zone3: 2 },

  // Daily cap on minutes that count. Your highest-scoring minutes count first.
  capMinutes: { weekday: 120, weekend: 240 },
  // Dates that should get the weekend cap, e.g. ["2027-01-01", "2027-01-18"]
  extraWeekendDays: [],

  // "reserve": percent of the gap between resting and max heart rate.
  // "max": percent of max heart rate.
  zoneMethod: "reserve",
  zone2From: 0.6,
  zone3From: 0.7,

  // Strength & Control: hard work that doesn't always raise the heart rate. Easy minutes count too,
  // as long as there is heart rate for them, up to
  // this many a day across all of it. Zone 2 and up score like any other activity and don't use up the limit.
  // The names are from KINDS in activity.js. The menus, the Info page and the terms all follow this list.
  strengthControl: ["strength", "pilates", "yoga", "barre"],
  easyMinutes: 45,

  // What each fire someone else puts on a workout adds to it. On top of the daily cap.
  firePoints: 1,

  // When this share of everyone else caps a workout in the feed, it loses this much of its points.
  // It never takes fewer than minimum caps, so two people can't dock a third.
  penalty: { share: 2 / 3, dock: 0.5, minimum: 3 },
};
