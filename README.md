# nwsppr

A Helsinki departures dashboard for the Zectrix NOTE4C. A short BOOT press wakes the device, downloads a validated four-color timetable from the home server, refreshes the screen, and returns to deep sleep. Hold BOOT for about four seconds to configure Wi-Fi.

The portrait timetable supports up to four stop blocks: three departures per stop for one to three stops, two departures per stop for four stops. Hold the device with USB on the right when the text is upright. The server uses HSL data and runs in Docker on Ubuntu. The owner-only Telegram bot returns departures and PNG previews and manages stops, routes, directions and labels. Bot requests do not wake the device.

## Use

- Short BOOT: fetch and display a new timetable.
- Long BOOT: create a new password-protected setup Wi-Fi with a QR code. Phones can open its captive portal automatically; `http://192.168.4.1/` is the fallback.
- Setup form: leave both Wi-Fi fields blank to retain the saved network. In the updated portal, paste the connection string from the Telegram bot’s `/connect` command; a blank connection field retains saved server settings. The eye button reveals the entered Wi-Fi password. Connection tests temporarily disconnect the phone and then restore the same setup network.
- Setup closes five minutes after its AP starts; a warning offers more time. Its QR can remain visible after Wi-Fi stops because e-paper retains the image.
- Network/data errors display a local English error with battery and last-success information. A failed or interrupted panel refresh latches a guard and requires deliberate operator recovery.

## Style the setup portal without hardware

```sh
rtk proxy npm ci --prefix renderer
rtk proxy npm --prefix renderer run setup:dev
```

Open `http://127.0.0.1:8090/`. The simulator uses synthetic networks and credentials, with scenarios on a separate controls page. Edit the Mustache template, CSS and JavaScript in [portal sources](firmware/informer/portal/README.md); the browser reloads automatically. The same generated page is embedded in firmware. Device scanning and captive-browser behavior still require hardware acceptance; starting the simulator does not update the device or running server.

## Build and deploy

See [deployment](DEPLOYMENT.md), [firmware application](firmware/informer/app/README.md), [renderer](renderer/README.md), and [Telegram controls](server/bot-README.md). The current LAN endpoint is `http://192.168.100.22:8088/v1/frame`; reserve this server address in DHCP before relying on it long term.

```sh
rtk proxy sh firmware/informer/app/build.sh
rtk proxy sh firmware/informer/test-native.sh
rtk proxy node --test server/*.test.js renderer/test/*.test.js
```

Flash only the application at `0x20000` after verifying the backup, image hash and partition layout. Never use the generated full-flash command on the prepared device. Keep credentials, NVS images and toolchain outputs outside git.

## Verification and limits

Real timetable display, portrait readability, local network-error recovery, automatic captive opening, saved-setting reuse, failed-test retention, and ten battery-powered refreshes have been observed on this unit. [Hardware evidence](HARDWARE_PROOF.md) distinguishes these observations from native tests and unverified behavior.

Battery voltage and percentage are estimates. Low-battery warning thresholds are not configured or calibrated on the device. Sleep current, battery runtime, interrupted-waveform safety and actual six-hour timer accuracy remain unmeasured. The fast timer proof is separate from production firmware and must be removed after testing.

For ROM maintenance, hold RESET first, hold BOOT while RESET remains pressed, release RESET, then release BOOT. Holding BOOT before RESET can wake the normal application into setup and interrupt a refresh. Opening a USB serial monitor has also reset this unit into download mode, so use physical RESET with BOOT released to start the application.
