# Original nwsppr implementation plan

Date: 2026-11-15. The implementation was handed over after Astra approved the
agreed scope. The measurement limits and battery threshold decisions are
recorded below.

This plan records the original requirements and workflow. See
[the README](../README.md) for current operation.

## Supervisor decision

The original build required Astra consultation on critical hardware questions
and an independent final review, as described in sections 2 and 10. The review
had to distinguish automated checks from observations on the device.

On 2026-11-15, the user accepted shutting down the panel safely after a BUSY or
SPI fault. Issue no further display commands to report that fault. Use a local
error screen for network and data failures when the panel is healthy.

## 1. Expected outcome

The NOTE4C runs on battery power. A short BOOT press wakes the device, connects
to Wi-Fi and requests a fresh timetable from the home server. The server returns
a ready-to-display frame. The device completes the refresh and goes back to
sleep. A separate setup mode configures Wi-Fi and tests the connection.

The server runs in Docker on Ubuntu. A Telegram bot provides text departures and
PNG previews and lets the owner change stops, routes and directions.

- Tram stops H0291 and H0290 use routes 5, 5T and 5H. Bus stop H1016 uses
  route 21.
- Show the next three departures at each stop across all selected routes, in
  chronological order. Apply no walking-time filter.
- Stack stop blocks vertically in a 300 × 400 layout, with three rows per stop.
  Each row has a route, direction and time. Use dashes for empty rows.
- Use the provider's direction label by default and allow manual overrides.
- Show update time and battery level at the top. Use English UI text, Finnish
  stop names and 24-hour Europe/Helsinki time.
- For a failed update, show a local error screen with battery level, attempt
  time and the last successful refresh time. Make the failure visible so the
  retained timetable cannot be mistaken for a fresh one.
- Holding BOOT for about three seconds opens setup. Five minutes of inactivity
  ends setup and puts the device to sleep.
- Generate a random SSID and password for each setup session. Keep the QR and
  printed credentials stable through connection tests within that session.
- Wake every six hours to check the battery. Skip Wi-Fi and panel work when the
  battery level is normal.
- Restrict Telegram to the owner configured in `TELEGRAM_OWNER=@username` in
  `.env`. Persist the numeric account ID on the first match and use it
  thereafter.

## 2. Team and orchestration

The request used “Tera” to mean Terra. Check availability of the exact models
before launching work and report any unavailable model to the user before
substituting one.

- **Sol, gpt-6.1-sol.** Coordinate phases and dependencies, request secrets,
  assign file ownership, settle contracts, integrate changes, operate the
  device, deploy and collect evidence.
- **Terra, gpt-6.1-terra.** Implement firmware, power management, button
  handling, provisioning, frame format, the transport adapter and the server
  contract.
- **Luna, gpt-6-luna.** Implement the layout, text output, Telegram interface
  against the agreed contract, Docker packaging, documentation and reproducible
  checks. Have Terra or Sol review device-critical decisions.
- **Astra, gpt-6-astra.** Consult on critical questions and carry out the final
  independent review. Leave routine implementation to the builders.

Sol assigns each task a deliverable, scope and acceptance criteria. Terra and
Luna work on separate files. Sol updates contracts after agreeing changes with
both builders. Child agents work without spawning children. Sol has exclusive
control of the device and serial port.

Terra can work on hardware while Luna builds the layout with synthetic data.
Once the contract is agreed, Terra can work on the server adapter while Luna
builds the bot. Start dependent work when its prerequisites are ready.

Use `delegate_task` for the specified models and settings. Call
`orchestrator_capabilities` once first and match the exact model IDs to its
output. Follow the returned `next` instruction. Create a fresh task for each
Astra review with the current diff, evidence and questions. Sol handles small
fixes directly. Open top-level threads only on request.

## 3. Start of implementation: credentials and device access

This is the first implementation phase. Credential requests, bot creation and
device flashing begin after planning.

1. Sol requests the Digitransit/HSL key and Telegram bot token through
   `request_secret`. If the user still needs to get them, explain how and keep
   working on independent checks and fixtures. Keep secrets out of chat.
2. Ask the user to connect the NOTE4C over USB. Check the current USB ID, port,
   permissions and installed firmware. Previous port names and permissions may
   have changed.
3. Check the private original backup and SHA-256 recorded in the project notes.
   Back up the writable partitions before experimental flashing and confirm that
   rollback is available. Keep NVS, passwords and private logs out of public
   output.
4. If an operation needs elevated access, try `sudo -n` for that command first.
   If it requires a password, use `request_secret` with `delivery=file` and pass
   it to `sudo -S` over stdin. Keep it out of arguments and the repository.
5. Confirm access to the home server, CPU architecture and a stable LAN address.
   Ubuntu and Docker are already confirmed. Continue local builds and checks if
   server access is pending.
6. Confirm the detected numeric Telegram owner ID separately. Restrict
   enrollment to the configured owner.

Keep secrets outside Git. Pass them to the container through private files or a
supported secrets mechanism. Keep tokens out of logged URLs and errors. Verify
HSL access and the bot's identity without exposing key values. The device
receives neither the HSL key nor the Telegram token.

