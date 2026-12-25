# CTA Tracker

A real-time Chicago Transit Authority (CTA) bus and train tracker. The application allows users to browse transit routes, view stops, check real-time vehicle arrival predictions, and manage favorite stops. It is built as a Progressive Web App (PWA) for mobile-first offline-capable usage.

## Versions and the changelog (every change)

**Every change that ships to the app bumps the version and adds a changelog entry, in the same PR.**
This applies to every agent (Claude Code, Codex, anyone) and to every feature, fix or visible change
under `cta-tracker/`:

1. Bump `version` in `cta-tracker/package.json` (and the two matching `version` fields at the top of
   `cta-tracker/package-lock.json`). Semver: a new feature or a visible change is a minor bump
   (1.1.0 to 1.2.0), a fix with no new behaviour is a patch (1.2.0 to 1.2.1).
2. Add an entry at the top of `cta-tracker/CHANGELOG.md`: a `## <version> (<YYYY-MM-DD>)` heading
   and one `- ` bullet per change, written for a rider in plain sentences (no em dashes).
3. If several commits go into one PR, give each its own bump and entry, or fold them into one; the
   top entry must match `package.json` either way.

Settings shows the version from `package.json` and lists `CHANGELOG.md` under What's New (the file
is imported as text through `angular.json`'s `loader`, parsed by `services/changelog/changelog.ts`).
`changelog.spec.ts` fails if the top entry's version is not `package.json`'s, if versions are out
of order or repeated, or if an entry has no changes. Changes only to `workers/` or `node/` that the
app does not show need no bump.

## Architecture

The project is split into two parts:

- **Frontend** (`cta-tracker/`): An Angular single-page application
- **Backend** (`node/`): A Node.js Express API server that manages favorites persistence (its CTA proxy routes are superseded by the API proxy below). The app has not called it since 1.29.0, when Settings stopped offering favorites sync; `FavoritesService` keeps the two calls
- **API proxy** (`workers/api-proxy/`): A Cloudflare Worker that serves the app's bus (Bus Tracker v3) and train (Train Tracker 1.0) calls, with no caching
- **Alerts proxy** (`workers/alerts-proxy/`): A Cloudflare Worker in front of the CTA Customer Alerts API, which sends no CORS headers
- **Device proxy** (`workers/device-proxy/`): A Cloudflare Worker that serves compact train arrivals to the eLBus e-ink keychain (firmware lives in its own repo)
- **Arrivals log** (`workers/arrivals-log/`): A Cloudflare Worker that saves what CTA predicted and when each bus and train really came, in D1. The app does not call it yet

The frontend is built and its output is copied into the backend's `public/` directory for serving as static files in production.

## Tech Stack

### Frontend

| Technology | Version | Purpose |
|---|---|---|
| Angular | 22.x | UI framework (standalone components, built-in control flow) |
| TypeScript | 5.9.x | Language |
| RxJS | 7.8.x | Reactive programming / async data streams |
| Angular Service Worker | 22.x | PWA offline support and caching |

### Backend

| Technology | Version | Purpose |
|---|---|---|
| Node.js | 22.x | Runtime |
| Express | 5.x | HTTP server framework |
| Google Cloud Datastore | 9.x | Favorites persistence |
| Native fetch | built-in | HTTP client for CTA API proxying |

### Deployment

- Google Cloud App Engine (runtime: `nodejs22`)
- Configuration in `node/app.yaml`
- Alerts proxy: Cloudflare Workers (`cta-alerts-proxy.danve4.workers.dev`), configured in `workers/alerts-proxy/wrangler.toml`
- API proxy: Cloudflare Workers (`cta-api-proxy.danve4.workers.dev`), configured in `workers/api-proxy/wrangler.toml`; needs the `CTA_BUS_KEY` and `CTA_TRAIN_KEY` secrets, and `CTA_GTFS_KEY` (optional) for GTFS Realtime
- Device proxy: Cloudflare Workers (`cta-device-proxy.danve4.workers.dev`), configured in `workers/device-proxy/wrangler.toml`; needs the `CTA_TRAIN_KEY` secret
- Arrivals log: Cloudflare Workers, configured in `workers/arrivals-log/wrangler.toml`; needs the D1 database `cta-arrivals-db`, and reaches CTA through the API proxy by service binding, so it holds no CTA keys; its one secret, `BUS_STOPS` (optional), lists the bus stops to watch

## Project Structure

```
cta-tracker-1/
├── cta-tracker/                  # Angular frontend
│   ├── src/
│   │   ├── app/
│   │   │   ├── arrivals/         # Real-time arrival predictions view
│   │   │   ├── directions/       # Route direction picker
│   │   │   ├── favorites/        # Saved favorite stops
│   │   │   ├── alerts/           # All active CTA alerts, Trains | Buses, with search
│   │   │   ├── alerts-banner/    # Route alerts in the stop header, in one of six styles (styles/)
│   │   │   ├── alert-item/       # One alert, expanding in place; shared by the two above
│   │   │   ├── art-plate/        # The stop's artwork: a framed picture hung beside the stop's name, and its gallery view in a 3D frame
│   │   │   ├── arrivals-gallery.css # The gallery look both arrivals screens share: painted wall, stop lettering, linen sheets
│   │   │   ├── follow-vehicle/   # Individual vehicle tracking
│   │   │   ├── follow-number/    # Follow by Number on Routes: a bus or train by the number on it
│   │   │   ├── follow-destination/ # The Destination chip and arrival line on the two follow screens
│   │   │   ├── stacked-headway/  # The Stacked layout: Headway panels one above the other, buses and trains
│   │   │   ├── destination-picker/ # The Destination chip and its searchable list, shared by bus and train arrivals
│   │   │   ├── stop-order/       # Route order, A to Z and Reverse chips on the Stops and Stations lists
│   │   │   ├── holiday-train/    # Live CTA Holiday Train (run #1225) and Holiday Bus (#4374), seasonal card
│   │   │   ├── trip/             # A saved trip: the ride, the walk, the connection and the arrival
│   │   │   ├── ongoing-trip/     # The trip under way, as a pill above the nav on every other screen
│   │   │   ├── trip-builder/     # Making a trip from a favorite stop and a nearby connection
│   │   │   ├── trip-ahead/       # Plan for later: a trip worked out from CTA's timetable for a time picked
│   │   │   ├── routes/           # Route listing with search
│   │   │   ├── stops/            # Stop listing for a route/direction
│   │   │   ├── services/         # BusService, FavoritesService, AlertsService
│   │   │   │   ├── live-feed/    # The one place live data is asked for: shared, paced, paused while hidden
│   │   │   │   ├── alerts/       # CTA alerts parsing, filtering and ordering (Angular-free)
│   │   │   │   ├── art/          # Art catalog reading, per-stop picking, wall and paint colours (Angular-free)
│   │   │   │   ├── texture/      # Generated textures: brushstrokes, pencil hatching, plaster and linen (Angular-free); bake.ts turns tiles into bitmaps
│   │   │   │   ├── weather/      # Reading a National Weather Service observation: sky, wind, cold, words (Angular-free)
│   │   │   │   ├── trip/         # Trips: model, connections, CTA answers to leg options, nearby stops (Angular-free)
│   │   │   │   └── prediction/   # On-device stop-view log and suggestion ranking
│   │   │   ├── weather-air/      # New weather moving in behind the page, for a few seconds
│   │   │   ├── suggested-stop/   # "Heading here?" chip, rendered on Routes and Favorites
│   │   │   ├── did-you-mean/     # "Did you mean…?" chip, rendered once in AppComponent
│   │   │   ├── app.component.ts  # Root component with nav
│   │   │   ├── app.config.ts     # Application providers config
│   │   │   ├── app.routes.ts     # Route definitions
│   │   │   ├── busResponse.ts    # CTA API response interfaces
│   │   │   └── timeuntil.pipe.ts # Arrival time formatting pipe
│   │   ├── environments/         # Dev/prod environment configs
│   │   ├── assets/               # Icons and static assets
│   │   └── styles.css            # Global styles (CSS reset, grid, theme)
│   ├── scripts/
│   │   ├── build-art-catalog.mjs # Rebuilds src/assets/art/catalog.json from the Art Institute API (run by hand)
│   │   ├── art/                  # Its inputs: hand-curated place matches and struck artwork ids
│   │   └── request-count/        # `npm run requests:count`: requests each screen sends, on a faked clock
│   ├── angular.json              # Angular CLI build config
│   ├── tsconfig.json             # TypeScript config
│   ├── tsconfig.app.json         # App-specific TS config
│   ├── package.json              # Frontend dependencies; its version is the one Settings shows
│   ├── CHANGELOG.md              # One entry per version, shown in Settings under What's New
│   └── ngsw-config.json          # Service worker caching rules
├── node/                         # Express backend
│   ├── app.js                    # Server entry point, route registration
│   ├── bus.js                    # CTA Bus API proxy endpoints
│   ├── train.js                  # CTA Train API proxy endpoints
│   ├── favorites.js              # Favorites CRUD with Datastore
│   ├── config.json               # API keys and endpoint URLs
│   ├── app.yaml                  # App Engine deployment config
│   └── package.json              # Backend dependencies
├── workers/
│   ├── api-proxy/                # Cloudflare Worker: the app's bus (v3) and train calls, no caching (own package, tests)
│   ├── alerts-proxy/             # Cloudflare Worker: CORS + edge cache for CTA alerts (own package, tests)
│   ├── device-proxy/             # Cloudflare Worker: compact train arrivals for the eLBus keychain (own package, tests)
│   └── arrivals-log/             # Cloudflare Worker: every minute, saves predictions and real arrivals to D1 (own package, tests)
├── build_and_move.sh             # Build script: compiles Angular, copies to node/public
└── AGENTS.md                     # This file
```

## Key Patterns

