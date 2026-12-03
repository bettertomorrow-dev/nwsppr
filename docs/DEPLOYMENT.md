# Deployment

Run the service on a trusted LAN. Do not expose its HTTP port to the internet.
Choose a stable server IPv4 address and reserve it in DHCP. `LAN_IP` is required;
`PORT` defaults to 8088. The device must be able to reach that address.

## Configuration

Copy the template into `.env` in the repository root and restrict access:

```sh
rtk proxy cp .env.example .env
rtk proxy chmod 600 .env
rtk proxy openssl rand -hex 32
```

Edit `.env` locally. Put the generated random value in `DEVICE_TOKEN`, your
Digitransit/HSL Routing API key in `HSL_API_KEY`, and your BotFather token in
`TELEGRAM_BOT_TOKEN`. Set `TELEGRAM_OWNER` to your own `@username`, not the bot's
username. Set `LAN_IP` to the server's reachable LAN IPv4 address. The example
address is a placeholder. `NWSPPR_UID` and `NWSPPR_GID` default to 1000 and control
the container user and data-volume ownership.

These are plaintext values. `.env` and `.env.*` are excluded from Git and the
Docker build context, except the credential-free `.env.example`. Docker passes
the selected values to the container as environment variables. Users with
Docker administration access can inspect them. Do not share `docker compose
config` or `docker inspect` output containing credentials. Keep tokens out of
agent chat and logs. Single-quote values in `.env` if they contain `$` or `#`.

For direct Node execution, use `node --env-file=.env server/main.js` and set
`DEVICE_PUBLIC_BASE_URL` to `http://YOUR_SERVER_IP:8088/` in `.env`. Compose derives
that URL from `LAN_IP` and `PORT`. Do not advertise localhost or a container-only
address. Legacy `DEVICE_TOKEN_FILE`, `HSL_API_KEY_FILE`, `TELEGRAM_BOT_TOKEN_FILE`
and `TELEGRAM_OWNER_ID_FILE` remain supported by the server for existing
installations. Environment credential values take precedence over file values.
The supplied Compose configuration uses `.env` values and has no secret-file mounts.

## Start and verify

From the repository root, Compose reads `.env` automatically:

```sh
rtk proxy docker compose -p nwsppr up -d --build
rtk proxy docker compose -p nwsppr ps
rtk proxy docker compose -p nwsppr logs --tail 100
```

Check `http://YOUR_SERVER_IP:8088/healthz`, substituting your address and port.
Health reports process status, not HSL availability or device status. Open your
bot's private chat and send `/start` from the account matching `TELEGRAM_OWNER`.
Before binding, only that username is accepted, case-insensitively, with or
without the `@` prefix in configuration. Other users and group messages cannot
claim ownership. The bot saves your numeric account ID in
`/data/telegram-owner.json` with mode 0600. Later commands and callbacks require
that ID and its private chat, including after a server restart or a username
change. Someone who later acquires your old username does not get access.

To transfer ownership, stop the service, update `TELEGRAM_OWNER` in `.env`, remove
`telegram-owner.json` from its data volume, then recreate the service. Keeping an
old binding while changing the configured username makes the bot fail closed.
Do not remove the whole volume. The first binding trusts Telegram's current
username assignment; use a username you currently control.

Configure stops and routes, then verify Departures and Image with live HSL data.
Confirm another account cannot access commands or callbacks. Bot previews do not
contact the display. The display receives only the server address and device
token, never the HSL key or Telegram token.

The named `data` volume stores stops, battery telemetry, Telegram polling state
and the owner binding. Preserve it across upgrades and back it up privately.
Do not use `down -v` on an installation you want to preserve. To rotate a token,
edit `.env` and run `docker compose -p nwsppr up -d` to recreate the container.
After rotating the device token, update the display too. A container restart
alone does not reload environment variables.

To migrate an existing file-based deployment, privately copy its credential
values into `.env`, set `TELEGRAM_OWNER` to your username and keep the existing
Compose project name and data volume. The first matching private message creates
the owner binding. Private credential files can remain for rollback.

To run HTTP without Telegram, remove both Telegram environment entries from a
local Compose copy. No bot credentials are needed in that mode.

## Firmware and device setup

Install renderer dependencies with `rtk proxy npm ci --prefix renderer`, then run
`rtk proxy sh firmware/informer/app/build.sh`. Docker uses the pinned ESP-IDF
image; build output goes to `${XDG_DATA_HOME:-$HOME/.local/share}/nwsppr/informer-build`.
The normal build forces audio proof, diagnostic and timer proof options OFF.

Before writing anything, inspect the connected device, verify ESP32-S3/16 MB
configuration and its actual partition layout, and create and verify a private
full-flash backup. The supplied application targets the prepared layout with
its application at `0x20000`. Flash only that application after confirming the
layout and image hash. Do not use a generated full-flash command or overwrite
the bootloader, partition table, NVS or photo storage. A factory device with a
different layout needs its own migration plan; this is not a universal installer.
See [application details](FIRMWARE.md).

Enter ROM download by holding RESET, holding BOOT, releasing RESET, then releasing
BOOT. Start the application with physical RESET and BOOT released. Opening a USB
serial monitor has reset the tested unit into ROM download.

Hold BOOT for about four seconds, release it and scan the setup QR. The fallback
page is `http://192.168.4.1/`. Choose a 2.4 GHz Wi-Fi network, use `/connect` or
Connect device in your private bot chat, and paste the monospace connection
string into the setup form. Do not open it as a URL or share it in agent chat,
logs or screenshots. It contains the device token.

Blank Wi-Fi fields retain a saved network; a blank connection field retains
saved server settings. Apply stages Wi-Fi changes. Test temporarily disconnects
the phone; rejoin the same setup AP to see the result. Save changes persists
settings, tests the connection and sleeps. Check the display for the test
result. If storage fails, the portal keeps the draft open for retry. A failed
connection test keeps the saved profiles. The setup window expires five minutes after the AP starts or returns after a
test. The portal offers a five-minute extension near the deadline. A new
four-second BOOT hold during setup discards unsaved edits and requests a
timetable with the saved settings.

Verify one timetable refresh with a short BOOT press. Record the observed device
result separately from software tests. Building or starting the simulator does
not install firmware or verify physical behavior.

## Fault recovery and battery

A failed or interrupted panel operation retains `informer/panel_fault` and blocks
automatic retry. Inspect the fault and preserve a private NVS backup before
recovery. Clearing the guard requires new explicit operator authorization for
one supervised refresh. Do not repeatedly clear a relatch.

Leave battery warning thresholds unconfigured until calibration. The displayed
percentage is an estimate; sleep current, runtime and six-hour timer accuracy
have not been measured. See [hardware evidence](HARDWARE_PROOF.md).
