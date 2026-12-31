// Builds the PTW1 settings page as a self-contained data: URL.
// Written in ES5 so it runs in every PebbleKit JS runtime.

var STYLES = [
  { value: 0, label: 'Classic' },
  { value: 1, label: 'Minimal' },
  { value: 2, label: 'Bold' }
];

var THEMES = [
  { value: 0, label: 'Dark' },
  { value: 1, label: 'Light' }
];

// Pebble 64-color palette entries (GColor ARGB8: aarrggbb, 2 bits per channel).
var ACCENTS = [
  { value: 0xDB, label: 'Picton Blue' },
  { value: 0xCB, label: 'Vivid Cerulean' },
  { value: 0xCF, label: 'Cyan' },
  { value: 0xEE, label: 'Mint Green' },
  { value: 0xCC, label: 'Green' },
  { value: 0xFC, label: 'Yellow' },
  { value: 0xF8, label: 'Chrome Yellow' },
  { value: 0xF4, label: 'Orange' },
  { value: 0xF0, label: 'Red' },
  { value: 0xF7, label: 'Shocking Pink' },
  { value: 0xE3, label: 'Vivid Violet' },
  { value: 0xEA, label: 'Light Gray' }
];

// What a complication slot shows: SlotKind in src/c/settings.h. The watch
// stores these numbers, so they never change (test/sync.test.js checks them).
var SLOT = {
  EMPTY: 0,
  DATE: 1,
  BATTERY: 2,
  WEATHER: 3,
  TEMPERATURE: 4,
  FORECAST: 5,
  TEMP_FORECAST: 6,
  TEMP_FORECAST_LINE: 7,
  STEPS: 8,
  HEART_RATE: 9,
  HIGH_LOW: 10,
  WEATHER_HIGH_LOW: 11,
  TEMP_HIGH_LOW: 12,
  TEMP_HIGH_LOW_LINE: 13,
  APP: 14,
  NAP: 15
};

var WEATHER_GROUP = 'Weather';

// The slot menu, in the order it shows them, in groups.
var SLOT_KINDS = [
  { value: SLOT.EMPTY, label: 'Empty' },
  { value: SLOT.DATE, label: 'Date', group: 'Date and watch' },
  { value: SLOT.BATTERY, label: 'Watch battery', group: 'Date and watch' },
  { value: SLOT.WEATHER, label: 'Weather', group: WEATHER_GROUP },
  { value: SLOT.WEATHER_HIGH_LOW, label: 'Weather + high/low', group: WEATHER_GROUP },
  { value: SLOT.TEMPERATURE, label: 'Temperature', group: WEATHER_GROUP },
  { value: SLOT.HIGH_LOW, label: 'High/low today', group: WEATHER_GROUP },
  { value: SLOT.TEMP_HIGH_LOW, label: 'Temp + high/low (stacked)', group: WEATHER_GROUP },
  { value: SLOT.TEMP_HIGH_LOW_LINE, label: 'Temp + high/low (in a row)', group: WEATHER_GROUP },
  { value: SLOT.FORECAST, label: 'Next rain or snow', group: WEATHER_GROUP },
  { value: SLOT.TEMP_FORECAST, label: 'Temp + next rain/snow (stacked)', group: WEATHER_GROUP },
  { value: SLOT.TEMP_FORECAST_LINE, label: 'Temp + next rain/snow (in a row)', group: WEATHER_GROUP },
  { value: SLOT.STEPS, label: 'Steps', group: 'Health' },
  { value: SLOT.HEART_RATE, label: 'Heart rate', group: 'Health' },
  { value: SLOT.NAP, label: 'Nap timer (Napper)', group: 'Baby' },
  { value: SLOT.APP, label: 'Pebble app complication', group: 'Pebble app' }
];

// True for the slot kinds that show weather: those in the menu's Weather group.
// The watch has its own list (settings_slot_is_weather() in src/c/settings.c);
// test/sync.test.js checks that the two agree.
function isWeatherSlot(kind) {
  return SLOT_KINDS.some(function (o) {
    return o.value === kind && o.group === WEATHER_GROUP;
  });
}

