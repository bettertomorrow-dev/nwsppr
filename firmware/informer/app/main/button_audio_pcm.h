#pragma once
#include "button_audio_state.h"
#include <cstddef>
#include <cstdint>
constexpr int kButtonAudioRate = 16000;
constexpr int kButtonAudioPeak = 4096;
constexpr int kButtonAudioLongPeak = 8192;
constexpr size_t kShortSamples = 480, kLongSamples = 960;
// Triangular carrier with a short linear envelope; small amplitude avoids
// clipping.
inline int16_t ButtonAudioSample(ButtonCue cue, size_t index) {
  const size_t n = cue == ButtonCue::Short ? kShortSamples : kLongSamples;
  if (index >= n || index == 0 || index == n - 1)
    return 0;
  const int period = cue == ButtonCue::Short ? 16 : 32;
  const int phase = int(index % period);
  const int triangle =
      phase < period / 2 ? phase * 4 - period : period * 3 - phase * 4;
  const size_t edge = index < n - 1 - index ? index : n - 1 - index;
  const int envelope = edge < 80 ? int(edge) : 80;
  const int peak =
      cue == ButtonCue::Long ? kButtonAudioLongPeak : kButtonAudioPeak;
  return int16_t(triangle * envelope * peak / (period * 80));
}
