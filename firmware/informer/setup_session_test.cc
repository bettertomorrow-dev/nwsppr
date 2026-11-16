#include "setup_session.h"
#include <cassert>
using namespace informer::setup_detail;
int main() {
    DraftSession s{}; s.activity_us = 100;
    Draft d{}; std::strcpy(d.ssid, "home"); std::strcpy(d.password, "secret");
    assert(s.update(d, 0, 200) && s.revision == 1 && s.untested());
    assert(s.update(d, 1, 300) && s.activity_us == 200 && s.revision == 1);
    assert(!s.update(d, 0, 400));
    s.tested_revision = 1; assert(!s.untested());
    s.busy = true; std::strcpy(d.ssid, "other"); assert(!s.update(d, 1, 500));
    s.busy = false; assert(!s.update(d, 1, s.activity_us + DraftSession::timeout_us));
    s.tested_revision=-1;
    assert(s.untested());
    std::strcpy(s.draft.connection,"http://192.168.1.2:8088/?token=x");
    assert(s.untested());
    TestResult result{};
    result.record_wifi(true);
    assert(result.wifi.tested && result.wifi.ok && !result.wifi.saved && !result.server.tested);
    assert(!*result.error);
    result.record_wifi(false);
    assert(!result.wifi.ok && !result.wifi.saved && !result.server.tested);
    result.record(true, false, true, false);
    assert(result.wifi.saved && result.server.tested && !result.server.saved);
    assert(!std::strcmp(result.error, "server_failed"));
    result.record(false, false, false, false);
    assert(!result.wifi.saved && !result.server.tested);
    result.record(true, true, false, true);
    assert(!result.wifi.saved && result.server.saved && !std::strcmp(result.error, "persistence_failed"));
    s.wipe(); assert(!s.draft.ssid[0] && !s.draft.password[0]);
}
