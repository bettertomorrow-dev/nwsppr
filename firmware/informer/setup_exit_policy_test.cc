#include "setup_exit_policy.h"
#include "setup_mode.h"
#include <cassert>

int main() {
    assert(ShouldUpdateAfterSetup(SetupExit::Timetable, false, false));
    assert(!ShouldUpdateAfterSetup(SetupExit::Timetable, true, false));
    assert(!ShouldUpdateAfterSetup(SetupExit::Timetable, false, true));
    assert(!ShouldUpdateAfterSetup(SetupExit::Sleep, false, false));
    assert(!ShouldUpdateAfterSetup(SetupExit::Fault, false, false));
    assert(ShouldDrawSetupClosed(false, false, true));
    assert(!ShouldDrawSetupClosed(true, false, true));
    assert(!ShouldDrawSetupClosed(false, true, true));
    assert(!ShouldDrawSetupClosed(false, false, false));
}
