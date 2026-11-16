# Frame validation

`FrameValidator` validates the v1 response into a caller-owned 30,000-byte buffer.
Pass the raw response headers to `begin`, feed every body byte to `write`, and
only display the buffer if `finish` returns `FrameError::ok`. Do not follow HTTP
redirects or transparently decompress responses. The HTTP client must report
extra bytes and incomplete transfers rather than stopping silently at the declared
length. Missing headers are null pointers. Snapshot times must be between 2020
and the end of 2099 UTC; this is a plausibility check, not a freshness check.
The returned snapshot time is usable only after successful validation.

ESP-IDF builds use the PSA hash API supplied by Mbed TLS. Native tests use OpenSSL:

```sh
rtk proxy c++ -std=c++17 -Wall -Wextra -Werror firmware/informer/frame_validation.cc firmware/informer/frame_validation_test.cc -lcrypto -o /tmp/nwsppr-frame-validation-test
rtk proxy /tmp/nwsppr-frame-validation-test
```

The validator is integrated into the bounded HTTP client and informer application. A device diagnostic confirmed complete frame validation before the physical timetable tests.

## Synchronous panel transport

`panel_sequence.cc` follows the pinned upstream SSD2683 four-color command
order and stops at the first failed operation. `panel_esp.cc` supplies SPI and
GPIO operations with one 120-second deadline and a shutdown path. The caller
must persist in-progress and fault markers before using it. It is integrated into the standalone application under `app/`. GPIO holds, physical rail shutdown and fault behavior still need electrical measurement.

The native test injects a failure at each operation and checks that shutdown is
called without any further panel commands:

```sh
rtk proxy c++ -std=c++17 -Wall -Wextra -Werror firmware/informer/panel_sequence.cc firmware/informer/panel_sequence_test.cc -o /tmp/nwsppr-panel-test
rtk proxy /tmp/nwsppr-panel-test
```

The application implements startup bypass, persistent fault handling, wake classification, battery sampling, Wi-Fi, validated fetch, local frames and sleep. Native sequence tests establish failure propagation; physical observations are listed in `../../HARDWARE_PROOF.md`.

The transport bit-bangs SPI mode 0, MSB first, synchronously over GPIO. It
leaves no queued transaction running during shutdown. The 1 microsecond clock
delays have not been measured with a scope. Normal timetable and local-error refreshes are physically observed; interrupted waveforms, rail discharge and electrical behavior during shutdown remain unmeasured.

Run all native checks with `rtk proxy sh firmware/informer/test-native.sh` from the repository root. This includes frame validation, per-operation panel failures, battery policy, atomic profile encoding/fallback, form validation, captive DNS packets, local-frame bounds and diagnostic decoding.
