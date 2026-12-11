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

GPoint icon_toward(GPoint from, int32_t angle, int32_t dist) {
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

void icon_draw_no_phone(GContext *ctx, GPoint center, int16_t half, GColor color, GColor bg) {
  // A phone: a solid body with its screen cut out, deeper at the bottom.
  int16_t w = icon_part(half, 40), h = icon_part(half, 66);
  GRect body = GRect(center.x - w, center.y - h, 2 * w + 1, 2 * h + 1);
  graphics_context_set_fill_color(ctx, color);
  graphics_fill_rect(ctx, body, half >= 10 ? 2 : 1, GCornersAll);
  int16_t side = icon_part(half, 15) > 1 ? icon_part(half, 15) : 1;
  graphics_context_set_fill_color(ctx, bg);
  graphics_fill_rect(ctx, grect_inset(body, GEdgeInsets(side, side, 2 * side, side)), 0,
                     GCornerNone);
  // A line through it, set off from the body by a gap.
  int16_t reach = icon_part(half, 75);
  int16_t line_w = half >= 10 ? 2 : 1;
  GPoint from = GPoint(center.x - reach, center.y - reach);
  GPoint to = GPoint(center.x + reach, center.y + reach);
  graphics_context_set_stroke_color(ctx, bg);
  graphics_context_set_stroke_width(ctx, line_w + 2 * side);
  graphics_draw_line(ctx, from, to);
  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, line_w);
  graphics_draw_line(ctx, from, to);
}
