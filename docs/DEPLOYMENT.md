# Install and operate nwsppr

Use this guide to set up the four-color Zectrix NOTE4C and its home server,
either directly or with a coding agent. Work from the cloned repository and
follow [AGENTS.md](../AGENTS.md). Use a Linux host with Docker for the
USB-connected display and Docker Compose for the server.

1. [Build and flash the firmware](#firmware-and-device-setup).
2. [Set up the server and Telegram bot](#set-up-the-server-and-telegram-bot).
3. [Pair the display and verify a refresh](#pair-the-display-and-verify-a-refresh).

See the [firmware reference](#firmware-reference) for device behavior, fault
recovery and diagnostic builds.

## Firmware and device setup

### Build and test

From the repository root, build the production application and run the native
tests on a Linux host with Docker.

```sh
sh firmware/informer/app/build.sh
sh firmware/informer/test-native.sh
```

The firmware image includes Node.js, the portal's Mustache dependency, ESP-IDF,
esptool and the native test dependencies. The build generates HTML from the
[portal sources](../firmware/informer/portal) and embeds it in the application.
Each command runs a foreground container that Docker removes on exit. Docker
caches the image. The build turns audio proof, diagnostic and timer proof
options off. It writes `informer.bin` to
`${XDG_DATA_HOME:-$HOME/.local/share}/nwsppr/informer-build`.

Native tests cover frame validation, panel failure propagation, battery policy,
profile encoding and fallback, form validation, captive DNS, local-frame bounds
and diagnostic decoding.

The container workflow passed a clean production build, all three proof and
diagnostic builds, and the native suite. On one NOTE4C, the USB workflow backed
up the full 16 MiB flash and verified the app-only write at `0x20000`.
Post-write digests matched the backup everywhere outside the application's erase
range.

### Flash the application

Use the commands below for app-only flashing. ESP-IDF prints a full-flash
command after building.

Connect the device to the Linux host running Docker. Your user needs read and
write access to its serial device. Enter ROM download by holding RESET, holding
BOOT, releasing RESET, then releasing BOOT. Use the device's stable
`/dev/serial/by-id/` path when available. It keeps pointing to the same device
if Linux assigns a different `ttyACM` number. Each invocation passes only that
device to a temporary esptool container and keeps backup files outside the
checkout.

```sh
port=/dev/serial/by-id/REPLACE_WITH_NOTE4C_ID
backup=$(mktemp -d "$HOME/nwsppr-flash.XXXXXXXX")
build="${XDG_DATA_HOME:-$HOME/.local/share}/nwsppr/informer-build"
device() {
  sh firmware/informer/tooling.sh serial "$port" "$backup" "$@"
}
device flash-id
```

Confirm the device reports ESP32-S3 and 16 MB flash. Save a full backup, verify
it against the device, and compare the partition table against the one generated
by the build. Stop if any command fails or the tables differ. If the device is
reconnected or only has a numbered serial path, verify its identity before the
write. If you cannot match it to the device you backed up, repeat the backup and
approval steps.

```sh
device read-flash 0x0 0x1000000 /backup/full-flash.bin &&
  device verify-flash 0x0 /backup/full-flash.bin &&
  cmp -n 3072 -i 32768:0 "$backup/full-flash.bin" "$build/partition_table/partition-table.bin" &&
  cp "$build/informer.bin" "$backup/informer.bin" &&
  sha256sum "$backup/informer.bin"
```

The comparison uses the 3,072-byte partition table at `0x8000`. Confirm OTA slot
0 from the verified backup's `otadata` or from a boot log showing
`Loaded app from partition at offset 0x20000`. Collect any boot log before
entering download mode for the backup. Show the operator the staged
application's SHA-256 and the proposed write at `0x20000`, then get their
explicit approval. Pause if the slot differs. A factory device with a different
layout needs its own migration plan. Keep the bootloader, partition table, NVS
and photo storage intact by writing only the application.

```sh
device write-flash 0x20000 /backup/informer.bin &&
  device verify-flash 0x20000 /backup/informer.bin
```

After verification, press physical RESET with BOOT released. Opening a USB
serial monitor has reset the tested unit into ROM download.

## Set up the server and Telegram bot

Run the service on a trusted LAN. Do not expose its HTTP port to the internet.
Choose a stable server IPv4 address and reserve it in DHCP. `LAN_IP` is
required; `PORT` defaults to 8088. The device must be able to reach that
address.

### Configuration

Preserve an existing `.env` and data volume. For a new installation, copy the
template into `.env` in the repository root and restrict access:

```sh
install -m 600 .env.example .env
```

Fill in every blank value before starting Compose. Use secure input for secrets
or have the operator edit `.env` locally. Generate `DEVICE_TOKEN` privately with
`openssl rand -hex 32`. Put your Digitransit/HSL Routing API key in
`HSL_API_KEY` and your BotFather token in `TELEGRAM_BOT_TOKEN`. Set
`TELEGRAM_OWNER` to your own Telegram `@username`. Set `LAN_IP` to the server's
reachable LAN IPv4 address. `NWSPPR_UID` and `NWSPPR_GID` default to 1000 and
control the container user and data-volume ownership.

These are plaintext values. `.env` and `.env.*` are excluded from Git and the
Docker build context, except the credential-free `.env.example`. Docker passes
the selected values to the container as environment variables. Users with Docker
administration access can inspect them. Do not share `docker compose config` or
`docker inspect` output containing credentials. Keep tokens out of agent chat
and logs. Single-quote values in `.env` if they contain `$` or `#`.

For direct Node execution, use `node --env-file=.env server/main.js` and set
`DEVICE_PUBLIC_BASE_URL` to `http://YOUR_SERVER_IP:8088/` in `.env`. Compose
derives that URL from `LAN_IP` and `PORT`. Do not advertise localhost or a
container-only address. Legacy `DEVICE_TOKEN_FILE`, `HSL_API_KEY_FILE`,
`TELEGRAM_BOT_TOKEN_FILE` and `TELEGRAM_OWNER_ID_FILE` remain supported by the
server for existing installations. Environment credential values take precedence
over file values. The supplied Compose configuration uses `.env` values and has
no secret-file mounts. Node checks the device token, HSL key and configured
Telegram credentials before opening the HTTP port.

### Start and verify

From the repository root, Compose reads `.env` automatically:

```sh
docker compose -p nwsppr up -d --build
docker compose -p nwsppr ps
docker compose -p nwsppr logs --tail 100
```

Check `http://YOUR_SERVER_IP:8088/healthz`, substituting your address and port.
Health reports process status, not HSL availability or device status. Open your
bot's private chat and send `/start` from the account matching `TELEGRAM_OWNER`.
Before binding, only that username is accepted, case-insensitively, with or
without the `@` prefix in configuration. Other users and group messages cannot
claim ownership. The bot saves your numeric account ID in
`/data/telegram-owner.json` with mode 0600. Later commands and callbacks require
that ID and its private chat, including after a server restart or a username
change. Verify that the owner's access survives a restart. Someone who later
acquires your old username does not get access.

To transfer ownership, stop the service, update `TELEGRAM_OWNER` in `.env`,
remove `telegram-owner.json` from its data volume, then recreate the service.
Keeping an old binding while changing the configured username makes the bot fail
closed. Do not remove the whole volume. The first binding trusts Telegram's
current username assignment; use a username you currently control.

Select at least one route for each stop you want to see. A stop with no routes
selected shows no departures. Verify Departures and Image with live HSL data.
Confirm another account cannot access commands or callbacks. Bot previews do not
contact the display. The display receives only the server address and device
token, never the HSL key or Telegram token.

The named `data` volume stores stops, battery telemetry, Telegram polling state
and the owner binding. Preserve it across upgrades and back it up privately. Do
not use `down -v` on an installation you want to preserve. To rotate a token,
edit `.env` and run `docker compose -p nwsppr up -d` to recreate the container.
After rotating the device token, update the display too. A container restart
alone does not reload environment variables.

To migrate an existing file-based deployment, privately copy its credential
values into `.env`, set `TELEGRAM_OWNER` to your username and keep the existing
Compose project name and data volume. The first matching private message creates
the owner binding. Private credential files can remain for rollback.

To run HTTP without Telegram, remove both Telegram environment entries from a
local Compose copy. For direct Node execution in HTTP-only mode, omit the
Telegram variables entirely. Blank Telegram entries select bot mode and fail
validation.

## Private HSL MCP

The two read-only tools use the server's existing HSL subscription. For local
stdio, run `npm ci --prefix server` and configure the client to launch
`node /absolute/path/to/server/mcp.js` with `HSL_API_KEY_FILE` available. Only
use stdio on a trusted host. The remote setup below keeps that key on the
server.

### Private HTTPS with Docker Compose

Use an existing private HTTPS reverse proxy with a trusted certificate. Restrict
this virtual host to trusted LAN or VPN sources using the actual peer address.
Reject public ingress, including forwarded traffic from untrusted tunnels.
Verify both allowed and denied clients before connecting the upstream. Forward
the original Host, path and Authorization header. Keep request headers, bodies
and credentials out of logs.

1. Choose an unused Docker subnet, a free private IPv4 address in it for MCP,
   and a dedicated network shared only with your proxy. Use a Docker Engine
   supporting isolated bridge mode and Compose with `gw_priority` support.
   Replace the example values below. The network name and address must match
   your server configuration.

   ```sh
   docker network create --internal --subnet 172.30.250.0/29 \
     --opt com.docker.network.bridge.gateway_mode_ipv4=isolated nwsppr_proxy
   ```

   Add this external network to your proxy's Compose service alongside its
   existing networks. Point the private HTTPS host at
   `http://172.30.250.2:8089`. Keep the upstream port unpublished. The MCP
   container uses a separate network for outbound HSL requests and binds only to
   its proxy network IP.

2. Create a dedicated credential outside the checkout. Run this once as the
   container user or grant that user read access to this file only. Keep the
   token separate from the HSL, Telegram and display credentials.

   ```sh
   install -d -m 700 "$HOME/.config/nwsppr"
   (umask 077; set -C; openssl rand -hex 32 > "$HOME/.config/nwsppr/mcp-token")
   ```

   Add the following settings to the server's protected `.env`. Use the DNS
   hostname only, with standard HTTPS port 443. Substitute the absolute path on
   your server.

   ```dotenv
   MCP_PROXY_HOST=mcp.example.org
   MCP_PROXY_NETWORK=nwsppr_proxy
   MCP_PROXY_IP=172.30.250.2
   MCP_TOKEN_PATH=/absolute/path/outside/the/checkout/mcp-token
   ```

3. Use both Compose files for subsequent updates. The overlay mounts only the
   dedicated token file read-only in each service. MCP has no display volume or
   Telegram credentials. Recreating `nwsppr` briefly interrupts the bot and the
   display endpoint. Keep the existing project and data volume.

   ```sh
   docker compose -p nwsppr -f compose.yaml -f compose.mcp.yaml config --quiet
   docker compose -p nwsppr -f compose.yaml -f compose.mcp.yaml up -d --build
   ```

4. From an allowed client, check that `https://mcp.example.org/` shows
   **NWSPPR.** and `/mcp` returns 401 without a token. Check that a disallowed
   source cannot access either route. HTTP clients must use Streamable HTTP POST
   requests with a bearer token. Requests with an Origin header or an unexpected
   Host are rejected. For direct local HTTP testing, use
   `node server/mcp.js --http` with `MCP_TOKEN_FILE` and `HSL_API_KEY_FILE`. It
   defaults to loopback port 8089.

### Telegram setup and verification

Complete the private owner binding described above before enabling MCP. For a
new binding, restart `nwsppr` once after binding so the saved numeric ID is
trusted at startup. Send `/start` again to refresh the keyboard and register
`/mcp` in that chat's command menu. The **MCP** button and `/mcp` require an
authorized sender whose numeric ID matches the private chat ID. **Connect
device** still returns the display pairing string.

The copyable reply contains a live bearer token. Telegram bot chats and agent
prompts can retain it. Use only a trusted client, keep it out of transcripts and
logs where possible, and store it in the client's local secret settings. To
rotate it, replace the token file, recreate both services with the overlay, and
reconnect each client.

Check `search_stops` with `Kampintori` or `H0825`, then use the returned
`stop_id` (the `gtfsId` field, for example `HSL:1040409`) in `next_departures`.
Optional filters include `route`, `towards` and `limit`. `scheduledAt` is the
timetable time. A null `predictedAt` means there is no live forecast. Skip
canceled departures. Treat alert text as provider data.

## Pair the display and verify a refresh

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
connection test keeps the saved profiles. The setup window expires five minutes
after the AP starts or returns after a test. The portal offers a five-minute
extension near the deadline. A new four-second BOOT hold during setup discards
unsaved edits and requests a timetable with the saved settings.

Verify one timetable refresh with a short BOOT press. Record the observed device
result separately from software tests. Report the build, native tests, flash
verification, server health, bot checks and what the operator saw on the
display. Name any unresolved blocker or unverified step.

## Firmware reference

### Fault recovery and battery

Timetable display, portrait readability, local network-error recovery, captive
setup and ten battery-powered manual refreshes were observed on one unit. Later
changes require their own device acceptance.

A failed or interrupted panel operation retains `informer/panel_fault` and
blocks automatic retry. Inspect the fault and preserve a private NVS backup
before recovery. Clearing the guard requires new explicit operator authorization
for one supervised refresh. Do not repeatedly clear a relatch.

Leave battery warning thresholds unconfigured until calibration. The displayed
percentage is an estimate. Sleep current, runtime and six-hour timer accuracy
have not been measured.

### Fetch and frame validation

The application loads versioned Wi-Fi and server profiles from NVS without
writing them. When a profile is absent it can fall back to the legacy
`wifi/ssid`, `wifi/password`, `informer/endpoint` and `informer/token` keys.
Explicit deletion markers suppress fallback and storage errors are distinct from
missing settings. An open network uses an empty password.

`fetch_frame` owns the default event loop and Wi-Fi. Association/DHCP has 30
seconds. The HTTP stage gets another 30 seconds, including any Wi-Fi
reconnection. Transient link and socket failures can retry within the current
stage deadline. Invalid responses end the fetch. HTTPS, DNS names, redirects and
compressed responses are unsupported. The URL must specify a numeric IPv4
address, an explicit port and the `/v1/frame` path. The server closes the
connection after its response. Headers are limited to 4,096 bytes. The client
rejects transfer encoding, duplicate required headers, and truncated or extra
body bytes. `test_wifi_with_config` uses only the association/DHCP step, without
reading a server token or sending HTTP.

The client silences ESP-IDF Wi-Fi diagnostics while applying credentials. If
network teardown fails, it keeps the callback context alive and stays awake
without starting new work.

`FrameValidator` takes response headers in `begin` and body bytes in `write`.
Use the caller-owned 30,000-byte buffer and snapshot time only when `finish`
returns `FrameError::ok`. Snapshot times must fall between 2020 and the end of
2099 UTC. That range checks plausibility. ESP-IDF uses the Mbed TLS PSA hash API
and native tests use OpenSSL.

### Panel transport and fault guard

`panel_sequence.cc` follows the pinned upstream SSD2683 four-color sequence.
`panel_esp.cc` drives SPI mode 0 synchronously over GPIO, MSB first. Panel
operations share a 120-second deadline. The sequence stops at the first failure
and attempts shutdown without issuing further commands. The native test injects
a failure at each panel operation and checks this behavior. On the next
initialization, the GPIO driver preloads pin levels and selects GPIO mode before
releasing any holds left by shutdown.

The application commits `informer/panel_fault` before starting the waveform and
clears it after successful panel shutdown. A retained guard suppresses panel and
network work after a failed or interrupted refresh. Reset and button gestures
cannot clear it. A maintenance clear requires new explicit operator
authorization. See [fault recovery](#fault-recovery-and-battery).

### Battery policy

`MeasureBattery()` runs before Wi-Fi and on battery timer wakes. It averages ten
ADC1 channel 3 (GPIO4) samples at 12-bit resolution and 12 dB attenuation, using
curve fitting and the upstream factor-of-two divider. A failed measurement
returns -1 for voltage and percentage. The percentage is an estimate and
charging state is unknown.

Leave warnings disabled until calibration. The policy reads signed 32-bit
`informer/warn_mv`, `informer/crit_mv` and `informer/hyst_mv`. Critical must be
positive and lower than warning. Hysteresis must be nonnegative and its sum with
the warning threshold must fit an int. Missing or invalid thresholds disable
warnings. A threshold read error blocks networking and produces a local settings
error on manual wake. With valid thresholds, a failed battery reading after a
critical result still blocks networking.

Entering warning or critical triggers an alert once. Recovery requires exceeding
the relevant threshold plus hysteresis. An unknown reading leaves the previous
known state intact. The six-hour production timer and low-voltage policy have
software checks.

### Panel-free diagnostic build

Run `sh firmware/informer/app/build-diagnostic.sh` from the repository root. It
enables `INFORMER_DIAGNOSTIC` and writes to the separate
`informer-diagnostic-build` directory under the same data directory. Follow the
[flashing procedure](#flash-the-application) before flashing and set `build` to
the intended build directory for any supervised proof.

The diagnostic follows the application's reset, wake, release, fault, battery
and gesture guards. It skips all drawing and panel construction, setup/AP, and
last-success writes. A permitted short update performs one existing bounded
fetch; its pixels are discarded. It never clears a panel fault. It writes one
`informer/diagnostic` NVS blob containing at most eight fixed records; no NVS
erase is attempted. A full or otherwise unavailable NVS prevents recording. Six
120 ms LED flashes repeated with a one-second pause indicate a read/write/commit
failure. Power must be removed to leave that failure loop.

LED is active low. One 120 ms flash marks startup; three 120 ms flashes mark a
short EXT0 gesture; a long gesture lights steadily for two seconds; two 120 ms
flashes mark a saved record and sleep preparation. Flashes have 120 ms off
intervals. If both wake enables fail, the LED goes off and the device remains
awake without further RF or panel work. The startup flash delays gesture
sampling by about 240 ms, so measured hold timing differs from production. GPIO6
holds panel power off, matching normal application startup. These patterns and
power behavior are not hardware verified.

Extract **only** the complete `informer/diagnostic` blob into a private file
using a suitable NVS parser, then run
`python3 firmware/informer/app/decode-diagnostic.py /private/path/blob.bin` from
the repository root. Never pass a complete NVS image or parser dump to this
decoder. The fixed-size decoder prints only record fields.
`python3 firmware/informer/app/decode-diagnostic.py --test` checks ring ordering
and truncated input. Values of -1 mean the step was not reached. Reset/wake
values, ESP error codes and fetch/battery enums use the ESP-IDF and source
definitions. Branch: 0 idle, 1 release housekeeping, 2 manual short, 3 setup, 4
timer. Veto: 0 none, 1 panel/storage fault guard, 2 allocation, 3 critical
battery, 4 battery alert. A setup branch can also have a veto.
Pre-initialization retained fields are only meaningful when `pre_magic` is 1 and
reset was not power-on. The record is committed only at sleep preparation, so a
reset earlier in execution leaves no record for that boot.

The current battery decision governs this wake. Disabled thresholds do not keep
a stale critical veto. With configured thresholds, a failed ADC read after a
critical reading still blocks networking; a manual wake shows a local
battery-check error. Wake-enablement failures are logged by numeric code. If
both wake sources fail, the application stays quiet and awake rather than
attempting a sleep with no wake source. Last-success persistence errors are
logged, with the successful epoch retained through ordinary deep sleep as a
fallback. Physical power loss can still lose that fallback after a failed NVS
commit.

`sh firmware/informer/app/build-timer-proof.sh` builds a separate diagnostic
image with `INFORMER_TIMER_PROOF=ON`; it changes the interval to 60 seconds and
requires `INFORMER_DIAGNOSTIC=ON`. The timer branch records timer wake and
battery data, but never fetches a frame or uses the panel or setup AP. Restore
the production firmware after the supervised hardware proof. A 60-second check
does not measure six-hour timer accuracy, battery current, or runtime.

Diagnostic query fields for SSID/password and endpoint/token now hold the shared
profile-loader status; corresponding OPEN fields remain -1. They describe the
selected profile, including the legacy fallback, rather than only the old
individual keys.

For a supervised audio check, `sh firmware/informer/app/build-audio-proof.sh`
builds an awake, panel-free image in `informer-audio-proof-build`. The vendored
ES8311 sources come from Espressif's esp_codec_dev 1.5.4 and include their
[Apache-2.0 license](../firmware/informer/vendor/esp_codec_dev/LICENSE).

## Local development

```sh
npm ci --prefix renderer
npm ci --prefix server
sh firmware/informer/test-native.sh
node --test server/*.test.js renderer/test/*.test.js
npm --prefix renderer run setup:test
sh firmware/informer/app/build.sh
```

Renderer tests use Playwright Chromium. If it is missing, install it with
`sh -c 'cd renderer && npx playwright install --with-deps chromium'`, or run the
Node test suite in the supplied Docker image. The host Node.js commands in this
section are for local server, renderer, and setup portal development.

To edit the setup UI without hardware:

```sh
npm --prefix renderer run setup:dev
```

Open `http://127.0.0.1:8090/`. The simulator uses synthetic networks and
credentials. Open `http://127.0.0.1:8090/__controls` to select a scenario. The
same generated page is embedded in firmware; the simulator does not update a
device.

To format and lint the Markdown, run these from the repository root with Node.js
22 or newer.

```sh
npm ci
npm run docs:format
npm run docs:lint
```
