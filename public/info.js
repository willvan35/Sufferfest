import { $, api, capsNeeded, closeTime, EASY, el, fmt, HARD, MODERATE, niceDate, plural, zoneText } from "./common.js";
import { EXAMPLES, workOut } from "./examples.js";
import { heartHelp } from "./heart.js";
import { parseTerms, termsText } from "./terms.js";

const p = (...t) => el("p", {}, ...t);
const link = (href, t) => el("a", { href }, t);
const steps = (...items) => el("ol", { class: "steps" }, items.map((i) => el("li", {}, i)));
const ask = (q, ...a) => el("details", { class: "ask" }, el("summary", {}, q), el("div", {}, a));
const table = (head, rows, foot) => el("table", {},
  head && el("thead", {}, el("tr", {}, head.map((h) => el("th", { scope: "col" }, h)))),
  el("tbody", {}, rows.map((r) => el("tr", {}, r.map((c) => el("td", {}, c))))),
  foot && el("tfoot", {}, el("tr", {}, foot.map((c) => el("td", {}, el("strong", {}, c))))));
const example = (...kids) => el("div", { class: "example" }, kids);
const day = (d) => niceDate(d, { month: "long", day: "numeric" });

function about(r) {
  return [
    p(`${r.title} is a month-long competition among friends to see who puts in the most work. It runs from ${day(r.start)} to ${day(r.end)}.`),
    p(`You earn points for every minute your heart rate is up, whatever the activity. Harder minutes are worth more. Lifting, Pilates, yoga and barre earn points for easy minutes too, up to ${r.easyMinutes} a day. The zones are set to your own heart, so a beginner and a marathoner earn points for the same effort, not the same speed.`),
    p("Most points at the end wins."),
    el("h3", {}, "The short version"),
    el("ol", { class: "steps" },
      el("li", {}, link("/join", "Join"), ". You need an Apple Watch or a Garmin."),
      el("li", {}, "Work out. Record it on your watch."),
      el("li", {}, "Log it on the ", link("/log", "Log"), " page, or set up syncing so it adds itself."),
      el("li", {}, "Watch the ", link("/", "Leaderboard"), " and check up on everyone in the ", link("/feed", "Feed"), ".")),
    el("h3", {}, "Dates that matter"),
    table(null, [
      ["Heart rates lock and scoring starts", day(r.start)],
      ["Everything has to be posted by", `${day(r.end)}, ${closeTime(r)}`],
    ]),
  ];
}

function posting(r) {
  return [
    p("There are two ways to post. Syncing is recommended: it takes a few steps to set up and costs about $5 for 3 months, paid to RunGap, then it posts your workouts for you. Adding a workout yourself is free and takes a minute or two each time."),
    el("h3", {}, "Before anything else"),
    steps("Record every workout on your Apple Watch or Garmin. A chest strap is fine if it’s paired to one of them. Every workout needs heart rate to score, including lifting, Pilates, yoga and barre.", "Start the recording when you start and stop it when you stop.", "Pick the right activity on your watch, especially for lifting, Pilates, yoga and barre, which are scored differently."),
    el("h3", {}, "Sync with RunGap"),
    p("RunGap is a paid iPhone app that reads your workouts from Apple Health or Garmin and sends them here."),
    steps("Install RunGap and start its Quarterly Swag Bag, which sending needs. You pay RunGap through the App Store, not this site or the organizer. It’s $4.99 in the US and renews every 3 months until you cancel it.",
      "In Accounts & Settings, connect Apple Health for an Apple Watch or Garmin Connect for a Garmin. Connect only one, or you’ll send everything twice.",
      "Turn on Update Activities for it, then Use As Source, which is in its Advanced Settings.",
      ["In Accounts & Settings, open Webhook and paste in the URL and passkey from Set up sync on your ", link("/log", "Log"), " page."],
      "Turn on Use As Destination for Webhook. Your watch’s service is the source and Webhook is the destination, never the other way around. Turn on Background Refresh for RunGap.",
      "Share one recent workout to Webhook, then look for it in the feed. Workouts from before the start date go under Pre-period and never count, so test as much as you like."),
    el("h3", {}, "Add one yourself, with help from AI"),
    p("Your own AI app can read a heart rate chart and count the minutes for you."),
    steps("Screenshot the workout’s heart rate chart in your watch’s app. Show the numbers on both axes, the date and the start time.",
      ["On the ", link("/log", "Log"), " page, pick what you did and copy the prompt. It already has your zones in it."],
      "In your AI app, attach the screenshot, paste the prompt and send it.",
      "Copy the whole answer and paste it into the box on the Log page. The form fills itself in.",
      "Compare the numbers with your chart. AI misreads charts sometimes, and the numbers are yours once you add them.",
      "Attach the screenshot and add the workout."),
    p("Manual workouts are marked for everyone to see. Every one needs a screenshot of the heart rate chart, even if you type the numbers in. If you were never in a zone, put 0."),
    el("h3", {}, "Common questions"),
    ask("My workout hasn’t shown up", p("Open RunGap, since iPhones don’t always let apps run in the background. If it’s in RunGap but not here, share it to Webhook by hand. Your Log page says what went wrong with the last upload. If nothing works, add it manually. If it syncs later, only the synced copy counts.")),
    ask("It came through with no heart rate", p("Check that RunGap is allowed to read heart rate in the Health app’s settings, then share it again. If your watch has the chart, add the workout manually from a screenshot.")),
    ask("It has the wrong activity type", p("Open it in the feed and pick the right one. Everyone can see that it was changed and what it was before.")),
    ask("I made a mistake in a manual workout", p("Open it in the feed and remove it. Then log it again.")),
    ask("I don’t have an iPhone", p("Add workouts manually, or upload the .fit file. Garmin users will find an upload button on the Log page, under Set up sync, then Other ways to sync.")),
    ask("I forgot to post for a few days", p(`That’s fine. You can add anything from the contest until ${closeTime(r)} Pacific on ${day(r.end)}. After that the site won’t take it.`)),
    ask("How do I log in on another device?", p("Open your personal link there, or paste it on the login screen. You can send it to yourself from your Profile page.")),
    ask("Can I put it on my home screen?", p("Yes. On an iPhone, open the site in Safari, tap Share, then Add to Home Screen. On Android, use Chrome’s menu. It gets its own icon and opens full screen. An iPhone may ask you to log in once more the first time, so copy your personal link from your ", link("/profile", "Profile"), " page before you start.")),
    ask("I lost my personal link", p("Ask the organizer. He can send it to you again.")),
  ];
}

