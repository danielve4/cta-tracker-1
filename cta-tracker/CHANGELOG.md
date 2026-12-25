# Changelog

Every change that ships bumps `version` in `package.json` and adds an entry at the top of this file,
in this format. Settings lists these entries under What's New, so write them for a rider: plain
sentences, no em dashes. See "Versions and the changelog" in AGENTS.md.

## 1.29.1 (2026-12-25)
- The app now runs on Angular 22.3, the newest version. Nothing should look or work differently, and its first download is a little smaller.

## 1.29.0 (2026-12-25)
- Settings no longer offers to save or sync your favorites with a phone number. Your favorites and trips stay on this phone as they are.

## 1.28.1 (2026-12-23)
- A crossed-out time at a stop now always belongs to the bus or train you are looking at. CTA gives a train the same run number on its later trips, so a train could show the time from its trip hours earlier crossed out the moment you opened the stop. Times left over from before this fix are cleared on their own.

## 1.28.0 (2026-12-23)
- The background now shows the weather outside, drawn the way old Japanese prints drew it: rain as fine slanted lines, snow as small dots, fog as flat bands, wind as long strokes. It leans the way the wind blows, with the lake on the right.
- The month's own pattern takes part. It bends with the wind, holds snow, runs in the rain and goes soft in fog. Clouds take the sun's light off the page, and once it feels like 23°F or less, frost grows in from the top corners.
- When the weather changes it moves in for up to four seconds, then stays still. With Reduce Motion on it is simply there.
- The weather comes from the National Weather Service station at Midway, or O'Hare when Midway has nothing recent. Stations usually report once an hour, so it can trail what you see out the window.
- Settings, under Look, has a Weather switch, with what the station last reported and when. Try Another Day has a new Sky menu to see the page in any weather.
- Each background pattern is now drawn once and reused, so the page takes less work to show than before.

## 1.27.0 (2026-12-16)
- Tapping the artwork at a stop now shows it in a 3D frame, the same thin black frame and white mat as the small picture beside the stop's name. It turns slowly from side to side so you can see its depth, and you can drag it to turn it further.
- With Reduce Motion on, the frame holds still at a slight angle.

## 1.26.1 (2026-12-14)
- A train shown from CTA's timetable, not tracked live, now keeps the line "Scheduled time, not live" once it is due or delayed, when the [ SCHEDULED ] tag gives way to ARRIVING or DELAYED. Screen readers say "scheduled" for it too.

## 1.26.0 (2026-12-14)
- Arrivals in the Stacked layout have a new look, with every bus or train laid out the same way and the next one just bigger. On the left: the minutes, the time it reaches your stop under them, then its status.
- Where it is headed is now the largest words on each arrival, and every arrival names it.
- With a destination picked, "At" your destination and the time it gets there sit under that, quieter than the time at your stop.
- When an arrival's time has moved since it was first shown, the first time is crossed out above the new one, in place of the "+4" mark.
- How far it runs behind schedule and any change from CTA, such as a short trip, now read as one line.
- The Δ column is gone. The strip at the top of each direction still shows the gaps between arrivals.

## 1.25.0 (2026-12-13)
- The app asks CTA for much less. Screens that show the same thing now share one answer: following a bus while your trip is on it, or a stop's arrivals while your trip waits there, asks CTA once instead of twice.
- Picking a destination on bus arrivals no longer costs a second request: the stop and the destination come in one answer, and the buses stay on screen while it loads.
- Every bus stop the app is watching is now asked for in one request of up to ten stops. A trip with two buses, and the arrivals screen at a stop on it, share one request every 30 seconds instead of three.
- Train stations work the same way, up to four in one request. A trip on the train and the arrivals screen at its station now share one request instead of two.
- Nothing is asked while the app is in the background. When you come back, everything on screen is brought up to date at once.
- Service alerts are checked every 90 seconds and bus detours every 5 minutes, as often as they can change, instead of every 30 seconds. Arrivals and following still refresh every 30 seconds.

