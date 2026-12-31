#pragma once

#include <pebble.h>

typedef enum {
  STYLE_CLASSIC = 0,
  STYLE_MINIMAL,
  STYLE_BOLD,
  STYLE_COUNT
} FaceStyle;

typedef enum {
  THEME_DARK = 0,
  THEME_LIGHT,
  THEME_COUNT
} Theme;

// Stored and sent as numbers, so only ever append (keep in sync with SLOT in
// src/pkjs/config.js; test/sync.test.js checks it).
typedef enum {
  SLOT_EMPTY = 0,
  SLOT_DATE,
  SLOT_BATTERY,
  SLOT_WEATHER,                  // condition icon over temperature
  SLOT_TEMPERATURE,
  SLOT_FORECAST,                 // next rain, snow or thunder
  SLOT_TEMP_FORECAST,            // temperature over next bad weather
  SLOT_TEMP_FORECAST_LINE,       // the same on one line
  SLOT_STEPS,                    // today's step count
  SLOT_HEART_RATE,               // latest heart rate
  SLOT_HIGH_LOW,                 // today's high over today's low
  SLOT_WEATHER_HIGH_LOW,         // SLOT_WEATHER with today's high and low under it
  SLOT_TEMP_HIGH_LOW,            // temperature over today's high and low
  SLOT_TEMP_HIGH_LOW_LINE,       // the same side by side
  SLOT_APP,                      // a reading from the Pebble app's Complications list
  SLOT_NAP,                      // how long the baby's nap in Napper has lasted
  SLOT_KIND_COUNT
} SlotKind;

// Clockwise from 3 o'clock, the order the Pebble app's readings fill them in.
enum { SLOT_3 = 0, SLOT_6, SLOT_9, SLOT_12, SLOT_COUNT };
#define STORED_SLOT_COUNT 3  // the slots in Settings.slots; the 12 o'clock one came later

typedef enum {
  UNITS_CELSIUS = 0,
  UNITS_FAHRENHEIT,
  UNITS_COUNT
} TemperatureUnits;

typedef struct {
  uint8_t version;
  uint8_t style;
  uint8_t theme;
  uint8_t accent_argb;
  uint8_t slots[STORED_SLOT_COUNT];  // 3, 6 and 9 o'clock; read with settings_slot()
  uint8_t battery_threshold;
  // Added in version 2. Fields are only ever appended; settings stored by an
  // older version load with the newer fields at their defaults.
  uint8_t units;
  // No weather updates from weather_pause_start:00 to weather_pause_end:00.
  // Equal values mean no pause.
  uint8_t weather_pause_start;
  uint8_t weather_pause_end;
  // Added in version 3.
  uint8_t battery_corner;  // low-battery icon in the top right corner
  // Added in version 4.
  uint8_t minute_ticks;    // small ticks between the hour ticks
  // Added in version 5.
  uint8_t quiet_icon;      // moon in the top left corner during Quiet Time
  uint8_t bt_icon;         // icon in the bottom left corner while the phone is away
  uint8_t bt_vibrate;      // buzz when the phone disconnects
  // Added in version 6.
  uint8_t flick_details;   // a wrist flick shows the second hand
  // Added in version 7.
  uint8_t slot_12;         // the 12 o'clock slot
} Settings;

void settings_defaults(Settings *s);
void settings_sanitize(Settings *s);
void settings_load(Settings *s);
void settings_save(const Settings *s);
// What a slot (SLOT_3 to SLOT_12) shows.
SlotKind settings_slot(const Settings *s, int slot);
// True for the slot kinds that show weather.
bool settings_slot_is_weather(SlotKind kind);
bool settings_uses_weather(const Settings *s);
bool settings_weather_paused(const Settings *s, int hour);
