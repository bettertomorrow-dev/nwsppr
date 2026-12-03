# Hardware evidence

## Requirements for the initial hardware proof

Astra set these requirements on 2026-11-15. The dated sections below record what was observed on the device.

- Informer startup bypasses Application::Initialize and normal board constructor
  side effects, including button services, audio, NFC, LED, gallery and LAN
  server. No panel constructor initialization on timer wake.
- Reuse known NOTE4C four-color command sequence and pin mapping. GPIO17 is
  battery power hold and stays asserted. GPIO6 is panel supply enable.
- One synchronous display owner. No normal refresh task in informer mode.
- All panel stages and SPI failures propagate explicitly. One absolute
  120-second panel deadline, not a new deadline per BUSY wait. No assert/reboot
  recovery for expected peripheral errors. Do not declare success or update
  last-success metadata until refresh, normal sleep command and power-off pass.
- On timeout/SPI fault, latch fault, issue no further controller commands,
  stop host SPI safely, gate GPIO6 off and remove driven highs/pull-ups from
  unpowered panel pins. Preserve off state through deep sleep. Never attempt
  a local error refresh after panel failure. User explicitly accepted this
  exception to the general error-screen requirement on 2026-11-15.
- Persist/retain operation-in-progress and fault markers. Timer/watchdog/software
  reset never retries a failed or interrupted display. Deliberate user recovery
  is required. Do not refresh repeatedly after faults or reset loops.
- Restore GPIO output configuration before releasing deep-sleep holds.
  Disable audio/amplifier/LED, stop peripheral producers before sleep. Do not
  confuse board VbatPowerOff with MCU deep sleep.
- GPIO0 ext0 low is normal wake. Read/classify button before networking.
  Wake cause counts a short press even if released before application samples.
  Continuous hold near three seconds enters setup once.
- Sleep release wait is bounded. If held, retain awaiting_release and use
  ext0 high. That housekeeping wake only debounces release and re-arms low;
  no HTTP or display. Preserve original battery-check deadline. A held button
  cannot indefinitely extend setup inactivity or cause a rapid boot loop.
- Timer checks battery every six hours with no Wi-Fi or panel initialization
  at healthy state. Battery thresholds are uncalibrated and must be documented.
- No automatic NVS erasure, no partition-layout change, no speculative runtime
  claims. Build and native tests do not establish hardware behavior.

Physical acceptance requires ten battery-powered update cycles, gesture and
held-release tests, timer no-radio proof, injected stage failures with stable
last-success timestamp, controlled fault recovery, GPIO17 hold verification,
and panel rail/interface safety. A current meter is needed for consumption
and runtime claims. USB operation alone does not prove battery behavior.

Source evidence: pinned upstream custom_lcd_display.cc read_busy and
EPD_TurnOnDisplay; board config/power BSP; Application::Initialize; main.cc;
SleepManager::CanSleepNow.

## Device observations, 2026-11-15

| Check | Result on our unit |
| --- | --- |
| GPIO0 input and GPIO3 LED | Observed with awake input proof |
| Short wake, long hold, release housekeeping | Observed with isolated GPIO proof |
| Validated Wi-Fi/HTTP frame | Diagnostic NVS recorded EXT0, no veto, fetch success |
| Manual timetable display over USB | Passed |
| Portrait orientation | USB on right with text upright; all three blocks readable |
| Server offline error | Passed, including battery and last-success text |
| Server recovery | Next short BOOT returned timetable |
| Physical QR scan and AP page | Passed |
| Automatic captive page | Opened automatically on user's phone |
| Blank fields retain saved settings | Connection succeeded and settings saved |
| Failed Wi-Fi test | Same AP returned; working settings retained |
| Failed server test | Same AP returned; working server settings retained |
| Profile persistence across reset | Verified by cold-reset recovery using saved profiles; Finish button exit and following timetable update passed |
| Five-minute setup inactivity | AP closed after inactivity; next BOOT returned timetable; exact duration unmeasured |
| Battery-powered cycles | Ten passed; user-confirmed and ten server request receipts |
| Timer wake/ADC | Accelerated 60-second diagnostic passed under fault guard, with no HTTP; actual six-hour accuracy unmeasured |
| Low-voltage warning and thresholds | Software policy tested; device thresholds absent |
| Sleep current, rail shutdown, ADC accuracy | Unmeasured; no equipment available |