This phase is complete when credentials are verified or explicitly marked as
pending, the device is identified, and backups and recovery are accounted for.

## 4. Phase A: button, sleep and battery proof

Terra owns this phase and Sol operates the hardware. Luna can build the portrait
layout with clearly marked synthetic data in parallel.

1. Read the existing startup, sleep manager, GPIO and four-color panel driver
   code. Use the NOTE4C driver for this panel.
2. Check BOOT/GPIO0 wake, hold and release. A button still held down must not
   cause another normal wake. Check power-on with BOOT held separately from
   deep-sleep wake because GPIO0 also selects the boot mode.
3. Add informer mode to the existing code. Reuse the working driver and disable
   background tasks the informer does not need.
4. Run a fixed-frame cycle through wake, fetch, validation, refresh, BUSY wait,
   peripheral shutdown and deep sleep.
5. Check battery voltage before Wi-Fi starts and under load. Treat the current
   percentage formula as an estimate until checked on the device.
6. With suitable equipment, measure whole-board current on battery in sleep,
   with Wi-Fi active and during refresh. Record the measurement as pending if
   equipment is unavailable. Runtime claims require measurements on battery
   power.
7. Check timer wake without a network request or panel refresh. Use a short test
   interval and six hours in production.

Complete at least ten consecutive manual cycles without a hang. Check short and
long presses and timer wake, and record observations and measurement limits.
Enter sleep only after refresh completes or a panel timeout has been handled
safely. A held button must not produce an endless active loop.

Consult Astra if BOOT conflicts with ROM download, power consumption is
unexplained, the panel behaves unsafely or flash partitions need to change.
Provide source, redacted logs, observations and concrete options.

## 5. Phase B: data and frame contract

Sol and Terra own the contract. Agree on it before integrating the bot.

- Store one set of stops, route and direction filters, and manual labels. Save
  changes atomically to a Docker volume. Use a configuration file for one
  device.
- Include stop code/ID, route, direction ID, display label, absolute departure
  time, prediction and cancellation status, and freshness in the departure data.
- Pick the next three matching departures at each stop. Match 5T and 5H exactly.
  Exclude canceled trips from ordinary departure rows.
- Distinguish empty schedules, provider errors and stale data. In the first
  release, surface fetch failures as errors.
- Return a ready binary frame in one bounded device request. Document the path,
  method, metadata, errors, size limits and local authorization.
- Send 30,000 bytes with four pixels per byte, most significant bits first.
  Black is 0, white 1, yellow 2 and red 3. Rotate the 300 × 400 portrait to 400
  × 300.
- Receive and validate the entire frame before changing the display. Send the
  format version, length and checksum and reject incompatible or corrupted
  responses.
- Set finite Wi-Fi, HTTP and panel timeouts after phase A. Every path ends in
  setup or sleep.
- Include the device's battery estimate in its request. For Telegram, show the
  last telemetry with its age, or `Battery: unknown`. Preview requests leave the
  device asleep.

Acceptance requires a written contract beside the code, a sample success
response, documented errors and a binary test frame. Renderer and firmware must
agree on orientation.

## 6. Phase C: HSL and server rendering

Terra owns HSL and HTTP. Luna owns layout after the contract is agreed.

1. Check the official Digitransit documentation and schema. Map H0291, H0290 and
   H1016 to provider IDs, names and directions. Check for 5, 5T, 5H and 21 and
   report discrepancies before changing any route selection.
2. Fetch schedules for all configured stops, including real-time and
   cancellation flags. Handle service days, midnight and daylight saving time
   transitions.
3. Use one departure selector for text and images. Bound and escape provider
   text and user labels.
4. Build the 300 × 400 HTML layout and make rendering reproducible in the
   container. Choose dependencies after checking the environment and pin
   compatible versions.
5. Check long Finnish names, ä/ö/å, three full stop blocks, empty rows and low
   battery. Keep directions readable without covering the time.
6. Convert to four colors, rotate and pack the frame. Use the same four-color
   image for the Telegram PNG.
7. Decode the frame in a test and verify all 120,000 pixels, dimensions and
   palette.

Acceptance requires converting a real HSL response into text, PNG and a
compatible binary frame. Handle provider errors explicitly, mark synthetic data
and include the fetch time in each snapshot.

## 7. Phase D: Telegram controls

Luna owns the bot. Sol checks access, persistence and integration.

- `/start` offers Departures, Image, Stops and Settings.
- Departures returns three text blocks and Image sends a 300 × 400 PNG.
- Search for stops by code or name. Let the owner select, add and remove them.
  Confirm removal in the UI.
- Let the owner select routes and directions and edit a direction label. Present
  actual provider options to avoid manual ID entry.
- Save changes immediately and atomically. Canceling an incomplete dialog leaves
  settings intact. Validate old buttons against the current configuration.
- The initial layout supports up to three stops. If the owner selects a fourth,
  offer to replace one of the three.
- Check the numeric ID on every command and callback. Accept controls only in
  the owner's private chat.
- Use long polling with orderly shutdown and duplicate-delivery handling. A
  restart must not replay completed mutations.
