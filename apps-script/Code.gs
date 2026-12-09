/**
 * FAMILY DASHBOARD: Google Apps Script server
 * =========================================================================
 * Runs in your own Google account. Gathers everything the board shows and
 * hands it to the board page as JSON:
 *   calendars (up to three people), bins, weather + frost, a commuter's drive
 *   with route-change alerts, F1 countdown, next bus, cheapest fuel nearby,
 *   notes and weekly dinners.
 *
 * Your settings live in Config.gs. Secrets live in Project Settings >
 * Script properties, never in code. See docs/setup.md.
 */

// ---------------------------------------------------------------- web app
function doGet(e) {
  var key = prop_('BOARD_KEY');
  // Data-only mode, for the board page when it's hosted outside Google (board.html).
  if (e && e.parameter && e.parameter.api) {
    var out;
    try { out = getBoardData(e.parameter.k, e.parameter.fresh === '1'); } catch (err) { out = { error: String(err && err.message || err) }; }
    return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
  }
  if (!key || !e || !e.parameter || e.parameter.k !== key) {
    return HtmlService.createHtmlOutput('Not found');
  }
  var t = HtmlService.createTemplateFromFile('Index');
  t.boardKey = key;
  return t.evaluate()
    .setTitle('Familien Planer')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** Called by the page every couple of minutes. One failing feed never breaks the rest. */
function getBoardData(key, fresh) {
  if (key !== prop_('BOARD_KEY')) throw new Error('Not allowed');
  if (fresh) CacheService.getScriptCache().removeAll(['cal_v4', 'todo_v1']);   // Antippen am Board: Kalender & To-Do sofort neu   // Antippen am Board: Kalender & To-Do sofort neu
  var now = new Date();
  var out = { now: now.getTime(), people: PEOPLE, errors: {} };
  var on = function (m) { return !CONFIG.MODULES || CONFIG.MODULES[m] !== false; };
  out.show = CONFIG.MODULES || {};
  out.busStop = CONFIG.BUS_STOP_NAME || '';
  out.fuelLabel = CONFIG.FUEL_LABEL || 'Super E5';
  out.night = nightSettings_();
  out.theme = prop_('THEME') || 'original';
  out.soundOff = prop_('SOUND_OFF') === '1';
  out.speakOff = prop_('SPEAK_OFF') === '1';
  out.dimMin = Number(prop_('DIM_MIN') || 0);
  out.binRemindAt = CONFIG.BIN_REMIND_AT === undefined ? '18:00' : (CONFIG.BIN_REMIND_AT || '');
  out.binTodo = CONFIG.BIN_TODO === undefined ? BIN_TODO_DEFAULT : (CONFIG.BIN_TODO || {});
  out.bgPhoto = CONFIG.BG_PHOTO || '';
  section_(out, 'calendar', function () { return cached_('cal_v4', 25, getCalendar_); });
  section_(out, 'bins', function () { return on('bins') ? hideDoneBins_(getBins_(now), now) : null; });
  section_(out, 'weather', function () { return cached_('wx', 900, getWeather_); });
  section_(out, 'drive', function () { return on('commute') && CONFIG.WORK ? getDriveForBoard_(now) : null; });
  section_(out, 'f1', function () { return on('f1') ? cached_('f1', 21600, getF1_) : null; });
  section_(out, 'bus', function () { return on('bus') ? cached_('bus', 60, getBus_) : null; });
  section_(out, 'diesel', function () { return on('fuel') ? getFuel_() : null; });
  section_(out, 'notices', function () { return on('notices') ? cached_('notices', 300, getNotices_) : []; });
  section_(out, 'dinners', function () { return on('dinners') ? cached_('dinners', 600, getDinners_) : {}; });
  if (on('todo') && on('bins') && typeof Tasks !== 'undefined') { try { syncBinTodos_(now, false); } catch (e) { out.errors.binTodos = String(e); } }
  section_(out, 'todos', function () { return on('todo') && typeof Tasks !== 'undefined' ? cached_('todo_v1', 25, getTodos_) : null; });
  return out;
}

// ---------------------------------------------------------------- edit from the board
// ---------------------------------------------------------------- Kinder im Familienkalender
/** Personen ohne eigenen Kalender (PEOPLE[x].inFamily) – stehen im Familienkalender. */
function inFamily_(who) { return !!(PEOPLE[who] && PEOPLE[who].inFamily); }
/** Familienkalender-Termin: "Paul: Kinderarzt" → Person Paul, Titel "Kinderarzt". */
function tagKid_(o) {
  if (!o || o.who !== 'family') return o;
  Object.keys(PEOPLE).forEach(function (k) {
    var n = PEOPLE[k].name;
    if (o.who !== 'family' || !inFamily_(k) || !n) return;
    var m = new RegExp('^\\s*' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[:\\-–]\\s*', 'i').exec(o.title || '');
    if (m) { o.who = k; o.title = o.title.slice(m[0].length) || o.title; }
  });
  return o;
}
/** Titel, wie er im Kalender steht (Kinder bekommen ihren Namen davor). */
function calTitle_(who, title) { return inFamily_(who) ? PEOPLE[who].name + ': ' + title : title; }

/** The calendar behind 'owner' | 'commuter' | 'family' (Kinder → Familienkalender). */
function calFor_(who) {
  var cal = who === 'commuter' ? findCalendar_(CONFIG.COMMUTER_CALENDAR)
          : (who === 'family' || inFamily_(who)) ? findCalendar_(CONFIG.FAMILY_CALENDAR)
          : CalendarApp.getDefaultCalendar();
  if (!cal) throw new Error('Kalender nicht gefunden');
  return cal;
}

/**
 * Checks what the board sent. ev = { who, title, date: 'yyyy-MM-dd', time: 'HH:mm',
 * end: 'HH:mm' (at or before the start = next day), or allDay: true with
 * endDate: 'yyyy-MM-dd' (inclusive) }. Returns { title, allDay, start, end }
 * (for all-day events `end` is the day AFTER the last day).
 */
function parseEvent_(ev) {
  ev = ev || {};
  var title = String(ev.title || '').trim().slice(0, 120);
  if (!title) throw new Error('Bitte einen Titel eingeben');
  var day = function (str) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || ''));
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  };
  var hm = function (str) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(str || ''));
    return m ? (+m[1]) * 60 + (+m[2]) : null;
  };
  var d = day(ev.date);
  if (!d) throw new Error('Ungültiges Datum');
  if (ev.allDay || hm(ev.time) === null) {
    var last = day(ev.endDate) || d;
    if (last < d) throw new Error('Das Bis-Datum liegt vor dem Start');
    return { title: title, allDay: true, start: d, end: new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1) };
  }
  var s0 = hm(ev.time), e0 = hm(ev.end);
  var start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(s0 / 60), s0 % 60);
  var end = e0 === null ? new Date(start.getTime() + 3600e3)
          : new Date(d.getFullYear(), d.getMonth(), d.getDate() + (e0 <= s0 ? 1 : 0), Math.floor(e0 / 60), e0 % 60);
  return { title: title, allDay: false, start: start, end: end };
}

function createParsed_(cal, p) {
  if (!p.allDay) return cal.createEvent(p.title, p.start, p.end);
  if (p.end.getTime() - p.start.getTime() <= 864e5 + 3600e3) return cal.createAllDayEvent(p.title, p.start);
  return cal.createAllDayEvent(p.title, p.start, p.end);
}

function writeError_(err) {
  var msg = String(err && err.message || err);
  return new Error('Speichern nicht möglich (' + msg.slice(0, 120) + '). Hat dein Konto Schreibrechte für diesen Kalender?');
}

/** The event the board showed. ref = { who, id }. Repeating events are left to Google Calendar. */
function findEvent_(ref) {
  ref = ref || {};
  var ev = null;
  try { ev = calFor_(ref.who).getEventById(String(ref.id || '')); } catch (e) {}
  if (!ev) throw new Error('Termin nicht gefunden. Vielleicht wurde er inzwischen geändert.');
  if (ev.isRecurringEvent()) throw new Error('Serientermine bitte in Google Kalender ändern.');
  return ev;
}

function done_(key) {
  CacheService.getScriptCache().remove('cal_v4');
  CacheService.getScriptCache().put('range_ver', String(Date.now()), 21600);   // Monat/Jahr neu laden
  return getBoardData(key);
}

/** New event from the board. */
function addEvent(key, ev) {
  if (key !== prop_('BOARD_KEY')) throw new Error('Nicht erlaubt');
  var p = parseEvent_(ev), cal = calFor_(ev.who);
  p.title = calTitle_(ev.who, p.title);
  try { createParsed_(cal, p); } catch (err) { throw writeError_(err); }
  return done_(key);
}

