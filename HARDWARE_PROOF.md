# Informer proof constraints

Astra consultation on 2026-11-15 requires changes before device proof.
This is implementation guidance, not physical verification or final approval.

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
SleepManager::CanSleepNow. See AGENTS.md for checkout and original backup.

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
captive-browser, reconnection or persistence behavior. Complete the supervised
hardware checklist in `/tmp/nwsppr-setup-plan-pir8kyxl/plan.md` before claiming
physical acceptance. Keep the existing panel-fault and maintenance constraints.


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
