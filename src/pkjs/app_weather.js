// The Pebble app's own weather: the same readings, for the same place, as the
// watch's Weather app.
//
// The Pebble app fetches the weather for the watch's Weather app (from its own
// weather service, or from the weather plugin chosen in its settings) and
// serves what it fetched to watchfaces through its plugin API, as
// `weather/location`: one instance per weather location, in the user's order,
// the first being the one the Weather app opens on. Its built-in weather plugin
// does no fetching of its own, so following it costs no network traffic.
//
// Needs the Pebble app's plugin API (Pebble.subscribeToSource), a preview that
// is off until the user turns plugins on in the Pebble app. ES5 for every
// PebbleKit JS runtime.

var CONDITION = require('./weather').CONDITION;

// The Pebble app's built-in weather plugin, asked for by name so that another
// plugin serving weather can't answer instead: this one serves exactly what
// the watch's Weather app shows.
var BUILT_IN_WEATHER = '00000000-0000-0000-0001-000000000002';

var PROPERTIES = ['name', 'temperature', 'high', 'low', 'condition', 'condition_code', 'sunrise',
  'sunset', 'utc_offset', 'hourly_condition_code', 'daily_condition_code'];

var HOUR = 60 * 60;
var DAY = 24 * HOUR;
// How far ahead to look for bad weather (see FORECAST_DAYS in weather.js).
var FORECAST_DAYS = 7;
// The hours on the Weather app's hourly dial: this one and the next 11.
var DIAL_HOURS = 12;
// How long to wait for the Pebble app's weather before saying there is none.
var ANSWER_TIMEOUT_MS = 20 * 1000;

// The plugin's condition codes, the fixed set the Pebble app publishes. Rain
// and snow together count as rain, as sleet does in weather.js.
var CODES = {
  sun: 'clear',
  partly_cloudy: 'partly',
  cloudy: CONDITION.CLOUDY,
  light_rain: CONDITION.RAIN,
  heavy_rain: CONDITION.RAIN,
  rain_and_snow: CONDITION.RAIN,
  light_snow: CONDITION.SNOW,
  heavy_snow: CONDITION.SNOW
};

function condition(code, night) {
  var c = CODES[code];
  if (c === 'clear') {
    return night ? CONDITION.CLEAR_NIGHT : CONDITION.CLEAR_DAY;
  }
  if (c === 'partly') {
    return night ? CONDITION.PARTLY_NIGHT : CONDITION.PARTLY_DAY;
  }
  return c || CONDITION.UNKNOWN;
}

function isBad(cond) {
  return cond === CONDITION.RAIN || cond === CONDITION.SNOW || cond === CONDITION.THUNDER;
}

function property(instance, name) {
  return (instance && instance.properties && instance.properties[name]) || null;
}

function text(instance, name, shape) {
  var p = property(instance, name);
  var t = p && (shape ? p[shape] : p.longText || p.shortText);
  return t && typeof t.text === 'string' ? t.text : '';
}

function number(instance, name) {
  var p = property(instance, name);
  var n = p && (p.numericValue || p.timestamp);
  return n && typeof n.value === 'number' ? n : null;
}

// A temperature in tenths of a degree Celsius, whichever unit the Pebble app
// is set to; null if there is none.
function tenthsC(instance, name) {
  var n = number(instance, name);
  if (!n || Math.abs(n.value) > 200) {
    return null;  // none, or a placeholder for one
  }
  var celsius = /F/.test(n.unit || '') ? (n.value - 32) * 5 / 9 : n.value;
  return Math.round(celsius * 10);
}

// A series property as { start, step, values }, or null.
function series(instance, name, shape) {
  var p = property(instance, name);
  var s = p && p.series;
  var values = s && s[shape] && s[shape].values;
  if (!s || typeof s.start !== 'number' || !(s.stepSec > 0) || !values || !values.length) {
    return null;
  }
  return { start: s.start, step: s.stepSec, values: values };
}

// Seconds since midnight at the place, or in the phone's time zone if the
// Pebble app doesn't give the place's.
function timeOfDay(instance, t) {
  var offset = number(instance, 'utc_offset');
  var offsetSec = offset ? offset.value * 60 : -new Date(t * 1000).getTimezoneOffset() * 60;
  return (((t + offsetSec) % DAY) + DAY) % DAY;
}

