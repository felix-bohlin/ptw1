#include "weather.h"
#include "icons.h"
#include "settings.h"

#define WEATHER_PERSIST_KEY 2

#define UPDATE_INTERVAL_S (30 * 60)    // ask for a new reading this often
#define STALE_AFTER_S (3 * 60 * 60)    // the weather slots go empty once a reading is this old
// Minimum time between requests, so a phone that doesn't answer isn't asked
// every minute.
#define RETRY_S (5 * 60)
// After the phone says it has no weather, ask again only this much later: it
// sends the weather by itself as soon as it has some.
#define NONE_RETRY_S (30 * 60)

static time_t s_last_request;
static time_t s_none_at;  // when the phone last said it has no weather; 0 = not since

static uint8_t known_condition(int32_t condition) {
  return condition >= 0 && condition < WEATHER_CONDITION_COUNT ? (uint8_t)condition
                                                               : WEATHER_UNKNOWN;
}

// Unknown conditions become WEATHER_UNKNOWN, and so does a next condition that
// isn't rain, snow or thunder.
static void sanitize(WeatherReading *w) {
  w->condition = known_condition(w->condition);
  if (!weather_is_bad(w->next_condition)) {
    w->next_condition = WEATHER_UNKNOWN;
  }
}

static void save(const WeatherReading *w) {
  persist_write_data(WEATHER_PERSIST_KEY, w, sizeof(*w));
}

void weather_init(WeatherReading *w, time_t now) {
  *w = (WeatherReading){ 0 };
  if (persist_exists(WEATHER_PERSIST_KEY)) {
    persist_read_data(WEATHER_PERSIST_KEY, w, sizeof(*w));
  }
  sanitize(w);
  s_last_request = now;
}

bool weather_receive(DictionaryIterator *iter, WeatherReading *w, time_t now) {
  if (dict_find(iter, MESSAGE_KEY_WEATHER_NONE)) {
    *w = (WeatherReading){ 0 };
    s_none_at = now;
    save(w);
    return true;
  }
  Tuple *temp = dict_find(iter, MESSAGE_KEY_WEATHER_TEMP);
  Tuple *condition = dict_find(iter, MESSAGE_KEY_WEATHER_CONDITION);
  if (!temp || !condition) {
    return false;
  }
  Tuple *next = dict_find(iter, MESSAGE_KEY_WEATHER_NEXT_CONDITION);
  Tuple *next_time = dict_find(iter, MESSAGE_KEY_WEATHER_NEXT_TIME);
  *w = (WeatherReading){
    .temp_c10 = (int16_t)temp->value->int32,
    .condition = known_condition(condition->value->int32),
    .next_condition = next && next_time ? known_condition(next->value->int32) : WEATHER_UNKNOWN,
    .updated = (int32_t)now,
    .next_time = next_time ? next_time->value->int32 : 0,
  };
  Tuple *high = dict_find(iter, MESSAGE_KEY_WEATHER_HIGH);
  Tuple *low = dict_find(iter, MESSAGE_KEY_WEATHER_LOW);
  Tuple *day = dict_find(iter, MESSAGE_KEY_WEATHER_DAY);
  if (high && low && day) {
    w->high_c10 = (int16_t)high->value->int32;
    w->low_c10 = (int16_t)low->value->int32;
    w->day = day->value->int32;
  }
  sanitize(w);
  s_none_at = 0;
  save(w);
  return true;
}

// A reading "from the future" means the clock was set back; treat it as old.
static bool age_at_least(const WeatherReading *w, time_t now, int32_t seconds) {
  int32_t age = (int32_t)(now - w->updated);
  return w->updated == 0 || age < 0 || age >= seconds;
}

bool weather_is_fresh(const WeatherReading *w, time_t now) {
  return !age_at_least(w, now, STALE_AFTER_S);
}

// Whether `then` (0 = never) was less than `seconds` before `now`.
static bool within(time_t then, time_t now, int32_t seconds) {
  return then != 0 && now >= then && now - then < seconds;
}

void weather_request_if_due(const WeatherReading *w, time_t now) {
  if (!age_at_least(w, now, UPDATE_INTERVAL_S) || within(s_last_request, now, RETRY_S) ||
      within(s_none_at, now, NONE_RETRY_S)) {
    return;
  }
  DictionaryIterator *iter;
  if (app_message_outbox_begin(&iter) != APP_MSG_OK) {
    return;
  }
  dict_write_uint8(iter, MESSAGE_KEY_WEATHER_REQUEST, 1);
  if (app_message_outbox_send() == APP_MSG_OK) {
    s_last_request = now;
  }
}