/** Changes an event. Moving it to another person's calendar re-creates it there. */
function updateEvent(key, ref, ev) {
  if (key !== prop_('BOARD_KEY')) throw new Error('Nicht erlaubt');
  var p = parseEvent_(ev), old = findEvent_(ref);
  p.title = calTitle_(ev.who, p.title);
  var calKey = function (w) { return inFamily_(w) ? 'family' : w; };
  try {
    if (calKey(ev.who) !== calKey(ref.who)) {
      createParsed_(calFor_(ev.who), p);
      old.deleteEvent();
    } else {
      old.setTitle(p.title);
      if (!p.allDay) old.setTime(p.start, p.end);
      else if (p.end.getTime() - p.start.getTime() <= 864e5 + 3600e3) old.setAllDayDate(p.start);
      else old.setAllDayDates(p.start, p.end);
    }
  } catch (err) { throw writeError_(err); }
  return done_(key);
}

function deleteEvent(key, ref) {
  if (key !== prop_('BOARD_KEY')) throw new Error('Nicht erlaubt');
  var old = findEvent_(ref);
  try { old.deleteEvent(); } catch (err) { throw writeError_(err); }
  return done_(key);
}

/** Rest time (night mode), set on the board. Stored in Script properties. */
function nightSettings_() {
  return {
    from: prop_('NIGHT_FROM') || CONFIG.NIGHT_FROM || '00:30',
    to: prop_('NIGHT_TO') || CONFIG.NIGHT_TO || '05:00',
    off: prop_('NIGHT_OFF') === '1'
  };
}

function setNight(key, from, to, off, theme, soundOff, dimMin, speakOff) {
  if (key !== prop_('BOARD_KEY')) throw new Error('Nicht erlaubt');
  var dm = Math.round(Number(dimMin) * 100) / 100;     // Minuten, auch 0.25 (15 Sek) und 0.5 (30 Sek)
  if (dimMin !== undefined && dimMin !== null && dm >= 0 && dm <= 240) setProp_('DIM_MIN', String(dm));
  if (soundOff === true || soundOff === false) setProp_('SOUND_OFF', soundOff ? '1' : '0');
  if (speakOff === true || speakOff === false) setProp_('SPEAK_OFF', speakOff ? '1' : '0');
  if (theme && /^[a-z]{2,20}$/.test(theme)) setProp_('THEME', theme);
  var ok = function (t) { return /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(t || '')); };
  if (!off && (!ok(from) || !ok(to))) throw new Error('Bitte beide Uhrzeiten angeben');
  if (!off && from === to) throw new Error('Beginn und Ende dürfen nicht gleich sein');
  if (ok(from)) setProp_('NIGHT_FROM', from);
  if (ok(to)) setProp_('NIGHT_TO', to);
  setProp_('NIGHT_OFF', off ? '1' : '0');
  return getBoardData(key);
}

/** The same actions for the board page when it's hosted outside Google. */
function doPost(e) {
  var out;
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (body.action === 'update') out = updateEvent(body.k, body.ref, body.event);
    else if (body.action === 'delete') out = deleteEvent(body.k, body.ref);
    else if (body.fn && TODO_API[body.fn]) out = TODO_API[body.fn].apply(null, [body.k].concat(body.args || []));
    else if (body.action === 'night') out = setNight(body.k, body.from, body.to, body.off, body.theme, body.soundOff, body.dimMin, body.speakOff);
    else out = addEvent(body.k, body.event);
  } catch (err) { out = { error: String(err && err.message || err) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

// ---------------------------------------------------------------- to-do-liste (Google Tasks)
// Die Liste heißt CONFIG.TODO_LIST (Standard "To-Do") und ist mit der Google-Tasks-App
// und Google Kalender auf dem Handy synchron. Am Board: eintragen, abhaken, ändern, löschen.

/** Einmal im Editor ausführen: legt die Liste an (falls nötig) und erteilt die Berechtigung. */
function setupTodo() {
  Logger.log('To-Do-Liste: "' + todoList_().title + '" – in der Google-Tasks-App zu finden.');
  Logger.log('In Config.gs unter MODULES "todo: true" setzen, dann neue Version bereitstellen.');
}

function todoList_() {
  var name = CONFIG.TODO_LIST || 'To-Do', id = prop_('TODO_LIST_ID');
  if (id) { try { return Tasks.Tasklists.get(id); } catch (e) {} }
  var lists = Tasks.Tasklists.list({ maxResults: 100 }).items || [];
  var l = lists.filter(function (x) { return x.title.toLowerCase() === name.toLowerCase(); })[0];
  if (!l) l = Tasks.Tasklists.insert({ title: name });
  setProp_('TODO_LIST_ID', l.id);
  return l;
}

function getTodos_() {
  var id = todoList_().id, out = [], token;
  do {
    var res = Tasks.Tasks.list(id, { showCompleted: false, showHidden: false, maxResults: 100, pageToken: token });
    (res.items || []).forEach(function (t) {
      if (t.title && t.status !== 'completed') out.push({ id: t.id, title: t.title, due: t.due || '', pos: t.position || '', remind: remindOf_(t.notes) });
    });
    token = res.nextPageToken;
  } while (token);
  out.sort(function (a, b) { return a.pos < b.pos ? -1 : a.pos > b.pos ? 1 : 0; });
  return out.map(function (t) { return { id: t.id, title: t.title, due: t.due, remind: t.remind }; });
}

// ---------------------------------------------------------------- To-Do-Erinnerung
// Gespeichert in Google Tasks: Fälligkeitsdatum + Zeile "Erinnerung: 2026-12-07 16:00" in den Notizen.
// So sieht man sie auch in der Google-Tasks-App; das Board meldet sich zur Uhrzeit (Gong, Fenster, Ansage).
var REMIND_RX = /Erinnerung:\s*(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})/;
function remindOf_(notes) {
  var m = REMIND_RX.exec(notes || '');
  return m ? m[1] + ' ' + (m[2].length === 4 ? '0' + m[2] : m[2]) : '';
}
function cleanRemind_(r) {
  r = String(r == null ? '' : r).trim();
  if (!r) return '';
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(r)) throw new Error('Erinnerung ungültig');
  return r;
}
function notesWith_(notes, remind) {
  var rest = String(notes || '').split('\n').filter(function (l) { return !REMIND_RX.test(l); }).join('\n').trim();
  return remind ? ('Erinnerung: ' + remind + (rest ? '\n' + rest : '')) : rest;
}

function todoDone_(key) {
  CacheService.getScriptCache().removeAll(['todo_v1', 'bindone_v1']);
  return getBoardData(key);
}
function todoText_(t) {
  t = String(t == null ? '' : t).replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!t) throw new Error('Bitte etwas eintragen');
  return t;
}

function addTodo(key, title, remind) {
  if (key !== prop_('BOARD_KEY')) throw new Error('Nicht erlaubt');
  var r = cleanRemind_(remind), task = { title: todoText_(title) };
  if (r) { task.notes = notesWith_('', r); task.due = r.slice(0, 10) + 'T00:00:00.000Z'; }
  Tasks.Tasks.insert(task, todoList_().id);
  return todoDone_(key);
}
function checkTodo(key, id) {
  if (key !== prop_('BOARD_KEY')) throw new Error('Nicht erlaubt');
  Tasks.Tasks.patch({ status: 'completed' }, todoList_().id, String(id));
  return todoDone_(key);
}
function renameTodo(key, id, title, remind) {
  if (key !== prop_('BOARD_KEY')) throw new Error('Nicht erlaubt');
  var patch = { title: todoText_(title) };
  if (remind !== undefined && remind !== null) {          // Erinnerung setzen, ändern oder entfernen
    var r = cleanRemind_(remind), listId = todoList_().id, cur = Tasks.Tasks.get(listId, String(id));
    patch.notes = notesWith_(cur.notes, r);
    patch.due = r ? r.slice(0, 10) + 'T00:00:00.000Z' : null;
  }
  Tasks.Tasks.patch(patch, todoList_().id, String(id));
  return todoDone_(key);
}
function deleteTodo(key, id) {
  if (key !== prop_('BOARD_KEY')) throw new Error('Nicht erlaubt');
  Tasks.Tasks.remove(todoList_().id, String(id));
  return todoDone_(key);
}
// ---------------------------------------------------------------- Müll als To-Do
// Immer am Tag vor der Abholung landet automatisch ein
// Eintrag in der To-Do-Liste, z. B. "Gelben Sack rausstellen · Fr 04.12.".
// Welche Arten und welcher Text: CONFIG.BIN_TODO. Abgehakt = erledigt. Ist die Abholung
// vorbei und der Eintrag noch offen, wird er von selbst entfernt.
var BIN_TODO_DEFAULT = {
  grau: 'Schwarze Tonne rausstellen', gruen: 'Grüne Tonne rausstellen', gelb: 'Gelben Sack rausstellen',
  sperr: 'Sperrmüll rausstellen', problem: 'Problemabfall zur Sammelstelle bringen'
};
var WD_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

