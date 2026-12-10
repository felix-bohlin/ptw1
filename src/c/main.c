// PTW1 - an analog watchface for Pebble Time 2 and Pebble Round 2.
//
// Layout: tick marks around the edge, hour and minute hands, a hub ring, and
// three optional complication slots at 3, 6 and 9 o'clock. A thin second hand
// appears only while the backlight is on (on platforms that report it).

#include <pebble.h>
#include <locale.h>

#include "settings.h"

// ---------------------------------------------------------------------------
// State

static Window *s_window;
static Layer *s_canvas;

static Settings s_settings;
static struct tm s_now;
static bool s_show_seconds;
static BatteryChargeState s_battery;

static char s_weekday[16];
static char s_day[4];
static char s_battery_text[8];

// ---------------------------------------------------------------------------
// Style geometry. Values are for a 200 px wide face and get scaled to the
// screen (see scale()).

typedef struct {
  int16_t tick_len;
  int16_t tick_w;
  bool all_ticks;      // 12 ticks, or only 12/3/6/9
  int16_t hour_w;
  int16_t minute_w;
  int16_t stem_w;      // thin part of the hands near the hub
  bool hour_hollow;    // hour hand drawn as an outline with a slot inside
  int16_t hollow_w;
  int16_t second_w;
} StyleSpec;

static const StyleSpec STYLE_SPECS[STYLE_COUNT] = {
  [STYLE_CLASSIC] = {
    .tick_len = 16, .tick_w = 5, .all_ticks = true,
    .hour_w = 11, .minute_w = 9, .stem_w = 3,
    .hour_hollow = true, .hollow_w = 3, .second_w = 2,
  },
  [STYLE_MINIMAL] = {
    .tick_len = 12, .tick_w = 3, .all_ticks = false,
    .hour_w = 6, .minute_w = 5, .stem_w = 2,
    .hour_hollow = false, .hollow_w = 0, .second_w = 1,
  },
  [STYLE_BOLD] = {
    .tick_len = 20, .tick_w = 8, .all_ticks = true,
    .hour_w = 15, .minute_w = 13, .stem_w = 5,
    .hour_hollow = false, .hollow_w = 0, .second_w = 3,
  },
};

static int16_t s_unit;  // shortest screen side, used for scaling

static int16_t scale(int16_t v) {
  int32_t r = (int32_t)v * s_unit / 200;
  return (int16_t)(r < 1 ? 1 : r);
}

// ---------------------------------------------------------------------------
// Colors

static GColor color_bg(void) {
  return s_settings.theme == THEME_LIGHT ? GColorWhite : GColorBlack;
}

static GColor color_fg(void) {
  return s_settings.theme == THEME_LIGHT ? GColorBlack : GColorWhite;
}

static GColor color_accent(void) {
#if defined(PBL_COLOR)
  return (GColor){ .argb = s_settings.accent_argb };
#else
  return color_fg();
#endif
}

static GColor color_second(void) {
  return PBL_IF_COLOR_ELSE(GColorRed, color_fg());
}

static GColor color_battery_low(void) {
  return PBL_IF_COLOR_ELSE(GColorRed, color_fg());
}

// ---------------------------------------------------------------------------
// Geometry helpers

// Unit vector for an angle (0 = 12 o'clock, clockwise), scaled by TRIG_MAX_RATIO.
static void direction(int32_t angle, int32_t *dx, int32_t *dy) {
  *dx = sin_lookup(angle);
  *dy = -cos_lookup(angle);
}

static GPoint along(GPoint c, int32_t dx, int32_t dy, int32_t dist) {
  return GPoint(c.x + (int16_t)(dx * dist / TRIG_MAX_RATIO),
                c.y + (int16_t)(dy * dist / TRIG_MAX_RATIO));
}

// Distance from the center to the edge of the tick ring in this direction:
// a rectangle on rectangular screens, a circle on round ones.
static int32_t edge_distance(GRect b, int32_t dx, int32_t dy, int16_t margin) {
#if defined(PBL_ROUND)
  (void)dx; (void)dy;
  return b.size.w / 2 - margin;
#else
  int32_t hx = b.size.w / 2 - margin;
  int32_t hy = b.size.h / 2 - margin;
  int32_t adx = dx < 0 ? -dx : dx;
  int32_t ady = dy < 0 ? -dy : dy;
  int32_t tx = adx ? hx * TRIG_MAX_RATIO / adx : INT32_MAX;
  int32_t ty = ady ? hy * TRIG_MAX_RATIO / ady : INT32_MAX;
  return tx < ty ? tx : ty;
#endif
}

