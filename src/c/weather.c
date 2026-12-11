#include "weather.h"
#include "settings.h"

#define WEATHER_PERSIST_KEY 2

#define UPDATE_INTERVAL_S (30 * 60)    // ask for a new reading this often
#define STALE_AFTER_S (3 * 60 * 60)    // show a dash once a reading is this old

void weather_load(WeatherReading *w) {
  *w = (WeatherReading){ 0 };
  if (persist_exists(WEATHER_PERSIST_KEY)) {
    persist_read_data(WEATHER_PERSIST_KEY, w, sizeof(*w));
  }
  if (w->condition >= WEATHER_CONDITION_COUNT) {
    w->condition = WEATHER_UNKNOWN;
  }
  if (!weather_is_bad(w->next_condition)) {
    w->next_condition = WEATHER_UNKNOWN;
  }
}

void weather_save(const WeatherReading *w) {
  persist_write_data(WEATHER_PERSIST_KEY, w, sizeof(*w));
}

// A reading "from the future" means the clock was set back; treat it as old.
static bool age_at_least(const WeatherReading *w, time_t now, int32_t seconds) {
  int32_t age = (int32_t)(now - w->updated);
  return w->updated == 0 || age < 0 || age >= seconds;
}

bool weather_is_fresh(const WeatherReading *w, time_t now) {
  return !age_at_least(w, now, STALE_AFTER_S);
}

bool weather_needs_update(const WeatherReading *w, time_t now) {
  return age_at_least(w, now, UPDATE_INTERVAL_S);
}

bool weather_is_bad(WeatherCondition condition) {
  return condition == WEATHER_RAIN || condition == WEATHER_SNOW || condition == WEATHER_THUNDER;
}

static int round_tenths(int32_t tenths) {
  return (int)((tenths + (tenths >= 0 ? 5 : -5)) / 10);
}

int weather_temperature(const WeatherReading *w, uint8_t units) {
  if (units == UNITS_FAHRENHEIT) {
    return round_tenths((int32_t)w->temp_c10 * 9 / 5 + 320);
  }
  return round_tenths(w->temp_c10);
}

// ---------------------------------------------------------------------------
// Icons, built from circles and lines so they scale with the face.

static int16_t part(int16_t half, int percent) {
  return (int16_t)(half * percent / 100);
}

static void draw_sun(GContext *ctx, GPoint c, int16_t half, GColor color) {
  graphics_context_set_fill_color(ctx, color);
  graphics_fill_circle(ctx, c, part(half, 42));
  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, half >= 10 ? 2 : 1);
  for (int i = 0; i < 8; i++) {
    int32_t angle = TRIG_MAX_ANGLE * i / 8;
    int32_t dx = sin_lookup(angle), dy = -cos_lookup(angle);
    int32_t r1 = part(half, 64), r2 = part(half, 94);
    graphics_draw_line(ctx,
                       GPoint(c.x + dx * r1 / TRIG_MAX_RATIO, c.y + dy * r1 / TRIG_MAX_RATIO),
                       GPoint(c.x + dx * r2 / TRIG_MAX_RATIO, c.y + dy * r2 / TRIG_MAX_RATIO));
  }
}

// A crescent: a disc with a bite taken out of its upper right.
static void draw_moon(GContext *ctx, GPoint c, int16_t half, GColor color, GColor bg) {
  graphics_context_set_fill_color(ctx, color);
  graphics_fill_circle(ctx, c, part(half, 70));
  graphics_context_set_fill_color(ctx, bg);
  graphics_fill_circle(ctx, GPoint(c.x + part(half, 38), c.y - part(half, 28)), part(half, 58));
}

// A flat-bottomed cloud, symmetric about `c` so it centers cleanly; `grow`
// enlarges it by that many pixels all round so it can be drawn first in the
// background color as a separating outline.
static void fill_cloud(GContext *ctx, GPoint c, int16_t half, int16_t grow, GColor color) {
  graphics_context_set_fill_color(ctx, color);
  // Left puff, big middle puff, right puff; outer edges at -82% and +82%.
  graphics_fill_circle(ctx, GPoint(c.x - part(half, 44), c.y + part(half, 10)),
                       part(half, 38) + grow);
  graphics_fill_circle(ctx, GPoint(c.x + part(half, 4), c.y - part(half, 16)),
                       part(half, 52) + grow);
  graphics_fill_circle(ctx, GPoint(c.x + part(half, 48), c.y + part(half, 14)),
                       part(half, 34) + grow);
  int16_t top = c.y + part(half, 10);
  graphics_fill_rect(ctx,
                     GRect(c.x - part(half, 44) - grow, top - grow,
                           part(half, 92) + 2 * grow, part(half, 38) + 2 * grow),
                     0, GCornerNone);
}

