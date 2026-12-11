#include "app_complications.h"

#include <string.h>

// Persist keys 10 to 18: three per item (its text and icon size, then the two
// halves of its pixels, since one key holds at most 256 bytes).
#define PERSIST_BASE 10
#define ICON_MAX 32                              // pixels, each way
#define ICON_BYTES (ICON_MAX / 2 * ICON_MAX)     // 4 bits a pixel
#define PALETTE_SIZE 16

typedef struct {
  char text[24];
  char caption[32];
  uint8_t icon_w;                   // 0 = no icon
  uint8_t icon_h;
  uint8_t palette[PALETTE_SIZE];    // the phone's GColor8 for each palette index
} ItemInfo;

_Static_assert(sizeof(ItemInfo) <= PERSIST_DATA_MAX_LENGTH, "an item must fit a persist key");
_Static_assert(ICON_BYTES <= 2 * PERSIST_DATA_MAX_LENGTH, "an icon must fit two persist keys");

static ItemInfo s_items[APP_ITEM_COUNT];
// Palette indexes, 4 bits a pixel, rows padded to whole bytes, even x in the
// high nibble: as the plugin API sends them.
static uint8_t s_pixels[APP_ITEM_COUNT][ICON_BYTES];

static int icon_bytes(const ItemInfo *item) {
  return (item->icon_w + 1) / 2 * item->icon_h;
}

// Stores the item, and its pixels too if `with_icon` (they change less often).
static void save(int index, bool with_icon) {
  uint32_t key = PERSIST_BASE + 3 * index;
  persist_write_data(key, &s_items[index], sizeof(ItemInfo));
  if (!with_icon) {
    return;
  }
  int bytes = icon_bytes(&s_items[index]);
  int first = bytes < PERSIST_DATA_MAX_LENGTH ? bytes : PERSIST_DATA_MAX_LENGTH;
  if (first > 0) {
    persist_write_data(key + 1, s_pixels[index], first);
  }
  if (bytes > first) {
    persist_write_data(key + 2, s_pixels[index] + first, bytes - first);
  }
}

void app_items_load(void) {
  for (int i = 0; i < APP_ITEM_COUNT; i++) {
    uint32_t key = PERSIST_BASE + 3 * i;
    ItemInfo *item = &s_items[i];
    *item = (ItemInfo){ 0 };
    if (persist_get_size(key) != (int)sizeof(ItemInfo)) {
      continue;
    }
    persist_read_data(key, item, sizeof(ItemInfo));
    item->text[sizeof(item->text) - 1] = '\0';
    item->caption[sizeof(item->caption) - 1] = '\0';
    int bytes = icon_bytes(item);
    int first = bytes < PERSIST_DATA_MAX_LENGTH ? bytes : PERSIST_DATA_MAX_LENGTH;
    if (item->icon_w > ICON_MAX || item->icon_h > ICON_MAX ||
        persist_get_size(key + 1) != first ||
        (bytes > first && persist_get_size(key + 2) != bytes - first)) {
      item->icon_w = item->icon_h = 0;
      continue;
    }
    persist_read_data(key + 1, s_pixels[i], first);
    if (bytes > first) {
      persist_read_data(key + 2, s_pixels[i] + first, bytes - first);
    }
  }
}

static void copy_text(DictionaryIterator *iter, uint32_t key, char *out, size_t size) {
  Tuple *t = dict_find(iter, key);
  snprintf(out, size, "%s", t && t->type == TUPLE_CSTRING ? t->value->cstring : "");
}

