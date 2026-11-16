#pragma once
#include "button_audio_state.h"
bool StartButtonAudio();
void TryPlayButtonCue(ButtonCue cue);
void ReleaseButtonAudioBatteryGate();
bool StopButtonAudio();
// Permanently cancel future playback and attempt amplifier off without waiting.
void DisableButtonAudio();