function syncBinTodos_(now, force) {
  var map = CONFIG.BIN_TODO === undefined ? BIN_TODO_DEFAULT : CONFIG.BIN_TODO;
  if (!map || !Object.keys(map).length) return [];
  var cache = CacheService.getScriptCache();
  if (!force && cache.get('bintodo_run')) return [];
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return [];
  var made = [];
  try {
    var state = {};
    try { state = JSON.parse(prop_('BIN_TODO_STATE') || '{}'); } catch (e) {}
    var listId = todoList_().id, today = fmt_(now, 'yyyy-MM-dd');
    [1].forEach(function (i) {
      var day = new Date(now.getTime() + i * 864e5), ds = fmt_(day, 'yyyy-MM-dd'), b = binsFor_(ds);
      (b && b.types || []).forEach(function (type) {
        var k = ds + '|' + type;
        if (!map[type] || state[k]) return;
        var title = map[type] + ' · ' + WD_SHORT[Number(fmt_(day, 'u')) % 7] + ' ' + fmt_(day, 'dd.MM.');
        var t = Tasks.Tasks.insert({ title: title, due: ds + 'T00:00:00.000Z', notes: 'Abholung ' + (BIN_NAMES[type] || type) + ' am ' + fmt_(day, 'dd.MM.yyyy') }, listId);
        state[k] = t.id; made.push(title);
      });
    });
    Object.keys(state).forEach(function (k) {          // vorbei: offenen Eintrag wegräumen
      if (k.split('|')[0] >= today) return;
      try {
        var t = Tasks.Tasks.get(listId, state[k]);
        if (t && t.status !== 'completed') Tasks.Tasks.remove(listId, state[k]);
      } catch (e) {}
      delete state[k];
    });
    setProp_('BIN_TODO_STATE', JSON.stringify(state));
    cache.put('bintodo_run', '1', 1800);
    if (made.length) cache.remove('todo_v1');
  } finally { lock.releaseLock(); }
  return made;
}

/**
 * Müll-To-Do abgehakt (am Board oder am Handy in Google Tasks) oder gelöscht:
 * Karte in "Heute", Hinweis "Müll heute rausstellen" und Gong am Vortag entfallen.
 * Der Abholtag bleibt im Wochenplan stehen.
 */
function binDoneMap_() {
  return cached_('bindone_v1', 30, function () {
    var state = {}, done = {};
    try { state = JSON.parse(prop_('BIN_TODO_STATE') || '{}'); } catch (e) {}
    var keys = Object.keys(state);
    if (!keys.length || typeof Tasks === 'undefined') return done;
    var listId = todoList_().id;
    keys.forEach(function (k) {   // k = '2026-12-07|gelb'
      var t = null;
      try { t = Tasks.Tasks.get(listId, state[k]); } catch (e) { t = null; }
      if (!t || t.status === 'completed' || t.deleted) done[k] = true;
    });
    return done;
  });
}
function hideDoneBins_(bins, now) {
  if (!bins) return bins;
  var done = {};
  try { done = binDoneMap_(); } catch (e) { return bins; }
  var ds = fmt_(new Date(now.getTime() + 864e5), 'yyyy-MM-dd');   // Abholung morgen
  var strip = function (b) {
    if (!b || !b.types) return b;
    var left = b.types.filter(function (t) { return !done[ds + '|' + t]; });
    if (left.length === b.types.length) return b;
    if (!left.length) return null;
    return { types: left, label: left.map(function (k) { return BIN_NAMES[k] || k; }).join(' & ') };
  };
  bins.tomorrow = strip(bins.tomorrow);
  bins.tonight = strip(bins.tonight);
  return bins;
}

/** Im Editor ausführen: legt fällige Müll-To-Dos sofort an und zeigt die nächsten Termine. */
function testBinTodos() {
  var made = syncBinTodos_(new Date(), true);
  Logger.log(made.length ? 'Neu angelegt: ' + made.join(', ') : 'Heute/morgen nichts Neues anzulegen.');
  var map = CONFIG.BIN_TODO === undefined ? BIN_TODO_DEFAULT : CONFIG.BIN_TODO, d = binDates_();
  Object.keys(d).sort().filter(function (k) { return k >= fmt_(new Date(), 'yyyy-MM-dd'); }).slice(0, 6).forEach(function (k) {
    Logger.log('   ' + k + '  ' + d[k].filter(function (x) { return map[x]; }).map(function (x) { return map[x]; }).join(' & ') + '  (To-Do am Vortag)');
  });
}

/** Am Board erlaubte Aufrufe (für die Seite außerhalb von Google, siehe doPost). */
var TODO_API = { addTodo: addTodo, checkTodo: checkTodo, renameTodo: renameTodo, deleteTodo: deleteTodo, getFuelList: getFuelList, getRange: getRange, searchEvents: searchEvents };

function section_(out, name, fn) {
  try { out[name] = fn(); } catch (err) { out[name] = null; out.errors[name] = String(err && err.message || err); }
}

// ---------------------------------------------------------------- calendar
/** Minutes before the start when the board should chime. Events without their own
 * reminder use CONFIG.REMINDER_DEFAULT_MIN (default 30; null/-1 = none). All-day events: none. */
function remindersOf_(ev, who) {
  if (ev.isAllDayEvent()) return [];
  var r = [];
  try { r = ev.getPopupReminders() || []; } catch (e) {}
  if (r.length) return r.slice(0, 3);
  var def = defaultReminder_(who);
  return def === null ? [] : [def];
}

/** Richtwert, wenn Google keine Erinnerungszeit liefert: 30 Minuten (Config: REMINDER_DEFAULT_MIN). */
function defaultReminder_(who) {
  var per = CONFIG.REMINDER_BY_PERSON || {};
  var def = who && per[who] !== undefined ? per[who] : CONFIG.REMINDER_DEFAULT_MIN;
  if (def === undefined) def = 30;
  return def === null || def < 0 ? null : def;
}

/**
 * Popup reminders exactly as Google Calendar has them, including the calendar's
 * default reminders ("useDefault"), which CalendarApp doesn't report. Needs the
 * advanced "Calendar" service (appsscript.json). Returns null if it isn't there.
 */
function googleReminders_(cal, start, end, who) {
  if (typeof Calendar === 'undefined' || !Calendar.Events) return null;
  var map = {};
  try {
    var id = cal.getId(), defs = [];
    try {
      defs = (Calendar.CalendarList.get(id).defaultReminders || [])
        .filter(function (r) { return r.method === 'popup'; }).map(function (r) { return r.minutes; });
    } catch (e) {}
    var token;
    do {
      var res = Calendar.Events.list(id, { timeMin: start.toISOString(), timeMax: end.toISOString(),
                                            singleEvents: true, maxResults: 250, pageToken: token });
      (res.items || []).forEach(function (it) {
        if (!it.start || !it.start.dateTime) return;          // all-day: no chime
        var r = it.reminders || {};
        var fb = defaultReminder_(who);
        var mins = r.useDefault ? (defs.length ? defs : (fb === null ? [] : [fb]))
          : (r.overrides || []).filter(function (o) { return o.method === 'popup'; }).map(function (o) { return o.minutes; });
        map[it.iCalUID + '|' + new Date(it.start.dateTime).getTime()] = mins.slice(0, 3);
      });
      token = res.nextPageToken;
    } while (token);
  } catch (e) { return null; }
  return map;
}

function getCalendar_() {
  var start = startOfDay_(new Date());
  var end = new Date(start.getTime() + 7 * 864e5);
  var events = [];
  function add(cal, who) {
    if (!cal) return;
    var g = googleReminders_(cal, start, end, who);
    cal.getEvents(start, end).forEach(function (ev) {
      var gk = ev.getId() + '|' + ev.getStartTime().getTime();
      events.push({
        who: who,
        id: ev.getId(),
        rec: ev.isRecurringEvent(),
        title: ev.getTitle(),
        start: ev.getStartTime().getTime(),
        end: ev.getEndTime().getTime(),
        allDay: ev.isAllDayEvent(),
        rem: ev.isAllDayEvent() ? [] : (g && gk in g ? g[gk] : remindersOf_(ev, who))
      });
      tagKid_(events[events.length - 1]);
    });
  }
  add(CalendarApp.getDefaultCalendar(), 'owner');
  add(findCalendar_(CONFIG.COMMUTER_CALENDAR), 'commuter');
  add(findCalendar_(CONFIG.FAMILY_CALENDAR), 'family');
  events.sort(function (a, b) { return a.start - b.start; });
  return { events: events, from: start.getTime() };
}

/**
 * Termine für Monats- und Jahresansicht: ab Datum (yyyy-MM-dd) für N Tage, ohne Erinnerungsdaten
 * (schneller), dazu die Mülltage. 2 Minuten zwischengespeichert; nach Änderungen am Board sofort neu.
 */
