# Informer application

The updated build first generates the standalone setup page from
`../portal/page.mustache`, `style.css` and `page.js` using the renderer's pinned
Mustache dependency. Install `renderer` dependencies on the host before building.
The HTML is placed in the writable external build directory and embedded by IDF;
Node and internet access are not required inside the IDF compilation container.
See the portal README for hardware-free simulation and styling. Building does
not install the new portal on the device. New draft/scan behavior remains
unverified on hardware until recorded separately in HARDWARE_PROOF.md.

Run `./build.sh` with Docker available. Output is in `~/.local/share/nwsppr/informer-build`. The partition CSV matches the existing device layout; do not flash the generated bootloader or partition table. Build success is not permission to flash or evidence of device acceptance.

The application reads `wifi/ssid` and `wifi/password`, and `informer/endpoint` and `informer/token`. Provision endpoint and token separately. It never erases NVS. Battery limits are `informer/warn_mv`, `crit_mv`, and `hyst_mv` as signed 32-bit values. Missing or invalid limits disable the battery warning policy; the voltage and percentage estimates need physical calibration.

`informer/panel_fault` is set and committed before a waveform, and cleared only after panel shutdown succeeds. If set, or if a refresh was interrupted, all panel and network operations stay disabled. An operator must inspect and resolve the fault, then clear this key through a controlled USB maintenance procedure before another waveform. Resetting alone does not clear it. There is no recovery gesture.

On our USB-powered unit, GPIO wake, short/long gestures, release housekeeping in the proof, manual timetable fetch/display, portrait orientation, offline error/recovery, physical QR join, automatic captive opening, blank-setting reuse and failed-Wi-Fi retention have been observed. ADC values are received but uncalibrated. Ten battery-powered manual refreshes passed, with ten matching server requests. An accelerated 60-second diagnostic recorded timer wake and ADC execution under the retained fault guard without HTTP or panel work. Actual healthy-state six-hour behavior, electrical rail shutdown and consumption remain unmeasured. See `HARDWARE_PROOF.md` for the acceptance record.

## Panel-free diagnostic build

`./build-diagnostic.sh` builds with `INFORMER_DIAGNOSTIC=ON` into `~/.local/share/nwsppr/informer-diagnostic-build`. The default is OFF. It does not overwrite the reviewed production build. Do not flash or test until independent review and the user's current hardware authorization are satisfied. The user lifted the earlier recording pause on 2026-11-15.

The diagnostic follows the application's reset, wake, release, fault, battery and gesture guards. It skips all drawing and panel construction, setup/AP, and last-success writes. A permitted short update performs one existing bounded fetch; its pixels are discarded. It never clears a panel fault. It writes one `informer/diagnostic` NVS blob containing at most eight fixed records; no NVS erase is attempted. A full or otherwise unavailable NVS prevents recording. Six 120 ms LED flashes repeated with a one-second pause indicate a read/write/commit failure. Power must be removed to leave that failure loop.

LED is active low. One 120 ms flash marks startup; three 120 ms flashes mark a short EXT0 gesture; a long gesture lights steadily for two seconds; two 120 ms flashes mark a saved record and sleep preparation. Flashes have 120 ms off intervals. If both wake enables fail, the LED goes off and the device remains awake without further RF or panel work. The startup flash delays gesture sampling by about 240 ms, so measured hold timing differs from production. GPIO6 holds panel power off, matching normal application startup. These patterns and power behavior are not hardware verified.

Extract **only** the complete `informer/diagnostic` blob into a private file using a suitable NVS parser, then run `python3 decode-diagnostic.py /private/path/blob.bin`. Never pass a complete NVS image or parser dump to this decoder. The fixed-size decoder prints only record fields. `python3 decode-diagnostic.py --test` checks ring ordering and truncated input. Values of -1 mean the step was not reached. Reset/wake values, ESP error codes and fetch/battery enums use the ESP-IDF and source definitions. Branch: 0 idle, 1 release housekeeping, 2 manual short, 3 setup, 4 timer. Veto: 0 none, 1 panel/storage fault guard, 2 allocation, 3 critical battery, 4 battery alert. A setup branch can also have a veto. Pre-initialization retained fields are only meaningful when `pre_magic` is 1 and reset was not power-on. The record is committed only at sleep preparation, so a reset earlier in execution leaves no record for that boot.

Startup and fetch now use the same versioned profile loader. Missing settings can select setup on cold startup; configuration read failures do not masquerade as missing settings. Legacy string settings are still accepted when no profile blob exists.

The current battery decision governs this wake. Disabled thresholds do not keep a stale critical veto. With configured thresholds, a failed ADC read after a critical reading still blocks networking; a manual wake shows a local battery-check error. Wake-enablement failures are logged by numeric code. If both wake sources fail, the application stays quiet and awake rather than attempting a sleep with no wake source. Last-success persistence errors are logged, with the successful epoch retained through ordinary deep sleep as a fallback. Physical power loss can still lose that fallback after a failed NVS commit.

`./build-timer-proof.sh` builds a separate diagnostic image with `INFORMER_TIMER_PROOF=ON`; it changes the interval to 60 seconds and requires `INFORMER_DIAGNOSTIC=ON`. The timer branch records timer wake and battery data, but never fetches a frame or uses the panel or setup AP. Restore the production firmware after the supervised hardware proof. A 60-second check does not measure six-hour timer accuracy, battery current, or runtime.

Diagnostic query fields for SSID/password and endpoint/token now hold the shared profile-loader status; corresponding OPEN fields remain -1. They describe the selected profile, including the legacy fallback, rather than only the old individual keys.

A missing threshold key disables the unconfigured warning policy. Other threshold-read failures block networking and produce a local settings error on manual wake; they cannot silently disable a configured policy. This distinction has native coverage and an ESP-IDF build, but no injected physical NVS-failure test.
