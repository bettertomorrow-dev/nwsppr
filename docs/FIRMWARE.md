# Informer firmware

## Build and test

From the repository root, install the renderer's dependencies, build the
production application and run the native tests.

```sh
rtk proxy npm ci --prefix renderer
rtk proxy sh firmware/informer/app/build.sh
rtk proxy sh firmware/informer/test-native.sh
```

The build generates standalone HTML from the
[portal sources](../firmware/informer/portal), then embeds it in ESP-IDF using
the pinned Docker image. Output goes to
`${XDG_DATA_HOME:-$HOME/.local/share}/nwsppr/informer-build`. See the
[portal guide](SETUP_PORTAL.md) for simulator development and
[deployment](DEPLOYMENT.md#firmware-and-device-setup) for application-only flashing.

Native tests cover frame validation, panel failure propagation, battery policy,
profile encoding and fallback, form validation, captive DNS, local-frame
bounds and diagnostic decoding. See [hardware evidence](HARDWARE_PROOF.md)
for observations on the device.

## Fetch and frame validation

The application loads versioned Wi-Fi and server profiles from NVS without
writing them. When a profile is absent it can fall back to the legacy
`wifi/ssid`, `wifi/password`, `informer/endpoint` and `informer/token` keys.
Explicit deletion markers suppress fallback and storage errors are distinct from
missing settings. An open network uses an empty password.

`fetch_frame` owns the default event loop and Wi-Fi. Association/DHCP has
30 seconds. The HTTP stage gets another 30 seconds, including any Wi-Fi
reconnection. Transient link and socket failures can retry within the
current stage deadline. Invalid responses end the fetch. HTTPS, DNS
names, redirects and compressed responses are unsupported. The URL must specify
a numeric IPv4 address, an explicit port and the `/v1/frame` path. The server
closes the connection after its response. Headers are limited to 4,096 bytes.
The client rejects transfer encoding, duplicate required headers, and truncated
or extra body bytes. `test_wifi_with_config` uses only the association/DHCP
step, without reading a server token or sending HTTP.

The client silences ESP-IDF Wi-Fi diagnostics while applying credentials. If
network teardown fails, it keeps the callback context alive and stays awake
without starting new work.

`FrameValidator` takes response headers in `begin` and body bytes in `write`.
Use the caller-owned 30,000-byte buffer and snapshot time only when `finish`
returns `FrameError::ok`. Snapshot times must fall between 2020 and the end
of 2099 UTC. That range checks plausibility. ESP-IDF uses the Mbed TLS PSA
hash API and native tests use OpenSSL. See the [frame contract](FRAME_CONTRACT.md).

## Panel transport and fault guard

`panel_sequence.cc` follows the pinned upstream SSD2683 four-color sequence.
`panel_esp.cc` drives SPI mode 0 synchronously over GPIO, MSB first. Panel
operations share a 120-second deadline. The sequence stops at the first
failure and attempts shutdown without issuing further commands. The native
test injects a failure at each panel operation and checks this behavior.
On the next initialization, the GPIO driver preloads pin levels and selects
GPIO mode before releasing any holds left by shutdown.

The application commits `informer/panel_fault` before starting the waveform and
clears it after successful panel shutdown. A retained guard suppresses panel
and network work after a failed or interrupted refresh. Reset and button
gestures cannot clear it. A maintenance clear requires new explicit operator
authorization. See [fault recovery](DEPLOYMENT.md#fault-recovery-and-battery).

## Battery policy

`MeasureBattery()` runs before Wi-Fi and on battery timer wakes. It averages
ten ADC1 channel 3 (GPIO4) samples at 12-bit resolution and 12 dB attenuation,
using curve fitting and the upstream factor-of-two divider. A failed
measurement returns -1 for voltage and percentage. The percentage is an
estimate and charging state is unknown.

Leave warnings disabled until calibration. The policy reads signed 32-bit
`informer/warn_mv`, `informer/crit_mv` and `informer/hyst_mv`. Critical must
be positive and lower than warning. Hysteresis must be nonnegative and its sum
with the warning threshold must fit an int. Missing or invalid thresholds
disable warnings. A threshold read error blocks networking and produces a
local settings error on manual wake. With valid thresholds, a failed battery
reading after a critical result still blocks networking.

Entering warning or critical triggers an alert once. Recovery requires
exceeding the relevant threshold plus hysteresis. An unknown reading leaves
the previous known state intact. The six-hour production timer and low-voltage
policy have software checks. See [hardware evidence](HARDWARE_PROOF.md) for
the accelerated timer observation and outstanding measurements.

## Panel-free diagnostic build

Run `rtk proxy sh firmware/informer/app/build-diagnostic.sh` from the repository root. It enables `INFORMER_DIAGNOSTIC` and writes to the separate `informer-diagnostic-build` directory under the same data directory. Follow the [deployment procedure](DEPLOYMENT.md#firmware-and-device-setup) before flashing.

The diagnostic follows the application's reset, wake, release, fault, battery and gesture guards. It skips all drawing and panel construction, setup/AP, and last-success writes. A permitted short update performs one existing bounded fetch; its pixels are discarded. It never clears a panel fault. It writes one `informer/diagnostic` NVS blob containing at most eight fixed records; no NVS erase is attempted. A full or otherwise unavailable NVS prevents recording. Six 120 ms LED flashes repeated with a one-second pause indicate a read/write/commit failure. Power must be removed to leave that failure loop.

LED is active low. One 120 ms flash marks startup; three 120 ms flashes mark a short EXT0 gesture; a long gesture lights steadily for two seconds; two 120 ms flashes mark a saved record and sleep preparation. Flashes have 120 ms off intervals. If both wake enables fail, the LED goes off and the device remains awake without further RF or panel work. The startup flash delays gesture sampling by about 240 ms, so measured hold timing differs from production. GPIO6 holds panel power off, matching normal application startup. These patterns and power behavior are not hardware verified.

Extract **only** the complete `informer/diagnostic` blob into a private file using a suitable NVS parser, then run `rtk proxy python3 firmware/informer/app/decode-diagnostic.py /private/path/blob.bin` from the repository root. Never pass a complete NVS image or parser dump to this decoder. The fixed-size decoder prints only record fields. `rtk proxy python3 firmware/informer/app/decode-diagnostic.py --test` checks ring ordering and truncated input. Values of -1 mean the step was not reached. Reset/wake values, ESP error codes and fetch/battery enums use the ESP-IDF and source definitions. Branch: 0 idle, 1 release housekeeping, 2 manual short, 3 setup, 4 timer. Veto: 0 none, 1 panel/storage fault guard, 2 allocation, 3 critical battery, 4 battery alert. A setup branch can also have a veto. Pre-initialization retained fields are only meaningful when `pre_magic` is 1 and reset was not power-on. The record is committed only at sleep preparation, so a reset earlier in execution leaves no record for that boot.

The current battery decision governs this wake. Disabled thresholds do not keep a stale critical veto. With configured thresholds, a failed ADC read after a critical reading still blocks networking; a manual wake shows a local battery-check error. Wake-enablement failures are logged by numeric code. If both wake sources fail, the application stays quiet and awake rather than attempting a sleep with no wake source. Last-success persistence errors are logged, with the successful epoch retained through ordinary deep sleep as a fallback. Physical power loss can still lose that fallback after a failed NVS commit.

`rtk proxy sh firmware/informer/app/build-timer-proof.sh` builds a separate diagnostic image with `INFORMER_TIMER_PROOF=ON`; it changes the interval to 60 seconds and requires `INFORMER_DIAGNOSTIC=ON`. The timer branch records timer wake and battery data, but never fetches a frame or uses the panel or setup AP. Restore the production firmware after the supervised hardware proof. A 60-second check does not measure six-hour timer accuracy, battery current, or runtime.

Diagnostic query fields for SSID/password and endpoint/token now hold the shared profile-loader status; corresponding OPEN fields remain -1. They describe the selected profile, including the legacy fallback, rather than only the old individual keys.