function getRange(key, from, days) {
  if (key !== prop_('BOARD_KEY')) throw new Error('Nicht erlaubt');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(from))) throw new Error('Datum ungültig');
  days = Math.max(1, Math.min(400, Number(days) || 31));
  var ver = CacheService.getScriptCache().get('range_ver') || '0';
  return cached_('range_v1_' + ver + '_' + from + '_' + days, 120, function () {
    var p = String(from).split('-');
    var start = new Date(+p[0], +p[1] - 1, +p[2]), end = new Date(start.getTime() + days * 864e5);
    var events = [];
    var add = function (cal, who) {
      if (!cal) return;
      cal.getEvents(start, end).forEach(function (ev) {
        events.push(tagKid_({ who: who, id: ev.getId(), rec: ev.isRecurringEvent(), title: ev.getTitle(),
                      start: ev.getStartTime().getTime(), end: ev.getEndTime().getTime(), allDay: ev.isAllDayEvent() }));
      });
    };
    add(CalendarApp.getDefaultCalendar(), 'owner');
    add(findCalendar_(CONFIG.COMMUTER_CALENDAR), 'commuter');
    add(findCalendar_(CONFIG.FAMILY_CALENDAR), 'family');
    events.sort(function (a, b) { return a.start - b.start; });
    var bins = {};
    try {
      if (!CONFIG.MODULES || CONFIG.MODULES.bins !== false) {
        var d = binDates_(), lo = fmt_(start, 'yyyy-MM-dd'), hi = fmt_(end, 'yyyy-MM-dd');
        Object.keys(d).forEach(function (k) { if (k >= lo && k < hi) bins[k] = d[k]; });
      }
    } catch (e) {}
    return { from: from, days: days, events: events, bins: bins };
  });
}

/** Terminsuche: alle drei Kalender, 1 Jahr zurück bis 2 Jahre voraus (Titel, Ort, Beschreibung). */
function searchEvents(key, q) {
  if (key !== prop_('BOARD_KEY')) throw new Error('Nicht erlaubt');
  q = String(q || '').trim().slice(0, 60);
  if (q.length < 2) return { q: q, events: [] };
  var now = new Date(), start = new Date(now.getTime() - 365 * 864e5), end = new Date(now.getTime() + 730 * 864e5);
  var out = [], seen = {};
  var add = function (cal, who) {
    if (!cal) return;
    cal.getEvents(start, end, { search: q }).forEach(function (ev) {
      var k = who + '|' + ev.getId() + '|' + ev.getStartTime().getTime();
      if (seen[k]) return; seen[k] = 1;
      out.push(tagKid_({ who: who, id: ev.getId(), rec: ev.isRecurringEvent(), title: ev.getTitle(),
                 start: ev.getStartTime().getTime(), end: ev.getEndTime().getTime(), allDay: ev.isAllDayEvent(),
                 where: ev.getLocation() || '' }));
    });
  };
  add(CalendarApp.getDefaultCalendar(), 'owner');
  add(findCalendar_(CONFIG.COMMUTER_CALENDAR), 'commuter');
  add(findCalendar_(CONFIG.FAMILY_CALENDAR), 'family');
  out.sort(function (a, b) { return a.start - b.start; });
  return { q: q, events: out.slice(0, 150), more: out.length > 150 };
}

function findCalendar_(idOrName) {
  if (!idOrName) return null;
  var cal = null;
  var ids = [idOrName];
  if (/@googlemail\.com$/i.test(idOrName)) ids.push(idOrName.replace(/@googlemail\.com$/i, '@gmail.com'));
  if (/@gmail\.com$/i.test(idOrName)) ids.push(idOrName.replace(/@gmail\.com$/i, '@googlemail.com'));
  ids.forEach(function (id) { if (!cal) { try { cal = CalendarApp.getCalendarById(id); } catch (e) {} } });
  // A calendar shared with you but not yet in your list: add it once.
  ids.forEach(function (id) {
    if (!cal && id.indexOf('@') > 0) { try { cal = CalendarApp.subscribeToCalendar(id); } catch (e) {} }
  });
  if (!cal) {
    var byName = CalendarApp.getCalendarsByName(idOrName);
    cal = byName && byName.length ? byName[0] : null;
  }
  return cal;
}

function commuterIsOff_(day) {
  var cal = findCalendar_(CONFIG.COMMUTER_CALENDAR);
  if (!cal) return false;
  var evs = cal.getEventsForDay(day);
  for (var i = 0; i < evs.length; i++) {
    if (!evs[i].isAllDayEvent()) continue;
    var t = evs[i].getTitle().toLowerCase();
    for (var j = 0; j < CONFIG.DAY_OFF_WORDS.length; j++) {
      if (t.indexOf(CONFIG.DAY_OFF_WORDS[j]) !== -1) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------- bins
/** Pure: which bins go out on a given date (yyyy-mm-dd), or null. */
var BIN_NAMES = { grau: 'Restmüll', gruen: 'Papier', gelb: 'Gelber Sack', sperr: 'Sperrmüll', bio: 'Biomüll', problem: 'Problemstoffe' };

/**
 * Abfuhrtermine automatisch aus einem Kalender-Link (iCal), z. B. abfall.io:
 * CONFIG.BIN_ICS_URL. Der Zeitraum im Link wird automatisch auf "heute bis in 13 Monaten"
 * gesetzt. Einmal am Tag neu geladen; klappt das nicht, gilt die letzte gespeicherte Liste.
 */
function binIcsDates_() {
  var url = CONFIG.BIN_ICS_URL;
  if (!url) return null;
  if (binIcsDates_.memo) return binIcsDates_.memo;
  var today = fmt_(new Date(), 'yyyy-MM-dd');
  var saved = null;
  try { saved = JSON.parse(prop_('BIN_ICS_CACHE') || 'null'); } catch (e) {}
  if (saved && saved.day === today && saved.url === url) return (binIcsDates_.memo = saved.dates);
  try {
    var from = fmt_(new Date(), 'yyyyMMdd'), to = fmt_(new Date(Date.now() + 400 * 864e5), 'yyyyMMdd');
    var u = url.replace(/type=[a-z]+/i, 'type=ics');
    u = /timeperiod=/.test(u) ? u.replace(/timeperiod=[0-9-]+/, 'timeperiod=' + from + '-' + to) : u + '&timeperiod=' + from + '-' + to;
    var res = UrlFetchApp.fetch(u, { muteHttpExceptions: true });
    if (res.getResponseCode() >= 300) throw new Error('HTTP ' + res.getResponseCode());
    var dates = parseBinIcs_(res.getContentText());
    if (!Object.keys(dates).length) throw new Error('keine Termine im Kalender');
    setProp_('BIN_ICS_CACHE', JSON.stringify({ day: today, url: url, dates: dates }));
    return (binIcsDates_.memo = dates);
  } catch (e) {
    return saved ? (binIcsDates_.memo = saved.dates) : null;     // offline: letzte Liste weiter nutzen
  }
}

/** Pure: iCal-Text -> {'2026-01-05': ['gelb'], …}. Die Art wird am Titel erkannt. */
function parseBinIcs_(text) {
  var out = {};
  String(text).replace(/\r?\n[ \t]/g, '').split(/BEGIN:VEVENT/).slice(1).forEach(function (ev) {
    var d = /DTSTART[^:]*:(\d{4})(\d{2})(\d{2})/.exec(ev), t = /SUMMARY[^:]*:(.*)/.exec(ev);
    if (!d || !t) return;
    var title = t[1].trim().toLowerCase(), type = null;
    if (/grau|rest|haus/.test(title)) type = 'grau';
    else if (/grün|gruen|papier|blau/.test(title)) type = 'gruen';
    else if (/gelb|wertstoff|verpack/.test(title)) type = 'gelb';
    else if (/sperr/.test(title)) type = 'sperr';
    else if (/bio|braun/.test(title)) type = 'bio';
    else if (/problem|schadstoff/.test(title)) type = 'problem';
    if (!type) return;
    var key = d[1] + '-' + d[2] + '-' + d[3];
    out[key] = out[key] || [];
    if (out[key].indexOf(type) === -1) out[key].push(type);
  });
  var order = ['grau', 'gruen', 'gelb', 'bio', 'sperr', 'problem'];
  Object.keys(out).forEach(function (k) { out[k].sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); }); });
  return out;
}

/** Müll prüfen: im Editor ausführen und das Protokoll ansehen. */
function testBins() {
  PropertiesService.getScriptProperties().deleteProperty('BIN_ICS_CACHE');
  binIcsDates_.memo = null;
  var d = binIcsDates_();
  Logger.log('Kalender-Link: ' + (CONFIG.BIN_ICS_URL ? 'eingetragen' : 'FEHLT (BIN_ICS_URL)'));
  Logger.log('Termine geladen: ' + (d ? Object.keys(d).length : 0));
  if (d) Object.keys(d).sort().slice(0, 8).forEach(function (k) { Logger.log('   ' + k + '  ' + d[k].map(function (x) { return BIN_NAMES[x]; }).join(' & ')); });
}

