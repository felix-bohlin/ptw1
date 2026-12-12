// Readings from the Pebble app's Complications list, for the slots set to
// "Pebble app complication".
//
// The Pebble app keeps one list of the readings the user wants watchfaces to
// show (`preferences/complications`), and plugins serve the readings
// themselves: the weather, the phone's battery, the next calendar event and so
// on. This reads the list, takes the first readings the watch can show (one
// with an icon, a short text or a number), and sends each to the watch as it
// changes. The first slot set to "Pebble app complication" (clockwise from 3
// o'clock) shows the first of them, the next slot the second, and so on.
//
// Needs the Pebble app's plugin API (Pebble.subscribeToSource), a preview that
// is off until the user turns plugins on in the Pebble app.

var ITEM_COUNT = 3;          // as many as the watch has slots
var TEXT_BYTES = 23;         // the watch's buffers, less the terminating zero
var CAPTION_BYTES = 31;
var ICON_MAX = 32;           // pixels each way the watch accepts

var VALUE_SHAPES = ['shortText', 'numericValue'];

// Captions for readings that have no name of their own, where the property
// alone would be unclear ("battery level": the phone's, not the watch's).
var CAPTIONS = {
  'phone/phone_state/battery_level': 'Phone'
};

// The longest start of `text` that is at most `maxBytes` bytes of UTF-8, so
// the watch never gets half a character.
function utf8Truncate(text, maxBytes) {
  var out = '', bytes = 0;
  for (var i = 0; i < text.length; i++) {
    var code = text.charCodeAt(i), size, ch = text.charAt(i);
    if (code >= 0xD800 && code <= 0xDBFF && i + 1 < text.length) {
      ch += text.charAt(i + 1);
      size = 4;
    } else {
      size = code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
    }
    if (bytes + size > maxBytes) {
      break;
    }
    out += ch;
    bytes += size;
    i += ch.length - 1;
  }
  return out;
}

function textOf(payloads) {
  return payloads && payloads.shortText && payloads.shortText.text ? String(payloads.shortText.text) : '';
}

// "87%", "14:00": the reading's short text, or else its number with its unit.
function valueText(payloads) {
  var text = textOf(payloads);
  if (text) {
    return text;
  }
  var number = payloads && payloads.numericValue;
  if (number && typeof number.value === 'number') {
    return Math.round(number.value) + (number.unit || '');
  }
  return '';
}

// The shapes the installed plugins declare for a reading.
function declaredShapes(plugins, reading) {
  var shapes = [];
  (plugins || []).forEach(function (plugin) {
    (plugin.sources || []).forEach(function (source) {
      if (source.category === reading.category && (source.items || []).indexOf(reading.item) >= 0) {
        shapes = shapes.concat((source.properties || {})[reading.property] || []);
      }
    });
  });
  return shapes;
}

// How the watch shows a reading: 'icon' if it has one (it is the more compact),
// else 'value'; null if it can't show it at all.
function kindOf(plugins, reading) {
  var shapes = declaredShapes(plugins, reading);
  if (shapes.indexOf('icon') >= 0) {
    return 'icon';
  }
  return VALUE_SHAPES.some(function (s) { return shapes.indexOf(s) >= 0; }) ? 'value' : null;
}

// A reading from the list: instance `index` of `category/item`, and the property to show.
function parseReading(instance) {
  var p = (instance && instance.properties) || {};
  var index = p.index && p.index.numericValue ? p.index.numericValue.value : 0;
  return {
    category: textOf(p.category),
    item: textOf(p.item),
    index: typeof index === 'number' ? index : 0,
    property: textOf(p.property)
  };
}

// The readings the watch will show, in the list's order, with how to show each.
function choose(listInstances, plugins) {
  var chosen = [];
  (listInstances || []).forEach(function (instance) {
    var reading = parseReading(instance);
    var kind = reading.category && reading.item && reading.property ? kindOf(plugins, reading) : null;
    if (kind && chosen.length < ITEM_COUNT) {
      chosen.push({ reading: reading, kind: kind });
    }
  });
  return chosen;
}

// What it is: the instance's name ("Palo Alto", "Design review"), or else a
// caption for a known reading ("Phone"), or else the property ("uv index").
function captionOf(instance, reading) {
  var name = instance && instance.properties ? textOf(instance.properties.name) : '';
  var known = CAPTIONS[reading.category + '/' + reading.item + '/' + reading.property];
  return name || known || reading.property.replace(/_/g, ' ');
}

function bytesOf(base64) {
  var binary = atob(base64);
  var bytes = [];
  for (var i = 0; i < binary.length; i++) {
    bytes.push(binary.charCodeAt(i));
  }
  return bytes;
}

// What the watch shows for one reading: { text, caption, icon }.
function itemFor(envelope, chosen) {
  var reading = chosen.reading;
  var instance = envelope && envelope.instances ? envelope.instances[reading.index] : null;
  if (!instance) {
    return { text: '', caption: '', icon: null };
  }
  var payloads = (instance.properties || {})[reading.property];
  var icon = chosen.kind === 'icon' && payloads ? payloads.icon : null;
  if (icon && !(icon.width > 0 && icon.height > 0 && icon.width <= ICON_MAX && icon.height <= ICON_MAX &&
      icon.pixels && icon.palette)) {
    icon = null;
  }
  var text = valueText(payloads);
  if (!icon && !text) {
    return { text: '', caption: '', icon: null };
  }
  return { text: icon ? '' : text, caption: captionOf(instance, reading), icon: icon };
}

