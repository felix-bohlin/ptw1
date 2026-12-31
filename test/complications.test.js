// Tests for src/pkjs/complications.js: readings from the Pebble app's
// Complications list. Run with `node --test test/*.test.js`.
//
// The Pebble app's plugin API is faked: `plugins` is what enumeratePlugins()
// returns, and each subscription is kept so a test can feed it data or an
// error. The shapes follow the Pebble app's plugin code (libpebble3's
// Plugin.kt and PreferencesPlugin.kt) and its emulator (pypkjs).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const MODULE = path.join(__dirname, '..', 'src', 'pkjs', 'complications.js');

// --- Fake Pebble app ----------------------------------------------------------

let plugins = [];
let subscriptions = [];   // { request, active }
let sent = [];            // the messages the watch acknowledged
let acknowledge = true;   // whether the watch acknowledges the next messages

function fakePebble({ withApi = true } = {}) {
  global.console.log = () => {};
  global.Pebble = withApi ? {
    enumeratePlugins: () => plugins,
    subscribeToSource(request) {
      const s = { request, active: true, unsubscribe() { s.active = false; } };
      subscriptions.push(s);
      return s;
    }
  } : {};
}

// A fresh copy of the module, since it keeps its subscriptions in module state.
function load() {
  delete require.cache[require.resolve(MODULE)];
  return require(MODULE);
}

function send(message, what, then) {
  if (acknowledge) {
    sent.push(message);
  }
  then(acknowledge);
}

function reset(options) {
  plugins = [WEATHER, PHONE, CALENDAR];
  subscriptions = [];
  sent = [];
  acknowledge = true;
  fakePebble(options);
  return load();
}

function source(category, item) {
  return subscriptions.filter((s) => s.active && s.request.category === category &&
    s.request.item === item);
}

// --- Made-up plugins and readings ---------------------------------------------

const WEATHER = { name: 'Weather', sources: [{ category: 'weather', items: ['location'], properties: {
  name: ['shortText'], temperature: ['shortText', 'numericValue'],
  condition: ['shortText', 'icon', 'image'], sunrise: ['timestamp']
} }] };
const PHONE = { name: 'Phone', sources: [{ category: 'phone', items: ['phone_state'], properties: {
  battery_level: ['numericValue', 'shortText']
} }] };
const CALENDAR = { name: 'Calendar', sources: [{ category: 'calendar', items: ['event'], properties: {
  name: ['shortText'], starts_at: ['shortText', 'timestamp']
} }] };

const short = (text) => ({ shortText: { text } });

function wanted(category, item, index, property) {
  return { properties: { category: short(category), item: short(item),
    index: { numericValue: { value: index } }, property: short(property) } };
}

const LIST = { instances: [
  wanted('weather', 'location', 0, 'temperature'),
  wanted('phone', 'phone_state', 0, 'battery_level'),
  wanted('calendar', 'event', 0, 'starts_at'),
  wanted('weather', 'location', 0, 'condition'),
  wanted('phone', 'phone_state', 0, 'battery_level')
] };

// A 3 x 2 glyph: palette 0 transparent, 1 black.
const ICON = { width: 3, height: 2, palette: Buffer.from([0x00, 0xC0]).toString('base64'),
  pixels: Buffer.from([0x10, 0x10, 0x01, 0x00]).toString('base64') };

const weatherData = (temp, icon) => ({ instances: [{ properties: {
  name: short('Göteborg'), temperature: short(temp), condition: { shortText: { text: 'Rain' }, icon }
} }] });

// --- Tests ----------------------------------------------------------------------

test('the first readings the watch can show go to the slots in the list\'s order', () => {
  const c = reset();
  c.start(send, 28);
  const list = source('preferences', 'complications');
  assert.equal(list.length, 1);
  list[0].request.onData(LIST);
  // Four slots: the fifth reading in the list is not subscribed to.
  assert.deepEqual(subscriptions.slice(1).map((s) => s.request.category + '/' + s.request.item),
    ['weather/location', 'phone/phone_state', 'calendar/event', 'weather/location']);
  assert.deepEqual(subscriptions[1].request.properties, ['name', 'temperature']);
  assert.equal(subscriptions[1].request.iconPixelSize, undefined);

  subscriptions[1].request.onData(weatherData('6°'));
  subscriptions[2].request.onData({ instances: [{ properties: {
    battery_level: { numericValue: { value: 86.6, unit: '%' } } } }] });
  subscriptions[3].request.onData({ instances: [{ properties: {
    name: short('Tandläkaren'), starts_at: short('14:30') } }] });
  subscriptions[4].request.onData(weatherData('6°'));
  assert.deepEqual(sent, [
    { APP_INDEX: 0, APP_TEXT: '6°', APP_CAPTION: 'Göteborg' },
    { APP_INDEX: 1, APP_TEXT: '87%', APP_CAPTION: 'Phone' },
    { APP_INDEX: 2, APP_TEXT: '14:30', APP_CAPTION: 'Tandläkaren' },
    { APP_INDEX: 3, APP_TEXT: 'Rain', APP_CAPTION: 'Göteborg' }
  ]);
});

