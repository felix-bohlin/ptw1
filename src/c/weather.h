#pragma once

#include <pebble.h>

// Weather conditions, as sent by the phone (keep in sync with CONDITION in
// src/pkjs/common.js; test/sync.test.js checks it).
typedef enum {
  WEATHER_UNKNOWN = 0,
  WEATHER_CLEAR_DAY,
  WEATHER_CLEAR_NIGHT,
  WEATHER_PARTLY_DAY,
  WEATHER_PARTLY_NIGHT,
  WEATHER_CLOUDY,
  WEATHER_FOG,
  WEATHER_RAIN,
  WEATHER_SNOW,
  WEATHER_THUNDER,
  WEATHER_CONDITION_COUNT
} WeatherCondition;

typedef struct {
  int16_t temp_c10;        // temperature in tenths of a degree Celsius
  uint8_t condition;       // WeatherCondition
  uint8_t next_condition;  // next rain, snow or thunder; WEATHER_UNKNOWN = none
  int32_t updated;         // time() when the reading arrived; 0 = never
  int32_t next_time;       // when next_condition starts (may be past: ongoing)
  // Today's high and low, for the day starting at local midnight `day`; 0 = none.
  int16_t high_c10;
  int16_t low_c10;
  int32_t day;
} WeatherReading;

// The stored reading, and when to ask the phone for a new one.

// Loads the stored reading into `w`. The phone fetches weather by itself when
// the face starts, so the first request waits as if one was made at `now`.
void weather_init(WeatherReading *w, time_t now);

// Reads a weather message from the phone into `w` and stores it: a reading
// that arrived at `now`, or word that the phone has none, which clears `w` so
// the weather slots stay empty instead of showing an old reading. False if the
// message is neither.
bool weather_receive(DictionaryIterator *iter, WeatherReading *w, time_t now);

// True while the reading is recent enough to show: under 3 hours old.
bool weather_is_fresh(const WeatherReading *w, time_t now);

// Asks the phone for a new reading if one is due: `w` is 30 minutes old, and
// the phone was neither asked in the last 5 minutes nor said it had none in
// the last 30. Whether weather is wanted at all (a slot shows it, the hour
// isn't paused, the phone is connected) is for the caller to check.
void weather_request_if_due(const WeatherReading *w, time_t now);

// True for the conditions the forecast slot looks out for.
bool weather_is_bad(WeatherCondition condition);

// Rounded temperature in whole degrees of the given unit (TemperatureUnits).
int weather_temperature(const WeatherReading *w, uint8_t units);
// The same for any temperature in tenths of a degree Celsius.
int weather_degrees(int16_t c10, uint8_t units);
// True if the reading has a high and low for the day starting at `day_start`.
bool weather_has_high_low(const WeatherReading *w, time_t day_start);

// Draws the condition icon with its ink centered on `center`; `half` is half
// the icon's nominal size.
void weather_draw_icon(GContext *ctx, WeatherCondition condition, GPoint center, int16_t half,
                       GColor color, GColor bg);

// Half the width of the icon's ink, for lining it up with text.
int16_t weather_icon_half_width(WeatherCondition condition, int16_t half);
