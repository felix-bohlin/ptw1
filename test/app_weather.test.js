// Tests for src/pkjs/app_weather.js, the weather the Pebble app shows on the
// watch, and for how src/pkjs/index.js sends it, or MET Norway's when chosen.
// Run with `node --test test/*.test.js`.
//
// The Pebble app's plugin API is faked. The instances follow its built-in
// weather plugin (WeatherPlugin.kt in the Pebble app's source): temperatures as
// numbers in the unit the Pebble app is set to, condition codes as long text,
// and the hours and days as series from local midnight on the day it fetched
// the weather.

// Local days and times are Stockholm's (UTC+1 in December).
process.env.TZ = 'Europe/Stockholm';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'src', 'pkjs');
const C = {
  UNKNOWN: 0, CLEAR_DAY: 1, CLEAR_NIGHT: 2, PARTLY_DAY: 3, PARTLY_NIGHT: 4,
  CLOUDY: 5, FOG: 6, RAIN: 7, SNOW: 8, THUNDER: 9
};
const HOUR = 3600;
const DAY = 24 * HOUR;

// Seconds at a local time on a day in December 2026.
function at(day, hour, minute = 0) {
  return new Date(2026, 11, day, hour, minute).getTime() / 1000;
}

const TODAY = at(11, 0);   // local midnight, Friday 11 December

function series(start, step, shape, values, unit) {
  const s = { start, stepSec: step };
  s[shape] = unit ? { values, unit } : { values };
  return { series: s };
}

function temperature(value, unit = '°C') {
  return { shortText: { text: value + unit }, numericValue: { value, unit } };
}

// A weather location as the built-in plugin serves it, fetched on the day
// starting at `day`: `hours` are condition codes from that midnight (48 at
// most), `days` from the same midnight a day apart.
function place({
  name = 'Stockholm', temp = 3, high = 5, low = -1, unit = '°C', code = 'cloudy',
  day = TODAY, hours = null, days = null, sunrise = at(11, 8, 40), sunset = at(11, 14, 50)
} = {}) {
  const properties = {
    name: { shortText: { text: name } },
    temperature: temperature(temp, unit),
    high: temperature(high, unit),
    low: temperature(low, unit),
    condition_code: { longText: { text: code } },
    utc_offset: { numericValue: { value: 60, unit: 'min' } },
    sunrise: { timestamp: { value: sunrise } },
    sunset: { timestamp: { value: sunset } }
  };
  if (hours) {
    properties.hourly_condition_code = series(day, HOUR, 'longText', hours);
  }
  if (days) {
    properties.daily_condition_code = series(day, DAY, 'longText', days);
  }
  return { instanceId: 'loc-1', properties };
}

function hoursWith(changes, length = 48) {
  const hours = Array(length).fill('cloudy');
  Object.keys(changes).forEach((h) => { hours[h] = changes[h]; });
  return hours;
}

function load(file) {
  const resolved = require.resolve(path.join(SRC, file));
  delete require.cache[resolved];
  return require(resolved);
}

const appWeather = load('app_weather.js');

// --- The reading ---------------------------------------------------------------

test('reads the temperature, condition, high and low the Weather app shows', () => {
  const r = appWeather.reading(place({ temp: 3, high: 5, low: -1, code: 'cloudy' }), at(11, 10, 20));
  assert.deepEqual(r, {
    WEATHER_TEMP: 30,
    WEATHER_CONDITION: C.CLOUDY,
    WEATHER_NEXT_CONDITION: C.UNKNOWN,
    WEATHER_NEXT_TIME: 0,
    WEATHER_HIGH: 50,
    WEATHER_LOW: -10,
    WEATHER_DAY: TODAY
  });
});

test('converts Fahrenheit so the watch shows the same whole degrees', () => {
  const r = appWeather.reading(place({ temp: 37, high: 41, low: -4, unit: '°F' }), at(11, 10));
  assert.equal(r.WEATHER_TEMP, 28);    // 2.78 °C
  assert.equal(r.WEATHER_HIGH, 50);
  assert.equal(r.WEATHER_LOW, -200);
  // The watch's conversion back (weather_degrees() in src/c/weather.c).
  const toF = (c10) => {
    const t = Math.trunc(c10 * 9 / 5) + 320;
    return Math.trunc((t + (t >= 0 ? 5 : -5)) / 10);
  };
  for (let f = -40; f <= 120; f++) {
    const c10 = appWeather.reading(place({ temp: f, unit: '°F' }), at(11, 10)).WEATHER_TEMP;
    assert.equal(toF(c10), f, f + '°F');
  }
});

