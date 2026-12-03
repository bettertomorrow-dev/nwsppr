# Renderer

The renderer takes the shared snapshot shape from the [server contract](SERVER_CONTRACT.md) and supports zero to four stops. It uses Playwright with pinned Chromium for the HTML screenshot, maps the pixels to black, white, yellow and red, rotates clockwise into 400 × 300 panel orientation, then packs four 2-bit pixels per byte, MSB first. From the repository root, install the dependencies and Chromium, then run tests or generate previews.

```sh
rtk proxy npm ci --prefix renderer
rtk proxy sh -c 'cd renderer && npx playwright install chromium'
rtk proxy npm test --prefix renderer
rtk proxy npm --prefix renderer run render:demo
```

The demo fixture uses synthetic departures for the verified stop names Kaapelitehdas and Salmisaari. The demo label appears only when `snapshot.demo === true`. `render(snapshot, {pngPath, framePath})` writes the PNG and 30,000-byte device frame and returns both buffers.

Optional `signal` and absolute Unix-millisecond `deadline` cancel rendering; the default deadline is 30 seconds. Cancellation waits for browser cleanup before returning.

The table markup and CSS are in `template.html` using Mustache; `template.js` prepares its data; the supplied header icons are in `icons/`. All departure rows share one colgroup. Departure columns have 8px left padding between adjacent cells. Time, route and minute columns size automatically to their widest visible content; the direction column takes the remaining width. Table layout is auto, with intrinsic width constrained on long headings and directions so they truncate instead of stretching the 290px table. Time, route and direction align right; countdown, stop name and notes align left. Digits use Inter with `font-variant-numeric: tabular-nums` for equal-width numerals. One to three stops show three rows each; four stops show two each, with dashes for missing departures. A manual displayLabel takes precedence over the common nextStop, then code is the fallback. Long names, labels and directions use ellipsis. The header uses Helsinki time/date, with time on the left and battery on the right. Countdown is floored against fetchedAt; zero is NOW. NOW through 3m is red, 4–6m yellow, 7–60m has no background. Departures more than one hour away show a neutral `1h` badge. The row still shows the scheduled time. No countdown is invented if timestamps are absent.

Battery segment states, from full to empty:

| Percent | Segments |
| --- | --- |
| 95–100 | 4 black |
| 90–94 | 3 black + 1 yellow |
| 69–89 | 3 black |
| 64–68 | 2 black + 1 yellow |
| 42–63 | 2 black |
| 37–41 | 1 black + 1 yellow |
| 16–36 | 1 black |
| 11–15 | 1 yellow |
| 0–10 | 1 red |

Unknown/invalid battery shows an empty outline and ?. Old telemetry retains its age note. This visual widget does not enable device-side low-battery warnings or calibrate the voltage-derived estimate. Chromium LCD text antialiasing is disabled so four-color conversion does not turn subpixel text fringes into coloured pixels.

`npm run render:demo` writes synthetic three-stop and four-stop examples under `renderer/` as PNG, HTML and packed frames. It also writes a text preview for the three-stop example. Generate these local previews with the command below. Git and Docker ignore the output files.

Body text uses bundled Inter Variable 4.1 from the [official release](https://github.com/rsms/inter/releases/tag/v4.1), embedded as WOFF2 with its license in `fonts/Inter-LICENSE.txt`. Numeric text uses the same Inter face with tabular numerals. The header/table separator uses a 1px dotted border. InterVariable.woff2 SHA256: `693b77d4f32ee9b8bfc995589b5fad5e99adf2832738661f5402f9978429a8e3`.

Numeric fields use Inter with `font-variant-numeric: tabular-nums` and `text-rendering: geometricPrecision`. The latter avoids per-glyph pixel rounding in Chromium so all ten digits retain equal advances. Browser checks measure every digit and verify Inter is loaded.

## Editing the design

Edit `template.html` to change layout, styles and visible labels. Mustache uses `{{name}}` for escaped text, `{{#stops}}...{{/stops}}` for a stop loop and `{{#departures}}...{{/departures}}` for its rows. Inverted sections such as `{{^stops}}` handle empty data. `template.js` prepares bounded text, formatted times, battery SVG and badge states; it contains no page markup.

Only trusted local SVG and font assets use triple braces. Keep all provider/user text in ordinary double-brace tags so it remains escaped. The pinned `mustache` dependency has no runtime dependencies and needs no build step.

To inspect the device screens, run the gallery from the repository root.

```sh
rtk proxy npm --prefix renderer run render:screens
```

Open `build/screen-gallery/index.html`. The catalog compiles the firmware's
local screen drawing functions on the host. Timetable images use the server
renderer. The gallery and exported PNGs use synthetic data.

Generate timetable preview files after editing:

```sh
rtk proxy npm --prefix renderer run render:demo
```

For automatic regeneration while editing, run:

```sh
rtk proxy npm --prefix renderer run render:watch
```

This renders once, then reruns `cli.js` whenever `template.html`, `template.js`, `index.js`, `cli.js`, or an icon/font changes. Each run starts a fresh process, so cached templates and assets are reloaded. Generated HTML, PNG, frame and text previews are not watched. Template errors appear in the terminal; saving a fix triggers another render. Stop with Ctrl+C. The small `watch.js` script uses Node standard-library directory watchers, handles atomic editor saves, and queues changes during an active render. It adds no dependency.

Open a generated HTML preview in the browser and refresh the tab after regeneration. Watch mode updates the files; it does not add browser live reload.

Open `renderer/demo-preview.html` or `renderer/four-stops-preview.html` for filled HTML examples, or their PNG files to inspect exact panel colours. The template source itself contains placeholders, so use the generated examples for preview. The running service reads the template at startup. Restart a locally running server after edits. For Compose, rebuild and recreate the service from the repository root with `rtk proxy docker compose -p nwsppr up -d --build`.