static void draw_cloud(GContext *ctx, GPoint c, int16_t half, GColor color, GColor bg) {
  fill_cloud(ctx, c, half, 2, bg);
  fill_cloud(ctx, c, half, 0, color);
}

// Rain, snow and thunder have their own clearly different shapes (a drop, a
// snowflake, a bolt) so they can be told apart even when small.

// A filled polygon; `shape` is in percent of `half` around `c`.
static void fill_shape(GContext *ctx, GPoint c, int16_t half, const GPoint *shape, int count,
                       GColor color) {
  GPoint points[8];
  for (int i = 0; i < count && i < 8; i++) {
    points[i] = GPoint(c.x + part(half, shape[i].x), c.y + part(half, shape[i].y));
  }
  GPath path = { .num_points = count, .points = points };
  graphics_context_set_fill_color(ctx, color);
  gpath_draw_filled(ctx, &path);
}

// A raindrop: round at the bottom, pointed at the top.
static void draw_rain(GContext *ctx, GPoint c, int16_t half, GColor color) {
  static const GPoint TIP[] = { { 0, -98 }, { 49, 3 }, { -49, 3 } };
  fill_shape(ctx, c, half, TIP, ARRAY_LENGTH(TIP), color);
  graphics_context_set_fill_color(ctx, color);
  graphics_fill_circle(ctx, GPoint(c.x, c.y + part(half, 27)), part(half, 55));
}

static GPoint toward(GPoint from, int32_t angle, int32_t dist) {
  return GPoint(from.x + (int16_t)(sin_lookup(angle) * dist / TRIG_MAX_RATIO),
                from.y - (int16_t)(cos_lookup(angle) * dist / TRIG_MAX_RATIO));
}

// A six-armed snowflake with a small V on each arm.
static void draw_snow(GContext *ctx, GPoint c, int16_t half, GColor color) {
  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, half >= 14 ? 3 : 2);
  for (int i = 0; i < 6; i++) {
    int32_t angle = TRIG_MAX_ANGLE * i / 6;
    graphics_draw_line(ctx, c, toward(c, angle, part(half, 92)));
    GPoint fork = toward(c, angle, part(half, 52));
    graphics_draw_line(ctx, fork, toward(fork, angle - TRIG_MAX_ANGLE / 8, part(half, 34)));
    graphics_draw_line(ctx, fork, toward(fork, angle + TRIG_MAX_ANGLE / 8, part(half, 34)));
  }
}

// A lightning bolt.
static void draw_thunder(GContext *ctx, GPoint c, int16_t half, GColor color) {
  // Flat ends and broad steps: thin tips fade out when filled this small.
  static const GPoint BOLT[] = {
    { -16, -100 }, { 44, -100 }, { 14, -18 }, { 50, -18 },
    { -12, 100 }, { -24, 100 }, { -6, 10 }, { -46, 10 },
  };
  fill_shape(ctx, c, half, BOLT, ARRAY_LENGTH(BOLT), color);
}

static void draw_fog(GContext *ctx, GPoint c, int16_t half, GColor color) {
  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, half >= 10 ? 3 : 2);
  const int widths[] = { 80, 60, 80 };
  for (int i = 0; i < 3; i++) {
    int16_t y = c.y + (i - 1) * part(half, 50);
    int16_t w = part(half, widths[i]);
    int16_t shift = (i == 1) ? part(half, 15) : 0;
    graphics_draw_line(ctx, GPoint(c.x - w + shift, y), GPoint(c.x + w + shift, y));
  }
}

static GPoint offset(GPoint c, int16_t half, int dx, int dy) {
  return GPoint(c.x + part(half, dx), c.y + part(half, dy));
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
      draw_sun(ctx, offset(center, half, -10, -2), part(half, 85), color);
      draw_cloud(ctx, offset(center, half, 33, 47), part(half, 82), color, bg);
      break;
    case WEATHER_PARTLY_NIGHT:
      draw_moon(ctx, offset(center, half, -19, -12), part(half, 90), color, bg);
      draw_cloud(ctx, offset(center, half, 24, 38), part(half, 82), color, bg);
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
  return condition < WEATHER_CONDITION_COUNT ? part(half, WIDTH[condition]) : 0;
}
