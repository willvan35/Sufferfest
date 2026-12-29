# SUFFERFEST 2027

A live leaderboard for a month of working out with friends. Everyone needs an Apple Watch or a Garmin. Workouts sync in through RunGap from an Apple Watch or Garmin, or get added manually with a screenshot. One set of rules scores them all.

<<<<<<< HEAD
The site has six pages: **Leaderboard** (`/`), everyone ranked by points with a colored tile for each day; **Feed** (`/feed`), every workout grouped by day; **Log** (`/log`), where each friend syncs or enters workouts; **Wager** (`/wagers`); **Profile** (`/profile`), with their photo, name, goal, heart rates and login link; and **Info** (`/info`), with how it works and the full terms.
=======
The site has eight pages: **Leaderboard** (`/`), everyone ranked by points with a colored tile for each day; **Charts** (`/charts`), the race day by day, overall or for one activity, plus places and a breakdown of points by zone or activity; **My stats** (`/stats`), each player’s own numbers, shown only to them; **Feed** (`/feed`), every workout grouped by day, with reactions; **Log** (`/log`), where each friend syncs or enters workouts; **Wager** (`/wagers`); **Profile** (`/profile`), with their photo, name, goal, heart rates and login link; and **Info** (`/info`), with how it works and the full terms.
>>>>>>> 40ce311 (Feed: react to a workout with fire, skull or cap)

## Put it online

You only need a browser and a free Cloudflare account.

1. In the [Cloudflare dashboard](https://dash.cloudflare.com), go to **Workers & Pages**, create an application, and import this GitHub repository. Keep the name `sufferfest` and the deploy command `npx wrangler deploy`. The first deploy creates the database, and the site creates its own tables.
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
- Up to 2 hours a day count on weekdays, 4 on weekends. Zone 3+ counts first, then zone 2, then weight training. Within each, the day's earlier workouts count first.
- Everything adds up: each workout is rounded to whole minutes, workouts add up to the day's tile, and tiles add up to the total. Tap any workout in the feed to see the math.
- Weight training: 1 point a minute at any heart rate, 30 minutes a day at most. Those minutes count toward the daily cap.

The terms live in `public/terms.js` and take their numbers from `src/rules.js`. They assume `flatStrength` is on. Joining requires accepting them, and `/admin` shows who accepted which version and when. After `closesAt`, the site refuses new workouts and changes; you can still void and correct.

## How workouts get in

| Route | Hands-off | Notes |
|---|---|---|
| RunGap | Yes | iPhone, paid. Apple Watch and Garmin. `src/rungap.js` |
| Manual | No | Marked everywhere. The page has a prompt that lets any AI app read a heart rate screenshot. `public/ai.js` |
| .fit upload | No | Garmin |
| Garmin script | If scheduled | Each person uses their own Garmin key on their own computer. `public/garmin_sync.py` |
| Health Auto Export | Yes | Backup for Apple Watch |
| Apple Shortcut | If the phone is unlocked | Free, experimental, Apple Watch. Each person builds their own. `src/shortcut.js`, by JR |

If the same session arrives twice, it counts once: a synced copy beats a manual one, and a weight training label beats any other.

## Wagers

Two people can wager each other any number of tokens on `/wagers`: head to head, on a goal, or on a race. Each side can risk a different amount. Add a type to `METRICS` or `RACES` in `src/bets.js` and it shows up in the form. Tokens are worth nothing: there are no balances and no way to send, buy or cash one in. Wagers are decided at midnight Pacific as they end, and at `closesAt` on the last day, by the timers in `wrangler.jsonc`. You can cancel one from `/admin`. The logic is in `src/bets.js`.

## Weekly recap

`/recap` writes itself from the scores: a picture to share and a text version to edit. It has the winner, the biggest effort and longest streak, two people's goals, something good about everyone else who worked out, and both rankings. It works for the opening weekend and each wager week. The logic is in `public/recap-data.js`.

## Settling disputes

Scroll the feed to see every workout. Manual ones show whether AI read them, how confident it was, exactly what was changed afterward ("hard minutes 45 → 47"), when they were added, and the screenshot. If someone corrects an activity type, the original stays visible. From `/admin` you can void any workout with a reason everyone sees, and undo it. The same page downloads every workout as a CSV, worth doing weekly as a backup.

## What is stored

<<<<<<< HEAD
Names, max and resting heart rate, and for each workout its type, title, time, and seconds at each heart rate. Screenshots people attach, profile photos and goals, and wagers. Never GPS or a full heart rate trace. Only people who have joined can see names, zone cutoffs, workouts and attached screenshots. The server checks the login on every request. The Join and Info pages are public. Personal links are logins. They are kept so the organizer can resend one, so anyone with `ADMIN_KEY` can log in as any player.
=======
Names, max and resting heart rate, and for each workout its type, title, time, and seconds at each heart rate. Screenshots people attach, profile photos and goals, wagers, and who reacted to which workout. Never GPS or a full heart rate trace. Only people who have joined can see names, zone cutoffs, workouts and attached screenshots. Time at each heart rate, added up on My stats, is sent only to the player it belongs to. The server checks the login on every request. The Join and Info pages are public. Personal links are logins. They are kept so the organizer can resend one, so anyone with `ADMIN_KEY` can log in as any player.
>>>>>>> 40ce311 (Feed: react to a workout with fire, skull or cap)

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
