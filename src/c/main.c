// PTW1 - an analog watchface for Pebble Time 2 and Pebble Round 2.
//
// Tick marks around the edge, hour and minute hands, a hub ring, and three
// optional complication slots at 3, 6 and 9 o'clock. A thin second hand
// appears only while the backlight is on (on platforms that report it).
//
// The face is laid out in the layer's unobstructed bounds, so it shrinks to
// fit above Timeline Quick View instead of being covered by it.
//
// Weather comes from the phone (src/pkjs). The watch decides when a new
// reading is due and asks for one, except during the user's pause hours.
// Slots can also show readings from the Pebble app's Complications list,
// which the phone sends as they change (see app_complications.h).
//
// Small status icons can sit in the corners: Quiet Time (top left), low
// battery (top right) and a lost phone connection (bottom left).

#include <pebble.h>
#include <locale.h>

#include "app_complications.h"
#include "icons.h"
#include "settings.h"
#include "weather.h"

// Platforms frozen before SDK revision 95 have no backlight events.
#if !defined(PBL_PLATFORM_APLITE) && !defined(PBL_PLATFORM_BASALT) && \
    !defined(PBL_PLATFORM_CHALK) && !defined(PBL_PLATFORM_DIORITE)
#define HAS_BACKLIGHT_SERVICE 1
#endif

// Design sizes below are for a face 200 px across; they scale with the face.
#define DESIGN_UNIT 200
// Screens at least this size use the larger slot fonts (Pebble Round 2).
#define LARGE_SCREEN_UNIT 240
#define BATTERY_CRITICAL_PERCENT 10
// The hands are a thin stem out to this distance from the center, then thick.
#define HAND_BODY_START 14
#define HUB_RADIUS 4
// A background-colored gap this wide around each hand's body, so the hand stands
// clear of whatever it crosses: ticks, slot text, the hand under it.
#define HAND_GAP 2
// The second hand's counterweight: this far behind the hub.
#define SECOND_TAIL 19
// When the face opens, the hands wind forward this many seconds into the time.
#define WIND_SECONDS 3600
#define WIND_MS 700
// The second hand grows out of the hub as it appears, and draws back in.
#define SECONDS_GROW_MS 250
#define SECONDS_SHRINK_MS 200
// Minimum time between weather requests, so a phone that doesn't answer isn't
// asked every minute.
#define WEATHER_RETRY_S (5 * 60)
// After the phone says it has no weather, ask again only this much later: it
// sends the weather by itself as soon as it has some.
#define WEATHER_NONE_RETRY_S (30 * 60)

// ---------------------------------------------------------------------------
// State

static Window *s_window;
static Layer *s_canvas;

static Settings s_settings;
static struct tm s_now;
static bool s_show_seconds;  // the second hand: backlight on, or a wrist flick
static int32_t s_seconds_scale;  // the second hand's length as drawn, in thousandths
static Animation *s_seconds_anim;
static int32_t s_seconds_from, s_seconds_to;
static Animation *s_wind;        // the opening wind, while it runs
static int32_t s_wind_behind;    // seconds the hands are still behind during it
static bool s_backlight_on;
static bool s_flicked;       // a wrist flick in the last few seconds
static AppTimer *s_flick_timer;
static bool s_flick_subscribed;
static BatteryChargeState s_battery;
static WeatherReading s_weather;
static time_t s_last_weather_request;
static time_t s_weather_none_at;  // when the phone last said it has no weather; 0 = not since
static bool s_large_screen;
static bool s_connected;

static char s_weekday[16];
static char s_day[4];
static char s_battery_text[8];
static char s_weather_text[8];
static char s_high_text[8];
static char s_low_text[8];
static char s_high_low_text[16];
static char s_forecast_text[16];
static char s_steps_text[12];
static char s_heart_text[12];

// ---------------------------------------------------------------------------
// Styles

typedef struct {
  int16_t tick_len;
  int16_t tick_w;
  bool all_ticks;      // 12 ticks, or only 12/3/6/9
  int16_t minor_len;   // minute ticks, when turned on
  int16_t minor_w;
  int16_t hour_w;
  int16_t minute_w;
  int16_t stem_w;      // thin part of the hands near the hub
  bool hour_hollow;    // hour hand drawn as an outline with a slot inside
  int16_t hollow_w;
  int16_t second_w;
} StyleSpec;

static const StyleSpec STYLE_SPECS[STYLE_COUNT] = {
  [STYLE_CLASSIC] = {
    .tick_len = 16, .tick_w = 5, .all_ticks = true, .minor_len = 6, .minor_w = 1,
    .hour_w = 11, .minute_w = 9, .stem_w = 2,
    .hour_hollow = true, .hollow_w = 3, .second_w = 2,
  },
  [STYLE_MINIMAL] = {
    .tick_len = 12, .tick_w = 3, .all_ticks = false, .minor_len = 5, .minor_w = 1,
    .hour_w = 6, .minute_w = 5, .stem_w = 2,
    .hour_hollow = false, .second_w = 1,
  },
  [STYLE_BOLD] = {
    .tick_len = 20, .tick_w = 8, .all_ticks = true, .minor_len = 7, .minor_w = 2,
    .hour_w = 15, .minute_w = 13, .stem_w = 3,
    .hour_hollow = false, .second_w = 3,
  },
};

// Where and how big the face is drawn in this frame.
typedef struct {
  GRect bounds;          // unobstructed area of the screen
  GPoint center;
  int16_t unit;          // shortest side of bounds
  const StyleSpec *style;
} Face;

static int16_t px(const Face *f, int16_t design_px) {
  int32_t r = (int32_t)design_px * f->unit / DESIGN_UNIT;
  return (int16_t)(r < 1 ? 1 : r);
}

// Distance from the center to the middle of the 3, 6 and 9 o'clock slots.
static int32_t slot_distance(const Face *f) {
  int32_t inside_ticks = f->unit / 2 - px(f, 6) - px(f, f->style->tick_len) - px(f, 8);
  return inside_ticks * 68 / 100;
}

// ---------------------------------------------------------------------------
// Colors

static GColor color_bg(void) {
  return s_settings.theme == THEME_LIGHT ? GColorWhite : GColorBlack;
}

static GColor color_fg(void) {
  return s_settings.theme == THEME_LIGHT ? GColorBlack : GColorWhite;
}

#if defined(PBL_COLOR)
// One 2-bit color channel moved a third of the way toward black.
static uint8_t mute_channel(int c) {
  return (uint8_t)((2 * c + 1) / 3);
}

// `c` a third of the way toward black, keeping its hue.
static GColor darker(GColor c) {
  return (GColor){ .a = 3, .r = mute_channel(c.r), .g = mute_channel(c.g), .b = mute_channel(c.b) };
}

// Relative luminance in thousandths (as in WCAG), from the linear light of
// each of a 2-bit channel's four levels.
static int32_t luminance(GColor c) {
  static const int32_t LINEAR[4] = { 0, 91, 402, 1000 };
  return (2126 * LINEAR[c.r] + 7152 * LINEAR[c.g] + 722 * LINEAR[c.b]) / 10000;
}
#endif

