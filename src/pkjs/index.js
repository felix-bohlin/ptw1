// Phone-side glue: the settings page, weather readings for the watch, and
// readings from the Pebble app's Complications list.

var appWeather = require('./app_weather');
var complications = require('./complications');
var config = require('./config');
var weather = require('./weather');

var STORAGE_KEY = 'ptw1-settings';
// Where the last weather reading came from, for the settings page.
var WEATHER_STATUS_KEY = 'ptw1-weather-status';

// The slot kinds that show weather (see SlotKind and settings_slot_is_weather()
// in src/c/settings.h and settings.c).
var SLOT_WEATHER = 3;
var SLOT_TEMP_FORECAST_LINE = 7;
var SLOT_HIGH_LOW = 10;
var SLOT_TEMP_HIGH_LOW_LINE = 13;
var SLOT_APP = 14;

// Values of the WEATHER_SOURCE setting.
var SOURCE_PEBBLE_APP = 0;
var SOURCE_MET = 1;

// Keep in sync with settings_defaults() in src/c/settings.c.
var DEFAULTS = {
  STYLE: 0,
  THEME: 0,
  ACCENT: 0xDB,
  SLOT3: 1,
  SLOT6: 6,
  SLOT9: 0,
  MINUTE_TICKS: 0,
  BATT_CORNER: 1,
  BATT_THRESHOLD: 20,
  QUIET_ICON: 1,
  BT_ICON: 0,
  BT_VIBRATE: 0,
  FLICK_DETAILS: 0,
  UNITS: 0,
  WEATHER_PAUSE_START: 0,
  WEATHER_PAUSE_END: 0,
  // Phone-only: the weather the Pebble app shows on the watch, or MET Norway's.
  WEATHER_SOURCE: SOURCE_PEBBLE_APP,
  CITY: ''  // phone-only, for MET Norway: an empty city means "use the phone's location"
};

// Settings that only the phone needs; everything else is sent to the watch.
var PHONE_ONLY = ['WEATHER_SOURCE', 'CITY'];

// Copies `extra`'s values over `base`, keeping only known keys of the right type.
function merge(base, extra) {
  var out = {};
  Object.keys(base).forEach(function (k) {
    var ok = extra && typeof extra[k] === typeof base[k];
    out[k] = ok ? extra[k] : base[k];
  });
  return out;
}

function loadSettings() {
  try {
    return merge(DEFAULTS, JSON.parse(localStorage.getItem(STORAGE_KEY)));
  } catch (e) {
    return merge(DEFAULTS, null);
  }
}

function watchSettings(settings) {
  var out = {};
  Object.keys(settings).forEach(function (k) {
    if (PHONE_ONLY.indexOf(k) < 0) {
      out[k] = settings[k];
    }
  });
  return out;
}

function isWeatherSlot(kind) {
  return (kind >= SLOT_WEATHER && kind <= SLOT_TEMP_FORECAST_LINE) ||
    (kind >= SLOT_HIGH_LOW && kind <= SLOT_TEMP_HIGH_LOW_LINE);
}

function usesWeather(settings) {
  return isWeatherSlot(settings.SLOT3) || isWeatherSlot(settings.SLOT6) ||
    isWeatherSlot(settings.SLOT9);
}

function usesApp(settings) {
  return settings.SLOT3 === SLOT_APP || settings.SLOT6 === SLOT_APP || settings.SLOT9 === SLOT_APP;
}

// Same rule as settings_weather_paused() in src/c/settings.c.
function weatherPaused(settings, hour) {
  var start = settings.WEATHER_PAUSE_START, end = settings.WEATHER_PAUSE_END;
  if (start === end) {
    return false;
  }
  return start < end ? (hour >= start && hour < end) : (hour >= start || hour < end);
}

// Messages wait their turn: each is sent once the watch has acknowledged (or
// rejected) the one before. `then(ok)` runs when it has.
var queue = [];
var sending = false;

function send(message, what, then) {
  queue.push({ message: message, what: what, then: then });
  sendNext();
}

function sendNext() {
  if (sending || !queue.length) {
    return;
  }
  sending = true;
  var job = queue.shift();
  var done = function (ok) {
    sending = false;
    if (job.then) {
      job.then(ok);
    }
    sendNext();
  };
  Pebble.sendAppMessage(job.message, function () {
    console.log('PTW1 ' + job.what + ' sent');
    done(true);
  }, function (err) {
    console.log('PTW1 ' + job.what + ' failed to send: ' + JSON.stringify(err));
    done(false);
  });
}

// The icon size, in pixels, of the watch's slots: larger on the Time 2 and
// Round 2, whose text is larger too (see line_height() in src/c/main.c).
function appIconSize() {
  var info = typeof Pebble.getActiveWatchInfo === 'function' ? Pebble.getActiveWatchInfo() : null;
  var platform = info && info.platform;
  return platform === 'emery' || platform === 'gabbro' ? 28 : 22;
}

function updateComplications(settings) {
  if (usesApp(settings)) {
    complications.start(send, appIconSize());
  } else {
    complications.stop();
  }
}

function saveWeatherStatus(status) {
  localStorage.setItem(WEATHER_STATUS_KEY, JSON.stringify(status));
}

