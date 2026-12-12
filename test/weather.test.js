// Tests for src/pkjs/weather.js, against recorded MET Norway responses and
// made-up ones. Run with `node --test test/` (Node 18 or later, nothing to
// install).
//
// The phone's XMLHttpRequest, localStorage, location and clock are faked; a
// test's `server(url, requestHeaders)` answers each request synchronously, or
// with `{ network: true }` fails it as if the phone were offline.

// "Today" for the high and low is a local day; fix the time zone so it is the
// same everywhere (UTC+1 in December).
process.env.TZ = 'Europe/Stockholm';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const C = {
  UNKNOWN: 0, CLEAR_DAY: 1, CLEAR_NIGHT: 2, PARTLY_DAY: 3, PARTLY_NIGHT: 4,
  CLOUDY: 5, FOG: 6, RAIN: 7, SNOW: 8, THUNDER: 9
};
const USER_AGENT = 'PTW1/1.0 github.com/felix-bohlin/ptw1';
const MINUTE = 60;
const HOUR = 60 * MINUTE;

// --- Fake phone -------------------------------------------------------------

let now = 0;              // seconds
let server = null;        // (url, requestHeaders) -> { status, body, headers }
let requests = [];        // { url, headers }
let logs = [];
let located = 0;          // times the phone's location was asked for

const realNow = Date.now;
Date.now = () => now * 1000;
test.after(() => { Date.now = realNow; });

global.localStorage = {
  data: {},
  getItem(key) { return key in this.data ? this.data[key] : null; },
  setItem(key, value) { this.data[key] = String(value); }
};
Object.defineProperty(global, 'navigator', {
  configurable: true,
  value: {
    language: 'sv-SE',
    geolocation: {
      getCurrentPosition(ok) {
        located++;
        ok({ coords: { latitude: 57.71, longitude: 11.97 } });
      }
    }
  }
});
global.XMLHttpRequest = function () {
  const headers = {};
  this.open = (method, url) => { this.url = url; };
  this.setRequestHeader = (name, value) => { headers[name] = value; };
  this.getResponseHeader = (name) => (this.responseHeaders || {})[name.toLowerCase()] || null;
  this.send = () => {
    requests.push({ url: this.url, headers });
    const answer = server(this.url, headers);
    if (answer.network) {
      this.onerror();
      return;
    }
    this.status = answer.status;
    this.responseText = typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body);
    this.responseHeaders = answer.headers || {};
    this.onload();
  };
};

const weather = require('../src/pkjs/weather.js');

// A fresh phone at `iso` (UTC): nothing cached, no requests made.
function reset(iso) {
  now = Math.floor(Date.parse(iso) / 1000);
  localStorage.data = {};
  requests = [];
  logs = [];
  located = 0;
}

// Fetches the weather for `city` (the phone's location if empty): the reading,
// or { error }. The fake server answers at once, so this is synchronous.
function fetchResult(city = '') {
  let result;
  const log = console.log;
  console.log = (message) => logs.push(String(message));
  try {
    weather.fetch(city, (reading) => { result = reading; }, (error) => { result = { error }; });
  } finally {
    console.log = log;
  }
  assert.ok(result, 'no answer');
  return result;
}

function fetchReading(city) {
  const result = fetchResult(city);
  assert.equal(result.error, undefined);
  return result;
}

function cacheEntry() {
  return JSON.parse(localStorage.data['ptw1-forecast-v2']);
}

const isNowcast = (url) => url.includes('/nowcast/');

// --- Made-up MET Norway responses --------------------------------------------

const iso = (t) => new Date(t * 1000).toISOString().replace('.000Z', 'Z');

// Locationforecast with hourly steps for 60 hours, then 6-hourly. `symbol(h)`,
// `chance(h)` and `tempAt(h)` (both optional) describe hour `h` from the
// current hour.
function forecast({ symbol, chance, temp = 2, tempAt = () => temp }) {
  const hour = now - (now % HOUR);
  const period = (h) => ({
    summary: { symbol_code: symbol(h) },
    details: chance ? { probability_of_precipitation: chance(h) } : {}
  });
  const timeseries = [];
  for (let h = -1; h < 60; h++) {
    timeseries.push({
      time: iso(hour + h * HOUR),
      data: { instant: { details: { air_temperature: tempAt(h) } }, next_1_hours: period(h), next_6_hours: period(h) }
    });
  }
  for (let h = 60; h < 240; h += 6) {
    timeseries.push({
      time: iso(hour + h * HOUR),
      data: { instant: { details: { air_temperature: tempAt(h) } }, next_6_hours: period(h) }
    });
  }
  return { properties: { timeseries } };
}