// The accent as drawn: the minute hand, weekday, icons and the like. On the
// light background an accent paler than the default Picton Blue (Yellow, Cyan,
// Mint Green, Green, Chrome Yellow, Light Gray) would look faint, so it is drawn
// a third of the way toward black instead.
static GColor color_accent(void) {
#if defined(PBL_COLOR)
  GColor a = { .argb = s_settings.accent_argb };
  if (s_settings.theme == THEME_LIGHT && luminance(a) > luminance(GColorPictonBlue)) {
    return darker(a);
  }
  return a;
#else
  return color_fg();
#endif
}

// The corner icons and today's high and low under the weather: a gray, quieter
// than the hands and slots but readable on either background whatever the
// accent (a toned-down accent is too dark to see on black with red or violet).
static GColor color_secondary(void) {
  return PBL_IF_COLOR_ELSE(s_settings.theme == THEME_LIGHT ? GColorDarkGray : GColorLightGray,
                           color_fg());
}

// Second hand and critical battery.
static GColor color_alert(void) {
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

// Distance from the center to the outer end of a tick in this direction: the
// edge of the face's rectangle, or of its circle on round screens.
static int32_t edge_distance(const Face *f, int32_t dx, int32_t dy, int16_t margin) {
#if defined(PBL_ROUND)
  (void)dx;
  (void)dy;
  return f->unit / 2 - margin;
#else
  int32_t hx = f->bounds.size.w / 2 - margin;
  int32_t hy = f->bounds.size.h / 2 - margin;
  int32_t adx = dx < 0 ? -dx : dx;
  int32_t ady = dy < 0 ? -dy : dy;
  int32_t tx = adx ? hx * TRIG_MAX_RATIO / adx : INT32_MAX;
  int32_t ty = ady ? hy * TRIG_MAX_RATIO / ady : INT32_MAX;
  return tx < ty ? tx : ty;
#endif
}

// A line from `from` to `to` pixels out from the center along a direction.
static void draw_ray(GContext *ctx, GPoint c, int32_t dx, int32_t dy,
                     int32_t from, int32_t to, int16_t width, GColor color) {
  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, width);
  graphics_draw_line(ctx, along(c, dx, dy, from), along(c, dx, dy, to));
}

// ---------------------------------------------------------------------------
// Ticks and hands

// Outer end of a tick line `width` wide in this direction: its round cap ends
// the same distance from the edge for every tick.
static int32_t tick_end(const Face *f, int32_t dx, int32_t dy, int16_t width) {
  return edge_distance(f, dx, dy, px(f, 6) + width / 2);
}

static int32_t tick_outer(const Face *f, int32_t dx, int32_t dy) {
  return tick_end(f, dx, dy, px(f, f->style->tick_w));
}

static bool has_hour_tick(const StyleSpec *st, int hour) {
  return st->all_ticks || hour % 3 == 0;
}

static void draw_tick(GContext *ctx, const Face *f, int32_t angle, int16_t len, int16_t width) {
  int32_t dx, dy;
  direction(angle, &dx, &dy);
  int32_t outer = tick_end(f, dx, dy, width);
  draw_ray(ctx, f->center, dx, dy, outer - len, outer, width, color_fg());
}

static void draw_ticks(GContext *ctx, const Face *f) {
  const StyleSpec *st = f->style;
  for (int hour = 0; hour < 12; hour++) {
    if (has_hour_tick(st, hour)) {
      draw_tick(ctx, f, TRIG_MAX_ANGLE * hour / 12, px(f, st->tick_len), px(f, st->tick_w));
    }
  }
  if (!s_settings.minute_ticks) {
    return;
  }
  for (int minute = 0; minute < 60; minute++) {
    if (minute % 5 == 0 && has_hour_tick(st, minute / 5)) {
      continue;
    }
    draw_tick(ctx, f, TRIG_MAX_ANGLE * minute / 60, px(f, st->minor_len), px(f, st->minor_w));
  }
}

// The minute hand's tip stops just short of the nearest tick between the
// quarter hours (2 o'clock on a tall screen; every tick on a round one). On a
// rectangle it therefore passes over the inner ends of the nearer quarter-hour
// ticks, which keeps the hands long. The hour hand is two thirds of it.
static int32_t minute_length(const Face *f) {
  int32_t nearest = INT32_MAX;
  for (int i = 1; i <= 2; i++) {
    int32_t dx, dy;
    direction(TRIG_MAX_ANGLE * i / 12, &dx, &dy);
    int32_t tick_ink = tick_outer(f, dx, dy) - px(f, f->style->tick_len) -
                       px(f, f->style->tick_w) / 2;
    if (tick_ink < nearest) {
      nearest = tick_ink;
    }
  }
  return nearest - px(f, 2) - px(f, f->style->minute_w) / 2;
}

// A hand with a thin stem from the hub, then a thick body out to `length`, with
// a gap around the body. A hollow hand has a background-colored slot down the
// middle of its body.
static void draw_hand(GContext *ctx, const Face *f, int32_t angle, int32_t length,
                      int16_t body_w, bool hollow, GColor color) {
  int32_t dx, dy;
  direction(angle, &dx, &dy);
  int16_t width = px(f, body_w);
  // Lines have round ends, so the body's line starts half its width further
  // out than where its ink begins.
  int32_t body_from = px(f, HAND_BODY_START) + width / 2;
  draw_ray(ctx, f->center, dx, dy, body_from, length, width + 2 * px(f, HAND_GAP), color_bg());
  draw_ray(ctx, f->center, dx, dy, 0, body_from, px(f, f->style->stem_w), color);
  draw_ray(ctx, f->center, dx, dy, body_from, length, width, color);

  if (hollow) {
    int32_t inset = width / 2 + 1;
    draw_ray(ctx, f->center, dx, dy, body_from + inset, length - inset,
             px(f, f->style->hollow_w), color_bg());
  }
}

static void fill_circle(GContext *ctx, GPoint center, int16_t radius, GColor color) {
  if (radius > 0) {
    graphics_context_set_fill_color(ctx, color);
    graphics_fill_circle(ctx, center, radius);
  }
}

// The second hand, `s_seconds_scale` of its full size: a thin line with a round
// counterweight behind the hub and a cap over the hub, with a one-pixel gap
// around it like the other hands.
static void draw_second_hand(GContext *ctx, const Face *f, int32_t minute_len) {
  if (s_seconds_scale <= 0) {
    return;
  }
  int32_t dx, dy;
  direction(TRIG_MAX_ANGLE * s_now.tm_sec / 60, &dx, &dy);
  int32_t tip = (minute_len + px(f, 4)) * s_seconds_scale / 1000;
  int32_t tail = px(f, SECOND_TAIL) * s_seconds_scale / 1000;
  int16_t width = px(f, f->style->second_w);
  int16_t weight_r = (int16_t)(px(f, f->style->second_w + 1) * s_seconds_scale / 1000);
  int16_t cap_r = (int16_t)((px(f, HUB_RADIUS) + 1) * s_seconds_scale / 1000);
  GPoint weight = along(f->center, dx, dy, -tail);

  draw_ray(ctx, f->center, dx, dy, -tail, tip, width + 2, color_bg());
  fill_circle(ctx, weight, weight_r + 1, color_bg());
  draw_ray(ctx, f->center, dx, dy, -tail, tip, width, color_alert());
  fill_circle(ctx, weight, weight_r, color_alert());
  fill_circle(ctx, f->center, cap_r, color_alert());
  fill_circle(ctx, f->center, 1, color_bg());
}