These observations do not establish battery runtime, physical fault shutdown, or interrupted-write safety. The integrated USB acceptance firmware was `35eb57f8`; the later fix distinguishing threshold read errors from missing keys is installed and verified in normal firmware `eb48a521…`. Keep battery tests supervised, complete each refresh before the next press, and reconnect USB afterward.

Maintenance recovery in this session requires explicit user authorization for one fault clear and one supervised update. An interrupted setup refresh during BOOT-first ROM entry is suspected, not proven. Use RESET-first ROM entry. The prepared NVS candidate changes only the semantic fault key and is validated before any write. Do not clear a relatch or retry automatically.

One explicitly authorized recovery succeeded. The NVS guard was cleared once with all other values preserved, one manual request produced a stable timetable, and RESET-first readback confirmed guard 0 plus an advanced last-success timestamp. Normal application flash verification passed. The suspected maintenance interruption remains a hypothesis, and this does not establish physical BUSY-fault or interrupted-waveform safety.

The user confirmed Finish closed setup and the next BOOT returned the timetable on the final normal firmware. They explicitly accepted leaving battery warnings disabled until calibration. This installation does not claim calibrated low-voltage protection or unattended battery readiness.

## Updated setup portal, software checks only

The subsequent Mustache portal/simulator build adds connection-string setup,
session RAM drafts, password visibility and asynchronous AP+STA Wi-Fi scanning.
Native checks, browser simulator checks and the pinned production build pass;
Astra approved software readiness after an independent final review. No new
firmware has been flashed in this build. Earlier physical portal observations
apply to the installed legacy UI and do not establish the new scan, draft,
captive-browser, reconnection or persistence behavior. The next entry lists the setup checks pending at that point.


## Setup lifecycle acceptance pending, 2026-11-16

Software now implements independent Wi-Fi Save/Test/Forget, same-SSID editor
recovery after AP restart, a new five-minute window after each usable AP start,
a 30-second warning with five-minute extension, and final save followed by
Wi-Fi/server testing, result display and sleep. Setup entry now requires a
four-second hold. Browser/native checks and compilation do not verify these on
the NOTE4C. No device write or fault clear occurred for this revision.

For a separately authorized hardware run, verify saved-password reuse and Forget
across reboot, successful/failed Wi-Fi tests with the same AP credentials and
retained draft/editor, warning extension versus normal expiry, and final success
and failure result screens before sleep. Confirm short-press update and four-second
setup entry physically. Keep the existing retained panel-fault guard; a display
fault ends drawing immediately.

## Button audio, software readiness only, 2026-11-16

The button audio implementation passed native checks and pinned production,
diagnostic and timer-proof builds. Astra approved software readiness after a
fresh review of shutdown-error propagation and first-submission cue freshness.
No device access or flashing occurred. Earlier physical gesture/display results
do not establish behavior of this candidate, which also includes the unflashed
updated setup portal.