## 1.24.0 (2026-12-11)
- A trip you have started now shows on every screen, in a bar just above the menu: where you are on it and the next time that matters, with its clock time beside the minutes (when your bus or train comes, when you get off, when you arrive). Tap it to go back to the trip, or tap the cross to end the trip, with a few seconds to undo.
- The bar keeps checking your bus or train every 30 seconds while you are on other screens, so the trip is where you left it when you go back.
- A trip now ends by itself 10 minutes after you reach your last stop.
- Favorites marks the trip you are on as under way, and Clear Cache no longer ends a trip under way.

## 1.23.0 (2026-12-11)
- Arrivals now point out a bus or train whose time at your stop has moved since the app first showed it. A "+4" beside its time means it is now due 4 minutes later than first shown, and "−3" means 3 minutes sooner. A line under the arrivals explains the number. It shows in the Stacked layout.
- Settings, under Arrivals, has a new Arrival Time Changes choice for how big a change gets marked: 2, 3 (the default), 5 or 10 minutes, or Off.

## 1.22.0 (2026-12-11)
- The "Every N min now" line under arrivals now reads CTA's timetable from now on, not from half an hour back, so as a rush ends it stops promising rush-hour trains. When the gaps are changing it gives a range, like "Every 6 to 12 min now".

## 1.21.0 (2026-12-10)
- On a trip, saying you are on a train or bus that has not reached your stop yet keeps you waiting at your stop, with its time there and your arrival, until it comes. It no longer shows the ride as under way from several stops back.
- On the last ride of a trip, the line under the arrival time that repeated the time you get off is gone. The arrival time and the stops left still show.

## 1.20.0 (2026-12-10)
- Stops and Stations lists can be put in route order or A to Z, and Reverse flips either one. Your choice is remembered and used on every route and line.
- Bus stops in route order follow the order the bus reaches them, not CTA's alphabetical list.
- Trips and the Holiday Train count stops along the right branch of the Green Line, once the line's stations list every branch and express stop.

## 1.19.0 (2026-12-10)
- Follow a bus or train by its number, from the new Follow by Number box on Routes. For a bus, type the four-digit number painted on it. For a train, type its run number, the three digits in a small window at the front of the first car.
- CTA only shares a train's run number, not the four-digit car numbers on the side of each car. If a number like that is typed, the app says so and where to find the run number instead.
- On a bus or train you are following, Destination picks a stop or station ahead. The screen then shows when it gets there, the clock time and how many stops come before it, and marks that row in the list.
- A bus is timed by CTA only about half an hour ahead, so a stop further along shows how many stops away it is until its time comes in. Once the bus or train has gone past the stop, the screen says so.