static void draw_hands(GContext *ctx, const Face *f) {
  const StyleSpec *st = f->style;
  int32_t minute_len = minute_length(f);

  // The time the hands show, in seconds on a 12-hour dial: behind the real time
  // while they wind in.
  int32_t secs = (s_now.tm_hour % 12) * 3600 + s_now.tm_min * 60 + s_now.tm_sec;
  secs = (secs - s_wind_behind + 12 * 3600) % (12 * 3600);

  int32_t hour_angle = TRIG_MAX_ANGLE * (secs / 60) / (12 * 60);
  draw_hand(ctx, f, hour_angle, minute_len * 66 / 100, st->hour_w, st->hour_hollow,
            color_fg());

  int32_t minute_angle = TRIG_MAX_ANGLE * (secs % 3600) / 3600;
  draw_hand(ctx, f, minute_angle, minute_len, st->minute_w, false, color_accent());

  // Hub ring.
  int16_t hub = px(f, HUB_RADIUS);
  graphics_context_set_fill_color(ctx, color_bg());
  graphics_fill_circle(ctx, f->center, hub);
  graphics_context_set_stroke_color(ctx, color_fg());
  graphics_context_set_stroke_width(ctx, px(f, 2));
  graphics_draw_circle(ctx, f->center, hub);

  draw_second_hand(ctx, f, minute_len);
}

// ---------------------------------------------------------------------------
// Complication slots

// Font sizes follow the screen, not the face, so text doesn't jump in size
// while Quick View slides in.
static GFont font(const char *small_key, const char *large_key) {
  return fonts_get_system_font(s_large_screen ? large_key : small_key);
}

static int16_t line_height(void) {
  return s_large_screen ? 24 : 18;
}

static void draw_text_centered(GContext *ctx, const char *text, GFont text_font,
                               GColor color, int16_t center_x, int16_t top, int16_t width) {
  graphics_context_set_text_color(ctx, color);
  graphics_draw_text(ctx, text, text_font, GRect(center_x - width / 2, top, width, 2 * line_height()),
                     GTextOverflowModeTrailingEllipsis, GTextAlignmentCenter, NULL);
}

static void draw_date(GContext *ctx, const Face *f, GPoint center) {
  int16_t line = line_height();
  // Gothic glyphs sit a few pixels below the top of their box; nudge up.
  int16_t top = center.y - line - line / 4;
  int16_t width = px(f, 56);
  draw_text_centered(ctx, s_weekday, font(FONT_KEY_GOTHIC_18_BOLD, FONT_KEY_GOTHIC_24_BOLD),
                     color_accent(), center.x, top, width);
  draw_text_centered(ctx, s_day, font(FONT_KEY_GOTHIC_18_BOLD, FONT_KEY_GOTHIC_24_BOLD),
                     color_fg(), center.x, top + line, width);
}

// A battery outline with a terminal nub on the right, filled to `percent`.
static void draw_battery_icon(GContext *ctx, GRect body, int16_t nub_w, int percent,
                              GColor color) {
  // Outline, two pixels thick; one on a small icon so the level still shows.
  int16_t outline = body.size.h >= 11 ? 2 : 1;
  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, 1);
  graphics_draw_round_rect(ctx, body, 2);
  if (outline == 2) {
    graphics_draw_round_rect(ctx, grect_inset(body, GEdgeInsets(1)), 1);
  }

  // Terminal nub and charge level.
  int16_t nub_h = body.size.h / 2;
  graphics_context_set_fill_color(ctx, color);
  graphics_fill_rect(ctx, GRect(body.origin.x + body.size.w, body.origin.y + (body.size.h - nub_h) / 2,
                                nub_w, nub_h), 1, GCornersRight);
  GRect level = grect_inset(body, GEdgeInsets(outline + 1));  // 1 px gap inside the outline
  level.size.w = level.size.w * percent / 100;
  if (level.size.w < 1) {
    level.size.w = 1;
  }
  graphics_fill_rect(ctx, level, 0, GCornerNone);
}

static GColor battery_color(int percent) {
  return percent <= BATTERY_CRITICAL_PERCENT ? color_alert() : color_accent();
}

// Battery icon above center, percentage below.
static void draw_battery(GContext *ctx, const Face *f, GPoint center) {
  int percent = s_battery.charge_percent;
  GColor color = battery_color(percent);
  int16_t body_w = px(f, 24), body_h = px(f, 12), gap = px(f, 2);
  GRect body = GRect(center.x - (body_w + px(f, 3)) / 2, center.y - body_h - gap, body_w, body_h);
  draw_battery_icon(ctx, body, px(f, 3), percent, color);
  draw_text_centered(ctx, s_battery_text, font(FONT_KEY_GOTHIC_14_BOLD, FONT_KEY_GOTHIC_18_BOLD),
                     color, center.x, center.y - gap, px(f, 56));
}

// --- Corner icons

// Center of a corner icon: near the screen's corner, or on the half-hour
// diagonal of a round screen, clear of the minute ticks when they are shown.
static GPoint corner_point(const Face *f, bool right, bool bottom) {
  int16_t inset = s_settings.minute_ticks ? px(f, f->style->minor_len + 2) : 0;
#if defined(PBL_ROUND)
  // 1:30, 4:30, 7:30 or 10:30.
  int32_t eighths = right ? (bottom ? 3 : 1) : (bottom ? 5 : 7);
  int32_t dx, dy;
  direction(TRIG_MAX_ANGLE * eighths / 8, &dx, &dy);
  return along(f->center, dx, dy, f->unit / 2 - px(f, 20) - inset);
#else
  int16_t from_side = px(f, 15) + inset, from_end = px(f, 12) + inset;
  GRect b = f->bounds;
  return GPoint(right ? b.origin.x + b.size.w - from_side : b.origin.x + from_side,
                bottom ? b.origin.y + b.size.h - from_end : b.origin.y + from_end);
#endif
}

// Half the nominal size of the corner icons: about two thirds of a
// complication's icon, so they stay in the background.
static int16_t corner_icon_half(const Face *f) {
  return px(f, 7);
}

// A small battery icon in the top right while the battery is at or below the
// warning threshold.
static void draw_battery_corner(GContext *ctx, const Face *f) {
  int percent = s_battery.charge_percent;
  if (!s_settings.battery_corner || s_battery.is_plugged ||
      percent > s_settings.battery_threshold) {
    return;
  }
  GPoint c = corner_point(f, true, false);
  int16_t body_w = px(f, 14), body_h = px(f, 8), nub_w = px(f, 2);
  GRect body = GRect(c.x - (body_w + nub_w) / 2, c.y - body_h / 2, body_w, body_h);
  // Gray like the other corner icons, but red when critical.
  GColor color = percent <= BATTERY_CRITICAL_PERCENT ? color_alert() : color_secondary();
  draw_battery_icon(ctx, body, nub_w, percent, color);
}

// A crescent moon in the top left while Quiet Time is on.
static void draw_quiet_corner(GContext *ctx, const Face *f) {
  if (!s_settings.quiet_icon || !quiet_time_is_active()) {
    return;
  }
  weather_draw_icon(ctx, WEATHER_CLEAR_NIGHT, corner_point(f, false, false),
                    corner_icon_half(f), color_secondary(), color_bg());
}

