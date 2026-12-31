#pragma once

#include <pebble.h>

// Small icons drawn from circles, lines and polygons so they scale with the
// face. Each one's ink is centered on `center`; `half` is half its nominal size.
// Also the geometry they share with the face.

// `percent` of `half`.
static inline int16_t icon_part(int16_t half, int percent) {
  return (int16_t)(half * percent / 100);
}

#define ICON_SHAPE_MAX_POINTS 16

// A filled polygon of up to ICON_SHAPE_MAX_POINTS points, given in percent of
// `half` around `c`.
void icon_fill_shape(GContext *ctx, GPoint c, int16_t half, const GPoint *shape, int count,
                     GColor color);

// The point `dist` pixels from `from` in direction `angle` (0 = up, clockwise);
// a negative `dist` goes the opposite way.
GPoint point_toward(GPoint from, int32_t angle, int32_t dist);

// Icons drawn in `color` on a background of `bg`; the background color cuts
// shapes out of an icon. Each of the icons below is an IconDrawer.
typedef void (*IconDrawer)(GContext *ctx, GPoint center, int16_t half, GColor color, GColor bg);

// Two shoe prints, for steps.
void icon_draw_steps(GContext *ctx, GPoint center, int16_t half, GColor color, GColor bg);

// A heart, for heart rate.
void icon_draw_heart(GContext *ctx, GPoint center, int16_t half, GColor color, GColor bg);

// Two Zs, the smaller one up and to the right, for a nap; and two bars, for a
// paused one.
void icon_draw_nap(GContext *ctx, GPoint center, int16_t half, GColor color, GColor bg);
void icon_draw_pause(GContext *ctx, GPoint center, int16_t half, GColor color, GColor bg);

// The Bluetooth symbol crossed out, for a lost connection to the phone.
void icon_draw_bluetooth_off(GContext *ctx, GPoint center, int16_t half, GColor color,
                             GColor bg);
