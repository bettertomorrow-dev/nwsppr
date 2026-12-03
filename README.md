![NWSPPR, smart e-ink fridge magnet firmware in progress. A NOTE4C displays Helsinki departures. Send feature requests via Issues.](docs/assets/nwsppr-header.png)

A Helsinki public transport departures display for the four-color Zectrix NOTE4C.
The device fetches a timetable from your home server when you press BOOT, refreshes
its e-paper screen, then returns to deep sleep. A private Telegram bot manages
stops, routes, directions and display labels, and sends timetable previews.

Source: [bettertomorrow-dev/nwsppr](https://github.com/bettertomorrow-dev/nwsppr).

The portrait layout shows up to four stops. One to three stops get three departures
each; four stops get two each. Hold the display with USB on the right to read it.
Bot requests contact the server, without waking the display.

## Install with a coding agent

Use a coding agent with terminal access, such as Codex or Claude Code. The server
needs Linux, Docker with Compose, Git, Node.js 24 or newer, and RTK for the supplied
scripts. Firmware checks also need a C++17 compiler and OpenSSL development headers.
The supported device is the four-color ESP32-S3 NOTE4C with 16 MB flash. Other
panels and partition layouts need separate verification.

Clone the repository and open it in your agent:

```sh
git clone https://github.com/bettertomorrow-dev/nwsppr.git
cd nwsppr
```

Give the agent this request:

```text
Install nwsppr for my Zectrix NOTE4C and home server.
Read AGENTS.md, README.md, docs/DEPLOYMENT.md and docs/FIRMWARE.md.
Inspect this host and ask for the server LAN IPv4 address, my Telegram
@username, and the USB device when needed. Use my own HSL API key and Telegram bot.
Collect tokens through secure input or let me edit the ignored .env file;
do not ask me to paste secrets into chat or print them in logs.
Create .env from .env.example and restrict its permissions to 0600. Install renderer
dependencies, run the software checks, build and start the Docker service.
Verify health, persistent configuration and Telegram owner authorization.
Build production firmware with all diagnostic/proof options disabled.
Before flashing, verify this device's flash size and partition layout and save
and verify a private full-flash backup. Explain the exact application-only write
and get my confirmation before flashing. Preserve NVS, the bootloader, partition
table and photo storage. Never clear a panel fault guard without new explicit
permission. Keep battery warnings disabled until calibration.
Help me configure Wi-Fi and the bot's /connect string, select stops and routes,
and verify one timetable refresh. Report software checks separately from what
we actually observe on the device, including anything still unverified.
```

Have these ready:

- A Digitransit/HSL Routing API key.
- Your own Telegram bot token from BotFather and your Telegram `@username`.
  The bot binds that username to your account ID when you first message it.
- A stable LAN IPv4 address for the server, reachable from the display's Wi-Fi.
- A 2.4 GHz Wi-Fi network and a USB data cable for the device.

The agent can prepare and test the software before the device is connected.
Keep credentials in the ignored `.env` and flash backups outside the checkout.
See [deployment](docs/DEPLOYMENT.md) for configuration and maintenance.

## Use the display

- Press BOOT briefly to fetch and display a timetable.
- Hold BOOT for about four seconds to start password-protected Wi-Fi setup.
  Scan the displayed QR, or join that network and open `http://192.168.4.1/`.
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
or run the Node test suite in the supplied Docker image.

To edit the setup UI without hardware:

```sh
rtk proxy npm --prefix renderer run setup:dev
```

Open `http://127.0.0.1:8090/`. The simulator uses synthetic networks and credentials.
Its controls page selects scenarios. See the [setup portal guide](docs/SETUP_PORTAL.md).
The same generated page is embedded in firmware; the simulator does not update a device.

## Hardware status

Timetable display, portrait readability, local network-error recovery, captive
setup and ten battery-powered manual refreshes were observed on one unit.
See [hardware evidence](docs/HARDWARE_PROOF.md) for the scope of each observation.
Later changes require their own device acceptance.

Battery voltage and percentage remain estimates. Battery warnings stay disabled
until calibration. Sleep current, battery runtime, interrupted-waveform safety
and actual six-hour timer accuracy remain unmeasured.

For ROM download, hold RESET, hold BOOT, release RESET, then release BOOT.
Start the application with physical RESET and BOOT released. Opening a USB serial
monitor has reset the tested unit into download mode.

## Documentation

- [Deployment](docs/DEPLOYMENT.md) covers installation and maintenance.
- [Firmware](docs/FIRMWARE.md), [button audio](docs/BUTTON_AUDIO.md) and [hardware evidence](docs/HARDWARE_PROOF.md) cover the device and its diagnostic builds.
- [Renderer](docs/RENDERER.md), [Telegram bot](docs/TELEGRAM_BOT.md) and [setup portal](docs/SETUP_PORTAL.md) cover development and testing.
- [Frame contract](docs/FRAME_CONTRACT.md), [server contract](docs/SERVER_CONTRACT.md) and [setup contract](docs/SETUP_CONTRACT.md) define the interfaces.
- [Original implementation plan](docs/ARCHIVE_IMPLEMENTATION_PLAN.md) records the initial requirements and workflow.