static void draw_segment(GContext *ctx, GPoint c, int32_t dx, int32_t dy,
                         int32_t from, int32_t to, int16_t width, GColor color) {
  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, width);
  graphics_draw_line(ctx, along(c, dx, dy, from), along(c, dx, dy, to));
}

// ---------------------------------------------------------------------------
// Face parts

static void draw_ticks(GContext *ctx, GRect b, GPoint c, const StyleSpec *st) {
  int16_t margin = scale(6) + scale(st->tick_w) / 2;
  int16_t len = scale(st->tick_len);
  for (int i = 0; i < 12; i++) {
    if (!st->all_ticks && i % 3 != 0) {
      continue;
    }
    int32_t dx, dy;
    direction(TRIG_MAX_ANGLE * i / 12, &dx, &dy);
    int32_t outer = edge_distance(b, dx, dy, margin);
    draw_segment(ctx, c, dx, dy, outer - len, outer, scale(st->tick_w), color_fg());
  }
}

// Length of the minute hand: reaches to just inside the ticks.
static int32_t minute_length(GRect b, const StyleSpec *st) {
  int16_t r = s_unit / 2;
  return r - scale(6) - scale(st->tick_len) - scale(8);
}

static void draw_hands(GContext *ctx, GRect b, GPoint c, const StyleSpec *st) {
  int32_t min_len = minute_length(b, st);
  int32_t hour_len = min_len * 66 / 100;
  int32_t stem_end = scale(14);

  // Hour hand.
  int32_t hour_angle = TRIG_MAX_ANGLE * ((s_now.tm_hour % 12) * 60 + s_now.tm_min) / (12 * 60);
  int32_t dx, dy;
  direction(hour_angle, &dx, &dy);
  draw_segment(ctx, c, dx, dy, 0, stem_end, scale(st->stem_w), color_fg());
  draw_segment(ctx, c, dx, dy, stem_end, hour_len, scale(st->hour_w), color_fg());
  if (st->hour_hollow) {
    int32_t inset = scale(st->hour_w) / 2 + 1;
    draw_segment(ctx, c, dx, dy, stem_end + inset, hour_len - inset,
                 scale(st->hollow_w), color_bg());
  }

  // Minute hand.
  int32_t minute_angle = TRIG_MAX_ANGLE * (s_now.tm_min * 60 + s_now.tm_sec) / 3600;
  direction(minute_angle, &dx, &dy);
  draw_segment(ctx, c, dx, dy, 0, stem_end, scale(st->stem_w), color_accent());
  draw_segment(ctx, c, dx, dy, stem_end, min_len, scale(st->minute_w), color_accent());

  // Second hand, only while the backlight is on.
  if (s_show_seconds) {
    int32_t second_angle = TRIG_MAX_ANGLE * s_now.tm_sec / 60;
    direction(second_angle, &dx, &dy);
    draw_segment(ctx, c, dx, dy, -scale(16), min_len + scale(4),
                 scale(st->second_w), color_second());
  }

  // Hub ring.
  int16_t hub = scale(5);
  graphics_context_set_fill_color(ctx, color_bg());
  graphics_fill_circle(ctx, c, hub);
  graphics_context_set_stroke_color(ctx, color_fg());
  graphics_context_set_stroke_width(ctx, scale(2));
  graphics_draw_circle(ctx, c, hub);
}

// ---------------------------------------------------------------------------
// Complication slots

static GFont slot_font_bold(void) {
  return fonts_get_system_font(s_unit >= 240 ? FONT_KEY_GOTHIC_24_BOLD : FONT_KEY_GOTHIC_18_BOLD);
}

static GFont slot_font(void) {
  return fonts_get_system_font(s_unit >= 240 ? FONT_KEY_GOTHIC_24 : FONT_KEY_GOTHIC_18);
}

static GFont slot_font_small(void) {
  return fonts_get_system_font(s_unit >= 240 ? FONT_KEY_GOTHIC_18 : FONT_KEY_GOTHIC_14);
}

static void draw_text_centered(GContext *ctx, const char *text, GFont font,
                               GColor color, GPoint center_top, int16_t w) {
  graphics_context_set_text_color(ctx, color);
  graphics_draw_text(ctx, text, font, GRect(center_top.x - w / 2, center_top.y, w, 40),
                     GTextOverflowModeTrailingEllipsis, GTextAlignmentCenter, NULL);
}

