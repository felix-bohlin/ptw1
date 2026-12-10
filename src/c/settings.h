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
  SLOT_KIND_COUNT
} SlotKind;

enum { SLOT_3 = 0, SLOT_6, SLOT_9, SLOT_COUNT };

typedef struct {
  uint8_t version;
  uint8_t style;
  uint8_t theme;
  uint8_t accent_argb;
  uint8_t slots[SLOT_COUNT];
  uint8_t battery_threshold;
} Settings;

void settings_defaults(Settings *s);
void settings_sanitize(Settings *s);
void settings_load(Settings *s);
void settings_save(const Settings *s);