/** Feste Abholtermine aus CONFIG.BIN_DATES ({'2026-01-05': ['gelb'], …}), z. B. aus dem Abfallkalender. */
function binDates_() {
  return binIcsDates_() || CONFIG.BIN_DATES || {};
}

function binsFromDates_(dateStr) {
  var t = binDates_()[dateStr];
  if (!t || !t.length) return null;
  var label = t.map(function (k) { return BIN_NAMES[k] || k; }).join(' & ');
  return { types: t.slice(), label: label };
}

function binsFor_(dateStr) {
  if (CONFIG.BIN_ICS_URL || (CONFIG.BIN_DATES && Object.keys(CONFIG.BIN_DATES).length)) return binsFromDates_(dateStr);
  if (!CONFIG.BIN_DAY) return null;
  var moves = CONFIG.BIN_MOVES || {};
  // A collection moved away from this date?
  if (moves[dateStr]) return null;
  // A collection moved onto this date?
  var original = null;
  Object.keys(moves).forEach(function (k) { if (moves[k] === dateStr) original = k; });
  var d = parseDate_(original || dateStr);
  if (!original && isoDay_(d) !== CONFIG.BIN_DAY) return null;
  var cycle = CONFIG.BIN_CYCLE || [];
  var main = null;
  if (cycle.length) {
    var anchor = parseDate_(CONFIG.BIN_CYCLE_START);
    var weeks = Math.round((d.getTime() - anchor.getTime()) / (7 * 864e5));
    main = cycle[((weeks % cycle.length) + cycle.length) % cycle.length];
  }
  var weekly = CONFIG.BIN_EVERY_WEEK || '';
  var label = main && weekly ? main + ' & ' + weekly : (main || weekly);
  if (!label) return null;
  return { main: main, food: !!weekly, label: label.charAt(0).toUpperCase() + label.slice(1) };
}

function getBins_(now) {
  var today = fmt_(now, 'yyyy-MM-dd');
  var tomorrow = fmt_(new Date(now.getTime() + 864e5), 'yyyy-MM-dd');
  var hour = Number(fmt_(now, 'H'));
  var next = null;
  for (var i = 0; i < 15 && !next; i++) {
    var ds = fmt_(new Date(now.getTime() + i * 864e5), 'yyyy-MM-dd');
    var b = binsFor_(ds);
    if (b) next = { date: ds, label: b.label };
  }
  var week = {};
  for (var j = 0; j < 8; j++) {
    var dk = fmt_(new Date(now.getTime() + j * 864e5), 'yyyy-MM-dd'), bb = binsFor_(dk);
    if (bb) week[dk] = bb;
  }
  return {
    today: binsFor_(today),
    tonight: hour >= 17 ? binsFor_(tomorrow) : null,
    tomorrow: binsFor_(tomorrow),
    next: next,
    week: week
  };
}

// ---------------------------------------------------------------- weather
function getWeather_() {
  return CONFIG.PLACES.map(function (p) {
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + p.lat + '&longitude=' + p.lon +
      '&current=temperature_2m,weather_code,is_day' +
      '&hourly=temperature_2m' +
      '&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset' +
      '&timezone=Europe%2FBerlin&forecast_days=2';
    var j = JSON.parse(UrlFetchApp.fetch(url).getContentText());
    return {
      place: p.name,
      temp: Math.round(j.current.temperature_2m),
      code: j.current.weather_code,
      isDay: j.current.is_day === 1,
      max: Math.round(j.daily.temperature_2m_max[0]),
      min: Math.round(j.daily.temperature_2m_min[0]),
      sunrise: j.daily.sunrise[0], sunset: j.daily.sunset[0],
      hourly: { time: j.hourly.time, temp: j.hourly.temperature_2m }
    };
  });
}

/** Lowest temperature at the first PLACES entry between 6 and 8am on the given date (yyyy-MM-dd). */
function morningLow_(weather, dateStr) {
  if (!weather || !weather[0]) return null;
  var h = weather[0].hourly, low = null;
  for (var i = 0; i < h.time.length; i++) {
    var t = h.time[i];
    if (t.indexOf(dateStr) === 0) {
      var hr = Number(t.substr(11, 2));
      if (hr >= 6 && hr <= 8 && (low === null || h.temp[i] < low)) low = h.temp[i];
    }
  }
  return low;
}

// ---------------------------------------------------------------- drive
/**
 * Looks up live routes. Returns the usual route (via USUAL_ROADS) and the
 * quickest other route, with traffic.
 */
function routes_(from, to, usualRoads) {
  var res = Maps.newDirectionFinder()
    .setOrigin(from).setDestination(to)
    .setMode(Maps.DirectionFinder.Mode.DRIVING)
    .setDepart(new Date(Date.now() + 60000))
    .setAlternatives(true)
    .setRegion('de')
    .getDirections();
  return pickRoutes_(res.routes || [], usualRoads);
}

/** Pure: choose usual + best alternative from a Directions API routes array. */
function pickRoutes_(routes, usualRoads) {
  var info = routes.map(function (r) {
    var leg = r.legs[0];
    var text = (r.summary || '') + ' ' + leg.steps.map(function (s) { return s.html_instructions || ''; }).join(' ');
    var usual = usualRoads.every(function (road) {
      return new RegExp('\\b' + road + '\\b').test(text);
    });
    var mid = leg.steps[Math.floor(leg.steps.length / 2)].end_location;
    return {
      summary: r.summary || '',
      usual: usual,
      normalMin: Math.round(leg.duration.value / 60),
      liveMin: Math.round(((leg.duration_in_traffic || leg.duration).value) / 60),
      via: mid.lat.toFixed(5) + ',' + mid.lng.toFixed(5)
    };
  });
  var usual = null, alt = null;
  info.forEach(function (r) {
    if (r.usual && (!usual || r.liveMin < usual.liveMin)) usual = r;
  });
  info.forEach(function (r) {
    if (r !== usual && (!alt || r.liveMin < alt.liveMin)) alt = r;
  });
  return { usual: usual, alt: alt };
}

/**
 * Pure: decide whether the commuter needs a different route.
 * usualNormal = the usual route's no-traffic time, remembered from earlier
 * checks, used when Google doesn't offer the usual route at all.
 */
function needsNewRoute_(pick, usualNormal) {
  if (pick.usual) {
    var delay = pick.usual.liveMin - pick.usual.normalMin;
    if (pick.alt && delay >= CONFIG.ALERT_DELAY_MIN &&
        pick.usual.liveMin - pick.alt.liveMin >= CONFIG.ALERT_SAVING_MIN) {
      return { reason: 'Große Verzögerung auf der üblichen Strecke (+' + delay + ' min)', route: pick.alt };
    }
    return null;
  }
  // Usual route not offered. Only treat it as a problem if every option is
  // now much slower than the usual route normally takes.
  if (pick.alt && usualNormal && pick.alt.liveMin >= usualNormal + CONFIG.ALERT_DELAY_MIN) {
    return { reason: 'Übliche Strecke nicht befahrbar (Sperrung oder Unfall möglich)', route: pick.alt };
  }
  return null;
}

function mapsLink_(destination, via) {
  var u = 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(destination);
  if (via) u += '&waypoints=' + encodeURIComponent(via);
  return u;
}

function hm_(str) { var p = str.split(':'); return Number(p[0]) * 60 + Number(p[1]); }
function minutesNow_(d) { return Number(fmt_(d, 'H')) * 60 + Number(fmt_(d, 'm')); }
function hhmm_(mins) { mins = ((mins % 1440) + 1440) % 1440; var h = Math.floor(mins / 60), m = mins % 60; return h + ':' + (m < 10 ? '0' : '') + m; }

/** Which commute (if any) is relevant right now. */
function commuteNow_(now) {
  if (CONFIG.WORK_DAYS.indexOf(isoDay_(now)) === -1) return null;
  var m = minutesNow_(now);
  if (m >= hm_('05:30') && m < hm_(CONFIG.START_TIME)) return 'morning';
  if (m >= hm_('15:00') && m < hm_(CONFIG.FINISH_TIME) + 45) return 'afternoon';
  return null;
}

function getDriveForBoard_(now) {
  var which = commuteNow_(now);
  if (!which) return null;
  return cached_('drive_' + which, 300, function () { return computeDrive_(which, now); });
}

