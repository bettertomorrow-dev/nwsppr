#pragma once
#include <cstdint>
#include <cstring>

namespace informer::setup_detail {
struct Draft {
    char ssid[33]{}, password[65]{}, connection[833]{};
};
struct PairResult { bool tested = false, ok = false, saved = false; };
struct TestResult {
    PairResult wifi{}, server{};
    const char* error = "";
    void record_wifi(bool wifi_ok) {
        wifi={true,wifi_ok,false}; server={};
        error=wifi_ok?"":"wifi_failed";
    }
    void record(bool wifi_ok, bool server_ok, bool wifi_saved, bool server_saved) {
        wifi = {true, wifi_ok, wifi_saved};
        server = {wifi_ok, wifi_ok && server_ok, server_saved};
        error = !wifi_ok ? "wifi_failed" : !server_ok ? "server_failed" : "";
        if ((wifi_ok && !wifi_saved) || (wifi_ok && server_ok && !server_saved))
            error = "persistence_failed";
    }
};
struct WifiTestState {
    int64_t revision=-1;
    bool ok=false, saved=false;

};
struct DraftSession {
    Draft draft{};
    uint32_t revision = 0;
    int64_t tested_revision = -1;
    int64_t activity_us = 0;
    bool busy = false;
    static constexpr int64_t timeout_us = 300LL * 1000000;
    bool expired(int64_t now) const { return now - activity_us >= timeout_us; }
    bool update(const Draft& next, uint32_t expected, int64_t now) {
        if (busy || expired(now) || expected != revision) return false;
        if (std::strcmp(draft.ssid, next.ssid) || std::strcmp(draft.password, next.password) ||
            std::strcmp(draft.connection, next.connection)) {
            if (revision == UINT32_MAX) return false;
            draft = next; ++revision; activity_us = now;
        }
        return true;
    }
    bool untested() const {
        return (draft.ssid[0] || draft.password[0] || draft.connection[0]) &&
               tested_revision != revision;
    }
    void wipe() {
        volatile unsigned char* p = reinterpret_cast<volatile unsigned char*>(&draft);
        for (size_t i = 0; i < sizeof draft; ++i) p[i] = 0;
    }
};
}