// Nowcast with 5-minute steps from now; `rate(k)` is step k's mm/h.
function nowcast({ rate = () => 0, symbol = 'cloudy', temp = 2, coverage = 'ok' }) {
  const first = now - (now % (5 * MINUTE));
  const timeseries = [];
  for (let k = 0; k < 23; k++) {
    const data = { instant: { details: { precipitation_rate: rate(k) } } };
    if (k === 0) {
      data.instant.details.air_temperature = temp;
      data.next_1_hours = { summary: { symbol_code: symbol } };
    }
    timeseries.push({ time: iso(first + k * 5 * MINUTE), data });
  }
  return { properties: { meta: { radar_coverage: coverage }, timeseries } };
}

// Answers with the made-up forecast and nowcast.
function serve(forecastOptions, nowcastOptions = {}) {
  server = (url) => ({
    status: 200,
    body: isNowcast(url) ? nowcast(nowcastOptions) : forecast(forecastOptions)
  });
}

// A reading at noon-ish, from the made-up responses.
function readingFor(forecastOptions, nowcastOptions) {
  reset('2026-12-11T12:07:00Z');
  serve(forecastOptions, nowcastOptions);
  return fetchReading();
}

const minutesAhead = (reading) => (reading.WEATHER_NEXT_TIME - now) / MINUTE;

// --- Recorded responses ------------------------------------------------------

const fixture = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name)));

test('recorded Göteborg: requests, temperature and condition', () => {
  reset('2026-12-11T09:05:30Z');
  server = (url) => isNowcast(url)
    ? { status: 200, body: fixture('goteborg-nowcast-0905Z.json') }
    : { status: 200, body: fixture('goteborg-compact-0905Z.json') };
  const reading = fetchReading();
  assert.equal(requests.length, 2);
  assert.ok(requests[0].url.endsWith('/locationforecast/2.0/complete?lat=57.71&lon=11.97'), requests[0].url);
  assert.ok(requests[1].url.endsWith('/nowcast/2.0/complete?lat=57.71&lon=11.97'), requests[1].url);
  for (const request of requests) {
    assert.equal(request.headers['User-Agent'], USER_AGENT);
  }
  assert.equal(reading.WEATHER_TEMP, -32);           // the nowcast's temperature
  assert.equal(reading.WEATHER_CONDITION, C.PARTLY_DAY);
});

test('recorded Stockholm, dry: nothing ahead at a 50% chance', () => {
  reset('2026-12-11T13:41:28Z');
  server = (url) => ({
    status: 200,
    body: fixture(isNowcast(url) ? 'stockholm-nowcast-1341Z.json' : 'stockholm-complete-1341Z.json')
  });
  const reading = fetchReading();
  assert.equal(reading.WEATHER_CONDITION, C.CLOUDY);
  assert.equal(reading.WEATHER_NEXT_CONDITION, C.UNKNOWN);
});

test('recorded Helsinki: light snow on radar in about half an hour', () => {
  reset('2026-12-11T13:41:28Z');
  server = (url) => ({
    status: 200,
    body: fixture(isNowcast(url) ? 'helsinki-nowcast-1342Z.json' : 'helsinki-complete-1342Z.json')
  });
  const reading = fetchReading();
  assert.equal(reading.WEATHER_CONDITION, C.CLOUDY);
  assert.equal(reading.WEATHER_NEXT_CONDITION, C.SNOW);
  assert.equal(Math.round(minutesAhead(reading)), 29);
});

// --- Radar --------------------------------------------------------------------

test('model snow the radar does not see is not shown', () => {
  const reading = readingFor({ symbol: (h) => (h < 1 ? 'lightsnow' : 'cloudy') });
  assert.equal(reading.WEATHER_CONDITION, C.CLOUDY);
  assert.equal(reading.WEATHER_NEXT_CONDITION, C.UNKNOWN);
});

