# PTW1 store listing

Text and images for the Pebble appstore. The screenshots and icons are made from the watchface
itself: the screenshots in the emulator, the icons by `store/make_icons.py`.

## Name

PTW1

## Short description

A clean analog face with weather, the next rain, steps and heart rate.

## Description

PTW1 is a classic analog watchface for the Pebble Time 2 and Pebble Round 2: white hour ticks, a
hollow hour hand, a minute hand in your accent color and a thin red second hand with a
counterweight that grows out of the hub while the backlight is on. When the face opens, the hands
wind forward into the time.

Pick what goes at 3, 6, 9 and 12 o'clock:

- Date, in your watch's language
- Watch battery level
- Weather: condition icon and temperature, the same as in the watch's Weather app
- Today's high and low, alone or with the temperature
- Next rain or snow: when it starts ("25m", "5h", or the weekday), as the Weather app shows it:
  on its hourly dial for the next 11 hours, then in its forecast for the coming days, up to six
  days ahead
- Temperature with the next rain or snow, stacked or in a row
- Steps and heart rate from Pebble Health
- How long your baby's nap in the Napper app has lasted (unofficial: PTW1 is not made or supported
  by Napper, and a change on their side can break it)
- Readings from the Pebble app's complications: your phone's battery, your next calendar event,
  or anything an installed plugin offers

Small corner icons show Quiet Time, low battery and, if you want, a lost phone connection, with an
optional buzz when it drops.

Make it yours: Classic, Minimal or Bold look, optional minute ticks, 12 accent colors, dark or
light background, °C or °F, with optional pause hours for the weather. The face shrinks to fit
above Timeline Quick View.

The weather comes from the Pebble app, so it matches the watch's Weather app (it needs plugins, a
preview in the Pebble app's settings). You can choose MET Norway's instead, for your phone's
location or a city you choose, with weather radar for the next two hours in the Nordic countries.
MET Norway's weather data is from the Norwegian Meteorological Institute, CC BY 4.0.

## Release notes (1.0.0)

First release.

## Permissions and privacy

- **Location**: the Pebble app's weather is for its own weather locations and is read from the
  Pebble app on your phone; nothing is sent anywhere for it. If you choose MET Norway's weather
  instead, your location is sent only to MET Norway (api.met.no), rounded to about 1 km. Not used
  when no complication shows weather, or when you set a city, unless no place by that name is
  found. MET Norway keeps
  your phone's IP address and the coordinates in its access logs, stored in Oslo, Norway;
  see its privacy policy: https://www.met.no/en/About-us/privacy
- **Internet**: only if you choose MET Norway's weather or the nap timer. For the nap timer:
  api.napper.app, with your Napper sign-in, which is kept on your phone and sent nowhere else. For
  the weather: api.met.no (weather) and
  geocoding-api.open-meteo.com (looking up the city you type). The Pebble app's weather and
  readings need no internet from PTW1.
- **Pebble app readings**: what a Pebble app complication shows, such as your next calendar
  event, goes from the Pebble app to the watch and nowhere else. The Pebble app may ask before
  PTW1 reads it.
- **Health**: steps and heart rate, read on the watch and never sent anywhere. Only used if you
  pick the Steps or Heart rate complication.

No analytics, no other servers, and no account except your own Napper one if you use the nap timer.

## Links

- Source: https://github.com/felix-bohlin/ptw1
- Support: https://github.com/felix-bohlin/ptw1/issues

## Images

| File | What |
| --- | --- |
| `screenshots/emery_1.png` | Pebble Time 2, default settings: date, temperature over the next rain |
| `screenshots/emery_2.png` | Pebble Time 2 with minute ticks, steps, heart rate and the Quiet Time moon |
| `screenshots/emery_3.png` | Pebble Time 2, Bold look on a light background, orange accent |
| `screenshots/gabbro_1.png` | Pebble Round 2, default settings |
| `screenshots/gabbro_2.png` | Pebble Round 2 with minute ticks, weather, steps and the Quiet Time moon |
| `screenshots/gabbro_3.png` | Pebble Round 2, Bold look on a light background, orange accent |
| `icon_144.png`, `icon_80.png` | Large and small store icons |

The store reads the platform from the start of each screenshot's file name.

## Publishing

Sign in once, then build and publish. The new release stays hidden until you publish it on the
developer site (add `--is-published` to make it visible right away).

```bash
pebble login
```

```bash
pebble build
```

```bash
pebble publish --non-interactive --pbw build/ptw1.pbw \
  --description "A clean analog face with weather, the next rain, steps and heart rate." \
  --release-notes "First release." \
  --screenshots store/screenshots/*.png
```

Watchfaces take no category or icons in `pebble publish`; upload `icon_144.png` and `icon_80.png`
on the developer site if it asks for them. Paste the description above into the listing there.
