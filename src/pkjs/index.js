// Phone-side glue: opens the settings page and sends the result to the watch.

var config = require('./config');

var STORAGE_KEY = 'ptw1-settings';

// Keep in sync with settings_defaults() in src/c/settings.c.
var DEFAULTS = {
  STYLE: 0,
  THEME: 0,
  ACCENT: 0xDB,
  SLOT3: 1,
  SLOT6: 0,
  SLOT9: 0,
  BATT_THRESHOLD: 20
};

function merge(base, extra) {
  var out = {};
  Object.keys(base).forEach(function (k) {
    var v = extra && typeof extra[k] === 'number' ? extra[k] : base[k];
    out[k] = v;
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
  console.log('PTW1 PebbleKit JS ready');
});

Pebble.addEventListener('showConfiguration', function () {
  Pebble.openURL(config.url(loadSettings()));
});

Pebble.addEventListener('webviewclosed', function (e) {
  var received = parseResponse(e && e.response);
  if (!received) {
    return;  // cancelled
  }
  var settings = merge(loadSettings(), received);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  Pebble.sendAppMessage(settings, function () {
    console.log('PTW1 settings sent');
  }, function (err) {
    console.log('PTW1 settings failed to send: ' + JSON.stringify(err));
  });
});
