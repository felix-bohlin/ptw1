#include "settings.h"

#define SETTINGS_PERSIST_KEY 1
#define SETTINGS_VERSION 2
// Size of the version 1 struct, before `units` was appended.
#define SETTINGS_V1_SIZE offsetof(Settings, units)

#define BATTERY_THRESHOLD_MIN 5
#define BATTERY_THRESHOLD_MAX 50

void settings_defaults(Settings *s) {
  *s = (Settings){
    .version = SETTINGS_VERSION,
    .style = STYLE_CLASSIC,
    .theme = THEME_DARK,
    .accent_argb = GColorPictonBlueARGB8,
    .slots = { [SLOT_3] = SLOT_DATE, [SLOT_6] = SLOT_EMPTY, [SLOT_9] = SLOT_EMPTY },
    .battery_threshold = 20,
    .units = UNITS_CELSIUS,
    .weather_pause_start = 0,
    .weather_pause_end = 0,
  };
}

void settings_sanitize(Settings *s) {
  Settings d;
  settings_defaults(&d);
  if (s->style >= STYLE_COUNT) {
    s->style = d.style;
  }
  if (s->theme >= THEME_COUNT) {
    s->theme = d.theme;
  }
  // An accent with zero alpha would be invisible.
  if ((s->accent_argb & 0xC0) != 0xC0) {
    s->accent_argb = d.accent_argb;
  }
  for (int i = 0; i < SLOT_COUNT; i++) {
    if (s->slots[i] >= SLOT_KIND_COUNT) {
      s->slots[i] = SLOT_EMPTY;
    }
  }
  if (s->units >= UNITS_COUNT) {
    s->units = d.units;
  }
  if (s->weather_pause_start > 23 || s->weather_pause_end > 23) {
    s->weather_pause_start = d.weather_pause_start;
    s->weather_pause_end = d.weather_pause_end;
  }
  if (s->battery_threshold < BATTERY_THRESHOLD_MIN) {
    s->battery_threshold = BATTERY_THRESHOLD_MIN;
  } else if (s->battery_threshold > BATTERY_THRESHOLD_MAX) {
    s->battery_threshold = BATTERY_THRESHOLD_MAX;
  }
  s->version = SETTINGS_VERSION;
}

void settings_load(Settings *s) {
  settings_defaults(s);
  if (persist_exists(SETTINGS_PERSIST_KEY)) {
    Settings stored = { 0 };
    int read = persist_read_data(SETTINGS_PERSIST_KEY, &stored, sizeof(stored));
    if (read >= (int)SETTINGS_V1_SIZE && stored.version >= 1 && stored.version <= SETTINGS_VERSION) {
      *s = stored;  // fields newer than the stored version stay zeroed
    }
  }
  settings_sanitize(s);
}

void settings_save(const Settings *s) {
  persist_write_data(SETTINGS_PERSIST_KEY, s, sizeof(*s));
}

bool settings_uses_slot(const Settings *s, SlotKind kind) {
  for (int i = 0; i < SLOT_COUNT; i++) {
    if (s->slots[i] == kind) {
      return true;
    }
  }
  return false;
}

bool settings_weather_paused(const Settings *s, int hour) {
  int start = s->weather_pause_start, end = s->weather_pause_end;
  if (start == end) {
    return false;
  }
  return start < end ? (hour >= start && hour < end)    // e.g. 01-06
                     : (hour >= start || hour < end);   // wraps midnight, e.g. 23-07
}
