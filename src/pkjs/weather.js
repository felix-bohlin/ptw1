// Fetches the current weather and the next rain, snow or thunder from MET
// Norway (the forecast behind Yr; free, no API key) for either a fixed city or
// the phone's location. In the Nordic countries MET Norway's radar nowcast
// decides whether it is raining or snowing now and in the next two hours.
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

var COORDS_KEY = 'ptw1-last-coords';
var GEOCODE_KEY_PREFIX = 'ptw1-geocode:';
var FORECAST_KEY = 'ptw1-forecast-v2';
var TODAY_KEY = 'ptw1-today';

// The complete variant adds the chance of precipitation (Nordic region).
var FORECAST_URL = 'https://api.met.no/weatherapi/locationforecast/2.0/complete';
var NOWCAST_URL = 'https://api.met.no/weatherapi/nowcast/2.0/complete';
// MET Norway's terms require an identifying User-Agent.
var USER_AGENT = 'PTW1/1.0 github.com/felix-bohlin/ptw1';
// MET Norway's terms: ask for the same place no more often than this.
var NORDIC_MIN_AGE_S = 30 * 60;
var WORLD_MIN_AGE_S = 3 * 60 * 60;
// A forecast hour's rain, snow or thunder counts only at this chance (%) or
// more, where MET Norway gives one.
var MIN_CHANCE = 50;
// Radar precipitation counts only once it averages this much (tenths of a
// mm/h) over this many 5-minute steps, so traces too light to feel don't.
var MIN_RADAR_TENTHS = 2;
var RADAR_AVERAGE_STEPS = 3;

// MET Norway weather symbols ("lightrainshowers_day", "cloudy", ...).
// Sleet counts as rain: it is wet, and a snowflake would promise snow.
function condition(symbol) {
  var parts = String(symbol || '').split('_');
  var name = parts[0], night = parts[1] === 'night' || parts[1] === 'polartwilight';
  if (!name) {
    return CONDITION.UNKNOWN;
  }
  if (/thunder/.test(name)) {
    return CONDITION.THUNDER;
  }
  if (/rain|sleet/.test(name)) {
    return CONDITION.RAIN;
  }
  if (/snow/.test(name)) {
    return CONDITION.SNOW;
  }
  if (name === 'fog') {
    return CONDITION.FOG;
  }
  if (name === 'cloudy') {
    return CONDITION.CLOUDY;
  }
  if (name === 'partlycloudy' || name === 'fair') {
    return night ? CONDITION.PARTLY_NIGHT : CONDITION.PARTLY_DAY;
  }
  if (name === 'clearsky') {
    return night ? CONDITION.CLEAR_NIGHT : CONDITION.CLEAR_DAY;
  }
  return CONDITION.UNKNOWN;
}

// Calls onSuccess(data, xhr) with the parsed JSON, or onError(message, status).
// With `lastModified` (an earlier Last-Modified header), asks for the data only
// if it changed since, and calls onSuccess(null, xhr) if it hasn't.
function getJSON(url, onSuccess, onError, lastModified) {
  var xhr = new XMLHttpRequest();
  xhr.onload = function () {
    if (xhr.status === 304 && lastModified) {
      onSuccess(null, xhr);
      return;
    }
    if (xhr.status === 203) {
      // MET Norway's sign that this version of the product is being retired.
      console.log('PTW1: ' + url.split('?')[0] + ' is deprecated (HTTP 203)');
    }
    if (xhr.status < 200 || xhr.status >= 300) {
      onError('HTTP ' + xhr.status, xhr.status);
      return;
    }
    var data;
    try {
      data = JSON.parse(xhr.responseText);
    } catch (e) {
      onError('bad JSON', xhr.status);
      return;
    }
    onSuccess(data, xhr);
  };
  xhr.onerror = function () {
    onError('network error', 0);
  };
  xhr.open('GET', url);
  if (url.indexOf('https://api.met.no/') === 0) {
    try {
      xhr.setRequestHeader('User-Agent', USER_AGENT);
    } catch (e) {
      // A runtime that refuses to set it sends its own.
    }
  }
  if (lastModified) {
    xhr.setRequestHeader('If-Modified-Since', lastModified);
  }
  xhr.send();
}

function responseHeader(xhr, name) {
  try {
    return xhr.getResponseHeader(name) || null;
  } catch (e) {
    return null;
  }
}

function readJSON(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch (e) {
    return null;
  }
}

function geocodeCacheKey(city) {
  return GEOCODE_KEY_PREFIX + city.toLowerCase();
}

function phoneLanguage() {
  return String(navigator.language || 'en').slice(0, 2).toLowerCase();
}

