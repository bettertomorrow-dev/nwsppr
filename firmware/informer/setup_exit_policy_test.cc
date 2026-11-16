#include "setup_exit_policy.h"
#include "setup_mode.h"
#include <cassert>

int main() {
    assert(SelectSetupPendingAction(false, false) == SetupPendingAction::Probe);
    assert(SelectSetupPendingAction(false, true) == SetupPendingAction::Save);
    assert(SelectSetupPendingAction(true, false) == SetupPendingAction::Exit);
    // A long-press exit latched while HTTP is busy discards an unclaimed action.
    assert(SelectSetupPendingAction(true, true) == SetupPendingAction::Exit);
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
