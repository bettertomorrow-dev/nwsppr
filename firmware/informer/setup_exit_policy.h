#pragma once
inline bool ShouldDrawSetupClosed(bool exit_requested, bool terminal_drawn, bool has_notice) {
    return !exit_requested && !terminal_drawn && has_notice;
}
