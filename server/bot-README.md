# Telegram bot

`runBot` accepts the shared configuration store, transport functions, renderer, abort signal, and optional `fetch` implementation. Production reads credentials only from `TELEGRAM_BOT_TOKEN_FILE` and `TELEGRAM_OWNER_ID_FILE`; only private chats from owner ID `148776579` are accepted. Tests inject a fake fetch and create throwaway credential files.

The menu supports departures, a 300 × 400 PNG preview from the shared renderer, and stop management. Stop choices come from provider search and route/direction options come from provider patterns. Route variants remain exact. Direction labels can be overridden by provider direction ID. Configuration writes use the store's expected revision and atomic save. Callback data includes a fresh dialog token, expires after five minutes, and is rejected after a revision change.

The owner can request `/connect` in the private chat or choose **Connect device**. The bot sends one canonical connection string as a Telegram code entity for copying into the device setup page. It contains the device's existing bearer token, not the Telegram bot token or HSL API key. Treat it as paste-only credential text, never as a link. Link previews are explicitly disabled.

Production injects `getDeviceConnectionInfo` into `runBot`. Create it with `createDeviceConnectionInfo({ baseUrl, tokenFile })` from `server/connection-info.js`; `baseUrl` comes from the explicit `DEVICE_PUBLIC_BASE_URL` setting and must name the published LAN IPv4 address, port, and root path. The provider reads the current `DEVICE_TOKEN_FILE` contents at command time, validates them, and URL-encodes the existing token. Repeated requests do not rotate or write credentials. Missing or invalid configuration produces a redacted unavailable message.

Polling offsets are atomically persisted before dispatch, so an update is not replayed after a restart. HTTP calls have finite deadlines; errors shown to users omit transport details. Preview files are removed after sending. `/cancel` clears every pending dialog.

Run `node --test server/bot.test.js server/bot-flows.test.js server/bot-connect.test.js server/connection-info.test.js`. Tests use fake HTTP and service dependencies; they never contact Telegram or read real secrets. Connection tests cover the shared firmware grammar fixtures, exact code-entity formatting, repeat stability, authorization short-circuits, and invalid configuration.

Up to four stops can be selected; a fifth selection offers replacement. Stops → Stop label edits the short header override independently of route direction labels. It accepts up to 20 Unicode code points; sending `-` removes the override and restores the automatic next-stop label. If the shown departures disagree on their next stop, the public stop code is shown instead.