// A crossed-out Bluetooth symbol in the bottom left while the phone is
// disconnected.
static void draw_connection_corner(GContext *ctx, const Face *f) {
  if (!s_settings.bt_icon || s_connected) {
    return;
  }
  icon_draw_bluetooth_off(ctx, corner_point(f, false, true), corner_icon_half(f),
                     color_secondary(), color_bg());
}

// --- Weather

// Gothic text has about 1 px of empty space on each side of its reported
// width, and an icon's ink is narrower than its nominal size. Icons and text
// are therefore lined up by the ink they actually draw, so rows of a slot share
// one center line.
#define TEXT_SIDE_SPACE 1

static int16_t text_ink_width(const char *text, GFont text_font, int16_t font_size) {
  if (!text[0]) {
    return 0;
  }
  GSize size = graphics_text_layout_get_content_size(
      text, text_font, GRect(0, 0, 200, 2 * font_size), GTextOverflowModeTrailingEllipsis,
      GTextAlignmentLeft);
  return size.w - 2 * TEXT_SIDE_SPACE;
}

// Top of a text box whose single line is vertically centered on `y`: the
// middle of a capital letter is about two thirds down the font size.
static int16_t row_top(int16_t y, int16_t font_size) {
  return y - font_size * 2 / 3;
}

static void draw_text_at(GContext *ctx, const char *text, GFont text_font, int16_t font_size,
                         GColor color, int16_t ink_left, int16_t top) {
  graphics_context_set_text_color(ctx, color);
  graphics_draw_text(ctx, text, text_font,
                     GRect(ink_left - TEXT_SIDE_SPACE, top, 200, 2 * font_size),
                     GTextOverflowModeTrailingEllipsis, GTextAlignmentLeft, NULL);
}

// An icon followed by text (which may be empty), as one group.
typedef struct {
  WeatherCondition condition;
  int16_t half;              // icon size
  const char *text;
  GFont font;
  int16_t font_size;
  GColor color;
} IconText;

static int16_t icon_text_gap(const IconText *it) {
  return it->half >= 12 ? 4 : 3;
}

static int16_t icon_text_width(const IconText *it) {
  int16_t icon_w = 2 * weather_icon_half_width(it->condition, it->half) + 1;
  int16_t text_w = text_ink_width(it->text, it->font, it->font_size);
  return text_w ? icon_w + icon_text_gap(it) + text_w : icon_w;
}

// Draws the group with its leftmost ink at `left`, centered vertically on `y`.
static void draw_icon_text(GContext *ctx, const IconText *it, int16_t left, int16_t y) {
  int16_t r = weather_icon_half_width(it->condition, it->half);
  weather_draw_icon(ctx, it->condition, GPoint(left + r, y), it->half, it->color, color_bg());
  if (it->text[0]) {
    draw_text_at(ctx, it->text, it->font, it->font_size, it->color,
                 left + 2 * r + 1 + icon_text_gap(it), row_top(y, it->font_size));
  }
}

static bool weather_fresh(void) {
  return weather_is_fresh(&s_weather, time(NULL));
}

// The forecast is drawn a size up from the other slot text so its icon and
// time are easy to read at a glance.
static int16_t forecast_font_size(void) {
  return s_large_screen ? 28 : 24;
}

// Height of a capital letter in a Gothic font of this size.
static int16_t cap_height(int16_t font_size) {
  return font_size * 3 / 5;
}

// Values (the date, temperatures, numbers) are bold, so their strokes hold their
// own next to the hands; small gray secondary text stays regular.
static GFont gothic(int16_t font_size, bool bold) {
  switch (font_size) {
    case 14: return fonts_get_system_font(bold ? FONT_KEY_GOTHIC_14_BOLD : FONT_KEY_GOTHIC_14);
    case 28: return fonts_get_system_font(bold ? FONT_KEY_GOTHIC_28_BOLD : FONT_KEY_GOTHIC_28);
    case 24: return fonts_get_system_font(bold ? FONT_KEY_GOTHIC_24_BOLD : FONT_KEY_GOTHIC_24);
    default: return fonts_get_system_font(bold ? FONT_KEY_GOTHIC_18_BOLD : FONT_KEY_GOTHIC_18);
  }
}

// The next rain, snow or thunder in bold accent, if any.
static bool forecast_icon_text(IconText *it) {
  if (s_weather.next_condition == WEATHER_UNKNOWN) {
    return false;
  }
  int16_t size = forecast_font_size();
  *it = (IconText){
    .condition = (WeatherCondition)s_weather.next_condition,
    .half = size / 2,
    .text = s_forecast_text,
    .font = gothic(size, true),
    .font_size = size,
    .color = color_accent(),
  };
  return true;
}

static GFont temperature_font(void) {
  return gothic(line_height(), true);
}

// Condition icon on the first line, temperature on the second.
static void draw_weather(GContext *ctx, const Face *f, GPoint center) {
  int16_t line = line_height();
  int16_t top = center.y - line - line / 4;
  weather_draw_icon(ctx, (WeatherCondition)s_weather.condition,
                    GPoint(center.x, center.y - line * 3 / 4), line * 7 / 10, color_accent(),
                    color_bg());
  draw_text_centered(ctx, s_weather_text, temperature_font(), color_fg(), center.x,
                     top + line, px(f, 56));
}

// The temperature, centered on `center`, in a Gothic font of `font_size`.
static void draw_temperature(GContext *ctx, GPoint center, int16_t font_size) {
  const char *text = s_weather_text;
  GFont text_font = gothic(font_size, true);
  draw_text_at(ctx, text, text_font, font_size, color_fg(),
               center.x - text_ink_width(text, text_font, font_size) / 2,
               row_top(center.y, font_size));
}

// Icon and when it starts ("5h", or a weekday a day or more ahead). Just the
// icon while it is happening; nothing if none is forecast.
static void draw_forecast(GContext *ctx, GPoint center) {
  IconText it;
  if (forecast_icon_text(&it)) {
    draw_icon_text(ctx, &it, center.x - icon_text_width(&it) / 2, center.y);
  }
}

// Temperature over the (larger) forecast; the temperature alone, centered, if
// there is no forecast.
static void draw_temp_forecast(GContext *ctx, GPoint center) {
  IconText it;
  int16_t line = line_height();
  if (!forecast_icon_text(&it)) {
    draw_temperature(ctx, center, line);
    return;
  }
  int16_t temp_h = cap_height(line);
  int16_t forecast_h = 2 * it.half;
  int16_t gap = line / 4;
  int16_t top = center.y - (temp_h + gap + forecast_h) / 2;
  draw_temperature(ctx, GPoint(center.x, top + temp_h / 2), line);
  draw_icon_text(ctx, &it, center.x - icon_text_width(&it) / 2,
                 top + temp_h + gap + forecast_h / 2);
}

// Temperature and forecast side by side.
static void draw_temp_forecast_line(GContext *ctx, const Face *f, GPoint center) {
  IconText it;
  if (!forecast_icon_text(&it)) {
    draw_temperature(ctx, center, line_height());
    return;
  }
  // The temperature matches the forecast's size so the line reads evenly.
  const char *text = s_weather_text;
  GFont text_font = gothic(it.font_size, true);
  int16_t temp_w = text_ink_width(text, text_font, it.font_size);
  int16_t space = px(f, 8);
  int16_t left = center.x - (temp_w + space + icon_text_width(&it)) / 2;
  draw_text_at(ctx, text, text_font, it.font_size, color_fg(), left,
               row_top(center.y, it.font_size));
  draw_icon_text(ctx, &it, left + temp_w + space, center.y);
}