test('maps each condition code; the night ones between sunset and sunrise', () => {
  const day = at(11, 12), night = at(11, 20), early = at(11, 7);
  const cases = [
    ['sun', day, C.CLEAR_DAY], ['sun', night, C.CLEAR_NIGHT], ['sun', early, C.CLEAR_NIGHT],
    ['partly_cloudy', day, C.PARTLY_DAY], ['partly_cloudy', night, C.PARTLY_NIGHT],
    ['cloudy', night, C.CLOUDY],
    ['light_rain', day, C.RAIN], ['heavy_rain', day, C.RAIN], ['rain_and_snow', day, C.RAIN],
    ['light_snow', day, C.SNOW], ['heavy_snow', day, C.SNOW],
    ['unknown', day, C.UNKNOWN], ['something_new', day, C.UNKNOWN]
  ];
  cases.forEach(([code, t, expected]) => {
    assert.equal(appWeather.reading(place({ code }), t).WEATHER_CONDITION, expected, code + ' at ' + t);
  });
  // Today's sunrise and sunset serve for the next day too.
  assert.equal(appWeather.reading(place({ code: 'sun' }), at(12, 12)).WEATHER_CONDITION, C.CLEAR_DAY);
  assert.equal(appWeather.reading(place({ code: 'sun' }), at(12, 22)).WEATHER_CONDITION, C.CLEAR_NIGHT);
  // Day all day without them.
  const noSun = place({ code: 'sun' });
  delete noSun.properties.sunrise;
  assert.equal(appWeather.reading(noSun, night).WEATHER_CONDITION, C.CLEAR_DAY);
});

test('without day forecasts, the first rainy or snowy hour after this one', () => {
  // It is 10:20 and cloudy. The forecast for this hour said light rain, but
  // the current condition decides the present.
  const hours = hoursWith({ 10: 'light_rain', 13: 'light_snow', 30: 'heavy_rain' });
  const r = appWeather.reading(place({ code: 'cloudy', hours }), at(11, 10, 20));
  assert.equal(r.WEATHER_CONDITION, C.CLOUDY);
  assert.equal(r.WEATHER_NEXT_CONDITION, C.SNOW);
  assert.equal(r.WEATHER_NEXT_TIME, at(11, 13));
});
test('looks into tomorrow\'s hours', () => {
  const hours = hoursWith({ 30: 'rain_and_snow' });   // 06:00 tomorrow
  const r = appWeather.reading(place({ hours }), at(11, 22));
  assert.equal(r.WEATHER_NEXT_CONDITION, C.RAIN);
  assert.equal(r.WEATHER_NEXT_TIME, at(12, 6));
});

test('rain or snow now when the Weather app says so', () => {
  const now = at(11, 10, 20);
  const r = appWeather.reading(place({ code: 'light_snow', hours: hoursWith({ 15: 'light_rain' }) }), now);
  assert.equal(r.WEATHER_CONDITION, C.SNOW);
  assert.equal(r.WEATHER_NEXT_CONDITION, C.SNOW);
  assert.ok(r.WEATHER_NEXT_TIME <= now && r.WEATHER_NEXT_TIME > now - HOUR);
  // The same within the hour, so it isn't resent every time.
  const later = appWeather.reading(place({ code: 'light_snow' }), at(11, 10, 50));
  assert.equal(later.WEATHER_NEXT_TIME, r.WEATHER_NEXT_TIME);
});