const WHAT = {
  strength: "weights, machines, bands, kettlebells, bodyweight strength and core",
  pilates: "mat or reformer", yoga: "any style", barre: "any class or workout",
};
function points(r) {
  const z = r.pointsPerMinute, wd = r.capMinutes.weekday, we = r.capMinutes.weekend, lim = r.easyMinutes, pct = (x) => Math.round(x * 100) + "%";
  const max = el("input", { id: "c-max", type: "number", inputmode: "numeric", value: 190 }), rest = el("input", { id: "c-rest", type: "number", inputmode: "numeric", value: 55 }), out = el("p", { class: "state", role: "status" });
  const calc = () => {
    const a = +max.value, b = +rest.value;
    if (!(a >= 120 && a <= 230 && b >= 30 && b <= 100)) { out.textContent = "Enter a max from 120 to 230 and a resting rate from 30 to 100."; return; }
    const at = (x) => Math.round(b + (a - b) * x);
    out.textContent = zoneText(at(r.zone2From), at(r.zone3From));
  };
  max.oninput = rest.oninput = calc; calc();
  // Two worked days, using whatever the rules currently say
  const a3 = 29, a2 = 10, run3 = 60, ride2 = 90, room = Math.max(0, wd - run3), got2 = Math.min(ride2, room);
  const special = r.strengthControl, both = Math.min(70, lim);
  return [
    p("Every minute of a workout is easy, moderate or hard, depending on your heart rate. No heart rate, no points."),
    table(["Each minute", "Strength & Control", "Everything else"], [
      [HARD, plural(z.zone3, "point"), plural(z.zone3, "point")], [MODERATE, plural(z.zone2, "point"), plural(z.zone2, "point")],
      [EASY, `${plural(z.easy, "point")}*`, "0"]]),
    el("p", { class: "quiet" }, `* For the first ${lim} easy minutes a day.`),
    el("h3", {}, "What’s in Strength & Control?"),
    el("ul", {}, special.map((k) => el("li", {}, el("strong", {}, r.kinds[k]), WHAT[k] ? `: ${WHAT[k]}` : ""))),
    p("That’s the whole list. These can be brutal without raising your heart rate, so the easy minutes count too."),
    ask("What’s in everything else?", el("ul", {}, r.groups.filter(([, list]) => !special.includes(list[0])).map(([name, list]) => el("li", {}, el("strong", {}, name), `: ${list.map((k) => r.kinds[k]).join(", ")}`))),
      p("Stretching, mobility, foam rolling, tai chi and physical therapy exercises are “Other sport”, not Strength & Control.")),
    el("h3", {}, "Examples"),
    ...[[true, "Strength & Control"], [false, "Everything else"]].map(([control, title]) => example(p(title),
      table(null, EXAMPLES.map((x) => [x, workOut(x, r)]).filter(([, w]) => w.control === control).map(([x, w]) => [[x.what, el("span", { class: "sum" }, w.sum)], el("strong", {}, fmt(w.points))])))),
    el("h3", {}, `The ${lim}-minute easy limit`),
    p(`Easy minutes in Strength & Control stop earning after ${lim} a day. It’s one limit for the whole day, not one per workout.`),
    example(p("Lifting in the morning, yoga at night"), table(["", "Easy", "Counts", "Points"],
      [["Lifting", "30 min", `${Math.min(30, lim)} min`, fmt(Math.min(30, lim) * z.easy)], ["Yoga", "40 min", `${both - Math.min(30, lim)} min`, fmt((both - Math.min(30, lim)) * z.easy)]], ["Day", "70 min", `${both} min`, fmt(both * z.easy)])),
    p("Moderate and hard minutes don’t use up the limit. They keep earning, however long you go."),
    el("h3", {}, "Your zones"),
    p(`Zones come from the gap between your resting and max heart rate. Zone 2 starts ${pct(r.zone2From)} of the way up, and zone 3 starts ${pct(r.zone3From)} of the way up. Your watch’s own zones may be different, and they don’t count here.`),
    el("div", { class: "example" }, el("div", { class: "pair" }, el("div", {}, el("label", { for: "c-max" }, "Max heart rate"), max), el("div", {}, el("label", { for: "c-rest" }, "Resting heart rate"), rest)), out),
    el("details", { class: "ask", id: "heart" }, el("summary", {}, "How do I find my heart rates?"), el("div", {}, heartHelp())),
    el("h3", {}, "One workout"),
    p("Each minute gets the average heart rate for that minute, which puts it in a zone. Pauses don’t count. Then the workout is rounded to whole minutes and added up."),
    example(p("A 45-minute run"), table(null, [["Hard (zone 3+)", `${a3} min × ${z.zone3}`, fmt(a3 * z.zone3)], ["Moderate (zone 2)", `${a2} min × ${z.zone2}`, fmt(a2 * z.zone2)], ["Easy (below zone 2)", `${45 - a3 - a2} min × 0`, "0"]], ["Points", "", fmt(a3 * z.zone3 + a2 * z.zone2)])),
    el("h3", {}, "The daily cap"),
    p(`Up to ${wd / 60} hours a day count on weekdays, and ${we / 60} hours on Saturdays and Sundays${r.extraWeekendDays.length ? `, plus ${r.extraWeekendDays.map(day).join(" and ")}` : ". Holidays on a weekday get the weekday cap"}. It covers the whole day, with all your workouts pooled together. Easy minutes only use it up when they earn points.`),
    p("If you go over, your best minutes are kept: zone 3+ first, then zone 2, then easy minutes. It doesn’t matter what order you did them in."),
    example(p("A weekday with an easy ride in the morning and a hard run at night"),
      table(["", "In zone", "Counts", "Points"], [["Ride, moderate (zone 2)", `${ride2} min`, `${got2} min`, fmt(got2 * z.zone2)], ["Run, hard (zone 3+)", `${run3} min`, `${run3} min`, fmt(run3 * z.zone3)]], ["Day", `${ride2 + run3} min`, `${run3 + got2} min`, fmt(run3 * z.zone3 + got2 * z.zone2)]),
      p(`Before the run, the ride was worth ${ride2 * z.zone2}. The run pushed some of it out, but the day still went up.`)),
    el("h3", {}, "Fires"),
    p(`Every 🔥 someone else puts on your workout in the feed adds ${plural(r.firePoints, "point")}, on top of the daily cap. Your own doesn’t count, and the workout has to have earned something itself.`),
    el("h3", {}, "Caps and penalties"),
    p(`Don’t believe a workout? Open it in the feed and tap 🧢. If ${r.penalty.share === 2 / 3 ? "two-thirds" : pct(r.penalty.share)} of everyone else does too, it loses ${pct(r.penalty.dock)} of its points and gets marked for everyone to see.`),
    table(["Players", "Caps needed"], [5, 7, 10, 13].map((n) => [String(n), String(capsNeeded(n, r))])),
    p(`It always takes at least ${r.penalty.minimum}, and your own cap doesn’t count. If people take their caps back, the points return. Fires and caps lock when the contest closes.`),
    el("h3", {}, "It all adds up"),
    p("Workouts add up to the day’s tile on the leaderboard, and the tiles add up to the total. Tap any workout in the feed to see its math. On the leaderboard, a brighter tile means more points, a clipped corner means the day includes a manual workout, and gaps separate the weeks."),
    el("h3", {}, "Common questions"),
    ask("Does rest between sets count?", p("Yes, in Strength & Control, for normal rests. Leave the recording running between sets, and stop it when you’re done. Paused time doesn’t count.")),
    ask("I did Pilates and my heart rate got high", p(`Then you earn more. Hard minutes are worth ${z.zone3} in Pilates, the same as in a run, and they don’t use up the ${lim}.`)),
    ask("My watch lost my heart rate partway", p("The minutes it recorded count. The missing ones don’t, in any activity. Wear it snug, above the wrist bone.")),
    ask("My class was a mix", p("Pick whatever took up most of the time. If you recorded the parts separately, each one is scored as what it was.")),
    ask("My activity isn’t on the list", p("Pick the closest one, or Other sport. Everything outside Strength & Control scores the same, so it won’t change your points.")),
    ask("Why did a workout’s points go down?", p("You added a harder workout on the same day and went over the cap, so it took some of the minutes. Your day’s total didn’t go down. Or enough people capped it, which the workout will say.")),
    ask("I got a penalty. What now?", p("Post your proof in the group chat. When enough people take their caps back, your points return. You can’t remove the workout and log it again.")),
    ask("I worked out past midnight. Which day is it?", p("The day you started. The whole workout counts for that day and its cap.")),
    ask("I wore two devices", p("The same session counts once. A synced copy beats a manual one.")),
    ask("Is there a bonus for zone 4 or 5?", p("No. Everything from zone 3 up is worth the same.")),
    ask("What are tokens?", p("Something to wager with on the ", link("/wagers", "Wager"), " page. Wager on who beats who, on someone hitting a goal, or on who finishes where. Tokens are just for fun, have no value and never change the leaderboard. Weekly wagers are decided at midnight Pacific on Sunday, and the last ones when the contest closes, so post your workouts before then. No cash side wagers.")),
    ask("What if there’s a tie?", p("For first place, whoever has more zone 3+ minutes wins. The terms cover what happens if that’s tied too.")),
  ];
}