// Whether `now` is between sunset and sunrise. Today's sunrise and sunset
// serve for any day, since they change by only minutes from one to the next.
// Day where the Pebble app has neither.
function isNight(instance, now) {
  var sunrise = number(instance, 'sunrise'), sunset = number(instance, 'sunset');
  if (!sunrise || !sunset) {
    return false;
  }
  var rise = timeOfDay(instance, sunrise.value), set = timeOfDay(instance, sunset.value);
  var t = timeOfDay(instance, now);
  // Sunset can fall after midnight in summer in the far north.
  return rise < set ? (t < rise || t >= set) : (t >= set && t < rise);
}

// The first hour in [from, to) that the hours show rain or snow for, after
// the current one (whose weather is the current condition): { condition, time }
// or null.
function badHour(hours, now, from, to) {
  if (!hours) {
    return null;
  }
  var next = hours.start + (Math.floor((now - hours.start) / hours.step) + 1) * hours.step;
  for (var i = 0; i < hours.values.length; i++) {
    var t = hours.start + i * hours.step;
    var cond = condition(hours.values[i], false);
    if (t >= Math.max(from, next) && t < to && isBad(cond)) {
      return { condition: cond, time: t };
    }
  }
  return null;
}

// The next rain or snow as the watch's Weather app shows it: now, if the
// current condition is rain or snow; else the first rainy or snowy hour on its
// hourly dial, which shows this hour and the next 11 (into tomorrow after
// midnight); else the first day from tomorrow, up to a week ahead, that its
// main screen shows rain or snow for. Past the dial each day's forecast
// decides, not its hours: they only say when the rain or snow starts that day,
// at the first such hour, or else at noon. The rest of today, past the dial,
// isn't shown and doesn't count. Without day forecasts the hours alone decide.
// Null if none.
function nextBad(instance, current, now) {
  if (isBad(current)) {
    return { condition: current, time: now - now % HOUR };
  }
  var limit = now + FORECAST_DAYS * DAY;
  var hours = series(instance, 'hourly_condition_code', 'longText');
  var days = series(instance, 'daily_condition_code', 'longText');
  if (hours) {
    var thisHour = hours.start + Math.floor((now - hours.start) / hours.step) * hours.step;
    var dial = badHour(hours, now, now, days ? thisHour + DIAL_HOURS * HOUR : limit);
    if (dial || !days) {
      return dial;
    }
  }
  if (!days) {
    return null;
  }
  for (var d = 0; d < days.values.length; d++) {
    var dayStart = days.start + d * days.step;
    var dayCond = condition(days.values[d], false);
    if (dayStart <= now || !isBad(dayCond)) {
      continue;  // today or earlier, or a dry day
    }
    if (dayStart + days.step / 2 >= limit) {
      return null;  // a week ahead, as the noon its time would be
    }
    var hour = badHour(hours, now, dayStart, dayStart + days.step);
    return { condition: dayCond, time: hour ? hour.time : dayStart + days.step / 2 };
  }
  return null;
}

// The day forecasts from tomorrow on, as the Weather app's main screen lists
// them, for the settings page: [[noon (seconds), condition code], ...].
function comingDays(instance, now, count) {
  var days = series(instance, 'daily_condition_code', 'longText');
  var out = [];
  for (var d = 0; days && d < days.values.length && out.length < count; d++) {
    var dayStart = days.start + d * days.step;
    if (dayStart > now) {
      out.push([dayStart + days.step / 2, String(days.values[d] || 'unknown')]);
    }
  }
  return out;
}

// Local midnight (seconds) starting the day `t` falls in.
function midnight(t) {
  var d = new Date(t * 1000);
  return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 1000);
}

// The day the high and low are for: the day the Pebble app fetched the weather,
// which its series start on, as the phone's local midnight. Today if it gives
// no series.
function forecastDay(instance, now) {
  var s = series(instance, 'hourly_condition_code', 'longText') ||
    series(instance, 'daily_condition_code', 'longText');
  return midnight(s ? s.start + 12 * HOUR : now);
}