// --- Today's high and low

static bool high_low_today(void) {
  return weather_has_high_low(&s_weather, time_start_of_today());
}

static void fill_triangle(GContext *ctx, GPoint c, int16_t s, bool up, GColor color) {
  GPoint points[3] = {
    GPoint(c.x, up ? c.y - s : c.y + s),
    GPoint(c.x + s, up ? c.y + s / 2 : c.y - s / 2),
    GPoint(c.x - s, up ? c.y + s / 2 : c.y - s / 2),
  };
  GPathInfo info = { .num_points = 3, .points = points };
  GPath *path = gpath_create(&info);
  graphics_context_set_fill_color(ctx, color);
  gpath_draw_filled(ctx, path);
  gpath_destroy(path);
}

// An accent triangle pointing up or down, then a temperature, centered on `center`.
static void draw_arrow_temperature(GContext *ctx, const Face *f, GPoint center, bool up,
                                   const char *text) {
  int16_t size = line_height();
  GFont text_font = gothic(size, true);
  int16_t s = px(f, 4), gap = px(f, 4);
  int16_t left = center.x - (2 * s + gap + text_ink_width(text, text_font, size)) / 2;
  fill_triangle(ctx, GPoint(left + s, center.y), s, up, color_accent());
  draw_text_at(ctx, text, text_font, size, color_fg(), left + 2 * s + gap,
               row_top(center.y, size));
}

// Today's high over today's low.
static void draw_high_low(GContext *ctx, const Face *f, GPoint center) {
  if (!high_low_today()) {
    return;
  }
  int16_t line = line_height();
  draw_arrow_temperature(ctx, f, GPoint(center.x, center.y - line / 2), true, s_high_text);
  draw_arrow_temperature(ctx, f, GPoint(center.x, center.y + line / 2 + 2), false, s_low_text);
}

// The weather slot with "high / low" small and gray under it; the plain weather
// slot when today's high and low aren't known.
// The size of small secondary text, such as "14° / 7°" under the weather.
static int16_t small_font_size(void) {
  return s_large_screen ? 18 : 14;
}

// Small gray text centered on (`center_x`, `y`).
static void draw_small_centered(GContext *ctx, const char *text, int16_t center_x, int16_t y) {
  int16_t size = small_font_size();
  GFont small = gothic(size, false);
  draw_text_at(ctx, text, small, size, color_secondary(),
               center_x - text_ink_width(text, small, size) / 2, row_top(y, size));
}

static void draw_weather_high_low(GContext *ctx, const Face *f, GPoint center) {
  if (!high_low_today()) {
    draw_weather(ctx, f, center);
    return;
  }
  int16_t line = line_height();
  draw_weather(ctx, f, GPoint(center.x, center.y - line / 3));
  draw_small_centered(ctx, s_high_low_text, center.x, center.y + line);
}

// The temperature over "14° / 7°", small and gray; the temperature alone when
// today's high and low aren't known.
static void draw_temp_high_low(GContext *ctx, GPoint center) {
  int16_t line = line_height();
  if (!high_low_today()) {
    draw_temperature(ctx, center, line);
    return;
  }
  int16_t temp_h = cap_height(line), small_h = cap_height(small_font_size());
  int16_t gap = line / 3;
  int16_t top = center.y - (temp_h + gap + small_h) / 2;
  draw_temperature(ctx, GPoint(center.x, top + temp_h / 2), line);
  draw_small_centered(ctx, s_high_low_text, center.x, top + temp_h + gap + small_h / 2);
}

// The temperature with today's high over today's low, small and gray, beside
// it; the temperature alone when they aren't known.
static void draw_temp_high_low_line(GContext *ctx, const Face *f, GPoint center) {
  int16_t line = line_height();
  if (!high_low_today()) {
    draw_temperature(ctx, center, line);
    return;
  }
  int16_t size = forecast_font_size(), small = 14;
  GFont temp_font = gothic(size, true), small_font = gothic(small, false);
  int16_t temp_w = text_ink_width(s_weather_text, temp_font, size);
  int16_t high_w = text_ink_width(s_high_text, small_font, small);
  int16_t low_w = text_ink_width(s_low_text, small_font, small);
  int16_t stack_w = high_w > low_w ? high_w : low_w;
  int16_t space = px(f, 6);
  int16_t left = center.x - (temp_w + space + stack_w) / 2;
  draw_text_at(ctx, s_weather_text, temp_font, size, color_fg(), left, row_top(center.y, size));
  // High and low share the temperature's height: one above its middle, one below.
  int16_t half_gap = cap_height(size) / 2 - cap_height(small) / 2 + 1;
  int16_t stack_left = left + temp_w + space;
  draw_text_at(ctx, s_high_text, small_font, small, color_secondary(), stack_left,
               row_top(center.y - cap_height(small) / 2 - half_gap / 2, small));
  draw_text_at(ctx, s_low_text, small_font, small, color_secondary(), stack_left,
               row_top(center.y + cap_height(small) / 2 + half_gap / 2 + 1, small));
}

// --- From the Pebble app

// `text` on one line centered on (`center_x`, `y`), cut short with an ellipsis
// if it is wider than `width`.
static void draw_line_centered(GContext *ctx, const char *text, GFont text_font, int16_t font_size,
                               GColor color, int16_t center_x, int16_t y, int16_t width) {
  graphics_context_set_text_color(ctx, color);
  graphics_draw_text(ctx, text, text_font,
                     GRect(center_x - width / 2, row_top(y, font_size), width, font_size * 4 / 3),
                     GTextOverflowModeTrailingEllipsis, GTextAlignmentCenter, NULL);
}

// A reading from the Pebble app's Complications list: its icon in the accent
// color, or else its value, over a small gray caption saying what it is. Text
// wider than `width` is cut short.
static void draw_app_item(GContext *ctx, int index, GPoint center, int16_t width) {
  const char *text = app_item_text(index);
  const char *caption = app_item_caption(index);
  GSize icon_size = app_item_icon_size(index);
  bool icon = icon_size.w > 0;
  int16_t line = line_height(), small = small_font_size();
  int16_t main_h = icon ? icon_size.h : (text[0] ? cap_height(line) : 0);
  int16_t caption_h = caption[0] ? cap_height(small) : 0;
  int16_t gap = main_h && caption_h ? line / 3 : 0;
  int16_t top = center.y - (main_h + gap + caption_h) / 2;
  if (icon) {
    app_item_draw_icon(ctx, index, GPoint(center.x - icon_size.w / 2, top), color_accent());
  } else if (text[0]) {
    draw_line_centered(ctx, text, gothic(line, true), line, color_fg(), center.x,
                       top + main_h / 2, width);
  }
  if (caption[0]) {
    draw_line_centered(ctx, caption, gothic(small, false), small, color_secondary(), center.x,
                       top + main_h + gap + caption_h / 2, width);
  }
}

// --- Health

