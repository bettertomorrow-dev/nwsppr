# Frame contract v1

Implemented contract for firmware and the shared server. Clockwise portrait rotation was physically verified on 2026-11-15; USB is on the right with upright text.

- `GET /v1/frame` returns one complete timetable snapshot, never a queued job.
- Require `Authorization: Bearer <device token>`. Generate a separate random
  local token. HSL and Telegram credentials remain on the server.
- Optional query fields: `battery_mv` integer 2500..5000 and `battery_percent`
  integer 0..100. Missing measurements mean unknown. Percent is an estimate.
  Reject invalid supplied fields with HTTP 400. Record server receipt time.
- Success is HTTP 200, `Content-Type: application/octet-stream`,
  `Content-Length: 30000`, `X-Frame-Format: bwry2bpp-v1`,
  `X-Frame-SHA256: <64 lowercase hexadecimal characters>`, and
  `X-Snapshot-Time: <UTC Unix seconds>`. Snapshot time identifies successfully
  fetched transport data. It is not the HTTP response time of cached data.
- Body is exactly 30,000 bytes. Native panel dimensions are 400 x 300.
  Four pixels per byte, MSB first, black=0, white=1, yellow=2, red=3.
- Render a 300 x 400 portrait and rotate clockwise for packing.
  Telegram receives the four-color portrait PNG from the same conversion.
- Firmware accepts no redirects or compressed responses. Validate status,
  metadata, exact complete length, and SHA-256 before starting panel refresh.
  Extra or missing bytes fail validation. No partial-frame display.
- Errors use non-200 status and a small JSON object with an English `error`
  code. Use 401 for authentication failure, 400 for invalid input, 502 for
  provider failure, 504 for provider timeout, 503 for unavailable configuration.
  Errors never contain credentials or upstream request URLs with tokens.
- Wi-Fi association/DHCP and HTTP fetch each have a separate 30-second limit.
  Transient link and socket failures can retry within those limits. The HTTP
  budget includes any Wi-Fi reconnection after the initial association. A
  non-200 or invalid frame response ends the fetch.
  Provider fetch has a 10-second limit. Panel operations share one absolute
  120-second deadline. A panel timeout inhibits further panel commands.
- The server runs one render at a time and allows one request to wait within
  its original deadline. Further requests return HTTP 503 with `busy`.
- Fetch failure displays a local error with attempted-at time, battery, and
  last successful snapshot time. Unknown clock state displays Time unavailable.
  Persist last successful snapshot only after validated frame and completed
  refresh; never treat upload, download, or a timed-out refresh as success.
- `GET /healthz` reports process health without secrets or transport data.
  This route does not wake or update the device.

See the [server contract](SERVER_CONTRACT.md) for stop configuration and snapshot interfaces, and [hardware evidence](HARDWARE_PROOF.md) for device observations.
