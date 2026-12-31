// Reads the baby's nap in progress from Napper (https://napper.app), through
// the private interface its own app uses. Napper has no public one, so this
// follows what unofficial clients found out, and an update of theirs can break
// it: https://github.com/g-nogueira/home-assistant-napper and
// https://github.com/eduardobittencourt/napper-ha (docs/NAPPER-API.md).
//
// It only reads: nothing here creates or changes anything in Napper. Signing in
// takes the account's email address and the one-time code Napper emails to it.
// The tokens that gives stay in this app's storage on the phone.
// ES5 for every PebbleKit JS runtime.

var common = require('./common');

var API = 'https://api.napper.app';
var APP_VERSION = '6.89.0';  // the Napper app version the interface was described from
var STORAGE_KEY = 'ptw1-napper';

// Keep in sync with NapState in src/c/nap.h.
var NAP = {
  NONE: 0,
  RUNNING: 1,
  PAUSED: 2,
  SIGNED_OUT: 3
};

var DAY_S = 24 * 60 * 60;
var REFRESH_BEFORE_S = 7 * DAY_S;     // renew the tokens this long before they expire
var TOKEN_LIFETIME_S = 30 * DAY_S;    // when Napper doesn't say
var RATE_LIMIT_S = 5 * 60;            // how long to hold off when Napper doesn't say
var REQUEST_TIMEOUT_MS = 20 * 1000;

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

// What is stored: { device, email, idToken, refreshToken, expires, babies:
// [{ id, name }], codeSentTo, error, checkedAt }. Signed in while there is a
// refresh token.
function load() {
  return common.readJSON(STORAGE_KEY) || {};
}

// Stores `changes` over what is stored.
function save(changes) {
  var state = load();
  Object.keys(changes).forEach(function (k) {
    state[k] = changes[k];
  });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  return state;
}

function signedIn() {
  return !!load().refreshToken;
}

// Forgets the account, but not the device ID, which stays the same.
function forget(error) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ device: load().device, error: error }));
}

// --- Requests ------------------------------------------------------------------

function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    var r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r & 3) | 8).toString(16);
  });
}

function deviceId() {
  return load().device || save({ device: uuid() }).device;
}

function pad(n, width) {
  var s = String(n);
  while (s.length < width) {
    s = '0' + s;
  }
  return s;
}

function localDay(d) {
  return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2);
}

// "2026-12-31T13:05:00.000+01:00"
function localTimestamp(d) {
  var offset = -d.getTimezoneOffset(), abs = Math.abs(offset);
  return localDay(d) + 'T' + pad(d.getHours(), 2) + ':' + pad(d.getMinutes(), 2) + ':' +
    pad(d.getSeconds(), 2) + '.' + pad(d.getMilliseconds(), 3) + (offset < 0 ? '-' : '+') +
    pad(Math.floor(abs / 60), 2) + ':' + pad(abs % 60, 2);
}

// No requests before this time (seconds), after Napper said there were too many.
var holdUntil = 0;

function parse(text) {
  try {
    return JSON.parse(text);
  } catch (e) {
    return null;
  }
}

function retryAfter(xhr, data) {
  var header = null;
  try {
    header = parseInt(xhr.getResponseHeader('Retry-After'), 10);
  } catch (e) {
    // Not every runtime gives a missing header as null.
  }
  if (header > 0) {
    return header;
  }
  return data && data.retryAfterMs > 0 ? Math.ceil(data.retryAfterMs / 1000) : RATE_LIMIT_S;
}

// Calls done(status, data) once: `status` 0 means no answer, and `data` is the
// parsed JSON (Napper labels it as plain text) or null.
function request(method, path, body, token, done) {
  if (nowSeconds() < holdUntil) {
    done(429, null);
    return;
  }
  var xhr = new XMLHttpRequest();
  var finished = false;
  var timer = null;
  var finish = function (status, data) {
    if (!finished) {
      finished = true;
      clearTimeout(timer);
      done(status, data);
    }
  };
  xhr.onload = function () {
    var data = parse(xhr.responseText);
    if (xhr.status === 429) {
      holdUntil = nowSeconds() + retryAfter(xhr, data);
    }
    finish(xhr.status, data);
  };
  xhr.onerror = function () {
    finish(0, null);
  };
  xhr.open(method, API + path);
  var headers = {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    'Source': 'APP',
    'Version': APP_VERSION,
    'Device': deviceId(),
    'Language': 'en',
    'Locale': 'en-US',
    'Local-Timestamp': localTimestamp(new Date(Date.now()))
  };
  if (token) {
    headers.Authorization = 'Bearer ' + token;
  }
  Object.keys(headers).forEach(function (name) {
    xhr.setRequestHeader(name, headers[name]);
  });
  // PebbleKit JS on iOS has no xhr.timeout.
  timer = setTimeout(function () {
    finish(0, null);
  }, REQUEST_TIMEOUT_MS);
  xhr.send(body ? JSON.stringify(body) : null);
}

