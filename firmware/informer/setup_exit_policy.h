#pragma once
// Called after HTTP handlers are joined; a claimed Save completes its writes.
enum class SetupPendingAction { Exit, Probe, Save };
inline SetupPendingAction SelectSetupPendingAction(bool exit_requested, bool finalize) {
    return exit_requested ? SetupPendingAction::Exit : finalize ? SetupPendingAction::Save : SetupPendingAction::Probe;
}

inline bool ShouldDrawSetupClosed(bool exit_requested, bool terminal_drawn, bool has_notice) {
    return !exit_requested && !terminal_drawn && has_notice;
}
