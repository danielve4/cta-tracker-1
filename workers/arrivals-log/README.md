# cta-arrivals-log

Cloudflare Worker that saves what CTA predicted and when each bus and train really came. CTA publishes
no history of either, so a week that isn't saved is gone.

It's here so the app can one day say how far off a prediction usually is ("6 min, usually 5 to 9"), how
often a connection is really made, and whether today runs like a normal day. **The app does not call it
yet, and riders never see it as live data.** It's a record of the past, not a cache.

## What it does

Every minute it asks for the arrivals at the stops it watches and follows each bus and train from about
21 minutes out. When a stop stops listing one, a row goes into D1:

- what CTA said when it was about 20, 15, 10, 5 and 2 minutes away (`eta_20` ... `eta_2`), and
- how it ended (`outcome`):

| `outcome` | Meaning |
|---|---|
| `arrived` | Tracked live, and it dropped off the list once its time had come. `arrived_at` is good to about a minute |
| `vanished` | Tracked live, but it dropped off well before its time |
| `canceled` | CTA canceled the trip (buses only) |
| `scheduled` | Not tracked live at the end, so nobody knows whether it came |

A prediction's error is `arrived_at - eta_10` (positive is late). Count a prediction only when
`live_since` is before it was given; earlier ones came from the timetable.

One answer that leaves a vehicle out proves nothing, so a visit ends on the second. If CTA or this
Worker is silent for more than three minutes, whatever was on its way is dropped rather than guessed at.

## What it watches

`TRAIN_LINES` and `BUS_ROUTES` are set in `wrangler.toml` and worked out from CTA's own lists once a day:

- `TRAIN_LINES`: every station of each line.
- `BUS_ROUTES`: `BUS_STOPS_PER_DIRECTION` stops each way, spread along the route.
- `BUS_STOPS`: single bus stops, by the number on the sign, with every route that serves them. It's a
  secret because this repo is public and the stops may be somebody's own. Set it with
  `npx wrangler secret put BUS_STOPS` and a list such as `1001,1002`.
- `KEEP_DAYS`: older rows are deleted, at the stops it still watches. A stop taken off the list keeps
  the rows it has.

The Blue Line and up to ten bus stops take 10 calls a minute (some 13,000 Train Tracker and 1,440 Bus
Tracker calls a day, out of the daily limits the app's keys share). Adding lines raises it. More than 24
calls a minute are not made, and `/status` says so.

It asks through `cta-api-proxy` with a service binding, so it holds no CTA keys. It saves public CTA data
only: nothing about riders, favorites or which stops anyone opened.

## Deploy

```bash
cd workers/arrivals-log
npm ci
npm run migrate   # applies any new file in migrations/
npm run deploy
```

The database, `cta-arrivals-db`, already exists. For another account, make one with
`npx wrangler d1 create cta-arrivals-db` and put its id in `wrangler.toml`.

Then open `/status` on the address it prints. After a few minutes `watching` lists the lines, the
routes and how many single stops, and `saved` starts to count. To stop saving, delete the Worker or empty
`crons`; the data stays.

On Cloudflare's free plan a run may use 10 ms of CPU, and an account may have five cron triggers. If the
logs show runs over the CPU limit, watch less: a train line costs far more than a bus stop.

## Look at the data

```bash
# How far off CTA was at Clark/Lake, 10 minutes out, over the last day (seconds). Naming the stops
# keeps it quick: the table is keyed by stop, then time.
npx wrangler d1 execute cta-arrivals-db --remote --command "
  SELECT COUNT(*) AS trains, AVG(arrived_at - eta_10) AS late_by, AVG(ABS(arrived_at - eta_10)) AS off_by
  FROM visits WHERE stop = '40380' AND route = 'Blue' AND outcome = 'arrived' AND eta_10 IS NOT NULL
    AND live_since <= eta_10 - 600 AND ended_at > unixepoch() - 86400"
```

## Test

```bash
npm test          # Vitest; the SQL runs on Node's own SQLite, no Workers runtime
npm run typecheck
```