- Preview and settings requests leave the sleeping NOTE4C alone.

Acceptance requires text and PNG delivery to the owner, with filter and label
changes visible in the next response. Settings survive a container restart.
Unauthorized IDs and stale callbacks cannot change settings.

## 8. Phase E: Wi-Fi setup and production firmware

Terra owns the firmware. Sol runs the checks with the device and the user's
phone.

1. Start a protected AP with random credentials when setup begins. Display a
   black-and-white QR with a clear margin, plus the SSID, password and setup
   address. Scan the actual display.
2. Keep the session SSID, password and test result in RAM without rebooting. If
   a reset proves necessary, design session persistence first to keep the QR and
   credentials stable.
3. Accept the home Wi-Fi details and server address on the page. Before a test,
   explain that the phone will briefly disconnect and how to rejoin.
4. Check association, IP assignment and server reachability separately. Restore
   the same AP after both success and failure and show the result after
   reconnection.
5. Save a successfully tested home network and retain working credentials after
   a failed attempt. Distinguish an unavailable server from an incorrect Wi-Fi
   password.
6. Exercise missing Wi-Fi, DHCP timeout, offline server, invalid frame,
   interrupted download and BUSY timeout. The original plan called for local
   English error screens. The panel-fault amendment above governs display
   faults.
7. Include an attempt time on the local error screen when available. Show “Time
   unavailable” before clock synchronization. Keep the last successful timetable
   time across wakes and account for complete power loss.
8. Add early and critical battery warnings that work without Wi-Fi. Update the
   warning screen only when entering a warning state. Add hysteresis and clear
   the warning after charging. Choose thresholds from measurements.

Acceptance requires scanning the physical QR and completing setup on a phone.
Successful and failed tests restore the same SSID. A new session gets new
credentials. Each failure ends predictably without unbounded network attempts.

## 9. Phase F: deployment and end-to-end checks

Sol owns deployment and validation. Luna packages the service and writes
instructions.

- Run HTTP, rendering and the bot in one Docker Compose service. Split the
  deployment only if there is a demonstrated need. The first release needs no
  broker, database or public proxy.
- Store configuration and required telemetry in a volume. Configure restart
  behavior, bounded logs and a health check. Keep the endpoint on the LAN.
- Deploy to the home Ubuntu server and check DNS/IP reachability from the
  device, outbound HSL and Telegram access, and recovery after a server restart.
- Compare text, PNG and panel output for one timetable snapshot.
- Check physical orientation, font size and all four colors with the user.
- Change a stop in the bot, preview it and apply it with BOOT.
- Try an update with the server offline, restore the network and verify the next
  successful cycle. Check that settings survive power loss.
- Check sleep and the battery timer on battery power with USB disconnected. Use
  controlled simulated readings for low-voltage logic instead of deeply
  discharging the battery. Check physical readings separately with suitable
  equipment.

Automated checks cover HSL filters, time and empty responses, pixel packing, bot
authorization, atomic saves and corrupted frames. Compile the firmware and
observe physical behavior on the device.

## 10. Final Astra review

Sol gives Astra the exact revision and diff, contracts, build instructions,
automated results, the hardware test table and remaining limits. Keep secrets
and private dumps out of the review.

Astra checks the accepted requirements and declared assumptions, bounded
firmware paths to sleep or setup, power and GPIO0 safety, panel waits and
firmware recovery. The review also covers timetable time and filtering, the
distinction between empty data and errors, AP continuity, owner-only access,
token handling, parity between preview and frame, and honest battery and
freshness indicators. Astra checks which claims come from fixtures and which
have physical evidence.

Sol fixes defects and opens a fresh Astra task for any follow-up review with the
new state and a concrete list of fixes. Device observations and current
measurements still require physical tests.

The project is ready when the build is reproducible, live data and the bot work,
BOOT wakes the device for a timetable refresh and it goes back to sleep, phone
setup works, errors and battery are handled, rollback is documented, and
critical review findings are resolved. Record untested runtime or unavailable
instruments as limits.

## 11. Handoff

Sol records confirmed decisions and observations in the project notes. The
handoff includes Compose startup, acquiring and rotating keys, owner binding,
using the bot, Wi-Fi setup, troubleshooting, build/flash/rollback and
measurement results. Shell commands follow `RTK.md`. Keep secrets, toolchains,
dumps and large build outputs outside the repository.

For each phase, record implementation, automated verification, device
observations, user confirmation and pending checks separately.

## Accepted build amendment, 2026-11-15

The user chose to leave battery warnings disabled until calibration because
voltage and current measurement equipment was unavailable. The configurable
warning, critical and hysteresis policy was implemented and tested natively.
Physical low-voltage acceptance was deferred. The production interval remained
six hours, with only the accelerated timer/ADC diagnostic observed. Electrical
rail behavior and interrupted-waveform safety remained unmeasured.

The user requested and verified automatic captive-portal opening and lifted the
earlier recording pause for necessary screen updates. One explicitly authorized
operator recovery took place. Any further fault-guard clear requires fresh
authorization.
