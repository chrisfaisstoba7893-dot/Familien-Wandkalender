# Optional modules

Each module turns itself on once its settings and keys are in place. Switch any of them off in `Config.gs` → `MODULES`. After changing code or settings, deploy a **New version** (Deploy → Manage deployments → ✏️ → Version: New version).

## Commute and leave-by time

**Config.gs:** `HOME`, `WORK`, `USUAL_ROADS`, `WORK_DAYS`, `START_TIME`, `FINISH_TIME`, `BUFFER_MIN`, frost settings.

- Shows live drive time during the morning and afternoon windows, using Google Maps traffic (built into Apps Script, no key).
- Leave-by = start time − drive time − `BUFFER_MIN`, plus `FROST_EXTRA_MIN` when the first weather place is at or below `FROST_TEMP` between 6 and 8am.
- `USUAL_ROADS`: roads the normal route takes (e.g. `['M4', 'A419']`). A route counts as "usual" if its directions mention all of them.
- An all-day event in the commuter's calendar containing a `DAY_OFF_WORDS` word (holiday, day off…) turns it off for that day.

## Route alerts

The commuter gets **one** push notification per commute, and only when the usual route is at least `ALERT_DELAY_MIN` slower than normal **and** another route is at least `ALERT_SAVING_MIN` quicker. Tapping it opens Google Maps with that route. `setup` creates a 5-minute background check that runs even when the board is off.

1. The commuter installs the free **ntfy** app and subscribes to a topic with a hard-to-guess name, e.g. `family-dash-7f3k2q`.
2. Make a free account at [ntfy.sh](https://ntfy.sh) → Account → **Access tokens** → create one.
   This matters: Google's servers are shared, and anonymous ntfy messages from them hit the daily limit (HTTP 429).
3. Script properties: `NTFY_TOPIC` = the topic, `NTFY_TOKEN` = the token.
4. Run **testCommuteAlert** to send a test.

**Email backup:** if ntfy fails, the alert is emailed to the address in `COMMUTER_CALENDAR`.

`AFTERNOON_LAST_ALERT` sets the latest time for an evening alert, which is useful if the commuter's phone loses data later on (e.g. a dashcam takes over the phone's connection).

## Next bus (UK)

Uses TransportAPI (“NextBuses powered by TransportAPI”). The free plan allows **30 requests a day**, so the board fetches a list of upcoming buses about every 45 minutes (6am–10:30pm) and steps through it itself.

1. Register at [developer.transportapi.com](https://developer.transportapi.com) (free plan) and copy your **app_id** and **app_key**.
2. Script properties: `TAPI_APP_ID`, `TAPI_APP_KEY`.
3. Find your stop on [bustimes.org](https://bustimes.org). The stop page URL ends in its ATCO code (e.g. `.../stops/4680SWA10759`).
4. Config.gs: `BUS_STOP_ATCO`, `BUS_STOP_NAME`, `BUS_LINE` (or `''` for all lines), `BUS_HIDE_DESTINATION` (optional).

Times say "live" when the operator sends real-time data, otherwise "timetable".

## Cheapest fuel (Germany, Tankerkönig)

Live prices from the German Markttransparenzstelle für Kraftstoffe (MTS-K), via the free **Tankerkönig** API. Every German station has to report its prices, so the data is complete and current.

1. Get a free API key at [onboarding.tankerkoenig.de](https://onboarding.tankerkoenig.de).
2. Script properties: `TANKERKOENIG_KEY` = your key.
3. Run **testFuel**: the log lists the 10 cheapest stations in the radius.

Config.gs: `FUEL_TYPE` (`e5` Super, `e10`, `diesel`), `FUEL_LABEL`, `FUEL_LAT` / `FUEL_LON` (search centre), `FUEL_RADIUS_KM` (max. 25), `FUEL_SHOW`, `FUEL_ALWAYS_SHOW` (station IDs that are always listed).

Only open stations are listed. Prices are refreshed at most every 15 minutes. The data is licensed CC BY 4.0, so the board shows “Tankerkönig” as the source.

## Notes and dinners

From **Todoist** (free), so everyone can add from their own phone.

1. In Todoist, create a project called **Notices** and one called **Dinners**. Share both with your household.
2. Todoist → Settings → Integrations → **Developer** → copy the API token into Script property `TODOIST_TOKEN`.
3. **Notes:** any task in Notices shows on the board (up to 6). Tick it off to remove it.
4. **Dinners:** add each meal as a task **due on the day** it's for ("Spag bol", due Monday). Tonight's dinner shows until 9pm, and the rest appear in the week view.

Without a Todoist token, notes come from a Google Tasks list called **Notices** in the owner's account instead (Google Tasks lists can't be shared).

## Bins

No accounts needed. Set `BIN_DAY`, the bins that take turns (`BIN_CYCLE`), a date when the first of them went out (`BIN_CYCLE_START`), and anything collected weekly (`BIN_EVERY_WEEK`). For bank-holiday changes add `BIN_MOVES: { '2026-12-25': '2026-12-27' }`.

The board says "bins out tonight" from 5pm the evening before, and shows them on the morning of collection.

## F1 countdown

No setup. Uses the free Jolpica F1 API. Turn it off with `MODULES.f1: false`.