### Angular Patterns
- **Standalone components**: All components are standalone (no NgModules). Imports are declared directly in each component's `imports` array.
- **Built-in control flow**: Templates use `@if`, `@for`, `@switch` syntax instead of `*ngIf`/`*ngFor` structural directives.
- **Functional providers**: Application is bootstrapped via `bootstrapApplication()` with `provideRouter()`, `provideHttpClient()`, `provideServiceWorker()` and `provideClientHydration()`.
- **Prerendering**: `''`, `routes` and `favorites` are prerendered. Anything reading `localStorage`, IndexedDB or `navigator` must be guarded with `isPlatformBrowser` and deferred to `afterNextRender()`.
- **Zoneless change detection**: Uses `provideZonelessChangeDetection()`; Zone.js is not installed and `polyfills` is empty.
- **Signals**: Components expose `signal()`/`computed()` state, with `toSignal`, `rxResource` and `httpResource` bridging async sources; anything that refreshes on a clock goes through the live feed instead (see "The live feed"). `FavoritesService` is the one remaining Observable-based service.
- **Saved lists**: Bus routes, directions and stops (`BusService`) and train lines and stations (`TrainService`) go through `services/stored-list.ts`. The saved copy in `localStorage` shows at once; once it is a day old (`LIST_REFRESH_MS`) the next read also fetches a fresh one in the background and saves it, keeping the saved copy if that fails. The save time sits under `savedAt:<key>`, a prefix of its own so scans for `busroutestops?` keys never meet it. Settings → Clear Cache still wipes both.
- **Stop list order** (`services/stop-order.ts`, Angular-free, unit-tested; chips in `stop-order/`): the
  Stops and train Stations screens share one choice, route order or A to Z (numbers by value), and
  Reverse flips either; saved as JSON under `stop-list-order` (in `PRESERVED_KEYS`). Bus Tracker lists a
  direction's stops by name, so a bus's route order comes from `BusService.patterns` (`busRouteOrder`:
  the direction's regular patterns merged, longest first, detours left out); a stop no pattern lists
  goes after the rest. A train line's own list is already in line order.
- **A train line's stations** (`stopSequences[line]` in `/traindata`) come from every trip on the line,
  built by `line-stops.ts` in `danielve4/the-cta-tracker`: `stops` lists each station once (a second
  branch or express run after the first), and `patterns` holds each real run of stations, busiest first.
  Anything that counts or draws the stations between two of them goes through `lineSequence` in
  `services/line-sequence.ts`, which takes the busiest pattern serving both, so a Green Line trip never
  counts the other branch. Data saved before patterns existed falls back to `stops`.
- **providedIn root services**: Services use `@Injectable({ providedIn: 'root' })` for tree-shakable singletons.
- **Train arrivals layout**: The train arrivals screen has three layouts, picked in Settings and
  stored under `train-arrivals-layout`: Stacked (`'list'`, the default; see Stacked Headway
  below), side-by-side direction
  columns in one of six styles (`train-arrivals-column-style`), and Approach, which draws the line
  with the station in the middle and each direction's trains closing in from its own side. A Swap
  chip in the stop header flips a line's two sides in both side-by-side layouts, stored per line
  under `train-arrivals-swapped-lines`. The list markup stays in the parent template. The column
  styles live in `train-arrivals/columns/`, where `train-arrival-columns.component` switches on the
  style and each style is its own standalone component extending `ColumnVariantBase` and listing
  `columns-shared.css` first in `styleUrls`. Approach lives in `train-arrivals/approach/` and reuses
  the same base and shared stylesheet for the list under its track.
  Things to know before changing any of it:
  - `ARRIVALS_LAYOUTS` and `COLUMN_STYLES` in `services/arrivals-layout.ts` are what the Settings
    pickers offer. A style listed there but not handled by the switcher silently renders the
    default instead, and a stored value from a build that offered other styles falls back the same
    way.
  - A column is a header plus **exactly one** body element. The shared subgrid rule that levels the
    two headers gives it two rows, so a third child lands back in the body's cell and paints over
    it. Anything that must sit outside the columns (Headway's footnote) goes after the grid. Two
    styles opt out of the column grid entirely: Platform LED is one canvas, and Pocket LCD stacks
    one full-width strip per direction.
  - Never put `container-type` on `.column`: size containment takes it out of the parent's subgrid
    and the two headers stop lining up. Size steps are media queries.
  - `.column-body`'s `align-self: start` applies only inside the subgrid. At one direction the
    column is a flex column, where `start` shrinks the body to its content and leaves most of the
    width empty.
  - Status is bound once, as `data-status` (`due` / `delayed` / `scheduled`), from
    `ColumnVariantBase.statusOf`; each style colours those states in its own CSS. Scheduled text
    uses the global `--status-scheduled` token, since CTA yellow is unreadable on the light theme.
  - Platform LED, Pocket LCD and Flip Clock's cards stay dark or backlit in both themes (a sign, a
    watch face, a clock); Pocket LCD switches to its unlit glass with
    `:host-context([data-theme="light"])`.
  - **Platform LED is a canvas, not text.** A dot-matrix web font can never line up with a dot-grid
    background, so the sign is laid out and rasterised on one grid by `train-arrivals/led-matrix.ts`
    (a 5×7 bitmap font, word wrap, layout in dot units) and the component only paints cells, lit in
    the line colour with its lightness lifted in HSL so the dark lines glow. The canvas is
    `aria-hidden`; each train is a transparent link laid over its block, and those links are what
    screen readers and taps reach. It measures its width with a `ResizeObserver` in
    `afterNextRender`, so nothing draws during prerendering.
  - No style ships a font. Pocket LCD's digits are SVG (`seven-segment.component.ts`), Flip Clock's
    cards are `flip-card.component.ts`, and everything else uses the system faces through the
    `--numeral-font`, `--mono-font` and `--serif-font` tokens.
  - Anything placed along a line by time — Approach's pills, Headway's tick labels — goes through
    `assignLanes` in `arrival-visuals.ts`, because trains two minutes apart land a few pixels apart.
    Approach has four lanes (two above the line, two below) and seeds the Due pill over the station.
  - Grouping and ordering are Angular-free and unit-tested in
    `train-arrivals/train-arrival-groups.ts`; the geometry and labels the styles draw from (headway
    gaps, Approach's square-root track positions, the seven-segment map, 24-hour clock, label
    casing, lane assignment) are in `train-arrivals/arrival-visuals.ts`. The layouts order the same groups
    differently (Stacked puts the direction that reaches the picked destination first, then CTA's
    `trDr`; the side-by-side layouts use `trDr` and the per-line swap, so a direction keeps the
    same side at every station on a line).
- **Stacked Headway** (`stacked-headway/`): the Stacked layout on train arrivals and the only
  layout on bus arrivals. It keeps the Headway column style's header band and NOW to +30 strip, then
  lists every arrival in one shape, the first just bigger (owner's pick, "C3", from a page of
  worst-case mock-ups in December 2026). The left column answers "when": the minutes (two digits on the
  first; a word such as DUE or a day in their place), the clock time it reaches this stop under them,
  and its status tag (`[ ARRIVING ]`, `[ DELAYED ]`, `[ SCHEDULED ]`). The right column, every line
  from one left edge, answers "where and why": "To" its destination (the largest words), then with a
  destination picked "At" that stop and the time it gets there in grey and a size smaller than the
  time here (the owner: the time at this stop matters more), then one italic line of why it may not
  come as shown (`arrivalReason`: timetable lateness and the dispatch note), and on the first how far
  it is and the ride (`heroMeta`). There is no Δ column; the strip shows the gaps.
  `stacked-headway.ts` (Angular-free, unit-tested) builds the panels: `trainHeadwayGroups` (one
  per direction, ordered by `stackedTrainOrder`) and `busHeadwayGroups` (one per route and
  `rtdir`, canceled buses listed crossed out after the rest and kept off the strip). The component
  lists `columns/columns-shared.css` and `columns/headway.component.css` before its own stylesheet for
  the band, strip and footnotes; the arrivals' classes (`sh-*`) are its own. `usualDestination` picks
  where a panel's arrivals normally go (the terminal the header names, else the one most share); a
  vehicle headed elsewhere is underlined in the panel's colour (`.off-route`). The stop header, art
  plate and gallery wall above it are unchanged, and the `.arrival-card` rows in
  `arrivals-gallery.css` now only draw the loading placeholder.
- **API time**: CTA's raw predicted time (`apiArrivalTime`) shows only on the two follow screens,
  behind Settings' "API Time on Follow Screens" (`show-api-timestamp`, on by default). The arrivals
  screens never show it; they print the arrival clock time beside every countdown instead.
- **Destination ETA**: a "Destination" chip in the stop header picks a station on the same line.
  `/trainstoparrivals?stopId=origin,dest` passes the comma list straight to CTA's `mapid` (it takes
  up to four), so one request covers both and the node proxy needs nothing. Things to know:
  - The response then mixes both stations: `processed` filters the listed trains to
    `staId === stationId` or the destination's predictions show up as arrivals.
  - A train's destination time is the same `rn` + `rt` at the destination with the earliest `arrT`
    **after** the origin's (`matchDestinationArrival` in `train-arrivals/destination-eta.ts`). A
    Loop run appears at a Brown/Purple/Orange/Pink station twice, once on the trip it is finishing.
    Trains that never get there stay listed without an ETA line.
  - The pick is saved as `destStationId` on the favorite only, restored whenever that stop opens,
    and lives in memory for any other stop. It rides the `'favorites'` key, so it survives Clear
    Cache and server sync with no extra key.
  - Shown in Stacked, Approach's list and Headway; the other column styles do not show it yet.
- **The destination picker** (`destination-picker/`) is shared by both arrivals screens: the chip
  in `.header-chips` opens a native `<dialog>` with a search box over the list. Matching and order
  are Angular-free and unit-tested in `services/destination-search.ts` (every typed word must start
  a word of the name, in any order; names that start with the query first, then the list's own
  order). Enter picks the first match.
