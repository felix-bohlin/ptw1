# PTW1

An analog watchface for the **Pebble Time 2** and **Pebble Round 2**, built with the Pebble SDK 4.

- Tick marks around the edge, a hollow hour hand, an accent-colored minute hand and a hub ring.
- A thin red second hand that appears **only while the backlight is on** (any cause: button,
  wrist flick or touch) and disappears when the light goes off.
- Three optional complication slots at 3, 6 and 9 o'clock: date, battery warning or weather.
- Settings page in the Pebble phone app.
- Shrinks to fit above Timeline Quick View instead of being covered by it.

## Settings

| Setting | Options | Default |
| --- | --- | --- |
| Look | Classic, Minimal, Bold | Classic |
| Accent color | 12 colors from the Pebble palette | Picton Blue |
| Background | Dark, Light | Dark |
| 3 / 6 / 9 o'clock slot | Empty, Date, Battery warning, Weather | Date / Empty / Empty |
| Battery warning threshold | 5–50 % | 20 % |
| Weather units | °C, °F | °C |
| Weather city | Any city, or empty for the phone's location | Empty |
| Pause weather updates | Off, or a from/to hour range | Off |

- **Date** shows the weekday in the accent color and the day of the month below it, for example
  `WED 28`. The weekday follows the watch's language (for example `ONS 28` in Swedish), which
  needs that language pack installed on the watch.
- **Battery warning** shows a battery icon and percentage only when the charge is at or below the
  threshold. It turns red at 10 % or below.
- **Weather** shows a condition icon (clear, partly cloudy, cloudy, fog, rain, snow, thunder; day
  and night variants) and the current temperature. See below.

## Weather

- Data comes from [Open-Meteo](https://open-meteo.com/), which is free and needs no API key. The
  phone fetches it and sends it to the watch.
- The watch asks for a new reading every 30 minutes while the phone is connected. Nothing is
  fetched when no slot shows weather, or during the pause hours.
- If the last reading is more than 3 hours old, the slot shows `--` instead.
- Location: the phone's location, unless a city is set in settings. The city is looked up in the
  phone's language first (so `Göteborg` works on a Swedish phone), then in English. The settings
  page shows which place was found, or that none was.
- The app declares the `Location` permission and Internet access to `api.open-meteo.com` and
  `geocoding-api.open-meteo.com` in `usesPermissions`; the Pebble phone app refuses anything
  else.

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
- `src/c/weather.c`, `src/c/weather.h`: the stored reading, when to update, and the icons.
- `src/pkjs/index.js`: opens the settings page, sends settings and weather readings to the watch.
- `src/pkjs/weather.js`: location, city lookup and the Open-Meteo request.
