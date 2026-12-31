// Checks that the numbers the watch and the phone send each other mean the same
// on both sides: the C enums in src/c and their copies in src/pkjs. Run with
// `node --test test/*.test.js`.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const source = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8')
  .replace(/\/\/.*$/gm, '')
  .replace(/\/\*[\s\S]*?\*\//g, '');

// The members of `typedef enum { ... } name;` in a C file, with their values:
// { NAME: value }, leaving out the ..._COUNT at the end.
function cEnum(file, name) {
  const m = new RegExp('typedef enum \\{([^}]*)\\} ' + name + ';').exec(source(file));
  assert.ok(m, name + ' not found in ' + file);
  const out = {};
  let next = 0;
  m[1].split(',').map((s) => s.trim()).filter(Boolean).forEach((member) => {
    const [key, value] = member.split('=').map((s) => s.trim());
    next = value === undefined ? next : Number(value);
    if (!/_COUNT$/.test(key)) {
      out[key] = next;
    }
    next++;
  });
  return out;
}

// { NAME: value } with `prefix` added to each name.
function prefixed(prefix, object) {
  const out = {};
  Object.keys(object).forEach((k) => { out[prefix + k] = object[k]; });
  return out;
}

test('slot kinds: SlotKind in settings.h and SLOT in config.js', () => {
  const config = require('../src/pkjs/config.js');
  assert.deepEqual(prefixed('SLOT_', config.SLOT), cEnum('src/c/settings.h', 'SlotKind'));
});

test("the weather slots: settings_slot_is_weather() and the settings page's Weather group", () => {
  const config = require('../src/pkjs/config.js');
  const m = /settings_slot_is_weather\(SlotKind kind\) \{[^}]*\{([^}]*)\}/.exec(source('src/c/settings.c'));
  assert.ok(m, 'the weather table in settings_slot_is_weather() not found');
  const inC = m[1].match(/\[SLOT_\w+\] = true/g).map((s) => /\[SLOT_(\w+)\]/.exec(s)[1]).sort();
  const inJs = Object.keys(config.SLOT).filter((k) => config.isWeatherSlot(config.SLOT[k])).sort();
  assert.deepEqual(inJs, inC);
});

test('weather conditions: WeatherCondition in weather.h and CONDITION in common.js', () => {
  const common = require('../src/pkjs/common.js');
  assert.deepEqual(prefixed('WEATHER_', common.CONDITION), cEnum('src/c/weather.h', 'WeatherCondition'));
});

test('nap states: NapState in nap.h and NAP in napper.js', () => {
  const napper = require('../src/pkjs/napper.js');
  assert.deepEqual(prefixed('NAP_', napper.NAP), cEnum('src/c/nap.h', 'NapState'));
});
