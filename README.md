# SUFFERFEST 2027

I wanted to have a workout competition with my friends for the month of January, and I needed a way to track everyone's fitness wearable data. So I vibe coded this website.

You work out with your Apple Watch or Garmin. The workout shows up here on its own, gets scored by how hard your heart was working, and moves you up the leaderboard.

<p align="center"><img src="docs/images/hero.webp" alt="Three phone screens: the feed, the leaderboard and the wager page" width="100%"></p>

<p align="center"><sub>Everyone in these screenshots is made up.</sub></p>

## What it does

### A leaderboard that's fair to everyone

Points come from your own heart rate zones, not pace or distance. A beginner and a marathoner earn the same for the same effort.

| Effort | Points |
|---|---|
| Hard (zone 3+) | 2 a minute |
| Moderate (zone 2) | 1 a minute |
| Easy (below zone 2) | 1 a minute in lifting, Pilates, yoga and barre, up to 45 minutes a day. 0 in everything else |

Only 2 hours a day count, or 4 on weekends, so nobody wins by never leaving the gym. Each square is a day of the month, and brighter means more points. Tap a name to see their January goal, awards and minutes.

<p align="center">
  <img src="docs/images/leaderboard.webp" alt="Leaderboard with one player open, showing their goal and awards" width="300">
</p>

### Workouts that log themselves

After a one-time setup, workouts sync in the background. No sync? Take a screenshot of your heart rate graph. The site writes a prompt with your own zones in it, any AI app reads the graph, and you paste the answer back and attach the screenshot. It's marked as manual, along with anything you changed afterward.

### A feed that shows the math

Every workout, with the exact minutes behind the points. Friends can react with 🔥, 💀 or 🧢 (for when they don't believe you). Each 🔥 adds a point. If two-thirds of the group caps a workout, it loses half its points.

<p align="center">
  <img src="docs/images/log.webp" alt="Log page, with steps for adding a workout from a screenshot" width="300">
  <img src="docs/images/feed.webp" alt="Feed with a ride open, showing how its points were worked out" width="300">
</p>

### Charts and private stats

Watch the race day by day. Your own page tells you who you're chasing, whether they're pulling away, and how many points a day it takes to catch them.

<p align="center">
  <img src="docs/images/charts.webp" alt="Charts of total points and place by day" width="300">
  <img src="docs/images/stats.webp" alt="My stats page, showing the gap to the players ahead and behind" width="300">
</p>

### Wagers

Challenge a friend head to head, on a goal, or on how the month finishes, right down to a horse racing trifecta. Uneven stakes are allowed. The site keeps score and settles it when time runs out. Tokens are worth nothing except pride.

<p align="center">
  <img src="docs/images/wagers.webp" alt="Active wagers and one waiting for an answer" width="300">
  <img src="docs/images/new-wager.webp" alt="Form for a new trifecta wager" width="300">
</p>

### A weekly recap for the group chat

One picture with the winner, the biggest effort, the longest streak and the rankings. It also finds something good to say about people further down the board, like a longest workout yet.

<p align="center">
  <img src="docs/images/recap.webp" alt="Weekly recap with the winner, awards, goals and rankings" width="300">
</p>

### Works on a computer too

<p align="center"><img src="docs/images/desktop.webp" alt="The leaderboard on a wide screen" width="100%"></p>

## How it's built

```mermaid
flowchart TB
  W[Apple Watch or Garmin] --> R[RunGap on iPhone]
  W --> S[Screenshot read by any AI]
  R -- ".fit file" --> P[Cloudflare Worker: parse and score]
  S -- "pasted text" --> P
  C[Timers] -- "settle wagers" --> P
  P <--> D[(D1 database)]
  P <--> B[Website]
```

| Part | What it uses |
|---|---|
| Front end | Plain HTML, CSS and JavaScript modules. No framework and no build step |
| Back end | One Cloudflare Worker, with no runtime dependencies |
| Database | Cloudflare D1 (SQLite) |
| Charts and recap picture | Hand-drawn SVG and canvas |
| Tests | 153, on Node's built-in test runner with an in-memory SQLite database |
| Deploys | Every push to `main` goes live |

### From heartbeat to points

1. **Receive.** RunGap posts each workout to an address that's private to that player. If the delivery is signed, the Worker checks the signature too.
2. **Parse.** [`fit.js`](src/fit.js) is a small reader for `.fit`, the binary format fitness watches record in. It takes time, heart rate and sport, and skips GPS.
3. **Reduce.** Each minute becomes its average heart rate, so a watch that records every second and one that records every minute score alike. Only the time spent at each heart rate is saved, never the full trace.
4. **Score.** [`scoring.js`](src/scoring.js) finds each player's zones from their resting and max heart rate, removes duplicates and applies the daily cap to the best minutes first.

### Decisions I'd point to

- **Rules can change mid-month.** The database keeps time at each heart rate instead of points. Change a number in [`rules.js`](src/rules.js), push, and the whole month re-scores.
- **It fits in 10 milliseconds.** Cloudflare's free plan allows 10 ms of computing per request. Finished scores are saved, only stale ones are redone, and at most five players are re-scored at a time.
- **Every point can be checked.** Each workout is rounded to whole minutes before it's scored, so workouts add up to the day and days add up to the total.
- **Pages open instantly.** Each page draws from the last copy it saw, then updates. The database had also landed in Europe by default. Moving it to western North America cut a typical request from 313 ms to 100 ms.
- **No passwords.** Each player gets a personal link. The organizer can resend a lost one, which also means the organizer can log in as anyone. That's a fair trade among friends, but not for a public app.

### Where things are

| Folder | What's inside |
|---|---|
| [`src/`](src) | The Worker: API, scoring, wagers, stats and file parsing |
| [`public/`](public) | The website |
| [`test/`](test) | Tests for scoring, syncing, wagers, stats and the recap |
| [`docs/running-it.md`](docs/running-it.md) | Hosting your own, organizing a contest and known gaps |

### Run it yourself

```
npm install
cp .dev.vars.example .dev.vars
npm run dev
npm test
```

## Credits

Built by [Will VanderZanden](https://github.com/willvan35) with [Claude](https://claude.com/product/claude-code) writing the code. [JR](https://github.com/jdefina1) added the charts, private stats, reactions and Apple Shortcut sync.

The typefaces are [Host Grotesk](licenses/host-grotesk-OFL.txt) and, for streaks, [Racing Sans One](licenses/racing-sans-one-OFL.txt), under the SIL Open Font License.
