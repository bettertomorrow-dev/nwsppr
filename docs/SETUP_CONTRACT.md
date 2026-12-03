# Setup contract v3

See the [setup portal development guide](SETUP_PORTAL.md) for the simulator and browser checks.

## Product flow

- A four-second BOOT hold opens setup. Missing configuration on cold startup
  also selects setup; storage read errors must not masquerade as missing data.
- One password-protected setup AP, nonce and session ID are generated per setup
  session. AP restoration after testing keeps these credentials and all drafts.
  The portrait join screen shows the portal logo, network name, eight-character
  password and Wi-Fi QR above a yellow setup-address footer. The password
  alphabet omits commonly confused characters.
- Selecting a scanned SSID or pressing plus opens the same editor page. Apply
  validates and stages Wi-Fi in the RAM draft, then returns to the main page.
  Test is optional and never stores settings. Only Save changes persists edits.
- A saved network is shown by SSID. Its editor supports Forget network. A blank
  password for that same saved SSID retains its saved password. To replace a
  secured saved SSID with an open network of the same name, Forget it first.
- Test opens a confirmation dialog explaining the temporary AP disconnection.
  On confirmation, the display shows CONNECTING and the target SSID, then the
  device tests association/DHCP. Setup AP returns; reconnect and resume the exact
  network/custom editor with the result and retained values. No reboot required.
- Main Save changes stores the complete candidate before acknowledging the save
  and closing the AP. The browser directs the user to the display. The device
  tests Wi-Fi and the server, then shows SETUP COMPLETE or SETUP FAILED with the
  failing stage, followed by short-press update / four-second-hold setup guidance.
  Finish the panel refresh and let the application return to deep sleep.
- Cancel setup discards unsaved edits and requests the timetable with saved
  settings. If a profile is missing, the device shows SETUP REQUIRED. Timeout
  and Reset keep their own exit behavior.
- After releasing the setup-entry hold, hold BOOT for four seconds again to
  discard unsaved edits and request a timetable using saved settings. See
  [button behavior](BUTTON_AUDIO.md) for how this interacts with work in progress.

## AP window and warning

Each usable AP/HTTP start begins a fresh five-minute window and increments
`ap_generation`, including restoration after a test. It is an absolute window:
page loads, edits, saves, scans and polls do not renew it. A test accepted before
the deadline may outlast the old window while AP is off. Its restoration starts
new time, rather than expiring the retained session.

At thirty seconds remaining, show a modal with Add 5 minutes and OK. Extension
adds 300 seconds to the existing deadline. OK acknowledges the warning without
extending or stopping early. Suppress repeated warning in that browser for the
same AP generation; a new generation may warn again. Never warn while a test is
in progress. At expiry stop AP, wipe drafts and sleep. Polling cannot extend it.

## Data, storage and secrets

`SetupCandidate` contains ssid[33], password[65], endpoint[512], token[256].
The raw entered draft additionally holds connection[833] and a uint32 revision.
Never fill the draft from saved passwords/tokens. Changed writes increment its
revision, stale writes return409, identical retries do not increment. Recover a
lost acknowledgement by reading and comparing, without overwriting newer edits.
Keep the draft in device RAM through tests and AP restoration; wipe on expiry,
close, final completion, fault or reboot. No browser persistent storage.

GET may expose the saved SSID and presence flags, never saved passwords/tokens.
Only nonce-protected POST `/draft/read` returns current-session entered fields.
Protected-AP participants share setup authority; the nonce is not per-client
isolation. Escape JSON and use textContent/value for all untrusted strings.

Each Wi-Fi/server credential pair remains one version 1 NVS profile blob. Applying
Wi-Fi does not write either profile; it only validates the current RAM draft. Forget writes an
empty version 2 Wi-Fi profile marker; its loader returns NOT_FOUND without
falling back to old legacy keys. Malformed markers remain errors. Do not erase
partitions. Final Save commits Wi-Fi and server profiles separately before
testing. If either write fails, keep the current AP and draft, report the error,
and refresh the saved-profile flags. One profile may already contain the new
settings. The user can retry in the same window. A failed final connection
test keeps the saved credentials.

## Connection string and input limits