function terms(r) {
  const articles = parseTerms(termsText(r));
  const count = articles.reduce((n, a) => n + a.clauses.length, 0);
  // Turn "clause 5.1" into a link to it
  const linked = (t) => t.split(/(clause \d+\.\d+)/).map((s) => (/^clause \d/.test(s) ? el("a", { href: "#c" + s.slice(7) }, s) : s));
  const body = el("div", { id: "termtext" }, articles.map((a) => el("section", { id: { "Tokens are worthless": "tokens", "Wager dates": "wagerdates" }[a.title] }, // the Wagers page links here

    el("h3", { id: "a" + a.n }, `${a.n}. ${a.title}`),
    a.short && el("p", { class: "short" }, el("strong", {}, "In short: "), a.short),
    a.clauses.map((c) => el("div", { class: "clause", id: "c" + c.n },
      el("a", { href: "#c" + c.n, "aria-label": `Link to clause ${c.n}` }, c.n),
      el("div", {}, el("p", {}, linked(c.text)), c.subs.length > 0 && el("ol", {}, c.subs.map((s) => el("li", {}, linked(s))))))))));
  const toc = el("ol", { class: "toc" }, articles.map((a) => el("li", {}, link("#a" + a.n, a.title))));
  const found = el("p", { class: "quiet", role: "status" });
  const search = el("input", { id: "termsearch", type: "search", placeholder: "Try “sauna” or “tie”", oninput: () => {
    const q = search.value.trim().toLowerCase();
    let hits = 0;
    for (const s of body.children) {
      let any = false;
      for (const c of s.querySelectorAll(".clause")) { const ok = !q || c.textContent.toLowerCase().includes(q); c.hidden = !ok; if (ok) { any = true; hits++; } }
      s.hidden = !any;
    }
    toc.hidden = !!q;
    found.textContent = !q ? "" : hits ? plural(hits, "clause") + " found" : "Nothing found. If it isn’t covered, the organizer decides.";
  } });
  return [
    p(`Version ${r.termsVersion}. ${articles.length} articles, ${count} clauses. Tap a clause number to get a link to it, for use in arguments.`),
    p("Each part starts with a one-line summary. The numbered clauses under it are the full rules."),
    el("label", { for: "termsearch" }, "Search the terms"), search, found, toc, body,
  ];
}

/** Opens whatever the address points at, such as /info#terms or /info#c5.1 */
function goTo() {
  const id = decodeURIComponent(location.hash.slice(1));
  const target = id && document.getElementById(id);
  if (!target) return;
  if (target.closest("#termtext") && $("#termsearch").value) { $("#termsearch").value = ""; $("#termsearch").dispatchEvent(new Event("input")); }
  for (let n = target; n; n = n.parentElement) if (n.tagName === "DETAILS") n.open = true;
  target.scrollIntoView();
}

try {
  const { rules } = await api("rules");
  for (const [k, f] of Object.entries({ about, posting, points, terms })) $(`[data-body=${k}]`).replaceChildren(...f(rules));
  goTo();
  addEventListener("hashchange", goTo);
} catch (e) { $("#problem").textContent = e.message; $("#problem").hidden = false; }