// The most populous town or city among the results. The search also returns
// mountains, parks and airports, and doesn't rank by population.
function bestPlace(results) {
  var best = null;
  (results || []).forEach(function (r) {
    if (!/^PPL/.test(r.feature_code || '')) {
      return;
    }
    if (!best || (r.population || 0) > (best.population || 0)) {
      best = r;
    }
  });
  return best;
}

function searchCity(city, language, onSuccess, onError) {
  getJSON('https://geocoding-api.open-meteo.com/v1/search?count=10&format=json&language=' +
          language + '&name=' + encodeURIComponent(city), function (data) {
    onSuccess(bestPlace(data && data.results));
  }, onError);
}

// City name -> {lat, lon, label}, cached so it is looked up only once per city.
// Searched in the phone's language first, so local names like "Göteborg" work,
// then in English.
function geocode(city, onSuccess, onError) {
  var cacheKey = geocodeCacheKey(city);
  var cached = readJSON(cacheKey);
  if (cached && cached.notFound) {
    onError('city not found: ' + city);
    return;
  }
  if (cached) {
    onSuccess(cached);
    return;
  }
  // Remember a miss too, so a misspelt city isn't searched for every update.
  function notFound() {
    localStorage.setItem(cacheKey, JSON.stringify({ notFound: true }));
    onError('city not found: ' + city);
  }
  function found(place) {
    var coords = {
      lat: place.latitude,
      lon: place.longitude,
      label: place.name + (place.country_code ? ', ' + place.country_code : '')
    };
    localStorage.setItem(cacheKey, JSON.stringify(coords));
    onSuccess(coords);
  }
  var language = phoneLanguage();
  searchCity(city, language, function (place) {
    if (place) {
      found(place);
    } else if (language !== 'en') {
      searchCity(city, 'en', function (place2) {
        if (place2) {
          found(place2);
        } else {
          notFound();
        }
      }, onError);
    } else {
      notFound();
    }
  }, onError);
}

// What the city setting was matched to: { label: "Göteborg, SE" },
// { notFound: true }, or null if it hasn't been looked up yet.
function resolvedCity(city) {
  return city ? readJSON(geocodeCacheKey(city)) : null;
}

// The phone's location; falls back to the last known one if it's unavailable.
function phoneLocation(onSuccess, onError) {
  navigator.geolocation.getCurrentPosition(function (pos) {
    var coords = { lat: pos.coords.latitude, lon: pos.coords.longitude };
    localStorage.setItem(COORDS_KEY, JSON.stringify(coords));
    onSuccess(coords);
  }, function (err) {
    var last = readJSON(COORDS_KEY);
    if (last) {
      onSuccess(last);
    } else {
      onError('location unavailable (' + (err && err.message) + ')');
    }
  }, { timeout: 15000, maximumAge: 10 * 60 * 1000 });
}

function locate(city, onSuccess, onError) {
  if (city) {
    // An unknown city falls back to the phone's location.
    geocode(city, onSuccess, function (err) {
      console.log('PTW1 weather: ' + err + '; using phone location');
      phoneLocation(onSuccess, onError);
    });
  } else {
    phoneLocation(onSuccess, onError);
  }
}

// How far ahead to look for bad weather. The watch names the weekday for
// anything a day or more away, so this stays under a week to keep weekday
// names unambiguous.
var FORECAST_DAYS = 7;

function isBad(cond) {
  return cond === CONDITION.RAIN || cond === CONDITION.SNOW || cond === CONDITION.THUNDER;
}

function seconds(isoTime) {
  return Math.floor(Date.parse(isoTime) / 1000);
}

// Locationforecast -> [{ t, temp, symbol, span, chance }], where `symbol` and
// `chance` (of precipitation, %, or null) describe the `span` seconds from `t`:
// hourly for about two days, then six-hourly.
function parseForecast(data) {
  var series = [];
  var timeseries = (data && data.properties && data.properties.timeseries) || [];
  timeseries.forEach(function (step) {
    var d = step.data || {};
    var details = (d.instant && d.instant.details) || {};
    var hourly = d.next_1_hours && d.next_1_hours.summary;
    var period = hourly ? d.next_1_hours : d.next_6_hours && d.next_6_hours.summary ? d.next_6_hours : null;
    var chance = period && period.details && period.details.probability_of_precipitation;
    series.push({
      t: seconds(step.time),
      temp: details.air_temperature,
      symbol: period ? period.summary.symbol_code : null,
      span: hourly ? 3600 : period ? 6 * 3600 : 0,
      chance: typeof chance === 'number' ? chance : null
    });
  });
  return series.filter(function (s) {
    return !isNaN(s.t) && typeof s.temp === 'number';
  });
}

