// Phone-side glue: the settings page, weather readings for the watch, and
// readings from the Pebble app's Complications list.

var complications = require('./complications');
var config = require('./config');
var weather = require('./weather');

var STORAGE_KEY = 'ptw1-settings';

// The slot kinds that show weather (see SlotKind and settings_slot_is_weather()
// in src/c/settings.h and settings.c).
var SLOT_WEATHER = 3;
var SLOT_TEMP_FORECAST_LINE = 7;
var SLOT_HIGH_LOW = 10;
var SLOT_TEMP_HIGH_LOW_LINE = 13;
var SLOT_APP = 14;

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
  CITY: ''  // phone-only: an empty city means "use the phone's location"
};

// Settings that only the phone needs; everything else is sent to the watch.
var PHONE_ONLY = ['CITY'];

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

// `force` skips the pause-hours check (used when the watch asks explicitly,
// since the watch has already applied it).
function updateWeather(force) {
  var settings = loadSettings();
  if (!usesWeather(settings)) {
    return;
  }
  if (!force && weatherPaused(settings, new Date().getHours())) {
    console.log('PTW1 weather: paused at this hour');
    return;
  }
  weather.fetch(settings.CITY, function (reading) {
    send(reading, 'weather');
  }, function (err) {
    console.log('PTW1 weather failed: ' + err);
  });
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
  updateWeather(false);
  updateComplications(loadSettings());
});

Pebble.addEventListener('appmessage', function (e) {
  if (e.payload && e.payload.WEATHER_REQUEST) {
    updateWeather(true);
  }
});

Pebble.addEventListener('showConfiguration', function () {
  var settings = loadSettings();
  Pebble.openURL(config.url(settings, weather.resolvedCity(settings.CITY)));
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
  var refetch = newlyNeeded || settings.CITY !== before.CITY;
  send(watchSettings(settings), 'settings', refetch ? function () {
    updateWeather(true);
  } : null);
  updateComplications(settings);
});
