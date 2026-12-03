# CTA Tracker

A real-time Chicago Transit Authority (CTA) bus and train tracker. The application allows users to browse transit routes, view stops, check real-time vehicle arrival predictions, and manage favorite stops. It is built as a Progressive Web App (PWA) for mobile-first offline-capable usage.

## Architecture

The project is split into two parts:

- **Frontend** (`cta-tracker/`): An Angular single-page application
- **Backend** (`node/`): A Node.js Express API server that proxies CTA public APIs and manages favorites persistence
- **Alerts proxy** (`workers/alerts-proxy/`): A Cloudflare Worker in front of the CTA Customer Alerts API, which sends no CORS headers
- **Device proxy** (`workers/device-proxy/`): A Cloudflare Worker that serves compact train arrivals to the eLBus e-ink keychain (firmware lives in its own repo)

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
- Device proxy: Cloudflare Workers (`cta-device-proxy.danve4.workers.dev`), configured in `workers/device-proxy/wrangler.toml`; needs the `CTA_TRAIN_KEY` secret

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
│   │   │   ├── art-plate/        # The stop's artwork: a framed plate in the stop header and its gallery view
│   │   │   ├── arrivals-gallery.css # The gallery-wall look both arrivals screens share: wall, stop label, canvas sheets
│   │   │   ├── follow-vehicle/   # Individual vehicle tracking
│   │   │   ├── holiday-train/    # Live CTA Holiday Train (run #1225) and Holiday Bus (#4374), seasonal card
│   │   │   ├── routes/           # Route listing with search
│   │   │   ├── stops/            # Stop listing for a route/direction
│   │   │   ├── services/         # BusService, FavoritesService, AlertsService
│   │   │   │   ├── alerts/       # CTA alerts parsing, filtering and ordering (Angular-free)
│   │   │   │   ├── art/          # Art catalog reading, per-stop picking, tint and wait gating (Angular-free)
│   │   │   │   └── prediction/   # On-device stop-view log and suggestion ranking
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
│   │   └── art/                  # Its inputs: hand-curated place matches and struck artwork ids
│   ├── angular.json              # Angular CLI build config
│   ├── tsconfig.json             # TypeScript config
│   ├── tsconfig.app.json         # App-specific TS config
│   ├── package.json              # Frontend dependencies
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
│   ├── alerts-proxy/             # Cloudflare Worker: CORS + edge cache for CTA alerts (own package, tests)
│   └── device-proxy/             # Cloudflare Worker: compact train arrivals for the eLBus keychain (own package, tests)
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
- **Signals**: Components expose `signal()`/`computed()` state, with `toSignal`, `rxResource` and `httpResource` bridging async sources. `FavoritesService` is the one remaining Observable-based service.
- **providedIn root services**: Services use `@Injectable({ providedIn: 'root' })` for tree-shakable singletons.
- **Train arrivals layout**: The train arrivals screen has three layouts, picked in Settings and
  stored under `train-arrivals-layout`: a stacked list (the default), side-by-side direction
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
    differently (A-Z for the list, CTA's `trDr` for the side-by-side layouts, so a direction keeps
    the same side at every station on a line).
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
  - Shown in the list, Approach's list and Headway; the other column styles do not show it yet.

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

### Service Alerts

CTA's Customer Alerts API (`transitchicago.com/api/1.0/alerts.aspx`) needs no key but sends no CORS
headers, so the browser reaches it through the Worker in `workers/alerts-proxy/`, never through
`node/`. The app reads the Worker's URL from `environment.alertsBaseURL`. The Worker is a thin
passthrough: it whitelists `routeid` / `stationid`, adds CORS and a 30 s edge cache, and returns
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
  `httpResource`, and any failure or parse error yields an empty banner. They refresh on the same
  30 s tick as predictions.
- **Severity below `MINOR_SEVERITY` (20) folds behind a toggle** in the banner (elevators, stop
  relocations, stop notes). These are most of the active alerts, so listing them would bury real
  service problems.
