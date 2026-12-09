# Interaktiver Kalender

Ein Familien-Wandkalender für ein altes iPad (oder Tablet): Uhr, Wetter, die Termine der ganzen Familie und die günstigsten Spritpreise auf einen Blick, mit Terminen, die man **direkt am Board eintragen, ändern und löschen** kann. Kostenlos, ohne eigenen Server, die Daten bleiben im eigenen Google-Konto.

Basiert auf dem englischen *Family Dashboard*, angepasst für Deutschland.

## Was es kann

- **Uhr, Datum und Wetter** (Open-Meteo), komplett auf Deutsch
- **Heute und die Woche** aus bis zu drei Google-Kalendern, jede Person mit eigener Farbe und eigenem Symbol (z. B. König, Dame, Haus)
- **Termine am Board bedienen:** ＋ oder auf einen Tag tippen für einen neuen Termin; auf einen Termin tippen zum Ändern oder Löschen. Freies Datum, Uhrzeit von–bis (auch über Mitternacht), ganztägig und mehrtägig. Serientermine bleiben Google Kalender vorbehalten.
- **Günstigster Sprit** (Super E5, E10 oder Diesel) über Tankerkönig / MTS-K; eine Lieblingstankstelle wird immer angezeigt. Antippen zeigt alle Tankstellen im Umkreis (10 km) mit Super, Bio-Benzin (E10) und Diesel (Super Plus gibt es bei der Markttransparenzstelle nicht)
- **Nachtmodus** (00:30–05:00) mit gedimmter Uhr und Mondphase
- **Notizen und Abendessen** der Woche aus Todoist (optional)
- **To-Do-Liste** am Board: eintragen, abhaken, ändern, löschen. Synchron mit Google Tasks am Handy (im Editor einmal `setupTodo` ausführen).
- **To-Do-Erinnerung:** beim Anlegen oder Ändern eines To-Dos optional „Erinnern“ (Heute, Morgen, Datum + Uhrzeit, Standard 16:00). Zur Zeit kommen Gong, Fenster mit „Erledigt“ und Ansage – nur wenn das To-Do noch offen ist.
- **Terminsuche** (Lupe neben dem +): alle Kalender, ein Jahr zurück und zwei voraus, Filter nach Person, Treffer antippen zum Ändern.
- **Kinder ohne eigenen Kalender:** in `PEOPLE` mit `inFamily: true` – ihre Termine stehen im Familienkalender als „Name: Termin“ und erscheinen am Board als eigene Person (z. B. mit Emoji).
- **Woche · Monat · Jahr:** Die Wochenkachel lässt sich auf Monat (Kalenderblatt mit Terminen und Mülltagen) und Jahr (12 Monate mit Punkten) umschalten; Tag antippen zeigt seine Termine. Nach 5 Minuten zurück zur Woche.
- **Erinnerungen** mit Gong (3×) und Ansage per Sprachausgabe, Zeit aus Google übernommen (sonst 30 Min). Mehrere gleichzeitig stehen in einem Fenster, jede mit eigenem Countdown und eigenem ✕.
- **Terminbeginn:** tiefer Gong und Ansage („Jetzt beginnt: …“); der laufende Termin blinkt rot in „Heute“.
- **Einstellungen am Board** (auf die Uhr tippen): Hintergrund mit passendem Farbschema und Schrift (Schwarzwald: Moos & Lora · Sterne: Pergament & Gold · Nachtblau: Mondlicht & Montserrat · Schwarz: Kontrast & Inter), Display abdunkeln (15 Sek bis 10 Min), Erinnerungston und Vorlesen an/aus, Stimme mit Probe (pro Gerät, Spaß-Stimmen werden übersprungen), Ruhezeit.
- **Zeitauswahl in der Android-App:** Zeigeruhr zum Drehen im Farbschema (Stunde, dann minutengenau die Minute) statt der alten Android-Drehräder.
- **Quer- und Hochformat:** passt sich automatisch an Tablet, Handy und PC an und dreht mit.
- **Schnell aktuell:** neue Termine aus Google erscheinen nach etwa einer Minute, Antippen lädt sofort.
- **Als App auf iPad/iPhone:** die Web-Version (`web/`, GitHub Pages) mit `?link=<eigener Board-Link>` in Safari öffnen → Teilen → *Zum Home-Bildschirm*. Startet im Vollbild mit eigenem Symbol.
- **Ohne Google-Rahmen:** `web/index.html` über GitHub Pages öffnen und den eigenen Board-Link einmal mit `?link=` anhängen (wird nur auf dem Gerät gespeichert).
- **Müllkalender** mit Symbolen, automatisch aktuell über einen iCal-Link (z. B. abfall.io, `BIN_ICS_URL`). **Am Tag vor der Abholung** kommt automatisch ein To-Do („Gelben Sack rausstellen“) und um 18:00 Uhr ein Gong mit Hinweis am Board. Wird das To-Do abgehakt (am Board oder in Google Tasks), verschwinden Hinweis und Gong für diese Sorte (`BIN_TODO`, `BIN_REMIND_AT`; Test: `testBins`, `testBinTodos`).