The [button audio checklist](BUTTON_AUDIO.md#supervised-device-acceptance) applies after
current device authorization. Confirm quiet/distinct30/60 ms cues, short release
versus four-second threshold, no cue on long release, actual audible onset,
power-switching pops, concurrent update/setup and silent timer/housekeeping.
Native lifecycle checks do not prove MCU scheduling, driver timeouts, GPIO power
isolation or sleep consumption. IDF internal teardown locks remain subject to
the reviewed single-owner assumption. A failed shutdown must select the awake
fallback, with no further amplifier enable and an attempted PA-off; GPIO failure
cannot prove physical mute. Preserve the current panel-fault and rollback rules.

## Audio diagnosis and production restoration, 2026-11-16

The initial normal app updated the timetable but was silent. A panel-free proof
recorded successful first PCM submission at13 ms and clean shutdown at73 ms,
which did not establish analog output. A reviewed one-variable experiment added
200 ms after PA enable, with I2S running and unchanged sound/gain/format. The
user then heard the click and accepted its delay and volume. Successful short
traces submitted PCM around220 ms and ended around273 ms; an actual long hold
was classified at4.01 seconds and ended around293 ms. User confirmed the sound
while holding differed from short. Several earlier attempted holds were below
four seconds and must not be counted as long-gesture acceptance.

The user requested the long cue a little louder. Final normal firmware keeps
short samples unchanged at peak4096 and raises only long to5792, about3 dB in
digital amplitude. Both modes now share the cancellable200 ms settling policy,
150 ms initialization admission,350 ms first-write cutoff and500 ms I/O budget.
The user-approved observed delay supersedes the original100 ms engineering
target. Exact audible onset, minimum settling time and the analog component
responsible remain unmeasured.

All four builds, native tests and final independent Astra software review passed.
Current panel guard was checked clear before restoring final normal app
`4bef1cfe20d363185f29ed9e52cf18e3802a0998a1bb0fa24a05df0d6af163e3` at0x20000.
Write verification and separate readback verification matched. No settings,
bootloader, partition or guard writes. Normal-firmware sound/update/setup and
new long level require final user observations; battery operation, injected
hardware failures and electrical sleep behavior have not been revalidated for
this final app. Physical acceptance is partial until those observations exist.

The user subsequently confirmed the final normal short click and completed
timetable update. Server telemetry corroborated a fresh request at
`2026-11-16T16:49:37.088Z`. Final long/setup and louder-long comfort remain
pending; no serial monitor was opened during the refresh.

## Setup return and final gain, 2026-11-16

The user requested another small long-only gain increase and a long hold during
active Wi-Fi setup to return to the timetable. App
`18670b7087567e1355db6ac665955eb3cc68294dd8df5304f03aa511596fb008`
was flashed app-only and independently verified after current guard=0/CRC checks.
Long peak is8192, short remains4096; short samples are locked unchanged by a
native checksum. The setup-only watcher requires entry release and a new hold,
plays one cue and latches a return request. Main finishes ongoing work, joins
setup ownership, discards unsaved draft and fetches using saved settings.
Native tests, all four pinned builds and fresh Astra review passed after fixing
audio task-handle publication during cancellation.

User confirmed both normal mode directions and sound work. Server observed
fresh timetable requests at17:15:33.806Z and17:16:55.421Z, corroborating initial
short update and setup return. Five battery round trips have been requested and
remain pending. Actual dirty-draft/claimed-write/busy-probe races, injected driver
failures and electrical sleep behavior are not established by this functional
check; their current evidence is native helpers and source review.

The user subsequently confirmed all five requested battery-powered round trips
passed, including comfortable sound and no extra click on release, and
reconnected USB after the last completed refresh. This verifies the observed
mode/audio behavior and repeated battery operation on the installed normal app.
It does not measure current, electrical fault isolation, exact audible onset or
runtime. Dirty-draft/claimed-write/busy-probe hardware races and injected driver
failures remain untested; native helpers and independent source review cover
their implemented policy. No further flashing or fault recovery was performed.

Final Astra evidence review approved the implemented functional scope with no
blocking changes and verified all78 source hashes against the build receipt.
The limitations above remain; approval does not establish exhaustive hardware
fault acceptance or unattended battery readiness.

## Application flash, 2026-12-03

The host verified a private 16 MiB backup against the device before writing.
The installed partition table matched the build, OTA slot 0 was active, and
the panel fault marker was clear. After operator confirmation, esptool wrote
the 987,904-byte production image at `0x20000`. Readback matched SHA-256
`443156b409653e51eb3a4c8b830edcf883aab15600b839560629731e0b2f8392`
and matched the backup byte for byte from the start of flash to the app
offset. The app-only write left photo storage outside the erase range.

The running server recorded a fresh authenticated frame request at
`2026-12-03T17:23:08.405Z`. The receipt establishes that the device reached
the server. Display output and the phone's Wi-Fi setup result require direct
observation.

The pre-flash application matched image `4cf70f9f48a0` from the separate
setup-screen worktree. That image had the redesigned join screen and Cancel
setup returned to the timetable. The production image built from the main
checkout replaced those changes. The source for the installed design was
recovered from the checkpoint that matches the original build receipt.

The corrected image combines the restored setup screen and Cancel behavior
with the audit fixes. Before flashing, the host verified a new private 16 MiB
snapshot against the device and confirmed the active slot and clear panel
guard. The application-only write at `0x20000` and independent readback matched
SHA-256 `2697f245d2e70e61a02dd59280558a2e83c86e1e472c4d4af6f4901b4d5de359`.
The flash region before the application matched the new snapshot byte for byte.
The server recorded a fresh authenticated frame request after the corrected
flash at `2026-12-03T17:30:44.907Z`.

On the physical device, the operator confirmed that the redesigned Wi-Fi setup
screen appeared and that choosing **Cancel setup** in the phone portal returned
the display to the timetable.
