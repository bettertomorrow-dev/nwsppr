#pragma once
#include "button_audio_state.h"
// Amplifier settling uses the same cancellation and lifecycle deadline as
// playback.
template <typename Now, typename Cancelled, typename Wait>
bool RunButtonAudioSettle(Now now, Cancelled cancelled, Wait wait) {
  const int64_t end = now() + kButtonAudioSettleUs;
  while (now() < end) {
    if (cancelled())
      return false;
    wait();
  }
  return !cancelled();
}
// The worker owns every operation; cleanup runs after every partial failure.
struct ButtonAudioResult {
  bool cue_ok;
  bool cleanup_ok;
};
template <typename Init, typename Write, typename Drain, typename Cleanup,
          typename Cancelled>
ButtonAudioResult RunButtonAudioLifecycle(Init init, Write write, Drain drain,
                                          Cleanup cleanup,
                                          Cancelled cancelled) {
  const bool ok = !cancelled() && init() && !cancelled() && write() &&
                  !cancelled() && drain();
  const bool cleaned = cleanup();
  return {ok, cleaned};
}
