#pragma once
#include "button_audio_state.h"
bool StartButtonAudio();
void TryPlayButtonCue(ButtonCue cue);
void ReleaseButtonAudioBatteryGate();
bool StopButtonAudio();
void DisableButtonAudio();
