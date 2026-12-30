// One list of activity types for every source, so "Traditional Strength Training" from an
// Apple Watch, strength_training from a Garmin and a manual entry all hit the same rule.
// Workouts are saved under the short names. One saved under a name that has since been removed shows as "Other sport".
export const KINDS = {
  strength: "Weight training", pilates: "Pilates", yoga: "Yoga", barre: "Barre",
  run: "Run", walk: "Walk", hike: "Hike", ride: "Bike or spin", swim: "Swim", row: "Row", elliptical: "Elliptical",
  stairs: "Stair climber", hiit: "HIIT", dance: "Dance", boxing: "Boxing or martial arts",
  basketball: "Basketball", soccer: "Soccer", tennis: "Tennis or racket sport", pickleball: "Pickleball",
  golf: "Golf", sport: "Other sport",
  ski: "Ski or snowboard", skitour: "Ski tour or nordic", climb: "Climb", surf: "Surf or paddle",
};
const GROUPS = {
  Cardio: ["run", "walk", "hike", "ride", "swim", "row", "elliptical", "stairs", "hiit", "dance", "boxing"],
  Sports: ["basketball", "soccer", "tennis", "pickleball", "golf", "sport"],
  "Snow, rock and water": ["ski", "skitour", "climb", "surf"],
};
/** The menu, as [heading, types]. Strength & Control comes first and follows the rule, so the menu always shows what scores how. */
export const kindGroups = (rules) => {
  const special = rules.strengthControl, rest = Object.keys(KINDS).filter((k) => !special.includes(k));
  const listed = Object.entries(GROUPS).map(([name, list]) => [name, list.filter((k) => rest.includes(k))]);
  const missed = rest.filter((k) => !listed.some(([, list]) => list.includes(k)));
  listed.find(([name]) => name === "Sports")[1].unshift(...missed);
  return [["Strength & Control", special], ...listed].filter(([, list]) => list.length);
};
export const isKind = (k) => Object.hasOwn(KINDS, k);
/** Where anything without a type of its own goes. It scores on heart rate, like every sport. */
export const UNLISTED = "sport";
export const kindOr = (k) => (isKind(k) ? k : UNLISTED);

const PATTERNS = [
  ["pilates", /pilates|\breformer/],
  ["barre", /\bbarre(?!l)/],
  ["yoga", /yoga|vinyasa/],
  ["strength", /strength|weight[\s_-]*(train|lift)|weights|weightlift|powerlift|\blifting\b|bodybuild|body[\s_-]*weight|calisthenic|kettlebell|\bcore(\b|_)/],
  ["hiit", /hiit|high[\s_-]*intensity|crossfit|cross[\s_-]*fit|circuit|bootcamp|tabata|(jump|skip)(p?ing)?[\s_-]*rope/],
  ["skitour", /nordic|cross[\s_-]*country[\s_-]*ski|back[\s_-]*country|ski[\s_-]*tour|skin(ning)?\b|snowshoe/],
  ["ski", /ski(?!p)|snowboard|snow[\s_-]*sport/],
  ["stairs", /stair|step[\s_-]*(training|machine|mill|aerobic)|stepper/],
  ["run", /run|jog|treadmill/],
  ["elliptical", /elliptical|cross[\s_-]*trainer|arc[\s_-]*trainer/],
  ["swim", /swim/],
  ["pickleball", /pickle/],
  ["tennis", /tennis|squash|racquet|racket|badminton|padel/],
  ["surf", /surf|paddl|kayak|canoe|\bsup\b/],
  ["row", /\brow|rowing|\berg\b/],
  ["ride", /cycl|bik(e|ing)|\bride\b|riding|spin|peloton|zwift/],
  ["hike", /hik|mountaineer|ruck/],
  ["climb", /climb|boulder/],
  ["walk", /walk/],
  ["dance", /danc|zumba/],
  ["boxing", /boxing|martial|karate|judo|jiu|taekwondo|muay|wrestl/],
  ["basketball", /basketball/],
  ["soccer", /soccer|futsal/],
  ["golf", /\bgolf/], // disc golf too, as in a watch's own list
  ["sport", /football|volleyball|hockey|baseball|softball|lacrosse|rugby|cricket|disc|frisbee|ultimate|skat(e|ing)/],
  // No type of their own. Named here so a stretch isn't filed as yoga because of its title.
  ["sport", /stretch|mobility|flexib|cool[\s_-]*down|tai[\s_-]*chi|qi[\s_-]*gong|foam[\s_-]*roll|yard|garden|shovel/],
];
/** Best guess from words, or null if nothing matches. */
export function kindFromText(text) {
  const t = String(text || "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  if (!t) return null;
  for (const [kind, re] of PATTERNS) if (re.test(t)) return kind;
  return null;
}

// Numbers from Garmin's own list, in the FIT SDK
const FIT_SPORT = {
  1: "run", 2: "ride", 5: "swim", 6: "basketball", 7: "soccer", 8: "tennis", 9: "sport", 11: "walk", 12: "skitour",
  13: "ski", 14: "ski", 15: "row", 16: "hike", 17: "hike", 19: "surf", 21: "ride", 25: "golf", 30: "sport", 31: "climb",
  33: "sport", 35: "skitour", 37: "surf", 38: "surf", 41: "surf", 47: "boxing", 48: "stairs", 49: "sport", 62: "hiit", 64: "tennis",
  69: "golf", 70: "sport", 71: "sport", 72: "sport", 73: "sport", 74: "sport", 75: "sport", 80: "boxing", 83: "dance",
  84: "hiit", 86: "sport", 88: "surf",
};
const FIT_SUB = {
  14: "row", 15: "elliptical", 16: "stairs", 19: "sport", 20: "strength", 37: "skitour", 43: "yoga", 44: "pilates", 70: "hiit", 84: "pickleball",
};
/** From a .fit file's sport and sub-sport numbers, or null if it only says "generic". */
export const kindFromFit = (sport, sub) => FIT_SUB[sub] || FIT_SPORT[sport] || null;

/**
 * Settle on one type. If either the app or the file says weight training, it is weight training:
 * otherwise a lift under a vague name would lose its easy minutes. A title is only used as a last resort.
 */
export function pickKind({ appType, fitKind, title }) {
  const app = kindFromText(appType);
  if (app === "strength" || fitKind === "strength") return "strength";
  return app || fitKind || kindFromText(title) || UNLISTED;
}