test('model snow lasting past the radar starts when the radar ends', () => {
  const reading = readingFor({ symbol: (h) => (h < 4 ? 'snow' : 'cloudy') });
  assert.equal(reading.WEATHER_CONDITION, C.CLOUDY);
  assert.equal(reading.WEATHER_NEXT_CONDITION, C.SNOW);
  assert.ok(minutesAhead(reading) > 110);
});

test('radar rain now', () => {
  const reading = readingFor({ symbol: () => 'cloudy' }, { rate: () => 0.4, temp: 3 });
  assert.equal(reading.WEATHER_CONDITION, C.RAIN);
  assert.ok(reading.WEATHER_NEXT_TIME <= now);
});

test('radar precipitation at or below 0 °C is snow', () => {
  const reading = readingFor({ symbol: () => 'cloudy' }, { rate: () => 0.4, temp: -2 });
  assert.equal(reading.WEATHER_CONDITION, C.SNOW);
});

test('radar rain arriving in about 25 minutes', () => {
  const reading = readingFor({ symbol: () => 'partlycloudy_day' }, { rate: (k) => (k >= 5 ? 1.2 : 0), temp: 4 });
  assert.equal(reading.WEATHER_NEXT_CONDITION, C.RAIN);
  assert.ok(Math.abs(minutesAhead(reading) - 23) <= 5);
});

test("the nowcast's symbol decides rain or snow before the model's", () => {
  const reading = readingFor({ symbol: () => 'snow' }, { rate: () => 0.3, symbol: 'lightrain', temp: 3 });
  assert.equal(reading.WEATHER_CONDITION, C.RAIN);
});

test('radar traces are left out', () => {
  const blips = readingFor({ symbol: () => 'cloudy' }, { rate: (k) => (k % 4 === 1 ? 0.1 : 0) });
  assert.equal(blips.WEATHER_NEXT_CONDITION, C.UNKNOWN);
  const single = readingFor({ symbol: () => 'cloudy' }, { rate: (k) => (k === 6 ? 0.3 : 0) });
  assert.equal(single.WEATHER_NEXT_CONDITION, C.UNKNOWN);
  const drizzle = readingFor({ symbol: () => 'cloudy' }, { rate: () => 0.1, temp: 3 });
  assert.equal(drizzle.WEATHER_CONDITION, C.CLOUDY);
  assert.equal(drizzle.WEATHER_NEXT_CONDITION, C.UNKNOWN);
});

test('a short heavy shower and steady light rain count', () => {
  const shower = readingFor({ symbol: () => 'cloudy' }, { rate: (k) => (k === 8 || k === 9 ? 2.0 : 0), temp: 4 });
  assert.equal(shower.WEATHER_NEXT_CONDITION, C.RAIN);
  assert.ok(Math.abs(minutesAhead(shower) - 38) <= 5);
  const steady = readingFor({ symbol: () => 'cloudy' }, { rate: (k) => (k >= 12 ? 0.2 : 0), temp: 4 });
  assert.equal(steady.WEATHER_NEXT_CONDITION, C.RAIN);
});

test('without radar coverage the forecast decides', () => {
  const reading = readingFor({ symbol: (h) => (h < 2 ? 'lightrain' : 'cloudy') }, { coverage: 'temporarily unavailable' });
  assert.equal(reading.WEATHER_CONDITION, C.RAIN);
  assert.ok(reading.WEATHER_NEXT_TIME <= now);
});

// --- Forecast symbols and chances ---------------------------------------------

test('sleet counts as rain', () => {
  const reading = readingFor({ symbol: (h) => (h === 5 ? 'sleet' : 'cloudy') });
  assert.equal(reading.WEATHER_NEXT_CONDITION, C.RAIN);
});

test('thunder three days ahead, in the 6-hourly part', () => {
  const reading = readingFor({ symbol: (h) => (h === 72 ? 'rainandthunder' : 'clearsky_day') }, { symbol: 'clearsky_day' });
  assert.equal(reading.WEATHER_CONDITION, C.CLEAR_DAY);
  assert.equal(reading.WEATHER_NEXT_CONDITION, C.THUNDER);
});

test('polar twilight counts as night', () => {
  const reading = readingFor({ symbol: () => 'partlycloudy_night' }, { symbol: 'partlycloudy_polartwilight' });
  assert.equal(reading.WEATHER_CONDITION, C.PARTLY_NIGHT);
});

