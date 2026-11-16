#pragma once

#include <cstdint>

namespace informer {
constexpr int kPortraitWidth = 300;
constexpr int kPortraitHeight = 400;
constexpr int kFrameBytes = 30000;
void draw_setup_screen(uint8_t frame[kFrameBytes], const char* ssid,
                       const char* password, const char* message);
void draw_error_screen(uint8_t frame[kFrameBytes], const char* error,
                       const char* attempted, const char* last_success,
                       const char* battery_text);
void draw_setup_notice(uint8_t frame[kFrameBytes],const char* title,const char* detail,bool terminal,bool return_to_setup=true);
void draw_battery_screen(uint8_t frame[kFrameBytes], bool critical,
                         const char* battery_text);
}