test('the next 11 hours count, as on the Weather app\'s hourly dial', () => {
  // Just after midnight; today is forecast partly cloudy, Sunday snowy.
  const now = at(12, 0, 41);
  const day = at(12, 0);
  const days = ['partly_cloudy', 'light_snow', 'cloudy'];
  // Snow at 07:00 is on the dial (00:00 to 11:00): it counts.
  const onDial = appWeather.reading(place({ day, hours: hoursWith({ 7: 'light_snow' }), days,
    code: 'partly_cloudy' }), now);
  assert.equal(onDial.WEATHER_NEXT_CONDITION, C.SNOW);
  assert.equal(onDial.WEATHER_NEXT_TIME, at(12, 7));
  // Snow at 14:00 isn't, and the day is forecast partly cloudy: Sunday's snow
  // comes first, from its first snowy hour.
  const offDial = appWeather.reading(place({ day, hours: hoursWith({ 14: 'light_snow', 30: 'light_snow' }),
    days, code: 'partly_cloudy' }), now);
  assert.equal(offDial.WEATHER_NEXT_CONDITION, C.SNOW);
  assert.equal(offDial.WEATHER_NEXT_TIME, at(13, 6));
});
test('past the dial, a rainy or snowy day\'s first such hour says when it starts', () => {
  // 10:20: the dial runs to 21:00. Today is forecast rainy, but its rain at
  // 23:00 is past the dial, and today isn't on the main screen's list of days.
  const hours = hoursWith({ 23: 'heavy_rain', 32: 'light_rain', 33: 'light_snow' });
  const days = ['light_rain', 'light_snow', 'cloudy'];
  const r = appWeather.reading(place({ hours, days }), at(11, 10, 20));
  assert.equal(r.WEATHER_NEXT_CONDITION, C.SNOW);   // the day's, as the Weather app shows it
  assert.equal(r.WEATHER_NEXT_TIME, at(12, 8));
  // A day forecast snowy without a snowy hour: noon.
  const noHour = appWeather.reading(place({ hours: hoursWith({}), days }), at(11, 10, 20));
  assert.equal(noHour.WEATHER_NEXT_TIME, at(12, 12));
});
test('after the hours, the next rain or snow day at noon, up to six days ahead', () => {
  const days = ['cloudy', 'cloudy', 'sun', 'heavy_snow', 'cloudy', 'cloudy', 'cloudy'];
  const r = appWeather.reading(place({ hours: hoursWith({}), days }), at(11, 10));
  assert.equal(r.WEATHER_NEXT_CONDITION, C.SNOW);
  assert.equal(r.WEATHER_NEXT_TIME, at(14, 12));
  // A day forecast rainy counts even if none of its hours is: at noon.
  const dryHours = appWeather.reading(place({ hours: hoursWith({}), days: ['light_rain', 'light_rain'] }),
    at(11, 10));
  assert.equal(dryHours.WEATHER_NEXT_CONDITION, C.RAIN);
  assert.equal(dryHours.WEATHER_NEXT_TIME, at(12, 12));
  // Not past a week.
  const far = ['cloudy', 'cloudy', 'cloudy', 'cloudy', 'cloudy', 'cloudy', 'cloudy', 'light_rain'];
  assert.equal(appWeather.reading(place({ hours: hoursWith({}), days: far }), at(11, 10))
    .WEATHER_NEXT_CONDITION, C.UNKNOWN);
});

test("days are looked at to the end of the sixth after today, never on today's weekday", () => {
  const rainOn = (d) => Array.from({ length: 8 }, (_, i) => (i === d ? 'light_rain' : 'cloudy'));
  // Friday 13:00: next Thursday counts.
  const thursday = appWeather.reading(place({ hours: hoursWith({}), days: rainOn(6) }), at(11, 13));
  assert.equal(thursday.WEATHER_NEXT_CONDITION, C.RAIN);
  assert.equal(thursday.WEATHER_NEXT_TIME, at(17, 12));
  // Next Friday's noon is less than a week away, but would show as FRI on a Friday.
  const friday = appWeather.reading(place({ hours: hoursWith({}), days: rainOn(7) }), at(11, 13));
  assert.equal(friday.WEATHER_NEXT_CONDITION, C.UNKNOWN);
});

test('without hours, the days from tomorrow on', () => {
  const r = appWeather.reading(place({ days: ['light_rain', 'light_snow'] }), at(11, 10));
  assert.equal(r.WEATHER_NEXT_CONDITION, C.SNOW);
  assert.equal(r.WEATHER_NEXT_TIME, at(12, 12));
});