var UNITS = [
  { value: 0, label: '\u00B0C' },
  { value: 1, label: '\u00B0F' }
];

// Values match the WEATHER_SOURCE setting in index.js.
var SOURCES = [
  { value: 0, label: 'Pebble app' },
  { value: 1, label: 'MET Norway' }
];

var YES_NO = [
  { value: 0, label: 'No' },
  { value: 1, label: 'Yes' }
];

function pad2(n) {
  return (n < 10 ? '0' : '') + n;
}

function hours(name, current) {
  var opts = [];
  for (var h = 0; h < 24; h++) {
    opts.push({ value: h, label: pad2(h) + ':00' });
  }
  return select(name, opts, current);
}

function argbToCss(argb) {
  var r = ((argb >> 4) & 3) * 85;
  var g = ((argb >> 2) & 3) * 85;
  var b = (argb & 3) * 85;
  return 'rgb(' + r + ',' + g + ',' + b + ')';
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function radios(name, options, current) {
  return options.map(function (o) {
    return '<label class="opt"><input type="radio" name="' + name + '" value="' + o.value + '"' +
      (o.value === current ? ' checked' : '') + '><span>' + escapeHtml(o.label) + '</span></label>';
  }).join('');
}

// Options with a `group` go under that heading, in the order given.
function select(name, options, current) {
  var html = '<select name="' + name + '">', group;
  options.forEach(function (o) {
    if (o.group !== group) {
      html += (group ? '</optgroup>' : '') +
        (o.group ? '<optgroup label="' + escapeHtml(o.group) + '">' : '');
      group = o.group;
    }
    html += '<option value="' + o.value + '"' + (o.value === current ? ' selected' : '') + '>' +
      escapeHtml(o.label) + '</option>';
  });
  return html + (group ? '</optgroup>' : '') + '</select>';
}

function swatches(current) {
  return ACCENTS.map(function (o) {
    return '<label class="sw" title="' + escapeHtml(o.label) + '">' +
      '<input type="radio" name="ACCENT" value="' + o.value + '"' + (o.value === current ? ' checked' : '') + '>' +
      '<span style="background:' + argbToCss(o.value) + '"></span></label>';
  }).join('');
}

function thresholds(current) {
  var opts = [];
  for (var v = 5; v <= 50; v += 5) {
    opts.push({ value: v, label: v + '%' });
  }
  return select('BATT_THRESHOLD', opts, current);
}

var CSS =
  'body{margin:0;padding:16px;background:#111;color:#eee;font:16px -apple-system,Roboto,sans-serif}' +
  'h1{font-size:22px;margin:0 0 16px}' +
  'h2{font-size:13px;text-transform:uppercase;letter-spacing:.08em;color:#8af;margin:24px 0 8px}' +
  '.card{background:#1c1c1c;border-radius:12px;padding:12px}' +
  '.opt{display:inline-flex;align-items:center;margin:4px 16px 4px 0}' +
  '.opt input{margin-right:6px}' +
  '.row{display:flex;justify-content:space-between;align-items:center;padding:8px 0}' +
  '.row+.row{border-top:1px solid #2a2a2a}' +
  '.row>span:first-child{white-space:nowrap;margin-right:12px}' +
  'select{font-size:16px;background:#2a2a2a;color:#eee;border:0;border-radius:8px;padding:6px 8px;' +
  'min-width:0}' +
  // The slot menus' names are long: below the label, full width, when they don't fit beside it.
  '.slot{flex-wrap:wrap}.slot select{flex:1 1 auto;max-width:100%}' +
  '.sw{display:inline-block;margin:4px}' +
  '.sw input{display:none}' +
  '.sw span{display:block;width:36px;height:36px;border-radius:50%;border:3px solid transparent}' +
  '.sw input:checked+span{border-color:#fff}' +
  '.note{color:#888;font-size:13px;margin-top:6px}' +
  'input[type=text],input[type=email]{font-size:16px;background:#2a2a2a;color:#eee;border:0;border-radius:8px;' +
  'padding:6px 8px;width:55%}' +
  '.row button{width:auto;margin:0;padding:8px 14px;font-size:15px}' +
  'button{display:block;width:100%;margin:28px 0 8px;padding:14px;font-size:17px;font-weight:600;' +
  'color:#000;background:#5af;border:0;border-radius:12px}';

// The page's own script. Saving sends every setting in `keys` that has a
// control, the city, and what was typed or pressed under Napper.
function script(keys) {
  return 'function val(n){var e=document.querySelector("[name="+n+"]:checked")||document.querySelector("select[name="+n+"]");' +
    'return e?parseInt(e.value,10):undefined}' +
    'function showPause(){document.getElementById("pausehours").style.display=val("PAUSE")?"":"none"}' +
    'document.querySelector("select[name=PAUSE]").addEventListener("change",showPause);showPause();' +
    'function showSource(){var s=val("WEATHER_SOURCE");' +
    'document.getElementById("source0").style.display=s===0?"":"none";' +
    'document.getElementById("source1").style.display=s===1?"":"none"}' +
    'document.querySelector("select[name=WEATHER_SOURCE]").addEventListener("change",showSource);showSource();' +
    'function text(n){var e=document.querySelector("input[name="+n+"]");return e?e.value.trim():""}' +
    'function save(signOut){' +
    'var keys=' + JSON.stringify(keys) + ',out={};' +
    'keys.forEach(function(k){var v=val(k);if(v!==undefined&&!isNaN(v))out[k]=v});' +
    'if(!val("PAUSE")){out.WEATHER_PAUSE_START=0;out.WEATHER_PAUSE_END=0}' +
    'out.CITY=text("CITY");' +
    'var baby=document.querySelector("select[name=NAPPER_BABY]");if(baby)out.NAPPER_BABY=baby.value;' +
    'if(signOut===true)out.NAPPER_SIGN_OUT=1;' +
    'else{out.NAPPER_EMAIL=text("NAPPER_EMAIL");out.NAPPER_CODE=text("NAPPER_CODE")}' +
    'var m=/[?&]return_to=([^&]*)/.exec(location.search);' +
    'var base=m?decodeURIComponent(m[1]):"pebblejs://close#";' +
    'document.location=base+encodeURIComponent(JSON.stringify(out))}' +
    'document.getElementById("save").addEventListener("click",save);' +
    '["napsend","napcode"].forEach(function(id){var b=document.getElementById(id);' +
    'if(b)b.addEventListener("click",save)});' +
    'var o=document.getElementById("napout");if(o)o.addEventListener("click",function(){save(true)});';
}

// Why the Pebble app's weather isn't shown, from app_weather.js's status.
var UNAVAILABLE = {
  NO_API: 'this Pebble app can\'t share it',
  PLUGIN_UNAVAILABLE: 'turn on plugins, a preview in the Pebble app\'s settings',
  PERMISSION_DENIED: 'the Pebble app hasn\'t allowed PTW1 to read it',
  NO_LOCATIONS: 'the Pebble app has no weather locations',
  NO_ANSWER: 'the Pebble app didn\'t answer'
};

var WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// Values of WeatherCondition in src/c/weather.h.
var BAD = { 7: 'rain', 8: 'snow', 9: 'thunder' };

function clock(t) {
  var d = new Date(t * 1000);
  return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

// When the next rain or snow starts, as of `at` (seconds): "now", "at 06:00",
// "tomorrow at 06:00" or "on Sunday".
function when(t, at) {
  if (t <= at) {
    return 'now';
  }
  var day = new Date(at * 1000), then = new Date(t * 1000);
  var days = Math.round((new Date(then.getFullYear(), then.getMonth(), then.getDate()) -
    new Date(day.getFullYear(), day.getMonth(), day.getDate())) / 86400000);
  if (days === 0) {
    return 'at ' + clock(t);
  }
  return days === 1 ? 'tomorrow at ' + clock(t) : 'on ' + WEEKDAYS[then.getDay()];
}

// What the Pebble app last said, and the next rain or snow the watch got from it.
function saidNote(status) {
  if (!status.at) {
    return '';
  }
  var now = [status.condition, status.phrase && status.phrase !== status.condition ?
    '"' + status.phrase + '"' : '', status.temp].filter(function (x) { return x; }).join(', ');
  var next = BAD[status.next] ? BAD[status.next] + ' ' + when(status.nextTime, status.at) :
    'none in the next six days';
  var days = (status.days || []).map(function (d) {
    return WEEKDAYS[new Date(d[0] * 1000).getDay()].slice(0, 3) + ' ' + d[1].replace(/_/g, ' ');
  }).join(', ');
  return ' At ' + clock(status.at) + ' it said: ' + escapeHtml(now || '?') +
    (days ? '; coming days: ' + escapeHtml(days) : '') +
    '. Next rain or snow: ' + escapeHtml(next) + '.';
}

// The Pebble app's weather as the page opens (see weatherStatusNow() in index.js).
function sourceNote(s, status) {
  if (s.WEATHER_SOURCE !== 0 || !status) {
    return '';
  }
  var text;
  if (status.used === false) {
    text = 'No complication shows weather, so PTW1 isn\'t reading it.';
  } else if (status.source === 'app') {
    text = 'Showing the Pebble app\'s weather' +
      (status.place ? ' for ' + escapeHtml(status.place) : '') + '.' + saidNote(status);
  } else if (status.source === 'none') {
    text = 'No weather on the watch: ' +
      escapeHtml(UNAVAILABLE[status.reason] || 'the Pebble app\'s weather isn\'t available') + '.';
  } else if (status.source === 'waiting') {
    text = 'Waiting for the Pebble app\'s weather (up to 20 seconds after the watchface starts).';
  } else {
    text = 'PTW1 hasn\'t had the Pebble app\'s weather yet.';
  }
  if (status.paused) {
    text += ' Weather updates are paused at this hour: the weather complications go empty once ' +
      'the last update is 3 hours old, until the pause ends or you save.';
  }
  return '<div class="note">' + text + '</div>';
}

// `resolved` is what the city setting was matched to (see resolvedCity() in
// weather.js), or null.
function cityNote(resolved) {
  if (resolved && resolved.notFound) {
    return '<div class="note">City not found, so the phone\'s location is used. ' +
      'Try the English name.</div>';
  }
  if (resolved && resolved.label) {
    return '<div class="note">Found: ' + escapeHtml(resolved.label) + '</div>';
  }
  return '';
}

// What went wrong with Napper, from napper.js's status.
var NAPPER_PROBLEMS = {
  BAD_EMAIL: 'Napper didn\'t accept that email address.',
  BAD_CODE: 'Napper didn\'t accept that code. Try again, or ask for a new one.',
  EXPIRED: 'Napper signed PTW1 out. Sign in again.',
  RATE_LIMIT: 'Napper asked PTW1 to slow down. It tries again in a few minutes.',
  OFFLINE: 'Napper couldn\'t be reached.',
  NO_BABY: 'There is no baby in this Napper account.',
  UNEXPECTED: 'Napper answered in a way PTW1 doesn\'t understand. Its interface may have changed.'
};

// The Napper card: signing in takes two visits to this page, one for the email
// address and one for the code. `napper` is status() in napper.js.
function napperCard(s, napper) {
  var out = '';
  var babies = napper.babies || [];
  if (napper.signedIn) {
    out += '<div class="row"><span>Signed in</span><button id="napout">Sign out</button></div>';
    if (napper.email) {
      out += '<div class="note">' + escapeHtml(napper.email) + '</div>';
    }
    if (babies.length > 1) {
      out += '<div class="row"><span>Baby</span>' + select('NAPPER_BABY', babies.map(function (b) {
        return { value: escapeHtml(b.id), label: b.name };
      }), escapeHtml(s.NAPPER_BABY)) + '</div>';
    } else if (babies.length) {
      out += '<div class="note">Showing ' + escapeHtml(babies[0].name) + '\'s naps.</div>';
    }
    if (napper.checkedAt) {
      out += '<div class="note">Last checked at ' + clock(napper.checkedAt) + '.</div>';
    }
  } else {
    if (napper.codeSentTo) {
      out += '<div class="note">Napper sent a code to ' + escapeHtml(napper.codeSentTo) + '.</div>' +
        '<div class="row"><input type="text" name="NAPPER_CODE" placeholder="Code" ' +
        'inputmode="numeric" autocomplete="one-time-code"><button id="napcode">Sign in</button></div>';
    }
    out += '<div class="row"><input type="email" name="NAPPER_EMAIL" placeholder="' +
      (napper.codeSentTo ? 'Send a new code to' : 'Your Napper email') +
      '" autocapitalize="none" autocorrect="off"><button id="napsend">Send code</button></div>';
  }
  if (napper.error) {
    out += '<div class="note">' + escapeHtml(NAPPER_PROBLEMS[napper.error] ||
      NAPPER_PROBLEMS.UNEXPECTED) + '</div>';
  }
  if (!napper.signedIn) {
    out += '<div class="note">This page closes when you press Send code. Open it again to enter the ' +
      'code from the email.</div>';
  }
  return '<h2>Napper</h2><div class="card">' + out +
    '<div class="note">For the nap timer complication: how long the nap running in Napper has ' +
    'lasted, without its pauses. A nap you start or stop shows within about two minutes, or ten ' +
    'during Quiet Time. Napper has no official way in for other apps, so an update of theirs can ' +
    'break this. PTW1 only reads, and the sign-in stays on this phone.</div></div>';
}

function html(s, resolvedCity, weatherStatus, napper) {
  var paused = s.WEATHER_PAUSE_START !== s.WEATHER_PAUSE_END;
  // Suggest a night-time pause when none is set yet.
  var pauseStart = paused ? s.WEATHER_PAUSE_START : 23;
  var pauseEnd = paused ? s.WEATHER_PAUSE_END : 6;
  return '<!DOCTYPE html><html><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>PTW1 settings</title><style>' + CSS + '</style></head><body>' +
    '<h1>PTW1</h1>' +
    '<h2>Look</h2><div class="card">' + radios('STYLE', STYLES, s.STYLE) +
    '<div class="row"><span>Minute ticks</span>' + select('MINUTE_TICKS', YES_NO, s.MINUTE_TICKS) +
    '</div>' +
    '<div class="row"><span>Second hand on flick</span>' +
    select('FLICK_DETAILS', YES_NO, s.FLICK_DETAILS) + '</div>' +
    '<div class="note">The second hand shows while the backlight is on. With this, a flick of the ' +
    'wrist also shows it for 5 seconds when the light stays off, as in daylight.</div></div>' +
    '<h2>Accent color</h2><div class="card">' + swatches(s.ACCENT) +
    '<div class="note">Used for the minute hand and the weekday.</div></div>' +
    '<h2>Background</h2><div class="card">' + radios('THEME', THEMES, s.THEME) + '</div>' +
    '<h2>Complications</h2><div class="card">' +
    '<div class="row slot"><span>3 o\'clock</span>' + select('SLOT3', SLOT_KINDS, s.SLOT3) + '</div>' +
    '<div class="row slot"><span>6 o\'clock</span>' + select('SLOT6', SLOT_KINDS, s.SLOT6) + '</div>' +
    '<div class="row slot"><span>9 o\'clock</span>' + select('SLOT9', SLOT_KINDS, s.SLOT9) + '</div>' +
    '<div class="row slot"><span>12 o\'clock</span>' + select('SLOT12', SLOT_KINDS, s.SLOT12) + '</div>' +
    '<div class="note">Steps and heart rate come from Pebble Health. Heart rate shows the ' +
    'latest reading from the last 15 minutes, and stays empty otherwise.</div>' +
    '<div class="note">Pebble app complication shows the readings you chose under Complications in ' +
    'the Pebble app, in that order: the first slot set to it (clockwise from 3 o\'clock) shows ' +
    'the first reading, the next slot the second. It needs plugins, a preview you turn on in ' +
    'the Pebble app\'s settings.</div>' +
    '</div>' +
    napperCard(s, napper || {}) +
    '<h2>Corner icons</h2><div class="card">' +
    '<div class="row"><span>Quiet Time</span>' + select('QUIET_ICON', YES_NO, s.QUIET_ICON) +
    '</div>' +
    '<div class="row"><span>Low battery</span>' + select('BATT_CORNER', YES_NO, s.BATT_CORNER) +
    '</div>' +
    '<div class="row"><span>Low at or below</span>' + thresholds(s.BATT_THRESHOLD) + '</div>' +
    '<div class="row"><span>Phone disconnected</span>' + select('BT_ICON', YES_NO, s.BT_ICON) +
    '</div>' +
    '<div class="row"><span>Buzz on disconnect</span>' + select('BT_VIBRATE', YES_NO, s.BT_VIBRATE) +
    '</div>' +
    '<div class="note">Quiet Time shows a moon in the top left, low battery a battery in the top ' +
    'right (red at 10% or below, hidden while charging) and a lost phone connection a crossed-out ' +
    'Bluetooth symbol in the bottom left. On a round watch they sit at half past ten, half past one and ' +
    'half past seven. The buzz is skipped during Quiet Time.</div></div>' +
    '<h2>Weather</h2><div class="card">' +
    '<div class="row"><span>Units</span><span>' + radios('UNITS', UNITS, s.UNITS) + '</span></div>' +
    '<div class="row"><span>Weather from</span>' + select('WEATHER_SOURCE', SOURCES, s.WEATHER_SOURCE) +
    '</div>' +
    '<div id="source0">' +
    '<div class="note">The same weather, for the same place, as the watch\'s Weather app. It ' +
    'needs plugins, a preview you turn on in the Pebble app\'s settings; until then the ' +
    'weather complications stay empty. The Pebble app doesn\'t say how old its weather is, so ' +
    'like the Weather app, PTW1 shows it however long ago the Pebble app last fetched it.</div>' +
    sourceNote(s, weatherStatus) +
    '<div class="note">Next rain or snow follows the Weather app: the rain or snow it shows ' +
    'now, or else in the next 11 hours on its hourly dial, or else the next day, up to six days ' +
    'ahead, it shows rain or snow for, from that day\'s first rainy or snowy hour.</div></div>' +
    '<div id="source1">' +
    '<div class="row"><span>City</span><input type="text" name="CITY" placeholder="Phone location" value="' +
    escapeHtml(s.CITY) + '"></div>' +
    cityNote(resolvedCity) +
    '<div class="note">Next rain or snow looks up to six days ahead, counts thunder too and needs ' +
    'at least a 50% chance. In Norway, Sweden and Finland the next two hours come from ' +
    'weather radar. Weather data from MET Norway (CC BY 4.0), fetched at most every 3 hours ' +
    'outside the Nordic countries, as it asks.</div></div>' +
    '<div class="note">It shows the time until it starts ("5h", or the weekday a day or more ' +
    'ahead), and just the icon while it is happening.</div>' +
    '<div class="row"><span>Pause updates</span>' + select('PAUSE', YES_NO, paused ? 1 : 0) + '</div>' +
    '<div id="pausehours">' +
    '<div class="row"><span>From</span>' + hours('WEATHER_PAUSE_START', pauseStart) + '</div>' +
    '<div class="row"><span>To</span>' + hours('WEATHER_PAUSE_END', pauseEnd) + '</div>' +
    '</div>' +
    '<div class="note">Updates every 30 minutes, but not during the pause hours. Saving these ' +
    'settings updates it straight away. After 3 hours without an update (the phone out of ' +
    'reach, the weather unavailable, or the pause hours) the weather complications stay ' +
    'empty.</div></div>' +
    '<button id="save">Save</button>' +
    '<script>' + script(Object.keys(s).filter(function (k) {
      return k !== 'CITY' && k !== 'NAPPER_BABY';
    })) +
    '</script></body></html>';
}

module.exports = {
  SLOT: SLOT,
  isWeatherSlot: isWeatherSlot,
  url: function (settings, resolvedCity, weatherStatus, napper) {
    return 'data:text/html;charset=utf-8,' +
      encodeURIComponent(html(settings, resolvedCity, weatherStatus, napper));
  }
};