test('readings no installed plugin offers, or only as shapes the watch can\'t show, are skipped', () => {
  const c = reset();
  c.start(send, 28);
  source('preferences', 'complications')[0].request.onData({ instances: [
    wanted('finance', 'stock', 0, 'price'),            // no plugin
    wanted('weather', 'location', 0, 'sunrise'),       // a timestamp only
    wanted('weather', 'location', 0, 'condition')
  ] });
  assert.equal(subscriptions.length, 2);
  const condition = subscriptions[1].request;
  assert.deepEqual(condition.properties, ['name', 'condition']);
  assert.deepEqual(condition.iconPixelSize, { w: 28, h: 28 });
  // The other three slots are cleared.
  assert.deepEqual(sent, [
    { APP_INDEX: 1, APP_TEXT: '', APP_CAPTION: '' },
    { APP_INDEX: 2, APP_TEXT: '', APP_CAPTION: '' },
    { APP_INDEX: 3, APP_TEXT: '', APP_CAPTION: '' }
  ]);
});

test('an icon is sent once; after that the watch is told it is unchanged', () => {
  const c = reset();
  c.start(send, 22);
  source('preferences', 'complications')[0].request.onData({ instances: [
    wanted('weather', 'location', 0, 'condition')
  ] });
  sent = [];
  const condition = subscriptions[1].request;
  condition.onData(weatherData('6°', ICON));
  assert.deepEqual(sent, [{
    APP_INDEX: 0, APP_TEXT: '', APP_CAPTION: 'Göteborg',
    APP_ICON_W: 3, APP_ICON_H: 2, APP_ICON_PALETTE: [0x00, 0xC0], APP_ICON_PIXELS: [0x10, 0x10, 0x01, 0x00]
  }]);
  // The same again: nothing to send.
  condition.onData(weatherData('7°', ICON));
  assert.equal(sent.length, 1);
  // A new place, same icon: the text goes, the icon doesn't.
  condition.onData({ instances: [{ properties: { name: short('Oslo'), condition: { icon: ICON } } }] });
  assert.deepEqual(sent[1], { APP_INDEX: 0, APP_TEXT: '', APP_CAPTION: 'Oslo', APP_ICON_SAME: 1 });
});

test('a message the watch didn\'t take is sent again with the next update', () => {
  const c = reset();
  c.start(send, 28);
  source('preferences', 'complications')[0].request.onData({ instances: [
    wanted('weather', 'location', 0, 'condition')
  ] });
  sent = [];
  acknowledge = false;
  subscriptions[1].request.onData(weatherData('6°', ICON));
  acknowledge = true;
  subscriptions[1].request.onData(weatherData('6°', ICON));
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].APP_ICON_PIXELS, [0x10, 0x10, 0x01, 0x00]);
});

test('an icon too large for the watch falls back to the text', () => {
  const c = reset();
  c.start(send, 28);
  source('preferences', 'complications')[0].request.onData({ instances: [
    wanted('weather', 'location', 0, 'condition')
  ] });
  sent = [];
  subscriptions[1].request.onData(weatherData('6°', Object.assign({}, ICON, { width: 40 })));
  assert.deepEqual(sent, [{ APP_INDEX: 0, APP_TEXT: 'Rain', APP_CAPTION: 'Göteborg' }]);
});

test('without the plugin API, or with plugins off, the first slot says so', () => {
  let c = reset({ withApi: false });
  c.start(send, 28);
  assert.deepEqual(sent, [{ APP_INDEX: 0, APP_TEXT: '--', APP_CAPTION: 'Plugins off' }]);

  c = reset();
  c.start(send, 28);
  source('preferences', 'complications')[0].request.onError({ code: 'PLUGIN_UNAVAILABLE' });
  assert.deepEqual(sent[0], { APP_INDEX: 0, APP_TEXT: '--', APP_CAPTION: 'Plugins off' });
});

test('a reading the user hasn\'t allowed says so in its slot', () => {
  const c = reset();
  c.start(send, 28);
  source('preferences', 'complications')[0].request.onData(LIST);
  sent = [];
  subscriptions[3].request.onError({ code: 'PERMISSION_DENIED', message: 'denied' });
  assert.deepEqual(sent, [{ APP_INDEX: 2, APP_TEXT: '--', APP_CAPTION: 'No permission' }]);
});

test('a new list replaces the subscriptions, and stopping ends them all', () => {
  const c = reset();
  c.start(send, 28);
  const list = source('preferences', 'complications')[0];
  list.request.onData(LIST);
  const first = subscriptions.slice(1);
  list.request.onData({ instances: [wanted('phone', 'phone_state', 0, 'battery_level')] });
  assert.ok(first.every((s) => !s.active));
  assert.equal(source('phone', 'phone_state').length, 1);
  c.stop();
  assert.ok(subscriptions.every((s) => !s.active));
  // Starting again subscribes to the list afresh.
  c.start(send, 28);
  assert.equal(source('preferences', 'complications').length, 1);
});

test('text is cut to what the watch holds, never inside a character', () => {
  const c = reset();
  assert.equal(c.utf8Truncate('abc', 2), 'ab');
  assert.equal(c.utf8Truncate('åäö', 5), 'åä');          // 2 bytes each
  assert.equal(c.utf8Truncate('a€b', 3), 'a');           // € is 3 bytes
  assert.equal(c.utf8Truncate('🌧️ rain', 4), '🌧');       // 4 bytes, then a 3-byte selector
  assert.equal(c.utf8Truncate('x'.repeat(40), 23).length, 23);
});