## 1.18.0 (2026-12-07)
- Trips: save a ride and the connection after it as one favorite, such as the 77 bus to Kimball and then the Blue Line to Monroe. Start one from Favorites with Plan a trip.
- In Favorites, trips are listed under their own heading, each with a small route line in its colours and what it rides under the name. Edit reorders and deletes trips the same way it does stops.
- Making a trip draws it as you go: pick a favorite stop and the line starts there, pick where you get off and it ends there, then Add a connection lists what is within a walk and the line carries on. A bus lists its stops in the order it reaches them.
- A trip's screen shows the whole trip as one line: each stop as a ring with its time, each ride in its route's colour, the walk as dots, and you on it. Above it, the arrival time.
- Tap a time to see the trip as if you take that bus or train, then I'm on the one you board. The trip follows that vehicle, so it shows how many stops are left and when you get off, without needing your location. Under the ride it says the stop the bus or train is heading to next.
- Before the bus or train you are taking reaches your stop, it sits on the line just before the stop with the stop it is heading to next and how many stops away it is. It stays put when the trip refreshes instead of blinking out and back.
- Each ride shows the stops it makes on the way as small marks on its line. When there are too many to fit, the first few and the last few are shown with an ellipsis between them, and you stay between the stop you last passed and the next one.
- For a bus or train that has not reached your stop yet, the button says I'll take the 9:10 instead. The trip keeps you waiting at the stop with that one picked and moves you onto the ride once it has come by. I'm on it and Not taking it are there if you get on early or change your mind. End trip is a full button at the top while a trip is under way, and deleting a trip is now done from Favorites.
- Pick a later bus or train and the trip says what it costs, such as the 10:03 PM getting you there 19 min later than the 9:44 PM, or at the same time when both make the same connection.
- While you wait, the minutes until it comes are shown large beside the stop, with the clock time under them. A short trip's line now fills the screen instead of leaving it empty below.
- The walk says how much time you will have to spare for the connection, or that it will be tight, and moves on to the next one when you would miss it. A train running from the timetable is never more than tight.
- A bus or train too far off for CTA to time it where you get off is still listed, and the connection is picked once it has a time there.
- A train that has not left its first station yet, or one going to the end of the line, is listed too when CTA times none where you get off, such as a Blue Line from O'Hare to Forest Park. The line's own order says it gets there; its time there shows once CTA gives one.
- The walk between the two stops is worked out from how far apart they are, and you can set your own with the minus and plus buttons.
- Each arrivals panel now says how often it runs and when the last bus or train leaves tonight, from CTA's timetable. Once service has stopped for the night it says when the first one comes instead.
- A bus running late says so, such as 6 min behind schedule, by comparing its live time with when CTA's timetable has it at your stop.
- The Stops screen shows how many minutes each stop is from the start of the route, and the Destination list shows how many minutes each stop is from yours.
- On a trip, a bus or train too far off for CTA to time it where you get off gets an about time from the timetable, so the connection after it can be planned sooner.
- Late at night a trip says when the last ride that still gets you where you get off leaves, and once it has gone, when the first one comes.
- Plan for later on a trip's screen works the whole trip out from CTA's timetable for a time you pick, so you can see when to leave tonight or tomorrow morning.
- A trip can have up to three rides, such as a bus, then a train, then another bus.
- Change trip on a trip's screen opens it again to change where any ride starts or ends, swap a connection for another, or add and remove one. Your own walk times stay where both ends are the same.
- New trip sits beside the Trips heading at the top of Favorites, so a long list of stops never hides it.
- When no bus or train you can make is tracked yet, a trip plans that ride on CTA's timetable instead of saying nothing can be made. It is marked Scheduled with its time, says it is not live yet, and the arrival reads Scheduled arrival. Live times take its place once CTA tracks one you can make.
- A trip's name has the artwork of the stop it ends at hung beside it, the same piece that stop's own screen shows today. Tap it to look at it large, with when you get there pinned at the top.

## 1.17.0 (2026-12-07)
- Settings is sorted into five groups: Arrivals, Look, Extras, Your Data and About. Each starts closed and opens with a tap on its name, so the whole page fits on one screen. Alert style now sits with the other arrivals choices, and the version, Force Refresh and What's New are together at the end.
- Settings descriptions are a line each now. The day and time preview for the background and the stop suggestion stats fold away until you tap them.
- Line Status no longer says it shows how full trains are, since CTA does not send that.

## 1.16.0 (2026-12-07)
- A train station's screen now wears the same background as the rest of the app, the month's pattern and the day's light, tinted in its line's colour: red at a Red Line stop, blue at a Blue Line stop.
- A bus stop's screen now wears the same background as the rest of the app: the month's colour and pattern, and the day's light. Its artwork still hangs beside the stop's name.

## 1.15.0 (2026-12-07)
- Every screen without its own wall now has a faint textured background whose colour comes from the month: shelf ice in January, river green in March, lake turquoise in June, rust in October, and so on. It moves a little closer to the next month every day, so it never jumps.
- Each month also has a faint pattern of its own, drawn from Chicago that month: cracked shelf ice in January, ripples on the river in March, prairie grass in August, fir sprigs in December. Next month's pattern fades in a little each day as this one fades out.
- On top of it, the sun crosses the screen through the day: warm morning light comes in from the right, the lake side, midday light is pale and from above, evening light comes from the left, and at night the background sits a shade darker.
- Settings has a new Background section with a switch for the months and one for the daylight, the year's colours with a marker for today, and sliders to try any day and time.

## 1.14.0 (2026-12-07)
- When no bus is being tracked to a stop yet, its arrivals now show the next buses from CTA's schedule instead of only "No arrival times". They are drawn in pencil, marked Scheduled, and replaced by live times as soon as a bus is tracked.
- A line above those times says plainly that they are CTA's schedule, not live tracking, and that a bus can still show up live before them.
- A scheduled bus more than an hour away shows its time and day, such as 6:14 AM Tomorrow, instead of a long minute count.

