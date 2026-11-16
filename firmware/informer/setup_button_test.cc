#include "setup_button.h"
#include <cassert>

static void entry_hold_requires_debounced_release() {
    SetupButtonState button;
    for (int64_t t = 0; t <= 5000000; t += 10000)
        assert(button.sample(false, t) == SetupButtonEvent::None);
    assert(button.sample(true, 5010000) == SetupButtonEvent::None);
    assert(button.sample(true, 5059999) == SetupButtonEvent::None);
    assert(button.sample(true, 5060000) == SetupButtonEvent::None); // armed
    assert(button.sample(false, 5070000) == SetupButtonEvent::Press);
    assert(button.sample(true, 5170000) == SetupButtonEvent::ShortRelease);
}

static void long_hold_fires_once_and_release_adds_nothing() {
    SetupButtonState button;
    assert(button.sample(true, 0) == SetupButtonEvent::None);
    assert(button.sample(true, 50000) == SetupButtonEvent::None); // armed
    assert(button.sample(false, 60000) == SetupButtonEvent::Press);
    assert(button.sample(false, 4059000) == SetupButtonEvent::None);
    assert(button.sample(false, 4060000) == SetupButtonEvent::Long);
    assert(button.sample(false, 8000000) == SetupButtonEvent::None);
    assert(button.sample(true, 8010000) == SetupButtonEvent::None);
    assert(button.sample(true, 9000000) == SetupButtonEvent::None);
}

int main() {
    entry_hold_requires_debounced_release();
    long_hold_fires_once_and_release_adds_nothing();
}