- CTA's `FullDescription` is HTML. It is bound with `[innerHTML]` so Angular's sanitizer runs over
  it; never bypass that.
- CTA times have no offset (Chicago wall-clock) and are sometimes date-only. `parseCtaDate` builds
  them from parts, so a bare date is local midnight rather than UTC midnight.
- **The arrivals banner has six styles**, picked in Settings → Service Alerts and stored under
  `arrivals-alert-style` (default Ticker): Ticker, Card, Capsule, Margin Note, Counter and Toast.
  `ALERT_STYLES` in `services/alerts/alert-styles.ts` is what the picker offers; `alerts-banner`
  switches on it, so a style listed there but missing from the switch silently renders Ticker. Each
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
are styled as a gallery wall around it. The app never calls the museum's API: a script gathers the
works ahead of time into `src/assets/art/catalog.json`, and at runtime the app reads that file and
loads images. Settings → Art turns it off (`arrivals-art`, default on).

| File | Role |
|---|---|
| `scripts/build-art-catalog.mjs` | Builds the catalog and a review sheet; `npm run art:catalog`, never part of the build |
| `scripts/art/art-places.json` | Hand-curated place matches: station `mapid` or bus `stpid` to artwork id |
| `scripts/art/art-rejected.json` | Artwork ids struck in review; the script leaves them out |
| `services/art/art-catalog.ts` | Catalog types, `parseArtCatalog`, image and page URLs |
| `services/art/art-picker.ts` | Which work a stop shows today |
| `services/art/art-tint.ts` | The header wash and the bus screen's colour, both taken from the work |
| `services/art/art-moment.ts` | When the plate shows (scaled to the wait) and its wording |
| `services/art.service.ts` | Fetches the catalog once; the only Angular piece besides the plate |
| `art-plate/` | The plate in the stop header and its `<dialog>` gallery view |
| `arrivals-gallery.css` | The whole shared look (wall, stop label, arrival sheets), listed first in both arrivals components' `styleUrls` |

Things to know before changing any of it:

- **Art never blocks arrivals**, the same rule as alerts. The catalog comes through its own
  `httpResource`; a failed fetch or a malformed file makes every pick null, and the screens fall
  back to the plain line colour. `parseArtCatalog` drops bad works and every id that points at one.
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
  stylesheets hold only what is theirs (the train's header chips and direction caption, the bus's
  fallback colour). The stop header is a wall label, and each direction's arrivals are rows on one
  sheet of canvas, the soonest one larger. A row is an `.arrival-card` with `data-status`
  (`due` / `delayed` / `scheduled` / `live`).
- **The line's colour appears only as paint**: one brushstroke under the stop's name and one under
  each countdown, which stands free in ink. It is read from `--line`, set on each screen's host: the
  line's colour for a train, and for a bus the artwork's own colour through `artTint`, because
  buses have no line colour. `artTint` returns null for a grey (most of the Chicago pool is stone
  and ironwork) and the bus stylesheet's `:host { --line: var(--bus-badge) }` shows through.
  `--paint` is `--line` lifted on the dark theme and deepened on the light one, so Brown and Purple
  do not sink into a dark wall and Yellow does not vanish into paper.
- **Status is drawn, not boxed.** A scheduled run (timetable only, no live position) has its
  stroke broken into pencil hatching, a due one says "Due" and its stroke fades in and out, and
  delayed and scheduled each add an italic note. All of it stops under `prefers-reduced-motion`.
- **No texture is a file.** Grain is SVG turbulence in a data URI (`--grain`, white speckle on the
  dark theme and black on the light), the weave is two repeating gradients (`--weave`), and the
  brushstroke is a bar roughed up by an SVG displacement filter and used as a mask (`--brush`).
  The wall is a fixed `.gallery-wall` element at the top of each template.
- **The design deliberately avoids stock patterns**, on the owner's instruction: no coloured edge
  bars, no letters or numbers in filled boxes, no coloured glows, no uppercase tracked labels, no
  dot separators or arrows in text, no em dashes in wording, and not one rounded card per item.
  Keep new arrivals UI to that.
