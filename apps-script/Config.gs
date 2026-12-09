/**
 * FAMILY DASHBOARD: Einstellungen
 * =========================================================================
 * Einzige Datei, die man anpassen muss. Schlüssel (z. B. TANKERKOENIG_KEY)
 * gehören NICHT hierher, sondern in Projekteinstellungen > Skripteigenschaften.
 * Was leer oder ausgeschaltet ist, erscheint einfach nicht auf dem Board.
 */

// Personen auf dem Board. "owner" = das Google-Konto, in dem dieses Skript läuft.
// Eine Person ohne Namen ('') wird in der Legende nicht angezeigt.
// Symbole: king, queen, cat, car, candle (Haus), sun, moon, fuel, bin, frost, dinner.
// Kinder ohne eigenen Kalender: inFamily: true → ihre Termine stehen im Familienkalender
// mit dem Namen vorne im Titel, z. B. "Paul: Kinderarzt". Symbol 'emoji:…' zeigt ein Emoji.
// Nicht gebraucht? Zeile löschen.
var PEOPLE = {
  owner:    { name: 'Max',   color: '#2E7D4F', tint: '#DCEBDF', icon: 'king' },
  commuter: { name: 'Erika', color: '#B03A6F', tint: '#F3DDE7', icon: 'queen' },
  kind1:    { name: 'Paul',  color: '#2F6FB3', tint: '#DCE8F5', icon: 'emoji:👦', inFamily: true },
  kind2:    { name: 'Lena',  color: '#C9702B', tint: '#F8E6D2', icon: 'emoji:👧', inFamily: true },
  family:   { name: 'Familie', color: '#7A5C12', tint: '#EFE4C6', icon: 'candle' }
};

var CONFIG = {
  TIMEZONE: 'Europe/Berlin',

  // Bereiche ein- (true) oder ausschalten (false).
  MODULES: {
    commute: false,  // Fahrzeit zur Arbeit
    bins: false,     // Müllabfuhr
    f1: false,       // Formel 1
    bus: false,      // Bus (nur Großbritannien)
    fuel: true,      // günstigster Sprit (Tankerkönig)
    notices: true,   // Notizen (Todoist oder Google Tasks)
    dinners: true,   // Abendessen der Woche (Todoist)
    todo: true       // To-Do-Liste (Google Tasks; vorher im Editor setupTodo ausführen)
  },

  // ---- Ruhezeit (Nachtmodus). Lässt sich auch am Board ändern: auf die Uhr tippen.
  NIGHT_FROM: '00:30',
  NIGHT_TO: '05:00',

  // ---- Eigenes Hintergrundfoto (optional): öffentliche Bild-Adresse, dann am Board
  // unter Einstellungen „Eigenes Foto“ wählen. Leer lassen, wenn nicht gebraucht.
  BG_PHOTO: '',

  // ---- Erinnerungen: Termine ohne eigene Erinnerung bekommen diese Vorlaufzeit
  // in Minuten (Gong am Board). null = keine Standard-Erinnerung.
  REMINDER_DEFAULT_MIN: 30,
  // Eigener Richtwert je Person (Minuten), z. B. { commuter: 15, family: 60 }.
  // Gilt, wenn Google für deren Termine nichts liefert. Leer = REMINDER_DEFAULT_MIN.
  REMINDER_BY_PERSON: {},

  // ---- To-Do-Liste: Name der Liste in Google Tasks (wird bei Bedarf angelegt).
  TODO_LIST: 'To-Do',
  // Müll automatisch als To-Do (immer am Tag vor der Abholung, braucht bins und todo).
  // Zeile löschen = diese Art nicht. BIN_TODO: {} schaltet es ganz ab.
  BIN_TODO: {
    grau: 'Schwarze Tonne rausstellen',
    gruen: 'Grüne Tonne rausstellen',
    gelb: 'Gelben Sack rausstellen',
    sperr: 'Sperrmüll rausstellen',
    problem: 'Problemabfall zur Sammelstelle bringen'
  },
  // Gong + Hinweis am Board am Vortag der Abholung um diese Uhrzeit. '' = aus.
  BIN_REMIND_AT: '18:00',

  // ---- Kalender. Der Standardkalender dieses Google-Kontos ist immer dabei.
  COMMUTER_CALENDAR: '',   // E-Mail von Erikas Google-Kalender (für dich freigegeben)
  FAMILY_CALENDAR: '',     // E-Mail oder Name des Familienkalenders (für dich freigegeben)

  // ---- Wetter
  PLACES: [
    { name: 'MUSTERSTADT', lat: 48.7758, lon: 9.1829 }   // eigenen Ort eintragen (Breiten-/Längengrad)
  ],

  // ---- Arbeitsweg (ausgeschaltet; nur nötig, wenn commute: true)
  HOME: '',
  WORK: '',
  USUAL_ROADS: [],
  WORK_DAYS: [1, 2, 3, 4, 5],
  START_TIME: '07:00',
  FINISH_TIME: '16:00',
  BUFFER_MIN: 10,
  FROST_TEMP: 3,
  FROST_EXTRA_MIN: 5,
  MORNING_WATCH_FROM: '06:00',
  AFTERNOON_WATCH_FROM: '15:20',
  AFTERNOON_LAST_ALERT: '15:50',
  ALERT_DELAY_MIN: 10,
  ALERT_SAVING_MIN: 7,
  DAY_OFF_WORDS: ['urlaub', 'frei', 'krank', 'feiertag'],

  // ---- Müllabfuhr automatisch: Kalender-Link (iCal) der Abfallwirtschaft, z. B. von abfall.io.
  // So findest du ihn: auf der Seite deines Abfallkalenders Ort und Straße wählen, den Link
  // zum PDF-/Kalender-Export kopieren. Das Board lädt die Termine täglich selbst (type=ics).
  BIN_ICS_URL: '',

  // ---- Ersatz, falls kein Link: feste Termine aus dem Abfallkalender (grau = Restmüll, gruen = Papier,
  // gelb = Gelber Sack, sperr = Sperrmüll, bio = Biomüll). Hat Vorrang vor BIN_DAY/BIN_CYCLE.
  // Beispiel: BIN_DATES: { '2026-01-05': ['gelb'], '2026-01-08': ['grau'], '2026-01-12': ['gruen'] },
  BIN_DATES: {},

  // ---- Müllabfuhr nach Rhythmus (nur ohne BIN_DATES)
  BIN_DAY: 0,
  BIN_CYCLE: [],
  BIN_CYCLE_START: '2026-01-02',
  BIN_EVERY_WEEK: '',
  BIN_MOVES: {},

  // ---- Bus (ausgeschaltet)
  BUS_STOP_ATCO: '',
  BUS_STOP_NAME: '',
  BUS_LINE: '',
  BUS_HIDE_DESTINATION: '',

  // ---- Spritpreise (Tankerkönig). Sorten: 'e5', 'e10', 'diesel'
  FUEL_TYPE: 'e5',
  FUEL_LABEL: 'Super E5',
  FUEL_LAT: 48.7758,               // Suchmittelpunkt, z. B. der eigene Ort
  FUEL_LON: 9.1829,
  FUEL_RADIUS_KM: 10,
  FUEL_SHOW: 3,                    // 1 = nur die Tankstelle aus FUEL_ALWAYS_SHOW, groß angezeigt
  FUEL_ALWAYS_SHOW: []   // Tankerkönig-IDs von Tankstellen, die immer angezeigt werden sollen
};
