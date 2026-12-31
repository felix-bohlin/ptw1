#pragma once

#include <pebble.h>

// The baby's nap in progress, read from Napper by the phone (src/pkjs/napper.js).
// The phone sends when it started and the watch counts from there, so the time
// stays right between checks and while the phone is away.

// Sent by the phone (keep in sync with NAP in src/pkjs/napper.js;
// test/sync.test.js checks it).
typedef enum {
  NAP_NONE = 0,
  NAP_RUNNING,
  NAP_PAUSED,
  NAP_SIGNED_OUT,   // the phone isn't signed in to Napper
  NAP_STATE_COUNT
} NapState;

typedef struct {
  int32_t start;      // when the nap began, moved later by the pauses that are over
  int32_t elapsed;    // seconds asleep so far, for a paused nap
  int32_t confirmed;  // time() when the phone last checked; 0 = never
  uint8_t state;      // NapState
} Nap;

// Loads the last nap into `nap`, so it shows before the phone answers.
void nap_init(Nap *nap);

// Takes a nap message that arrived at `now` from the phone into `nap` and
// stores it. False if the message isn't one.
bool nap_receive(DictionaryIterator *iter, Nap *nap, time_t now);

// The state to show at `now`: NAP_NONE once a nap hasn't been confirmed for so
// long that it has probably ended.
NapState nap_state(const Nap *nap, time_t now);

// True if the phone hasn't confirmed the nap lately, so it may have ended.
bool nap_is_unconfirmed(const Nap *nap, time_t now);

// Seconds asleep so far.
int32_t nap_elapsed(const Nap *nap, time_t now);

// Asks the phone to check Napper if it hasn't been asked for `interval` seconds.
// Whether a slot shows the nap, and the phone is connected, is for the caller to
// check.
void nap_request_if_due(time_t now, int32_t interval);