function ok(status) {
  return status >= 200 && status < 300;
}

// Takes the tokens from a sign-in or renewal. False if the answer has none.
function saveTokens(data) {
  var item = data && data.item;
  var id = item && item.idToken, refresh = item && item.refreshToken;
  if (!id || !id.token || !refresh || !refresh.token) {
    return false;
  }
  save({
    idToken: id.token,
    refreshToken: refresh.token,
    expires: Number(id.payload && id.payload.exp) || nowSeconds() + TOKEN_LIFETIME_S
  });
  return true;
}

// Renews the tokens. Each renewal replaces both, and the old ones stop working.
// Calls done(problem), null if it went well.
function renew(done) {
  var state = load();
  request('POST', '/auth/refresh-token',
    { idToken: state.idToken, refreshToken: state.refreshToken }, null, function (status, data) {
      if (load().refreshToken !== state.refreshToken) {
        done('CHANGED');  // signed out, or in again, meanwhile
      } else if (ok(status) && saveTokens(data)) {
        done(null);
      } else if (status === 400 || status === 401 || status === 403) {
        forget('EXPIRED');
        done('EXPIRED');
      } else {
        done(problem(status));
      }
    });
}

function problem(status) {
  if (status === 0) {
    return 'OFFLINE';
  }
  return status === 429 ? 'RATE_LIMIT' : 'UNEXPECTED';
}

// GETs `path` as the signed-in user, renewing the tokens first if they are about
// to expire, or once if Napper turns them down. Calls done(problem, data).
function get(path, done) {
  var ask = function (renewed) {
    request('GET', path, null, load().idToken, function (status, data) {
      if (status === 401 && !renewed) {
        renewThenAsk();
      } else if (ok(status) && data) {
        done(null, data);
      } else {
        done(problem(status), null);
      }
    });
  };
  var renewThenAsk = function () {
    renew(function (failed) {
      if (failed) {
        done(failed, null);
      } else {
        ask(true);
      }
    });
  };
  if (load().expires - nowSeconds() < REFRESH_BEFORE_S) {
    renewThenAsk();
  } else {
    ask(false);
  }
}

// --- Signing in ------------------------------------------------------------------

// Has Napper email a one-time code to `email`. Calls done() when it has, or
// hasn't: status() says which.
function sendCode(email, done) {
  request('POST', '/auth/send-otp',
    { email: email, useDeviceId: false, source: 'APP', language: 'en' }, null, function (status) {
      save(ok(status) ? { codeSentTo: email, error: null } :
        { codeSentTo: null, error: status === 400 ? 'BAD_EMAIL' : problem(status) });
      done();
    });
}

// Signs in with the code sent to the address in sendCode().
function signIn(code, done) {
  var email = load().codeSentTo;
  request('POST', '/auth/email-login',
    { email: email, otp: code, useDeviceId: false }, null, function (status, data) {
      if (ok(status) && saveTokens(data)) {
        save({ email: email, codeSentTo: null, error: null });
        fetchBabies(done);
        return;
      }
      save({ error: status === 400 || status === 401 || status === 403 ? 'BAD_CODE' :
        problem(status) });
      done();
    });
}

function signOut() {
  var state = load();
  forget(null);
  if (state.refreshToken) {
    // Best effort: the tokens are gone from the phone either way.
    request('POST', '/auth/signout', { refreshToken: state.refreshToken }, state.idToken,
      function () {});
  }
}

function fetchBabies(done) {
  get('/babies', function (failed, data) {
    if (!failed && Array.isArray(data.items)) {
      save({
        babies: data.items.filter(function (b) {
          return b && b.id && (!b.type || b.type === 'BABY');
        }).map(function (b) {
          return { id: String(b.id), name: String(b.name || 'Baby') };
        })
      });
    }
    done(failed);
  });
}

// --- The nap ---------------------------------------------------------------------

