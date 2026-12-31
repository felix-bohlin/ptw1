// Tests for src/pkjs/napper.js, the baby's nap from Napper, and for how
// src/pkjs/index.js signs in and passes it on. Run with
// `node --test test/*.test.js`.
//
// Napper is faked from what its unofficial clients document; nothing here was
// recorded from the real service.

process.env.TZ = 'Europe/Stockholm';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'src', 'pkjs');
const MINUTE = 60;
const DAY = 24 * 60 * MINUTE;
const NAP_SLOT = 15;
const NOON = new Date(2026, 11, 11, 12, 0).getTime() / 1000;

let now = NOON;
let requests = [];
let server = null;    // (request) -> { status, body, headers }, or null for no answer
let storage = {};

const realNow = Date.now;
Date.now = () => now * 1000;
test.after(() => { Date.now = realNow; });

global.localStorage = {
  getItem: (k) => (k in storage ? storage[k] : null),
  setItem: (k, v) => { storage[k] = String(v); }
};
global.XMLHttpRequest = function () {
  const headers = {};
  this.open = (method, url) => { this.method = method; this.path = url.replace('https://api.napper.app', ''); };
  this.setRequestHeader = (k, v) => { headers[k] = v; };
  this.getResponseHeader = (k) => (this.answer.headers || {})[k] || null;
  this.send = (body) => {
    const request = { method: this.method, path: this.path, headers, body: body && JSON.parse(body) };
    requests.push(request);
    this.answer = server(request);
    if (!this.answer) {
      this.onerror();
      return;
    }
    this.status = this.answer.status || 200;
    this.responseText = JSON.stringify(this.answer.body || {});
    this.onload();
  };
};

function tokens(n, expires = now + 30 * DAY) {
  return { item: { idToken: { token: 'id' + n, payload: { exp: expires } }, refreshToken: { token: 'refresh' + n } } };
}

function load(file) {
  const resolved = require.resolve(path.join(SRC, file));
  delete require.cache[resolved];
  return require(resolved);
}

// napper.js afresh, signed in unless `account` says otherwise.
function start(account = {
  idToken: 'id1', refreshToken: 'refresh1', expires: NOON + 30 * DAY, babies: [{ id: 'b1', name: 'Alma' }]
}) {
  now = NOON;
  requests = [];
  storage = account ? { 'ptw1-napper': JSON.stringify(account) } : {};
  return load('napper.js');
}

function check(napper, baby = '') {
  let result;
  napper.check(baby, (r) => { result = r; });
  return result;
}

const iso = (t) => new Date(t * 1000).toISOString();
const nap = (minutesAgo, more = {}) =>
  Object.assign({ category: 'NAP', isOpen: true, start: iso(NOON - minutesAgo * MINUTE) }, more);
const day = (...logs) => ({ body: { item: { logs } } });

// --- The nap -------------------------------------------------------------------

test('a running nap: when it started', () => {
  const { reading, NAP } = start();
  assert.deepEqual(reading({ logs: [nap(42)] }), { NAP_STATE: NAP.RUNNING, NAP_START: NOON - 42 * MINUTE });
});

test('no nap: none, one that is over, one skipped, or another kind of log', () => {
  const { reading, NAP } = start();
  const none = { NAP_STATE: NAP.NONE };
  assert.deepEqual(reading({}), none);
  assert.deepEqual(reading({ logs: [nap(60, { isOpen: false }), nap(5, { skipped: true }),
    nap(5, { category: 'NURSING' }), null, nap(5, { start: 'bad' })] }), none);
});

test('pauses that are over move the start later; an open one stops the count', () => {
  const { reading, NAP } = start();
  const over = { start: (NOON - 60 * MINUTE) * 1000, end: (NOON - 50 * MINUTE) * 1000 };
  assert.deepEqual(reading({ logs: [nap(100, { pauses: [over] })] }),
    { NAP_STATE: NAP.RUNNING, NAP_START: NOON - 90 * MINUTE });
  assert.deepEqual(reading({ logs: [nap(100, { pauses: [over, { start: iso(NOON - 25 * MINUTE), end: null }] })] }),
    { NAP_STATE: NAP.PAUSED, NAP_START: NOON - 90 * MINUTE, NAP_ELAPSED: 65 * MINUTE });
});

