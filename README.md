# PTW1

An analog watchface for the **Pebble Time 2** and **Pebble Round 2**, built with the Pebble SDK 4.

- Tick marks around the edge, a hollow hour hand, an accent-colored minute hand and a hub ring.
- A thin red second hand that appears **only while the backlight is on** (any cause: button,
  wrist flick or touch) and disappears when the light goes off.
- Three optional complication slots at 3, 6 and 9 o'clock.
- Settings page in the Pebble phone app.
- Shrinks to fit above Timeline Quick View instead of being covered by it.

## Settings

| Setting | Options | Default |
| --- | --- | --- |
| Look | Classic, Minimal, Bold | Classic |
| Accent color | 12 colors from the Pebble palette | Picton Blue |
| Background | Dark, Light | Dark |
| 3 / 6 / 9 o'clock slot | Empty, Date, Battery warning | Date / Empty / Empty |
| Battery warning threshold | 5–50 % | 20 % |

- **Date** shows the weekday in the accent color and the day of the month below it, for example
  `WED 28`. The weekday follows the watch's language (for example `ONS 28` in Swedish), which
  needs that language pack installed on the watch.
- **Battery warning** shows a battery icon and percentage only when the charge is at or below the
  threshold. It turns red at 10 % or below.

## Platforms

| Platform | Watch | Status |
| --- | --- | --- |
| `emery` | Pebble Time 2 | Supported |
| `gabbro` | Pebble Round 2 | Supported |
| `flint` | Pebble 2 Duo | Builds and runs (black and white) |
| `basalt`, `chalk`, `diorite` | Original Pebble Time models, Pebble 2 | Build only; no second hand (their SDK has no backlight events) |

## Build

```bash
uv tool install pebble-tool
pebble sdk install latest
pebble build
```

The watchface is written to `build/ptw1.pbw`. Open it with the Pebble app on your phone to install
it on the watch.

To preview in the emulator:

```bash
pebble install --emulator emery
pebble emu-app-config --emulator emery
```

## Not yet included

- **Background following the watch's dark mode** and an **unread notifications** slot. PebbleOS has
  APIs for both, but they are not in a released SDK yet (4.44 is the latest).

## Layout of the code

- `src/c/main.c`: drawing, time, battery and backlight handling.
- `src/c/settings.c`, `src/c/settings.h`: settings struct, defaults, validation and storage.
- `src/pkjs/config.js`: the settings page (a self-contained `data:` URL).
- `src/pkjs/index.js`: opens the settings page and sends the result to the watch.
