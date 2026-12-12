// What the phone-side modules share: the watch's weather conditions and how
// far ahead to look for rain or snow, local days, and stored JSON.
// ES5 for every PebbleKit JS runtime.

// Keep in sync with WeatherCondition in src/c/weather.h.
var CONDITION = {
  UNKNOWN: 0,
  CLEAR_DAY: 1,
  CLEAR_NIGHT: 2,
  PARTLY_DAY: 3,
  PARTLY_NIGHT: 4,
  CLOUDY: 5,
  FOG: 6,
  RAIN: 7,
  SNOW: 8,
  THUNDER: 9
};

// The conditions the next-rain-or-snow slots look out for (weather_is_bad() in
// src/c/weather.c).
function isBad(cond) {
  return cond === CONDITION.RAIN || cond === CONDITION.SNOW || cond === CONDITION.THUNDER;
}

// Local midnight (seconds) starting the day `days` (0 if left out) after the
// one containing `t` (seconds).
function midnight(t, days) {
  var d = new Date(t * 1000);
  return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate() + (days || 0)).getTime() /
    1000);
}

// How far ahead to look for the next rain or snow, from `now` (seconds): to the
// end of the sixth day after today. The watch names the weekday for anything a
// day or more away, and this keeps that weekday from being today's.
function forecastEnd(now) {
  return midnight(now, 7);
}

// The JSON stored under `key`, or null if there is none or it doesn't parse.
function readJSON(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch (e) {
    return null;
  }
}

module.exports = {
  CONDITION: CONDITION,
  isBad: isBad,
  midnight: midnight,
  forecastEnd: forecastEnd,
  readJSON: readJSON
};
