# Project history

Archived from AGENTS.md. Entries are chronological and may be superseded by later entries.
Keep implementation notes and verification results here, not in AGENTS.md.

# Project

`nwsppr` turns a Zectrix NOTE4C into a glanceable dashboard.

The user has a four-color ESP32 device connected by USB, with a button, LED,
microphone, and speaker. Initial requirements:

- Prepare custom display images from HTML on a computer, probably using a
  headless browser.
- Connect the device to an existing Wi-Fi network.
- Run an HTTP server on the device to receive custom images over the LAN.

The user selected LazyYoun on 2026-11-10. Its pinned reference image has been
flashed and verified; boot and Wi-Fi provisioning hotspot startup are verified.
The user confirmed that a Chinese menu appears and requested English. The local
English build `6.5.9-en.1` has compiled, been flashed, passed write verification,
and booted. Wi-Fi was provisioned over USB, and LAN image upload/readback and
the display-selection command are verified at `http://192.168.100.137/`.
Audio is outside the initial requirements.

## Hardware

According to the [manufacturer's NOTE4C specifications](https://zectrix.com/en/note4c.html):

- ESP32-S3 N16R8, 16 MB flash and 8 MB PSRAM.
- 4.2-inch, 400 x 300 display with black, white, red, and yellow pigments.
- 2.4 GHz Wi-Fi and USB-C data support.
- A normal full refresh takes more than ten seconds.

These are published specifications, not measurements of our unit. NOTE4
grayscale firmware is not interchangeable with NOTE4C four-color firmware.
The reference code calls the four-color panel configuration
`ZECTRIX_EPD_PANEL_4COLOR_SSD2683`.

Observed locally on 2026-11-10 using passive USB enumeration:

- USB ID `303a:1001`, Espressif USB JTAG/serial debug unit.
- `/dev/serial/by-id/usb-Espressif_USB_JTAG_serial_debug_unit_28:84:85:37:AF:D8-if00`
  points to `/dev/ttyACM0`.
- USB enumeration alone did not establish the display model, flash capacity,
  firmware, or board revision. Subsequent serial inspection is recorded below.

## Firmware research, 2026-11-10

### First candidate: LazyYoun reference firmware

- [Repository, `2bp` branch](https://github.com/LazyYoun/youn-ink-fourcolor-firmware/tree/2bp).
- [Manufacturer's reference firmware guide](https://www.zectrix.com/developer/projects/note4c-reference.html)
  links this community project and describes Wi-Fi provisioning, browser uploads,
  LAN service, and image display. It lists a fixed `v6.5.9-2bp`, `3fbbabb`
  merged image. That guide labels its installation flow as awaiting hardware
  validation. The GitHub latest-release endpoint returned 404 during research;
  do not assume that version is a GitHub release.
- ESP-IDF, MIT license. Includes substantially more UI and AI-related code than
  this project requires.
- [LAN API documentation](https://github.com/LazyYoun/youn-ink-fourcolor-firmware/blob/2bp/docs/LAN_PHOTO_PUSH_API.md):
  join Wi-Fi and enable LAN service in device settings. The device hosts an
  image-management page and accepts `POST /upload?format=bwry2bpp` with an
  `application/octet-stream` body of exactly 30,000 bytes.
- The API accepts preconverted pixels rather than PNG/JPEG files. The browser
  management page converts ordinary images before uploading.
- [Server source](https://github.com/LazyYoun/youn-ink-fourcolor-firmware/blob/2bp/firmware/main/ui/renderers/rawdraw/ap_transfer_server.cc)
  shows that upload and display are separate actions. After upload returns an
  image `id`, `POST /photo/show` with JSON `{"id":"..."}` requests display.
  Upload success alone is not proof that an image reached the panel.
- [Existing image converter](https://github.com/LazyYoun/youn-ink-fourcolor-firmware/blob/2bp/docs/inkscreen_image_converter.js)
  converts images to the exact device format. Its CLI uses `sharp`.
- This is the provisional recommendation for proving Wi-Fi upload and display
  with the least new firmware work. It has not been tested on our unit.

### Alternative: DennisGaida FourColor Ink

- [Repository](https://github.com/DennisGaida/fourcolor-eink-firmware), default
  branch `dev`, MIT license, ESP-IDF 6.0 build instructions.
- Fork of LazyYoun with gallery, weather, settings, and a busy-status page.
  Its documented LAN photo API uses the same raw-frame upload approach.
- Gallery operation does not require the optional Python presence/calendar bridge.
- [Latest release observed](https://github.com/DennisGaida/fourcolor-eink-firmware/releases/tag/v1.3.0)
  was v1.3.0, published 2026-10-10, with one approximately 3 MB application binary.
  Do not assume that binary is a complete merged flash image. Check its layout
  and build configuration before installation.

### Alternative: Paperwake

- [Repository](https://github.com/alexclmy/Paperwake), MIT with upstream notices,
  ESP-IDF 6.x firmware and a separate Next.js/TypeScript Control Tower.
- Explicit NOTE4C support. The author reports operation on one physical panel;
  our unit is untested. Its composer is optional for evaluating the device API.
- [Dashboard API](https://github.com/alexclmy/Paperwake/blob/main/firmware/firmware/docs/DASHBOARD_API.md)
  accepts a 30,000-byte raw frame at `PUT /api/v1/dashboard/frame` with
  `X-Auth-Token`. It supports digest checks, deduplication, and status that
  distinguishes stored frames from displayed frames. Legacy unauthenticated
  write routes are blocked by default.
- [Power modes](https://github.com/alexclmy/Paperwake/blob/main/firmware/firmware/docs/POWER.md)
  include scheduled sleep, temporary interactive windows, and `always_on`.
  Best alternative if authenticated dashboard updates and display confirmation
  justify adopting its larger firmware fork.

### Alternative: NOTE4C Tesserae client

- [Repository](https://github.com/varanu5/zectrix-note4c-devkit-tesserae-client),
  AGPL-3.0-or-later with separate third-party notices.
- Explicit NOTE4C support, Wi-Fi setup portal, local/self-hosted Tesserae,
  cloud/relay options, scheduled downloads, deep sleep, and button actions.
- Its normal workflow pulls images from a Tesserae server. "Local REST" means
  connecting to that server, not a general image-upload server on the device.
  This fits less closely with the requested direct HTTP push workflow.

## Proposed image pipeline

Render HTML on the computer at 400 x 300 physical pixels, convert the screenshot
to the four pigments, pack the pixels, upload the frame, then request and verify
display using the chosen firmware's API. A headless Chromium screenshot through
Playwright is a candidate, not an implemented dependency or settled choice.

The reference converter packs four pixels per byte, most significant bits first,
with `black=0`, `white=1`, `yellow=2`, `red=3`. Reuse or match the selected
firmware's converter rather than treating arbitrary 2bpp encodings as compatible.

An immediately reachable HTTP server requires the device to remain awake with
Wi-Fi active. Deep sleep disables network reception. Decide the desired USB and
battery behavior before settling on a power policy.

## Next steps (superseded by transport informer planning below)

1. Confirm the physical appearance of Asuka on the screen with the user. Upload,
   exact binary readback, and `/photo/show` success are already verified.
2. Add HTML rendering and conversion using the now-working LAN upload path.
3. Decide the desired USB/battery behavior. Keep the device awake with LAN
   service running for immediate uploads; slideshow is currently disabled.

## LazyYoun installation, 2026-11-10

- esptool 5.6.0 is installed in
  `/home/alex/.local/share/nwsppr/tools-venv`. System Python lacked pip and
  ensurepip, so pip and esptool were installed only into this environment.
- The account is not in `dialout`. A temporary ACL granted `alex` access to
  `/dev/ttyACM0` using sudo through a secure password prompt. The ACL may need
  renewing if USB re-enumerates. Do not store sudo credentials in project files.
- esptool confirmed ESP32-S3 revision v0.2, embedded 8 MB PSRAM and 16 MB flash.
- Original application descriptor was `xiaozhi` version `2.2.3`.
- Full original flash backup:
  `/home/alex/.local/state/nwsppr/backups/note4c-20261110-original-16MiB.bin`.
  Size 16,777,216 bytes. SHA-256
  `db6a4ab2074819af0ad607366bf457dc0c69d5030806d50fd3419026708d96d4`.
  esptool `verify-flash` checked this backup against the entire device flash
  and reported a matching digest before installation. Keep the backup private.
- Installed image:
  `/home/alex/.local/share/nwsppr/firmware/lazyyoun-v6.5.9-2bp-3fbbabb-merged.bin`.
  [Manufacturer download](https://wiki.zectrix.com/notellm-2bp-v6.5.9-2bp-3fbbabb-20260705-mergebin.bin).
  Size 3,054,752 bytes. SHA-256
  `26f209f7cdea8f62bff73f2e877e3ab421917c17497a2a23340129c6ef43fc36`,
  matching the manufacturer's published metadata.
- Wrote the merged image at offset zero. esptool reported `Hash of data
  verified` and reset the device. Original and new partition tables match.
  No full-chip erase was performed; the assets partition was not overwritten.
- The running application logs version `6.5.9`, ESP-IDF `v6.0-dirty`, and build
  date May 17 2026. The filename's version/revision comes from the manufacturer;
  do not treat that filename as independently verified source provenance.
- Important version difference: the downloaded binary contains `/upload`,
  `/status`, `/settings`, `/photos`, `/photo`, `/photo/meta`, and `/photos/move`,
  but no `/photo/show` route. Current branch documentation/source is newer.
  For this binary, plan to select uploaded images on the device until behavior
  is checked. Do not promise the current branch's display-selection API.
- Initial serial captures show the app waiting for EPD BUSY at five-second
  intervals. The wait clears normally after about 26 seconds. The application
  then starts Wi-Fi provisioning at `ZecTrix-AFD9`, an open hotspot, with the
  portal at `http://192.168.4.1`. The user subsequently confirmed a Chinese menu
  on the display, leading to the English build recorded below.
  Opening a serial monitor has produced `USB_UART_CHIP_RESET` boots; keep one
  capture open long enough to observe initialization rather than repeatedly
  reopening it.
- Private serial and flashing logs live in
  `/home/alex/.local/state/nwsppr/backups/`. Logs may include device keys;
  redact them before displaying or sharing any excerpts.
- This computer has Ethernet connectivity but no Wi-Fi adapter reported by
  NetworkManager. A phone can join the provisioning hotspot. No Wi-Fi
  credentials have been requested by the agent. The user has been instructed
  to configure their 2.4 GHz Wi-Fi through the phone, enable LAN service on the
  device, and provide its LAN IP. LAN connectivity and uploads remain untested.
- A 30,000-byte test frame with black, white, yellow, and red vertical bands is
  ready at `/home/alex/.local/share/nwsppr/firmware/test-four-colors-400x300.bin`.

## English interface, 2026-11-10

- The user confirmed a visible Chinese menu after flashing and requested English.
  LazyYoun hardcodes the core UI strings; no runtime language switch was found.
- `firmware/english.py` translates a pinned LazyYoun checkout. It checks the
  revision, format argument types/order, and absence of Chinese literals in the
  core screens and upload page. It widens the settings sidebar for English.
  Optional lunar/almanac content and externally supplied text retain their
  language. The existing Wi-Fi provisioning page is configured for `en-US`.
- Source checkout: `/home/alex/.local/share/nwsppr/lazyyoun-source`, branch `2bp`,
  commit `8907e59300fde3b77a385dba9f3070b0de17b4c8`. This is newer than the
  manufacturer's prebuilt image and includes the `/photo/show` API.
- English builds identify themselves as `6.5.9-en.1`. Build instructions are in
  `firmware/README.md`. The ESP-IDF v6.0 Docker image is pinned there by digest.
- Translation checks passed on a clean checkout, and its generated source diff
  exactly matches the compiled source. The ESP-IDF build passed. A log count
  buffer was enlarged to fit its longer English label. Calendar weekday labels
  and the short date format were adjusted for English too.
- Installed application:
  `/home/alex/.local/share/nwsppr/firmware/lazyyoun-6.5.9-en.1-app.bin`.
  Size 2,854,464 bytes, SHA-256
  `61fd06ae580468badada52a2eb9283bd543693dc5c461ad96892d434b1da0f34`.
  Flashed only the application at `0x20000`. esptool reported `Hash of data
  verified`. The device's partition table exactly matches the new build, and
  OTA metadata selects slot 0. Bootloader, partition table, NVS, OTA metadata,
  and stored images were left intact.
- The current settings/partition metadata were separately saved before flashing
  at `/home/alex/.local/state/nwsppr/backups/note4c-before-english-config.bin`.
  This private snapshot covers flash `0x8000..0xffff` and is not a full backup.
- Build log: `/home/alex/.local/share/nwsppr/english-build.log`. Toolchain,
  downloaded dependencies, and build outputs stay outside this repository.
- Boot log `/home/alex/.local/state/nwsppr/backups/english-boot.log` confirms
  running version `6.5.9-en.1`, setup title `Wi-Fi setup`, status title
  `Image transfer`, and hotspot `ZecTrix-AFD9` at `http://192.168.4.1`.
  Panel BUSY clears after about 26 seconds, as with the original reference image.
  No saved Wi-Fi network was present, so home-network setup is still required.
  The user has not yet confirmed the physical appearance of the English screen.
- The user supplied `192.168.4.1` when asked for a LAN IP. This is the setup
  hotspot address, not evidence of a home Wi-Fi connection. Explain the
  distinction and finish provisioning after the interface is in English.

## Asuka display test, 2026-11-10

- The user requested a four-color picture of Asuka from Evangelion on the device.
- Generated the illustration using the built-in image_gen tool. The exact prompt
  and conversion notes are in `assets/asuka-prompt.txt`.
- Final asset `assets/asuka-400x300.png` uses exactly black, white, yellow and
  red. `assets/asuka-400x300.bin` is the matching 30,000-byte BWRY frame.
  All 120,000 decoded pixels were checked against the PNG input pixels; each
  color is present. The converter is the existing upstream `rgbaToBwry2bpp`.
- `sharp` is installed outside the repository under
  `/home/alex/.local/share/nwsppr/image-tools`. Nearest palette conversion avoids
  error-diffusion noise in this flat-color illustration.
- A fresh serial capture in the private
  `/home/alex/.local/state/nwsppr/backups/asuka-network.log` confirms version
  `6.5.9-en.1`, `NVS namespace wifi doesn't exist`, and provisioning hotspot
  `ZecTrix-AFD9` at `192.168.4.1`. This does not confirm a LAN connection.
  Opening the serial port reset the board as observed previously.
- Initially asked the user to save their home network through the setup page.
  That flow did not work for the user; subsequent USB provisioning and image
  upload are recorded below.
- The current firmware source automatically starts the LAN HTTP server when
  Wi-Fi connects. Manual LAN-server enablement should only be needed if it was
  subsequently disabled. Source: `Application::Initialize` network callback.

## USB Wi-Fi provisioning and first image upload, 2026-11-10

- The user could not complete browser provisioning and requested configuration
  through USB. SSID `myHome` was provided in chat; the Wi-Fi password and sudo
  password were collected using separate secure input fields. No passwords
  were added to this repository or command arguments.
- The serial device had re-enumerated and lost its temporary ACL. Restored
  access for `alex` to `/dev/ttyACM0` with `setfacl` through sudo.
- Read the entire current 16 KiB NVS partition at `0x9000` into private backup
  `/home/alex/.local/state/nwsppr/wifi-usb/before.bin` before changing it.
- Used Espressif's NVS parser and generator from the pinned ESP-IDF 6.0 image.
  Preserved all four existing values, including two blobs, and added string
  keys `ssid` and `password` in namespace `wifi`, as expected by upstream
  `SsidManager::LoadFromNvs`. Validated CRCs and compared all decoded values
  before writing. The original blobs each had one chunk; a future tool must
  reconstruct multi-chunk blobs rather than copying chunks as separate values.
- Wrote only the NVS partition at `0x9000`, size `0x4000`. esptool reported a
  matching write hash. Firmware, OTA selection and photo storage were unchanged.
  The private resulting binary is `wifi-usb/after.bin`; it contains credentials.
  Temporary CSV/JSON files and both secure-input files were deleted.
- Boot log `/home/alex/.local/state/nwsppr/wifi-usb/boot.log` confirms the device
  found `myHome` on channel 7, obtained `192.168.100.137`, and automatically
  started the LAN HTTP server. This is a DHCP address and can change later.
- `GET /status` returned `ready`, `mode=lan`, and that IP. HTTP is reachable
  from the development computer at `http://192.168.100.137/`.
- Uploaded `assets/asuka-400x300.bin` with `POST /upload?format=bwry2bpp`.
  Image ID `ap00000074033`, 30,000 bytes, SHA-256
  `42c09aaf5d207c2d6d71205351b5d4a10806a7431e5bfabd9735edfc336cf278`.
  `GET /photo?id=ap00000074033` returned exactly the uploaded bytes.
- Set photo title to `Asuka - Evangelion`, disabled slideshow via
  `POST /settings` with `slideshow_interval=0`, and requested fullscreen display
  with `POST /photo/show`. All three returned `success=true`. The firmware
  callback selects the image and enters fullscreen gallery mode. Physical
  appearance is still awaiting user confirmation.
- Local upload receipt: `/home/alex/.local/state/nwsppr/asuka-upload.json`.
- Prefer HTTP for further operations. Opening the USB serial monitor resets
  this device and can interrupt the current screen or connection.

## EVA-01 image, 2026-11-10

- The user requested another four-color Evangelion robot image. Generated a
  recognizable EVA-01 illustration using the built-in image_gen tool, with
  armor recolored to the display's black, white, red and yellow palette.
- Files: `assets/eva01-400x300.png`, `assets/eva01-400x300.bin`, and exact
  generation prompt in `assets/eva01-prompt.txt`. Used the same conversion as
  Asuka. All four colors are present; all PNG/raw pixels match.
- Uploaded to `192.168.100.137`, image ID `ap00000277095`, 30,000 bytes,
  SHA-256 `bee672448e9c75f4b081c5da40afaf7a9872ab00bdad1cbfe42cb63e3f916ee9`.
  Readback matched exactly. Metadata update and `/photo/show` returned success.
  EVA-01 is now the requested fullscreen image; Asuka remains in the gallery.
  Slideshow remains off. Physical screen appearance awaits user confirmation.
- Upload receipt: `/home/alex/.local/state/nwsppr/eva01-upload.json`.

Restore, if needed, using the same esptool environment and the full original
backup at address zero. Confirm the serial device and permissions first:

```sh
rtk proxy /home/alex/.local/share/nwsppr/tools-venv/bin/esptool --chip esp32s3 --port /dev/ttyACM0 write-flash 0 /home/alex/.local/state/nwsppr/backups/note4c-20261110-original-16MiB.bin
```

## Transport informer planning, 2026-11-14

- The user now wants nearby tram/bus departures rendered by a server. Pressing
  the front BOOT button should wake the device, request a newly rendered image,
  wait for the response, display it, and return to power-saving sleep.
- A separate mode must support Wi-Fi configuration and connection checks.
  The user requested discussion and planning, not implementation or flashing.
- This changes the intended normal workflow from LAN push to device-initiated
  image retrieval. The earlier always-awake recommendation no longer applies.
- Local pinned board source maps BOOT to GPIO0 in
  `firmware/main/boards/zectrix-s3-epaper-4.2/config.h`. Espressif documents
  external-pin deep-sleep wakeup for ESP32-S3. Wakeup from this physical button,
  long-press behavior, and actual whole-board sleep current are NOT verified.
- Proposed first milestone: prove button wakeup, fetch a fixed 30,000-byte
  BWRY frame, complete panel refresh, then sleep and repeat. Reuse known panel
  code; decide the firmware scope after inspecting its sleep/startup path.
- Confirmed: Helsinki, tram and bus stops, a home server,
  and battery operation. On 2026-11-15 the user confirmed the home server runs
  Ubuntu Linux with Docker available. On the same date the user specified
  tram stops H0291 and H0290 with routes 5, 5T, 5H, and bus stop H1016 with
  route 21. These are user-provided public stop codes; provider IDs, route
  availability and directions have not yet been verified against HSL.
  Transport provider, setup gesture, timeouts,
  failure display, and final firmware architecture remain proposals.
- Setup sessions must generate a new SSID and password on entry. Show a Wi-Fi
  join QR code alongside setup instructions when feasible, plus readable
  credentials. Keep the same credentials across connection tests within that
  session: restore the AP after testing the home network and report results.
  A connection test is not a new setup session. RAM retention is the proposed
  implementation if tests do not reboot; persistence across reboot is undecided.
- Battery warning is required. Local board source implements ADC voltage reads
  and a voltage-derived percentage estimate in `ReadBatteryStatus`; accuracy,
  discharge thresholds and battery runtime have not been verified on the unit.
  Proposed: measure before Wi-Fi, include battery state in the image request,
  and provide a local low-battery screen independent of server availability.
  On 2026-11-15 the user accepted battery-only timer wakeups every six hours,
  without Wi-Fi, and a local low-battery warning. Thresholds need measurement.
- Candidate transport source: HSL Digitransit Routing API. Official production
  API documentation requires registration and an API key, to be held on the
  home server. No credentials requested and no API integration implemented.
- On 2026-11-15 the user added a Telegram bot interface: return the configured
  departures as text on request. Share transport fetching/filtering between
  bot responses and display rendering. Bot requests should not wake or update
  the NOTE4C. Proposed initial interface: /departures and an update button,
  long polling from the home server, and an allowed-user list. Bot token and
  allowed users are not configured; no bot has been created or messages sent.
- The user expanded Telegram scope: manage selected stops and directions,
  and request a test timetable image at 300 x 400 pixels. Plan a portrait
  layout with the physical device rotated sideways. Render at 300 x 400 for
  Telegram, then rotate losslessly to the panel's native 400 x 300 before
  BWRY packing; the correct rotation direction must be verified physically.
- Proposed: one shared persistent stop/direction configuration on the home
  server, used by text, image preview and the device's next request. Telegram
  controls should support adding/removing stops and selecting routes and
  directions from provider data. Keep route variants such as 5T and 5H exact.
  A preview request returns an image to Telegram; it does not wake the device.
  Configuration storage and bot interaction details are not implemented.

## Accepted product behavior, 2026-11-15

- Show the nearest three departures per stop, across its selected routes,
  ordered chronologically. No walking-time exclusion is currently requested.
- Portrait display has three stop blocks stacked vertically. Each block has
  three departure rows; show a dash for missing departures. Each departure
  includes its route and direction. Use provider direction text, with a
  manually configurable label override. Keep update time and battery at top.
- On update failure, replace the timetable with an error screen including
  time and battery. This must work locally when the server is unreachable.
  Distinguish failed-at time from last successful timetable update, so a failed
  request is not presented as fresh transport data. Exact wording is pending.
- Short BOOT press updates; approximately three-second hold enters setup.
  Setup sleeps after five minutes of inactivity. These gestures are accepted
  UX requirements, not yet verified hardware behavior.
- Telegram is initially for the user @alexander_litvinovich only. Use one
  shared persistent configuration, apply edits immediately on the server,
  and use them on the next device request. Secure numeric account-ID binding
  remains an implementation/setup step; the username alone is not configured
  authentication. No bot or token has been provisioned.
- Interface language is English, with Finnish stop names. Display local
  Helsinki time in 24-hour format, using Europe/Helsinki timezone rules.
- The user accepted the proposed battery warning behavior and six-hour
  battery-only checks. Verify voltage estimates, warning thresholds and actual
  sleep consumption before making runtime claims.
- Next useful work: hardware wake/sleep/battery proof and a portrait mockup
  with three rows per stop, followed by shared HSL fetching and Telegram UI.
  Implementation and flashing have not been performed in this planning phase.

## Implementation orchestration plan, 2026-11-15

- Detailed plan: `IMPLEMENTATION_PLAN.md`. The user requested Sol as orchestrator,
  Terra (spelled Tera in the request) and Luna as builders, and Astra as supervisor
  for critical questions and final checks. Verify model availability before
  delegation; no silent substitutions. No agents were launched to write the plan.
- At the very start of implementation request HSL and Telegram API credentials
  through secure input. The user can connect the device immediately for experiments.
  No secrets have been requested in the planning phase.
- Use TlgMe for user notifications through `/home/alex/.codex/skills/tlg/SKILL.md`
  and the `tlgme` CLI. After the user installed it, a test notification on
  2026-11-15 exited successfully with code 0. Human receipt has not been confirmed.
  Follow the skill's one-completion-message rule and interactive prompt flow
  when an answer is needed. Ordinary progress remains in the current conversation.

## Build started, 2026-11-15

- User invoked `$orchestrate build IMPLEMENTATION_PLAN.md`; chat language is English.
- Runtime capabilities confirm Codex models gpt-6.1-sol, gpt-6.1-terra, gpt-6-luna and gpt-6-astra. Sol orchestrates; final Astra review is required by the plan.
- Original 16 MiB backup SHA-256 was rechecked and matches the recorded digest.
- No /dev/serial/by-id directory was present at initial inspection. Device experiments await USB connection; no firmware has been flashed in this build.
- HSL and Telegram secure-input requests did not receive values. Live credentials, owner numeric-ID binding and home-server access remain pending.
- Next work: Terra inspects and implements the bounded firmware proof path; Luna prepares the synthetic portrait renderer. Hardware acceptance remains separate from compilation.

- User clarified this machine is the Ubuntu home server and connected NOTE4C by USB. Enumeration now matches the recorded Espressif device at /dev/ttyACM0. Docker server 28.5.2 amd64 is available. Host LAN address is 192.168.100.22, address stability is not yet established.
- Terra initial inspection made no edits/build. Panel read_busy timeout returns no status; final proof needs explicit refresh failure propagation and a reviewed power-off path.

- HSL and Telegram credentials were supplied through secure input and stored as private mode-0600 files under ~/.local/state/nwsppr/secrets, outside git. Temporary input files were deleted. No credential values printed.
- Serial ACL restored through secure sudo input; temporary password file deleted.
- GET /status confirms NOTE4C ready in LAN mode at 192.168.100.137.
- FRAME_CONTRACT.md records the initial versioned frame/HTTP contract, including validation, local device token and finite limits. Orientation is provisional until physically checked.

- Bot getMe verified @nwsppr_app. Private /start arrived from @alexander_litvinovich, ID 148776579; user explicitly confirmed that ID as the sole authorized owner. Binding saved privately for deployment.
- HSL routing v2 endpoint returned HTTP 403 using the supplied key; live HSL integration is pending investigation.
- Second Terra task returned without edits or compilation. Phase A is still unimplemented; next assignment will be reduced to a concrete driver patch/build.

- HSL retry with explicit nwsppr User-Agent succeeded, HTTP200. The earlier403 was transient or request-dependent, not proof of a bad key. Verified provider IDs H0291=HSL:1201403 Kaapelitehdas, H0290=HSL:1201402 Kaapelitehdas, H1016=HSL:1201132 Salmisaari. H0291 lists5/5T/5H, H0290 lists5/5T but not5H, H1016 lists21 alongside other routes. Preserve exact requested filters; no substitution. Evidence saved privately at ~/.local/state/nwsppr/hsl-stops-verified.json.

- Renderer native tests passed on Sol rerun, but visual inspection found SVG header overlap between update time and battery. SVG fallback and absolute sharp import still need correction for plan/reproducibility.
- Frame validator native C++17/OpenSSL compile with -Wall -Wextra -Werror and test passed on Sol rerun. ESP-IDF and device integration remain unverified.
- User explicitly accepted safe panel shutdown with no further display attempts after BUSY/SPI fault. Healthy-panel network/data errors still require local error screens. Astra constraints recorded in HARDWARE_PROOF.md; shared software interfaces in SERVER_CONTRACT.md.

- HSL adapter/config tests passed on Sol rerun: two native Node tests cover provider filtering/errors/time conversion and atomic revisioned configuration. Live adapter validation by Terra returned3departures for each configured stop. Code implements shared directionId filters across patterns; this applies labels to all matching route patterns at that stop.
- Full current16MiB readback started before informer experiments, private destination backups/note4c-before-informer-20261115-16MiB.bin. Completion/hash still need checking; this read resets the device as expected. No flash write performed.

- Browser renderer now passes3native Node tests on Sol rerun, including real Chromium screenshots for0..3stops and all-pixel PNG/frame comparison. Regenerated demo header visually checked without overlap. Text battery age restored; misleading renderSvg alias removed. Root .gitignore excludes node_modules/build/.env/logs.
- Firmware panel sequence native tests exist, but no integrated application binary; ESP adapter polling call still lacks hard deadline. No flash authorized by readiness checks yet. Initial proof will use a minimal ESP-IDF application reusing extracted known panel sequence, bypassing upstream UI/audio startup.

- Fresh full16MiB backup initially failedverify after app reboot. Audit localized changes toNVS sectors0x9000/0xa000 only. Refreshed first1MiB while held in bootloader, reconstructed snapshot and verified entire deviceMD5 before resetting: match=true. Verified backup backups/note4c-before-informer-20261115-verified-16MiB.bin,16777216bytes,SHA256a3324035b5a819161b76da6f354aa29ea23838a7a5b1ec83497f3941f9e1dbb4. Initial unverified backup retained separately.
- Live HSL->Chromium PNG and frame integration succeeded; private previews/live.{png,bin,json}. No device image update yet.
- Docker image built successfully. Audit found vulnerableSharp0.34.5; updated/pinned0.35.5 and npm reports0vulnerabilities. Rebuild stillneeded. ContainerUIDinitial1001; Dockerfile now builds/runs as hostUID/GID1000 matching privatefile ownership. Base image pinned by digest.
- Astra software phase review found malformedURL handler crash and missing render cancellation. URL guard fixed, deadline/render cancellation stillpending. Bot mutationtests stillpending. No deployment or flashwrite.

- Isolated GPIO wake proof built with pinned ESP-IDF 6 container. Artifact `~/.local/share/nwsppr/wake-proof-build/wake-proof.bin`, SHA-256 `21d88dae966bd3aee1af227944551a76395c9333feeab92a185706f0632a6be5`. Compilation and partition sizes verified; no device test or flashing. Setup and battery checks are placeholders, no panel/network/ADC integration. GPIO hold, wake, RTC deadline and power behavior remain unverified on hardware. Next step is independent review and hardware readiness checks.

- Telegram callbackflow tests corrected by Sol: dynamiccallbackdata evaluated at interactiontime, replacement test keeps3stops before replacing, revisions includeinitialsave. Six meaningful flowtests now pass for route/direction/label edits, confirmation/replacement, cancelled/expired callbacks, unauthorizedactions, persistedrestartoffset and stalelabelinput.
- First wake-only ESP-IDF application compiled. It has no panel/network/ADC. Sol added explicit USBserialJTAGconsole selection and active-lowLEDoff GPIO3high before readinessreview; rebuild/configcheckpending. Notflashed.

- Uploaded private previews/live.bin through known6.5.9-en.1 LANAPI as layouttest(snapshot11:38), IDap00000590861. All30000bytes readbackmatch, /photo/show success. Receipt ~/.local/state/nwsppr/timetable-layout-upload.json. Userphysicalportrait/readabilityconfirmationpending; this doesnot prove newfirmware.

- User confirmed the physicalscreenstillshowstheoldfirmwaremenu after timetable/photo/show. Therefore HTTPsuccess/readbackdidnotprovephysicaldisplay; portraitorientationremainsUNVERIFIED. No repeatdisplayclaim.
- Astra GPIOproofreadinessreviewrequired preloadingGPIO17/3 output levels BEFOREenablingoutput and powerinitializationbeforefirstlog. Sol fixedboth, rebuilt successfully. App159744bytes SHA2569dfba13a5ea5581a38d0d4f40f6f0152711326621d6d3a98f7ce133c31cfb5c1. GeneratedESP32S3/16MB/custompartition/RTCHRT/USBSerialJTAG/FreeRTOS100Hzverified. Sixpartitionentriesmatchverifiedbackupbyte-for-byte. FocusedAstrarecheckpendingbeforeflash.

- AstraapprovedboundedGPIO-onlyUSBproof after latchfix. Wroteapp0x20000only,esptoolreportedHashofdataverified. DuringhardresetUSBdisappeared andesptoolexited1withport-not-found, soflashwriteverifiedbutboot/sleepnotyetconfirmed. NoNVS/partition/imagewritesfromthisflash. Currentappintendedwake-proof0.1.0 ratherthan6.5.9-en.1; physicale-paperretainsoldmenu becauseproofdoesnotdraw.
- TemporaryUSBACLdisappearsacrossdeep-sleepUSBreenumeration. Narrowdevice-specificudevruleprepared;secure sudoinputrequestedforinstallation. Manualbuttonwake/logcapturepending.

- GPIOproofbootconfirmedbyUSBlogs: projectwake-proof0.1.0,ESP-IDF6.0. USBmonitorreconnectionscauseUSB_UART_CHIP_RESET,reset=11wake=0,evenwithDTR/RTSfalse. Stoppedmonitor; theseareNOTbuttonwakeproof. Userreportednoresponsevisible. AddingGPIO3LEDdiagnosticsforunobtrusivebuttonproof:3briefpulsesonshortpress,steadyLEDduringlongpresssetupplaceholder. Panelstilluntouched.
- Device-specificudevruleinstalled at/etc/udev/rules.d/99-nwsppr-note4c.rules for303a:1001 serial28:84:85:37:AF:D8 owneralexmode0660. Explicitreloadcommandlackedcachedsudo; deviceaccessonreconnectneverthelessworked.
- Finalcurrentsoftwaretestre-run26passed(server+rendererincludingbotflowsandrealChromiumpixelchecks). RendereruseslaunchServerwithdeadlineboundsand500mscleanupgracefollowedbyownedprocessgroupkill. Clientdisconnecttestpasses.
- IDF6usesPSAcryptoheaders; standalonevalidatorchangedfromremovedmbedtls/sha256.h toPSAhashAPI. NativeOpenSSLcheckstillpasses;IDFcompilepending. NetworkhelperdraftstillneedsboundedHTTPtransportandcompilefixes.

- Astraapprovedsoftwareforlocaldeployment/manualtests andGPIO3diagnostics forboundedmanualtests. RebuiltComposeimage05eb1f026b613913db5613f41c11195bb5b5a3031d22463cd2bc6245c9fce0c4,startednwsppr-nwsppr-1 bound192.168.100.22:8088. Health200. ContainerUID1000;fourprivatecredentialmountsreadable;datavolumewritable. LiveHSL->ChromiumHTTPframe30000bytesandSHAheadersverified;privatepreviews/deployed.bin. Dependencyinstallreports0vulnerabilities. Restartpersistencecheckinprogress.
- LEDdiagnosticGPIOproofSHA25606dae4ee70748637fac3522a4c2384d44de83fde6e020620800a15a79494d6e7 flashedapp0x20000only afteruserbuttonwake. Hashverified,esptoolexit0. Awaitinguserthreeblinkshortpresscheck. NoUSBmonitorrunning.

- UserconfirmedTelegramDeparturesandImagebotharrive. Dockerrestartpreservedexactconfigurationhashandnondecreasingpollingoffset;defaultrevision0threeconfiguredstops.
- UserreportednothreeblinksshortpressafterLEDflash. FlashendedwhileBOOTmayhavebeenheld;investigatingROMdownloadstatebeforedeclaringGPIOwakefailure. GPIO/power/currentbehaviorstillunverified.

- UserconfirmedsteadyLEDafterfour-secondfrontBOOTpress. SourceonlylightssteadilyonEXT0longpressbranch, sofrontGPIO0wake+longpresssetupentryarenowhuman-observed. Setupisstillloggingplaceholder,notportal. Leavingdeviceuntouchedtoobservefive-minuteexpiryandnextshortpress.
- ModemManagerisactiveonhost,butfilteredjournalhadnoport-probingentries;causalinterferenceNOTestablished. NoModemManagerconfigurationchanged.

- UserreportedLEDstilllitafter6minutes, sofive-minutesetupexpiryandreturntosleepFAILEDobservation. EarliersteadyLEDwasnotareliableproof oflongpressbecauseinitialLEDstatewasnotestablished;retractearlierinferenceofverifiedGPIOwake. Needrepeatwithcorrectpinmux/LEDdrive.
- SchematicconfirmsstatusLEDanode3V3/cathodeGPIO3,activeLOW. Currentproofusedgpio_set_directionwithoutgpio_configmuxselection;Soladdedexplicitgpio_configwithpreloadedlevels anddedicatedLEDupdatesmatchingupstreamhold_dis/set_level/hold_en. Diagnosticsetuptimeoutshortenedto10secforrepeatedtests;productionfive-minuterequirementunchanged. Rebuild/reviewpending.
- Localscreenbufferbugfixed:pixelwriterpacksdirectlywithclockwiserotationinto30000bytes. Addedcase-preservingASCIIglyphswithDejaVulicense;SSID/passwordcaseandpunctuationretained;QRbufferboundedversion10. Nativechecksandvisualhostpreviewpass;physicalQRscanpending.
- NetworkrawsockethelpercompiledandlinkedunderIDF6percompletedTerrareport;numericIPv4HTTPendpointonly,30sWiFiand30snonblockingHTTPdeadlines. On-devicefetchnotintegrated.

- NewGPIOmux/10secondproofSHA25691569ebe2908f3ec5dcd6d0d84b181621df318417f2a53c9a547a63e2d252d63 flashedafteruserBOOT+RESETdownloadentrywithBOOTreleased. Writehashverified/esptoolexit0. UserconfirmedinitialLEDoff, thennoshortpressflashesandnolongpresslight. Thusbuttonwake/gesturepathNOTverified. Preparing30sawakeGPIO0inputobservertoisolatebuttonreadfromdeepsleep.
- Astra clarified gpio_set_direction inIDF6alreadyselectsGPIOmux via gpio_output_enable; missingmuxwasNOTestablishedcause. gpio_config additionallydeinitializesRTCroute/configurespulls. Noevidenceofglobalholdfreeze/tickoverflow/RTCcausing5mindelay. Keepalltheseashypotheses,nothardwarefacts.
- Addedcandidate-configfetchAPItoexistingboundedclientforfutureWiFisetuptestswithoutNVSwrite;wifi_ok setafterDHCP,servererrorsseparate. IDFrecompilepending.

- AwakeinputobserverproofSHA256694259144e8b9e6ef96f0304ed181869e0d44c6cbf0faeb0b65e9a2797c49b8b flashedat0x20000,hashverified. It staysawake30safterreset anddrivesLEDfromGPIO0read. USBcapturecontained ROMboot0x20DOWNLOADandwaitingfordownload afterUSB_UART_CHIP_RESET. Thuscaptureitselfleftapplicationnotrunning; priorLEDobservationsunderthatconditioncannotestablishGPIOwakesuccess/failure. ClosedallserialcaptureandaskedphysicalRESETwithBOOTreleased,thenimmediatepress toobserveinputwithoutUSBaccess.

- WithallUSBcaptureclosed,userphysicallyRESETwithBOOTreleased,thenpressedfrontbuttonimmediately: LEDfollowedpress/releaseinthe30sawakeobserver. ThisverifiesGPIO0physicalinputandGPIO3LEDoutputwhileappactuallyrunning. Afterwaiting>=35s,userbriefBOOTproducedexactly3flashesandthenoff. SourcepatternisexclusiveEXT0shortpressbranchafterdeep-sleepwake;shortwakepathnowhuman-observedwithoutUSBinterference. Longhold10sexpiryandnextshorttestpending. Whole-boardsleepcurrentstillunmeasured.

- WithUSBclosedandtheappstartedbyphysicalRESET, userconfirmedshortEXT0wake3flashes;longholdentersLEDsteady;10sdiagnostictimeoutexpires;nextshortwakeworks. UseralsoheldBOOTthrough10sexpiry:LEDstayedoffafterexpiry, releasehousekeepingworked,andfinalshortpress3flashes. GPIOwake/gesture/heldreleaseproofNOWpassesobservedmanualtests. Thisdoesnotmeasurewhole-boardsleepcurrentorprovebatteryoperation. Preserveworkingproof ~/.local/share/nwsppr/firmware/wake-proof-tested-69425914.bin, SHA256694259144e8b9e6ef96f0304ed181869e0d44c6cbf0faeb0b65e9a2797c49b8b.

## Screen recording gate, 2026-11-15

- User requests notice before the next image update and a pause so they can record video. Do not trigger a panel refresh, request display, or boot/flash firmware that may draw until the user explicitly says they are ready to record. Continue offline builds/reviews/preparation. Announce the concrete upcoming screen action and wait for Ready; elapsed time is not readiness.

- Integratedappbuilt0.1.0-informer(allsharedmodules). Solfoundandfixedheld-buttonbatterytimerbug:timerchecksnowrunondueregardlessawaitingrelease,criticalwarningcantransitionlocally,andtimeralwaysrearms;clock-validflagclearsifRTCwalltimewaslost. Rebuildpendingnewhash. Theseintegrationfixesnotyetondevice.
- PreparedprivateNVSrehearsalfromverifiedbackupusingEspressifparser/generator,validatingentry/dataCRCsandreconstructingallblobchunks. Roundtripmatchedall7existingvaluesincludingbothblobs,andaddedinformerendpoint/token/panel_fault0. Candidate16384bytesmode0600;notwrittentodevice. FreshcurrentNVSreadandcomparestillrequiredbeforewrite. CSV/JSONareprivateandmustbedeletedwhenfinished.
- Recordinggateactive: noticeandwaitforReadybeforeanypanelrefreshorboot/flashdisplay-capableapp. Askeddownloadmodeforconfigurationonly;remaininbootloaderwithno-resetaftercommandsuntilrecordingready.

- FreshNVSreadcurrent.binmatchedvalidatedreferenceexactly. WroteONLYNVS0x9000..0xcfff,candidate16KiB,thenreadbackall16384bytesmatchedexactly. Preservedall7originaldecodedvaluesincludingcompleteblobs;addedendpoint/device-token/panel_fault0. Privatebeforebackupandreceiptinnvs-work;CSVdeleted. Commandsusedno-resetbefore/aftersoapplicationremainsstoppedinbootloader.
- AstraapprovedfirstboundedmanuallytriggeredUSBfetch/displaytest,NOTbattery/releaseacceptance. Sourcefrozenafterheld-batterytimerfix,rebuildappSHA256f87784bb6f126c7a85de80914ed4d5ed8f932a113c23013b3b559a4db5fdd673. Partitionentriesmatchbackup,16MBflash,16384mainstack. UserrecordinggateSTILLACTIVE;fullappNOTflashed/booted. NextstepannouncefirstrefreshandwaitexplicitReady.

- UserexplicitlyReady,recording forfirstdisplaytest. Flashedreviewed0.1.0-informerappSHA256f87784bb6f126c7a85de80914ed4d5ed8f932a113c23013b3b559a4db5fdd673at0x20000only(870144bytes);esptoolHashverified,leftinbootloaderno-reset. AskeduserphysicalRESETwithBOOTreleased,wait3s,briefBOOTtofetch/displaywhilerecording. NoUSBmonitor/reopenafterboot. Awaitingphysicalscreenresult;notyetclaimingdisplayed.

- Firstrecordedphysicalrefreshshowednewnwsppr-WiFisetupQRinsteadoftimetable. UserconfirmednwspprSSIDprefixandrecordingfinished. ThisprovesphysicalQR/localframe/panelpath,NOTtimetablefetch. EnteredROMdownloadwithuserhelpandreadNVSafterfirstscreen(no-resetafter),preservingQRimage. AllfourSSID/password/endpoint/tokenvaluespresentandexactmatchpreparedvalues,panel_fault0,last_successabsent,SDKcreatednvs.net80211. NoNVS/appchangesmadeafterinspection. Configurationmissingnotestablished;3sBOOTsetupgesturecouldalsoexplainQR. Nexttestquicktapwithsameapp/config,recordinggatebeforeanotherrefresh. Devicecurrentlybootloader,appstopped.

- Second recording attempt: user physically RESET with BOOT released, waited3s and briefly tappedBOOT; after60s screen unchanged. Server battery telemetry remained86minutes old, proving no newly accepted frame request. Cause unestablished; no USB port opened during attempt. Next inspect fresh NVS fault marker in ROM download before any retry. Recording notice/Ready required again before next refresh.

- Fresh settings-only read after second attempt: after-second-attempt.bin exactly byte-matches after-first-screen.bin; allfourconfigvalues unchanged,panel_fault0,last_successabsent. Device leftROMdownloadno-reset. Correction: stale telemetry excludes a newly committed telemetry record only, not rejectedHTTP orpreHTTPWiFifailure;60s doesnotboundWiFi30+HTTP30+panel120. Astra diagnosis requires observation ofruntimeNVS errors,retainedvetoes,branch,wakeconfig; nofaultguardclear orwaveformchange. Preparing separatelybuiltpanel-disabledLED/NVSdiagnostic variant before any furtherdisplaytrial.

## Screen update authorization amended, 2026-11-15

- User explicitly says: "you can update the screen if it's needed". This lifts the earlier recording-Ready pause for necessary implementation/testing screen updates. Continue within authorized bounded hardware scope; no need to request recording approval again. Diagnostics build remains the next step because the failed update cause is not established. Device remains in ROM download after read-only inspection.

- Astra approved bounded panel-disabled USB diagnostic. Sol keptGPIO6LOWatstartup,rebuiltSHA25621dc63b901194b2bbc67b99044db84bfab80cf35ec7e3b6314591166df26f364,size800496. ESP32S3/16MB/16KiBstack/USBconsole/100Hz,diagnosticON,andpartitionentriesverified. FlashedONLYapp0x20000;writehashverified,exit0,leftROMdownload. NoNVSwrite/clearbyhost. AskeduserphysicalRESETreleased,wait5s,shortBOOT,allow70s;observeLED,thenextractnonsecretdiagnosticring. Diagnosticstartupentrydigitalreadnotreliable;recordcommitsonlyatsleep;LEDpatternsnotproofsleeporfetchsuccess.

- Panel-disableddiagnosticphysicaltestpassed: userLEDflashesafterRESETandBOOT. Extracted8recordringcontained2boots: reset1/wake0 idle/configcomplete/veto0; reset8/wake2manualshortheld0ms/veto0/fetch0. NVSinit/open/all4keyqueries/faultread/ext0enable/timerenableallESP_OK. Config+panel_fault0preserved; battery4114mV/97pctuncalibrated,thresholdsabsent. Authenticatedservertelemetryfreshconfirmsrequest. ThisverifiesWiFi/HTTP/fullframevalidationinUSBdiagnostic,NOTdisplay;previousfailurecausestillunestablished. RestoringexactpreservedAstra-reviewedf87784bbappforboundedmanualdisplaytest,nohostNVSchangesorfaultclear.

- First physical timetable success: after restoringexactreviewedf87784bbappandverifiedapp-onlywrite,userRESET BOOTreleased,wait5s,shortBOOT;userconfirmedTimetable. Combinedwithdiagnosticvalidfetch, thisestablishesmanualUSBfetch/displaypipelineonourunit. EarlierQR/unchangedcauseunestablished. Portraitrotation/readabilityconfirmationpending. Batteryoperation,current,thresholdcalibration,6htimer,10cyclesandfaultacceptanceoutstanding.

- UserconfirmedphysicalportraitorientationUSBportrightsidewhenreadingupright,andall3stopblocks/rowsreadablewithoutclipping/overlap. Clockwiserotationisverifiedforourunit. Freshsuccessfuldisplayrequesttelemetry4112mV97pctestimate. NextboundedUSBfailuretesttemporarilystopsserver,manualBOOTshouldrenderlocalerror,lastsuccess/battery;restoreandchecksuccessfulrecovery.

- Serverofflinephysicaltestpassed: withComposecontainerstopped,userBOOTshowedlocalEnglisherrorscreenwithbatteryandlastsuccessfulupdate. Userhasnomeasurementequipment. Sleepcurrent,railvoltages,ADCcalibrationandruntimecannotbeverifiedhere;recordaslimitationsratherthanclaims. RestoringservicefornextBOOTrecoverytest.

- Serverrecoveryphysicaltestpassed: Composehealthyagain,shortBOOTwithoutRESETrestoredtimetable. Nooperatorfaultclearorreflashneededfornetworkfailure. NowtestinglongBOOTsetupQRphonejoin/read-onlyportal;newatomicprofile/CSRF/deadlineimplementationproceedsinparallelwithoutdevicewrites.

- UserphysicalQRscanjoinedAPandopenedportal. Useraskedwheredevicetokencomesfrom; itisalreadysavedprivatelyondevice/server, nosecretshown. Setupnowbeingchangedtoallowblankfieldsretainexistingsettings. Useraddedcaptiveportalrequirement:automaticphoneSign-inprompt/DNSandHTTPprobehandling. TerraimplementedDNS/DHCP/redirects,nativepacketcheckpassed;Solintegratingatomicsprofiles/nonce/deadline/blankfieldsandstateerrorhandling. Nochangesflashedyet.

- Combinedportalhardeningnativechecksprofilecodec/fallback,formsCSRF/blankretain/limits,batterystaleCritical/unknownrouting,andDNSmalformed/AAAA/EDNSpassed,includingASan/UBSanforDNS/forms. NormalanddiagnosticIDFbuildscompleted. Solcheckedfault-readerrorsinhibitpanel,retainslastsuccessRTCfallbackonpersistfail,andchecksbothwake-enableerrors. Portalstorescredentialpairsinsingleversionedblobs,preserveslegacykeys;blankformkeepssavedsensitivevalueswithoutGETexposure. PhysicalQRphonejoin/pagealreadyverifiedonoldbuild;newcaptivepopup/APrestore/atomicsnotyetdeviceverified. UserenteredROMdownloadforinstallation;freshprivateNVSbackupbefore-portal.binreadwithno-reset. Supervisorpreflightpending.

- Astraapprovedcombinedportal/statefixesforboundedUSBacceptance. RootverifiednormalSHA25635eb57f8413efebbdb5d3bfd74de6deb6815320ba30d5ba97464445103601ceb,size876080,diagnosticOFF,16MB/16KiBstack/100Hz,partitionentriesmatchbackup;preservedfirmware/informer-portal-35eb57f8.binoutsidegit. FlashedONLYapp0x20000,hashverified,leftbootloaderno-reset. Acceptancependingcaptiveopening/blankreuse/success+failureAPrestore/persistence. ReviewnonblockersDNSservicingpausesduringpaneldrawandthreshold-readerrorsdisablepolicy;mustfixlatterbeforeconfiguredbatteryprotection. Astraallowsbriefsupervised10batterycyclesafterUSBacceptance,notunattendedbattery,currentorcutoffclaims.

- Captiveportalphysicalacceptancepassedon35eb57f8: userRESETwait5s,longBOOT4s,newQRWiFijoin,phoneopenedsetuppageAUTOMATICALLYwithoutenteringaddress. NowtestingallblankformreuseofsavedWiFi/endpoint/token,same-sessionAPreturnandstatus.

- Combinedportal35eb57f8blankformphysicaltestpassed: same-sessionAPreturned,userstatusWiFiandserverpassedsettingssaved. Thisexercisessavedsecretretention,validatedprobe,andnewprofilewrites;postresetpersistencestillpending. NowbadSSIDtestusingnwsppr-test-missingwithotherfieldsblank. SolfixingAstraremainingbatterythreshold-read-errorvsmissingdistinctionoffline;noflashyetandthresholdsremainunconfigured.

- BadWiFiphysicaltestpassedon35eb57f8: fakeSSIDnwsppr-test-missingreturnedSameAPandstatusWiFifailedexistingsettingsretained. Nowfailedserverport1testwithotherfieldsblank. Offlinebatteryguardread-errorfixnativecheckpassed;normal/diagnosticbuildsstarted,nochangeondevice.

- Failedserverphysicaltestpassedon35eb57f8: endpointport1withotherfieldsblank,sameAPreturnedstatusWiFisaved/serverfailed/existingserversettingsretained. NowFinish+RESET+shortBOOTpersistencetest. NativeguardfixdistinguishesmissingthresholdkeysfromNVSerrors,blocksnetworkonconfigerror,localmanualerror;buildresultsbeingcheckedbeforelaterinstall.

- DuringFinish/resetpersistenceprompt,userfoundsetupAPalreadyoffwhileQRremainedandreportedbeinglate. Thisisconsistentwithinactivityexitande-paperretention,butFinishandexact5minexpiryNOTyetverified. AskedshortBOOTwithoutRESETtoverifyreturnfromsetupinactivity. Do notrecordFinishpassedfromthisobservation.

- UserconfirmedshortBOOTafterAPinactivityreplacedretainedQRwithtimetable. Integratedsetupexit/nextmanualupdateisobserved;exactfive-minutetimeandFinishbuttonremainnotmeasured. StartingAstra-approvedsupervised10manualbatterycycleson35eb57f8,USBdisconnected,reconnectaftereachcompletecyclebatch. Finite20minservertelemetrywatchstarted,count10accepteddevicerequests,noUSBaccess. Noequipment/current/runtime/cutoffclaims.

- TENbattery-poweredmanualrefreshesPASSEDon35eb57f8: userconfirmedall10withUSBdisconnectedthenreconnected. Finiteserverwatchrecordedexactly10newrequests,ADC4097..4100mV/96pctestimate; receipt ~/.local/state/nwsppr/battery-cycle-receipt.json. Thisestablishesshort-termbatteryoperation/GPIO17latchfunctionthroughobservedcycles,NOTcurrent/runtime/electricalrailaccuracy. NormalreturnapprebuiltEB48a52197c9e6b4cd79825edd787dcd7adff9ea572f5145243688e8632bfc33,size876368,OFF/OFF,partitionsandconfigverified,preservedfirmware/informer-production-eb48a521.bin. AwaitinguserROMdownloadforapproved60sectimerproofc7bbf9de;restoreeb48a521immediatelyafterrecordextraction.

- AcceleratedtimerproofNOWPASSEDwithfaultguardretained: rootmonotonicwait89.94safterstartupflashes;freshdiagnosticreset8/wake4,due1,branch4,battery4126mV,fetch-1,fault1/veto1,ext/timerenable0. Profiles/lastsuccessunchanged;receipt ~/.local/state/nwsppr/timer-proof-receipt.json. Normaleb48a521restoredimmediatelyapp-only/hashverified,ROMdownloadsafe. Actual6haccuracy/current/healthy-stateproductiontimerstillunmeasured. PreparedFRESHrecoverycandidatefromafter-timer-measuredNVSusingpinnedgenerator,CRC/canonicalcheckedONLYfault1->0allotherkeys/blobsunchanged,16384bytesmode0600;NOTWRITTEN. AstraapprovedoneboundedrecoveryconditionalEXPLICITUSERauthorization;requestednow. Earliercandidategeneration/validationwasinitiallypendingandthenverifiedbeforeanywrite;currentcandidateincludeslatestdiagnostics.

- UserEXPLICITLYAUTHORIZEDoneguardclearandonesupervisedUSBmanualupdate. FreshprewriteNVSbyte-matchedafter-timer-measuredbaseline;candidatehashverifiedandallsemanticsalreadychecked. WroteONLYNVS0x9000size16384;fullreadbackall16384bytesexactlymatchedvalidatedcandidate. Everyotherdecodedvalue/profile/diagnostic/lastsuccesspreserved. OneclearUSED;NOsecondclearauthorized. Normaleb48a521isinstalled,appstoppedROM. NextphysicalRESETBOOTreleasedinitializesRTCflags/GPIO6off,wait10s,thenONEshortBOOT,noRESETduringrefresh. Verifybackend/userstableoutputandlaterNVSguard0/newlastsuccessusingRESET-FIRSTROMentry.

- OneauthorizedrecoveryPASSEDoneattempt:backendrequest1794748199530,userstabletimetable;RESET-firstreadbackguard0,last_success1794748199advanced,profilesunchanged. Installednormaleb48a521verify-flashpassedapp0x20000. Receipt ~/.local/state/nwsppr/recovery-receipt.json. Nootherclearsperformed/allowed. UsernowaskedphysicalRESETtoleaveappoperatingandfreshsetupFinish->shortBOOTintegrationtest. Askedexplicitproductchoiceforwarningthresholdsunavailablecalibration:leavewarningsdisableduntilcalibrationORuserprovidesexperimentalvalues;awaitanswerbeforefinalscopeclaim.

- Finalnormaleb48a521: usercoldRESET->longBOOT->newQRphoneportal->Finish->shortBOOTreturnedtimetable. Finishandexitsleep/manualrecoveryNOWphysicallypassed. UserEXPLICITLYCHOSEleavebatterywarningsDISABLEDuntilcalibration;implementationplanscopeamended,configurablepolicyremainsimplemented/tested. FinalAstrareviewpendingbeforetaskhandoff. Normalappinstalled/verify-flashpassed/working;acceleratedproofflagsOFFOFF. Native8checksandserver/renderer26testscompletedsuccessfully;livecredentialscanprojectfilesclean.

## Final amended installation handoff, 2026-11-15

- Astra final review APPROVED with no blocking code defect. Two nonblocking stale documentation notes were corrected. Current normal firmware is eb48a52197c9e6b4cd79825edd787dcd7adff9ea572f5145243688e8632bfc33, 876368 bytes, app-only 0x20000, diagnostic/timer-proof OFF/OFF, six-hour production interval. Installed verify-flash passed and user Finish->BOOT timetable success confirms running behavior.
- Service healthy at http://192.168.100.22:8088, owner-only @nwsppr_app working. Node26 tests and native8 checks passed; dependency audit reports0 vulnerabilities. Live credential values were absent from project files; temporary plaintext NVS dumps/CSVs removed, private binary backups and nonsecret receipts retained.
- User explicitly deferred calibrated battery warnings; thresholds remain absent and warnings disabled. No calibrated cutoff, sleep-current, runtime, physical fault-shutdown safety or healthy-state six-hour timer claim. DHCP reservation forserver.22 remains unverified and documented. No further fault clear is authorized.
- Observed results: real manual timetable; portraitUSBright3blocksreadable; local offline error/nextBOOTrecovery; QR/WPA2/captive opening; blank reuse; negativeWiFi/server retention andsameAP; inactivity exit; cold-reset profiles; Finish exit; tenbatterycycles; acceleratedtimer/ADC underfaultguard; oneauthorizedguardrecoverywithstableimage/NVSguard0/newsuccess.


## Timetable redesign, 2026-11-15

- User accepted up to four distinct stops per screen, with fewer visible departures to fit. Implemented three rows per stop for one to three stops, two rows per stop for four stops; missing rows remain dashes. Telegram/configuration/transport now accept four stops; a fifth selection offers replacement.
- The reference SVG and supplied battery/update SVG icons were used for a single HTML table with shared column widths. Numeric text uses a bundled, licensed bold DejaVu Sans Mono font embedded into the HTML so Docker and host match. Header time/date aligns left and battery right; departure time/route/direction align right, stop names/countdown/notes left. The 300x400 portrait rotation and frame format are unchanged.
- Stop headers prefer a manual displayLabel of up to 20 Unicode code points, editable in Telegram Stops -> Stop label. Sending `-` restores automatic labelling. Otherwise use the common next stop across the visible departures, read from HSL ordered pattern stops; if missing or ambiguous use the public stop code. Route direction remains on each departure row. HSL live queries verified next stops for H0291=Ruoholahti (M), H0290=Crusellinsilta, H1016=Länsiväylä at verification time; these may change with route patterns.
- Remaining minutes use floor((departureAt-fetchedAt)/60), NOW at zero, red for NOW through 3m, yellow for 4..6m, plain for 7m+. Values are fixed at snapshot time until the next refresh. No countdown is invented without timestamps. Helsinki time/date uses Europe/Helsinki, including date rollover.
- Battery widget thresholds: 95..100 four black; 90..94 three black+yellow; 69..89 three black; 64..68 two black+yellow; 42..63 two black; 37..41 one black+yellow; 16..36 one black; 11..15 one yellow; 0..10 one red. Unknown shows outline and ?. Old telemetry retains its age note. This does not enable device battery warnings or change calibration/power behavior.
- Chromium LCD text antialiasing is disabled to prevent coloured fringes during palette conversion. Native screenshots and geometry checks cover 0..4 stops, shared columns, long text, footer/header fit, countdown boundaries, font loading and exact PNG/frame pixel agreement. All 32 Node tests passed in the final Docker image. Live HSL -> PNG -> 30,000-byte frame succeeded; physical readability of this new design remains awaiting user confirmation.
- Updated the existing Compose service on this Ubuntu server; persistent stop configuration SHA256 remained da4ddaaf782f28cf396fddb8107490ab8bd2b3752488f28c16927d8fd18712e0. Pre-change config backup: ~/.local/state/nwsppr/template-redesign/config-before.json. Previous image retained as nwsppr-nwsppr:before-template-redesign-20261115. No firmware write, USB interaction, fault clear or device-triggered refresh was performed.
- Synthetic previews: renderer/demo-preview.png and renderer/four-stops-preview.png. Template: renderer/template.js. Inline HTML preview sandbox was blocked by host AppArmor; ordinary Playwright checks and PNG inspection succeeded, and html_render displayed the previews.
- Next useful step: short BOOT or Telegram Image to check the new design; set manual stop labels if desired and add a fourth stop through Telegram. No hardware acceptance is claimed for this redesign until user confirmation.

- Follow-up: user requested white text in red countdown badges. Changed `.red` foreground to white, regenerated synthetic previews, and passed all 9 renderer checks. Rebuilt/redeployed the existing service; next BOOT/Image uses the new foreground.

- Typography follow-up: user requested Inter and a dotted header/table separator. Bundled official Inter Variable 4.1 WOFF2 with its OFL license, embedded it in the HTML, and retained bold monospace numeric text. Changed header border to 1px dotted. Regenerated three/four-stop previews; all 9 renderer checks passed locally and in Docker, including Inter regular/bold loading and shared-column/400px fit. Rebuilt/redeployed the service. New typography awaits physical screen confirmation; no device firmware changes.

- Numeric typography follow-up: user requested Inter for digits with equal-width numerals. Numeric fields now inherit Inter and use `font-variant-numeric: tabular-nums` plus `text-rendering: geometricPrecision`. Chromium per-glyph hinting otherwise produced 10/11px advances even with tnum; measured 0..9 widths now match. Removed the unused separate DejaVu font/license, updated docs and regenerated previews. All 9 renderer checks passed locally and in the final Docker image, including actual digit-width measurements and 0..4 stop layout. Redeployed existing service; no firmware changes.

- Template extraction follow-up: user requested a separate HTML design file and a simple template engine. Markup/CSS now live in renderer/template.html using pinned Mustache 4.2.0, which has no runtime dependencies. renderer/template.js only prepares bounded values, minute/battery states and trusted local assets. Ordinary tags escape external text; only local SVG/font assets use triple braces. Template is read/parsed at startup; editing the deployed Docker template requires rebuild/restart. README documents the syntax and preview command.
- Verified pre/post extraction on 0..4 synthetic stops: all five 30,000-byte frames were byte-identical, including empty rows, different battery states, captions, countdowns and hostile direction text. All 32 Node checks passed locally and in the final Docker image; browser checks also verify user/provider fields are text, not executable HTML or recursively expanded template tags. npm audit reported 0 vulnerabilities. Regenerated previews and redeployed service image c77ed71e01dce07d709ee3f65b3f191058038ee23d0d146563b3c5fc94a6da8a. No firmware or device-state changes. Next design edits should target template.html; use npm --prefix renderer run render:demo to preview them.

- Development watch follow-up: user requested automatic preview regeneration while editing. Added `npm --prefix renderer run render:watch`, backed by renderer/watch.js using only node:fs directory watches and node:child_process. It watches template.html, template.js, index.js, cli.js, icons and fonts; generated preview files are excluded. Saves are debounced and changes during a render are queued, so fresh CLI processes read current templates/assets without overlapping renders. Failed renders leave the watcher alive for the next save; Ctrl+C stops watching.
- Native Node --watch-path initially rendered and detected changes on this Ubuntu/Node24.19 host but lost further notifications after atomic file replacement. The final directory watcher was manually verified with a change during rendering, ordinary saves, consecutive atomic editor saves, invalid Mustache followed by correction, and no output-feedback loop. Original template and frame were restored exactly after the check. This is a local development command; no service deployment or device changes were needed. Generated HTML must be refreshed in the browser manually; browser live reload is not implemented. Next useful step: run render:watch while editing renderer/template.html, inspect generated demo/four-stop HTML and PNG previews, then rebuild the production container when the design is ready.

- Automatic column widths follow-up: user requested content-sized time-col, route-col and minutes-col. Changed template.html to table-layout:auto and auto widths for those columns, with direction-col consuming the remaining width. max-width:0 on direction cells and spanning stop headings prevents long text from setting the table intrinsic width; ellipsis remains. Rows still share one colgroup across every stop. Preserved existing user formatting and other styles. All 9 renderer checks passed locally and in Docker, including 0..4-stop fit, shared boundaries, longer-route expansion/remaining-direction shrink, and hostile long labels. Regenerated previews and redeployed the existing service; no firmware changes or physical screen verification in this step.

- Column spacing follow-up: user requested about 8px between columns. Applied 8px left padding to adjacent departure cells and removed the previous mixed 3/4px cell padding. Automatic shared column widths and right-aligned directions remain. Regenerated previews, visually inspected the four-stop PNG, and passed all 9 renderer checks including screen fit and auto sizing. Rebuilt/redeployed the service; no firmware changes.

## Setup UI planning, 2026-11-15

- User requested discussion and planning for a hardware-free setup-form simulator, USB configuration including server address/port, clickable device-scanned Wi-Fi networks, a template separate from firmware logic, and Notion/shadcn-like styling. No implementation or flashing requested in this turn.
- Source inspection: renderer already uses Mustache 4.2.0. Portal HTML remains inline in `firmware/informer/setup_mode.cc`; setup uses AP-only mode, has no scan route, and accepts a full numeric-IPv4 HTTP endpoint ending in `/v1/frame`. Existing USB console configuration does not implement a configuration command protocol.
- Proposed, not accepted: one offline-capable HTML/CSS/JS form shared by simulator, captive portal and localhost USB helper. Use existing Node Mustache at build time and embed generated assets, keeping firmware free of a second template engine. Template edits require a firmware build/flash to reach the device; independent asset updates are a separate scope decision.
- Proposed simulator has synthetic scan/test/save states and automatic browser reload. It verifies UI behavior, not captive detection, radio scanning, USB reset behavior or persistence on hardware. USB helper should bind to loopback and use a bounded firmware protocol plus shared validation/profile storage, never raw NVS flashing for routine setup.
- Open decisions: local-helper versus direct-browser USB access and host OS support; explicit USB setup entry and timeout; numeric address versus hostname/HTTPS support; whether USB can save an unreachable server; test/save and partial-success behavior; Wi-Fi security scope; source-level template separation versus independently updateable assets. Existing five-minute AP timeout and per-session AP credentials remain requirements unless revised.
- Next useful step after decisions: extract shared portal assets and build the simulator first; then add device scanning and USB protocol, followed by supervised hardware acceptance. Nothing in this planning turn verifies new device behavior.
- User clarified token UX: avoid manual token entry where possible; acceptable fallback is requesting credentials from the Telegram bot, formatted as monospace. User proposed a copy/paste connection string containing server address and token. No bot message or implementation requested.
- Proposed refinement: automatically supply the existing device connection settings from private deployment configuration when the USB helper runs on this home server. Other computers/captive setup accept one connection-string field, with an owner-only private Telegram `/connect` command returning the configured reachable LAN address, explicit port and device token as a code entity. This is the device token, never the Telegram or HSL key. Parse the pasted string locally into endpoint plus token; actual frame requests continue using the Authorization header and omit token query parameters. Do not navigate to the connection string or log/store it in browser history/storage. Reissuing `/connect` should not rotate the token. Address/port must come from configured advertised LAN settings, not a Docker-internal or localhost URL. These are proposals, not implemented behavior.
- Accepted scope update: postpone all USB setup/helper work. First implement captive-portal setup using a pasted connection string obtained from the owner-only Telegram interface, with the hardware-free simulator for styling. USB-specific decisions above are deferred.
- Accepted form behavior: keep entered SSID, Wi-Fi password and connection string until setup finishes. Scanning, validation errors, connection tests and failed tests must not clear inputs. Plan to restore the draft after page reload/rejoining the AP within the same live setup session; the session-scoped draft mechanism remains to be designed and must reconcile secret handling with the current no-secret-GET contract. A saved credential indicator is distinct from an unsaved entered draft. Expiry/new setup sessions end draft retention; no cross-reboot guarantee is proposed.
- Accepted password control: an eye icon button inside the Wi-Fi password field toggles visible/masked text without submitting, clearing or modifying it. Mask by default, restore masked state on page load, and give the button keyboard support and an accessible Show password/Hide password label.
- Next useful step: finish remaining connection/test/save decisions, then extract shared portal assets and implement the simulator, including draft retention and visibility-toggle scenarios. This remains planning; no portal code, bot behavior or firmware changed.
- User invoked `$orchestrate plan sup`. Detailed setup plan is `/tmp/nwsppr-setup-plan-pir8kyxl/plan.md`, outside the repository as required by the orchestrate skill. Codex runtime confirmed Sol orchestrator, Terra/Luna builders and Astra supervisor. Astra approved the revised plan after a fresh review; later implementation must also receive independent Supervisor approval. No implementation, deployment or device operations occurred during planning.
- Plan defaults, not newly claimed product approvals: keep current success-gated per-profile saves under a clearer Test and save action; numeric IPv4/HTTP connection strings with explicit port; session-scoped entered drafts in device RAM, never populated from saved secrets, recovered through a nonce-protected POST; shared Mustache assets generated before the IDF build; asynchronous AP+STA scan. Successful Wi-Fi can save even if the server fails. USB work remains deferred. Next useful step is a build invocation referencing the reviewed plan; physical scan/captive/draft acceptance remains a separate supervised stage.

- Setup build started from the approved temporary plan. Sol froze Portal protocol v2 in SETUP_CONTRACT.md and shared connection fixtures. Terra owns simulator/UI and firmware integration; Luna implemented owner-only monospace Telegram connection provisioning. USB setup remains deferred. No service deployment, real Telegram send, USB access or flash has occurred in this build. Initial local server/bot tests and the nine existing renderer checks pass; firmware integration and final Astra review remain pending.

- Setup software now includes shared Mustache portal assets, loopback simulator, v2 RAM draft/revision routes, password eye control, canonical connection strings, owner-only Telegram /connect and AP+STA scan support. Sol independently passed seven portal tests, native checks and 42 Docker server/renderer checks; the pinned production IDF build passes with diagnostic/timer flags OFF, 898800-byte image and 11147-byte embedded page. First Astra implementation review requires simulator fixes for stale async callbacks across sessions, body-time expiry renewal and draft writes during scanning. Those fixes and fresh review are pending. Production service/device are unchanged; hardware acceptance is pending. Simulator launched at 127.0.0.1:8091 because port8090 was already occupied, without disturbing its listener.

- Setup build final: Astra approved software-ready handoff after a fresh review. Fixed simulator expiry-after-body, old async scan/test results crossing reset, and scan-time draft parity; Sol and Astra independently passed all nine portal tests and native checks. Docker server/renderer suite passed42 checks; pinned production build passed with diagnostic/timer OFF. Firmware /home/alex/.local/share/nwsppr/informer-build/informer.bin, 898800 bytes, SHA256 0d603f82385be544253b0e62cba9444dc1015c1030a7c786a225da5958cf8951; embedded page11147 bytes once, app partition78% free. Nonsecret receipt /home/alex/.local/state/nwsppr/setup-portal-build.json. No production deployment, real bot messages, device access or flash. New portal radio/captive/rejoin/persistence/sleep behavior remains hardware-unverified.
- Use simulator at http://127.0.0.1:8091/ and /__controls; default8090 was occupied and untouched. To restart: rtk proxy env PORT=8091 npm --prefix renderer run setup:dev. Edit firmware/informer/portal/page.mustache, style.css and page.js; source changes reload the simulator after draft sync. Mustache assets are embedded at build time; device changes require a reviewed application-only flash. A scan failure/timeout disables subsequent scans until a fresh setup session, while manual entry/test remain available if radio cleanup succeeded. Next useful step: style the simulator, then authorize deployment and supervised hardware acceptance when ready. USB setup remains deferred.

- User requested LAN access to the simulator. Restarted only the task-owned simulator bound to 192.168.100.22:8091; root page, scenario controls and session endpoint returned HTTP200 through the LAN address from this host. Other-device access is not yet independently observed. Restart command: rtk proxy env HOST=192.168.100.22 PORT=8091 npm --prefix renderer run setup:dev. The prior localhost-only listener was replaced; production service and device unchanged.

- Portal UI follow-up: user supplied nwsppr_logo.svg, now copied byte-for-byte into firmware/informer/portal/logo.svg and inlined via Mustache. Replaced scan text button with accessible refresh SVG and CSS is-scanning animation, removed the scanning notice, added automatic discovery at page load with cooldown/resume handling, an empty state, and signal bars/secured-network locks sorted by descending RSSI. The network list scrolls and retains entered fields.
- Added a 40-network simulator scenario and raised firmware ScanResults capacity from20 to40 with a larger bounded JSON buffer. Eleven real-browser/contract checks passed, covering automatic/manual spinning, sorting, signal/lock icons, all40 selectable rows, empty state and existing draft/security/lifecycle cases; native checks and pinned production IDF build passed. Page21961 bytes, firmware909648 bytes, SHA25654b6b1fdd8a9da82613f318e7df006487ce1c962a698f634de99f84fe8b7c815. Receipt /home/alex/.local/state/nwsppr/setup-portal-40-build.json. Phone-width 40-row and empty screenshots visually inspected. This follow-up used no delegated agents; prior Astra approval applies to the prior software snapshot only. No firmware flashed or production service deployed.
- LAN simulator restarted at http://192.168.100.22:8091/ with SIM_NETWORKS=40, controls at /__controls. Restart: rtk proxy env HOST=192.168.100.22 PORT=8091 SIM_NETWORKS=40 npm --prefix renderer run setup:dev. Controls can select forty_networks or empty_scan, then reload the portal; scenario changes preserve the form draft and reset only the synthetic scan/cooldown. Next useful step: user style review, then separate deployment and supervised device acceptance.

- Wi-Fi editor follow-up: selecting a secured network now opens a separate password screen headed with its SSID; the plus icon left of refresh opens a native dialog with editable SSID/password. One shared editor retains draft fields and eye state masking, supports Back/close/Escape, and returns to main setup after Save. Server connection remains on the main page.
- Added distinct `/wifi/test` and `/wifi/save` routes in simulator/firmware. Wi-Fi-only test uses shared bounded association/DHCP networking with no frame/HTTP/server-token requirement and no profile writes. Save requires the acknowledged current revision to match a successful test and writes only Wi-Fi. Editing invalidates Save; failed tests and save failures retain values. Full `/test` still performs existing full test-and-save. GETstatus adds test_scope and wifi_tested_revision; Finish recognizes Wi-Fi-only saved drafts while protecting unsaved server drafts.
- Removed routine draft-save notices after reproducing click loss from layout shifts and an expiry notice being overwritten by a late blur callback. Fourteen browser checks now pass, including secured screen, manual modal, explicit save/no implicit persistence, stale/failed tests, modal expiry, draft restore, and earlier40-network/lifecycle/security regressions. Native checks and pinned production build passed; images of both new views inspected at390px. Receipt /home/alex/.local/state/nwsppr/setup-portal-wifi-editor-build.json, page29001 bytes, firmware918096 bytes, SHA256203d02141e78f3b59b8045259c043f39b81e56699a28e0f272908e8541b4b670. No firmware flash or production service change; no physical Wi-Fi-only acceptance claimed.
- Restarted only the task-owned LAN simulator on192.168.100.22:8091 with SIM_NETWORKS=40 for this update. The prior process was intentionally terminated. Next useful step: user UI review, then separately authorized deployment/device acceptance. USB setup remains deferred.

- Portal simplification follow-up: shortened connection helper to one sentence, removed unsaved Wi-Fi guidance and DEVICE SETUP header text. Footer now includes Better Tomorrow, currentYear linked to https://bettertomorrow.dev/ with target_blank and noopener/noreferrer; its typography/color inherit the inactivity footer. Mustache seeds the build year and browser JS refreshes it at load.
- Removed the manual SSID dialog, dialog-only handlers/styles and editor reparenting. Both scanned and custom networks now use the same dedicated editor page, with an accessible SVG-only Back button. Plus opens editable SSID/password; secured scan selection opens password entry. Back/Escape retain inputs, and test/save behavior is unchanged. Updated docs and browser tests; all15 portal checks plus pinned firmware compilation pass. Phone-width screenshots of overview and custom editor visually checked; no firmware flash. Receipt /home/alex/.local/state/nwsppr/setup-portal-unified-editor-build.json.
- The LAN simulator continues at192.168.100.22:8091 using its existing process; UI assets reload dynamically, so no backend restart was needed. An expired synthetic session may be reset for UI review. Next useful step: user styling review, then separately authorized device acceptance.


## Setup connection lifecycle revision, 2026-11-16

- User replaced success-gated Wi-Fi saving with independent Save and Test actions on the shared scanned/custom SSID page. Save persists Wi-Fi without testing. Saved networks expose Forget network and can reuse their stored password without returning it to the browser. Forget writes an explicit empty profile marker so legacy fallback cannot resurrect the connection; server settings remain intact.
- Test opens a disconnect/rejoin confirmation, draws CONNECTING plus SSID on the device, runs the bounded association/DHCP probe, restores the same AP credentials/session/draft and returns to the same SSID editor with the result. X-Setup-View retains scanned versus custom entry across reload. A test does not implicitly save a profile.
- Every usable AP start/restoration gets a fresh five-minute window. Editing, scans and polling do not renew it. At 30 seconds, a native dialog offers Add 5 minutes or OK. Extension adds five minutes to the current window and checks its generation; OK only dismisses the warning. An accepted test may outlast the old AP deadline and still restore a new window.
- Main Save setup now stores the Wi-Fi/server profile pairs before testing them, shows success or a persistence/Wi-Fi/server failure on the device, then sleeps without restoring the AP. Failed testing does not roll back intentionally saved values. The result screen explains one short press for update and a four-second round-button hold for setup. Production/diagnostic gesture threshold now matches four seconds. Final-save progress explains result/sleep rather than promising an AP restart.
- Simulator controls include near_timeout, restart_ap, saved_settings and synthetic success/failure outcomes; /__device and the controls page preview device text. SETUP_CONTRACT.md is now v3. USB setup remains deferred.
- Verification: all 20 portal protocol/browser checks and native firmware checks passed. Phone-width saved-network editor, disconnect confirmation and timeout dialog were visually inspected, along with decoded native progress/failure display frames. Pinned production ESP-IDF build passed with diagnostic/timer-proof OFF; only the existing deprecated wake-cause API warning remains. Artifact receipt: ~/.local/state/nwsppr/setup-portal-lifecycle-build.json.
- This revision is software-tested only. No USB access, firmware flash, fault clear or production service deployment occurred. Physical AP loss/restoration, phone rejoin, draft recovery, persistence/reboot, final screens, four-second gesture and sleep still need separately authorized device acceptance. Previous Astra approval applies to the earlier snapshot, not this revision. Next useful step: review the LAN simulator, then perform the supervised device acceptance sequence.

- Final lifecycle build artifact: 926624 bytes, SHA256 267ec073650459d54bfb31f9ccd1d4b0d8162edd5f795f1d303e3dfa795edbc3; embedded page 34202 bytes. Restarted only the prior task-owned simulator on 192.168.100.22:8091 with SIM_NETWORKS=40; page, controls, device preview and session routes returned HTTP200. LAN receipt is host-side verification, not independent phone access.


- Portal message/selection follow-up, 2026-11-16: removed the global Wi-Fi test success notice and kept the result only on the SSID editor as "WiFi connection successful". Expiry now clears secrets, hides the form/session footer hint and shows "WiFi setup timed out" with the requested five-minute explanation and four-second BOOT instructions. Both local countdown expiry and HTTP410, including an expired-page reload, use this screen. Timer behavior remains the accepted AP-window policy; the requested copy says inactivity.
- Selected scanned network now appears first with a Selected label; other rows retain descending signal order. A selected custom/unscanned SSID appears above the list with the same label and edit action; suppress the duplicate saved-network control for that SSID. Returning to overview resets list scroll to show the selected row. Selection survives rescans/reload.
- Verification: all20 portal browser/protocol checks passed, including result placement, timeout form hiding/reload, selected-first rescans/reload, custom label and remaining signal order. Standalone portal build and whitespace check passed. Selected-network and timeout layouts were visually inspected at phone size; 320/390px fit passed. Only shared portal assets changed; no device access, firmware flash or production deployment. Existing LAN simulator hot-reloads assets; next step is user review at http://192.168.100.22:8091/.


- Portal alert follow-up, 2026-11-16: removed the session-closing footer text and default "Save this network, or test it first." editor hint. A saved SSID now shows a persistent muted block below Save/Test with "Network saved. The device will try to connect automatically to it." and a link-styled Forget network action. Saving no longer repeats a global success notice. The block has no dismiss control, per explicit user clarification.
- Top notices have a right-aligned SVG cross with accessible Dismiss alert label. Dismissal hides the notice without changing fields or settings; repeated polling of the same message keeps it hidden, and a changed message can appear. Native test-result text and timeout screen behavior remain intact.
- Verification: all21 portal browser/protocol checks passed, including missing hints, persistent saved block, working Forget link, dismissal across repeated failed polls and new-message visibility. Standalone portal build and whitespace check passed. Saved-network/top-alert phone screenshots were visually inspected; 320/390px page fit passed. Shared UI assets hot-reload in the LAN simulator. No firmware flash or production service change; next useful step is user review.


- Portal action styling follow-up, 2026-11-16: Forget network now uses the --danger color token matching the existing #b42318 danger color, with no underline in normal or hover state. Removed the bottom save/test explanation and its obsolete JS visibility handlers. Main action labels are Save changes and Cancel setup; their row has a separator above it and wraps on narrow screens. Save/testing/cancel behavior is unchanged. Standalone portal build and 320/390px fit checks passed; action-row screenshot visually inspected. No firmware flash or production deployment.
- Action styling validation completed: all21 portal browser/protocol checks passed, including danger color/no underline on hover, renamed buttons, separator and removed helper. LAN portal returned HTTP200 with the updated assets.


- Save changes readiness follow-up, 2026-11-16: the primary action is disabled until a complete acknowledged draft differs from stored settings. Firmware and simulator resolve saved fields, parse the connection string and compare effective SSID/password/endpoint/token; only a save_ready boolean and matching draft revision reach the UI. Identical passwords or equivalent URL spelling are unchanged, reverting edits disables Save changes, and storage read errors fail closed. Wi-Fi Save immediately updates that stored comparison baseline. Saved secrets remain absent from GET/entered drafts.
- First setup requires an SSID/password plus valid connection string; a scanned open network is the password-free exception. Existing saved Wi-Fi/server data may be retained with blank inputs. Readiness cannot authorize pending/unsynced edits or bypass scan/test busy states. Updated final confirmation to the user's exact wording about Wi-Fi/connection string testing, device disconnection, on-screen results and sleep mode.
- Verification: all22 portal browser/protocol checks, native firmware checks and pinned production IDF build passed. Coverage includes first-setup missing fields, open Wi-Fi, unchanged/canonically equivalent/reverted settings, re-entered stored password, draft reload and baseline update after Wi-Fi Save. Updated SETUP_CONTRACT.md with readiness metadata. Receipt ~/.local/state/nwsppr/setup-portal-readiness-build.json. Restarted only the task-owned LAN simulator with40 networks; new metadata returned HTTP200. No device access, flash or production deployment; physical acceptance remains pending.


- Header/reset follow-up, 2026-11-16: replaced the refresh SVG with aligned circular-arrow paths. Added a right-aligned native details dropdown in the logo header with battery reading and Reset to initial settings. Battery comes from the existing setup-entry measurement; show percentage only when available, otherwise voltage/unavailable. Simulator reading is synthetic72%, not a hardware measurement or calibration claim.
- Reset requires an explicit confirmation describing saved Wi-Fi/server removal, discarded edits and sleep. Native ResetSetupProfiles writes empty version2 markers for both profile namespaces; both loaders suppress legacy fallback. Unrelated settings and retained panel/battery guards remain intact. Both commits are attempted; a partial storage failure reports reset_failed and leaves AP available for retry, with updated saved flags. Successful reset wipes drafts, stops HTTP/radio, draws SETTINGS RESET through the existing guarded panel owner, then sleeps. Browser inputs clear on acknowledgement. Cancel changes nothing.
- API: nonce/Host/Origin/body-guarded POST /reset with csrf only; new resetting phase. /session adds battery:{percent,millivolts}, negative values mean unavailable. Existing max18 URI handlers now cover16 routes. Updated SETUP_CONTRACT.md and portal README.
- Verification: all24 portal browser/protocol checks and native checks passed, plus final focused reset checks after browser input wiping. Pinned production IDF build passed. Native profile checks cover both deletion markers, legacy suppression, resaving and partial-write retry. Browser checks cover menu/battery, confirmation cancel, reset/sleep, partial failure/retry and unknown percentage fallback. Refresh/menu/dialog screenshots visually inspected; 320/390px layout fit passed. No device access, flash, production deployment or real profile reset; physical battery/reset/reboot/panel/sleep acceptance remains pending. The LAN simulator was restarted on192.168.100.22:8091 with40 networks. Receipt ~/.local/state/nwsppr/setup-portal-reset-build.json. Next step is user simulator review before separately authorized hardware acceptance.


- Apply/staged Wi-Fi follow-up, 2026-11-16: user clarified that only main Save changes persists profile edits. Replaced Wi-Fi Save with Apply, which validates the acknowledged Wi-Fi draft and returns to the overview without any NVS writes. Replaced /wifi/save with /wifi/apply in firmware/simulator and removed the obsolete Wi-Fi-saved revision and finish exception. Typing, Apply and Test retain draft values and leave stored profiles/comparison baseline unchanged. Forget network and confirmed reset remain explicit deletion actions.
- Root cause of the disabled main action: per-network Save immediately committed the changed password, so an unchanged/equivalent server string left no remaining difference against the stored baseline. Regression now covers changing a saved password, Apply, entering the existing connection string, observing enabled Save changes and completing the final save. First-setup Apply also leaves saved flags false. Saved-network alert appears only for an already persisted SSID; Apply no longer claims new data is saved.
- Removed border/background from the header ellipsis summary. All24 portal browser/protocol checks, native checks and pinned production IDF build passed. Coverage includes Apply navigation/staging, no implicit persistence on Test, canonical string comparison and borderless/transparent header style. Updated setup/network documentation. No firmware flash, device access or production service change. Restarted the task-owned LAN simulator at192.168.100.22:8091 with40 networks. Receipt ~/.local/state/nwsppr/setup-portal-apply-build.json. Next useful step is user simulator review; hardware acceptance remains pending.


- Silent Save validation follow-up, 2026-11-16: user still observed disabled Save changes. Initial live read showed an active draft with save_ready=false; the session expired before nonce-protected field diagnosis, so its precise failing field was not established and no entered secrets were printed. Reproduced a confirmed UI dead end using a filled connection string without explicit port: strict parsing silently disabled the action.
- Split dirty-state/completeness from validation. Metadata is now has_changes rather than save_ready: canonical valid values still compare with stored profiles, while incomplete/invalid edits count as changed. Browser requires filled Wi-Fi/connection fields or stored fallbacks and a synchronized revision, then lets Save proceed to validation. Invalid connection strings return invalid_connection before any profile write; the top alert explains pasting the complete bot string with address/port/token. Preserve all inputs for correction. No URL grammar or write-validation weakening.
- Verification: all25 portal browser/protocol checks, native checks and pinned production IDF build passed. New browser regression covers Apply, missing-port string, enabled action, explicit validation error/no profile writes, retained values, correction and successful save. Updated contract/README. Restarted only the LAN simulator on192.168.100.22:8091 with40 networks. No device flash or production deployment. Receipt ~/.local/state/nwsppr/setup-portal-validation-build.json. Next useful step: reload the fresh simulator session and review actual entered data if the problem persists, without sharing tokens in chat.


- Inline connection validation follow-up, 2026-11-16: user confirmed entering only the server address and asked for a visible validation message. Added danger-colored inline feedback below the connection textarea, with missing-port/token-specific wording, red field border and aria-describedby/aria-invalid. Validate on blur, restored nonempty draft and Save; after the first validation, correct/clear the message during input. An invalid entered value prevents opening final confirmation while keeping values intact; a blank value may retain a saved server profile. Placeholder now demonstrates the full address:port/?token format.
- Moved the existing JS parser into connection.mjs shared by simulator and the offline build; the build embeds local parser/message functions without runtime imports or external dependencies. Messages never echo the input/token, and existing strict format rules/firmware validation remain in place. Added the module to simulator source watching. Previous simulator session was expired before restart; no active draft was discarded.
- Verification: all25 portal checks and pinned production firmware build passed. Shared fixtures also check client validation; browser coverage checks address-only, missing token/port, no confirmation while invalid, input retention/reload and error clearing after correction. Phone validation screenshot visually inspected; 320/390px fit passed. No firmware flash or production deployment. Restarted LAN simulator at192.168.100.22:8091 with40 networks; user can reload for a fresh session. Receipt ~/.local/state/nwsppr/setup-portal-inline-validation-build.json. Next useful step is user UI review.


## Telegram connection string activated, 2026-11-16

- User requested implementing the Telegram connection-string feature. Source already contained owner-only /connect and Connect device handling from the earlier setup build, but the deployed image lacked connection-info.js and DEVICE_PUBLIC_BASE_URL. Activated that implementation in the existing nwsppr Compose service. The response contains the complete advertised LAN address/port and existing URL-encoded device token in exactly one Telegram code entity. Added link_preview_options.is_disabled=true and its test assertion. No token rotation or secret values in logs/chat.
- Access remains limited to numeric owner148776579 in their private chat. The command bypasses active/expired stop-edit dialogs and does not mutate stop configuration. Missing configuration yields a constant redacted error. Compose now advertises http://192.168.100.22:8088/ as verified against the published listener.
- Verification:33 server checks passed in the built Docker image, including authorization, exact monospace code entity, preview suppression, token reuse and provider wiring. Focused local connection/HTTP checks also passed16 tests before the final small preview option. Runtime connection provider was validated in memory against the actual mounted token and expected frame endpoint without printing the connection string. Telegram getMe verified @nwsppr_app; no real sendMessage was initiated by the agent. Human receipt awaits owner /connect invocation.
- Recreated only the existing nwsppr service using the private deploy.env and existing data volume. LAN/local /healthz returned HTTP200; configuration hash and device-token hash matched predeployment, and the polling offset was preserved. Private before-config/offset backups, prior-image rollback tag and nonsecret status receipt are under ~/.local/state/nwsppr/telegram-connect/. The previous image remains available. No firmware flash, USB/device access or display refresh occurred.
- Next useful step: send /connect to @nwsppr_app or open Settings -> Connect device, copy the monospace string into the setup simulator/device portal, and confirm the human-facing response. Updated portal firmware remains unflashed and hardware acceptance is separate.


## Repository checkpoint, 2026-11-16

- User requested committing and pushing accumulated changes. Scope includes firmware/proofs, transport server/renderer, captive setup simulator, Telegram connection provisioning, docs and example assets since the initial repository commit. Excluded Python bytecode/cache alongside existing node_modules, build, env and log ignores. Kept documented generated demo previews as examples.
- Precommit scan of all candidate files found no matches for live mounted device/HSL/Telegram credentials or encoded variants, private-key headers or Telegram-token patterns. Private backups, deploy.env and credentials remain outside this repository. Fetch from origin completed; push targets the existing tracked master branch. Existing validation results above remain the software/hardware evidence; this checkpoint does not flash a device or deploy further changes.
- Staged whitespace review found only intentional trailing spaces in translation replacement strings, upstream font-license text and generated HTML examples; retained these verbatim. The check with end-of-line whitespace excluded passes.

## Renderer countdown, 2026-11-16

- Hide the relative-time badge when departureAt is more than 3,600 seconds after fetchedAt; keep the scheduled time visible. Exactly one hour still shows 60m.
- Verification: renderer test suite passed, including the one-hour boundary. No device behavior changed or tested.

## Button audio proposal, 2026-11-16

- User requested quiet, distinct sounds for short BOOT clicks and long holds, immediately upon gesture recognition, and asked about concurrent playback. This turn is discussion/source inspection; no audio implementation, build or flash.
- Pinned upstream board source configures an ES8311 codec with I2S output, audio power GPIO42 and amplifier GPIO46. Informer startup currently disables both. Speaker output, quiet gain, startup latency and pop-free shutdown have not been verified on our unit.
- Proposed: one brief soft click on short-press release and a distinct slightly longer/lower click at the current four-second setup threshold, once per hold, with no subsequent short click. Deep-sleep boot and codec startup add latency; physical measurements are needed before promising immediate audible feedback.
- Use a small FreeRTOS audio worker notified without waiting by gesture handling, with embedded PCM and I2S DMA. Keep networking/display independent of audio success, use bounded playback/shutdown, and disable amplifier/codec before deep sleep. Timer and release-housekeeping wakes stay silent with audio off. No upstream voice/AI stack is needed.
- Next useful step for audio: a low-volume on-device playback/latency proof, including amplifier startup/shutdown pops and concurrent update/setup behavior, before integrating it into normal firmware.

- User invoked `$orchestrate plan sup`. Supervisor-approved implementation plan:
  `/tmp/nwsppr-button-audio-plan-q3OAXWzf/plan.md`. Codex roles resolved to Sol,
  Terra, Luna and Astra. A later build must resolve models again and require
  Supervisor review of implementation and final acceptance.
- Plan starts without prewarming: audio worker waits with hardware off, accepts
  a zero-wait gesture event and initializes only after existing ADC sampling
  completes or is explicitly skipped. Both cue types have recognition-relative
  deadlines and stale expiry. The existing codec adapter's 1000 ms write timeout
  needs resolution before integration. Quietness, actual latency, pops and sleep
  power remain physical acceptance items. Planning performed no firmware changes,
  build, device access or flashing; implementation requires a build invocation.

## Button audio build, 2026-11-16

- User invoked `$orchestrate build` against the approved audio plan. Sol
  orchestrated, Terra implemented and Luna added independent native checks.
  Astra's fresh final review approved software readiness after cleanup-error
  propagation and first-submission stale checks were fixed. Physical feature
  acceptance remains pending; no device access or flashing occurred.
- Added one FreeRTOS audio owner for manual BOOT gestures. Short cue is 30 ms
  at a 1 kHz triangular carrier; long cue is 60 ms at 500 Hz. Both use a short
  envelope, peak4096 PCM and fixed -20 dB codec volume request as conservative
  starting settings, not measured acoustic loudness. `kButtonAudioPeak` is the
  build-time calibration constant. Hold classification now uses monotonic elapsed
  time and retains the four-second setup threshold and quick-release wake path.
- Recognition notification has zero wait. Audio power/init waits for existing
  ADC sampling or explicit skip; network/setup do not join playback. Cold boot,
  automatic setup, timer checks, housekeeping and diagnostic images stay silent.
  Existing battery/panel/storage vetoes remain authoritative.
- Vendored only the Apache-2.0 ES8311 codec/volume subset of esp_codec_dev1.5.4,
  with original paths and11 verified source/license hashes. Direct Philips I2S
  TX uses zero-initialized, automatically cleared DMA. Four128-frame buffers
  have32 ms capacity at16 kHz; a40 ms final drain follows successful writes.
  I2C operations latch first failure, use short finite timeouts and a500 ms I/O
  budget. First submission rechecks the150 ms freshness window. These are
  software budgets, not measured audible or hard real-time guarantees.
- Shutdown separates cue failure from quiescence. Driver/GPIO cleanup errors
  prevent sleep; unresolved producers retain supply/pins. Permanent cancellation
  and amp-enable share a lock. Stop has its own500 ms wait budget and attempts
  PA-off before quiet-awake fallback. GPIO errors cannot establish physical
  mute. IDF teardown has internal unbounded waits; sole-worker ownership is the
  audited uncontended-lock assumption, not proof of a hard cleanup deadline.
- Native checks pass, including threshold/quick-release classification, cue
  freshness for short/long sounds, ADC state gate, no second cue, waveform
  duration/envelope, production lifecycle ordering/failure/cancellation and
  separate cleanup failure. Sol and Astra independently reran the native suite.
  Production, diagnostic and timer-proof builds passed in the pinned IDF6 image;
  whitespace checks passed. Existing wake API deprecation warning remains.
  Monotonic logs distinguish recognition, amp enable, first submission and
  action entry; submission is not audible onset.
- Reviewed app and hashes are recorded privately in
  `~/.local/state/nwsppr/button-audio-build.json`. Device checklist and timing
  limitations are in `firmware/informer/button-audio-README.md`. Next step:
  current explicit authorization for app-only flashing and supervised listening,
  onset/pops/concurrent update/setup and shutdown tests. The candidate includes
  the previously unflashed updated setup portal. Preserve actual installed-app
  rollback and all panel guards; do not clear faults for audio acceptance.

- The user explicitly authorized flashing the reviewed app and supervised sound
  tests, including the updated setup portal. This authorization persists; do not
  ask again for the same run. Preflight rechecked candidate SHA-256
  `e1097c288fcdad16a5be915effc49a4002a2d18ddfb92f8335980bb3eb8ef006`
  and all recorded source hashes: match. No Espressif USB device, ttyACM/ttyUSB
  port or `/dev/serial/by-id` entry was present. Asked the user to connect the
  USB data cable and enter download mode using RESET-first, then BOOT, release
  RESET, wait two seconds, release BOOT. No flash or serial operation occurred.
  Next: detect the device, restore serial ACL if needed, back up/verify current
  flash while kept in bootloader, check partition/OTA/panel guard metadata, then
  app-only write/verification. Existing panel-fault restrictions remain in force.

- User connected NOTE4C in download mode. USB identity matched the recorded
  unit and serial access was available without sudo. Saved current16 MiB flash
  privately as `~/.local/state/nwsppr/button-audio-device/before-16MiB.bin`,
  SHA-256 `5245fad3a37ac51c875e51285795f99bf970ab7ac8d0d8399e16ac17e6c3e46f`.
  esptool verified the entire backup against the device while held in bootloader.
  Pinned Espressif NVS parser checks passed; panel_fault=0, active OTA slot0,
  and partition bytes exactly match the build. The installed app partition was
  also extracted for rollback; private preflight/receipt JSON records its hash.
- Flashed reviewed audio app `e1097c288fcd…`,984448 bytes at0x20000 only.
  Write hash and a separate verify-flash both matched. Sent hard reset via RTS.
  No NVS/bootloader/partition write or fault clear. Startup behavior has not yet
  been observed. Asked the user for one short BOOT press and to report click,
  pops/delay and completed timetable refresh. Do not reopen serial during a
  refresh; earlier serial openings reset this unit. Sound/display acceptance and
  subsequent long-press testing remain pending. Private logs/receipt are under
  `~/.local/state/nwsppr/button-audio-device/`.

- First audio acceptance attempt: user reported no response and no display
  update. Server telemetry showed no new frame request. A single private serial
  capture then reported `USB_UART_CHIP_RESET`, `DOWNLOAD(USB/UART0)` and
  `waiting for download`, with no panic. Opening serial is itself a reset
  intervention on this unit, so this does not prove the pre-capture boot mode.
  All serial tools were closed. Asked the user to briefly press physical RESET
  with BOOT released, wait five seconds, then try one short BOOT press. No
  firmware/NVS changes or guard clears were made during this diagnosis. Physical
  reset/application startup and sound/display outcome remain pending.

- After physical RESET with BOOT released, the user confirmed timetable updates
  but no click. Server telemetry confirms a fresh request at15:45:32Z on
  2026-11-16. A subsequent attempt to open serial found no tty because the
  successful production wake had returned to sleep. No audio failure cause is
  established by these observations.
- Preparing a separately reviewed panel-free awake audio proof, permitted by
  the approved plan and existing flash/test authorization. It exercises the
  actual worker/ADC gate for five minutes without NVS/panel/network startup;
  logging identifies failure stage/first I2C error/stale cue and timing. No
  volume/format/deadline changes yet. User re-entered RESET-first download mode;
  fresh private64 KiB config snapshot CRCs pass and panel_fault remains0. The
  proof is not evidence of wake latency or concurrent timetable/setup behavior;
  restore production after audio diagnosis and repeat integrated tests.

- Astra independently approved awake proof artifact SHA-256
  `4999d9808ce649a65b127ba827d6bdab5ed30fcfe2e1dc84fe2c39fd0cb7d310`,
  237856 bytes. Clean proof/production builds and native checks passed. Flashed
  only0x20000 and independently verified matching digest; device currently has
  the temporary audio proof, not production. No NVS/guard writes. Continuous
  capture runs privately in `button-audio-device/audio-proof-live.log`; asked
  user to tap physical RESET with BOOT released, wait five seconds and make one
  short BOOT press. Screen is expected to stay unchanged. Need inspect diagnostic
  output and user sound report, then restore production after diagnosis. The
  proof remains awake after its test window and does not restore itself.

- User reported silence in the audio proof. The original serial reader
  disconnected on physical RESET/USB re-enumeration, leaving only ROM download
  output, so it did not capture the sound attempt. Replaced it with private
  `button-audio-device/capture-raw.py`, using raw read-only serial, no explicit
  DTR/RTS toggles, HUPCL disabled and automatic reconnect. Active capture session
  is90959, output `audio-proof-raw.log`,30-minute limit. Do not open another
  serial reader while it runs. Asked user to repeat physical RESET with BOOT
  released, wait five seconds and short BOOT, then report Done. Still no codec
  failure evidence; no speculative gain/format/deadline change or new flash.

- Raw capture succeeded after user repeated RESET/short BOOT: task1,
  ADC1084 us, amp enabled12902 us, first PCM submission12948 us, cleanup/end
  73204 us after recognition, stopped1, no errors. A second reset/gesture showed
  the same startup timing. User reported silence with the same worker. This
  establishes software progress/clean shutdown, not electrical/acoustic output.
  Closed the raw capture before further maintenance; do not assume session90959
  is still active.
- Preparing one-variable proof-only startup experiment after Astra diagnostic
  consultation: add200 ms after PA enable while I2S runs, with identical PCM,
  gain, format and drain. Proof first-write allowance becomes350 ms to cover
  this deliberate wait; production remains150 ms/no wait and all builds keep
  500 ms total I/O budget. Cancellation is checked every10 ms. Native tests and
  proof/production builds passed; fresh proof readiness review requested. This
  is an amplifier/codec settling hypothesis inspired by another board's measured
  behavior, not a NOTE4C measurement. No production latency requirement is waived.
  User asked to re-enter RESET-first download mode; awaiting readiness response.

- User confirmed download mode. Astra approved the200 ms settling experiment;
  flashed proof SHA-256
  `d28fe7b4caaca52763f802834d8ccc35612a8384c4f86a964034ac3a0f10863a`
  app-only at0x20000. Write verification and independent verify-flash matched.
  Device currently runs this temporary proof, not production. Previous raw
  capture was preserved privately before starting a clean reconnecting raw
  capture, session79077, output `button-audio-device/audio-proof-raw.log`.
  Asked user for RESET with BOOT released, wait five seconds, short BOOT, then
  report click/silence/pop. No gain/format changes, no NVS/guard write. Need
  inspect trace/user result and restore production after diagnosis.

- The user now hears a click in the200 ms settling proof. Raw capture recorded
  three successful short gestures: PA enabled around12.2–12.3 ms, first PCM
  submission220.037 ms, shutdown/end273.069–273.078 ms after recognition;
  ADC1.04–1.08 ms and stopped1. This supports startup settling as the cause of
  the silent short burst, but does not distinguish codec versus amplifier or
  establish its minimum required delay. Exact audible onset remains unmeasured.
  Asked user whether delay/volume are acceptable and to try a four-second hold
  for a distinct long click with no extra click on release. Production still
  has no settling interval; do not silently treat proof timing as acceptance of
  the earlier100 ms engineering target. Await user preference before integrating
  the changed timing into production.

- User explicitly accepted the observed delay and click volume. Production
  integration now shares the cancellable200 ms settle with proof, initial
  admission150 ms and first-write350 ms, total500 ms. Updated the plan with this
  accepted timing amendment; exact audible onset is still unmeasured.
- User said the long sound worked but sounded the same. Inspecting the actual
  trace showed NO long classification: holds2759,3709,3579 and2239 ms were all
  short. Sol proposed double-click waveform prematurely, then acknowledged and
  corrected that decision. Terra/Luna reverted only that proposed waveform/test
  change, preserving200 ms production integration and original30/60 ms cues.
  Any builds started during that temporary change are superseded: rebuild after
  final source is stable; do not flash them. Asked user to restart the diagnostic
  with physical RESET, wait five seconds and hold BOOT for six full seconds to
  hear the cue before release. Inspect actual classification before next edits.

- The next attempted long test still recorded short holds3229/3729 ms. Asked
  user to hold continuously for ten seconds using a timer and report whether
  sound happened while still holding. User confirmed it did. The trace now
  proves actual long classification at4009 ms, first PCM220.036 ms and
  shutdown293.087 ms after recognition, stopped1, with no extra cue recorded on
  release. Asked whether this actual long sound differs from the short click;
  await that answer before deciding if waveform changes are needed. Current
  installed proof is stilld28fe7b4caac; source retains original30/60 ms cues and
  accepted200 ms production settling integration.

- User confirmed the actual long cue sounds different and asked it a bit louder.
  Sol stated a long-only approximately3 dB increase; Terra set long PCM peak5792,
  preserving the accepted short samples exactly at peak4096. No waveform/rhythm
  redesign, codec volume request, format or duration change. Shared200 ms settle
  and150/350/500 ms admission/I/O policy remain. Luna's tests lock short samples
  with a checksum and check both peaks, modest gain ratio, envelopes, durations,
  timing, cancellation and cleanup. Full native checks pass on Luna/Terra reruns;
  production/proof/diagnostic/timer builds and whitespace checks pass. Fresh final
  software review is pending. Immutable final production candidate SHA-256
  `4bef1cfe20d363185f29ed9e52cf18e3802a0998a1bb0fa24a05df0d6af163e3`,
  985280 bytes, recorded in `~/.local/state/nwsppr/button-audio-final-build.json`.
  User is in download mode for restoration; capture closed. Do not flash until
  final review verdict, then app-only verification and normal update/setup tests.

- Astra approved final production software readiness, independently rerunning
  native tests and checking accepted timing, long-only gain, ADC gate, shutdown,
  main-task independence, silent wake paths and retained vetoes. Fresh current
  config snapshot CRCs pass and panel_fault=0. Candidate and all recorded source
  hashes matched. Flashed final normal app `4bef1cfe20d3…`,985280 bytes at0x20000;
  write hash and independent verify-flash both matched. No NVS/guard/bootloader
  writes. Final normal firmware is now installed; temporary proof is removed.
  Device was left in bootloader after verification for deliberate physical RESET.
  Asked user for RESET with BOOT released, five-second wait, then one short BOOT
  and completed timetable refresh. Need observe final short/update and louder
  long/setup on normal firmware; do not open serial during these refreshes.
  Final receipt: `~/.local/state/nwsppr/button-audio-final-build.json`.

- User confirmed final normal short click and timetable update both work.
  Server telemetry recorded the matching fresh device request at
  `2026-11-16T16:49:37.088Z` (battery values remain estimates). Asked for final
  normal long cue/comfortable gain, setup entry and no extra cue on release.
  Do not reopen serial or reset during setup display refresh. Final long/setup
  result and extended battery/fault checks remain pending.

- User expanded behavior: long cue should be louder again; a long BOOT hold in
  Wi-Fi setup must return to timetable mode. Sol stated long-only another small
  step and saved-settings fetch with unsaved draft discard; Save changes remains
  the persistence action. Terra implementing long peak8192/short4096 and explicit
  setup exit reasons plus a setup-only button watcher. Entry hold must be
  released before arming a fresh hold; one cue/request, no extra release cue.
- Astra architecture consultation requires safe points after active draw/probe,
  HTTP join before inspecting drafts, explicit queued Save claim ordering and
  preservation of completed Reset/Forget writes. Watcher latches during busy
  work without touching panel/network. Stop/join before return. Existing HTTP
  and network-probe cleanup errors must not destroy live callback context or
  permit a timetable fetch. Unsafe cleanup stays awake with context retained;
  no retries or fault clears. Main must handle the setup result rather than
  ignoring its previous boolean. Implementation/tests/review are in progress;
  current installed normal app remains4bef1cfe20d3. No new device action yet.

- Setup-return implementation candidate is compiled: `SetupExit` distinguishes
  Sleep/Timetable/Fault; main reloads saved profiles only on a clean Timetable
  exit and healthy existing guards. A setup-only watcher joins entry audio in
  its own task, waits for50 ms stable release, then recognizes one four-second
  hold. It acknowledges with audio and latches intent while main finishes active
  work; it never touches panel/network. New audio starts refuse active or unsafe
  workers. `DisableButtonAudio()` permanently blocks restart/cancels/attempts
  PA-off for unsafe fallback. Main joins watcher before teardown/return.
- HTTP mutation guard rejects work after exit intent. Queued Save/Test has an
  explicit claim point after HTTP join; committed writes remain. Setup/network
  cleanup errors no longer release context potentially owned by live callbacks:
  audio is disabled and the function stays awake preserving state. IDF teardown
  APIs remain unbounded internally; watcher2 s/audio500 ms budgets do not prove
  HTTP/driver bounds. Clean timeout/cancel draws terminal instructions; setup QR
  has a hold-to-timetable hint. Entry battery measurement is reused for exit cue.
- Native setup gesture/policy/update-veto tests and PCM8192/4096/short checksum
  checks pass. Production build passed candidate
  `aab4f7160b661bd9819ed5e045b3e6ec3ee3b1e31361eca12c3b1b55e00f6903`;
  final code review and other build variants are pending. Current device still
  has4bef1cfe20d3; new toggle/gain have not been flashed or physically accepted.

- Initial code review found one audio task-publication race: creation wrote the
  global handle outside its lock, so cancellation during creation could leave an
  unnotified waiter. Fixed by creating into a local handle, publishing/failure
  state under the audio lock and notifying a cancel received during creation.
  Focused tests and full native reruns pass. Fresh Astra review found no blockers
  in the fix, setup ordering or context lifetimes. All four post-fix IDF builds
  and whitespace checks passed; hard scheduling/driver-time guarantees remain
  outside the evidence.
- User confirmed RESET-first download mode. Current64 KiB configuration snapshot
  CRCs passed, panel_fault=0. Flashed reviewed app-only normal firmware
  `18670b7087567e1355db6ac665955eb3cc68294dd8df5304f03aa511596fb008`,987280 bytes
  at0x20000; write verification and independent verify-flash matched. No settings,
  partition, bootloader or guard write. Receipt/source hashes are private at
  `~/.local/state/nwsppr/setup-audio-toggle-build.json`. This is the currently
  installed normal firmware; all older candidates above are superseded.
- Asked user to test RESET, short update, long hold into setup, then a NEW long
  hold back to timetable, waiting for each refresh. Louder long cue comfort and
  physical mode round trip are pending. Read-only server request watcher
  session70151 writes `button-audio-device/toggle-requests.jsonl`; no serial
  monitor is open. Do not reset during refresh or touch private credentials.

- User confirmed on installed18670b708756 that both setup/timetable directions
  and sound work, including the louder long cue. Server observer corroborated
  short-update request at17:15:33.806Z and setup-return fresh request at
  17:16:55.421Z. No serial monitor or reset interrupted these refreshes.
  Requested final supervised battery check: unplug USB with timetable visible,
  five setup/timetable round trips, each refresh complete, then reconnect USB.
  Battery cycle result is pending. Dirty-draft/busy-probe physical races and
  electrical/fault-injection checks remain source/native coverage only.

- User confirmed all five requested battery-powered setup/timetable round trips
  passed, with comfortable sound and no extra click on release, then USB
  reconnected after the final refresh. Installed normal app remains18670b708756.
  Functional mode/audio and battery operation are now user-confirmed. Exact
  audible onset, electrical shutdown/current, calibrated battery limits and
  injected driver failures remain unmeasured; no runtime claims. Final evidence
  review is pending, no further device or source changes are planned.

- Final Astra evidence review approved the implemented functional scope with no
  blocking changes; all78 source hashes matched the reviewed build receipt.
  Current device firmware18670b708756 is verified and user-confirmed for short
  update, setup entry/return, comfortable distinct cues and five battery round
  trips without extra release clicks. Final receipt records approval and limits.
  No further source/device changes or background captures remain. Extended
  physical race/fault injection, exact audible onset, electrical shutdown/current
  and battery calibration remain unverified; this is not exhaustive hardware or
  unattended battery acceptance. Next useful work only if requested: those
  extended measurements/tests, or commit/review the current repository changes.

## PR complexity review, 2026-11-16

- PR #3 was rebased onto the current master, preserving its short AGENTS.md.
- Ponytail review removed unused pending-action enum choices, a redundant drain
  scope and repeated boolean lifecycle branches:20 fewer code/test lines with
  the same operation/cancellation order and unconditional cleanup. Native checks
  and whitespace checks passed. No device, flash or deployment operation.