test('rain under a 50% chance is left out', () => {
  const unlikely = readingFor({
    symbol: (h) => (h >= 4 && h < 8 ? 'lightrain' : 'cloudy'),
    chance: (h) => (h >= 4 && h < 8 ? 30 : 5)
  });
  assert.equal(unlikely.WEATHER_NEXT_CONDITION, C.UNKNOWN);
  const likely = readingFor({
    symbol: (h) => (h >= 4 && h < 8 ? 'lightrain' : 'cloudy'),
    chance: (h) => (h === 6 ? 60 : h >= 4 && h < 8 ? 30 : 5)
  });
  assert.equal(likely.WEATHER_NEXT_CONDITION, C.RAIN);
  assert.equal(likely.WEATHER_NEXT_TIME, now - (now % HOUR) + 6 * HOUR);
});

test('6-hourly snow at a 70% chance counts', () => {
  const reading = readingFor({ symbol: (h) => (h === 90 ? 'snow' : 'cloudy'), chance: (h) => (h === 90 ? 70 : 0) });
  assert.equal(reading.WEATHER_NEXT_CONDITION, C.SNOW);
});

test("the next rain is looked for to the end of the sixth day after today, never on today's weekday", () => {
  // Friday 13:07 in Stockholm. The 6-hourly step from 19:00 next Thursday counts.
  const thursday = readingFor({ symbol: (h) => (h >= 150 ? 'rain' : 'cloudy') });
  assert.equal(thursday.WEATHER_NEXT_CONDITION, C.RAIN);
  assert.equal(new Date(thursday.WEATHER_NEXT_TIME * 1000).getDay(), 4);
  // Rain from 01:00 next Friday is less than a week away, but the watch would
  // show it as FRI on a Friday.
  const friday = readingFor({ symbol: (h) => (h >= 156 ? 'rain' : 'cloudy') });
  assert.equal(friday.WEATHER_NEXT_CONDITION, C.UNKNOWN);
});

test('without radar, rain now at a 30% chance shows as cloudy', () => {
  const reading = readingFor(
    { symbol: (h) => (h < 2 ? 'lightrain' : 'cloudy'), chance: () => 30 },
    { coverage: 'no coverage' }
  );
  assert.equal(reading.WEATHER_CONDITION, C.CLOUDY);
  assert.equal(reading.WEATHER_NEXT_CONDITION, C.UNKNOWN);
});

// --- MET Norway's terms: caching, conditional requests, status codes ----------

test('outside the Nordics: no nowcast, and the forecast is kept for 3 hours', () => {
  reset('2026-12-11T12:07:00Z');
  server = (url) => isNowcast(url)
    ? { status: 422, body: 'Nowcast is only available for the Nordic area' }
    : { status: 200, body: forecast({ symbol: (h) => (h === 3 ? 'rain' : 'fair_day') }) };
  const first = fetchReading();
  assert.equal(first.WEATHER_CONDITION, C.PARTLY_DAY);
  assert.equal(first.WEATHER_NEXT_CONDITION, C.RAIN);
  assert.equal(cacheEntry().nordic, false);

  requests = [];
  now += HOUR;
  const later = fetchReading();
  assert.equal(requests.length, 0);
  assert.equal(later.WEATHER_NEXT_TIME, first.WEATHER_NEXT_TIME);

  requests = [];
  now += 2 * HOUR + MINUTE;
  fetchReading();
  assert.deepEqual(requests.map((r) => isNowcast(r.url)), [false]);
});

test('in the Nordics: the forecast is kept for 30 minutes, the nowcast never', () => {
  reset('2026-12-11T12:07:00Z');
  serve({ symbol: () => 'cloudy' });
  fetchReading();
  requests = [];
  now += 10 * MINUTE;
  fetchReading();
  assert.deepEqual(requests.map((r) => isNowcast(r.url)), [true]);
  requests = [];
  now += 25 * MINUTE;
  fetchReading();
  assert.deepEqual(requests.map((r) => isNowcast(r.url)), [false, true]);
});