`http://<strict dotted-decimal IPv4>:<port>/?token=<encoded device token>`.
Require explicit decimal port 1..65535 without leading zeros, root path and one
token parameter. Reject other schemes/hosts, userinfo, fragments, duplicate or
unknown fields and malformed escapes. Trim surrounding ASCII whitespace.
Percent-decode token once, preserving literal plus. Token is 1..255 visible ASCII
bytes without whitespace. Construct `/v1/frame` endpoint and use a bearer header,
never navigate to the pasted URL or place its token in a frame request query.
Shared fixtures: `firmware/informer/connection-fixtures.json`.

SSID max 32 UTF-8 bytes, password64, connection832. Reject controls/invalid UTF-8
and never truncate. POST body max 2048 URL-encoded bytes, ten-second receive
limit. A valid worst-case encoded candidate fits; overly long invalid drafts
remain visibly unsynced. Assets are offline-capable and under 64 KiB uncompressed.

## HTTP protocol

All data is JSON with no-store caching. Numeric Host192.168.4.1, optional :80,
and same numeric Origin when supplied. Foreign root/probe hosts redirect to
fixed http://192.168.4.1/?portal=1 without data or time renewal. No CORS.
Every POST requires csrf; duplicate/unknown fields rejected. Errors never echo
credentials: 400 invalid,403 nonce/origin,408 timeout,409 stale/busy,410 ended,
413 body limit,429 cooldown,500 persistence,503 unavailable.

- GET `/` serves the shared embedded page. GET `/session` returns id,csrf,
  remaining_seconds,ap_generation,saved_ssid,saved:{wifi,server},battery:{percent,millivolts},limits.
- GET `/status` returns session_id,phase,remaining_seconds,ap_generation,
  return_view,saved_ssid,saved,test_id,tested_revision,
  test_scope,wifi_tested_revision,draft_revision,has_changes,wifi:{tested,ok,saved},server:{tested,ok,saved},error.
  Phases are idle/testing/finalizing/resetting/complete; a real final operation turns off
  HTTP before its terminal result. Only the simulator reports sleeping/result.
- POST `/draft`: csrf,revision,ssid,password,connection. Accept incomplete draft
  configuration; validate bounds and encoding. Return revision and has_changes.
- POST `/draft/read`: csrf. Return revision, has_changes and entered ssid,password,connection.
- POST `/wifi/apply`: csrf,revision. Resolve/validate Wi-Fi without any profile
  writes, returning applied:true. The browser then returns to the overview.
  The former /wifi/save persistence route is removed.
- POST `/wifi/forget`: csrf. Write deletion marker and clear current Wi-Fi draft,
  returning forgotten:true and new revision. Preserve server profile/draft.
- POST `/wifi/test`: csrf,revision. Optional X-Setup-View header is network/custom,
  default network. Freeze candidate and resume that view after AP restoration.
  Return test_id before teardown. No credential-profile writes or server request.
- POST `/test`: csrf,revision. Legacy full connection check, now without saving;
  restore AP afterward. The UI uses `/wifi/test` and `/complete` instead.
- POST `/complete`: csrf,revision. Validate the candidate and save both profiles
  before acknowledging test_id. If either write fails, return HTTP 500 with
  persistence_failed and retain the draft and AP. After a successful save, stop
  the AP, test the connection, draw the terminal result and sleep.
- POST `/session/extend`: csrf,generation. Reject a stale AP generation. Return
  updated remaining_seconds and ap_generation after adding five minutes.
- POST `/finish`: csrf,discard=0|1. Require discard1 if an untested draft
  remains. Discard edits and exit through the same guarded timetable update
  as the setup BOOT long hold. The UI labels this Cancel setup.
- POST `/scan`: csrf. GET `/scan`: state,error,retry_after,networks containing
  ssid,rssi,security,supported. At most 40 unique SSID/security pairs, strongest
  signal first. Exclude setup AP, hidden/empty and invalid SSIDs. AP+STA async
  scan, 15-second deadline, ten-second cooldown, no association for discovery.
  Reject overlapping scans/tests. A failed/cancelled scan disables later scans
  for that session to avoid delayed-event confusion; manual entry/test remain
  usable if cleanup succeeded. A radio cleanup fault ends setup safely.

