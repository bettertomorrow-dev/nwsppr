# BOOT button sounds

The intended behavior is one quiet click for a short BOOT press and a distinct,
lower and longer click at the four-second setup threshold. The short cue starts
after release; release after a long hold must not produce another cue. A sound
acknowledges recognition, so it does not establish that an update succeeded.
Short is 30 ms at 1 kHz; long is 60 ms at 500 Hz. The user accepted the initial
volume and timing, then requested the long cue slightly louder. Its PCM peak
is 8192, approximately 6 dB above the unchanged short peak 4096 after two small
requested increases. These are digital
levels, not measured acoustic loudness.

Playback belongs to an audio task. The application sends the gesture event
without waiting, finishes its existing battery measurement and permits audio
initialization. Network/setup actions then proceed independently. Cold boot,
automatic setup, timer checks, release housekeeping and existing diagnostic
builds stay silent.

During active Wi-Fi setup, release the entry hold before making a new long
hold. That hold acknowledges with the long cue, closes setup and requests a
fresh timetable using saved settings. Unsaved drafts are discarded. A draw,
connection test or save already underway finishes safely before the transition;
the request is latched, so another press is unnecessary. The button watcher
never drives the panel or radio. Short presses during setup do not change modes.

The main owner joins the watcher and HTTP handlers, stops scanning and Wi-Fi,
and releases setup network resources before the fresh request. A queued Save
has a claim point after HTTP join: exit before the claim discards its draft;
already claimed writes finish. Completed Forget/Reset actions remain effective.
No settings are implicitly saved by the hardware gesture. Missing saved
settings lead to the existing local update-error screen. Unsafe cleanup keeps
the owned context alive and stays awake instead of fetching or sleeping.

Normal setup timeout/cancel shows a closed/timeout screen with the existing
short-update/long-setup instructions, so a sleeping device does not retain a QR
screen promising an active setup-return gesture.

Codec and amplifier remain off during battery measurement. Initialization and
amplifier enable must begin within 150 ms of recognition. The worker then allows
200 ms of powered settling with I2S running before PCM; first submission must
start within 350 ms, and the total I/O budget is 500 ms. Settling waits in 10 ms
slices with cancellation checks and does not block application work. The user
accepted the observed first submission around 220 ms in the audible diagnostic.
This supersedes the initial 100 ms engineering target. Exact audible onset and
minimum necessary settling time remain unmeasured; these budgets do not prove
a hard bound on driver cleanup or MCU scheduling.

## Software verification

Run from the repository root:

```sh
rtk proxy sh firmware/informer/test-native.sh
rtk proxy sh firmware/informer/app/build.sh
rtk proxy sh firmware/informer/app/build-diagnostic.sh
rtk proxy sh firmware/informer/app/build-timer-proof.sh
```

Native tests and compilation cannot establish actual volume, first audible
sample time, power-switching pops, electrical shutdown or sleep consumption.
The implementation needs independent Supervisor review before hardware testing.
The setup watcher has a separate two-second join budget; the underlying HTTP
and Wi-Fi teardown APIs do not establish a hard cleanup deadline.

The ES8311 codec sources are vendored from Espressif's `esp_codec_dev` 1.5.4
with their license and file hashes in `vendor/esp_codec_dev/README.md`. The stock
I²S and I²C adapters are not used. Audio uses a deadline-bound control adapter
and direct I²S TX, without the upstream microphone or voice services.

Some ESP-IDF resource cleanup calls contain internal waits with no timeout.
The worker is their sole owner, with no other callers sharing those handles.
The application's stop path uses its own 500 ms wait budget for the worker,
subject to normal task scheduling. On cleanup failure or timeout it permanently
forbids further amplifier enables, attempts to hold the amplifier off and stays
awake. A reported GPIO failure cannot establish physical mute. The code does
not claim successful shutdown or cut the codec supply underneath an active or
incompletely released producer.
This fallback and the uncontended-lock assumption require review and device
acceptance. Host tests do not prove a hard real-time cleanup bound.