function computeDrive_(which, now) {
  var today = fmt_(now, 'yyyy-MM-dd');
  if (commuterIsOff_(now)) return { off: true };
  var morning = which === 'morning';
  var usualRoads = morning ? CONFIG.USUAL_ROADS : CONFIG.USUAL_ROADS.slice().reverse();
  var pick = morning ? routes_(CONFIG.HOME, CONFIG.WORK, usualRoads) : routes_(CONFIG.WORK, CONFIG.HOME, usualRoads);
  var normalKey = 'USUAL_NORMAL_' + which;
  if (pick.usual) setProp_(normalKey, String(pick.usual.normalMin));
  var change = needsNewRoute_(pick, Number(prop_(normalKey)) || null);
  var use = change ? change.route : pick.usual || pick.alt;
  var frost = null, extra = 0;
  if (morning) {
    var wx = cached_('wx', 900, getWeather_);
    var low = morningLow_(wx, today);
    if (low !== null && low <= CONFIG.FROST_TEMP) { frost = Math.round(low); extra = CONFIG.FROST_EXTRA_MIN; }
  }
  var target = morning ? hm_(CONFIG.START_TIME) - CONFIG.BUFFER_MIN : null;
  var leaveBy = morning && use ? target - use.liveMin - extra : null;
  return {
    which: which,
    title: PEOPLE.commuter.name + (morning ? ' zur Arbeit' : ' nach Hause'),
    usual: pick.usual, alt: pick.alt,
    change: change ? { reason: change.reason, via: change.route.summary, mins: change.route.liveMin } : null,
    liveMin: use ? use.liveMin : null,
    delayMin: pick.usual ? pick.usual.liveMin - pick.usual.normalMin : null,
    leaveBy: leaveBy !== null ? hhmm_(leaveBy) : null,
    frost: frost,
    sentAt: prop_('ALERT_SENT_' + today + '_' + which) || null,
    link: change ? mapsLink_(morning ? CONFIG.WORK : CONFIG.HOME, change.route.via) : null
  };
}

/**
 * Time trigger (every 5 minutes, installed by setup()).
 * Sends the commuter ONE push per commute, only when she needs a different route,
 * and never after the cut-off (dashcam takes over her phone's internet).
 */
function commuteWatch() {
  if (!CONFIG.WORK || (CONFIG.MODULES && CONFIG.MODULES.commute === false)) return;
  var now = new Date();
  var which = commuteNow_(now);
  if (!which) return;
  var today = fmt_(now, 'yyyy-MM-dd');
  var flag = 'ALERT_SENT_' + today + '_' + which;
  if (prop_(flag)) return;

  var m = minutesNow_(now);
  var d = computeDrive_(which, now);
  CacheService.getScriptCache().put('drive_' + which, JSON.stringify(d), 300);
  if (!d || d.off) return;

  var from, last;
  if (which === 'morning') {
    from = hm_(CONFIG.MORNING_WATCH_FROM);
    last = d.leaveBy ? hm_(d.leaveBy) - 10 : hm_(CONFIG.START_TIME) - 60;
  } else {
    from = hm_(CONFIG.AFTERNOON_WATCH_FROM);
    last = hm_(CONFIG.AFTERNOON_LAST_ALERT);
  }
  if (m < from || m > last) return;
  if (!d.change) return;

  var title = which === 'morning' ? 'Neue Route zur Arbeit' : 'Neue Route nach Hause';
  var msg = d.change.reason + '. Fahr über ' + (d.change.via || 'die vorgeschlagene Route') + ' (' + d.change.mins + ' min).';
  if (d.leaveBy) msg += ' Losfahren bis ' + d.leaveBy + '.';
  if (d.frost !== null) msg += ' Frost ' + d.frost + '°: Scheiben kratzen.';
  msg += ' Tippen für die Route.';
  if (sendNtfy_(prop_('NTFY_TOPIC'), title, msg, d.link)) {
    setProp_(flag, hhmm_(m));
  }
}