bool weather_is_bad(WeatherCondition condition) {
  return condition == WEATHER_RAIN || condition == WEATHER_SNOW || condition == WEATHER_THUNDER;
}

static int round_tenths(int32_t tenths) {
  return (int)((tenths + (tenths >= 0 ? 5 : -5)) / 10);
}

int weather_degrees(int16_t c10, uint8_t units) {
  if (units == UNITS_FAHRENHEIT) {
    return round_tenths((int32_t)c10 * 9 / 5 + 320);
  }
  return round_tenths(c10);
}

int weather_temperature(const WeatherReading *w, uint8_t units) {
  return weather_degrees(w->temp_c10, units);
}

bool weather_has_high_low(const WeatherReading *w, time_t day_start) {
  return w->day != 0 && w->day == day_start;
}

// ---------------------------------------------------------------------------
// Icons, built from circles and lines so they scale with the face.

static void draw_sun(GContext *ctx, GPoint c, int16_t half, GColor color) {
  graphics_context_set_fill_color(ctx, color);
  graphics_fill_circle(ctx, c, icon_part(half, 42));
  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, half >= 10 ? 2 : 1);
  int32_t r1 = icon_part(half, 64), r2 = icon_part(half, 94);
  for (int i = 0; i < 8; i++) {
    int32_t angle = TRIG_MAX_ANGLE * i / 8;
    graphics_draw_line(ctx, point_toward(c, angle, r1), point_toward(c, angle, r2));
  }
}

// A crescent: a disc with a bite taken out of its upper right.
static void draw_moon(GContext *ctx, GPoint c, int16_t half, GColor color, GColor bg) {
  graphics_context_set_fill_color(ctx, color);
  graphics_fill_circle(ctx, c, icon_part(half, 70));
  graphics_context_set_fill_color(ctx, bg);
  graphics_fill_circle(ctx, GPoint(c.x + icon_part(half, 38), c.y - icon_part(half, 28)),
                       icon_part(half, 58));
}

// A flat-bottomed cloud, symmetric about `c` so it centers cleanly; `grow`
// enlarges it by that many pixels all round so it can be drawn first in the
// background color as a separating outline.
static void fill_cloud(GContext *ctx, GPoint c, int16_t half, int16_t grow, GColor color) {
  graphics_context_set_fill_color(ctx, color);
  // Left puff, big middle puff, right puff; outer edges at -82% and +82%.
  graphics_fill_circle(ctx, GPoint(c.x - icon_part(half, 44), c.y + icon_part(half, 10)),
                       icon_part(half, 38) + grow);
  graphics_fill_circle(ctx, GPoint(c.x + icon_part(half, 4), c.y - icon_part(half, 16)),
                       icon_part(half, 52) + grow);
  graphics_fill_circle(ctx, GPoint(c.x + icon_part(half, 48), c.y + icon_part(half, 14)),
                       icon_part(half, 34) + grow);
  int16_t top = c.y + icon_part(half, 10);
  graphics_fill_rect(ctx,
                     GRect(c.x - icon_part(half, 44) - grow, top - grow,
                           icon_part(half, 92) + 2 * grow, icon_part(half, 38) + 2 * grow),
                     0, GCornerNone);
}

static void draw_cloud(GContext *ctx, GPoint c, int16_t half, GColor color, GColor bg) {
  fill_cloud(ctx, c, half, 2, bg);
  fill_cloud(ctx, c, half, 0, color);
}

// Rain, snow and thunder have their own clearly different shapes (a drop, a
// snowflake, a bolt) so they can be told apart even when small.

// A raindrop: round at the bottom, pointed at the top.
static void draw_rain(GContext *ctx, GPoint c, int16_t half, GColor color) {
  static const GPoint TIP[] = { { 0, -98 }, { 49, 3 }, { -49, 3 } };
  icon_fill_shape(ctx, c, half, TIP, ARRAY_LENGTH(TIP), color);
  graphics_context_set_fill_color(ctx, color);
  graphics_fill_circle(ctx, GPoint(c.x, c.y + icon_part(half, 27)), icon_part(half, 55));
}

