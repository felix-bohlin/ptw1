#pragma once

#include <pebble.h>

// Readings from the Pebble app's Complications list (its plugin system), sent
// by the phone in the list's order: the first slot set to "Pebble app
// complication" shows item 0, the next item 1, and so on.

#define APP_ITEM_COUNT 3

// Loads the last readings, so they show before the phone sends new ones.
void app_items_load(void);

// Takes a reading from the phone, if the message has one. True if it changed.
bool app_items_receive(DictionaryIterator *iter);

// The reading's value ("87%", "14:00"); empty if none.
const char *app_item_text(int index);
// What it is ("Palo Alto", "battery level"); empty if none.
const char *app_item_caption(int index);
// The size of the reading's icon; GSizeZero if it has none.
GSize app_item_icon_size(int index);
// Draws the icon with its top left corner at `origin`, in `ink`, leaving the
// background showing elsewhere.
void app_item_draw_icon(GContext *ctx, int index, GPoint origin, GColor ink);