function loadWeatherStatus() {
  try {
    return JSON.parse(localStorage.getItem(WEATHER_STATUS_KEY));
  } catch (e) {
    return null;
  }
}

// What the watch last acknowledged, so the Pebble app's weather is sent only
// when it has changed (or the watch asks): the reading as JSON, or NO_WEATHER.
var lastSentWeather = null;
var NO_WEATHER = 'none';
// Whether the watch asked while the Pebble app had yet to answer.
var weatherOwed = false;

function sendWeather(reading) {
  var key = reading ? JSON.stringify(reading) : NO_WEATHER;
  send(reading || { WEATHER_NONE: 1 }, reading ? 'weather' : 'no weather', function (ok) {
    lastSentWeather = ok ? key : null;
  });
}

// Follows the Pebble app's weather while it is the chosen source and a slot
// shows weather.
function followAppWeather(settings) {
  if (usesWeather(settings) && settings.WEATHER_SOURCE === SOURCE_PEBBLE_APP) {
    appWeather.start(function () {
      var owed = weatherOwed;
      weatherOwed = false;
      updateWeather(owed, true);
    });
  } else {
    appWeather.stop();
    weatherOwed = false;
  }
}

// `force` skips the pause-hours check (used when the watch asks explicitly,
// since the watch has already applied it). `changed` means the Pebble app's
// weather just changed, so it is sent only if it differs from what the watch
// has. While the Pebble app has no weather to give, the watch is told so and
// leaves its weather slots empty: it shows the Pebble app's weather or none,
// never MET Norway's unless that is the chosen source.
function updateWeather(force, changed) {
  var settings = loadSettings();
  if (!usesWeather(settings)) {
    return;
  }
  var paused = !force && weatherPaused(settings, new Date().getHours());
  if (settings.WEATHER_SOURCE === SOURCE_PEBBLE_APP) {
    if (appWeather.status() === 'waiting') {
      weatherOwed = weatherOwed || force;  // sent once the Pebble app answers
      return;
    }
    var now = Math.floor(Date.now() / 1000);
    var reading = appWeather.current(now);
    // Kept even during the pause hours: it costs nothing.
    saveWeatherStatus(appWeatherStatus(now));
    if (!reading) {
      console.log('PTW1 weather: the Pebble app has none (' + appWeather.status() + ')');
    }
    if (paused) {
      console.log('PTW1 weather: paused at this hour');
      return;
    }
    var key = reading ? JSON.stringify(reading) : NO_WEATHER;
    if (!changed || key !== lastSentWeather) {
      sendWeather(reading);
    }
    return;
  }
  if (paused) {
    console.log('PTW1 weather: paused at this hour');
    return;
  }
  saveWeatherStatus({ source: 'met' });
  weather.fetch(settings.CITY, function (reading) {
    sendWeather(reading);
  }, function (err) {
    console.log('PTW1 weather failed: ' + err);
  });
}

// For the settings page: whether the Pebble app's weather has come, and if so
// what it said and the next bad weather the watch got from it.
function appWeatherStatus(now) {
  var status = appWeather.status();
  if (status === 'waiting') {
    return { source: 'waiting' };
  }
  var reading = appWeather.current(now);
  if (!reading) {
    return { source: 'none', reason: status };
  }
  var said = appWeather.details();
  said.source = 'app';
  said.at = now;
  said.next = reading.WEATHER_NEXT_CONDITION;
  said.nextTime = reading.WEATHER_NEXT_TIME;
  return said;
}

// The weather's state as the settings page opens: live for the Pebble app's
// weather when it is being followed, else as last saved.
function weatherStatusNow(settings) {
  var following = settings.WEATHER_SOURCE === SOURCE_PEBBLE_APP && appWeather.status();
  var status = following ? appWeatherStatus(Math.floor(Date.now() / 1000)) :
    loadWeatherStatus() || {};
  status.used = usesWeather(settings);
  status.paused = status.used && weatherPaused(settings, new Date().getHours());
  return status;
}

function parseResponse(response) {
  if (!response) {
    return null;
  }
  try {
    return JSON.parse(response);
  } catch (e) {
    try {
      return JSON.parse(decodeURIComponent(response));
    } catch (e2) {
      return null;
    }
  }
}

Pebble.addEventListener('ready', function () {
  var settings = loadSettings();
  followAppWeather(settings);
  updateWeather(false);
  updateComplications(settings);
});

Pebble.addEventListener('appmessage', function (e) {
  if (e.payload && e.payload.WEATHER_REQUEST) {
    updateWeather(true);
  }
});

Pebble.addEventListener('showConfiguration', function () {
  var settings = loadSettings();
  Pebble.openURL(config.url(settings, weather.resolvedCity(settings.CITY), weatherStatusNow(settings)));
});

Pebble.addEventListener('webviewclosed', function (e) {
  var received = parseResponse(e && e.response);
  if (!received) {
    return;  // cancelled
  }
  var before = loadSettings();
  var settings = merge(before, received);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  var newlyNeeded = usesWeather(settings) && !usesWeather(before);
  var refetch = newlyNeeded || settings.CITY !== before.CITY ||
    settings.WEATHER_SOURCE !== before.WEATHER_SOURCE;
  followAppWeather(settings);
  send(watchSettings(settings), 'settings', refetch ? function () {
    updateWeather(true);
  } : null);
  updateComplications(settings);
});