// An icon on the first line and a number on the second, like the weather slot.
static void draw_icon_over_number(GContext *ctx, const Face *f, GPoint center,
                                  void (*draw_icon)(GContext *, GPoint, int16_t, GColor, GColor),
                                  const char *text) {
  if (!text[0]) {
    return;
  }
  int16_t line = line_height();
  int16_t top = center.y - line - line / 4;
  draw_icon(ctx, GPoint(center.x, center.y - line * 3 / 4), line * 7 / 10, color_accent(),
            color_bg());
  draw_text_centered(ctx, text, font(FONT_KEY_GOTHIC_18_BOLD, FONT_KEY_GOTHIC_24_BOLD), color_fg(),
                     center.x, top + line, px(f, 64));
}

// Today's steps, or nothing where Pebble Health has no data.
static void update_steps_text(void) {
  s_steps_text[0] = '\0';
#if defined(PBL_HEALTH)
  time_t now = time(NULL);
  if (health_service_metric_accessible(HealthMetricStepCount, time_start_of_today(), now) &
      HealthServiceAccessibilityMaskAvailable) {
    snprintf(s_steps_text, sizeof(s_steps_text), "%d",
             (int)health_service_sum_today(HealthMetricStepCount));
  }
#endif
}

// The heart rate measured in the last 15 minutes, or nothing.
static void update_heart_text(void) {
  s_heart_text[0] = '\0';
#if defined(PBL_HEALTH)
  HealthValue bpm = health_service_peek_current_value(HealthMetricHeartRateBPM);
  if (bpm > 0) {
    snprintf(s_heart_text, sizeof(s_heart_text), "%d", (int)bpm);
  }
#endif
}

static bool slots_use(SlotKind kind) {
  for (int i = 0; i < SLOT_COUNT; i++) {
    if (s_settings.slots[i] == kind) {
      return true;
    }
  }
  return false;
}

static void update_health_text(void) {
  if (slots_use(SLOT_STEPS)) {
    update_steps_text();
  }
  if (slots_use(SLOT_HEART_RATE)) {
    update_heart_text();
  }
}

static void draw_slot(GContext *ctx, const Face *f, SlotKind kind, GPoint center) {
  // Weather slots stay empty until there is a recent reading.
  if (settings_slot_is_weather(kind) && !weather_fresh()) {
    return;
  }
  switch (kind) {
    case SLOT_DATE:
      draw_date(ctx, f, center);
      break;
    case SLOT_BATTERY:
      draw_battery(ctx, f, center);
      break;
    case SLOT_WEATHER:
      draw_weather(ctx, f, center);
      break;
    case SLOT_TEMPERATURE:
      draw_temperature(ctx, center, line_height());
      break;
    case SLOT_FORECAST:
      draw_forecast(ctx, center);
      break;
    case SLOT_TEMP_FORECAST:
      draw_temp_forecast(ctx, center);
      break;
    case SLOT_TEMP_FORECAST_LINE:
      draw_temp_forecast_line(ctx, f, center);
      break;
    case SLOT_STEPS:
      draw_icon_over_number(ctx, f, center, icon_draw_steps, s_steps_text);
      break;
    case SLOT_HEART_RATE:
      draw_icon_over_number(ctx, f, center, icon_draw_heart, s_heart_text);
      break;
    case SLOT_HIGH_LOW:
      draw_high_low(ctx, f, center);
      break;
    case SLOT_WEATHER_HIGH_LOW:
      draw_weather_high_low(ctx, f, center);
      break;
    case SLOT_TEMP_HIGH_LOW:
      draw_temp_high_low(ctx, center);
      break;
    case SLOT_TEMP_HIGH_LOW_LINE:
      draw_temp_high_low_line(ctx, f, center);
      break;
    case SLOT_EMPTY:
    default:
      break;
  }
}

static void draw_slots(GContext *ctx, const Face *f) {
  int16_t d = slot_distance(f);
  GPoint c = f->center;
  const GPoint centers[SLOT_COUNT] = {
    [SLOT_3] = GPoint(c.x + d, c.y),
    [SLOT_6] = GPoint(c.x, c.y + d),
    [SLOT_9] = GPoint(c.x - d, c.y),
  };
  // Slots showing the Pebble app's list take its readings in order, clockwise
  // from 3 o'clock. The 6 o'clock slot has room for longer text between the
  // ticks than the ones at 3 and 9.
  int app_index = 0;
  for (int i = 0; i < SLOT_COUNT; i++) {
    if (s_settings.slots[i] == SLOT_APP) {
      draw_app_item(ctx, app_index++, centers[i], px(f, i == SLOT_6 ? 100 : 60));
    } else {
      draw_slot(ctx, f, s_settings.slots[i], centers[i]);
    }
  }
}

static void canvas_update(Layer *layer, GContext *ctx) {
  GRect full = layer_get_bounds(layer);
  Face face = {
    .bounds = layer_get_unobstructed_bounds(layer),
    .style = &STYLE_SPECS[s_settings.style],
  };
  face.center = grect_center_point(&face.bounds);
  face.unit = face.bounds.size.w < face.bounds.size.h ? face.bounds.size.w : face.bounds.size.h;

  graphics_context_set_antialiased(ctx, true);
  graphics_context_set_fill_color(ctx, color_bg());
  graphics_fill_rect(ctx, full, 0, GCornerNone);

  draw_ticks(ctx, &face);
  draw_slots(ctx, &face);
  draw_quiet_corner(ctx, &face);
  draw_battery_corner(ctx, &face);
  draw_connection_corner(ctx, &face);
  draw_hands(ctx, &face);
}

// ---------------------------------------------------------------------------
// Time, battery and backlight

// Uppercase ASCII and Latin-1 letters (e.g. "Mån" -> "MÅN") in place.
static void utf8_upper(char *s) {
  for (unsigned char *p = (unsigned char *)s; *p; p++) {
    if (*p >= 'a' && *p <= 'z') {
      *p -= 'a' - 'A';
    } else if (*p == 0xC3 && p[1] >= 0xA0 && p[1] <= 0xBE && p[1] != 0xB7) {
      p[1] -= 0x20;  // à..þ -> À..Þ, skipping ÷
      p++;
    }
  }
}

static void update_date_text(void) {
  // Re-read each time: the watch's language can change while the face runs.
  setlocale(LC_TIME, "");
  strftime(s_weekday, sizeof(s_weekday), "%a", &s_now);
  utf8_upper(s_weekday);
  snprintf(s_day, sizeof(s_day), "%d", s_now.tm_mday);
}

static void update_weather_text(void) {
  snprintf(s_weather_text, sizeof(s_weather_text), "%d\u00B0",
           weather_temperature(&s_weather, s_settings.units));
  int high = weather_degrees(s_weather.high_c10, s_settings.units);
  int low = weather_degrees(s_weather.low_c10, s_settings.units);
  snprintf(s_high_text, sizeof(s_high_text), "%d\u00B0", high);
  snprintf(s_low_text, sizeof(s_low_text), "%d\u00B0", low);
  snprintf(s_high_low_text, sizeof(s_high_low_text), "%d\u00B0 / %d\u00B0", high, low);
}

