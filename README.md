# PTW1

An analog watchface for the **Pebble Time 2** and **Pebble Round 2**, built with the Pebble SDK 4.

- Tick marks around the edge (optionally with small minute ticks between them), a hollow hour
  hand, an accent-colored minute hand and a hub ring.
  Both hands start as a thin stem from the hub, and the minute hand reaches almost to the ticks.
  Each hand has a thin gap around it, so where it crosses a tick, the text or the other hand it
  stands clear instead of running into it.
- A thin red second hand with a round counterweight and a red cap over the hub. It appears
  **only while the backlight is on** (any cause: button, wrist flick or touch), growing out of
  the hub, and draws back in when the light goes off.
- When the face opens, the hands wind forward an hour into the time, slowing as they arrive.
- Optional **second hand on flick**: a flick of the wrist shows the second hand for 5 seconds
  even when the backlight stays off, as in daylight. Off by default.
- Four optional complication slots at 3, 6, 9 and 12 o'clock: date, watch battery, weather,
  temperature, the next rain or snow, today's high and low, steps, heart rate, how long the
  baby's nap in [Napper](https://napper.app) has lasted, or readings you pick in the Pebble app. The weather is the same as in the watch's Weather app, or MET Norway's if you
  prefer. Values (the date, temperatures, numbers) are bold, so they hold their own next to the
  hands; small gray secondary text is regular.
- Small corner icons: a moon during Quiet Time (top left), a battery when it runs low (top right)
  and a crossed-out Bluetooth symbol when the phone is disconnected (bottom left, off by
  default), with an optional buzz on disconnect.
- Settings page in the Pebble phone app.
- Shrinks to fit above Timeline Quick View instead of being covered by it.

## Settings

| Setting | Options | Default |
| --- | --- | --- |
| Look | Classic, Minimal, Bold | Classic |
| Minute ticks | Yes, No | No |
| Second hand on flick | Yes, No | No |
| Accent color | 12 colors from the Pebble palette | Picton Blue |
| Background | Dark, Light | Dark |
| 3 / 6 / 9 / 12 o'clock slot | Empty; Date and watch: Date, Watch battery; Weather: Weather, Weather + high/low, Temperature, High/low today, Temp + high/low (stacked), Temp + high/low (in a row), Next rain or snow, Temp + next rain/snow (stacked), Temp + next rain/snow (in a row); Health: Steps, Heart rate; Baby: Nap timer (Napper); Pebble app: Pebble app complication | Date / Temp + next rain/snow (stacked) / Empty / Empty |
| Quiet Time icon | Yes, No | Yes |
| Low battery icon | Yes, No | Yes |
| Low battery at or below | 5–50 % | 20 % |
| Phone disconnected icon | Yes, No | No |
| Buzz on disconnect | Yes, No | No |
| Weather units | °C, °F | °C |
| Weather from | Pebble app, MET Norway | Pebble app |
| Weather city (MET Norway) | Any city, or empty for the phone's location | Empty |
| Pause weather updates | Off, or a from/to hour range | Off |

- On the light background, the accent colors paler than the default (Yellow, Cyan, Mint Green,
  Green, Chrome Yellow and Light Gray) are drawn a third of the way toward black, so the minute
  hand, weekday, icons and forecast stay readable on white. The others are drawn as they are.
- **Date** shows the weekday in the accent color and the day of the month below it, for example
  `WED 28`. The weekday follows the watch's language (for example `ONS 28` in Swedish), which
  needs that language pack installed on the watch.
- **Watch battery** shows a battery icon and the percentage, in the accent color, red at 10 % or below.
- **High/low today** shows today's highest temperature beside an up arrow, over the lowest
  beside a down arrow.
- **Weather + high/low** is the weather slot with today's high and low in a small,
  gray line under it, for example `14° / 7°`.
- **Temp + high/low (stacked)** shows the temperature with today's high and low under it in a
  small gray line (`14° / 7°`). **Temp + high/low (in a row)** puts the high over the low, small
  and gray, beside the temperature. Both show the temperature alone until today's high and low are known.
- **Steps** shows a shoe-print icon over today's step count from Pebble Health.
- **Heart rate** shows a heart over the latest heart rate from Pebble Health. It stays empty when
  there is no reading from the last 15 minutes, for example when the watch is off the wrist or has
  no heart rate sensor.

### Corner icons

They are small and drawn in gray (light gray on the dark background, dark gray on the light
one), so they stay in the background next to the complications but are readable with every
accent color. The low battery icon turns red at 10 % or below. On the round
watch the corners are at half past ten, half past one and half past seven. With minute ticks on,
the icons move in to clear them.

