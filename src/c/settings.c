#include "settings.h"

#define SETTINGS_PERSIST_KEY 1
#define SETTINGS_VERSION 7

// Size of the struct each version stored; fields after that keep their defaults.
static const size_t VERSION_SIZE[SETTINGS_VERSION + 1] = {
  [1] = offsetof(Settings, units),
  [2] = offsetof(Settings, battery_corner),
  [3] = offsetof(Settings, minute_ticks),
  [4] = offsetof(Settings, quiet_icon),
  [5] = offsetof(Settings, flick_details),
  [6] = offsetof(Settings, slot_12),
  [7] = sizeof(Settings),
};

#define BATTERY_THRESHOLD_MIN 5
#define BATTERY_THRESHOLD_MAX 50

void settings_defaults(Settings *s) {
  *s = (Settings){
    .version = SETTINGS_VERSION,
    .style = STYLE_CLASSIC,
    .theme = THEME_DARK,
    .accent_argb = GColorPictonBlueARGB8,
    .slots = { [SLOT_3] = SLOT_DATE, [SLOT_6] = SLOT_TEMP_FORECAST, [SLOT_9] = SLOT_EMPTY },
    .battery_threshold = 20,
    .units = UNITS_CELSIUS,
    .weather_pause_start = 0,
    .weather_pause_end = 0,
    .battery_corner = 1,
    .minute_ticks = 0,
    .quiet_icon = 1,
    .bt_icon = 0,
    .bt_vibrate = 0,
    .flick_details = 0,
    .slot_12 = SLOT_EMPTY,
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
  for (int i = 0; i < STORED_SLOT_COUNT; i++) {
    if (s->slots[i] >= SLOT_KIND_COUNT) {
      s->slots[i] = SLOT_EMPTY;
    }
  }
  if (s->slot_12 >= SLOT_KIND_COUNT) {
    s->slot_12 = d.slot_12;
  }
  if (s->units >= UNITS_COUNT) {
    s->units = d.units;
  }
  if (s->weather_pause_start > 23 || s->weather_pause_end > 23) {
    s->weather_pause_start = d.weather_pause_start;
    s->weather_pause_end = d.weather_pause_end;
  }
  s->battery_corner = s->battery_corner ? 1 : 0;
  s->minute_ticks = s->minute_ticks ? 1 : 0;
  s->quiet_icon = s->quiet_icon ? 1 : 0;
  s->bt_icon = s->bt_icon ? 1 : 0;
  s->bt_vibrate = s->bt_vibrate ? 1 : 0;
  s->flick_details = s->flick_details ? 1 : 0;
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
    if (stored.version >= 1 && stored.version <= SETTINGS_VERSION &&
        read >= (int)VERSION_SIZE[stored.version]) {
      memcpy(s, &stored, VERSION_SIZE[stored.version]);
    }
  }
  settings_sanitize(s);
}

void settings_save(const Settings *s) {
  persist_write_data(SETTINGS_PERSIST_KEY, s, sizeof(*s));
}

SlotKind settings_slot(const Settings *s, int slot) {
  return (SlotKind)(slot == SLOT_12 ? s->slot_12 : s->slots[slot]);
}

bool settings_slot_is_weather(SlotKind kind) {
  // The phone has its own list: the Weather group of the slot menu in
  // src/pkjs/config.js. test/sync.test.js checks that the two agree.
  static const bool WEATHER[SLOT_KIND_COUNT] = {
    [SLOT_WEATHER] = true,
    [SLOT_TEMPERATURE] = true,
    [SLOT_FORECAST] = true,
    [SLOT_TEMP_FORECAST] = true,
    [SLOT_TEMP_FORECAST_LINE] = true,
    [SLOT_HIGH_LOW] = true,
    [SLOT_WEATHER_HIGH_LOW] = true,
    [SLOT_TEMP_HIGH_LOW] = true,
    [SLOT_TEMP_HIGH_LOW_LINE] = true,
  };
  return (unsigned)kind < SLOT_KIND_COUNT && WEATHER[kind];
}

bool settings_uses_weather(const Settings *s) {
  for (int i = 0; i < SLOT_COUNT; i++) {
    if (settings_slot_is_weather(settings_slot(s, i))) {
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