// A six-armed snowflake with a small V on each arm.
static void draw_snow(GContext *ctx, GPoint c, int16_t half, GColor color) {
  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, half >= 14 ? 3 : 2);
  for (int i = 0; i < 6; i++) {
    int32_t angle = TRIG_MAX_ANGLE * i / 6;
    graphics_draw_line(ctx, c, point_toward(c, angle, icon_part(half, 92)));
    GPoint fork = point_toward(c, angle, icon_part(half, 52));
    int32_t branch = icon_part(half, 34);
    graphics_draw_line(ctx, fork, point_toward(fork, angle - TRIG_MAX_ANGLE / 8, branch));
    graphics_draw_line(ctx, fork, point_toward(fork, angle + TRIG_MAX_ANGLE / 8, branch));
  }
}

// A lightning bolt.
static void draw_thunder(GContext *ctx, GPoint c, int16_t half, GColor color) {
  // Flat ends and broad steps: thin tips fade out when filled this small.
  static const GPoint BOLT[] = {
    { -16, -100 }, { 44, -100 }, { 14, -18 }, { 50, -18 },
    { -12, 100 }, { -24, 100 }, { -6, 10 }, { -46, 10 },
  };
  icon_fill_shape(ctx, c, half, BOLT, ARRAY_LENGTH(BOLT), color);
}

static void draw_fog(GContext *ctx, GPoint c, int16_t half, GColor color) {
  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, half >= 10 ? 3 : 2);
  const int widths[] = { 80, 60, 80 };
  for (int i = 0; i < 3; i++) {
    int16_t y = c.y + (i - 1) * icon_part(half, 50);
    int16_t w = icon_part(half, widths[i]);
    int16_t shift = (i == 1) ? icon_part(half, 15) : 0;
    graphics_draw_line(ctx, GPoint(c.x - w + shift, y), GPoint(c.x + w + shift, y));
  }
}

static GPoint offset(GPoint c, int16_t half, int dx, int dy) {
  return GPoint(c.x + icon_part(half, dx), c.y + icon_part(half, dy));
}

// Every icon's visible ink is centered on `center`, so an icon lines up with
// text beside or under it. The offsets below move each drawing's own center to
// make that so.
void weather_draw_icon(GContext *ctx, WeatherCondition condition, GPoint center, int16_t half,
                       GColor color, GColor bg) {
  switch (condition) {
    case WEATHER_CLEAR_DAY:
      draw_sun(ctx, center, half, color);
      break;
    case WEATHER_CLEAR_NIGHT:
      draw_moon(ctx, offset(center, half, 2, 0), half, color, bg);
      break;
    case WEATHER_PARTLY_DAY:
      // Sun peeking out from behind a cloud.
      draw_sun(ctx, offset(center, half, -10, -2), icon_part(half, 85), color);
      draw_cloud(ctx, offset(center, half, 33, 47), icon_part(half, 82), color, bg);
      break;
    case WEATHER_PARTLY_NIGHT:
      draw_moon(ctx, offset(center, half, -19, -12), icon_part(half, 90), color, bg);
      draw_cloud(ctx, offset(center, half, 24, 38), icon_part(half, 82), color, bg);
      break;
    case WEATHER_CLOUDY:
      draw_cloud(ctx, offset(center, half, 0, 10), half, color, bg);
      break;
    case WEATHER_FOG:
      draw_fog(ctx, center, half, color);
      break;
    case WEATHER_RAIN:
      draw_rain(ctx, center, half, color);
      break;
    case WEATHER_SNOW:
      draw_snow(ctx, center, half, color);
      break;
    case WEATHER_THUNDER:
      draw_thunder(ctx, center, half, color);
      break;
    case WEATHER_UNKNOWN:
    default:
      break;
  }
}

int16_t weather_icon_half_width(WeatherCondition condition, int16_t half) {
  // Measured ink extents, in percent of `half`.
  static const uint8_t WIDTH[WEATHER_CONDITION_COUNT] = {
    [WEATHER_UNKNOWN] = 0,      [WEATHER_CLEAR_DAY] = 100,    [WEATHER_CLEAR_NIGHT] = 66,
    [WEATHER_PARTLY_DAY] = 88,  [WEATHER_PARTLY_NIGHT] = 75,  [WEATHER_CLOUDY] = 75,
    [WEATHER_FOG] = 85,         [WEATHER_RAIN] = 50,          [WEATHER_SNOW] = 82,
    [WEATHER_THUNDER] = 37,
  };
  return condition < WEATHER_CONDITION_COUNT ? icon_part(half, WIDTH[condition]) : 0;
}