## Einrichtung in Kürze

1. Auf [script.google.com](https://script.google.com) ein Projekt anlegen und die Dateien aus [`apps-script/`](apps-script) übernehmen (`Code.gs`, `Config.gs`, `Index.html`, `appsscript.json`).
2. In `Config.gs` Namen, Symbole, Kalender (`COMMUTER_CALENDAR`, `FAMILY_CALENDAR`) und Ort anpassen. Fremde Kalender müssen für das eigene Konto mit **„Änderungen an Terminen vornehmen“** freigegeben sein.
3. Unter *Projekteinstellungen → Skripteigenschaften* `TANKERKOENIG_KEY` eintragen ([Key beantragen](https://creativecommons.tankerkoenig.de)).
4. `setup` ausführen, dann **Bereitstellen → Neue Bereitstellung → Web-App** (Ausführen als: Ich, Zugriff: Jeder).
5. Board-Link = Web-App-URL + `?k=` + Board-Key aus dem Log. Auf dem iPad in Safari öffnen, zum Home-Bildschirm hinzufügen, *Automatische Sperre: Nie* und *Geführter Zugriff* einschalten.

Bei jeder Code-Änderung: **Bereitstellungen verwalten → ✏️ → Neue Version**, sonst läuft die alte Fassung weiter.

---

*Original-Beschreibung (Englisch):*

## Family Dashboard

A free, always-on kitchen board for an old Android tablet. It shows what your household needs at a glance: calendars, the commute, bins, buses, fuel prices, notes and dinners. No subscriptions, no home server.

![Evening view](screenshots/evening.png)

| Morning with a route alert | Night mode |
|---|---|
| ![Route alert](screenshots/alert.png) | ![Night](screenshots/night.png) |

## What it shows

- **Clock, date and weather** for up to two places, with frost warnings
- **Today and the week ahead** from Google Calendar, colour-coded per person
- **Commute:** live drive time and a leave-by time (adds extra minutes when it's frosty)
- **Route alerts:** a push notification **only** when a crash or closure means a different route is quicker, with a one-tap Google Maps link. Morning and evening.
- **Bins:** "bins out tonight", worked out from your collection pattern, so it stays out of your calendars
- **Next bus** from your stop (UK)
- **Cheapest fuel** nearby (Super E5 by default), live from Tankerkönig / MTS-K (Germany)
- **Formula 1 countdown**
- **Notes and weekly dinners**, from a shared Todoist project, so both of you can add them from your phones
- **Night mode** (00:30–05:00): dimmed clock, moon phase, and a "bins / frost / tomorrow" line

Every section is optional. Anything you don't set up simply doesn't appear, so you can skip the UK-only parts.

## How it works

```
Tablet (Fully Kiosk Browser)
   └─ board page (web/index.html, on GitHub Pages or Netlify)
         └─ every 2 min asks for JSON ─► Google Apps Script (your account, free)
                                            ├─ Google Calendar, Maps (traffic), Tasks
                                            ├─ Open-Meteo (weather), Jolpica (F1)
                                            ├─ TransportAPI (bus), Todoist (notes, dinners)
                                            ├─ ntfy (push alerts)
                                            └─ Tankerkönig (fuel prices, Germany)
```

Everything runs on free tiers. Your keys stay in your own Apps Script **Script properties**, never in this repo.

## Quick start (about 15 minutes for the basics)

1. **Copy the script:** create a new project at [script.google.com](https://script.google.com) and add the four files from [`apps-script/`](apps-script).
2. **Edit `Config.gs`:** names, colours, weather places, bin day. Leave anything you don't want empty.
3. **Run `setup`**, then **Deploy → New deployment → Web app** (Execute as: Me, Who has access: Anyone).
4. **Host the page:** see [docs/setup.md](docs/setup.md#4-host-the-board-page).
5. **Set up the tablet:** see [docs/tablet.md](docs/tablet.md).

The full walkthrough is in [docs/setup.md](docs/setup.md). Optional extras (route alerts, bus, fuel, notes and dinners) are in [docs/modules.md](docs/modules.md).

## Make it yours

The look is a dark "enchanted library" theme: parchment panels, gold details and a starry night mode. You can change the colours, icons and artwork, with or without an AI image tool. See [docs/design.md](docs/design.md).

## Docs

- [Setup](docs/setup.md)
- [Tablet and kiosk](docs/tablet.md)
- [Optional modules](docs/modules.md)
- [Customising the design](docs/design.md)
- [Troubleshooting](docs/troubleshooting.md)

## Tested on

Lenovo Tab M10 HD (TB-X505F, Android 10) with Fully Kiosk Browser. Any tablet with an up-to-date Android System WebView should work.

## Licence

MIT. See [LICENSE](LICENSE).