// Nowcast -> { temp, symbol, radar, steps: [{ t, rate }] }. `radar` is false
// when radar data is missing for the place, so `steps` can't be trusted.
function parseNowcast(data) {
  var props = data && data.properties;
  var timeseries = (props && props.timeseries) || [];
  if (!timeseries.length) {
    return null;
  }
  var first = timeseries[0].data || {};
  var details = (first.instant && first.instant.details) || {};
  var summary = first.next_1_hours && first.next_1_hours.summary;
  return {
    temp: details.air_temperature,
    symbol: summary ? summary.symbol_code : null,
    radar: !!(props.meta && props.meta.radar_coverage === 'ok'),
    steps: timeseries.map(function (step) {
      var d = step.data && step.data.instant && step.data.instant.details;
      return { t: seconds(step.time), rate: (d && d.precipitation_rate) || 0 };
    })
  };
}

// The forecast step covering `t`, or the first one if `t` is earlier.
function stepAt(series, t) {
  var found = series[0];
  for (var i = 0; i < series.length && series[i].t <= t; i++) {
    found = series[i];
  }
  return found;
}

// Temperature at `now`, between the forecast's hourly values.
function temperatureAt(series, now) {
  for (var i = 0; i + 1 < series.length; i++) {
    var a = series[i], b = series[i + 1];
    if (a.t <= now && now < b.t) {
      return a.temp + (b.temp - a.temp) * (now - a.t) / (b.t - a.t);
    }
  }
  return series[now < series[0].t ? 0 : series.length - 1].temp;
}

// Rain, snow or thunder for precipitation the radar sees at `t`: what the
// nowcast or else the forecast says falls, or by temperature if neither says.
function precipitationAt(series, nowcast, t, temp) {
  var nowSymbol = condition(nowcast && nowcast.symbol);
  if (isBad(nowSymbol)) {
    return nowSymbol;
  }
  var forecast = condition(stepAt(series, t).symbol);
  if (isBad(forecast)) {
    return forecast;
  }
  return temp <= 0 ? CONDITION.SNOW : CONDITION.RAIN;
}

// Whether a forecast period's rain, snow or thunder is likely enough to show.
function likely(step) {
  return step.chance === null || step.chance === undefined || step.chance >= MIN_CHANCE;
}

// Whether the radar has precipitation starting at step `i` that is heavy
// enough to count.
function radarWetFrom(steps, i) {
  if (!(steps[i].rate > 0)) {
    return false;
  }
  var tenths = 0;
  for (var k = i; k < i + RADAR_AVERAGE_STEPS && k < steps.length; k++) {
    tenths += Math.round(steps[k].rate * 10);
  }
  return tenths >= MIN_RADAR_TENTHS * RADAR_AVERAGE_STEPS;
}

// The watch's reading for `now` (seconds) from the forecast series and,
// where there is one, the nowcast.
function reading(series, nowcast, now) {
  var temp = nowcast && typeof nowcast.temp === 'number' ? nowcast.temp : temperatureAt(series, now);
  var radar = !!(nowcast && nowcast.radar && nowcast.steps.length);
  var step = stepAt(series, now);
  var current = condition((radar && nowcast.symbol) || step.symbol);
  if (!radar && isBad(current) && !likely(step)) {
    current = CONDITION.CLOUDY;
  }
  var next = null;
  var searchFrom = now;
  if (radar) {
    // The radar decides the next two hours, and whether it is wet now.
    var steps = nowcast.steps;
    for (var i = 0; i < steps.length && !next; i++) {
      if (radarWetFrom(steps, i)) {
        next = { condition: precipitationAt(series, nowcast, steps[i].t, temp), time: steps[i].t };
      }
    }
    var wetNow = next && next.time <= now;
    if (wetNow) {
      current = next.condition;
    } else if (isBad(current)) {
      current = CONDITION.CLOUDY;
    }
    searchFrom = steps[steps.length - 1].t + 5 * 60;
  }
  for (var j = 0; j < series.length && !next; j++) {
    var s = series[j];
    if (!s.span || s.t + s.span <= searchFrom) {
      continue;
    }
    if (s.t >= now + FORECAST_DAYS * 24 * 60 * 60) {
      break;
    }
    var cond = condition(s.symbol);
    if (isBad(cond) && likely(s)) {
      next = { condition: cond, time: radar ? Math.max(s.t, searchFrom) : s.t };
    }
  }
  return {
    WEATHER_TEMP: Math.round(temp * 10),
    WEATHER_CONDITION: current,
    WEATHER_NEXT_CONDITION: next ? next.condition : CONDITION.UNKNOWN,
    WEATHER_NEXT_TIME: next ? next.time : 0
  };
}

