# cta-api-proxy

Cloudflare Worker that serves the web app's bus and train calls straight from CTA, in place of the
App Engine server in `node/`. Favorites stay on App Engine.

- **Bus Tracker v3** (`https://www.ctabustracker.com/bustime/api/v3/`) for every bus call.
- **Train Tracker 1.0** (`https://lapi.transitchicago.com/api/1.0/`), still CTA's newest train API.
- **Only detours are cached.** Cloudflare keeps CTA's `getdetours` answer for five minutes per
  route and direction. Every other call asks CTA fresh (`cache: 'no-store'`), and every answer to
  the app carries `Cache-Control: no-store`.
- Keys are Worker secrets, never in the code.

## Endpoints

The paths, parameters and response bodies are the same as `node/`'s, so the app only changes its
base URL (`environment.ctaBaseURL`).

| Path | CTA call |
|---|---|
| `GET /busroutes` | v3 `getroutes` |
| `GET /busroutedirections?route=22` | v3 `getdirections` (answers `{ id, name }` per direction) |
| `GET /busroutestops?route=22&direction=Northbound` | v3 `getstops` (`dir` is the direction's id) |
| `GET /busstoparrivals?stopId=8388` | v3 `getpredictions?stpid=` (up to ten ids, comma-separated) |
| `GET /buspatterns?route=77` | v3 `getpatterns?rt=` (stops in route order; the app keeps a copy for a day) |
| `GET /busfollow?vehicleId=4374` | v3 `getpredictions?vid=&tmres=s` |
| `GET /trainstoparrivals?stopId=40570,40790` | `ttarrivals.aspx?mapid=` (up to four ids) |
| `GET /trainfollow?vehicleId=1225` | `ttfollow.aspx?runnumber=` |
| `GET /traindata` | The station and line list from the Cloud Run function `node/` used |
| `GET /busschedule?stopId=1932&limit=4` | A stop's next scheduled buses (not live), from the-cta-tracker's `getBusSchedule` Firebase function; the app asks only when a stop has no live arrivals |
| `GET /busdetours?route=22&direction=Northbound` | v3 `getdetours` (`rt`, `rtdir`; both optional) |
| `GET /trainpositions?lines=Red,Blue` | `ttpositions.aspx?rt=` (up to eight lines) |
| `GET /gtfsrt?feed=vehicles&routes=Red` | GTFS Realtime `VehiclePositions.pb`, `TripUpdates.pb` or `ServiceAlerts.pb`, decoded to JSON (`src/gtfs-rt.ts`) and narrowed to up to ten route ids |

`/gtfsrt` is CTA's beta GTFS Realtime. CTA answers a bad key with HTTP 200 and an XML error, so the
proxy reads that and answers `503 { "error": ..., "needsKey": true }` once every key is refused
(`CTA_GTFS_KEY`, else the Train and then the Bus Tracker key).

Bus answers drop CTA's `bustime-response` wrapper, as `node/bus.js` did. Train answers are CTA's
body unchanged. If CTA can't be reached the answer is `503 { "error": "Unable to reach CTA services." }`,
as before. Bad parameters get a 400 and never reach CTA.

## Deploy

```bash
cd workers/api-proxy
npm install
npx wrangler secret put CTA_BUS_KEY
npx wrangler secret put CTA_TRAIN_KEY
npx wrangler secret put CTA_GTFS_KEY   # optional: GTFS Realtime key, for /gtfsrt
npm run deploy   # https://cta-api-proxy.danve4.workers.dev
```

Deploy it before the app change that points at it goes live, or bus and train screens will fail.

## Test

```bash
npm test        # Vitest; the handler takes its upstream fetch as a parameter, so it runs on Node
npm run typecheck
```