test('a nap left open at bedtime is over; one after an earlier bedtime is not', () => {
  const { reading, NAP } = start();
  const bed = (minutesAgo) => nap(minutesAgo, { category: 'BED_TIME' });
  assert.equal(reading({ logs: [bed(10)], openLogsPreviousDay: [nap(300)] }).NAP_STATE, NAP.NONE);
  assert.equal(reading({ logs: [nap(10)], openLogsPreviousDay: [bed(900)] }).NAP_STATE, NAP.RUNNING);
});

test('times without a zone are in UTC', () => {
  const { reading } = start();
  assert.equal(reading({ logs: [nap(5, { start: '2026-12-11T10:30:00.000' })] }).NAP_START,
    Date.UTC(2026, 11, 11, 10, 30) / 1000);
});

// --- Asking Napper -------------------------------------------------------------

test('asks for the local day of the chosen baby, and only reads', () => {
  const napper = start({ idToken: 'id1', refreshToken: 'r', expires: NOON + 30 * DAY,
    babies: [{ id: 'b1' }, { id: 'b/2' }] });
  server = () => day(nap(1));
  check(napper);
  check(napper, 'b/2');
  check(napper, 'gone');
  assert.deepEqual(requests.map((r) => r.method + ' ' + r.path), ['b1', 'b%2F2', 'b1']
    .map((b) => 'GET /logs-by-day/' + b + '/2026-12-11'));
  assert.equal(requests[0].headers.Authorization, 'Bearer id1');
  assert.equal(requests[0].headers['Local-Timestamp'], '2026-12-11T12:00:00.000+01:00');
  assert.equal(requests[0].headers.Device, requests[1].headers.Device);
});

test('renews tokens about to expire, keeping both new ones', () => {
  const napper = start({ idToken: 'id1', refreshToken: 'refresh1', expires: NOON + 6 * DAY, babies: [{ id: 'b1' }] });
  server = (r) => (r.path === '/auth/refresh-token' ? { body: tokens(2) } : day(nap(1)));
  assert.equal(check(napper).NAP_STATE, napper.NAP.RUNNING);
  assert.deepEqual(requests[0].body, { idToken: 'id1', refreshToken: 'refresh1' });
  assert.equal(requests[1].headers.Authorization, 'Bearer id2');
  assert.equal(JSON.parse(storage['ptw1-napper']).refreshToken, 'refresh2');
});

test('renews once when turned down, and signs out when that is turned down too', () => {
  const napper = start();
  server = (r) => (r.path === '/auth/refresh-token' ? { body: tokens(2) } :
    r.headers.Authorization === 'Bearer id2' ? day() : { status: 401 });
  assert.equal(check(napper).NAP_STATE, napper.NAP.NONE);
  server = () => ({ status: 401 });
  assert.equal(check(napper).NAP_STATE, napper.NAP.SIGNED_OUT);
  assert.equal(napper.status().error, 'EXPIRED');
  assert.equal(napper.status().signedIn, false);
});

test('no answer: nothing for the watch, and still signed in', () => {
  const napper = start();
  server = () => null;
  assert.equal(check(napper), null);
  assert.equal(napper.status().error, 'OFFLINE');
  // The same while renewing: only a refusal signs out.
  storage['ptw1-napper'] = JSON.stringify({ idToken: 'i', refreshToken: 'r', expires: now, babies: [{ id: 'b1' }] });
  assert.equal(check(napper), null);
  assert.equal(napper.status().signedIn, true);
});

test('too many requests: none until Napper says', () => {
  const napper = start();
  server = () => ({ status: 429, headers: { 'Retry-After': '600' } });
  assert.equal(check(napper), null);
  server = () => day(nap(1));
  now += 599;
  assert.equal(check(napper), null);
  assert.equal(requests.length, 1);
  now += 1;
  assert.equal(check(napper).NAP_STATE, napper.NAP.RUNNING);
  assert.equal(napper.status().error, null);
});

test('an answer it does not understand is not taken for "no nap"', () => {
  const napper = start();
  server = () => ({ body: { something: 'else' } });
  assert.equal(check(napper), null);
  assert.equal(napper.status().error, 'UNEXPECTED');
});

// --- index.js and the settings page ----------------------------------------------