static void draw_date(GContext *ctx, GPoint center) {
  int16_t line = s_unit >= 240 ? 24 : 18;
  int16_t w = scale(56);
  // Gothic glyphs sit a few pixels below the top of their box; nudge up.
  int16_t top = center.y - line - line / 4;
  draw_text_centered(ctx, s_weekday, slot_font_bold(), color_accent(), GPoint(center.x, top), w);
  draw_text_centered(ctx, s_day, slot_font(), color_fg(), GPoint(center.x, top + line), w);
}

static bool battery_visible(void) {
  return s_battery.charge_percent <= s_settings.battery_threshold;
}

static void draw_battery(GContext *ctx, GPoint center) {
  if (!battery_visible()) {
    return;
  }
  GColor color = s_battery.charge_percent <= 10 ? color_battery_low() : color_accent();
  int16_t bw = scale(24), bh = scale(12), nub_w = scale(3), nub_h = scale(6);
  int16_t pad = scale(2) < 2 ? 2 : scale(2);
  GRect body = GRect(center.x - (bw + nub_w) / 2, center.y - bh - scale(2), bw, bh);

  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, 1);
  graphics_draw_round_rect(ctx, body, 2);
  graphics_draw_round_rect(ctx, grect_inset(body, GEdgeInsets(1)), 1);
  graphics_context_set_fill_color(ctx, color);
  graphics_fill_rect(ctx, GRect(body.origin.x + bw, center.y - bh / 2 - nub_h / 2 - scale(2),
                                nub_w, nub_h), 1, GCornersRight);
  int16_t inner_w = bw - 2 * pad - 2;
  int16_t fill_w = inner_w * s_battery.charge_percent / 100;
  if (fill_w < 1) {
    fill_w = 1;
  }
  graphics_fill_rect(ctx, GRect(body.origin.x + pad + 1, body.origin.y + pad + 1,
                                fill_w, bh - 2 * pad - 2), 0, GCornerNone);

  int16_t text_top = center.y - scale(2);
  draw_text_centered(ctx, s_battery_text, slot_font_small(), color, GPoint(center.x, text_top),
                     scale(56));
}

static void draw_slot(GContext *ctx, SlotKind kind, GPoint center) {
  switch (kind) {
    case SLOT_DATE:    draw_date(ctx, center); break;
    case SLOT_BATTERY: draw_battery(ctx, center); break;
    default: break;
  }
}

static void draw_slots(GContext *ctx, GRect b, GPoint c, const StyleSpec *st) {
  int32_t d = minute_length(b, st) * 68 / 100;
  draw_slot(ctx, s_settings.slots[SLOT_3], GPoint(c.x + d, c.y));
  draw_slot(ctx, s_settings.slots[SLOT_6], GPoint(c.x, c.y + d));
  draw_slot(ctx, s_settings.slots[SLOT_9], GPoint(c.x - d, c.y));
}

static void canvas_update(Layer *layer, GContext *ctx) {
  GRect b = layer_get_bounds(layer);
  GPoint c = grect_center_point(&b);
  const StyleSpec *st = &STYLE_SPECS[s_settings.style];

  graphics_context_set_antialiased(ctx, true);
  graphics_context_set_fill_color(ctx, color_bg());
  graphics_fill_rect(ctx, b, 0, GCornerNone);

  draw_ticks(ctx, b, c, st);
  draw_slots(ctx, b, c, st);
  draw_hands(ctx, b, c, st);
}

// ---------------------------------------------------------------------------
// Data

// Uppercase ASCII and Latin-1 letters (e.g. "Mån" -> "MÅN") in place.
static void utf8_upper(char *s) {
  for (unsigned char *p = (unsigned char *)s; *p; p++) {
    if (*p >= 'a' && *p <= 'z') {
      *p -= 32;
    } else if (*p == 0xC3 && p[1] >= 0xA0 && p[1] <= 0xBE && p[1] != 0xB7) {
      p[1] -= 0x20;
      p++;
    }
  }
}

static void update_date_text(void) {
  setlocale(LC_TIME, "");  // follow the watch's language
  strftime(s_weekday, sizeof(s_weekday), "%a", &s_now);
  utf8_upper(s_weekday);
  snprintf(s_day, sizeof(s_day), "%d", s_now.tm_mday);
}

