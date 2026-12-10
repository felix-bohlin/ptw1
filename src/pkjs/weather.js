// Fetches the current weather and the next rain, snow or thunder from
// Open-Meteo (free, no API key) for either a fixed city or the phone's
// location. ES5 for every PebbleKit JS runtime.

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

// WMO weather interpretation codes, as used by Open-Meteo.
function condition(code, isDay) {
  if (code === 0 || code === 1) {
    return isDay ? CONDITION.CLEAR_DAY : CONDITION.CLEAR_NIGHT;
  }
  if (code === 2) {
    return isDay ? CONDITION.PARTLY_DAY : CONDITION.PARTLY_NIGHT;
  }
  if (code === 3) {
    return CONDITION.CLOUDY;
  }
  if (code === 45 || code === 48) {
    return CONDITION.FOG;
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return CONDITION.RAIN;
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return CONDITION.SNOW;
  }
  if (code >= 95 && code <= 99) {
    return CONDITION.THUNDER;
  }
  return CONDITION.UNKNOWN;
}

function getJSON(url, onSuccess, onError) {
  var xhr = new XMLHttpRequest();
  xhr.onload = function () {
    if (xhr.status < 200 || xhr.status >= 300) {
      onError('HTTP ' + xhr.status);
      return;
    }
    try {
      onSuccess(JSON.parse(xhr.responseText));
    } catch (e) {
      onError('bad JSON');
    }
  };
  xhr.onerror = function () {
    onError('network error');
  };
  xhr.open('GET', url);
  xhr.send();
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

// The first hour, starting with the one in progress, with rain, snow or
// thunder: { condition, time (seconds since 1970) }, or null if none.
function nextBadWeather(hourly, now) {
  var times = (hourly && hourly.time) || [];
  var codes = (hourly && hourly.weather_code) || [];
  for (var i = 0; i < times.length && i < codes.length; i++) {
    if (times[i] + 3600 <= now) {
      continue;  // already over
    }
    var cond = condition(codes[i], true);
    if (isBad(cond)) {
      return { condition: cond, time: times[i] };
    }
  }
  return null;
}

// Calls onReading({ WEATHER_TEMP: tenths of a degree C, WEATHER_CONDITION,
// WEATHER_NEXT_CONDITION: 0 for none, WEATHER_NEXT_TIME: when it starts }).
function fetchWeather(city, onReading, onError) {
  locate(city, function (coords) {
    var url = 'https://api.open-meteo.com/v1/forecast' +
      '?current=temperature_2m,weather_code,is_day&hourly=weather_code' +
      '&forecast_days=' + FORECAST_DAYS + '&timeformat=unixtime&timezone=auto' +
      '&latitude=' + coords.lat.toFixed(3) + '&longitude=' + coords.lon.toFixed(3);
    getJSON(url, function (data) {
      var current = data && data.current;
      if (!current || typeof current.temperature_2m !== 'number') {
        onError('unexpected response');
        return;
      }
      var next = nextBadWeather(data.hourly, Math.floor(Date.now() / 1000));
      onReading({
        WEATHER_TEMP: Math.round(current.temperature_2m * 10),
        WEATHER_CONDITION: condition(current.weather_code, current.is_day === 1),
        WEATHER_NEXT_CONDITION: next ? next.condition : CONDITION.UNKNOWN,
        WEATHER_NEXT_TIME: next ? next.time : 0
      });
    }, onError);
  }, onError);
}

module.exports = {
  fetch: fetchWeather,
  resolvedCity: resolvedCity
};