## Firmware ownership and display

`run_setup(probe,draw,wifi_probe,notice,battery_percent,battery_mv)` owns networking. Probe callbacks return
with all resources released within 65 seconds; Wi-Fi-only callback uses bounded
association/DHCP with no frame buffer or HTTP. Main stops/joins HTTP before
candidate/probe/result mutation. HTTP owns draft data; atomic signals and a scan
mutex protect shared state. All handlers recheck expiry after body reception.

`SetupDraw` renders the setup QR/AP instructions. Optional `SetupNotice` draws
progress and terminal messages through the application's single panel owner.
Its return_to_setup flag distinguishes a temporary Wi-Fi test from final save:
only the temporary test promises that the setup AP will return.
`draw_setup_notice` writes exactly 30,000 native BWRY bytes, portrait 300x400 rotated
to 400x300. No hardware I/O in renderers. A panel fault inhibits further drawing;
never attempt an error refresh after such a fault. Display completion must precede
sleep. Keep existing battery and retained panel-fault guards intact.

The simulator uses the same page/protocol and synthetic profiles. Scenario
controls include near_timeout/restart_ap and `/__device` display text. Neither
simulator nor successful compilation establishes physical AP restoration,
panel timing, NVS failure behavior, sleep or four-second gestures on our unit.

## Save changes readiness

The device computes has_changes by resolving the acknowledged draft against saved
profiles, then comparing effective SSID/password/endpoint/token. Equivalent valid
strings count as unchanged. Incomplete or invalid entered data counts as edited;
this flag does not authorize a write or claim that validation passed. A missing
profile or a failed save at the current revision keeps Save changes available. Return
only this boolean, never stored secrets or password fingerprints. Equivalent
connection strings compare by endpoint/token, not their raw pasted spelling.
Status includes draft_revision so an older response cannot authorize newer edits.

The browser enables Save changes for an edited acknowledged draft with filled
required fields and no active scan/test or uncertain write. First setup needs
an SSID and nonempty connection string. A known secured SSID requires a
password. Leave it blank for an open network, including one entered manually. Existing saved
Wi-Fi/server values can be retained with blank fields. Wi-Fi Apply leaves the
stored baseline unchanged, so edited credentials remain pending until the
main Save changes action. Restoring the original values disables Save changes again. Cancel setup
remains usable when there are no changes.

## Header options and reset

A native details disclosure in the logo header contains the boot/setup battery
reading and Reset to initial settings. Percentage is shown only when available;
otherwise show voltage or unavailable. The simulator supplies a fake reading.
This does not introduce calibration or battery-warning thresholds.

POST /reset accepts only csrf under the existing Host/Origin/nonce/body guards.
Reject an overlapping job. Write empty version2 profile markers for both Wi-Fi
and server so legacy fallback cannot restore either profile. Preserve unrelated
NVS values, battery settings and the retained panel-fault guard. The two commits
are independent: on failure report reset_failed, retain AP for retry and refresh
saved-presence flags. Some settings may already be cleared.

On success wipe entered drafts, acknowledge reset:true, stop/join HTTP and radio,
show SETTINGS RESET through the guarded panel owner, then sleep. An accepted reset
may finish after the old AP deadline; no AP restart follows. Clear browser inputs
on acknowledgement. The confirmation explains saved Wi-Fi/server removal,
discarded edits and sleep, with explicit reset/cancel actions. Cancelling changes
nothing. The simulator's resetting/sleeping phases and /__device preview model
this behavior; physical reset/persistence/sleep acceptance is still pending.

Connection-string validation happens before any /complete profile writes. Return
invalid_connection for a malformed or unsupported string. The browser keeps all
entries and explains that the complete bot string needs address, port and token.
A filled but invalid string must not silently disable the primary action.

The browser validates entered connection strings on blur, on restoration, and
before opening the final-save confirmation. Show a constant, non-secret inline
message for missing port/token or invalid format; preserve entries and clear the
message when corrected. Blank input may retain an existing server profile. Share
the JS parser between simulator and the offline embedded page so accepted formats
match. Firmware validation remains authoritative before persistence.