static void update_battery_text(void) {
  snprintf(s_battery_text, sizeof(s_battery_text), "%d%%", s_battery.charge_percent);
}

static void tick_handler(struct tm *tick_time, TimeUnits changed) {
  s_now = *tick_time;
  if (changed & (MINUTE_UNIT | HOUR_UNIT | DAY_UNIT)) {
    update_date_text();
  }
  layer_mark_dirty(s_canvas);
}

static void subscribe_ticks(void) {
  tick_timer_service_subscribe(s_show_seconds ? SECOND_UNIT : MINUTE_UNIT, tick_handler);
}

static void refresh_time(void) {
  time_t t = time(NULL);
  s_now = *localtime(&t);
  update_date_text();
}

static void battery_handler(BatteryChargeState state) {
  s_battery = state;
  update_battery_text();
  layer_mark_dirty(s_canvas);
}

#if !defined(PBL_PLATFORM_APLITE) && !defined(PBL_PLATFORM_BASALT) && \
    !defined(PBL_PLATFORM_CHALK) && !defined(PBL_PLATFORM_DIORITE)
#define HAS_BACKLIGHT_SERVICE 1
#endif

#if defined(HAS_BACKLIGHT_SERVICE)
static void backlight_handler(bool on) {
  if (on == s_show_seconds) {
    return;
  }
  s_show_seconds = on;
  subscribe_ticks();
  refresh_time();
  layer_mark_dirty(s_canvas);
}
#endif

static void settings_changed(void) {
  settings_save(&s_settings);
  layer_mark_dirty(s_canvas);
}

static void inbox_received(DictionaryIterator *iter, void *context) {
  Tuple *t;
  if ((t = dict_find(iter, MESSAGE_KEY_STYLE))) {
    s_settings.style = (uint8_t)t->value->int32;
  }
  if ((t = dict_find(iter, MESSAGE_KEY_THEME))) {
    s_settings.theme = (uint8_t)t->value->int32;
  }
  if ((t = dict_find(iter, MESSAGE_KEY_ACCENT))) {
    s_settings.accent_argb = (uint8_t)t->value->int32;
  }
  if ((t = dict_find(iter, MESSAGE_KEY_SLOT3))) {
    s_settings.slots[SLOT_3] = (uint8_t)t->value->int32;
  }
  if ((t = dict_find(iter, MESSAGE_KEY_SLOT6))) {
    s_settings.slots[SLOT_6] = (uint8_t)t->value->int32;
  }
  if ((t = dict_find(iter, MESSAGE_KEY_SLOT9))) {
    s_settings.slots[SLOT_9] = (uint8_t)t->value->int32;
  }
  if ((t = dict_find(iter, MESSAGE_KEY_BATT_THRESHOLD))) {
    s_settings.battery_threshold = (uint8_t)t->value->int32;
  }
  settings_sanitize(&s_settings);
  settings_changed();
}

// ---------------------------------------------------------------------------
// Lifecycle

static void window_load(Window *window) {
  Layer *root = window_get_root_layer(window);
  GRect b = layer_get_bounds(root);
  s_unit = b.size.w < b.size.h ? b.size.w : b.size.h;
  s_canvas = layer_create(b);
  layer_set_update_proc(s_canvas, canvas_update);
  layer_add_child(root, s_canvas);
}

static void window_unload(Window *window) {
  layer_destroy(s_canvas);
}

static void init(void) {
  settings_load(&s_settings);

  s_window = window_create();
  window_set_window_handlers(s_window, (WindowHandlers){
    .load = window_load,
    .unload = window_unload,
  });
  window_stack_push(s_window, false);

  refresh_time();
  s_battery = battery_state_service_peek();
  update_battery_text();

#if defined(HAS_BACKLIGHT_SERVICE)
  s_show_seconds = light_is_on();
  backlight_service_subscribe(backlight_handler);
#endif
  subscribe_ticks();
  battery_state_service_subscribe(battery_handler);

  app_message_register_inbox_received(inbox_received);
  app_message_open(128, 16);
}

static void deinit(void) {
  tick_timer_service_unsubscribe();
  battery_state_service_unsubscribe();
#if defined(HAS_BACKLIGHT_SERVICE)
  backlight_service_unsubscribe();
#endif
  window_destroy(s_window);
}

int main(void) {
  init();
  app_event_loop();
  deinit();
}