function sendNtfy_(topic, title, message, clickUrl) {
  if (!topic) return false;
  var headers = { Title: title, Tags: 'warning,car', Priority: '4' };
  if (clickUrl) headers.Click = clickUrl;
  // Google's servers are shared by many scripts, so ntfy needs an account token
  // to give the board its own allowance instead of sharing one with everyone.
  var token = prop_('NTFY_TOKEN');
  if (token) headers.Authorization = 'Bearer ' + token;
  var res = UrlFetchApp.fetch('https://ntfy.sh/' + encodeURIComponent(topic), {
    method: 'post', payload: message, headers: headers, muteHttpExceptions: true
  });
  if (res.getResponseCode() < 300) return true;
  Logger.log('ntfy replied: ' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 300));
  // Backup so a diversion is never missed: email the commuter instead.
  var email = CONFIG.COMMUTER_CALENDAR;
  if (email && email.indexOf('@') > 0) {
    MailApp.sendEmail(email, title, message + (clickUrl ? '\n\nRoute: ' + clickUrl : ''));
    Logger.log('Sent by email instead');
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- F1
function getF1_() {
  var j = JSON.parse(UrlFetchApp.fetch('https://api.jolpi.ca/ergast/f1/current.json?limit=100').getContentText());
  return nextRace_(j.MRData.RaceTable.Races, Date.now());
}

/** Pure: next race (or the one running in the last 3 hours) from a Jolpica races list. */
function nextRace_(races, nowMs) {
  function when(o) { return o && o.date ? Date.parse(o.date + 'T' + (o.time || '12:00:00Z')) : null; }
  for (var i = 0; i < races.length; i++) {
    var r = races[i], race = when(r);
    if (race && race > nowMs - 3 * 3600e3) {
      return {
        name: r.raceName,
        race: race,
        qualifying: when(r.Qualifying),
        sprint: when(r.Sprint)
      };
    }
  }
  return null;
}

// ---------------------------------------------------------------- bus
// Bus times come from TransportAPI ("NextBuses powered by TransportAPI").
// The free plan allows 30 requests a day, so the board fetches a list of upcoming
// buses every 45 minutes (6am to 10:30pm, about 22 a day) and steps through it itself.
var BUS = { FROM: '06:00', UNTIL: '22:30', REFRESH_MIN: 45, DAILY_MAX: 25 };

function getBus_() {
  var id = prop_('TAPI_APP_ID'), key = prop_('TAPI_APP_KEY');
  if (!id || !key || !CONFIG.BUS_STOP_ATCO) return { missingKey: true };
  var now = new Date(), nowMs = now.getTime();
  var stored = JSON.parse(prop_('BUS_LIST') || '{"fetched":0,"departures":[]}');
  var upcoming = stored.departures.filter(function (d) { return d.time > nowMs - 30000; });

  var today = fmt_(now, 'yyyy-MM-dd'), hhmm = fmt_(now, 'HH:mm');
  var count = (prop_('BUS_CALLS') || '').split('|');
  var used = count[0] === today ? Number(count[1]) : 0;
  var ageMin = (nowMs - stored.fetched) / 60000;
  var awake = hhmm >= BUS.FROM && hhmm <= BUS.UNTIL;
  var due = ageMin >= BUS.REFRESH_MIN || (upcoming.length < 2 && ageMin >= 20);
  if (!awake || !due || used >= BUS.DAILY_MAX) return { departures: upcoming.slice(0, 6) };

  setProp_('BUS_CALLS', today + '|' + (used + 1));
  var url = 'https://transportapi.com/v3/uk/bus/stop/' + CONFIG.BUS_STOP_ATCO + '/live.json' +
    '?app_id=' + encodeURIComponent(id) + '&app_key=' + encodeURIComponent(key) +
    '&group=no&limit=20&nextbuses=yes';
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (res.getResponseCode() >= 300) {
    if (upcoming.length) return { departures: upcoming.slice(0, 6) };
    throw new Error('TransportAPI HTTP ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
  }
  var list = parseTapi_(JSON.parse(res.getContentText()));
  setProp_('BUS_LIST', JSON.stringify({ fetched: nowMs, departures: list.slice(0, 15) }));
  return { departures: list.filter(function (d) { return d.time > nowMs - 30000; }).slice(0, 6) };
}

/** Turns a TransportAPI live.json reply into [{line, destination, time(ms), live}] for our line. */
function parseTapi_(json) {
  var deps = json.departures || {}, all = deps.all;
  if (!all) { all = []; Object.keys(deps).forEach(function (k) { all = all.concat(deps[k] || []); }); }
  var hide = (CONFIG.BUS_HIDE_DESTINATION || '').toLowerCase();
  var out = [];
  all.forEach(function (d) {
    var line = String(d.line_name || d.line || '');
    var dest = d.direction || '';
    if (CONFIG.BUS_LINE && line !== String(CONFIG.BUS_LINE)) return;
    if (hide && dest.toLowerCase().indexOf(hide) !== -1) return;
    var time = d.expected_departure_time || d.best_departure_estimate || d.aimed_departure_time;
    var date = d.expected_departure_date || d.date;
    if (!time || !date) return;
    var t = Utilities.parseDate(date + ' ' + time, CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm').getTime();
    out.push({ line: line, destination: dest, time: t, live: !!d.expected_departure_time });
  });
  out.sort(function (a, b) { return a.time - b.time; });
  return out;
}

/** Parses a SIRI-SM response into [{line, destination, time(ms), live}] for our line. */
function parseSiri_(text) {
  var doc = XmlService.parse(text);
  var visits = [];
  walk_(doc.getRootElement(), function (el) { if (el.getName() === 'MonitoredStopVisit') visits.push(el); });
  var out = [];
  visits.forEach(function (v) {
    var line = childText_(v, 'PublishedLineName') || childText_(v, 'LineRef');
    var dest = childText_(v, 'DirectionName') || childText_(v, 'DestinationName') || '';
    var expected = childText_(v, 'ExpectedDepartureTime');
    var aimed = childText_(v, 'AimedDepartureTime');
    var t = Date.parse(expected || aimed);
    if (String(line) !== CONFIG.BUS_LINE || isNaN(t)) return;
    if (CONFIG.BUS_HIDE_DESTINATION && dest.toLowerCase().indexOf(CONFIG.BUS_HIDE_DESTINATION.toLowerCase()) !== -1) return;
    out.push({ line: line, destination: dest, time: t, live: !!expected });
  });
  out.sort(function (a, b) { return a.time - b.time; });
  return out.slice(0, 4);
}

function walk_(el, fn) { fn(el); el.getChildren().forEach(function (c) { walk_(c, fn); }); }
function childText_(el, name) {
  var found = null;
  walk_(el, function (c) { if (!found && c.getName() === name) found = c.getText(); });
  return found;
}

// ---------------------------------------------------------------- fuel (Tankerkönig, Germany)
// Live prices from the German Markttransparenzstelle (MTS-K) via Tankerkönig.
// Free API key: https://onboarding.tankerkoenig.de  -> Script property TANKERKOENIG_KEY.
// Data licence CC BY 4.0, so the board shows "Tankerkönig" as the source.
var TK_BASE = 'https://creativecommons.tankerkoenig.de/json/list.php';

function tankerkoenigList_(type) {
  var key = prop_('TANKERKOENIG_KEY');
  var url = TK_BASE + '?lat=' + CONFIG.FUEL_LAT + '&lng=' + CONFIG.FUEL_LON +
    '&rad=' + Math.min(25, CONFIG.FUEL_RADIUS_KM || 10) + '&sort=price&type=' + type + '&apikey=' + encodeURIComponent(key);
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (res.getResponseCode() >= 300) throw new Error('Tankerkönig HTTP ' + res.getResponseCode());
  var j = JSON.parse(res.getContentText());
  if (!j.ok) throw new Error('Tankerkönig: ' + (j.message || 'unknown error'));
  return j.stations || [];
}

/**
 * Alle Tankstellen im Umkreis (CONFIG.FUEL_RADIUS_KM, Standard 10 km) mit Super E5, E10 und Diesel.
 * Am Board: auf die Spritpreise tippen. Eine Abfrage für alle Sorten, 5 Minuten zwischengespeichert.
 */
function getFuelList(key) {
  if (key !== prop_('BOARD_KEY')) throw new Error('Nicht erlaubt');
  if (!prop_('TANKERKOENIG_KEY')) return { missingKey: true, stations: [] };
  return fuelAll_();
}

/** Eine einzige Abfrage für Kachel UND Liste (alle Sorten), 5 Minuten zwischengespeichert – so stimmen beide immer überein. */
function fuelAll_() {
  return cached_('fuelall_v2', 300, function () {
    var key2 = prop_('TANKERKOENIG_KEY'), rad = Math.min(25, CONFIG.FUEL_RADIUS_KM || 10);
    var url = TK_BASE + '?lat=' + CONFIG.FUEL_LAT + '&lng=' + CONFIG.FUEL_LON + '&rad=' + rad +
      '&sort=dist&type=all&apikey=' + encodeURIComponent(key2);
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (res.getResponseCode() >= 300) throw new Error('Tankerkönig HTTP ' + res.getResponseCode());
    var j = JSON.parse(res.getContentText());
    if (!j.ok) throw new Error('Tankerkönig: ' + (j.message || 'Fehler'));
    var pin = CONFIG.FUEL_ALWAYS_SHOW || [];
    var num = function (v) { return typeof v === 'number' && v > 0 ? v : null; };
    return {
      radius: rad, type: CONFIG.FUEL_TYPE || 'e5', time: Date.now(),
      stations: (j.stations || []).map(function (s) {
        return { id: s.id, name: s.brand || s.name, full: s.name, street: ((s.street || '') + ' ' + (s.houseNumber || '')).trim(),
                 place: s.place || '', km: Math.round(Number(s.dist) * 10) / 10, open: !!s.isOpen,
                 e5: num(s.e5), e10: num(s.e10), diesel: num(s.diesel), pinned: pin.indexOf(s.id) !== -1 };
      })
    };
  });
}

function getFuel_() {
  if (!prop_('TANKERKOENIG_KEY')) return { missingKey: true };
  // Kachel aus derselben Abfrage wie die Liste – gleicher Preis, gleicher Stand
  var all = fuelAll_(), type = CONFIG.FUEL_TYPE || 'e5';
  var stations = all.stations.map(function (s) {
    return { id: s.id, brand: s.name, name: s.full, place: s.place, dist: s.km, isOpen: s.open, price: s[type] };
  });
  return { stations: cheapestFuel_(stations, CONFIG.FUEL_SHOW || 3, CONFIG.FUEL_ALWAYS_SHOW || []), time: all.time };
}

/**
 * Pure: cheapest N open stations with a price. Stations listed in `always`
 * (Tankerkönig IDs) are always included, even if closed or not among the cheapest.
 */
function cheapestFuel_(stations, n, always) {
  always = always || [];
  var priced = stations.filter(function (s) { return typeof s.price === 'number' && s.price > 0; });
  var pinned = priced.filter(function (s) { return always.indexOf(s.id) !== -1; });
  var others = priced.filter(function (s) { return s.isOpen && always.indexOf(s.id) === -1; })
    .sort(function (a, b) { return a.price - b.price || a.dist - b.dist; });
  var list = pinned.concat(others.slice(0, Math.max(0, n - pinned.length)));
  return list.map(function (s) {
      return { name: s.brand || s.name, area: (s.place || '') + (s.isOpen ? '' : ' · geschlossen'),
               km: Math.round(Number(s.dist) * 10) / 10, price: s.price, pinned: always.indexOf(s.id) !== -1 };
    })
    .sort(function (a, b) { return a.price - b.price || a.km - b.km; });
}

function homeLatLng_() {
  var raw = prop_('HOME_LATLNG');
  if (raw) return JSON.parse(raw);
  var v;
  if (CONFIG.HOME) {
    var loc = Maps.newGeocoder().setRegion('de').geocode(CONFIG.HOME).results[0].geometry.location;
    v = { lat: loc.lat, lng: loc.lng };
  } else {
    v = { lat: CONFIG.PLACES[0].lat, lng: CONFIG.PLACES[0].lon };   // no HOME: use the first weather place
  }
  setProp_('HOME_LATLNG', JSON.stringify(v));
  return v;
}

function milesBetween_(lat1, lon1, lat2, lon2) {
  var R = 3958.8, toR = Math.PI / 180;
  var dLat = (lat2 - lat1) * toR, dLon = (lon2 - lon1) * toR;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.sqrt(a));
}

// ---------------------------------------------------------------- notices
/** Open items in a Google Tasks list called "Notices" (needs the Tasks service turned on). */
function getNotices_() {
  if (prop_('TODOIST_TOKEN')) {
    return todoistTasks_('Notices', 'TODOIST_PROJECT_ID')
      .map(function (t) { return String(t.content || '').trim(); }).filter(String).slice(0, 6);
  }
  // Without a Todoist token, fall back to the Google Tasks list called "Notices".
  if (typeof Tasks === 'undefined') return [];
  var lists = Tasks.Tasklists.list().items || [];
  var list = lists.filter(function (l) { return l.title.toLowerCase() === 'notices'; })[0];
  if (!list) return [];
  var items = Tasks.Tasks.list(list.id, { showCompleted: false, maxResults: 6 }).items || [];
  return items.map(function (t) { return t.title; }).filter(String);
}

/** Dinners: tasks in the Todoist project "Dinners", each due on the day it's for. Returns {'2026-11-19': 'Fajitas'}. */
function getDinners_() {
  if (!prop_('TODOIST_TOKEN')) return {};
  var out = {};
  todoistTasks_('Dinners', 'TODOIST_DINNERS_ID').forEach(function (t) {
    var day = t.due && t.due.date ? String(t.due.date).slice(0, 10) : null;
    var meal = String(t.content || '').trim();
    if (day && meal) out[day] = out[day] ? out[day] + ' · ' + meal : meal;
  });
  return out;
}

/** Open tasks in a Todoist project, looked up by name once and then remembered. */
function todoistTasks_(projectName, propKey) {
  var token = prop_('TODOIST_TOKEN');
  function get(path) {
    var res = UrlFetchApp.fetch('https://api.todoist.com/api/v1' + path,
      { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
    if (res.getResponseCode() >= 300) throw new Error('Todoist HTTP ' + res.getResponseCode());
    var j = JSON.parse(res.getContentText());
    return Array.isArray(j) ? j : (j.results || []);
  }
  var pid = prop_(propKey);
  if (!pid) {
    var want = projectName.toLowerCase();
    var project = get('/projects?limit=200').filter(function (p) { return String(p.name).trim().toLowerCase() === want; })[0];
    if (!project) throw new Error('No Todoist project called "' + projectName + '"');
    pid = String(project.id);
    setProp_(propKey, pid);
  }
  return get('/tasks?project_id=' + encodeURIComponent(pid) + '&limit=50')
    .sort(function (x, y) { return (x.child_order || x.order || 0) - (y.child_order || y.order || 0); });
}

// ---------------------------------------------------------------- setup
/** Run once from the editor after filling in Script properties. */
function setup() {
  if (!prop_('BOARD_KEY')) setProp_('BOARD_KEY', Utilities.getUuid().replace(/-/g, '').slice(0, 20));
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'commuteWatch') ScriptApp.deleteTrigger(t);
  });
  if (CONFIG.WORK && !(CONFIG.MODULES && CONFIG.MODULES.commute === false)) {
    ScriptApp.newTrigger('commuteWatch').timeBased().everyMinutes(5).create();
  }
  Logger.log('Board key: ' + prop_('BOARD_KEY'));
  Logger.log('After deploying, your board link is: <your web app URL>?k=' + prop_('BOARD_KEY'));
}

/** Run from the editor to check every feed and see any problems in the log. */
function testEverything() {
  var d = getBoardData(prop_('BOARD_KEY'));
  Logger.log(JSON.stringify(d, null, 2).slice(0, 8000));
}

/** Sends a sample alert so the commuter can check notifications reach their phone. */
function testCommuteAlert() {
  var ok = sendNtfy_(prop_('NTFY_TOPIC'), 'Test: neue Route zur Arbeit',
    'This is a test from the family board. Tap to open directions.', mapsLink_(CONFIG.WORK, null));
  Logger.log(ok ? 'Sent' : 'Not sent: check NTFY_TOPIC and NTFY_TOKEN');
}

// ---------------------------------------------------------------- helpers
function cached_(key, seconds, fn) {
  var c = CacheService.getScriptCache(), hit = c.get(key);
  if (hit) return JSON.parse(hit);
  var v = fn();
  var s = JSON.stringify(v);
  if (s.length < 95000) c.put(key, s, seconds);
  return v;
}
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function setProp_(k, v) { PropertiesService.getScriptProperties().setProperty(k, v); }
function fmt_(d, pattern) { return Utilities.formatDate(d, CONFIG.TIMEZONE, pattern); }
function parseDate_(s) { var p = s.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2], 12)); }
function isoDay_(d) { var n = Number(Utilities.formatDate(d, CONFIG.TIMEZONE, 'u')); return n; }
function startOfDay_(d) {
  // The project time zone is Europe/Berlin (appsscript.json), so this is local midnight.
  var p = fmt_(d, 'yyyy-M-d').split('-');
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
}