test('weather fetched yesterday: yesterday\'s high and low, and the hours and days by their dates', () => {
  const yesterday = at(10, 0);
  // Its days are yesterday, today and Saturday; its hours, yesterday and today.
  const days = ['cloudy', 'light_rain', 'light_snow'];
  const r = appWeather.reading(place({ day: yesterday, hours: hoursWith({ 35: 'light_rain' }), days }),
    at(11, 9));
  assert.equal(r.WEATHER_DAY, yesterday);
  assert.equal(r.WEATHER_NEXT_CONDITION, C.RAIN);   // 11:00 today, on the dial
  assert.equal(r.WEATHER_NEXT_TIME, at(11, 11));
  const dry = appWeather.reading(place({ day: yesterday, hours: hoursWith({}), days }), at(11, 9));
  assert.equal(dry.WEATHER_NEXT_CONDITION, C.SNOW);
  assert.equal(dry.WEATHER_NEXT_TIME, at(12, 12));
});
test('no reading without a temperature', () => {
  const p = place();
  delete p.properties.temperature;
  assert.equal(appWeather.reading(p, at(11, 10)), null);
  const noHigh = place();
  delete noHigh.properties.high;
  assert.equal(appWeather.reading(noHigh, at(11, 10)).WEATHER_DAY, undefined);
});

// --- Following the Pebble app ---------------------------------------------------

let subscriptions = [];

function fakePebble(withApi = true) {
  subscriptions = [];
  global.console.log = () => {};
  global.Pebble = withApi ? {
    subscribeToSource(request) {
      const s = { request, active: true, unsubscribe() { s.active = false; } };
      subscriptions.push(s);
      return s;
    }
  } : {};
}

test('follows the first of the built-in weather plugin\'s locations', () => {
  fakePebble();
  const w = load('app_weather.js');
  let changes = 0;
  w.start(() => { changes++; });
  assert.equal(w.status(), 'waiting');
  assert.equal(subscriptions.length, 1);
  const request = subscriptions[0].request;
  assert.equal(request.category, 'weather');
  assert.equal(request.item, 'location');
  assert.equal(request.plugin, '00000000-0000-0000-0001-000000000002');
  assert.ok(request.properties.indexOf('hourly_condition_code') >= 0);
  assert.equal(request.iconPixelSize, undefined);   // no glyphs: they cost the most

  request.onData({ instances: [place({ temp: 4 }), place({ name: 'London', temp: 11 })] });
  assert.equal(changes, 1);
  assert.equal(w.status(), 'ok');
  assert.equal(w.place(), 'Stockholm');
  assert.equal(w.current(at(11, 10)).WEATHER_TEMP, 40);

  request.onData({ instances: [] });
  assert.equal(w.status(), 'NO_LOCATIONS');
  assert.equal(w.current(at(11, 10)), null);

  request.onError({ code: 'PERMISSION_DENIED', message: 'no' });
  assert.equal(w.status(), 'PERMISSION_DENIED');
  assert.equal(changes, 3);

  w.stop();
  assert.equal(subscriptions[0].active, false);
  assert.equal(w.status(), null);
});

test('an empty first answer may be the Pebble app still loading', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  fakePebble();
  const w = load('app_weather.js');
  let changes = 0;
  w.start(() => { changes++; });
  subscriptions[0].request.onData({ instances: [] });
  assert.equal(w.status(), 'waiting');
  subscriptions[0].request.onData({ instances: [place()] });
  assert.equal(w.status(), 'ok');
  assert.equal(changes, 1);

  fakePebble();
  const w2 = load('app_weather.js');
  w2.start(() => {});
  subscriptions[0].request.onData({ instances: [] });
  t.mock.timers.tick(20 * 1000);
  assert.equal(w2.status(), 'NO_LOCATIONS');
});

test('no plugin API, or no answer, means no weather from the Pebble app', (t) => {
  fakePebble(false);
  let w = load('app_weather.js');
  w.start(() => {});
  assert.equal(w.status(), 'NO_API');

  t.mock.timers.enable({ apis: ['setTimeout'] });
  fakePebble();
  w = load('app_weather.js');
  let changes = 0;
  w.start(() => { changes++; });
  t.mock.timers.tick(19 * 1000);
  assert.equal(w.status(), 'waiting');
  t.mock.timers.tick(1000);
  assert.equal(w.status(), 'NO_ANSWER');
  assert.equal(changes, 1);
  // It still counts if it answers late.
  subscriptions[0].request.onData({ instances: [place()] });
  assert.equal(w.status(), 'ok');
});

// --- index.js: which weather the watch gets ------------------------------------

