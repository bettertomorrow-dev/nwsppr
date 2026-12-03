# Server integration contract

One Node.js service imports the ESM renderer and runs the HTTP endpoint and Telegram bot.

`server/transport.js` exports `fetchSnapshot(config, {battery, signal} = {})`,
`searchStops(query)` and `stopOptions(gtfsId)`. Provider requests read an HSL key
from `HSL_API_KEY`, falling back to `HSL_API_KEY_FILE`. Requests use the key
header and `User-Agent: nwsppr/1`, have a ten-second deadline and use no application cache. Errors distinguish `Provider timeout` from `Provider failure`
and omit credentials and upstream details.

`fetchSnapshot` returns `{fetchedAt, updatedAt, demo:false, battery, stops}`.
`fetchedAt` is integer UTC Unix seconds at successful fetch, `updatedAt` is a
readable Helsinki 24-hour string for compatibility with the renderer, `battery`
is `{percent, ageMinutes}` or null. Each stop contains `code`, `gtfsId`, `name`,
`displayLabel`, `nextStop`, and up to three departures `{time, route, direction, directionId, departureAt,
realtime,nextStop}`. `time` is Helsinki HH:mm; `departureAt` is UTC Unix seconds.
No service data means an empty departures array. Provider failure throws a
sanitized error, not an empty snapshot. Routes match exactly, cancellations
are excluded, absolute times derive from serviceDay plus realtimeDeparture.

`searchStops` returns bounded public stop matches `{gtfsId,code,name}`.
`stopOptions` returns `{gtfsId,code,name,routes,directions}`. `routes` is a list
of exact shortName strings. `directions` contains `{id,label,route}` selected
from actual provider patterns. Match route names exactly. Directions use the
pattern's stringified `directionId`, usually `0` or `1`. Several patterns and
routes can share one ID, so a filter or label override applies to every match at
that stop. Name searches use the provider search. Public stop-code searches
filter its stop list for an exact case-insensitive match. Both searches return
at most 20 results. See [Digitransit API documentation](https://digitransit.fi/en/developers/apis/)
and [key registration](https://digitransit.fi/en/developers/api-registration).

`server/config.js` exports `ConfigStore`. `new ConfigStore(path)` provides
`read()` and `save(config, expectedRevision)` async methods. `read()` returns
`{revision,stops}`; `save` rejects stale revision, validates and atomically
replaces the file, increments revision and returns the resulting config.
A missing file starts at revision zero with three default stops. Create the
parent directory first. Writes are serialized within one Node process. The
store accepts zero to four distinct stop IDs. Each stop is
`{gtfsId,code,name,routes:[string],directions:[string],labels:{[directionId]:string},displayLabel?:string}`.
`displayLabel` is an optional stop-header override of at most 20 Unicode code points.
Empty directions means any provider direction. Labels override provider text.
An empty route selection shows no departures.

`server/bot.js` exports `runBot({store, fetchSnapshot, searchStops, stopOptions,
render, signal})`. It reads `TELEGRAM_BOT_TOKEN` and `TELEGRAM_OWNER`.
The owner is a username with an optional @ prefix, matched case-insensitively
against the sender's username in a private chat. First matching access persists
the numeric account ID to `DATA_DIR/telegram-owner.json`. Later commands and
callbacks require that numeric sender ID and matching private chat ID. Preserve
the binding across restarts; a username reassignment must not transfer access.
Changed configured owners and damaged bindings fail closed until explicit
operator maintenance. Legacy token and numeric-owner files remain supported
when environment settings are absent.
Persist polling offset before acknowledging updates; persist it in DATA_DIR.
Duplicate mutations must be harmless and old revision buttons rejected.
Do not read development secret paths in tests or send messages during tests.

The renderer `render(snapshot,{pngPath,framePath})` produces PNG and raw frame.
Support 0..4 stops, and show demo labels only when `snapshot.demo === true`.
Treat every external string as untrusted and bound it before display. PNG
and binary must derive from one identical palette conversion.

`server/main.js` owns HTTP and bot startup, imports these modules, and implements
the [frame contract](FRAME_CONTRACT.md). It maintains last battery telemetry and its receipt time.
Bot previews do not contact the device. Compose passes secrets from the ignored plaintext .env as environment variables.
There are no secret values in tracked configuration or logs; legacy file inputs
remain supported.

The stop header prefers displayLabel, then a common next stop across the visible departures, then the public stop code. The next stop is read from the ordered provider pattern; ambiguous or terminal patterns have no nextStop. Four-stop images show two departures per stop, otherwise three. Countdown badges use floor((departureAt-fetchedAt)/60), NOW at zero, red through 3m, yellow 4–6m, and neutral `1h` for departures more than an hour away. They remain fixed until the next image.