test('a throttled nowcast (429) does not mark the place as outside the Nordics', () => {
  reset('2026-12-11T12:07:00Z');
  server = (url) => isNowcast(url)
    ? { status: 429, body: 'slow down' }
    : { status: 200, body: forecast({ symbol: () => 'cloudy' }) };
  fetchReading();
  assert.equal(cacheEntry().nordic, null);
});

test('an unchanged forecast is asked for with If-Modified-Since and kept on 304', () => {
  reset('2026-12-11T12:07:00Z');
  const lastModified = 'Fri, 11 Dec 2026 11:58:00 GMT';
  const body = forecast({ symbol: (h) => (h === 4 ? 'rain' : 'cloudy'), temp: 5 });
  let forecasts = 0;
  server = (url, headers) => {
    if (isNowcast(url)) {
      return { status: 200, body: nowcast({ temp: 5 }) };
    }
    forecasts++;
    if (headers['If-Modified-Since'] === lastModified) {
      return { status: 304, body: '', headers: { expires: 'Fri, 11 Dec 2026 13:05:00 GMT', 'last-modified': lastModified } };
    }
    assert.equal(headers['If-Modified-Since'], undefined);
    return { status: 200, body, headers: { expires: 'Fri, 11 Dec 2026 12:30:00 GMT', 'last-modified': lastModified } };
  };
  const first = fetchReading();
  now += 31 * MINUTE;
  const second = fetchReading();
  assert.equal(forecasts, 2);
  assert.equal(second.WEATHER_NEXT_CONDITION, C.RAIN);
  assert.equal(second.WEATHER_NEXT_TIME, first.WEATHER_NEXT_TIME);
  assert.equal(cacheEntry().fetched, now);
  assert.equal(cacheEntry().expires, Date.parse('2026-12-11T13:05:00Z') / 1000);
  assert.equal(cacheEntry().lastModified, lastModified);

  // Nothing is asked again before the new Expires time.
  forecasts = 0;
  now += 10 * MINUTE;
  fetchReading();
  assert.equal(forecasts, 0);
});

test('a 304 without Last-Modified keeps the earlier one', () => {
  reset('2026-12-11T12:07:00Z');
  let forecasts = 0;
  server = (url) => {
    if (isNowcast(url)) {
      return { status: 200, body: nowcast({}) };
    }
    return forecasts++ === 0
      ? { status: 200, body: forecast({ symbol: () => 'cloudy' }), headers: { 'last-modified': 'X' } }
      : { status: 304, body: '' };
  };
  fetchReading();
  now += 31 * MINUTE;
  fetchReading();
  assert.equal(cacheEntry().lastModified, 'X');
});

test('a deprecated product version (203) still works and is logged', () => {
  reset('2026-12-11T12:07:00Z');
  server = (url) => ({
    status: 203,
    body: isNowcast(url) ? nowcast({}) : forecast({ symbol: () => 'fog' })
  });
  const reading = fetchReading();
  assert.equal(reading.WEATHER_CONDITION, C.CLOUDY);
  assert.ok(logs.some((m) => m.includes('locationforecast/2.0/complete is deprecated')), logs.join(' | '));
  assert.ok(logs.some((m) => m.includes('nowcast/2.0/complete is deprecated')), logs.join(' | '));
});

// --- Today's high and low ------------------------------------------------------

const localMidnight = (iso) => Date.parse(iso) / 1000;

test("today's high and low come from the hours left today and the temperature now", () => {
  reset('2026-12-11T09:05:00Z');                     // 10:05 in Stockholm
  serve({ symbol: () => 'cloudy', tempAt: (h) => h }, { temp: 2 });
  const reading = fetchReading();
  // Hours from 08:00Z (the one in progress, h = -1) to 22:00Z (h = 13) are today.
  assert.equal(reading.WEATHER_HIGH, 130);
  assert.equal(reading.WEATHER_LOW, -10);
  assert.equal(reading.WEATHER_DAY, localMidnight('2026-12-10T23:00:00Z'));
});

