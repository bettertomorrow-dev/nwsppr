#pragma once
#include <cstdint>
// Sample at 10 ms; require a stable release before accepting a new hold.
enum class SetupButtonEvent { None, Press, ShortRelease, Long };
struct SetupButtonState {
    bool armed=false, pressed=false, fired=false;
    int64_t released_since=-1, pressed_since=0;
    SetupButtonEvent sample(bool released, int64_t now) {
        if (fired) return SetupButtonEvent::None;
        if (!armed) {
            if (!released) released_since=-1;
            else if (released_since<0) released_since=now;
            else if (now-released_since>=50000) armed=true;
            return SetupButtonEvent::None;
        }
        if (!pressed) {
            if (released) return SetupButtonEvent::None;
            pressed=true; pressed_since=now;
            return SetupButtonEvent::Press;
        }
        if (now-pressed_since>=4000000) {
            fired=true;
            return SetupButtonEvent::Long;
        }
        if (released) {
            pressed=false; armed=false; released_since=now;
            return SetupButtonEvent::ShortRelease;
        }
        return SetupButtonEvent::None;
    }
};