// Sets the item's icon from the message; no icon unless it is complete and fits.
static void receive_icon(DictionaryIterator *iter, int index) {
  ItemInfo *item = &s_items[index];
  item->icon_w = item->icon_h = 0;
  Tuple *w = dict_find(iter, MESSAGE_KEY_APP_ICON_W);
  Tuple *h = dict_find(iter, MESSAGE_KEY_APP_ICON_H);
  Tuple *palette = dict_find(iter, MESSAGE_KEY_APP_ICON_PALETTE);
  Tuple *pixels = dict_find(iter, MESSAGE_KEY_APP_ICON_PIXELS);
  if (!w || !h || !palette || !pixels) {
    return;
  }
  int width = w->value->int32, height = h->value->int32;
  if (width <= 0 || height <= 0 || width > ICON_MAX || height > ICON_MAX ||
      pixels->length < (width + 1) / 2 * height || palette->length > PALETTE_SIZE) {
    return;
  }
  memset(item->palette, 0, sizeof(item->palette));
  memcpy(item->palette, palette->value->data, palette->length);
  memcpy(s_pixels[index], pixels->value->data, (width + 1) / 2 * height);
  item->icon_w = width;
  item->icon_h = height;
}

bool app_items_receive(DictionaryIterator *iter) {
  Tuple *index_t = dict_find(iter, MESSAGE_KEY_APP_INDEX);
  if (!index_t) {
    return false;
  }
  int index = index_t->value->int32;
  if (index < 0 || index >= APP_ITEM_COUNT) {
    return false;
  }
  ItemInfo *item = &s_items[index];
  copy_text(iter, MESSAGE_KEY_APP_TEXT, item->text, sizeof(item->text));
  copy_text(iter, MESSAGE_KEY_APP_CAPTION, item->caption, sizeof(item->caption));
  // The phone leaves the icon out when it hasn't changed, to save sending it again.
  bool new_icon = !dict_find(iter, MESSAGE_KEY_APP_ICON_SAME);
  if (new_icon) {
    receive_icon(iter, index);
  }
  save(index, new_icon);
  return true;
}

const char *app_item_text(int index) {
  return index >= 0 && index < APP_ITEM_COUNT ? s_items[index].text : "";
}

const char *app_item_caption(int index) {
  return index >= 0 && index < APP_ITEM_COUNT ? s_items[index].caption : "";
}

GSize app_item_icon_size(int index) {
  if (index < 0 || index >= APP_ITEM_COUNT) {
    return GSizeZero;
  }
  return GSize(s_items[index].icon_w, s_items[index].icon_h);
}

// Icons are glyphs: whatever is opaque and not white is ink. White (a glyph
// knocked out of a disc) and transparent let the background show.
static bool is_ink(uint8_t gcolor8) {
  return (gcolor8 & 0xC0) && gcolor8 != GColorWhiteARGB8;
}

// Drawn a row at a time, a rectangle per run of ink, rather than as a bitmap:
// the black-and-white watches can't draw the plugin API's 4-bit bitmaps, and
// this recolors the glyph for free.
void app_item_draw_icon(GContext *ctx, int index, GPoint origin, GColor ink) {
  if (index < 0 || index >= APP_ITEM_COUNT || !s_items[index].icon_w) {
    return;
  }
  const ItemInfo *item = &s_items[index];
  bool ink_index[PALETTE_SIZE];
  for (int i = 0; i < PALETTE_SIZE; i++) {
    ink_index[i] = is_ink(item->palette[i]);
  }
  int stride = (item->icon_w + 1) / 2;
  graphics_context_set_fill_color(ctx, ink);
  for (int y = 0; y < item->icon_h; y++) {
    const uint8_t *row = s_pixels[index] + y * stride;
    int run_start = -1;
    for (int x = 0; x <= item->icon_w; x++) {
      bool on = false;
      if (x < item->icon_w) {
        uint8_t byte = row[x / 2];
        on = ink_index[x % 2 ? byte & 0x0F : byte >> 4];
      }
      if (on && run_start < 0) {
        run_start = x;
      } else if (!on && run_start >= 0) {
        graphics_fill_rect(ctx, GRect(origin.x + run_start, origin.y + y, x - run_start, 1), 0,
                           GCornerNone);
        run_start = -1;
      }
    }
  }
}