// When the next bad weather starts: "5h", or the weekday ("FRI") when it is a
// day or more away. Empty while it is happening.
static void update_forecast_text(void) {
  s_forecast_text[0] = '\0';
  if (s_weather.next_condition == WEATHER_UNKNOWN) {
    return;
  }
  time_t start = s_weather.next_time;
  int32_t ahead = (int32_t)(start - time(NULL));
  if (ahead <= 0) {
    return;
  }
  // Within the hour the radar gives the time to a few minutes: show it to the
  // nearest five.
  if (ahead < 55 * 60) {
    int32_t minutes = (ahead + 150) / 300 * 5;
    snprintf(s_forecast_text, sizeof(s_forecast_text), "%dm", (int)(minutes < 5 ? 5 : minutes));
    return;
  }
  int32_t hours = (ahead + 30 * 60) / (60 * 60);
  if (hours < 24) {
    snprintf(s_forecast_text, sizeof(s_forecast_text), "%dh", (int)hours);
  } else {
    setlocale(LC_TIME, "");
    strftime(s_forecast_text, sizeof(s_forecast_text), "%a", localtime(&start));
    utf8_upper(s_forecast_text);
  }
}

// Ask the phone for a new reading when one is due, the phone is connected and
// weather updates aren't paused at this hour.
static void maybe_request_weather(void) {
  time_t now = time(NULL);
  if (!settings_uses_weather(&s_settings) ||
      settings_weather_paused(&s_settings, s_now.tm_hour) ||
      !weather_needs_update(&s_weather, now) ||
      (now >= s_last_weather_request && now - s_last_weather_request < WEATHER_RETRY_S) ||
      (s_weather_none_at && now >= s_weather_none_at &&
       now - s_weather_none_at < WEATHER_NONE_RETRY_S) ||
      !connection_service_peek_pebble_app_connection()) {
    return;
  }
  DictionaryIterator *iter;
  if (app_message_outbox_begin(&iter) != APP_MSG_OK) {
    return;
  }
  dict_write_uint8(iter, MESSAGE_KEY_WEATHER_REQUEST, 1);
  if (app_message_outbox_send() == APP_MSG_OK) {
    s_last_weather_request = now;
  }
}

