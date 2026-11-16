#pragma once
#include <cstdint>
constexpr int64_t kButtonAudioInitWindowUs = 150000;
constexpr int64_t kButtonAudioSettleUs = 200000;
constexpr int64_t kButtonAudioFirstPcmWindowUs =
    kButtonAudioInitWindowUs + kButtonAudioSettleUs;
enum class ButtonCue { Short, Long };
inline ButtonCue ButtonCueForHeldMs(int held_ms) {
  return held_ms >= 4000 ? ButtonCue::Long : ButtonCue::Short;
}
struct ButtonAudioState {
  bool cue = false, gate = false, cancelled = false, started = false;
  int64_t recognized_us = 0;
  ButtonCue kind = ButtonCue::Short;
  bool recognize(ButtonCue value, int64_t now) {
    if (cue || cancelled)
      return false;
    cue = true;
    kind = value;
    recognized_us = now;
    return true;
  }
  void release_gate() { gate = true; }
  void cancel() { cancelled = true; }
  bool notify_after_create(bool disabled) const {
    return cancelled || disabled;
  }
  bool expired(int64_t now) const {
    return cue && now - recognized_us >= kButtonAudioInitWindowUs;
  }
  bool may_start(int64_t now) const {
    return cue && gate && !cancelled && !started && !expired(now);
  }
  bool begin(int64_t now) {
    if (!may_start(now))
      return false;
    started = true;
    return true;
  }
};

// Remaining time for the first PCM submission; zero means the cue is stale.
inline int ButtonAudioStartRemainingMs(int64_t recognized_us, int64_t now_us) {
  const int64_t left =
      (recognized_us + kButtonAudioFirstPcmWindowUs - now_us) / 1000;
  return left > 0 ? static_cast<int>(left) : 0;
}