function phone(account) {
  start(account);
  storage['ptw1-settings'] = JSON.stringify({ SLOT3: NAP_SLOT, SLOT6: 0, SLOT9: 0 });
  const handlers = {}, sent = [];
  let page = '';
  global.Pebble = {
    openURL: (url) => { page = decodeURIComponent(url); },
    addEventListener: (name, fn) => { handlers[name] = fn; },
    sendAppMessage: (message, ok) => { sent.push(message); ok(); }
  };
  load('app_weather.js');
  load('complications.js');
  load('index.js');
  return {
    handlers,
    sent,
    naps: () => sent.filter((m) => 'NAP_STATE' in m),
    page: () => { handlers.showConfiguration(); return page; },
    save: (values) => handlers.webviewclosed({ response: encodeURIComponent(JSON.stringify(values)) })
  };
}

test('signing in: the email address, then the code, then the nap', () => {
  const p = phone(null);
  server = (r) => ({
    '/auth/send-otp': {}, '/auth/email-login': { body: tokens(1) },
    '/babies': { body: { items: [{ id: 'b1', type: 'BABY', name: '<Alma>' }] } }
  }[r.path] || day(nap(42)));
  p.handlers.ready();
  assert.deepEqual(p.naps(), [{ NAP_STATE: 3 }]);
  assert.match(p.page(), /name="NAPPER_EMAIL"/);
  assert.doesNotMatch(p.page(), /name="NAPPER_CODE"/);

  p.save({ NAPPER_EMAIL: ' me@example.com ', NAPPER_CODE: '' });
  assert.equal(requests[0].body.email, 'me@example.com');
  assert.match(p.page(), /name="NAPPER_CODE"/);

  p.save({ NAPPER_EMAIL: '', NAPPER_CODE: '123 456' });
  assert.deepEqual(requests[1].body, { email: 'me@example.com', otp: '123456', useDeviceId: false });
  assert.deepEqual(p.naps().pop(), { NAP_STATE: 1, NAP_START: NOON - 42 * MINUTE });
  const page = p.page();
  assert.match(page, /&lt;Alma&gt;/);
  assert.doesNotMatch(page, /id1|refresh1/);   // the tokens stay out of it
  assert.doesNotMatch(storage['ptw1-settings'], /NAPPER_(EMAIL|CODE)|example/);
});

test('a wrong code says so and can be tried again', () => {
  const p = phone(null);
  server = (r) => (r.path === '/auth/email-login' ? { status: 400 } : {});
  p.save({ NAPPER_EMAIL: 'me@example.com' });
  p.save({ NAPPER_CODE: '000000' });
  assert.match(p.page(), /didn&#39;t accept that code/);
  assert.match(p.page(), /name="NAPPER_CODE"/);
});

test('signing out forgets the tokens and tells the watch', () => {
  const p = phone(undefined);
  server = () => ({});
  p.save({ NAPPER_SIGN_OUT: 1 });
  assert.equal(requests[0].path, '/auth/signout');
  assert.doesNotMatch(storage['ptw1-napper'], /id1|refresh1/);
  assert.deepEqual(p.naps(), [{ NAP_STATE: 3 }]);
});

test('Napper is asked when the watch asks, and never when no slot shows the nap', () => {
  const p = phone(undefined);
  server = () => day(nap(3));
  p.handlers.appmessage({ payload: { NAP_REQUEST: 1 } });
  assert.equal(p.naps().length, 1);
  server = () => null;
  p.handlers.appmessage({ payload: { NAP_REQUEST: 1 } });
  assert.equal(p.naps().length, 1);           // offline: the watch keeps counting
  p.save({ SLOT3: 0 });
  requests = [];
  p.handlers.appmessage({ payload: { NAP_REQUEST: 1 } });
  assert.equal(requests.length, 0);
});

test('the 12 o\'clock slot can be set on the settings page and shows the nap', () => {
  const p = phone(undefined);
  server = () => day(nap(3));
  assert.match(p.page(), /name="SLOT12"/);
  p.save({ SLOT3: 0, SLOT12: NAP_SLOT });
  assert.equal(p.sent.find((m) => 'SLOT12' in m).SLOT12, NAP_SLOT);
  assert.equal(p.naps().length, 1);
});
