# Deployment

The service is intended for a trusted LAN. Bind it to the server's LAN address, not a public interface. The address defaults to 192.168.100.22 and can be changed with `LAN_IP`; `PORT` defaults to 8088. The named volume stores stop configuration, battery telemetry and Telegram polling state.

Register an HSL Digitransit Routing API key with HSL. Create a Telegram bot with BotFather and bind its owner file to the confirmed numeric ID `148776579`. Keep all four credential files outside the repository. Generate a separate random device token, for example:

```sh
rtk proxy mkdir -p -m 700 "$HOME/.local/state/nwsppr/secrets"
rtk proxy sh -c 'umask 077; openssl rand -hex 32 > "$HOME/.local/state/nwsppr/secrets/device-token"'
```

Set `DEVICE_TOKEN_PATH`, `HSL_API_KEY_PATH`, `TELEGRAM_BOT_TOKEN_PATH`, and `TELEGRAM_OWNER_ID_PATH` to absolute paths of files containing one value each. Docker bind mounts retain host permissions. The container runs as UID/GID 1000 by default, matching alex on this server, so it can read alex-owned mode-0600 files. Set `NWSPPR_UID` and `NWSPPR_GID` to the credential owner's IDs on another host before building. Keep the containing directory private. Do not put credential values in Compose environment variables or git.

Run `rtk proxy docker compose build` and then `rtk proxy docker compose up -d` when ready to deploy. Check `rtk proxy docker compose ps` and `rtk proxy docker compose logs --tail 100`. `/healthz` reports process health, not HSL availability or device status. The device needs the same token and the LAN server URL. `DEVICE_PUBLIC_BASE_URL` tells the bot which address to publish in its connection string. Compose derives it from `LAN_IP` and the published `PORT`, including when that port differs from the container’s 8088 listener. For direct Node execution, set it explicitly to a numeric IPv4 HTTP address with an explicit port and trailing slash. Never use localhost or a Docker-internal address.

To rotate a credential, replace its file securely, then recreate the container so file bind mounts pick up the replacement. Update the device token on the device as well. Preserve the named volume across upgrades. Back it up privately before changing or removing it. The supplied Compose file enables Telegram; omit its two Telegram environment variables and mounts to run HTTP without the bot.

## This installation

Compose project `nwsppr` runs on this Ubuntu server at `192.168.100.22:8088`. Its private environment file is `/home/alex/.local/state/nwsppr/deploy.env`; it contains mount paths and settings, not credential values. Use it for maintenance so Compose selects the existing project and volume:

```sh
rtk proxy docker compose --env-file /home/alex/.local/state/nwsppr/deploy.env -p nwsppr ps
rtk proxy docker compose --env-file /home/alex/.local/state/nwsppr/deploy.env -p nwsppr up -d --build
rtk proxy curl --fail http://192.168.100.22:8088/healthz
```

Do not use `down -v` on this installation. Reserve the server's address in the router's DHCP configuration; reservation has not been verified here. Owner-only Telegram access is bound to numeric account 148776579. User receipt of Departures and Image was confirmed. Configuration and polling state survived a container restart.

## Device setup

Hold BOOT for about four seconds, release it, and scan the new setup QR. The captive page opens automatically on the tested phone. Its fallback is `http://192.168.4.1/`. In the updated portal, select a scanned Wi-Fi network or enter its SSID manually. Leave both Wi-Fi fields blank to retain the saved network. The eye button shows or hides the entered password. Request `/connect` or choose Connect device in the owner’s private Telegram bot chat, then copy the monospace connection string into Server connection. A blank connection field retains the saved server settings. The string contains the local device token, never the Telegram bot token or HSL key. Paste it into the form without opening it as a URL. Do not paste it into agent chat, logs or screenshots.

The Wi-Fi editor can Save without testing or Forget the saved network. Test
opens a warning about temporary disconnection; rejoin the same setup AP and
resume the editor afterward. Each AP restoration provides a new five-minute
window, with a thirty-second warning and an Add 5 minutes option.

Main Save setup stores settings and then tests Wi-Fi and the server. The device
shows success or the failing stage plus short-press update/four-second setup
instructions, then sleeps. It does not restore the AP after final Save. Failed
validation before submission stays in the form; failed connection tests after
saving do not roll back the saved profiles. Drafts do not survive reboot or
session completion.

The Telegram /connect feature was deployed to this home server on 2026-11-16. The private owner chat can use /connect or Connect device to copy the complete monospace string. Updated captive portal instructions still require the new firmware to be flashed. Building or using the simulator does not update the NOTE4C. See AGENTS.md for installation status.

## Firmware recovery

Build the normal app with `rtk proxy sh firmware/informer/app/build.sh`. Its script forces diagnostic and accelerated timer flags OFF. Verify image hash, ESP32-S3/16 MB configuration, partition layout and backup before writing only the application at `0x20000`.

Enter ROM download without starting setup: hold RESET first, hold BOOT while keeping RESET pressed, release RESET, then release BOOT. Start the application with physical RESET and BOOT released. Opening a USB serial monitor has reset this unit into ROM download.

A failed or interrupted display operation keeps `informer/panel_fault` set and prevents automatic retry. Preserve a private NVS backup and inspect the fault before any recovery. Clear it only through a deliberate, verified maintenance action, with authorization for one supervised refresh. Do not repeatedly clear a relatch. Full original-flash backup and installed-image receipts are recorded in AGENTS.md and kept privately outside git.

Battery thresholds remain unconfigured pending calibration or explicitly experimental settings. Do not interpret the displayed percentage as calibrated capacity, or the six-hour timer interval as a measured runtime claim.
