# Wake proof

Run `./build.sh` from any directory. The pinned ESP-IDF 6 container writes to
`~/.local/share/nwsppr/wake-proof-build`. This is a compile-only proof until
verified on the board. It does not initialize the panel, network, or ADC.
Setup is a ten-second diagnostic logging placeholder. Production setup still
requires five minutes of inactivity. On a normal reset, this diagnostic build
first observes GPIO0 for 30 seconds and makes the LED follow the button.
Timer wake only logs; battery
measurement and warning are not implemented. RTC time and GPIO hold behavior,
button gestures, sleep current, and power rails need physical verification.
This is not Phase A completion. Do not flash without the separate readiness
checks and hardware review.

Opening the USB serial capture has put this unit into ROM download mode,
including when DTR and RTS were set false before opening. A captured
`waiting for download` means the application is not running. Close serial
tools and press the physical RESET pinhole with BOOT released before an
application test. E-paper retains the old image throughout this proof.
