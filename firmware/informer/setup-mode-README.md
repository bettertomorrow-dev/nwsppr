# Setup portal

Current behavior and wire schemas are in SETUP_CONTRACT.md at the repository
root. The shared Mustache page and simulator live in portal/. Use
`rtk proxy npm --prefix renderer run setup:dev` for styling without hardware.

The editor supports Save without Test, optional confirmed Wi-Fi Test and Forget
for the saved SSID. Tests stop setup networking, draw connection progress, probe,
then restore the same AP credentials and draft with a new five-minute window.
A thirty-second warning offers a five-minute extension or acknowledgement.

Main Save setup stores candidate Wi-Fi/server pairs, tests them, draws a terminal
success/failure screen and exits to sleep. Failure does not roll back explicitly
saved values. Short press updates; a four-second hold reopens setup. Native and
browser checks/builds are separate from physical acceptance.

The application supplies bounded full/Wi-Fi probe callbacks, QR drawing and
progress/result drawing with one panel owner. No retry after panel fault. HTTP
owns drafts; stop/join before main-task mutations. Scan completion is atomic,
results mutex-protected, and radio teardown precedes probes. No NVS partition
erase. Forget uses a versioned marker to prevent legacy credential fallback.
