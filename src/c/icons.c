#include "icons.h"

void icon_fill_shape(GContext *ctx, GPoint c, int16_t half, const GPoint *shape, int count,
                     GColor color) {
  GPoint points[ICON_SHAPE_MAX_POINTS];
  if (count > ICON_SHAPE_MAX_POINTS) {
    count = ICON_SHAPE_MAX_POINTS;
  }
  for (int i = 0; i < count; i++) {
    points[i] = GPoint(c.x + icon_part(half, shape[i].x), c.y + icon_part(half, shape[i].y));
  }
  GPath path = { .num_points = count, .points = points };
  graphics_context_set_fill_color(ctx, color);
  gpath_draw_filled(ctx, &path);
}

GPoint point_toward(GPoint from, int32_t angle, int32_t dist) {
  return GPoint(from.x + (int16_t)(sin_lookup(angle) * dist / TRIG_MAX_RATIO),
                from.y - (int16_t)(cos_lookup(angle) * dist / TRIG_MAX_RATIO));
}

// Two shoe prints, the left a step behind the right, each turned out a little.
void icon_draw_steps(GContext *ctx, GPoint center, int16_t half, GColor color, GColor bg) {
  static const GPoint LEFT[] = {
    { -37, -51 }, { -52, -44 }, { -59, -26 }, { -57, -4 }, { -48, 16 }, { -40, 35 },
    { -39, 55 }, { -32, 70 }, { -21, 75 }, { -10, 69 }, { -7, 52 }, { -10, 32 },
    { -12, 14 }, { -10, -11 }, { -16, -36 }, { -27, -48 },
  };
  static const GPoint RIGHT[] = {
    { 37, -75 }, { 52, -68 }, { 59, -50 }, { 57, -28 }, { 48, -8 }, { 40, 11 },
    { 39, 31 }, { 32, 46 }, { 21, 51 }, { 10, 45 }, { 7, 28 }, { 10, 8 },
    { 12, -10 }, { 10, -35 }, { 16, -60 }, { 27, -72 },
  };
  icon_fill_shape(ctx, center, half, LEFT, ARRAY_LENGTH(LEFT), color);
  icon_fill_shape(ctx, center, half, RIGHT, ARRAY_LENGTH(RIGHT), color);
}

void icon_draw_heart(GContext *ctx, GPoint center, int16_t half, GColor color, GColor bg) {
  graphics_context_set_fill_color(ctx, color);
  int16_t r = icon_part(half, 30), dx = icon_part(half, 26), y = center.y - icon_part(half, 27);
  graphics_fill_circle(ctx, GPoint(center.x - dx, y), r);
  graphics_fill_circle(ctx, GPoint(center.x + dx, y), r);
  static const GPoint POINT[] = { { -55, -20 }, { 0, -32 }, { 55, -20 }, { 0, 57 } };
  icon_fill_shape(ctx, center, half, POINT, ARRAY_LENGTH(POINT), color);
}

// A Z `w` by `h` with its top left corner at (`x`, `y`), in lines `line_w` thick.
static void draw_z(GContext *ctx, int16_t x, int16_t y, int16_t w, int16_t h, int16_t line_w) {
  graphics_context_set_stroke_width(ctx, line_w);
  graphics_draw_line(ctx, GPoint(x, y), GPoint(x + w, y));
  graphics_draw_line(ctx, GPoint(x + w, y), GPoint(x, y + h));
  graphics_draw_line(ctx, GPoint(x, y + h), GPoint(x + w, y + h));
}

void icon_draw_nap(GContext *ctx, GPoint center, int16_t half, GColor color, GColor bg) {
  graphics_context_set_stroke_color(ctx, color);
  draw_z(ctx, center.x - icon_part(half, 70), center.y - icon_part(half, 25),
         icon_part(half, 75), icon_part(half, 90), 3);
  draw_z(ctx, center.x + icon_part(half, 30), center.y - icon_part(half, 75),
         icon_part(half, 45), icon_part(half, 50), 2);
}

void icon_draw_pause(GContext *ctx, GPoint center, int16_t half, GColor color, GColor bg) {
  int16_t w = icon_part(half, 36), h = icon_part(half, 120), gap = icon_part(half, 18);
  graphics_context_set_fill_color(ctx, color);
  graphics_fill_rect(ctx, GRect(center.x - gap - w, center.y - h / 2, w, h), 1, GCornersAll);
  graphics_fill_rect(ctx, GRect(center.x + gap, center.y - h / 2, w, h), 1, GCornersAll);
}

void icon_draw_bluetooth_off(GContext *ctx, GPoint center, int16_t half, GColor color,
                             GColor bg) {
  int16_t line_w = half >= 14 ? 2 : 1;
  int16_t h = icon_part(half, 90), w = icon_part(half, 50);
  GPoint top = GPoint(center.x, center.y - h), bottom = GPoint(center.x, center.y + h);
  GPoint upper_tip = GPoint(center.x + w, center.y - h / 2);
  GPoint lower_tip = GPoint(center.x + w, center.y + h / 2);
  // The Bluetooth rune: a stem with two arrowheads on the right whose tails
  // cross to the left.
  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, line_w);
  graphics_draw_line(ctx, top, bottom);
  graphics_draw_line(ctx, top, upper_tip);
  graphics_draw_line(ctx, upper_tip, GPoint(center.x - w, center.y + h / 2));
  graphics_draw_line(ctx, bottom, lower_tip);
  graphics_draw_line(ctx, lower_tip, GPoint(center.x - w, center.y - h / 2));
  // A line through it, set off from the rune by a gap.
  int16_t reach = icon_part(half, 85);
  GPoint from = GPoint(center.x - reach, center.y - reach);
  GPoint to = GPoint(center.x + reach, center.y + reach);
  graphics_context_set_stroke_color(ctx, bg);
  graphics_context_set_stroke_width(ctx, line_w + 2);
  graphics_draw_line(ctx, from, to);
  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, line_w);
  graphics_draw_line(ctx, from, to);
}