- **Quiet Time**: a crescent moon in the top left while Quiet Time is on.
- **Low battery**: a small battery in the top right while the charge is at or below the threshold
  and the watch isn't charging. Red at 10 % or below.
- **Phone disconnected**: a crossed-out Bluetooth symbol in the bottom left while the watch has no
  connection to the Pebble app on the phone. **Buzz on disconnect** gives a double buzz when the
  connection drops, except during Quiet Time. Both are off by default.
- **Weather** shows a condition icon (clear, partly cloudy, cloudy, fog, rain, snow, thunder; day
  and night variants) over the current temperature. See below.
- **Temperature** shows just the current temperature.
- **Next rain or snow** shows when the next rain, snow or thunder starts, with its icon: minutes
  ahead to the nearest five (`25m`) within the hour, then hours (`5h`), or the weekday (`FRI`, in
  the watch's language) when it is a day or more away. Only the icon while it is happening, and
  nothing when none is forecast by the end of the sixth day after today, so the weekday shown is
  never today's. Fog and clouds don't count; sleet counts as rain.
  Which forecasts count depends on where the weather comes from; see [Weather](#weather).
- **Temp + next rain/snow (stacked)** and **(in a row)** show the temperature and the forecast
  stacked or on one line.
  With nothing forecast, the temperature is shown alone.

### Nap timer (Napper)

Shows how long the nap running in the [Napper](https://napper.app) app has lasted, as `0:42` under
two Zs. A paused nap shows a pause sign and stands still, and pauses don't count toward the time.
The slot is empty when no nap is running.

- **Sign in** on the settings page, under Napper: enter your Napper email address and press **Send
  code**. The page closes. When the email comes, open the page again and enter the code. Until
  then the slot says `Sign in`. With several babies in the account, pick one there.
- The watch asks the phone to check Napper every 2 minutes, every 10 during Quiet Time, and when
  the second hand comes on if the last check is over 30 seconds old. So a nap you start or stop shows after a
  short delay, but the time is right, since it counts from the start Napper has.
- If Napper hasn't been reached for 10 minutes, the nap may have ended without the watch knowing:
  the time goes on but turns gray. After 4 hours the slot goes empty. The settings page says what
  is wrong.
- **Napper has no public interface.** This uses the private one of its own app, as described by
  the unofficial [home-assistant-napper](https://github.com/g-nogueira/home-assistant-napper) and
  [napper-ha](https://github.com/eduardobittencourt/napper-ha). An update of theirs can break it,
  and their terms may not allow it. PTW1 only reads from it, never adds or changes a log.
- The sign-in stays in the Pebble app's storage on the phone and is sent only to `api.napper.app`.
  Sign out on the settings page to remove it.

### Pebble app complication

The Pebble app keeps one list of the readings you want watchfaces to show, under
**Complications**: the weather, your phone's battery, your next calendar event, and anything else
an installed plugin offers. A slot set to **Pebble app complication** shows a reading from that list:
the first such slot (clockwise from 3 o'clock) the first reading, the next slot the second, and
so on. Readings the watch can't show (one that is only a time stamp, say, or from a plugin that
isn't installed) are skipped.

- Each shows its icon in the accent color if it has one, or else its value, over a small gray
  caption saying what it is: `18°` over `Palo Alto`, `87%` over `Phone`, `14:30` over the
  event's name. Long text is cut short with an ellipsis.
- The readings come from the Pebble app's **plugins**, a preview that is off until you turn it on
  in the Pebble app's settings. Until then, or with a Pebble app that has no plugins, the first
  such slot shows `--` over `Plugins off`.
- The Pebble app may ask before PTW1 reads things like your calendar, because PTW1 can go online
  (for the weather). A reading you don't allow shows `--` over `No permission`.
- The last readings are kept on the watch, so they show straight away when the face starts.

## Weather

The phone gets the weather and sends it to the watch. **Weather from** picks where it gets it.

### From the Pebble app (the default)

- The same weather, for the same place, as the watch's own Weather app. The Pebble app fetches
  that for the watch (from its weather service, or from the weather plugin chosen in its
  settings) and shares it with watchfaces through its plugin API, as `weather/location`. PTW1
  reads it from the Pebble app's built-in weather plugin, which serves exactly what the Weather
  app shows and fetches nothing of its own, so PTW1 makes no weather requests of its own either.
- The place is the first of the Pebble app's weather locations, the one the Weather app opens on.
- The temperature, condition, and today's high and low are the Weather app's. They arrive in the
  unit the Pebble app is set to and are converted to PTW1's. Between the sunset and sunrise the
  Pebble app gives, clear and partly cloudy skies get their night icons.
- **Next rain or snow** follows the Weather app, which shows the current condition, an hourly
  dial with this hour and the next 11, and a forecast for each day from tomorrow on. It is rain
  or snow now if the current condition is rain or snow; otherwise the first rainy or snowy hour
  in the next 11 hours, as on the dial; otherwise the first day from tomorrow, up to the sixth
  day after today, forecast rain or snow. Past the dial the day's forecast decides: a snowy hour on a day
  forecast partly cloudy doesn't count. The hourly forecast (today and tomorrow) then only says
  when the rain or snow starts that day, from its first rainy or snowy hour; without one, noon.
  The Pebble app's conditions have no thunder or fog.
- The settings page shows what the Pebble app last said: the condition and temperature, the
  coming days' forecasts and the next rain or snow the watch got from them.
- The phone passes the weather on whenever the Pebble app's changes, as well as when the watch
  asks.
- The Pebble app doesn't say when it fetched its weather, so PTW1 shows it however old it is, as
  the Weather app does. The 3-hour limit (see [Either way](#either-way)) counts from when the
  phone last passed it on.
- It needs the Pebble app's **plugins**, a preview that is off until you turn it on in the
  Pebble app's settings. Until then, or if the Pebble app has no weather locations, doesn't let
  PTW1 read them or doesn't answer within 20 seconds, the weather slots stay empty, so the watch
  never shows weather that differs from the Weather app's. The settings page says why. (MET
  Norway's weather is shown only if you choose it.)

### From MET Norway

- Weather data from [MET Norway](https://api.met.no/) (the Norwegian Meteorological Institute),
  under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). It is free and needs no API
  key.
  - [Locationforecast](https://api.met.no/weatherapi/locationforecast/2.0/documentation)
    (`complete`): hourly for about two days, then every 6 hours. It gives the temperature, the
    condition and the next rain, snow or thunder up to six days ahead. In the Nordic region it also
    gives the chance of precipitation, and an hour or 6-hour period counts only at a 50% chance
    or more.
  - [Nowcast](https://api.met.no/weatherapi/nowcast/2.0/documentation): weather radar in 5-minute
    steps for the next two hours, from radars in Norway, Sweden and Finland. Where it covers, it
    decides whether it is raining or snowing now and when it starts within those two hours, so
    a forecast model's rain or snow that the radar doesn't see is not shown. Precipitation counts
    from the first step where it averages at least 0.2 mm/h over 15 minutes, so a trace that
    barely wets the ground doesn't, but a short heavy shower does. Rain, snow or
    thunder is taken from Nowcast's symbol, then the forecast's, then the temperature (at or
    below 0 °C is snow).
  - Requests send a `User-Agent` naming the app and this repository, as MET Norway's
    [terms](https://api.met.no/doc/TermsOfService) require. Coordinates are rounded to 2 decimals
    (about 1 km). MET Norway keeps the phone's IP address and the coordinates in its access logs
    ([privacy policy](https://www.met.no/en/About-us/privacy)).
  - The phone reuses a forecast until MET Norway's `Expires` time, and for at least 30 minutes in
    the Nordic countries or 3 hours elsewhere, as the terms ask. After that it asks with
    `If-Modified-Since`, and an unchanged forecast comes back as a short `304` instead of the
    whole forecast. Outside the Nordics the watch still asks every 30 minutes but gets the same
    forecast for 3 hours; the countdown to the next rain still runs on the watch.
  - A `203` reply means MET Norway is retiring that version of the service. The data is still
    used, and the phone app's log gets a warning.
- Today's high and low run from midnight to midnight. The phone keeps what it learns about the
  day: the latest forecast for the hours still to come, the forecast as it last stood for the
  hours already past, and the temperature at each reading. So on the first day after
  installing, the morning before the first reading is missing. After midnight the high and low
  are hidden until the first reading of the new day.
- Location: the phone's location, unless a city is set in settings. The city is looked up in the
  phone's language first (so `Göteborg` works on a Swedish phone), then in English. The settings
  page shows which place was found, or that none was; then the phone's location is used. If the
  lookup itself fails, for example with no network, there is no new reading that time rather
  than one for the phone's location, and the city is looked up again next time.
- City lookup uses [Open-Meteo's geocoding](https://open-meteo.com/en/docs/geocoding-api).

### Either way

- The watch asks for a new reading every 30 minutes while the phone is connected. Nothing is
  fetched when no slot shows weather, or during the pause hours, except when you save the
  settings. It counts down to the next bad
  weather on its own between readings.
- If the last reading is more than 3 hours old (or there is none yet), the weather slots are left
  empty. That includes the pause hours: with a pause longer than 3 hours they go empty until it
  ends.
- The app declares the `Location` permission and Internet access to `api.met.no`,
  `geocoding-api.open-meteo.com` and `api.napper.app` (for the nap timer) in `usesPermissions`; the Pebble phone app refuses anything
  else. The Pebble app's weather also needs `Location`. The app declares `Health` too, for the
  steps and heart rate complications.

## Platforms

| Platform | Watch | Status |
| --- | --- | --- |
| `emery` | Pebble Time 2 | Supported |
| `gabbro` | Pebble Round 2 | Supported |
| `flint` | Pebble 2 Duo | Builds and runs (black and white) |
| `basalt`, `chalk`, `diorite` | Original Pebble Time models, Pebble 2 | Build only; the second hand shows only with **second hand on flick** (their SDK has no backlight events) |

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

## Tests

The phone-side logic has tests, run with Node 18 or later (nothing to install):

```bash
node --test test/*.test.js
```

They feed `src/pkjs/weather.js` recorded MET Norway responses (`test/fixtures/`, from 11 December
2026) and made-up ones: radar rain and traces, chances of precipitation, places outside the
Nordics, caching, `If-Modified-Since` and the `203` and `429` replies. `src/pkjs/complications.js`
and `src/pkjs/app_weather.js` are tested against a fake of the Pebble app's plugin API, and so is
how `src/pkjs/index.js` sends the watch the Pebble app's weather, or word that there is none.
`test/napper.test.js` tests `src/pkjs/napper.js` against a fake Napper made from the unofficial
clients' descriptions, not recorded from the real one.
`test/sync.test.js` checks that the numbers the watch and the phone send each other (slot kinds,
which of them show weather, weather conditions, nap states) mean the same in `src/c` and `src/pkjs`.

The emulator's phone side has the plugin API too, with sample readings (Palo Alto's weather, a
phone at 87 %, a "Design review" event). To try other readings, point `PYPKJS_PLUGIN_FIXTURES` at a
JSON file of `"<category>/<item>": [instances]` before the emulator starts.

## Not yet included

- **Background following the watch's dark mode** and an **unread notifications** slot. PebbleOS has
  APIs for both, but they are not in a released SDK yet (4.44 is the latest).

## Store listing

`store/` holds the appstore text (`listing.md`), screenshots for both watches, the store icons and
`make_icons.py`, which draws the icons and the watch's menu icon. `listing.md` ends with the
commands to publish.

## Layout of the code

- `src/c/main.c`: drawing, time, battery, backlight, connection and health handling.
- `src/c/settings.c`, `src/c/settings.h`: settings struct, defaults, validation and storage.
- `src/pkjs/config.js`: the settings page (a self-contained `data:` URL).
- `src/c/weather.c`, `src/c/weather.h`: the stored reading, receiving it from the phone, when to
  ask for a new one, and the weather icons.
- `src/c/icons.c`, `src/c/icons.h`: the steps, heart and disconnected icons, and the shape and
  direction helpers the face uses too.
- `src/c/app_complications.c`, `src/c/app_complications.h`: the readings from the Pebble app,
  kept across restarts, and drawing their icons.
- `src/c/nap.c`, `src/c/nap.h`: the nap as last sent by the phone, how long it has lasted and when
  to ask again.
- `src/pkjs/napper.js`: signing in to Napper and reading the nap in progress.
- `src/pkjs/index.js`: opens the settings page, sends settings and weather readings to the watch.
- `src/pkjs/weather.js`: location, city lookup and the MET Norway requests.
- `src/pkjs/common.js`: what the phone-side files share: the weather conditions, how far ahead
  to look for rain or snow, local days and stored JSON.
- `src/pkjs/app_weather.js`: reads the Pebble app's weather through its plugin API.
- `src/pkjs/complications.js`: reads the Pebble app's Complications list through its plugin API
  and sends the readings to the watch.
- `test/weather.test.js`: tests for `weather.js`; `test/fixtures/`: recorded MET Norway responses.
- `test/complications.test.js`: tests for `complications.js`.
- `test/app_weather.test.js`: tests for `app_weather.js` and for choosing the weather source.
- `test/napper.test.js`: tests for `napper.js` and for signing in from the settings page.
- `test/sync.test.js`: checks the C enums against their copies in `src/pkjs`.