// Loads index.js with a fake phone. MET Norway (weather.js) is stubbed: each
// fetch answers with a reading whose temperature is `metTemp`.
function phone({ settings = {}, withApi = true } = {}) {
  fakePebble(withApi);
  const handlers = {};
  const sent = [];
  const metFetches = [];
  const storage = {};
  global.localStorage = {
    getItem: (k) => (k in storage ? storage[k] : null),
    setItem: (k, v) => { storage[k] = String(v); }
  };
  storage['ptw1-settings'] = JSON.stringify(Object.assign({ SLOT3: 3 }, settings));
  const opened = [];
  Object.assign(global.Pebble, {
    openURL: (url) => { opened.push(decodeURIComponent(url).replace(/&#39;/g, "'")); },
    addEventListener: (name, fn) => { handlers[name] = fn; },
    sendAppMessage: (message, ok) => { sent.push(message); ok(); },
    getActiveWatchInfo: () => ({ platform: 'emery' })
  });
  const weatherPath = require.resolve(path.join(SRC, 'weather.js'));
  load('weather.js');   // into the cache, where a fake replaces it
  require.cache[weatherPath].exports = {
    resolvedCity: () => null,
    fetch: (city, onReading) => {
      metFetches.push(city);
      onReading({ WEATHER_TEMP: -55, WEATHER_CONDITION: C.SNOW });
    }
  };
  load('app_weather.js');
  load('index.js');
  return {
    handlers,
    weather: () => sent.filter((m) => 'WEATHER_TEMP' in m),
    none: () => sent.filter((m) => 'WEATHER_NONE' in m),
    sent,
    metFetches,
    status: () => JSON.parse(storage['ptw1-weather-status'] || 'null'),
    // The settings page's line about the Pebble app's weather.
    settingsLine: () => {
      handlers.showConfiguration();
      const page = opened[opened.length - 1];
      const m = /<div id="source0">(?:<div class="note">[^<]*<\/div>)(<div class="note">[^<]*<\/div>)?/.exec(page);
      return m && m[1] ? m[1].replace(/<[^>]*>/g, '') : '';
    },
    plugin: () => subscriptions[subscriptions.length - 1]
  };
}

test.afterEach(() => {
  delete require.cache[require.resolve(path.join(SRC, 'weather.js'))];
});

test('the watch gets the Pebble app\'s weather, resent only when it changes', () => {
  const p = phone();
  p.handlers.ready();
  assert.equal(p.weather().length, 0);   // waiting for the Pebble app
  p.handlers.appmessage({ payload: { WEATHER_REQUEST: 1 } });
  assert.equal(p.weather().length, 0);
  p.plugin().request.onData({ instances: [place({ temp: 4 })] });
  assert.equal(p.weather().length, 1);
  assert.equal(p.weather()[0].WEATHER_TEMP, 40);
  assert.equal(p.status().source, 'app');
  assert.equal(p.status().place, 'Stockholm');
  assert.equal(p.status().temp, '4°C');

  p.plugin().request.onData({ instances: [place({ temp: 4 })] });   // the same again
  assert.equal(p.weather().length, 1);
  p.plugin().request.onData({ instances: [place({ temp: 5 })] });
  assert.equal(p.weather().length, 2);
  p.handlers.appmessage({ payload: { WEATHER_REQUEST: 1 } });       // the watch asks: always
  assert.equal(p.weather().length, 3);
  assert.equal(p.metFetches.length, 0);
});

test('no weather on the watch, not MET Norway\'s, while the Pebble app has none to give', () => {
  const p = phone();
  p.handlers.ready();
  p.plugin().request.onError({ code: 'PLUGIN_UNAVAILABLE' });
  assert.deepEqual(p.sent, [{ WEATHER_NONE: 1 }]);
  assert.deepEqual(p.status(), { source: 'none', reason: 'PLUGIN_UNAVAILABLE' });
  p.plugin().request.onError({ code: 'PLUGIN_UNAVAILABLE' });   // nothing new
  assert.equal(p.none().length, 1);
  p.handlers.appmessage({ payload: { WEATHER_REQUEST: 1 } });   // the watch asks: it hears again
  assert.equal(p.none().length, 2);
  // Plugins turned on: the Pebble app's weather arrives by itself.
  p.plugin().request.onData({ instances: [place({ temp: 4 })] });
  assert.equal(p.weather().length, 1);
  assert.equal(p.weather()[0].WEATHER_TEMP, 40);
  // And goes again if the Pebble app loses it.
  p.plugin().request.onData({ instances: [] });
  assert.equal(p.none().length, 3);
  assert.equal(p.metFetches.length, 0);

  const noApi = phone({ withApi: false });
  noApi.handlers.ready();
  assert.deepEqual(noApi.sent, [{ WEATHER_NONE: 1 }]);
  assert.deepEqual(noApi.status(), { source: 'none', reason: 'NO_API' });
  assert.equal(noApi.metFetches.length, 0);
});

test('MET Norway when chosen, without asking the Pebble app', () => {
  const p = phone({ settings: { WEATHER_SOURCE: 1, CITY: 'Göteborg' } });
  p.handlers.ready();
  assert.equal(subscriptions.length, 0);
  assert.deepEqual(p.metFetches, ['Göteborg']);
  assert.deepEqual(p.status(), { source: 'met' });
});

test('switching the source in the settings', () => {
  const p = phone({ settings: { WEATHER_SOURCE: 1 } });
  p.handlers.ready();
  assert.equal(p.metFetches.length, 1);
  p.handlers.webviewclosed({ response: JSON.stringify({ WEATHER_SOURCE: 0 }) });
  assert.equal(subscriptions.length, 1);
  p.plugin().request.onData({ instances: [place({ temp: 4 })] });
  assert.equal(p.weather().pop().WEATHER_TEMP, 40);
  assert.equal(p.metFetches.length, 1);
  p.handlers.webviewclosed({ response: JSON.stringify({ WEATHER_SOURCE: 1 }) });
  assert.equal(subscriptions[0].active, false);
  assert.equal(p.metFetches.length, 2);
});

test('the settings page says what the Pebble app\'s weather is doing', () => {
  const p = phone();
  p.handlers.ready();
  assert.match(p.settingsLine(), /^Waiting for the Pebble app's weather/);
  p.plugin().request.onData({ instances: [place({ temp: 4, code: 'light_snow' })] });
  assert.match(p.settingsLine(),
    /^Showing the Pebble app's weather for Stockholm\. At \d\d:\d\d it said: light_snow, 4°C\. Next rain or snow: snow now\.$/);
  p.plugin().request.onError({ code: 'PERMISSION_DENIED' });
  assert.equal(p.settingsLine(), "No weather on the watch: the Pebble app hasn't allowed PTW1 to read it.");
});

test('during the pause hours nothing is sent, but the settings page still knows', () => {
  const hour = new Date().getHours();
  const p = phone({ settings: { WEATHER_PAUSE_START: hour, WEATHER_PAUSE_END: (hour + 1) % 24 } });
  p.handlers.ready();
  p.plugin().request.onData({ instances: [place({ temp: 4 })] });
  assert.equal(p.sent.length, 0);
  assert.equal(p.status().source, 'app');
  assert.match(p.settingsLine(), /Weather updates are paused at this hour/);
  p.handlers.webviewclosed({ response: JSON.stringify({}) });   // saving the settings: sent
  assert.equal(p.weather().length, 1);
  p.handlers.appmessage({ payload: { WEATHER_REQUEST: 1 } });   // the watch asks anyway: answered
  assert.equal(p.weather().length, 2);
});

test('the settings page lists the coming days the Pebble app gave', () => {
  global.Pebble = {};
  const config = load('config.js');
  const settings = { WEATHER_SOURCE: 0, WEATHER_PAUSE_START: 0, WEATHER_PAUSE_END: 0, CITY: '' };
  const status = {
    source: 'app', place: 'Stockholm', condition: 'Partly cloudy', temp: '-1°C', at: at(12, 0, 46),
    next: C.SNOW, nextTime: at(13, 6),
    days: [[at(13, 12), 'light_snow'], [at(14, 12), 'cloudy']], used: true, paused: false
  };
  const page = decodeURIComponent(config.url(settings, null, status)).replace(/&#39;/g, "'");
  assert.match(page, /At 00:46 it said: Partly cloudy, -1°C; coming days: Sun light snow, Mon cloudy\. Next rain or snow: snow tomorrow at 06:00\./);
});