- **Bus destination**: the same chip on bus arrivals lists the route's stops in this direction, from
  `BusService.stops` (the saved list the Stops screen uses). Bus Tracker lists them by name, not
  along the route, so a stop the bus has passed can be picked and just gets no time. While one is
  picked the screen asks `/busstoparrivals?stopId=here,there` in the one request (Bus Tracker takes
  up to ten stops) and splits it with `busStopShare`, so each stop reads as if asked alone; a stop
  with nothing coming only drops the times. `matchBusDestination` in `services/bus-destination.ts` takes the
  same `vid` on the same `tatripid` at the destination, not earlier than here (times are to the
  minute); a due bus is anchored to when the response landed. Panels whose buses get there come
  first (`busHeadwayGroups`), and canceled buses never carry a destination. Saved on the favorite
  as `destStationId` (the stop's stpid), the field trains already use.

### The live feed (`services/live-feed/`)

Every request that repeats on a clock goes through `LiveFeedService.watch(url, { everyMs })`, never
an `httpResource` plus a `setInterval` of its own. It keeps one entry per URL, so every screen that
wants the same address (the follow screen, a trip and its pill on the same bus; a stop's arrivals and
a trip waiting there) shares one request and one answer. Things to know:
- **When it asks** is decided in `live-feed.ts` (`FeedBook`, Angular-free, unit-tested): one 5 s
  tick (`TICK_MS`) fetches each held URL once its cadence is up, the shortest any holder asked for,
  never with a request already out, and not at all while the app is hidden (a URL first held
  while hidden waits too, through `setVisible`, and so does a `reload()`, kept until it comes back); when it comes back, everything due is asked at once. `everyMs: Infinity` asks once per URL (timetable lookups that
  change only with their address). Cadences: live arrivals and following 30 s (`LIVE_MS`), alerts
  90 s and detours 5 min (what the Workers keep), the timetable line 10 min, the GTFS feeds 3 min,
  the holiday card 1 min.
- **Nothing is cached beyond the cadence** (owner's rule): an entry nobody holds is kept at most
  `IDLE_KEEP_MS` (30 s) or its cadence if shorter, so going back to a screen shows the last answer
  only when it is still that fresh, and starts over otherwise.
- **Anchor countdowns to `receivedAt()`**, when the answer landed, not `Date.now()` when a status
  changes: a screen that joins a shared entry gets an answer another screen asked for earlier.
- The handle reads like `httpResource` (`value`, `hasValue`, `error`, `status`, `isLoading`,
  `reload`), but `hasValue()` is not a type guard and `value()` is undefined after an error.
  `reload()` asks now unless a request is already out; the refresh buttons use it.
- **Bus stops are asked for together** (`stop-batch.ts`, `StopBatcher`, Angular-free, unit-tested):
  a `/busstoparrivals?stopId=` URL watched on a clock is not fetched as it is. Its stops join every
  other stop any screen holds, and one request names them all, ten at most (`MAX_BUS_STOPS`, Bus
  Tracker's limit), sorted so the same stops always make the same URL. Each screen reads its own
  stops' share (`busStopShare`, merged with `mergeBusShares`), as if it had asked alone, so a trip
  with two buses and the arrivals screen at its first stop make one request between them. A stop
  nobody asked for yet starts a request at once (holds in the same turn are gathered by a
  microtask, so screens that open together start one); letting stops go regroups the rest on the
  next tick and keeps their place on the clock (`FeedBook.acquire`'s `askedAt`), so it costs no
  request. A stop's answer stays shown after its screen lets go only as long as any other entry
  (`IDLE_KEEP_MS`). The follow-a-bus fallback (`everyMs: Infinity`) is not batched.
- **Train stations are asked for together the same way**: `/trainstoparrivals?stopId=` on a clock
  goes through a second `StopBatcher`, four stations a request (`MAX_TRAIN_STATIONS`, Train Tracker's
  `mapid` limit), each screen reading its share (`trainStationShare`, merged with `mergeTrainShares`,
  in `train-arrivals/destination-eta.ts`). A Train Tracker error is the whole request's, so every
  station in it gets it. Following a bus or a train is not batched: `ttfollow` takes one run, and
  every screen following the same vehicle already shares its URL.
- Since each stop and station keeps its own answer, picking a destination never blanks the list:
  the stop on screen stays shown while the destination's first answer loads.
- **A screen's first stop speaks for its merged answer** (`mergeStopStates`, and `mergeTrainShares`
  for a CTA error): its error is the screen's error even when the destination answered, its
  `receivedAt` is the one countdowns use (a train's `tmst` comes from the same share), and a
  destination's failure only drops the destination's times.
- **A stop keeps the answer of its newest request.** Regrouping can leave two batches out for one
  stop; an answer to a request sent before the one already taken for that stop is ignored, success
  or failure (`StopBatcher`'s `answeredSeq`, ordered by `FeedBook.requestSeq`, a number every
  request gets in turn, since two batches can go out in the same millisecond).
- The follow-a-bus fallback is `everyMs: Infinity`, moved along by each answer from following by id,
  so it keeps step with it rather than running a clock of its own.
- `npm run requests:count` (`scripts/request-count/`, not part of `npm test`) builds the main
  screens with Angular's real injector, a counting HTTP backend and made-up CTA answers on a faked
  clock, and prints how many requests each sends in five minutes (`MINUTES=` to change). Run it
  before and after a change to anything that polls.

### App updates (`services/app-update.service.ts`)

Angular's service worker only looks for a new release when the app is opened fresh, and serves the
old one until the next fresh open, while iOS usually resumes the installed app from memory. So
`AppUpdateService` (started in `AppComponent`) also calls `checkForUpdate()` whenever the page becomes
visible, and reloads onto a ready version only within `SWITCH_WINDOW_MS` of the app coming to the
screen; one that lands later waits for the next time it comes back, so a reload never lands
mid-glance. Settings' Force Refresh asks for the update, unregisters the service worker, deletes
its `ngsw:` caches and reloads; localStorage is untouched. `firebase.json` sends
`Cache-Control: no-cache` on everything, because Firebase's default one-hour browser cache could
otherwise hand that reload the old `index.csr.html`. The timing rules are Angular-free and tested
in `services/app-update/app-update.ts`.

### Edge to edge on iOS

In a browser tab, a script in `index.html`'s head adds `viewport-fit=cover` to the viewport, so
the page runs under the status bar, the notch, Safari's toolbar and the home indicator. The
installed app (`navigator.standalone` or `display-mode: standalone`) keeps the plain viewport and
gets the class `standalone` on `<html>` instead: with cover on, iOS left a flat band over the home
bar there that no page paint reached. So in the installed app the arrivals wall is the fixed
`.gallery-wall` element (shown only under `.standalone`), the safe-area insets are all 0, and
everything below is for the browser. The installed app uses a `black-translucent` status bar
either way. Things that keep the browser from looking cut off or covering anything:
- The arrivals wall is painted on `<html>`, not on an element: `ThemeService.pageGround` carries
  the wall's colour and its layers (the plaster among them) into `--page-ground`, `--page-texture`,
  `--page-repeat`, `--page-position` and `--page-size`, and the colour into the `theme-color` meta. The arrivals screens set it and
  clear it when they close; elsewhere it is the theme's background. iOS Safari draws only the root
  background under its status bar and toolbar and in an overscroll; a `position: fixed` wall
  stopped at the bars and left a flat band at both ends.
- Safari fills the strips under its bars (at the top of the page and past its end) with the root's
  flat `background-color`, without its image. So the arrivals screens hand it `wallSeen`, the wall
  as it reads through its plaster (`wallThroughPlaster`, using `PLASTER_COVER`), and put the real
  paint under the plaster as an image layer (`linear-gradient(wall, wall)`), so the page looks
  unchanged and the strips match it. Change the plaster's alpha ramps and `PLASTER_COVER` must move
  with them.
- Content stays inside the safe area: page hosts pad with `env(safe-area-inset-*)`, and the
  floating nav, the floating buttons and "Did you mean" sit on `--nav-inset`
  (`max(16px, env(safe-area-inset-bottom))`). Anything new pinned to an edge should do the same.

### Ambient background (month colours, motifs, daylight and weather)

Every screen that has no ground of its own wears an ambient one on `<html>`, the same surface the
arrivals wall uses, and the arrivals screens' `pageGround` still wins over it. `AmbientService`
(started in `AppComponent`'s `afterNextRender`, so the prerender stays neutral) hands
`ThemeService.ambient` a colour and its layers (`AmbientLayer`, top first; `layerCss` turns them into
CSS lists); the maths is Angular-free and unit-tested in `services/ambient/ambient.ts`.
- **Months**: `MONTH_COLOURS` gives each month a hue taken from Chicago that month. Each is truest
  on its 15th, and the page moves between two 15ths by an equal step per Chicago calendar day,
  turning the hue the short way round (OKLCH) at a lightness fixed per theme, so it never changes within a day and never jumps.
- **Daylight**: `sunPosition` is the real sun over the Loop. A radial wash, top first and
  `no-repeat`, comes from the right (east, the lake) in the morning and the left in the evening,
  warmer when the sun is low; at night there is none and the ground is a shade deeper. It is worked
  out again every ten minutes and when the app comes back to the screen.
- The plaster is the arrivals wall's, seeded by the month. The flat colour is the ground as seen
  through it (`wallThroughPlaster`), because that is what iOS paints its bars and the installed
  app's home-bar strip with; nothing is added as a fixed element. On the dark theme `--surface-card`,
  `--surface-card-hover` and `--surface` follow `--ambient-ground` (`html[data-ambient]`).
- Grounds stay inside the arrivals wall's luminance bounds every hour of the year, wash included;
  `ambient.spec.ts` checks it. Switches: `ambient-months`, `ambient-daylight` (both default on, in
  `PRESERVED_KEYS`). Settings' preview sliders set `previewAt`, which is never saved and is cleared
  when Settings closes.
- **Month Motifs** (`services/ambient/month-motifs.ts`, picked by the owner from a set of demos):
  each month also has a faint pattern of its own (shelf ice in January, ripples in March, prairie
  grass in August, fir sprigs in December), drawn in code as an SVG tile that repeats without a
  seam (`marks.ts` places the marks nine times). Across the month the next month's pattern fades in
  as this one fades out, on the same daily step as the colour, so they match on the 15th. It is an
  `AmbientStyle` (`layers` hook) that `AmbientService` hands `ambientPage`; it goes with the Months
  switch, and the drawings are seeded per month so a month looks the same every year. Marks stay
  faint (`ALPHA`), since text sits on them; `month-motifs.spec.ts` checks every month draws.
- **On the arrivals screens** (owner's ask): both wear the same background as every other screen.
  Bus arrivals have no line colour, so their room is `AmbientService.page` exactly. Train arrivals
  wear `AmbientService.linePage`, the same page with the ground in the line's colour
  (`lineGroundStyle` in `ambient.ts`: the line's OKLCH hue at the theme's ground lightness, its
  chroma share following how bold the line is, kept inside the wall's luminance bounds;
  `ambient.spec.ts` checks every line). Only with both switches off do they fall back to the
  artwork's wall. Each screen hands its layers to `ThemeService.pageGround`, and the installed app's
  fixed `.gallery-wall` wears the same `--page-*` values as `<html>`, through one rule in `styles.css`.
- **Weather** (`services/ambient/weather-style.ts`, the owner's pick, "Print", from a page of three
  looks, December 2026): `weatherStyle(weather, base)` wears the weather outside over any other style.
  Cloud takes the sun's wash away and greys the ground; rain, snow, wind and mist are drawn as
  woodblock printmakers cut them; frost grows from the top corners from 23°F feels-like down; and the
  month's motif gets a `MotifMood` (it leans, holds snow, runs, goes soft). The page faces north, as
  the sun's wash does, so a wind off the lake leans everything left (`windLean`). A clear, still day
  draws exactly the page without weather, and `weather-style.spec.ts` checks that, along with the
  luminance bounds for every line, month, hour and sample. The artwork at stops does not follow the
  weather (owner's call).
  - `WeatherService` reads one National Weather Service observation straight from the browser every ten
    minutes through the live feed: Midway, then O'Hare when Midway has nothing usable. Nothing is
    cached; the last reading is held in memory and dropped once it is two hours old. Stations report
    about hourly, so Settings says when the reading was taken.
  - It is a side channel, like the art and the alerts. The reader and the drawing are loaded after the
    first render, no screen waits for them, and with no answer the page is the page without weather.
  - Switch: `ambient-weather` (default on, in `PRESERVED_KEYS`). It needs Months or Daylight on, since
    it is drawn on that page. Settings' Sky menu sets `previewWeather` from `WEATHER_SAMPLES`, never
    saved. Trying another day shows no weather unless a sky is picked too.
- **Tiles are baked** (`services/texture/bake.ts`): every SVG tile is drawn once onto a canvas and worn
  as a bitmap, since a browser can work an SVG tile out again for each repeat on every repaint. So
  `ThemeService.paint` is async: the colour goes on at once, the marks a moment later, and a paint that
  a newer one overtook is dropped. A tile that cannot be baked stays drawn. A new layer needs nothing
  for this beyond being an `svgImage`.
- **Weather moves in, then stays still.** Only layers marked `air` move, only when `airKey` changes, for
  at most four seconds, on a layer of its own that only slides (`weather-air/`). `airMotion` starts it
  whole tiles away, so it stops exactly where `<html>` then draws it (`settle`). A scroll ends it, and
  it is skipped under `prefers-reduced-motion` or while the app is hidden. Nothing on the page keeps
  moving, by design: it costs battery and pulls the eye off the arrivals.

### Arrival times that moved (`services/eta-swing.ts`)

Both arrivals screens remember the arrival time each live bus or train was first shown with at the
stop (`EtaSwingService`, localStorage `eta-swing-baselines`, keyed `bus:<stpid>|vid:tatripid` or
`train:<mapid>|rn:stpId`), and the Stacked layout marks a row whose time has since moved by the
rider's threshold or more by printing the time first shown crossed out above the time now, with a
footnote saying what the crossed-out time is (`withSwings` in `stacked-headway.ts` sets `swing` and
`firstShownEpochMs`). Things to know:
- The threshold is Settings → Arrivals → Arrival Time Changes (`eta-swing-minutes`, in
  `PRESERVED_KEYS`): 0 (off), 2, 3, 5 or 10, default 3 (owner's pick; Bus Tracker times to the
  minute, so 1 or 2 is mostly noise). Whole minutes, rounded.
- Only live rows count (`isTrackedLive`): a timetable row, a canceled bus or a scheduled or faulted
  train is never compared, and a train first seen scheduled starts from its first live time.
- A vehicle is forgotten once the stop stops listing it and its last time has come (it passed); one
  further out that drops from a single answer is kept. Anything not listed for three hours goes.
- **A first time belongs to one trip past the stop.** CTA uses a train's run number again on its later
  trips, so a run listed more than `NEW_PASS_GAP_MS` (20 min) after the time it was last shown with has
  been round and starts over (`samePass`, the trip screen's rule). It is measured from the last time
  shown, not the first, so a train that slips a little at a time keeps its first time however late it
  gets. The rows check it as well as `observeArrivals`, so an old time never shows, even for a moment.
- What is saved carries a version (`SAVED_VERSION`); anything saved before 1.28.1 is left out.
- The screens observe in an `effect` over the panels before marking (`liveGroups`), and mark in a
  `computed`, so noting a time never feeds back into the panels it came from. `observeArrivals`
  returns the same object when nothing worth saving changed, so a clock tick writes nothing.
- The column and Approach layouts do not show it yet (owner: "Stacked layout first").

### Bus changes (Bus Tracker v3 `dyn`)

Bus predictions carry CTA's `dyn` (the change dispatch made to a trip) and `flagstop`.
`services/bus-change.ts` (Angular-free, unit-tested) turns them into one note per bus, most serious
first: Canceled (1, 18), "Drop-off only, won't pick up" (4, or `flagstop` 2), "Short trip, may end
early" (9, 10), "Time changed" (3), and Delayed (14, 15, or `dly`). Invalidated trips (16, 17) are
dropped, as CTA says they must not be shown; 12 ("delayed cancel") is shown as a normal bus for the
same reason. The bus arrivals screen lists canceled buses after the rest of their panel, crossed out, and
leaves them out of the strip, the countdown and the next arrival the art plate is scaled to. Follow-a-bus keeps route order and shows
the note beside the stop.

### Follow-a-bus fallback

Bus Tracker's `getpredictions?vid=` (`/busfollow`) sometimes answers "No data found for parameter"
while the same bus is still listed in the arrivals at the stops ahead of it. The follow screen then
asks `/busstoparrivals` for **at most 10 stops** in one call (CTA's own limit, and the owner's) and
keeps only this bus (`services/bus-follow-fallback.ts`, Angular-free, unit-tested). Things to know:
- Stop order comes from `getpatterns` (`/buspatterns?route=`), since `getstops` lists stops by name.
  `BusService.patterns` keeps it in `localStorage` through `stored-list.ts`, refreshed once a day like
  the stop lists, with waypoints and coordinates dropped first (`slimPatterns`); nothing is cached on
  the Worker. `patternStops` takes the direction's longest
  regular pattern that serves the stop, and a detour pattern only when no regular one does.
- The window ends at the rider's stop (`from`) until the bus is found, then starts at the first stop
  the bus still has (`nextWindowStart`), moved on each answer from following by id, never on the
  fallback's own first answer, so one answer never triggers a second request. Opened with no `from`, it uses where following last worked.
- The link from bus arrivals carries `rt`, `dir` and `des` (`stacked-headway.ts`), so the header
  never goes blank. CTA's error text is never shown; the screen says in its own words what it could
  not find, and while the fallback is in use a note says the stops are limited and when CTA last
  heard from the bus (the newest `tmstmp`).
- Following by id is still asked first on every refresh, so the screen goes back to it on its own.

### Follow by number, and a destination on the follow screens

Routes has a Follow by Number box (`follow-number/`): Bus or Train, a number, Follow. What each
number is was checked against CTA's feeds in December 2026, and the rules are Angular-free and
unit-tested in `services/follow-number.ts`:
- A bus's fleet number, painted on the bus, is Bus Tracker's `vid`, so it opens `/follow/:vid` as typed
  (leading zeros dropped).
- A train is followed by its run number, the three digits in the small window at the front of the
  first car. Train Tracker wants all three (Green Line run `015` is "not found" as `15`), so
  `readVehicleNumber` pads it. The four-digit car numbers on each car's side are in no CTA feed: GTFS
  Realtime labels trains by run too ("Red Line #828"). A four-digit train number other than the
  Holiday Train's 1225 gets a hint on the form, and errCd 501 on the follow screen says where the run
  number is (`notFoundWords`). A bus number CTA has never answered for gets the same kind of line.

Both follow screens carry a Destination chip (`follow-destination/`, wrapping `destination-picker`).
The pick lives in the address as `?to=` (a `stpid` or a station `mapid`), replaced in place so Back
still leaves the screen. `destinationState` says where it stands: timed (its row, the countdown, the
clock time and the stops before it), untimed (a bus stop past the half hour or so Bus Tracker times
ahead, counted along the route's pattern), passed, or unknown. Train Tracker lists a train's stations
to its terminal, so a station it no longer lists is behind it; a bus needs `BusService.patterns`
(the saved copy, now read whenever the route is known, not only for the fallback) to tell a stop
further on from one it has passed. The destination's row is marked by its left edge (`.to-stop`).

### Scheduled buses (when nothing is live)

When Bus Tracker has nothing live at a stop (an error such as "No arrival times", or no
predictions left after invalidated trips are dropped), the bus arrivals screen asks
`/busschedule?stopId=` and shows the stop's next departures from CTA's timetable as Stacked
Headway panels in which every row is `scheduled` (pencil, `SCH`, "Scheduled time, not live") and
links nowhere, under a note saying these are CTA's scheduled times, not live tracking, and that a bus can still show up live before them. A departure more than an hour out (`CLOCK_ONLY_AFTER_MS`) shows its clock time and day (Today, Tomorrow, a weekday) instead of a minute count; its `HeadwayArrival.day` is what switches the panel's hero and ETA column to that. It is never asked while a live
bus is listed, and the live panels replace it on the next refresh that has one. A failed fetch or
an unknown stop leaves CTA's own message. The timetable comes from the scheduled GTFS refresh in
the separate `danielve4/the-cta-tracker` repo (Firebase functions, project `bus-train-tracker-cta`),
which saves each bus stop's departures to Firestore; its `getBusSchedule` function answers with
absolute instants, so the app does no time zone maths. The Worker passes the call through with
no caching. The logic is in `services/bus-schedule.ts` (Angular-free, unit-tested).

### CTA's timetable (`/timetable`)

The scheduled GTFS refresh in `danielve4/the-cta-tracker` also saves each route's timetable to
Firestore (`timetables/{route}`, one document per route, trips stored as patterns and shared running
times), and its `getTimetable` function answers four kinds of question. The Worker passes
`/timetable` through with no caching, and the app reads every answer in `services/timetable.ts`
(Angular-free, unit-tested):
- `kind=stop` (up to eight routes at a stop): each way's next, last tonight and first after, and how
  often it runs now. The arrivals panels print it as one line (`serviceLine`: "Every 8 min now. Last
  train 12:58 AM."). A break of `SERVICE_GAP_MS` (75 min) or more counts as service over for the night.
  How often (`everyMin`) is the median gap in the next 45 minutes, looking only ahead, since looking
  back counted the end of a rush as the rush (the Blue Line at Logan Square said every 4 min at 8:44
  AM while the schedule had 5, 6, then 12). When the gaps change a lot the function also sends
  `everyRange` and the line reads "Every 6 to 12 min now".
- `kind=late`: when each bus is scheduled at the stop, so a row can say "6 min behind schedule"
  (`scheduleNote`, quiet within a minute). CTA's timetable numbers trips differently from Bus Tracker
  (`7929020` against `tatripid` `164`), so a bus is asked for by its scheduled start, `s` and Bus
  Tracker's `stst` (`busTripKey`). Trains get no lateness: Train Tracker's runs are not the
  timetable's numbers either, and a train carries no scheduled start.
- `kind=along`: minutes from a stop to each later one, shown on the Stops screen (from the route's
  start) and in the destination list (from the open stop).
- `kind=ride&from=&to=` with `departs=` (live boarding times) or `after=` (a moment): scheduled rides
  between two stops. Trips use it four ways (`services/trip/trip-timetable.ts`): `estimateAlights`
  gives a vehicle CTA has not timed at the alight stop an about time from the nearest scheduled ride
  (within 30 min), `serviceEnd` and `lastRideSentence` say when the last ride that reaches the alight
  stop leaves tonight, `withTimetable` adds the scheduled rides more than `AFTER_LIVE_MS` past the last
  live vehicle as options marked `timetable`, so a leg nothing live can make is planned on one
  (`fromTimetable` on the timeline: no countdown, no I'll take, never followed by id, labelled scheduled
  until a live one can be made), and `planAhead` chains the legs for Plan for later (`trip-ahead/`, a dialog
  with a Leave at time). Ride inputs are rounded (ten minutes, the quarter hour) so a clock tick does
  not refetch.
Times come back as absolute instants, so the app does no time zone maths. A failed or unknown answer
shows nothing; the timetable never blocks live arrivals. Checked on real data in December 2026: frequency, all-night
service, minutes along and rides; Loop lines not yet.

### Bus detours (Bus Tracker v3 `getdetours`)

The bus arrivals screen also asks `/busdetours?route=&direction=` and turns the detours in force
(`st` 1, inside `startdt`..`enddt`, on this route and direction) into alerts for the same banner
(`services/bus-detours.ts`, Angular-free, unit-tested). A detour whose text a Customer Alert on the
route already carries is left out, so one reroute is not listed twice. A failed fetch shows none and
never touches arrivals. CTA's `desc` is usually an internal code ("050_NB_B594-26REV"), so the
headline is built from the route's name and direction, and `desc` is shown only when it contains a
space. While a detour is in force the screen also fetches the direction's live stop list
(`/busroutestops`, not the saved copy): v3 marks each stop's `dtrrem` (detour ids that skip it) and
`dtradd` (ids that add it), and those become the alert's skipped and temporary stop lists. A detour
that skips the open stop says so first and is raised to major. Nothing in the wording is written for a
particular route.

The Stops screen uses the same data (`services/stop-list-notes.ts`, Angular-free, unit-tested): with
a detour in force it fetches the live stop list and marks each stop the detour skips (crossed out,
still a link) or adds, with the detour's end date. Stops that share a name get their stop number,
which is printed on the sign, and when there are two, which is north or south (or east or west) of
the other, from their coordinates.

### Train faults (Train Tracker `isFlt`)

`isFlt` is Train Tracker saying it lost track of a run and fell back to the timetable. The train
arrivals screen treats it as scheduled (`isSch` is set to `'1'` when `isFlt` is), so every layout
draws it in pencil, and the list says "Tracking fault, may not be running".

### Line Status (Settings switch, off by default)

`/line-status`, opened from Settings once "Show Line Status" is on (`line-status-page`, in
`PRESERVED_KEYS`). One train line at a time (no buses: bus arrivals already mark canceled trips
from `dyn`, and CTA sends no bus crowding):
- Running now: every train on the line from Train Tracker's `ttpositions` (`/trainpositions`),
  grouped by `trDr`, each linking to Follow, refreshed every 30 s.
- How full, and canceled trips: from CTA's GTFS Realtime feeds (`/gtfsrt`), which CTA labels beta.
  Crowding is VehiclePositions `occupancy_status`, matched to a train by run number (vehicle label,
  zero padding dropped). Canceled trips are TripUpdates with `CANCELED`, due from 30 minutes ago to
  3 hours out; trips with `SKIPPED` stops are counted. Both feeds refresh every 3 minutes (and on
  the refresh button), since each pull decodes CTA's citywide feed. CTA sent no occupancy for any
  vehicle when checked in December 2026.
- CTA did not accept the Bus or Train Tracker key for the GTFS Realtime feeds (December 2026), so
  until a GTFS Realtime key is set on the proxy as `CTA_GTFS_KEY`, `/gtfsrt` answers 503 with
  `needsKey` and the page says so and shows the trains alone. Which fields CTA fills in (occupancy,
  rail vs bus coverage) is unverified until a key works.
The logic is in `services/line-status.ts` (Angular-free, unit-tested).

### Holiday Train & Bus

`/holiday-train` (the "Holiday Train & Bus" screen) follows the CTA Holiday Train and Holiday Bus live. CTA runs it as **run #1225** (for December 25)
on whichever line it visits that day, so the screen polls the existing `/trainfollow?vehicleId=1225`
every 30 s; the node proxy needs nothing new. A seasonal card (`holiday-train-card.component`) sits
under the suggestion chip on Routes and Favorites and checks the same run once a minute.

Things to know before changing any of it:

- **Everything follows CTA's published schedule** (transitchicago.com/holidayfleet), copied into
  `holiday-train/holiday-schedule.ts` (`HOLIDAY_TRAIN_SCHEDULE`, `HOLIDAY_BUS_SCHEDULE`, Chicago
  wall-clock, unit-tested). The trackers are only asked inside a day's watch window (train: 30 min
  before its first departure to 90 min after its last; bus: 30 min before to 45 min after CTA's
  approximate times). Outside it each hero shows the next scheduled day instead, and the card only
  shows on scheduled days until that day's run is over. **The tables are for one season
  (`HOLIDAY_SCHEDULE_YEAR`) and need replacing each year**; after the last day nothing shows.
  Times are converted with `chicagoEpoch`, so they are right wherever the device is.

- **Reading the response is Angular-free and unit-tested** in `holiday-train/holiday-train.ts`.
  `errCd 501` (run not found) is "not running"; `502`/`503` or an empty `eta` is "resting" (in
  service, no next stops, usually turning at a terminal); any other error is "unknown" and says so
  rather than claiming the train is off. The follow API names the line in full ("Brown Line"), so
  the line code goes through `trainRouteCode`.
- **"Just left" comes from the line's stop order**: `previousStation` reads the direction from the
  first two upcoming stops along `stopSequences`, trying every position because Loop lines list
  some stations twice. With one upcoming stop it shows nothing rather than guess.
- **The card renders nothing until `afterNextRender`.** Routes and Favorites are prerendered, and
  the schedule and the train depend on when the page is opened, not when it was built.
- **The hero stays dark in both themes** (a lit sign, like a Live Activity), tinted with the line's
  colour through `--line`, evergreen when the train is out of service. The train and the bus share
  one hero stylesheet, `holiday-hero.css`, listed first in both components' `styleUrls`, and one
  journey strip, `holiday-journey.component` (its `vehicle` input picks the glyph), so the two look
  alike; the bus is tinted CTA red. The journey strip follows the theme. Snow, the lights (`holiday-lights.component`, one
  bulb per line colour), the pulse and the train's bob all stop under `prefers-reduced-motion`.
- On the season's last day CTA splits the train into three two-car trains on the Yellow Line;
  their run numbers are not known, so they may not show up.
- **The Holiday Bus is bus 4374**, followed on the same screen (`holiday-bus.component`) through the
  existing `/busfollow?vehicleId=4374`, 30 s tick, with a button into the regular `/follow/4374`.
  Wording that covers both says "Holiday Train & Bus"; each hero names its own vehicle.
  `readHolidayBus` treats Bus Tracker's "No data found" / "No service scheduled" messages as not
  running and any other error as unknown.
- **The card badges a favorite stop** when either one is due there within `NEAR_STOP_MINUTES` (30):
  `holidayHitsForFavorites` matches train favorites by station `mapid` (ttfollow `staId`) and bus
  favorites by `stpid`. Favorites are read in `afterNextRender`; a bus hit links to `/follow/4374`,
  everything else to `/holiday-train`.

### Trips (`/trip/:id`, `/trips/new`)

A trip is a saved ride of one or two legs (bus or train) with a walk between them. The screen
follows the vehicle the rider says they are on, picks the connection they will likely catch and
times the arrival. All of the rules are Angular-free and unit-tested in `services/trip/`:
`trip.ts` (model, walks, `pickConnection`, `planFrom`, `tripStory`, the saved ride),
`trip-options.ts` (CTA answers to the vehicles a leg can be ridden on, and ride progress),
`trip-candidates.ts` (connections within a walk), `trip-stops.ts` (a bus leg's stops in route order,
from `BusService.patterns`) and `trip-timeline.ts` (the trip as one line, and what a later pick costs). Things to know:
- **The screens are drawn, not written** (owner's ask): both are a route line (`trip/trip-line.css`,
  listed first in both components) of three columns, time, rail and what is there. A stop is a ring,
  a ride a bar in its route's colour, a walk a column of dots, and on the trip screen the rider is a
  marker on it (`trip-glyphs.ts`), placed by `tripTimeline`: at the boarding stop, along the ride by
  time (`rideFraction`), on the walk, or at the end. The builder grows the same line one pick at a
  time. Tapping a time pill sets `chosen`, and the line and the arrival time are drawn as if the
  rider takes that vehicle; `choiceCost` compares that arrival with the soonest vehicle's, and the
  screen says how much later (or that it is the same, when both make one connection). There used to
  be a strip of the trip from now to the end above the line; the owner dropped it because it filled
  the same width whichever train was picked, so a later train looked like the shortest trip.
  On the trip screen the line takes the height the page has left (`:host` is a flex column at
  `100dvh`): `lineRows` makes ride rows `auto` and the rest `min-content`, so the grid's
  stretch grows only the rides and a short trip fills it (`fr` rows would all grow to the tallest
  ride's content and push a long ride off the screen). The
  next vehicle to board shows its minutes large (`.when-in`) over its clock time.
- **A trip has up to `MAX_TRIP_LEGS` (3) rides.** The builder (`trip-builder/`) is a list of rides, each
  started from a favorite or a connection from the ride before, and `/trip/:id/edit` opens it on a
  saved trip (Change trip, beside Plan for later) to change any ride, keeping the id. Changing a ride
  drops the rides after it; a saved walk time is kept only where both ends of that walk are the same.
  New trip sits on the Trips heading's row in Favorites, above every stop.
- **The destination's artwork** hangs beside the trip's name: `ArtPlateComponent` with the last ride's
  alight stop picked as that stop's own screen would (`destinationArt`), and its `pinned` and
  `closeLabel` inputs in place of the next arrival and Back to arrivals. Rides are never painted.
- **Trips live in the `favorites` list** as entries with `type: 'trip'`, so they survive Clear
  Cache and ride along with favorites sync with no server change. `FavoritesService.getFavorites()`
  hands out stops only (`splitFavorites`), so nothing else that reads favorites ever meets a trip;
  `getTrips`, `saveTrip` and `deleteTrip` handle the rest, and `storeFavorites` keeps the trips.
- **Favorites lists trips apart from stops**, under plain Trips and Stops headings, each trip with
  the route line drawn small (an SVG of its rings and rides in each leg's colour) and `tripRoutes`
  under its name. Edit mode reorders (`reorderTrips`) and deletes trips like stops; the trip screen
  has no delete. `deleteTrip` also clears `trip-active-ride` (`ACTIVE_RIDE_KEY`, in `trip.ts`) when
  it belongs to that trip.
- **Stops on the way** are marks on each ride's line (`busStopsBetween` from the patterns, `trainStopsBetween`
  from the line's stop sequence, shortest span for a Loop line). `RailHeightDirective` measures the ride's
  line, `pipsThatFit` turns that into a count, and `ridePips` shows them all or the first few and the last
  few around an ellipsis. `markerOnPips` keeps the rider's marker between the stop last passed and the next.
- **Feeds ask by a computed URL string**, so an address is recomputed only when it changes; the live
  feed keeps an answer across a URL function that reruns for the same address, which `httpResource`
  did not (every clock tick made the approaching vehicle blink out). The approach is also
  held for two minutes (`APPROACH_HOLD_MS`) when a follow answer comes back empty.
- **The vehicle on its way in**: for the next leg to board, the planned vehicle is followed by id
  (`/busfollow`, `/trainfollow`) and drawn on a row just above the boarding stop with the stop it
  heads to next and how many stops away it is (`busApproach`, `trainApproach`, `approachWords`; a
  Loop train counts to its first listing of the stop). While riding, `RideProgress.nextStop` names
  the stop it heads to next.
- **A leg's vehicles come from one call for its two stops**: `/busstoparrivals?stopId=board,alight`
  or `/trainstoparrivals?stopId=board,alight`, matched with `matchBusDestination` and
  `matchDestinationArrival`, the Destination chip's own rules. A vehicle that never reaches the alight
  stop is not an option; neither is a canceled or drop-off-only bus. A bus later than every bus timed
  at the alight stop is kept with `alightEpochMs` NaN, since CTA predicts only so far ahead, and so is
  a train headed for the same terminal (`destNm`) as one that gets there, not the same platform, which
  CTA mixes up near a terminal, or whose headsign is a station at or past the alight stop along the
  line's stop sequence (`trainHeadsPast`), since CTA never times a train into some terminals (Forest
  Park) and times one still at its own terminal nowhere else; the connection after it stays
  unplanned until it has a time there.
- **Once the rider taps I'm on this**, the ride (`trip-active-ride` in localStorage, three hours at
  most) is followed by id (`/busfollow`, `/trainfollow`) for the stops left and the time off. If that
  comes back empty, the alight stop's arrivals are asked for the same vehicle. When CTA stops listing
  the vehicle at the alight stop and its time has come, the rider is off; I got off does the same by hand.
- **A vehicle not at the stop yet is waited for, not ridden.** Its button reads I'll take the, and
  the ride is saved with `waiting` and `boardAt` (`boardsNow`: due, or a minute or less out, boards
  at once). While waiting, the rider stays at the boarding stop with that vehicle planned on the leg,
  later legs chain from its time off, and the boarding stop's arrivals are asked for it. Once that
  stop stops listing it and its time has come (`waitIsOver`), the ride starts; I'm on it does the
  same by hand, and Not taking it drops the pick. A listing more than `NEW_PASS_GAP_MS` (20 min)
  after the last known time is the same run's next trip (`samePass`), which counts as gone by. A ride
  marked as begun goes back to waiting when following the vehicle lists the boarding stop before the
  alight stop more than `NOT_AT_STOP_MS` (2 min) out (`RideProgress.boardEpochMs`, `stillToBoard`),
  so a vehicle still several stops back is never drawn as ridden. On the last ride the hero has no
  lead: the arrival and the stops left already show.
- **The trip under way shows everywhere** (`ongoing-trip/`, mounted once in `AppComponent`): a pill
  above the nav on every screen but that trip's own (and its editor) says where the rider is
  (waiting, riding, walking to the next ride, arrived) with the next time that matters, its clock
  time beside the minutes; a tap opens the trip, the cross ends it with Undo for `UNDO_MS`.
  `OngoingTripService` holds the ride in a signal, re-read from `trip-active-ride` on every
  navigation and when the app comes back to the screen, and the trip screen saves and ends rides
  through it. The pill asks CTA one thing per 30 s tick (`ongoingAsk`: follow the ridden vehicle, or
  the stops of the one waited for or walked to) and moves the ride on by the trip screen's own rules
  (waiting to riding, back to waiting, off at the alight stop). A trip ends by itself
  `AUTO_END_AFTER_MS` (10 min) after the last ride's time off, on either screen. While the pill shows,
  `<html data-ongoing>` raises `--fab-inset` by `--ongoing-space`; anything floating above the nav
  sits on `--fab-inset`. Rules and wording are in `services/trip/ongoing-trip.ts` (unit-tested).
  The ride is in `PRESERVED_KEYS`, so Clear Cache keeps it.
- **Connections**: ready time is the time off plus the walk; the first vehicle leaving at least
  `MIN_TRANSFER_MARGIN_MIN` (1) later is the pick, likely from `LIKELY_MARGIN_MIN` (3) and tight below,
  and a scheduled or faulted train is never more than tight.
- **Walks** come from the straight-line feet between the two stops, measured when the trip is saved
  (`transferFeet`), padded by `STREET_FACTOR` at about 3 mph, plus a minute to reach a platform. The
  rider can set their own (`walkMinutes`).
- **Nearby connections** in the builder are every train station within half a mile and the stops of
  every bus stop list saved on the phone (`busroutestops?` keys), nearest per route and direction.
  Nothing is fetched for them and nothing is written for a particular corner.
- Polling is every 30 s and asks only what the trip needs now: the next legs' stops, and the ridden
  vehicle. Nothing is cached.

### Service Alerts

CTA's Customer Alerts API (`transitchicago.com/api/1.0/alerts.aspx`) needs no key but sends no CORS
headers, so the browser reaches it through the Worker in `workers/alerts-proxy/`, never through
`node/`. The app reads the Worker's URL from `environment.alertsBaseURL`. The Worker is a thin
passthrough: it whitelists `routeid` / `stationid`, adds CORS and a 90 s edge cache, and returns
CTA's body unchanged. All parsing happens in `services/alerts/alert-model.ts`, so it is unit-tested.

Things to know before changing any of it:

- **The payload is XML converted to JSON.** A single `Alert` or `Service` is an object, not a
  one-element array. Text arrives as `{ "#cdata-section": … }`, and numbers and flags are strings.
  **"No alerts" is `ErrorCode: "50"`, not an empty list.** `normalizeAlerts` absorbs all of this,
  so nothing else should touch a raw response.
- **`routeid` and `stationid` cannot be combined** (CTA answers ErrorCode 106). Train arrivals query
  by line and narrow with `alertsForTrainStation`. A `routeid=` query also returns station alerts
  from anywhere on the line (an elevator at 69th shows up for every Red Line stop), so a station
  alert is kept only at its own station, and a line alert only when it names no station.
- **Alerts never block arrivals.** Both arrivals screens fetch them through a separate
  live feed entry, and any failure or parse error yields an empty banner. They refresh every 90 s,
  as long as the alerts Worker keeps CTA's answer.
- **Severity below `MINOR_SEVERITY` (20) folds behind a toggle** in the banner (elevators, stop
  relocations, stop notes). These are most of the active alerts, so listing them would bury real
  service problems.
- CTA's `FullDescription` is HTML. It is bound with `[innerHTML]` so Angular's sanitizer runs over
  it; never bypass that.
- CTA times have no offset (Chicago wall-clock) and are sometimes date-only. `parseCtaDate` builds
  them from parts, so a bare date is local midnight rather than UTC midnight.
- **The arrivals banner has six styles**, picked in Settings → Service Alerts and stored under
  `arrivals-alert-style` (default Counter): Counter, Ticker, Card, Capsule, Margin Note and Toast.
  `ALERT_STYLES` in `services/alerts/alert-styles.ts` is what the picker offers; `alerts-banner`
  switches on it, so a style listed there but missing from the switch silently renders Counter. Each
  style is a standalone component in `alerts-banner/styles/` extending `AlertStyleBase` and listing
  `alert-styles-shared.css` first. They share `AlertDetailComponent` (the sanitized body) and
  `AlertGlyphComponent`, which encodes the tone as a shape as well as a colour.
- **Tone** is `toneOf()`: `major` (CTA's MajorAlert), `service` (severity ≥ 20) or `note`. Shapes use
  `--tone`, text uses `--tone-ink`, which is darker on the light theme because amber fails contrast
  on white. Wording that every style shares (`alertWindow`, the summary, the ticker index, the Toast
  dismissal key) is Angular-free and unit-tested in `alert-styles.ts`.
- **The banner is the last child of `.stop-header`**, which is `position: relative`. Counter is
  absolutely positioned at its top-right and Toast docks into the top-right corner, so both arrivals
  stylesheets pad the station name with
  `.stop-header:has(> app-alerts-banner[data-active][data-style=…]) h2`. The host carries
  `data-style` and `data-active` for exactly that.
- **Capsule morphs with a FLIP** (measure, toggle, measure, Web Animations API), because CSS cannot
  transition to an auto-sized box in Safari. **Ticker** carries a copy of its first headline at the
  end of the track so it loops without sliding backwards, and only resets when the set of alert ids
  changes, not on every 30 s refresh. **Toast** remembers a dismissal in `sessionStorage`
  (`arrivals-alert-toast-dismissed`, keyed by the sorted alert ids), so a new alert drops it in
  again. Its timers start in `afterNextRender`.
- The global `input, button` rule forces a 56 px full-width box; `alert-styles-shared.css` resets
  it for every button in the styles.

### Art at Stops

Every stop shows a public-domain work from the Art Institute of Chicago, and both arrivals screens
are styled as a room in a gallery around it: the work hangs beside the stop's name for as long as
the stop is open, the wall is painted from it, and every texture is generated. The app never calls
the museum's API: a script gathers the works ahead of time into `src/assets/art/catalog.json`, and
at runtime the app reads that file and loads images. Settings → Art turns it off (`arrivals-art`,
default on).

| File | Role |
|---|---|
| `scripts/build-art-catalog.mjs` | Builds the catalog and a review sheet; `npm run art:catalog`, never part of the build |
| `scripts/art/art-places.json` | Hand-curated place matches: station `mapid` or bus `stpid` to artwork id |
| `scripts/art/art-rejected.json` | Artwork ids struck in review; the script leaves them out |
| `services/art/art-catalog.ts` | Catalog types, `parseArtCatalog`, image and page URLs |
| `services/art/art-picker.ts` | Which work a stop shows today |
| `services/art/art-paint.ts` | Contrast maths, the wall's colour from the work, and each line's paint moved to 3:1 |
| `services/art/art-moment.ts` | The soonest arrival, the gallery view's wording, and the size a work hangs at |
| `services/art/gallery-ground.ts` | What a screen binds for its room: wall colour, plaster, linen, the title stroke |
| `services/texture/brush-stroke.ts` | Brushstrokes and pencil hatching, drawn from a seed and a load |
| `services/texture/surface-texture.ts` | Plaster and linen, as seeded SVG noise |
| `services/art.service.ts` | Fetches the catalog once; the only Angular piece besides the picture |
| `services/art/art-frame.ts` | Sizes the gallery view's 3D frame from the work and the screen |
| `art-plate/` | The framed picture in the stop header and its `<dialog>` gallery view; `gallery-frame.component` is the 3D frame |
| `arrivals-gallery.css` | The whole shared look (wall, stop lettering, arrival sheets), listed first in both arrivals components' `styleUrls` |

Things to know before changing any of it:

- **Art never blocks arrivals**, the same rule as alerts. The catalog comes through its own
  `httpResource`; a failed fetch or a malformed file makes every pick null, and the screens fall
  back to a bare wall with no picture. `parseArtCatalog` drops bad works and every id that points at one.
- **Relevance comes in tiers** (`pickArtwork`): a place match from `art-places.json` wins; otherwise
  a train stop draws from its line's pool, which the script fills by hue so the art sits with the
  line colour, and a bus stop from a pool of works made in or about Chicago. Within a pool the pick
  is `hash(stopId) + dayNumber`, so each stop has its own piece, it holds for the day, and moves on
  by one tomorrow.
- **The museum has no geodata for what a work depicts.** Its `latlon` is the gallery position inside
  the building. A stop match is only ever a hand-curated entry in `art-places.json`; the script
  checks each is public domain with an image and fails otherwise.
- **The museum's `color` is one notable colour, not always the dominant one**, and nobody looks at
  images while building the catalog. The script writes `tmp/art-review.html`, a contact sheet to
  check by eye; strike a work by adding its id to `art-rejected.json` and running the script again.
  Its text screen (`DENY`) and the cap on works with no named maker (the hue search loves
  single-colour textile fragments) are first passes, not the review.
- **A line's hue window is tuned against what the collection holds**, not just the CTA colour.
  Brown and Orange share a hue and are told apart by lightness; so are Pink and Red. Purple and Pink
  are rare, so their pools relax the coverage floor in steps (`COVER_STEPS`).
- **Both arrivals screens share one stylesheet**, `arrivals-gallery.css`; the two component
  stylesheets hold only what is theirs (the train's header chips and direction caption). The stop's
  name is lettered straight onto the wall, and each direction's arrivals are rows on one sheet of
  linen, the soonest one larger. A row is an `.arrival-card` with `data-status`
  (`due` / `delayed` / `scheduled` / `live`). Since the Stacked layout became Stacked Headway these
  rows only draw the loading placeholder; the arrivals themselves are Headway panels.
- **Each screen's host binds its room** and the stylesheet draws it: `--wall`, `--paint`,
  `--plaster`, `--linen` and `--title-mark` (see `galleryGround` and `art-paint.ts`), and each row
  binds `--mark`. The stylesheet's own values for these are only what shows before the bindings
  land. Both screens read `ThemeService.resolvedTheme()` so the bound values match the theme.
- **The wall is painted from the piece** only while both background switches are off (otherwise the
  arrivals screens wear the ambient background; see Month Motifs), the way a gallery repaints a room for what hangs in it
  (`wallColour`): the work's hue and a share of its saturation at a lightness fixed per theme, so a
  grey work gives a near-neutral wall with no threshold to jump across. With art off the wall is
  bare. In a browser the wall is painted on `<html>`, and in the installed app on the fixed
  `.gallery-wall` (see Edge to edge on iOS).
- **The line's colour appears only as paint**: one brushstroke under the stop's name and one under
  each countdown, which stands free in ink. A train's paint is its line colour (`linePaint`); a bus
  has no line colour, so it takes the artwork's (`busPaint`), or slate when the work is a grey (most
  of the Chicago pool is stone and ironwork).
- **Contrast is held by construction, and tested.** Every ground stays inside a luminance bound
  (`DARK_GROUND_MAX_LUMINANCE`, `LIGHT_GROUND_MIN_LUMINANCE`), and `paintOn` moves a colour's
  lightness only as far as 3:1 against the worst ground in that bound needs, so Brown and Purple
  are lifted on the dark theme and Yellow becomes an ochre on the light one. The stylesheet sets
  its own `--text-secondary` and `--text-tertiary`, because the app's greys fall short of 4.5:1 on
  a painted wall; they inherit into the alert styles and column layouts. `gallery-contrast.spec.ts`
  reads `arrivals-gallery.css`, `styles.css` and the shipped catalog and checks every ink and paint
  against every wall and sheet, so changing a colour in any of them fails there first.
  `LINE_COLOURS` mirrors the `--cta-*` tokens and the same spec pins the two together.
- **Status is drawn, not boxed.** A scheduled run (timetable only, no live position) is hatched in
  pencil, a due one says "Due" and its stroke fades in and out, and delayed and scheduled each add
  an italic note. All of it stops under `prefers-reduced-motion`.
- **No texture is a file, and none is fixed.** All four are generated from a seed:
  - *Brushstrokes* (`brushStroke`) are a bundle of bristle bands, each with its own start, end,
    thickness and dry gaps, roughened by a displacement filter and used as a mask. A train's is
    seeded by its run number, so it keeps its stroke all the way in, and loaded by its wait
    (`strokeLoad`): far off it is a dry drag with the bristles showing, and it fills in as the
    train gets closer. The load moves in steps so the mask is redrawn a handful of times, not on
    every tick. `arrivalMark` memoises them because templates ask on every render.
  - *Pencil hatching* (`pencilHatch`) is separate slanted lines of uneven spacing and pressure.
  - *Plaster and linen* (`surface-texture.ts`) are SVG noise the browser computes, seeded by the
    stop. Linen is two layers stretched hard in opposite directions, so threads thicken and thin
    as spun flax does. Both are low-alpha marks only (white on dark, black on light); keep them
    faint, since text sits on the linen.
  The stroke is painted in once when a row is first listed (`brushIn`); a refresh keeps the row,
  so it does not replay.
- **Nothing a rider needs sits at a row's right edge.** The two floating buttons cover it, which is
  why the clock time runs under the destination and not in a column of its own.
- **The design deliberately avoids stock patterns**, on the owner's instruction: no coloured edge
  bars, no letters or numbers in filled boxes, no coloured glows, no uppercase tracked labels, no
  dot separators or arrows in text, no em dashes in wording, and not one rounded card per item.
  Keep new arrivals UI to that.
- **The picture is always up.** It used to appear only when the next arrival was a few minutes
  off, which moved the arrivals every time it came or went. It now hangs for as long as the stop is
  open and never moves or covers anything; that is what keeps it out of the way. `hungSize` gives
  every work the same area at its own proportions, capped so an extreme shape cannot crowd the
  stop's name, and the work's `lqip` (a few-pixel GIF data URI that ships in the catalog) fills the
  frame until the image loads.
- **`.stop-header` is a grid**: the picture in the first column, the lettering in the second, then
  `.stop-foot` (the work's title and maker, and the train's chips), then the alerts banner, which
  must stay the last child. The heading comes before the picture in the DOM and the grid puts the
  picture on the left, where a label would sit beside it. With no work the picture's host is
  `display: none` and the name takes the full width. The header is not `overflow: hidden` because
  Capsule and Counter open panels that hang below it.
- **The gallery view hangs the work in a 3D frame** (`gallery-frame.component`, owner's pick from
  a page of prototypes, December 2026): the hung picture's black moulding and white mat with depth,
  swaying 10 degrees each way over 9 seconds, and turned further by a drag. It is CSS alone (a
  three.js version cost about 136 KB gzipped and was not picked), exists only while the dialog is
  open, holds still under `prefers-reduced-motion`, and adds its drag listeners by hand so a pointer
  move never runs change detection. It stays black and white in both themes. `galleryFrame` in
  `services/art/art-frame.ts` sizes it: moulding and mat are shares of the picture's long side, so
  the picture is about 89% of the frame's width on a phone.
- **The gallery view never closes itself.** It is a native `<dialog>` with the next arrival pinned
  at its top, so a rider who chose to look keeps the countdown in view. The large image is only in
  the DOM while it is open.
- **Both images need `referrerpolicy="no-referrer"` and `crossorigin="anonymous"`.** The museum's
  image server answers 403 to any request with a localhost Referer, so without the first nothing
  loads under `ng serve`; it also keeps the museum from learning which stop was open. The second
  makes the request a CORS one, which the `art-images` data group in `ngsw-config.json` can cache;
  an opaque response it cannot.
- **The museum's servers also refuse some embedded browsers by user agent** (an Electron shell gets
  a 403 with no CORS headers, which the console reports as a CORS failure). If images fail in a
  preview pane but the picture and gallery otherwise work, try a phone user agent or a real browser
  before changing code.
- **Image widths are 200, 400 and 843** (`ArtImageWidth`), sizes the museum keeps cached. The hung
  picture offers 200 and 400 through `srcset`, since it is about 100 px wide on a dense screen; the
  gallery view uses 843. Other widths work but are rendered on demand.
- **Under the browser's data-saver flag the picture shows the placeholder only** and asks the museum
  for nothing until the gallery is opened (`ArtService.saveData`).
- The global `input, button` rule forces a 56 px full-width box; `art-plate.component.css` resets
  it for the picture and the gallery's close button.

### Stop Prediction (on-device)

`src/app/services/prediction/` collects the data for predicting which stop a user will open after
being away for a few hours, and ships a heuristic ranker over it. Nothing is transmitted — the log
lives in IndexedDB (`cta-prediction`) and leaves the device only via Settings → Export Data.

The governing rule is **log raw observations, derive features at read time**. `StopViewEvent` stores
`ts`, `tzOffsetMin` and the raw inter-session gap; it never stores an encoding or an `isColdStart`
flag. All feature engineering lives in `features.ts`, so changing it applies retroactively to
history already collected and needs no migration.

| File | Role |
|---|---|
| `stop-view-event.ts` | Event and impression schemas, `SCHEMA_VERSION`, the namespaced `StopKey` |
| `event-log.store.ts` | IndexedDB wrapper, retention pruning, JSON export |
| `stop-view-tracker.service.ts` | The single write path, hooked to router `NavigationEnd` |
| `session-state.ts` | Session id, sequence, and the two distinct gap thresholds (plain, testable) |
| `session.service.ts` | Thin Angular wrapper around `SessionState` |
| `safe-storage.ts` | `localStorage` that swallows quota and security errors |
| `location.service.ts` | Opt-in coarse geolocation (3 dp), never awaited on the write path |
| `features.ts` | Cyclic time encoding, context and per-candidate features |
| `candidates.ts` | Candidate set and offline training-example extraction |
| `baseline-scorer.ts` | Hand-weighted heuristic — the baseline any model must beat |
| `auto-open.ts` | Suggestion modes, and the auto-open and "did you mean" decisions over a ranking |
| `predictor.service.ts` | Ranking, shadow impressions, auto-open, "did you mean", accuracy readout |

Things to know before changing any of it:

- **Time features must use the stored `tzOffsetMin`**, not the device's current offset, or a DST
  change silently rotates months of history. Any "same time of day" comparison must use
  `circularDistance`, not a plain difference.
- **Time-of-day uses three harmonics**, not one. A single `(cos, sin)` pair is one sinusoid per day
  and cannot represent the AM/PM rush bimodality that dominates transit use.
- **`entry` keeps the training labels honest.** Four values mark views the *app* produced rather
  than the user: `'suggestion'` (the model's own guess, a feedback loop if trained on), `'auto'` (the
  same, opened without even a tap), `'restored'`
  (`AppComponent`'s `LS_SAVED_ROUTE` auto-navigation) and `'reload'` (the document was reloaded onto
  a stop page — iOS discards a backgrounded PWA and reloads the URL it was on). `isUserDriven()` in
  `candidates.ts` is the single source of truth for that set. Any new code path that navigates to a
  stop programmatically must pass an `entry` in navigation state.
- **`seqInSession === 0` is not "the stop the user chose".** Seq 0 is frequently the app's own
  restore or reload. `extractTrainingExamples` derives the real choice by skipping leading
  app-driven views and taking the session's first user-driven one — filtering on seq 0 *and*
  excluding app-driven entries would discard the whole session, which is the dominant PWA launch
  path. The same distinction exists at runtime: `SessionState` counts `userSeq` alongside `seq`, and
  `hasViewedStop()` — the gate that hides the suggestion once the user has chosen — reads `userSeq`.
  `takeSeq(userDriven)` is how the tracker keeps them apart.
- **The suggestion chip has to be on the screen the user actually launches into.** It renders in
  `RoutesComponent` *and* `FavoritesComponent`. Whichever mounts first triggers the single ranking;
  `PredictorService.hasPredicted` makes the second a no-op. A launch restores `LS_SAVED_ROUTE`, so
  for anyone whose last page was Favorites the Routes screen is never seen — mounting the chip only
  there meant the feature could not fire at all, which is how it shipped and why nobody saw it.
- **Settings → "When You're Back" picks the chip or auto-open** (`predict-suggestion-mode`). In
  auto mode a cold launch at `/` holds the `LS_SAVED_ROUTE` restore for up to 500 ms while the
  ranking runs, and opens the top stop instead when `pickAutoOpen` agrees. That bar is stricter
  than the chip's: a floor above `MIN_CONFIDENT_SCORE` (`MIN_AUTO_OPEN_SCORE`, 1.2) and a **lead
  over the runner-up** (`AUTO_OPEN_MARGIN`, 0.2), because a true coin flip is where the chip, which
  can show both, does better. Both were lowered (from 1.5 and 0.4) to open more often, accepting
  that a modest lead is sometimes wrong; `real-world-log.spec.ts` pins what that costs.
  When it declines, the chip is shown instead. `armAutoOpen` / `claimAutoOpen` / `disarmAutoOpen`
  agree on a single winner between the ranking and the timeout, so a slow ranking can never redirect
  a launch that has already restored, and the chip is held back while armed so it cannot flash up on
  the screen being left. The launch ranking is one memoized promise, since AppComponent and both chip
  mounts all need the same answer.
- **An auto-open never resolves its own impression.** Resolving it with the view it caused would
  score every auto-open as a hit. It stays open for the stop the user moves to next, and the Settings
  readout counts those as "switched away". Records carry `action` (`chip` / `auto` / `did-you-mean`)
  and the chip's top-1 figure is computed over chip records only.
- **"Did you mean…?" has its own toggle** (`predict-did-you-mean`, default on) and works in either
  mode. It judges only the **first stop view of a cold-start session**, whatever that view was, so
  browsing afterwards never triggers it; an `auto` or `suggestion` view spends the check without
  asking. The spent session id is persisted (`predict-did-you-mean-session`) because iOS reloads a
  discarded PWA mid-session. `didYouMean()` asks only when the stop on screen has a low time-of-day
  affinity *and* the top pick is a real time-of-day routine (`ROUTINE_TIME_AFFINITY`), and never
  about a stop with no history — without those two conditions the real-world replay questioned two
  deliberate launches. Views from the current session are excluded from the ranking, or the view
  being judged would count as evidence that the stop is viewed at this time.
- **The auto-open and "did you mean" thresholds are pinned by the replay** in
  `real-world-log.spec.ts`. A weight or feature change that moves which launches auto-open, or makes
  "did you mean" fire on that mistake-free log, fails there first.
- **Every gate is a silent early return, so name them.** `PredictorService.suppressionReason` records
  which one fired and Settings renders it in words. Diagnosing "I have never seen a suggestion"
  without that required exporting the log and replaying it offline. `gateReason()` is shared by the
  live path and `explain()` so the readout cannot drift from what actually runs.
- **`MIN_CONFIDENT_SCORE` and the distance term are calibrated as a pair.** `distanceRank` is scored
  relative to the neutral rank of 0.5, so an unknown distance — the default, since location is
  opt-in — contributes nothing. The threshold absorbs the offset that centering removed, which keeps
  the effective bar exactly where it was. Change one and the other has to move with it.
- **Telemetry must never throw.** Everything touching `localStorage` goes through `safe-storage.ts`;
  `EventLogStore` tolerates a null database throughout. A quota error must not stop a navigation or
  take down `LS_SAVED_ROUTE` restore.
- **Location never prompts on the write path.** `LocationService.current()` checks
  `navigator.permissions` and returns early unless already granted — the stored opt-in flag alone is
  not enough, since permission can be reset to "ask" long after the user enabled it.
- **Affinity features are smoothed.** `timeAffinity`/`dowAffinity` are ratios, and a ratio over one
  observation is 1.0; they are smoothed toward the base rate so a single glance cannot outrank a
  real routine.
- **Stop coordinates are denormalized onto each event** because Settings → Clear Cache wipes the
  `busroutestops?...` and `traindata` entries they come from.
- **New persisted keys must be added to `PRESERVED_KEYS`** in `settings.component.ts`, or
  `clearCache()` will wipe them.
- **No ML library is used, deliberately.** With a few hundred per-user examples over ~24 features
  and ~20 candidates, a linear model is the right size; TensorFlow.js would cost more gzipped than
  the app's entire initial bundle. The next step is a per-user online linear model (LinUCB or
  logistic regression) in plain TypeScript at the `baseline-scorer.ts` seam.

### The arrivals log (`workers/arrivals-log/`)

Every minute this Worker asks the API proxy (service binding) for the arrivals at the stops it watches
and saves one row per bus or train per stop: what CTA said at about 20, 15, 10, 5 and 2 minutes out, and
when it came. It is a record of the past for grading predictions, not a cache: nothing it saves may be
shown to a rider as live data. Things to know:
- **CTA never says "arrived"**, so `src/tracker.ts` (no I/O, unit-tested) infers it: a vehicle that drops
  off a stop's list once its time has come arrived; one that drops off earlier `vanished`. A single
  answer without it proves nothing, and after three blind minutes it is dropped, never guessed.
- **An error is not an empty stop.** `src/cta.ts` returns null for a refused key, a spent daily limit or
  a failed call. Reading one as "nothing listed" would mark every vehicle on its way as arrived.
- What it watches comes from `wrangler.toml` (`TRAIN_LINES`, `BUS_ROUTES`) and CTA's own station lists and
  patterns, rebuilt once a day, plus single bus stops from the `BUS_STOPS` secret. No stop is written down
  in the repo (it is public, and they may be somebody's own), and nothing about riders is saved.
- It has little time a minute (10 ms of CPU on Cloudflare's free plan), and most of it goes to the trains.
- `visits` is keyed by stop, then time: name the stops in a query, or it reads every row.
- The run's state (vehicles on their way) and its visits are saved in one D1 batch, so a failed write
  never loses or doubles a visit.

### Testing

`npm test` runs Vitest (`vitest run`) over `src/app/**/*.spec.ts`. Scoped deliberately to the
dependency-free logic — `services/prediction/`, `services/changelog/`, `services/live-feed/live-feed.ts` and `stop-batch.ts`, `services/app-update/`, `services/destination-search.ts`, `services/stop-order.ts`, `services/line-sequence.ts`, `services/bus-destination.ts`, `stacked-headway/stacked-headway.ts`, `services/bus-change.ts`, `services/eta-swing.ts`, `services/bus-detours.ts`, `services/bus-schedule.ts`, `services/timetable.ts`, `services/bus-follow-fallback.ts`, `services/follow-number.ts`, `services/stop-list-notes.ts`, `services/line-status.ts`, `services/trip/`, `services/ambient/`, `services/weather/`, `services/alerts/`, `services/art/`, `services/texture/`, `services/arrivals-layout.ts`,
`train-arrivals/train-arrival-groups.ts`, `train-arrivals/arrival-visuals.ts`,
`train-arrivals/destination-eta.ts`, `holiday-train/holiday-train.ts`,
`holiday-train/holiday-schedule.ts` and
`train-arrivals/led-matrix.ts`. Those modules import nothing from Angular, so the runner
needs no TestBed, no jsdom and no Angular Vite plugin. `art-picker.spec.ts` also reads the shipped
`assets/art/catalog.json`, so a bad catalog run fails the suite, and `gallery-contrast.spec.ts`
reads the arrivals stylesheet and `styles.css`, so a colour that breaks contrast fails it too. Typecheck specs with
`npx tsc -p tsconfig.spec.json --noEmit`; `tsconfig.app.json` does not include them, so they never
reach the bundle.

Each Worker has its own suite: `cd workers/<name> && npm test`. Its handler takes the upstream
`fetch` as a parameter, so the tests run on plain Node with no Workers runtime. The arrivals log's also
run its real schema and SQL on Node's own SQLite.

There are no component or integration tests, apart from the request count (`npm run
requests:count`, see "The live feed"), which also checks that the screens it builds show arrivals. Anything involving the router, IndexedDB or
geolocation is verified by driving a real browser instead.

### Backend Patterns
- **API proxy**: Bus and train calls go to the Worker in `workers/api-proxy/` (`environment.ctaBaseURL`), which keeps the CTA keys as secrets and caches nothing except detours (five minutes in Cloudflare's cache). The same routes in `node/` are the older v2 proxy and no longer used by the app.
- **Native fetch**: Uses Node.js built-in `fetch()` for HTTP requests (no external HTTP client library).
- **Static file serving**: Express serves the compiled Angular app from the `public/` directory.
- **SPA fallback**: Unmatched GET routes fall through to `index.html` for Angular's client-side routing.

## API Endpoints

Bus and train are served by `workers/api-proxy/` (`environment.ctaBaseURL`); favorites by `node/` (`environment.baseURL`).

### Bus
- `GET /busroutes` — All CTA bus routes
- `GET /busroutedirections?route={id}` — Directions for a route, each `{ id, name }` (v3); `BusService` also accepts v2's `{ dir }` from older localStorage
- `GET /busroutestops?route={id}&direction={id}` — Stops for a route/direction (the direction's v3 id)
- `GET /busstoparrivals?stopId={ids}` — Real-time arrival predictions for a stop, or up to ten (comma list) for the follow fallback
- `GET /buspatterns?route={id}` — The route's stop patterns in route order (v3 `getpatterns`); the app keeps them for a day
- `GET /busfollow?vehicleId={id}` — Track a specific bus
- `GET /busschedule?stopId={id}&limit={1-10}` — The stop's next scheduled departures (`{ known, departures: [{ rt, rtdir, des, at }] }`), passed through from the Firebase `getBusSchedule` function; asked only when nothing is live
- `GET /busdetours?route={id}&direction={id}` — Bus Tracker v3 detours (both optional; `direction` needs `route`), unwrapped to `{ dtrs }`; Cloudflare caches CTA's answer for five minutes

### Train
- `GET /trainstoparrivals?stopId={id}` — Real-time train arrivals
- `GET /trainfollow?vehicleId={id}` — Track a specific train
- `GET /trainpositions?lines={ids}` — Every train on up to eight lines (`ttpositions`)
- `GET /traindata` — Stations and lines (passed through from a Cloud Run function)

### GTFS Realtime (beta)
- `GET /gtfsrt?feed={trips|vehicles|alerts}&routes={ids}` — One of CTA's GTFS Realtime feeds, decoded from protobuf to JSON by `workers/api-proxy/src/gtfs-rt.ts` and narrowed to up to ten route ids (empty for all). Uses `CTA_GTFS_KEY`, else tries the Train then Bus Tracker key; answers 503 `{ needsKey: true }` when CTA refuses them all

### Timetable
- `GET /timetable?kind={stop|late|along|ride}&route={ids}&stop=&from=&to=&departs=&after=&limit=&trips=&ats=` — CTA's scheduled service, passed through from the Firebase `getTimetable` function with no caching (see "CTA's timetable")

### Alerts (Cloudflare Worker, `environment.alertsBaseURL`)
- `GET /alerts?routeid={ids}` — Active alerts for train lines / bus routes (comma list)
- `GET /alerts?stationid={mapid}` — Active alerts for a train station
- `GET /alerts` — Every active alert

### Weather (National Weather Service, `api.weather.gov`)
- `GET /stations/{KMDW|KORD}/observations/latest` — The station's newest reading; free, no key, asked straight from the browser

### Favorites
- `POST /savefavorites` — Save favorites (body: `{ id: phone, favorites: [...] }`)
- `POST /myfavorites` — Retrieve favorites (body: `{ id: phone }`)

## Building

```bash
# Install frontend dependencies
cd cta-tracker && npm install

# Development server
npm start

# Production build
npm run build

# Build and copy to backend
cd .. && ./build_and_move.sh
```

## Running the Backend

```bash
cd node && npm install && npm start
```

The server runs on port 8080 by default (configurable via `PORT` environment variable).

## Environment Configuration

- `cta-tracker/src/environments/environment.ts` — Development (points to `http://localhost:8080`)
- `cta-tracker/src/environments/environment.prod.ts` — Production (empty baseURL, same-origin)