## 1.13.1 (2026-12-07)

- The installed app on iPhone looks as it did before 1.13.0 again, with the stop's wall all the way to the bottom of the screen instead of a flat band under the menu. Safari keeps the full-screen wall.

## 1.13.0 (2026-12-06)
- The app now fills the whole screen in iOS Safari and the installed app. A stop's wall runs behind the status bar and the toolbar instead of stopping short, and buttons stay clear of the notch and the home bar.

## 1.12.0 (2026-12-06)
- The installed app now checks for a new release every time you bring it back, and switches to it right away instead of after a few restarts.
- Settings has a Force Refresh button under App Version that loads the newest release from the server. Your favorites and settings are kept.

## 1.11.0 (2026-12-06)
- When CTA stops answering for a bus you follow, the follow screen now finds it in the arrivals at up to 10 stops along its route and lists those stops, with a note that says so and when CTA last heard from the bus.
- The follow screen keeps the route, direction and destination at the top even when CTA has nothing on the bus, and says so in plain words instead of showing CTA's error.

## 1.10.0 (2026-12-06)
- Arrival times are bigger and read in AM and PM. The first arrival's time sits large under its countdown.
- Later arrivals show their minutes and arrival time in larger type, with taller rows to fit.
- With a destination picked, the time each train or bus gets there is large too, on its own line under the destination's name.
- With a destination picked, its name and the time you get there line up on every arrival, and the length of the ride sits under the first arrival's time.
- The first arrival drops the T in front of its countdown and the LIVE tag, and the Δ heading now sits over its figures.

## 1.9.0 (2026-12-06)
- The bus stop list now marks stops a detour skips, crossed out with the date the detour ends, and stops a detour adds for a while.
- Stops that share a name, like the two Damen & Roosevelt stops, now show their stop number (the one on the sign) and which side each is on.

## 1.8.0 (2026-12-06)
- The first arrival takes less room: when it reaches your stop and how far it is sit under the countdown, and where it is headed and its status sit beside it.
- Later arrivals put their destination and notes beside the time instead of under it, so each row is shorter.
- A train or bus headed somewhere other than where that direction normally goes is underlined in the line's colour.
- The refresh and favorite buttons sit a little higher, clear of the navigation bar.

## 1.7.0 (2026-12-06)
- Bus detours now say which route and direction are detoured and list the stops the detour skips and any temporary stops it adds, read from CTA's stop list.
- When the stop you're viewing is skipped by a detour, the alert says so first and is marked as a major alert.

## 1.6.0 (2026-12-06)
- Bus stops now have a Destination chip too. Pick a stop further along the route and each bus shows when it gets there and how long the ride is, and the route that gets there is listed first. A favorite stop remembers its destination.
- The destination list is now searchable, for buses and trains. Type part of a name, like "clark div", to find a stop or station quickly.

## 1.5.1 (2026-12-06)
- Searching bus routes no longer makes the screen jump as results narrow. The search box moves to the top when you tap it, so results show above the keyboard.

## 1.5.0 (2026-12-06)
- The raw CTA API time no longer shows on arrivals. It stays on the follow screens, where Settings can still turn it off.

## 1.4.0 (2026-12-06)
- Stacked arrivals now use the Headway look for buses and trains: a big countdown with its clock time, a strip showing how far apart the next half hour of vehicles are, then the rest in a table. Directions sit one above the other; with a destination picked, the direction that gets there comes first.

## 1.3.0 (2026-12-06)
- Service alerts on arrivals now show as Counter by default: a count by the stop name, tap for details. A style you already picked in Settings stays.

## 1.2.0 (2026-12-06)
- Saved route, stop and station lists now update themselves once a day in the background, so new CTA routes and stops show up without clearing the cache.

## 1.1.0 (2026-12-06)
- Settings shows the app's real version, and What's New lists the changes in each release.

## 1.0.0 (2026-12-06)
- Everything before the changelog started: bus and train arrivals with follow screens, favorites
  with phone sync, stop suggestions, service alerts in six styles, three train layouts with six
  column styles, destination times, art at every stop, the Holiday Train and Bus, Bus Tracker v3
  changes and detours, and the Line Status page.
