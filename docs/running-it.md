# Running it

How to put a copy online, organize a contest and change the code. For what this is, see the [README](../README.md).

## Put it online

You only need a browser and a free Cloudflare account.

1. In the [Cloudflare dashboard](https://dash.cloudflare.com), go to **Workers & Pages**, create an application, and import this GitHub repository. Keep the name `sufferfest` and the deploy command `npx wrangler deploy`. For your own copy, first make a database and put its id in `wrangler.jsonc`, as the note there says.
2. Open the new Worker, then **Settings, Variables and Secrets**, and add two secrets:
   - `JOIN_CODE`: the invite code friends use to join
   - `ADMIN_KEY`: a long random password, only for you
3. Your address is on the Worker's overview page and ends in `workers.dev`. For your own domain, add it under **Settings, Domains & Routes**.

After that, every push to `main` updates the site.

Invite friends with `https://YOUR-SITE/join?code=YOUR-INVITE-CODE`. The organizer page is `/admin`.

## Test before January 1

Join, set up RunGap from the Log page, and share two recent workouts to Webhook: **one run and one weight session**. In the feed, tap **My workouts** and check that:

- both show up, and the lift says "Weight training"
- the run's zone minutes roughly match your watch
- the points look right. They won't count, since they're before January 1. They show up in the feed under Pre-period.

If an upload fails, your page says why, and **Copy error details** gathers what's needed to fix it. RunGap's upload format is based on another open source project's working receiver, not on official documentation, so this test matters.

## Rules

All in `src/rules.js`. Change a number, push, and the whole month re-scores.

- Zone 2: 1 point a minute. Zone 3 and up: 2 points. Each minute scores on its average heart rate.
- Zones start at 60% and 70% of the gap between resting and max heart rate.
- Up to 2 hours a day count on weekdays, 4 on weekends. Zone 3+ counts first, then zone 2, then the flat rate. Within each, the day's earlier workouts count first.
- Everything adds up: each workout is rounded to whole minutes, workouts add up to the day's tile, and tiles add up to the total. Tap any workout in the feed to see the math.
- Strength & Control (lifting, Pilates, yoga, barre): each workout earns its heart rate points or a flat 1 point a minute, whichever is higher, never both. The flat rate needs heart rate recorded, and gives at most 30 points a day across all of it. Change the list with `strengthControl` and the limit with `flatMinutes`.

The terms live in `public/terms.js` and take their numbers from `src/rules.js`. The lists of activities come from `src/activity.js`, and the worked examples from `public/examples.js`. Joining requires accepting them. When you raise `termsVersion`, anyone who accepted an older version gets a box asking them to read and accept the new one the next time they open the site. Their workouts keep syncing in the meantime. `/admin` shows who accepted which version and when. After `closesAt`, the site refuses new workouts and changes; you can still void and correct.

## How workouts get in

| Route | Hands-off | Notes |
|---|---|---|
| RunGap | Yes | iPhone, paid. Apple Watch and Garmin. `src/rungap.js` |
| Manual | No | Marked everywhere. The page has a prompt that lets any AI app read a heart rate screenshot, and the screenshot has to be attached. `public/ai.js` |
| .fit upload | No | Garmin Connect, Strava, or anything else that exports one |
| Garmin script | If scheduled | Each person uses their own Garmin key on their own computer. `public/garmin_sync.py` |
| Health Auto Export | Yes | Backup for Apple Watch |
| Apple Shortcut | If the phone is unlocked | Free, experimental, Apple Watch. Each person builds their own. `src/shortcut.js`, by JR |

If the same session arrives twice, it counts once: a synced copy that scored beats a manual one, and after that the higher score wins.

## Wagers

Two people can wager each other any number of tokens on `/wagers`: head to head, on a goal, or on a race. Each side can risk a different amount. Add a type to `METRICS` or `RACES` in `src/bets.js` and it shows up in the form. Tokens are worth nothing: there are no balances and no way to send, buy or cash one in. Wagers are decided at midnight Pacific as they end, and at `closesAt` on the last day, by the timers in `wrangler.jsonc`. You can cancel one from `/admin`. The logic is in `src/bets.js`.

## Weekly recap

`/recap` writes itself from the scores: a picture to share and a text version to edit. It has the winner, the biggest effort and longest streak, who gave and got the most kudos and caps, two people's goals, something good about everyone else who worked out, and both rankings. It works for the opening weekend and each wager week. The logic is in `public/recap-data.js`.

## Pro athletes

On `/admin`, **Make pro** keeps someone on the leaderboard, sorted in by points but greyed out, with a Pro label and no place. Tapping them says their points don't count. Their workouts are in the feed with the same label. They are left out of everything else: places, badges, charts, the recap, wagers and other people's stats. They can't react, and undecided wagers that involve them are cancelled. They can still log workouts. **Remove pro** puts them back in the contest with all their points, but doesn't bring back cancelled wagers. The server sends pros separately from `players`, so anything new that uses `players` leaves them out too. Feed items from a pro have `pro: true`.

## Settling disputes

Kudos are the 🔥 in the feed, and `fire` in the code. No reaction changes points. Fires and caps only count toward badges and the recap.

Scroll the feed to see every workout. Manual ones show whether AI read them, how confident it was, exactly what was changed afterward ("hard minutes 45 → 47"), when they were added, and the screenshot. If someone corrects an activity type, the original stays visible. From `/admin` you can void any workout with a reason everyone sees, and undo it. The same page downloads every workout as a CSV, worth doing weekly as a backup.

## What is stored

Names, max and resting heart rate, and for each workout its type, title, time, and seconds at each heart rate. Screenshots people attach, profile photos and goals, wagers, and who reacted to which workout. Never GPS or a full heart rate trace. Only people who have joined can see names, zone cutoffs, workouts and attached screenshots. Time at each heart rate, added up on My stats, is sent only to the player it belongs to. The server checks the login on every request. The Join and Info pages are public. Personal links are logins. They are kept so the organizer can resend one, so anyone with `ADMIN_KEY` can log in as any player.

## Which Cloudflare plan

The free plan should be enough. It allows 10 ms of computing per request, so finished scores are saved and only re-scored when something changes. The tightest case is a very long recording: a 7-hour .fit file takes around 10 ms to read. If long workouts fail to upload, the $5 a month Workers plan removes that limit. Nothing in the code has to change.

## Work on it

```
npm install
cp .dev.vars.example .dev.vars
npm run dev
npm test
```

## Home screen icon

People can add the site to their phone’s home screen. `public/manifest.webmanifest` has its name and icons, and iPhones use `public/apple-touch-icon.png`. To change the logo, replace those four PNGs at the same sizes. Phones may keep the old one until the site is removed and added again.

## Known gaps

- Pool swims recorded with a Garmin chest strap keep heart rate in a part of the file that isn't read. Add those manually.
- Each day uses the clock where the workout happened when the file says so, and Pacific time when it doesn't.
