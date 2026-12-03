# nwsppr

![NWSPPR, smart e-ink fridge magnet firmware in progress. A NOTE4C displays Helsinki departures. Send feature requests via Issues.](docs/assets/nwsppr-header.png)

## Now

A Helsinki public transport departures display for the four-color Zectrix
NOTE4C. The device fetches a timetable from your home server when you press
BOOT, refreshes its e-paper screen, then returns to deep sleep. A private
Telegram bot manages stops, routes, directions and display labels, and sends
timetable previews.

## Then

An informer that presents data from different sources, such as weather,
calendar, and currency rates, in an opinionated way.

## Install with a coding agent

Use a coding agent with terminal access, such as Codex or Claude Code.
Installation uses Linux, Docker with Compose, Git, and RTK for the supplied
scripts. Connect the display by USB to the Linux host running Docker when it's
time to flash. Node.js, ESP-IDF, the compilers, and esptool for firmware work
all run in Docker. The supported device is the four-color ESP32-S3 NOTE4C with
16 MB flash. Other panels and partition layouts need separate verification.

Clone the repository and open it in your agent:

```sh
git clone https://github.com/bettertomorrow-dev/nwsppr.git
cd nwsppr
```

Give the agent [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) with this request:

```text
Follow docs/DEPLOYMENT.md to install nwsppr on my NOTE4C and home server.
```

Have these ready:

- A Digitransit/HSL Routing API key.
- Your own Telegram bot token from BotFather and your Telegram `@username`. The
  bot binds that username to your account ID when you first message it.
- A stable LAN IPv4 address for the server, reachable from the display's Wi-Fi.
- A 2.4 GHz Wi-Fi network and a USB data cable for the device.

The agent can prepare and test the software before the device is connected. Keep
credentials in the ignored `.env` and flash backups outside the checkout.

## Use the display

- Press BOOT briefly to fetch and display a timetable.
- Hold BOOT for about four seconds to start password-protected Wi-Fi setup. Scan
  the displayed QR, or join that network and open `http://192.168.4.1/`.
- Select Wi-Fi, then use `/connect` in your bot and paste its connection string
  into the setup page. Treat the string as a secret. Leaving existing settings
  blank retains them. Save changes completes setup and puts the device to sleep.
- Each start or restoration of the setup access point opens a five-minute
  window. The portal offers a five-minute extension before it expires. Hold BOOT
  again during setup to discard unsaved changes and update the timetable using
  saved settings.
- Use Stops in the bot to add stops and select routes. An empty route selection
  shows no departures. Use Departures or Image to check the result, then press
  BOOT to update the display.

Network and data errors produce a local error screen. A failed or interrupted
panel refresh latches a fault guard that needs deliberate operator recovery.

## Development

```sh
rtk proxy npm ci --prefix renderer
rtk proxy sh firmware/informer/test-native.sh
rtk proxy node --test server/*.test.js renderer/test/*.test.js
rtk proxy npm --prefix renderer run setup:test
rtk proxy sh firmware/informer/app/build.sh
```

Renderer tests use Playwright Chromium. If it is missing, install it with
`rtk proxy sh -c 'cd renderer && npx playwright install --with-deps chromium'`,
or run the Node test suite in the supplied Docker image. The host Node.js
commands in this section are for local server, renderer, and setup portal
development.

To edit the setup UI without hardware:

```sh
rtk proxy npm --prefix renderer run setup:dev
```

Open `http://127.0.0.1:8090/`. The simulator uses synthetic networks and
credentials. Open `http://127.0.0.1:8090/__controls` to select a scenario. The
same generated page is embedded in firmware; the simulator does not update a
device.

To format and lint the Markdown, run these from the repository root with Node.js
22 or newer.

```sh
rtk proxy npm ci
rtk proxy npm run docs:format
rtk proxy npm run docs:lint
```

## Hardware status

Timetable display, portrait readability, local network-error recovery, captive
setup and ten battery-powered manual refreshes were observed on one unit. Later
changes require their own device acceptance.

Battery voltage and percentage remain estimates. Battery warnings stay disabled
until calibration. Sleep current, battery runtime, interrupted-waveform safety
and actual six-hour timer accuracy remain unmeasured.

For ROM download, hold RESET, hold BOOT, release RESET, then release BOOT. Start
the application with physical RESET and BOOT released. Opening a USB serial
monitor has reset the tested unit into download mode.

## Documentation

- [Installation and operation](docs/DEPLOYMENT.md) covers flashing, server
  setup, pairing and firmware maintenance.
- [Original implementation plan](docs/ARCHIVE_IMPLEMENTATION_PLAN.md) records
  the initial requirements and workflow.
