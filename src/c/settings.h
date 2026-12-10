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

typedef enum {
  SLOT_EMPTY = 0,
  SLOT_DATE,
  SLOT_BATTERY,
  SLOT_WEATHER,
  SLOT_KIND_COUNT
} SlotKind;

enum { SLOT_3 = 0, SLOT_6, SLOT_9, SLOT_COUNT };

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
  uint8_t slots[SLOT_COUNT];
  uint8_t battery_threshold;
  // Added in version 2. Fields are only ever appended, so older stored
  // settings load with the new fields zeroed.
  uint8_t units;
  // No weather updates from weather_pause_start:00 to weather_pause_end:00.
  // Equal values mean no pause.
  uint8_t weather_pause_start;
  uint8_t weather_pause_end;
} Settings;

void settings_defaults(Settings *s);
void settings_sanitize(Settings *s);
void settings_load(Settings *s);
void settings_save(const Settings *s);
bool settings_uses_slot(const Settings *s, SlotKind kind);
bool settings_weather_paused(const Settings *s, int hour);
