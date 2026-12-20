# CTA Widgets (iOS)

A small iPhone app whose job is a Home and Lock Screen widget of the next 'L' trains at a stop.

- **Picking the stop:** long-press the widget, tap **Edit Widget**, then **Stop**. The list shows
  your favorites first, then every station, with search. A station picked from the full list shows
  every line there; a favorite shows only its line. A new widget shows your first favorite.
- **Favorites:** kept in the app. Tap **+** to star a station's line, or import the train
  favorites you sync in the web app (Settings → Sync Favorites, the same 10 digit number).
- **Sizes:** small, medium and large on the Home Screen; rectangular and inline on the Lock Screen.
  The arrow in the corner asks CTA again now; otherwise iOS refreshes it a few times an hour and the
  minutes count down between.
- Tapping the widget opens that stop's arrivals in the app, with a link to the web app.

Data comes from the web app's Worker (`/trainstoparrivals`, `/traindata`) and favorites sync
(`/myfavorites`), so nothing new runs on a server. App and widget share favorites through the App
Group `group.dev.danielvega.ctawidgets`.

## Build

Open `CTAWidgets.xcodeproj` in Xcode 26, pick the **CTAWidgets** scheme and your iPhone, and Run.
It signs with the free Personal Team, like eLBus Bridge, so it needs reinstalling every 7 days.

Command line check, no signing:

```
xcodebuild -project ios/CTAWidgets.xcodeproj -scheme CTAWidgets \
  -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
```

Buses come next: the same widget with a second kind of stop.