// The watch's reading for `now` (seconds) from a `weather/location` instance,
// in the form weather.js gives it; null if the instance has no temperature.
function reading(instance, now) {
  var temp = tenthsC(instance, 'temperature');
  if (temp === null) {
    return null;
  }
  var current = condition(text(instance, 'condition_code'), isNight(instance, now));
  var next = nextBad(instance, current, now);
  var out = {
    WEATHER_TEMP: temp,
    WEATHER_CONDITION: current,
    WEATHER_NEXT_CONDITION: next ? next.condition : CONDITION.UNKNOWN,
    WEATHER_NEXT_TIME: next ? next.time : 0
  };
  var high = tenthsC(instance, 'high'), low = tenthsC(instance, 'low');
  if (high !== null && low !== null) {
    out.WEATHER_HIGH = high;
    out.WEATHER_LOW = low;
    out.WEATHER_DAY = forecastDay(instance, now);
  }
  return out;
}

// ---------------------------------------------------------------------------

// `status`: 'waiting' for the first answer, 'ok', or why there is no weather:
// 'NO_API' (no plugin API), 'NO_LOCATIONS', 'NO_ANSWER' or the plugin API's
// error code (PLUGIN_UNAVAILABLE, PERMISSION_DENIED, ...).
var state = { subscription: null, timer: null, status: null, instance: null, onChange: null,
  empty: false };

function log(message) {
  console.log('PTW1 app weather: ' + message);
}

function settle(status, instance) {
  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = null;
  }
  state.status = status;
  state.instance = instance;
  if (state.onChange) {
    state.onChange();
  }
}

// Starts following the Pebble app's weather; `onChange()` is called each time
// it changes or turns out to be unavailable, but not if it is known to be
// unavailable straight away: status() says so on return. Does nothing if
// already started.
function start(onChange) {
  if (state.status) {
    return;
  }
  if (typeof Pebble === 'undefined' || typeof Pebble.subscribeToSource !== 'function') {
    log('this Pebble app has no plugin API');
    state.status = 'NO_API';
    return;
  }
  state.onChange = onChange;
  state.status = 'waiting';
  state.timer = setTimeout(function () {
    state.timer = null;
    if (state.status === 'waiting') {
      log(state.empty ? 'no weather locations' : 'no answer');
      settle(state.empty ? 'NO_LOCATIONS' : 'NO_ANSWER', null);
    }
  }, ANSWER_TIMEOUT_MS);
  try {
    state.subscription = subscribe();
  } catch (e) {
    log('could not subscribe: ' + e);
    clearTimeout(state.timer);
    state.timer = null;
    state.status = 'UNKNOWN';   // known straight away, like NO_API
  }
}

function subscribe() {
  return Pebble.subscribeToSource({
    category: 'weather',
    item: 'location',
    plugin: BUILT_IN_WEATHER,
    properties: PROPERTIES,
    onData: function (envelope) {
      var instance = envelope && envelope.instances ? envelope.instances[0] : null;
      if (!instance && state.status === 'waiting') {
        // Perhaps only not loaded yet: give it until the timeout.
        state.empty = true;
        return;
      }
      if (!instance) {
        log('no weather locations');
      }
      settle(instance ? 'ok' : 'NO_LOCATIONS', instance || null);
    },
    onError: function (err) {
      var code = (err && err.code) || 'UNKNOWN';
      log(code + (err && err.message ? ': ' + err.message : ''));
      settle(code, null);
    }
  });
}

function stop() {
  if (state.timer) {
    clearTimeout(state.timer);
  }
  if (state.subscription && typeof state.subscription.unsubscribe === 'function') {
    state.subscription.unsubscribe();
  }
  state = { subscription: null, timer: null, status: null, instance: null, onChange: null,
    empty: false };
}

// null when not started; else 'waiting', 'ok' or why there is no weather.
function status() {
  return state.status;
}

// The weather location's name ("Stockholm"), or ''.
function place() {
  return text(state.instance, 'name');
}

// What the Pebble app says now, as it says it, for the settings page:
// { place, condition ("Light snow"), phrase (its forecast text), temp ("-2°C") }.
function details() {
  var i = state.instance;
  return {
    place: text(i, 'name'),
    condition: text(i, 'condition', 'shortText') || text(i, 'condition_code'),
    phrase: text(i, 'condition', 'longText'),
    temp: text(i, 'temperature', 'shortText'),
    days: comingDays(i, Math.floor(Date.now() / 1000), 4)
  };
}

// The reading for `now` (seconds), or null while there is none.
function current(now) {
  return state.status === 'ok' ? reading(state.instance, now) : null;
}

module.exports = {
  start: start,
  stop: stop,
  status: status,
  place: place,
  details: details,
  current: current,
  // For tests.
  reading: reading,
  BUILT_IN_WEATHER: BUILT_IN_WEATHER
};