// Seconds from a time as Napper writes it: ISO 8601, or milliseconds. Null if
// there is none.
function time(value) {
  var ms = typeof value === 'number' ? value : NaN;
  if (typeof value === 'string' && value) {
    // One without a time zone is in UTC.
    ms = Date.parse(/(Z|[+-]\d\d:?\d\d)$/i.test(value) ? value : value + 'Z');
  }
  return isNaN(ms) ? null : Math.floor(ms / 1000);
}

// The nap in progress in a day's logs (the `item` of /logs-by-day), as the
// message for the watch. NAP_START is when the nap started, moved later by the
// pauses that are over, so the watch counts only time asleep. For a paused
// nap NAP_ELAPSED is how long it had lasted when the pause began.
function reading(item) {
  var logs = (item.logs || []).concat(item.openLogsPreviousDay || []);
  var nap = null, bedTime = null;
  logs.forEach(function (log) {
    var start = log && time(log.start);
    if (start === null || start === undefined) {
      return;
    }
    if (log.category === 'BED_TIME' && (bedTime === null || start > bedTime)) {
      bedTime = start;
    }
    if (log.category === 'NAP' && log.isOpen && !log.skipped && (!nap || start > nap.start)) {
      nap = { start: start, pauses: log.pauses || [] };
    }
  });
  // A nap still open when the baby went to bed was left running by mistake.
  if (!nap || (bedTime !== null && bedTime > nap.start)) {
    return { NAP_STATE: NAP.NONE };
  }
  var paused = 0, pausedSince = null;
  nap.pauses.forEach(function (p) {
    var from = p && time(p.start), to = p && time(p.end);
    if (!from) {
      return;
    }
    if (to) {
      paused += Math.max(0, to - from);
    } else {
      pausedSince = pausedSince === null ? from : Math.min(pausedSince, from);
    }
  });
  var start = nap.start + paused;
  if (pausedSince !== null) {
    return { NAP_STATE: NAP.PAUSED, NAP_START: start, NAP_ELAPSED: Math.max(0, pausedSince - start) };
  }
  return { NAP_STATE: NAP.RUNNING, NAP_START: start };
}

// The baby to show: the one chosen, or else the account's first.
function babyId(chosen) {
  var babies = load().babies || [];
  var match = babies.filter(function (b) { return b.id === chosen; })[0] || babies[0];
  return match ? match.id : null;
}

// One check at a time; those asked for meanwhile get its answer.
var waiting = null;

// Calls done(reading) with the message for the watch, or done(null) if Napper
// couldn't be asked, so the watch goes on with what it knows.
function check(chosenBaby, done) {
  if (!signedIn()) {
    done({ NAP_STATE: NAP.SIGNED_OUT });
    return;
  }
  if (waiting) {
    waiting.push(done);
    return;
  }
  waiting = [done];
  var finish = function (failed, result) {
    if (failed) {
      console.log('PTW1 nap: ' + failed);
    }
    if (failed !== 'CHANGED' && signedIn()) {
      save(failed ? { error: failed } : { error: null, checkedAt: nowSeconds() });
    }
    var callbacks = waiting;
    waiting = null;
    var answer = signedIn() ? result : { NAP_STATE: NAP.SIGNED_OUT };
    callbacks.forEach(function (callback) {
      callback(answer);
    });
  };
  var fetchNap = function () {
    var id = babyId(chosenBaby);
    if (!id) {
      finish('NO_BABY', null);
      return;
    }
    get('/logs-by-day/' + encodeURIComponent(id) + '/' + localDay(new Date(Date.now())),
      function (failed, data) {
        if (!failed && !data.item) {
          failed = 'UNEXPECTED';
        }
        finish(failed, failed ? null : reading(data.item));
      });
  };
  if (babyId(chosenBaby)) {
    fetchNap();
  } else {
    fetchBabies(function (failed) {
      if (failed) {
        finish(failed, null);
      } else {
        fetchNap();
      }
    });
  }
}

// For the settings page; never the tokens.
function status() {
  var state = load();
  return {
    signedIn: signedIn(),
    email: state.email || '',
    codeSentTo: state.codeSentTo || '',
    babies: state.babies || [],
    error: state.error || null,
    checkedAt: state.checkedAt || 0
  };
}

module.exports = {
  NAP: NAP,
  sendCode: sendCode,
  signIn: signIn,
  signOut: signOut,
  check: check,
  reading: reading,
  status: status
};