test("today's high and low remember earlier hours and measured temperatures", () => {
  reset('2026-12-11T09:05:00Z');
  serve({ symbol: () => 'cloudy', tempAt: (h) => h }, { temp: 2 });
  fetchReading();
  // Two hours on, a forecast of 5 degrees all day: the morning's -1 and 0 for
  // hours now past still count, the afternoon's old 13 does not.
  now += 2 * HOUR;
  serve({ symbol: () => 'cloudy', temp: 5 }, { temp: 4 });
  let reading = fetchReading();
  assert.equal(reading.WEATHER_HIGH, 50);
  assert.equal(reading.WEATHER_LOW, -10);
  // A measured temperature above the forecast raises the high, and it stays.
  now += HOUR;
  serve({ symbol: () => 'cloudy', temp: 5 }, { temp: 7.3 });
  reading = fetchReading();
  assert.equal(reading.WEATHER_HIGH, 73);
  now += HOUR;
  serve({ symbol: () => 'cloudy', temp: 5 }, { temp: 5 });
  reading = fetchReading();
  assert.equal(reading.WEATHER_HIGH, 73);
});

test("today's high and low start over at local midnight", () => {
  reset('2026-12-11T20:05:00Z');
  serve({ symbol: () => 'cloudy', temp: -8 }, { temp: -8 });
  fetchReading();
  now = Date.parse('2026-12-11T23:35:00Z') / 1000;    // 00:35 on the 12th in Stockholm
  serve({ symbol: () => 'cloudy', temp: 3 }, { temp: 1 });
  const reading = fetchReading();
  assert.equal(reading.WEATHER_DAY, localMidnight('2026-12-11T23:00:00Z'));
  assert.equal(reading.WEATHER_HIGH, 30);
  assert.equal(reading.WEATHER_LOW, 10);
});

// --- City ---------------------------------------------------------------------

const isGeocoding = (url) => url.includes('geocoding-api.open-meteo.com');
const GOTEBORG = {
  name: 'Göteborg', latitude: 57.70716, longitude: 11.96679, country_code: 'SE',
  feature_code: 'PPLA', population: 572799
};

// Answers city searches with `places(url)` (or a failure), and MET Norway as usual.
function serveCity(places) {
  const met = server;
  server = (url, headers) => {
    if (!isGeocoding(url)) {
      return met(url, headers);
    }
    const answer = places(url);
    return Array.isArray(answer) ? { status: 200, body: { results: answer } } : answer;
  };
}

test("a city's weather is for the city, not the phone, and the lookup is kept", () => {
  reset('2026-12-11T12:07:00Z');
  serve({ symbol: () => 'cloudy' });
  serveCity(() => [{ name: 'Göteborg Landvetter', feature_code: 'AIRP', population: 0 }, GOTEBORG]);
  fetchReading('Göteborg');
  assert.equal(located, 0);
  assert.ok(requests.some((r) => r.url.includes('lat=57.71&lon=11.97')));
  assert.deepEqual(weather.resolvedCity('Göteborg').label, 'Göteborg, SE');
  requests = [];
  fetchReading('göteborg');
  assert.equal(requests.filter((r) => isGeocoding(r.url)).length, 0);
});

test("a city that doesn't exist uses the phone's location, and says so", () => {
  reset('2026-12-11T12:07:00Z');
  serve({ symbol: () => 'cloudy' });
  serveCity(() => []);
  fetchReading('Gotheburgh');
  assert.equal(located, 1);
  // Searched in Swedish, then English.
  assert.equal(requests.filter((r) => isGeocoding(r.url)).length, 2);
  assert.deepEqual(weather.resolvedCity('Gotheburgh'), { notFound: true });
});

test("a city that can't be looked up gives no weather, not the phone's location's", () => {
  for (const failure of [{ network: true }, { status: 503, body: 'busy' }]) {
    reset('2026-12-11T12:07:00Z');
    serve({ symbol: () => 'cloudy' });
    serveCity(() => failure);
    const result = fetchResult('Göteborg');
    assert.match(result.error, /city lookup failed/);
    assert.equal(located, 0);
    assert.equal(requests.filter((r) => r.url.includes('api.met.no')).length, 0);
    // Not remembered as missing: it is looked up again next time.
    assert.equal(weather.resolvedCity('Göteborg'), null);
  }
  // Failing only on the second search, in English, is a failure too.
  reset('2026-12-11T12:07:00Z');
  serve({ symbol: () => 'cloudy' });
  serveCity((url) => (url.includes('language=en') ? { network: true } : []));
  assert.match(fetchResult('Göteborg').error, /city lookup failed/);
  assert.equal(located, 0);
});