static void tick_handler(struct tm *tick_time, TimeUnits changed) {
  s_now = *tick_time;
  if (changed & MINUTE_UNIT) {
    update_date_text();
    update_forecast_text();
    update_health_text();
    maybe_request_weather();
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
  snprintf(s_battery_text, sizeof(s_battery_text), "%d%%", state.charge_percent);
  layer_mark_dirty(s_canvas);
}

// --- Motion: the second hand growing in and out, and the opening wind

static void seconds_update(Animation *animation, const AnimationProgress progress) {
  s_seconds_scale = s_seconds_from +
                    (s_seconds_to - s_seconds_from) * (int32_t)progress / ANIMATION_NORMALIZED_MAX;
  layer_mark_dirty(s_canvas);
}

static const AnimationImplementation SECONDS_ANIMATION = { .update = seconds_update };

// A finished or stopped animation is freed by the system right after this.
static void seconds_stopped(Animation *animation, bool finished, void *context) {
  if (animation == s_seconds_anim) {
    s_seconds_anim = NULL;
  }
}

// Grows the second hand out of the hub when it should show, or draws it back
// in, from wherever it is; it stays in while the hands wind in.
static void animate_second_hand(void) {
  int32_t target = s_show_seconds && !s_wind ? 1000 : 0;
  if (s_seconds_anim) {
    Animation *running = s_seconds_anim;
    s_seconds_anim = NULL;
    animation_unschedule(running);
  }
  if (s_seconds_scale == target) {
    return;
  }
  Animation *animation = animation_create();
  if (!animation) {
    s_seconds_scale = target;
    layer_mark_dirty(s_canvas);
    return;
  }
  s_seconds_from = s_seconds_scale;
  s_seconds_to = target;
  animation_set_duration(animation, target ? SECONDS_GROW_MS : SECONDS_SHRINK_MS);
  animation_set_curve(animation, target ? AnimationCurveEaseOut : AnimationCurveEaseIn);
  animation_set_implementation(animation, &SECONDS_ANIMATION);
  animation_set_handlers(animation, (AnimationHandlers){ .stopped = seconds_stopped }, NULL);
  s_seconds_anim = animation;
  animation_schedule(animation);
}

static void wind_update(Animation *animation, const AnimationProgress progress) {
  s_wind_behind = WIND_SECONDS - WIND_SECONDS * (int32_t)progress / ANIMATION_NORMALIZED_MAX;
  layer_mark_dirty(s_canvas);
}

static const AnimationImplementation WIND_ANIMATION = { .update = wind_update };

static void wind_stopped(Animation *animation, bool finished, void *context) {
  s_wind = NULL;
  s_wind_behind = 0;
  animate_second_hand();
}

// When the face opens, the hands wind forward an hour into the time, easing
// out as they arrive, like a watch being set.
static void start_wind(void) {
  s_wind = animation_create();
  if (!s_wind) {
    animate_second_hand();
    return;
  }
  s_wind_behind = WIND_SECONDS;
  animation_set_duration(s_wind, WIND_MS);
  animation_set_curve(s_wind, AnimationCurveEaseOut);
  animation_set_implementation(s_wind, &WIND_ANIMATION);
  animation_set_handlers(s_wind, (AnimationHandlers){ .stopped = wind_stopped }, NULL);
  animation_schedule(s_wind);
}

// Shows or hides the second hand to match the backlight and a wrist flick.
static void update_second_hand(void) {
  bool show = s_backlight_on || s_flicked;
  if (show == s_show_seconds) {
    return;
  }
  s_show_seconds = show;
  subscribe_ticks();
  refresh_time();  // the next tick could be up to a minute away
  animate_second_hand();
}

#if defined(HAS_BACKLIGHT_SERVICE)
static void backlight_handler(bool on) {
  s_backlight_on = on;
  update_second_hand();
}
#endif

#define FLICK_DETAILS_MS 5000

static void set_flicked(bool flicked) {
  s_flicked = flicked;
  update_second_hand();
}

static void flick_timer_fired(void *context) {
  s_flick_timer = NULL;
  set_flicked(false);
}

// A wrist flick: show the second hand for a few seconds (from the latest flick).
static void accel_tap_handler(AccelAxisType axis, int32_t direction) {
  if (!s_flick_timer || !app_timer_reschedule(s_flick_timer, FLICK_DETAILS_MS)) {
    s_flick_timer = app_timer_register(FLICK_DETAILS_MS, flick_timer_fired, NULL);
  }
  set_flicked(true);
}

// Listens for wrist flicks only while the setting is on.
static void update_flick_subscription(void) {
  bool want = s_settings.flick_details;
  if (want == s_flick_subscribed) {
    return;
  }
  s_flick_subscribed = want;
  if (want) {
    accel_tap_service_subscribe(accel_tap_handler);
    return;
  }
  accel_tap_service_unsubscribe();
  if (s_flick_timer) {
    app_timer_cancel(s_flick_timer);
    s_flick_timer = NULL;
  }
  set_flicked(false);
}

// The phone connected or disconnected: update the corner icon, and buzz on a
// disconnect if asked to, unless Quiet Time is on.
static void connection_handler(bool connected) {
  if (connected == s_connected) {
    return;
  }
  s_connected = connected;
  if (!connected && s_settings.bt_vibrate && !quiet_time_is_active()) {
    vibes_double_pulse();
  }
  layer_mark_dirty(s_canvas);
}

static void unobstructed_change(AnimationProgress progress, void *context) {
  layer_mark_dirty(s_canvas);
}

// ---------------------------------------------------------------------------
// Settings from the phone

typedef struct {
  uint32_t key;
  uint8_t *field;
} SettingField;

// A weather reading from the phone, or word that it has none: then the
// weather slots stay empty instead of showing an old reading.
static bool receive_weather(DictionaryIterator *iter) {
  if (dict_find(iter, MESSAGE_KEY_WEATHER_NONE)) {
    s_weather = (WeatherReading){ 0 };
    s_weather_none_at = time(NULL);
    weather_save(&s_weather);
    update_weather_text();
    update_forecast_text();
    return true;
  }
  Tuple *temp = dict_find(iter, MESSAGE_KEY_WEATHER_TEMP);
  Tuple *condition = dict_find(iter, MESSAGE_KEY_WEATHER_CONDITION);
  if (!temp || !condition) {
    return false;
  }
  Tuple *next = dict_find(iter, MESSAGE_KEY_WEATHER_NEXT_CONDITION);
  Tuple *next_time = dict_find(iter, MESSAGE_KEY_WEATHER_NEXT_TIME);
  int32_t cond = condition->value->int32;
  int32_t next_cond = next ? next->value->int32 : WEATHER_UNKNOWN;
  s_weather = (WeatherReading){
    .temp_c10 = (int16_t)temp->value->int32,
    .condition = cond >= 0 && cond < WEATHER_CONDITION_COUNT ? cond : WEATHER_UNKNOWN,
    .next_condition = weather_is_bad(next_cond) && next_time ? next_cond : WEATHER_UNKNOWN,
    .updated = (int32_t)time(NULL),
    .next_time = next_time ? next_time->value->int32 : 0,
  };
  s_weather_none_at = 0;
  Tuple *high = dict_find(iter, MESSAGE_KEY_WEATHER_HIGH);
  Tuple *low = dict_find(iter, MESSAGE_KEY_WEATHER_LOW);
  Tuple *day = dict_find(iter, MESSAGE_KEY_WEATHER_DAY);
  if (high && low && day) {
    s_weather.high_c10 = (int16_t)high->value->int32;
    s_weather.low_c10 = (int16_t)low->value->int32;
    s_weather.day = day->value->int32;
  }
  weather_save(&s_weather);
  update_weather_text();
  update_forecast_text();
  return true;
}

// Settings from the settings page. Returns false if the message had none.
static bool receive_settings(DictionaryIterator *iter) {
  const SettingField fields[] = {
    { MESSAGE_KEY_STYLE, &s_settings.style },
    { MESSAGE_KEY_THEME, &s_settings.theme },
    { MESSAGE_KEY_ACCENT, &s_settings.accent_argb },
    { MESSAGE_KEY_SLOT3, &s_settings.slots[SLOT_3] },
    { MESSAGE_KEY_SLOT6, &s_settings.slots[SLOT_6] },
    { MESSAGE_KEY_SLOT9, &s_settings.slots[SLOT_9] },
    { MESSAGE_KEY_BATT_THRESHOLD, &s_settings.battery_threshold },
    { MESSAGE_KEY_UNITS, &s_settings.units },
    { MESSAGE_KEY_WEATHER_PAUSE_START, &s_settings.weather_pause_start },
    { MESSAGE_KEY_WEATHER_PAUSE_END, &s_settings.weather_pause_end },
    { MESSAGE_KEY_BATT_CORNER, &s_settings.battery_corner },
    { MESSAGE_KEY_MINUTE_TICKS, &s_settings.minute_ticks },
    { MESSAGE_KEY_QUIET_ICON, &s_settings.quiet_icon },
    { MESSAGE_KEY_BT_ICON, &s_settings.bt_icon },
    { MESSAGE_KEY_BT_VIBRATE, &s_settings.bt_vibrate },
    { MESSAGE_KEY_FLICK_DETAILS, &s_settings.flick_details },
  };
  bool found = false;
  for (size_t i = 0; i < ARRAY_LENGTH(fields); i++) {
    Tuple *t = dict_find(iter, fields[i].key);
    if (t) {
      *fields[i].field = (uint8_t)t->value->int32;
      found = true;
    }
  }
  if (found) {
    settings_sanitize(&s_settings);
    settings_save(&s_settings);
    update_weather_text();  // units may have changed
    update_health_text();   // a slot may now show steps or heart rate
    update_flick_subscription();
  }
  return found;
}

static void inbox_received(DictionaryIterator *iter, void *context) {
  bool changed = receive_weather(iter);
  changed |= receive_settings(iter);
  changed |= app_items_receive(iter);
  if (changed) {
    layer_mark_dirty(s_canvas);
  }
}

// ---------------------------------------------------------------------------
// Lifecycle

static void window_load(Window *window) {
  Layer *root = window_get_root_layer(window);
  GRect bounds = layer_get_bounds(root);
  int16_t unit = bounds.size.w < bounds.size.h ? bounds.size.w : bounds.size.h;
  s_large_screen = unit >= LARGE_SCREEN_UNIT;

  s_canvas = layer_create(bounds);
  layer_set_update_proc(s_canvas, canvas_update);
  layer_add_child(root, s_canvas);
}

static void window_unload(Window *window) {
  layer_destroy(s_canvas);
}

static void init(void) {
  settings_load(&s_settings);
  weather_load(&s_weather);
  app_items_load();
  update_weather_text();
  refresh_time();
  update_forecast_text();
  update_health_text();
  // The phone fetches weather itself when the face starts, so the watch's
  // first request waits for the retry interval.
  s_last_weather_request = time(NULL);

  s_window = window_create();
  window_set_window_handlers(s_window, (WindowHandlers){
    .load = window_load,
    .unload = window_unload,
  });
  window_stack_push(s_window, false);

  battery_handler(battery_state_service_peek());
  battery_state_service_subscribe(battery_handler);

  s_connected = connection_service_peek_pebble_app_connection();
  connection_service_subscribe((ConnectionHandlers){
    .pebble_app_connection_handler = connection_handler,
  });

#if defined(HAS_BACKLIGHT_SERVICE)
  s_backlight_on = light_is_on();
  s_show_seconds = s_backlight_on;
  backlight_service_subscribe(backlight_handler);
#endif
  subscribe_ticks();
  update_flick_subscription();

  unobstructed_area_service_subscribe((UnobstructedAreaHandlers){
    .change = unobstructed_change,
  }, NULL);

  start_wind();

  // Messages are settings, a weather reading, or a reading from the Pebble app
  // with its icon (up to 32 x 32 pixels at 4 bits each, 512 bytes).
  app_message_register_inbox_received(inbox_received);
  app_message_open(1024, 32);
}

static void deinit(void) {
  tick_timer_service_unsubscribe();
  battery_state_service_unsubscribe();
  connection_service_unsubscribe();
  unobstructed_area_service_unsubscribe();
#if defined(HAS_BACKLIGHT_SERVICE)
  backlight_service_unsubscribe();
#endif
  if (s_flick_subscribed) {
    accel_tap_service_unsubscribe();
  }
  window_destroy(s_window);
}

int main(void) {
  init();
  app_event_loop();
  deinit();
}