// ---------------------------------------------------------------- debugging helpers
// Run these from the editor when something isn't showing. They only write to the log.

/** Which calendars can the board see, and what's in the commuter's calendar today and this week? */
function testCalendars() {
  Logger.log('Calendars this account can see: ' + CalendarApp.getAllCalendars().map(function (c) { return c.getName(); }).join(' | '));
  var start = new Date(); start.setHours(0, 0, 0, 0);
  var end = new Date(start.getTime() + 7 * 864e5);
  [['owner', CalendarApp.getDefaultCalendar()], ['commuter', findCalendar_(CONFIG.COMMUTER_CALENDAR)],
   ['family', findCalendar_(CONFIG.FAMILY_CALENDAR)]].forEach(function (pair) {
    var who = pair[0], cal = pair[1];
    if (!cal) { Logger.log(who + ': not set or NOT FOUND'); return; }
    var evs = cal.getEvents(start, end);
    Logger.log(who + ': "' + cal.getName() + '", ' + evs.length + ' events from midnight today to 7 days ahead');
    evs.slice(0, 5).forEach(function (e) { Logger.log('   ' + e.getStartTime() + '  ' + (e.getTitle() || '(no title)')); });
  });
}

/** Live fuel prices near you (all open stations in the radius, cheapest first). */
function testFuel() {
  tankerkoenigList_(CONFIG.FUEL_TYPE || 'e5').slice(0, 10).forEach(function (s) {
    Logger.log(s.price + ' €  ' + (s.brand || s.name) + ', ' + s.place + ' (' + s.dist + ' km)' + (s.isOpen ? '' : '  [geschlossen]'));
  });
  Logger.log('Board currently shows: ' + JSON.stringify(getFuel_()));
}

/** Erinnerungen prüfen: was Google je Kalender liefert (im Editor ausführen, Protokoll ansehen). */
/** To-Do prüfen: im Editor ausführen und das Protokoll ansehen. */
function testTodo() {
  Logger.log('1. Config MODULES.todo: ' + (CONFIG.MODULES && CONFIG.MODULES.todo === true ? 'an' : 'FEHLT – in Config.gs "todo: true" eintragen'));
  Logger.log('2. Dienst "Tasks": ' + (typeof Tasks !== 'undefined' ? 'aktiv' : 'FEHLT – appsscript.json einspielen'));
  if (typeof Tasks === 'undefined') return;
  try {
    var l = todoList_();
    Logger.log('3. Liste: "' + l.title + '" gefunden');
    var t = getTodos_();
    Logger.log('4. Offene To-Dos: ' + t.length + (t.length ? ' – z. B. ' + t.slice(0, 3).map(function (x) { return x.title; }).join(', ') : ' (mit + am Board oder in der Tasks-App eintragen)'));
  } catch (e) { Logger.log('3. FEHLER: ' + e.message); return; }
  CacheService.getScriptCache().remove('todo_v1');
  var d = getBoardData(prop_('BOARD_KEY'));
  Logger.log('5. Board bekommt: ' + (d.todos ? d.todos.length + ' To-Dos' : 'nichts') + (d.errors && d.errors.todos ? ' – Fehler: ' + d.errors.todos : ''));
  Logger.log('Wenn alles passt, aber am Board nichts erscheint: neue Version bereitstellen und Index.html prüfen.');
}

function testReminders() {
  var start = startOfDay_(new Date()), end = new Date(start.getTime() + 7 * 864e5);
  Logger.log('Erweiterter Dienst "Calendar": ' + (typeof Calendar !== 'undefined' && Calendar.Events ? 'aktiv' : 'FEHLT (appsscript.json einspielen, setup ausführen)'));
  [['owner', CalendarApp.getDefaultCalendar()], ['commuter', findCalendar_(CONFIG.COMMUTER_CALENDAR)], ['family', findCalendar_(CONFIG.FAMILY_CALENDAR)]].forEach(function (w) {
    var cal = w[1];
    if (!cal) { Logger.log(w[0] + ': Kalender nicht gefunden'); return; }
    var defs = '?';
    try {
      defs = JSON.stringify((Calendar.CalendarList.get(cal.getId()).defaultReminders || []).filter(function (r) { return r.method === 'popup'; }).map(function (r) { return r.minutes; }));
    } catch (e) { defs = 'Fehler: ' + e.message; }
    Logger.log(w[0] + ' (' + cal.getName() + '): deine Standard-Benachrichtigung für diesen Kalender = ' + defs + ' Min');
    var g = googleReminders_(cal, start, end, w[0]) || {};
    cal.getEvents(start, end).slice(0, 8).forEach(function (ev) {
      if (ev.isAllDayEvent()) return;
      var k = ev.getId() + '|' + ev.getStartTime().getTime();
      Logger.log('   ' + Utilities.formatDate(ev.getStartTime(), CONFIG.TIMEZONE, 'EEE HH:mm') + '  ' + ev.getTitle() +
        '  -> Board erinnert ' + JSON.stringify(k in g ? g[k] : remindersOf_(ev, w[0])) + ' Min vorher' + (k in g ? '' : ' (Richtwert)'));
    });
  });
}

/** What notes and dinners the board can see right now (skips the board's saved copy). */
function testNotes() {
  Logger.log('Todoist token set: ' + !!prop_('TODOIST_TOKEN'));
  Logger.log('Notes: ' + JSON.stringify(getNotices_()));
  Logger.log('Dinners: ' + JSON.stringify(getDinners_()));
}
