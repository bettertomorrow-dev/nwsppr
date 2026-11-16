#pragma once

struct SetupCandidate {
    char ssid[33], password[65], endpoint[512], token[256];
};

struct SetupProbeResult {
    bool wifi_ok;
    bool server_ok;
    const char* error;
};

using SetupProbe = SetupProbeResult (*)(const SetupCandidate&);
using SetupDraw = bool (*)(const char* ap_ssid, const char* ap_password,
                           const char* message);

// The probe must release all network resources and return within 65 seconds.
// False indicates a setup fault; true indicates a normal exit.
using SetupNotice = bool (*)(const char* title,const char* detail,bool terminal,bool return_to_setup);
bool run_setup(SetupProbe probe, SetupDraw draw, SetupProbe wifi_probe = nullptr, SetupNotice notice = nullptr, int battery_percent = -1, int battery_mv = -1);