// Local midnight starting the day `days` after the one containing `t` (seconds).
function midnight(t, days) {
  var d = new Date(t * 1000);
  return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime() / 1000);
}

// Today's high and low, midnight to midnight, in tenths of a degree: from the
// latest forecast for the hours still to come, the forecast as it last stood
// for the hours already past, and the temperature at each reading. What is
// known about today is kept between readings.
function todayHighLow(series, temp, now) {
  var day = midnight(now, 0), end = midnight(now, 1);
  var today = readJSON(TODAY_KEY);
  if (!today || today.day !== day || !today.hours) {
    today = { day: day, hours: {} };
  }
  series.forEach(function (s) {
    if (s.t >= day && s.t < end) {
      today.hours[s.t] = s.temp;
    }
  });
  today.high = typeof today.high === 'number' ? Math.max(today.high, temp) : temp;
  today.low = typeof today.low === 'number' ? Math.min(today.low, temp) : temp;
  localStorage.setItem(TODAY_KEY, JSON.stringify(today));
  var high = today.high, low = today.low;
  Object.keys(today.hours).forEach(function (t) {
    high = Math.max(high, today.hours[t]);
    low = Math.min(low, today.hours[t]);
  });
  return { WEATHER_HIGH: Math.round(high * 10), WEATHER_LOW: Math.round(low * 10), WEATHER_DAY: day };
}

function coordsQuery(coords) {
  return '?lat=' + coords.lat.toFixed(2) + '&lon=' + coords.lon.toFixed(2);
}

// The forecast for `coords`, reusing the last one while MET Norway asks us to:
// until its Expires time, and at least 30 minutes in the Nordic countries or
// 3 hours elsewhere. After that it is downloaded again only if it changed.
// Calls onSuccess(cacheEntry).
function forecast(coords, now, onSuccess, onError) {
  var key = coordsQuery(coords);
  var cached = readJSON(FORECAST_KEY);
  var previous = cached && cached.key === key && cached.series ? cached : null;
  if (previous) {
    var minAge = previous.nordic === false ? WORLD_MIN_AGE_S : NORDIC_MIN_AGE_S;
    if (now < Math.max(previous.expires || 0, previous.fetched + minAge) && now >= previous.fetched) {
      onSuccess(previous);
      return;
    }
  }
  getJSON(FORECAST_URL + key, function (data, xhr) {
    var series = data ? parseForecast(data) : previous.series;
    if (!series.length) {
      onError('unexpected response');
      return;
    }
    onSuccess({
      key: key,
      fetched: now,
      expires: Math.floor(Date.parse(responseHeader(xhr, 'Expires')) / 1000) || null,
      lastModified: responseHeader(xhr, 'Last-Modified') || (data ? null : previous.lastModified),
      nordic: previous ? previous.nordic : null,
      series: series
    });
  }, onError, previous && previous.lastModified);
}

// Calls onReading({ WEATHER_TEMP: tenths of a degree C, WEATHER_CONDITION,
// WEATHER_NEXT_CONDITION: 0 for none, WEATHER_NEXT_TIME: when it starts,
// WEATHER_HIGH and WEATHER_LOW: today's, in tenths of a degree C,
// WEATHER_DAY: the local midnight they belong to }).
function fetchWeather(city, onReading, onError) {
  locate(city, function (coords) {
    var now = Math.floor(Date.now() / 1000);
    forecast(coords, now, function (entry) {
      function done(nowcast) {
        localStorage.setItem(FORECAST_KEY, JSON.stringify(entry));
        var result = reading(entry.series, nowcast, now);
        var range = todayHighLow(entry.series, result.WEATHER_TEMP / 10, now);
        Object.keys(range).forEach(function (k) {
          result[k] = range[k];
        });
        onReading(result);
      }
      if (entry.nordic === false) {
        done(null);
        return;
      }
      // Nowcast covers only the Nordic countries and answers 422 elsewhere.
      getJSON(NOWCAST_URL + entry.key, function (data) {
        entry.nordic = true;
        done(parseNowcast(data));
      }, function (err, status) {
        if (status === 422) {
          entry.nordic = false;
        }
        console.log('PTW1 nowcast: ' + err);
        done(null);
      });
    }, onError);
  }, onError);
}

module.exports = {
  CONDITION: CONDITION,
  fetch: fetchWeather,
  resolvedCity: resolvedCity
};