function errorCaption(err) {
  var code = err && err.code;
  if (code === 'PERMISSION_DENIED') {
    return 'No permission';
  }
  return code === 'PLUGIN_UNAVAILABLE' ? 'Plugins off' : 'Unavailable';
}

// ---------------------------------------------------------------------------

var state = {
  running: false,
  send: null,
  iconSize: 28,
  list: null,          // the subscription to the list
  subscriptions: [],   // one per chosen reading
  sent: [],            // per item: what the watch last acknowledged
  sentIcon: []         // per item: the icon it last acknowledged
};

function log(message) {
  console.log('PTW1 complications: ' + message);
}

function iconKey(icon) {
  return icon ? icon.width + 'x' + icon.height + ':' + icon.palette + ':' + icon.pixels : '';
}

// Sends item `index` unless the watch already has it.
function sendItem(index, item) {
  var key = JSON.stringify([item.text, item.caption, iconKey(item.icon)]);
  if (state.sent[index] === key) {
    return;
  }
  state.sent[index] = key;
  var message = {
    APP_INDEX: index,
    APP_TEXT: utf8Truncate(item.text, TEXT_BYTES),
    APP_CAPTION: utf8Truncate(item.caption, CAPTION_BYTES)
  };
  var icon = iconKey(item.icon);
  if (icon && state.sentIcon[index] === icon) {
    message.APP_ICON_SAME = 1;
  } else if (icon) {
    message.APP_ICON_W = item.icon.width;
    message.APP_ICON_H = item.icon.height;
    message.APP_ICON_PALETTE = bytesOf(item.icon.palette);
    message.APP_ICON_PIXELS = bytesOf(item.icon.pixels);
  }
  state.send(message, 'complication ' + index, function (ok) {
    if (ok) {
      state.sentIcon[index] = icon;
    } else if (state.sent[index] === key) {
      state.sent[index] = null;   // send it again with the next update
    }
  });
}

function unsubscribeItems() {
  state.subscriptions.forEach(function (s) {
    if (s && typeof s.unsubscribe === 'function') {
      s.unsubscribe();
    }
  });
  state.subscriptions = [];
}

function subscribeItem(index, chosen) {
  var reading = chosen.reading;
  var request = {
    category: reading.category,
    item: reading.item,
    properties: ['name', reading.property],
    onData: function (envelope) {
      sendItem(index, itemFor(envelope, chosen));
    },
    onError: function (err) {
      log(reading.category + '/' + reading.item + ' ' + reading.property + ': ' + (err && err.code));
      sendItem(index, { text: '--', caption: errorCaption(err), icon: null });
    }
  };
  if (chosen.kind === 'icon') {
    request.iconPixelSize = { w: state.iconSize, h: state.iconSize };
  }
  state.subscriptions.push(Pebble.subscribeToSource(request));
}

function onList(envelope) {
  var plugins = typeof Pebble.enumeratePlugins === 'function' ? Pebble.enumeratePlugins() : [];
  var chosen = choose(envelope && envelope.instances, plugins);
  log(chosen.map(function (c) {
    return c.kind + ' ' + c.reading.category + '/' + c.reading.item + ' ' + c.reading.property;
  }).join('; ') || 'nothing to show');
  unsubscribeItems();
  for (var i = 0; i < ITEM_COUNT; i++) {
    if (chosen[i]) {
      subscribeItem(i, chosen[i]);
    } else {
      sendItem(i, { text: '', caption: '', icon: null });
    }
  }
}

// Starts sending readings with `send(message, what, then(ok))`. `iconSize` is
// the icon size, in pixels, the watch's slots want.
function start(send, iconSize) {
  if (state.running) {
    return;
  }
  state.running = true;
  state.send = send;
  state.iconSize = Math.min(iconSize || 28, ICON_MAX);
  if (typeof Pebble.subscribeToSource !== 'function') {
    log('this Pebble app has no plugin API');
    sendItem(0, { text: '--', caption: 'Plugins off', icon: null });
    return;
  }
  state.list = Pebble.subscribeToSource({
    category: 'preferences',
    item: 'complications',
    onData: onList,
    onError: function (err) {
      log('the list: ' + (err && err.code));
      unsubscribeItems();
      sendItem(0, { text: '--', caption: errorCaption(err), icon: null });
      for (var i = 1; i < ITEM_COUNT; i++) {
        sendItem(i, { text: '', caption: '', icon: null });
      }
    }
  });
}

function stop() {
  if (!state.running) {
    return;
  }
  unsubscribeItems();
  if (state.list && typeof state.list.unsubscribe === 'function') {
    state.list.unsubscribe();
  }
  state.list = null;
  state.running = false;
}

module.exports = {
  start: start,
  stop: stop,
  // For tests.
  utf8Truncate: utf8Truncate,
  choose: choose,
  itemFor: itemFor,
  ITEM_COUNT: ITEM_COUNT
};
