# Setup portal

The offline page uses `page.mustache`, `style.css`, `page.js` and the supplied `logo.svg`. `build.mjs` combines them with the renderer's pinned Mustache dependency and enforces the 64 KiB uncompressed limit. Install renderer dependencies first, then run from the repository root:

```sh
rtk proxy npm ci --prefix renderer
rtk proxy npm --prefix renderer run setup:build
rtk proxy npm --prefix renderer run setup:test
rtk proxy npm --prefix renderer run setup:dev
```

The build writes `firmware/informer/portal/build/index.html`. To choose another destination, run `rtk proxy node firmware/informer/portal/build.mjs /path/to/index.html`. The module exports `async build(output)`, which returns the HTML and writes it when `output` is provided. Firmware build integration consumes this standalone file.

The simulator opens at `http://127.0.0.1:8090/`. Set `PORT` or `HOST` to override the listener. Open `/__controls` in a separate tab to simulate test failures, saved settings, scan outcomes, expiry, and a new session. Changes to the template, CSS, or script reload the page after syncing its current draft. The simulator retains its draft in process memory, not browser storage. Closing the simulator starts a fresh session.

The simulator uses fake networks and never tests a real Wi-Fi association or writes device settings. Its controls and reload script are absent from the built firmware page. Passing these tests does not verify the device radio, captive portal, panel, flash writes, or sleep behavior.

The page scans automatically after loading. Its refresh icon spins through the
`is-scanning` CSS class while discovery runs; no scanning alert is shown. An
empty scan shows manual-entry guidance. Rows include signal bars and a lock for
secured networks in a scrollable list. The selected network is first with a
Selected label; remaining networks are sorted by descending RSSI. A selected
custom SSID appears above the list. Firmware and
simulator support forty displayed networks.

For the 40-network fixture on this LAN:

```sh
rtk proxy env HOST=192.168.100.22 PORT=8091 SIM_NETWORKS=40 npm --prefix renderer run setup:dev
```

Choose `40 networks` or `empty_scan` in the scenario controls, apply the choice,
then reload the portal to exercise automatic discovery. A scenario change resets
only the simulated scan and cooldown; it preserves the current form draft.
The normal ten-second scan cooldown remains in effect for page requests.

Choose a scanned network or use plus to enter an SSID on the shared editor
page. Apply validates the Wi-Fi draft and returns to the overview without
persisting it; only main Save changes stores profile edits. Forget network is available
for the saved SSID. Test opens a confirmation dialog explaining that setup Wi-Fi
will disappear, then return. Rejoin and continue on the same editor with results
and retained values. A saved SSID can reuse its password without exposing it.

The main Save changes action stores settings, tests Wi-Fi/server, displays success
or the failing stage on the device, then sleeps. Short press updates; hold the
round button for four seconds to enter setup again. No device flashing is part
of simulator development.

Every AP start/restoration starts a fresh five-minute window. At 30 seconds
remaining a dialog offers Add 5 minutes or OK. Ordinary editing/polling does not
renew time. Use near_timeout or restart_ap in scenario controls to test this.
The controls page shows a simulated device-display preview through /__device.

The header shows the logo and device menu. The muted footer link opens Better Tomorrow in
another browsing context, with a year refreshed from the browser clock.

Wi-Fi test results appear only on the network editor. Timeout hides the form
and shows restart instructions; the five-minute AP-window policy is unchanged.

The footer contains only the Better Tomorrow link. A saved network has a
persistent alert below Apply/Test with a Forget network action. Top notices have
a dismiss button; repeated polling does not re-show the same dismissed message.

Save changes is enabled only for complete settings that differ from the stored
profiles. Saved passwords/tokens stay private; the backend reports only a
revision-bound changes boolean. First setup requires Wi-Fi details and a nonempty
connection string, validated on save. Scanned open networks do not require a password. Cancel setup
stays available without edits.

The header ellipsis opens battery information and Reset to initial settings.
Reset confirms before clearing saved Wi-Fi/server profiles and drafts, then
showing the device result and sleeping. Simulator battery is synthetic. A failed
partial reset keeps setup open for retry; unrelated device settings stay intact.

Connection-string errors appear below the textarea after leaving the field or
pressing Save changes. Address-only input explains the missing port and token;
partial strings identify the missing part. Errors clear as the value is corrected.
The textarea is linked to its message with aria-describedby and aria-invalid.
Browser and simulator share connection.mjs; firmware keeps authoritative validation.