## Supervised device acceptance

Use the existing project maintenance procedure after current device-write
authorization and software review. Record the actual installed application and
its hash for rollback. The current source also includes the updated setup
portal, which predates this feature and has not yet been physically accepted.
Do not confuse an integrated source build with the installed firmware.

- Begin at conservative gain. Listen for loud startup/shutdown pops as well as
  the cue itself. Confirm short and long cues are quiet and easy to distinguish.
- Repeat each gesture five times. Include a very quick tap, holds around the
  threshold and continued holding after the long cue. Confirm a long release
  produces no extra short cue.
- Record monotonic recognition, audio-submission and action-start markers.
  Measure first audible output with a recording if available. A successful I²S
  submission is not evidence of audible onset. Record wake-to-recognition delay
  separately from recognition-to-sound delay.
- Verify a normal update, offline-server error, setup entry and setup exit while
  audio runs. No action should wait for the sound to finish. Exercise controlled
  audio failure and immediate-veto cleanup without deliberately faulting the panel.
- Verify silent timer/release wakes, no audio initialization during ADC sampling,
  and no amplifier re-enable after shutdown. Preserve battery timing and all
  existing panel guards. Logical GPIO state alone does not prove electrical
  sleep behavior.
- Check battery-powered operation after USB checks if authorized. Battery limits
  remain uncalibrated; make no runtime or sleep-current claims without measurement.

Use RESET-first ROM entry. Flash only the reviewed application, verify the write
and preserve private backups and settings. Do not clear a panel fault as part of
an audio test. A fault relatch ends the run. Hardware results and the final
Supervisor decision belong in AGENTS.md and HARDWARE_PROOF.md.

## Awake audio diagnostic

The first production test updated the timetable, but the user heard no click.
The sleeping application removes its USB serial port, preventing a normal live
capture. Build `app/build-audio-proof.sh` for a separate panel-free diagnostic in
`~/.local/share/nwsppr/informer-audio-proof-build`. Independent review is required
before installation. The proof uses the same audio worker and battery gate,
stays awake for five minutes and accepts short/four-second BOOT gestures. It
does not initialize NVS, networking or the panel. Existing screen content stays
visible. A failed audio shutdown ends testing and leaves the device awake.

Logs identify initialization stage, first I2C failure, stale cues and monotonic
timing. They do not prove audible output. Awake gestures cannot establish wake-to-sound latency
or concurrent timetable/setup behavior; repeat those checks after restoring
production. After the test window the device stays awake with audio
off; it does not revert firmware automatically. Restore the recorded production
app after supervised testing. Production and existing diagnostic build scripts
explicitly disable audio-proof mode; CMake rejects incompatible proof flags.

The first captured proof played silently to the user despite successful startup,
first PCM submission around 13 ms and successful shutdown around 73 ms after
recognition. This proves API progress, not an analog signal at the speaker.
An experiment then waited 200 ms after amplifier enable with I2S running, using
identical PCM, gain, format and drain. The user heard the click and accepted
its volume and delay. Traces recorded first submission 220.0 ms and clean
shutdown 273.1 ms for short and 293.1 ms for long. The actual long gesture was
registered at 4.01 seconds and heard while the button remained held. This
settling policy is now shared by normal firmware and the proof.

This tests a startup-mute hypothesis suggested by a
[different board's measured amplifier behavior](https://github.com/Afstkla/esp32-matter-bridge/blob/main/docs/hardware/es8311-audio.md).
The NOTE4C amplifier model and minimum settling time remain unverified. The
audible result supports startup settling without establishing whether codec or
amplifier caused the earlier silence. The user approved the observed delay;
this is not a measurement of exact audible onset. Final normal-firmware
acceptance, including the requested long-only gain increase, remains separate
from the panel-free proof results.
