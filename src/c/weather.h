#pragma once

#include <pebble.h>

// Weather conditions, as sent by the phone (keep in sync with src/pkjs/weather.js).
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
  int16_t temp_c10;    // temperature in tenths of a degree Celsius
  uint8_t condition;   // WeatherCondition
  uint8_t reserved;
  int32_t updated;     // time() when the reading arrived; 0 = never
} WeatherReading;

void weather_load(WeatherReading *w);
void weather_save(const WeatherReading *w);

// True while the reading is recent enough to show.
bool weather_is_fresh(const WeatherReading *w, time_t now);

// True when it is time to ask the phone for a new reading.
bool weather_needs_update(const WeatherReading *w, time_t now);

// Rounded temperature in whole degrees of the given unit (TemperatureUnits).
int weather_temperature(const WeatherReading *w, uint8_t units);

// Draws the condition icon centered on `center`; `half` is half the icon size.
void weather_draw_icon(GContext *ctx, WeatherCondition condition, GPoint center, int16_t half,
                       GColor color, GColor bg);