- **The header wash is the work's `lqip`**, a few-pixel GIF data URI that ships in the catalog, set
  as `--art-wash` and blurred in CSS, so it costs no request. `artWash` only ever returns an image
  data URI because the string goes straight into a style binding. The wash is a `z-index: -1`
  pseudo-element inside `isolation: isolate`; the header is not `overflow: hidden` because Capsule
  and Counter open panels that hang below it. Counter is inset 12 px to sit inside the label.
- **The plate is scaled to the wait** (`nextArtShowing`): it appears when the soonest arrival is at
  least `ART_SHOW_MINUTES` (4) away and leaves at `ART_HIDE_MINUTES` (2). The gap is deliberate, so a
  prediction wobbling around one threshold does not make it flicker; that is why the component
  keeps `showing` as state and not as a `computed`. With nothing listed it shows.
- **The plate sits inside `.stop-header`, before the alerts banner**, which must stay the last
  child. It opens by animating a grid row from `0fr` to `1fr`, since height cannot transition to
  auto, and is `inert` while closed.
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
  preview pane but the plate and gallery otherwise work, try a phone user agent or a real browser
  before changing code.
- **Image widths are 200 and 843** (`ArtImageWidth`), sizes the museum keeps cached. Other widths
  work but are rendered on demand.
- **Under the browser's data-saver flag the plate shows the placeholder only** and asks the museum
  for nothing until the gallery is opened (`ArtService.saveData`).
- The global `input, button` rule forces a 56 px full-width box; `art-plate.component.css` resets
  it for the plate and the gallery's close button.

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

### Testing

`npm test` runs Vitest (`vitest run`) over `src/app/**/*.spec.ts`. Scoped deliberately to the
dependency-free logic — `services/prediction/`, `services/alerts/`, `services/art/`, `services/arrivals-layout.ts`,
`train-arrivals/train-arrival-groups.ts`, `train-arrivals/arrival-visuals.ts`,
`train-arrivals/destination-eta.ts`, `holiday-train/holiday-train.ts`,
`holiday-train/holiday-schedule.ts` and
`train-arrivals/led-matrix.ts`. Those modules import nothing from Angular, so the runner
needs no TestBed, no jsdom and no Angular Vite plugin. `art-picker.spec.ts` also reads the shipped
`assets/art/catalog.json`, so a bad catalog run fails the suite. Typecheck specs with
`npx tsc -p tsconfig.spec.json --noEmit`; `tsconfig.app.json` does not include them, so they never
reach the bundle.

The Worker has its own suite: `cd workers/alerts-proxy && npm test`. Its handler takes the upstream
`fetch` as a parameter, so the tests run on plain Node with no Workers runtime.

There are no component or integration tests. Anything involving the router, IndexedDB or
geolocation is verified by driving a real browser instead.

### Backend Patterns
- **API proxy**: The backend proxies all requests to the CTA Bus Tracker API and CTA Train Tracker API, keeping API keys server-side.
- **Native fetch**: Uses Node.js built-in `fetch()` for HTTP requests (no external HTTP client library).
- **Static file serving**: Express serves the compiled Angular app from the `public/` directory.
- **SPA fallback**: Unmatched GET routes fall through to `index.html` for Angular's client-side routing.

## API Endpoints

### Bus
- `GET /busroutes` — All CTA bus routes
- `GET /busroutedirections?route={id}` — Directions for a route
- `GET /busroutestops?route={id}&direction={dir}` — Stops for a route/direction
- `GET /busstoparrivals?stopId={id}` — Real-time arrival predictions for a stop
- `GET /busfollow?vehicleId={id}` — Track a specific bus

### Train
- `GET /trainstoparrivals?stopId={id}` — Real-time train arrivals
- `GET /trainfollow?vehicleId={id}` — Track a specific train

### Alerts (Cloudflare Worker, `environment.alertsBaseURL`)
- `GET /alerts?routeid={ids}` — Active alerts for train lines / bus routes (comma list)
- `GET /alerts?stationid={mapid}` — Active alerts for a train station
- `GET /alerts` — Every active alert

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
