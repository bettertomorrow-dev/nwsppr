#include "panel_sequence.h"
#include <cassert>
#include <vector>

struct Fake final : PanelOps {
    int calls = 0, fail = -1, shutdowns = 0, after_failure = 0;
    bool failed = false;
    std::vector<uint8_t> commands;
    bool step() { if (failed) ++after_failure; if (calls++ == fail) failed = true; return !failed; }
    bool begin() override { return step(); }
    bool reset() override { return step(); }
    bool ready() override { return step(); }
    bool command(uint8_t c) override { commands.push_back(c); return step(); }
    bool data(const uint8_t*, size_t) override { return step(); }
    bool delay_ms(unsigned) override { return step(); }
    bool shutdown() override { ++shutdowns; return fail != calls; }
};
int main() {
    uint8_t frame[30000] = {};
    Fake good;
    assert(panel_refresh(good, frame, sizeof frame));
    assert((good.commands == std::vector<uint8_t>{0xe9, 0x10, 0x04, 0x12, 0x02, 0x07}));
    assert(good.shutdowns == 1);
    for (int i = 0; i <= good.calls; ++i) {
        Fake bad; bad.fail = i;
        assert(!panel_refresh(bad, frame, sizeof frame));
        assert(bad.shutdowns == 1 && bad.after_failure == 0);
    }
    Fake invalid;
    assert(!panel_refresh(invalid, frame, 1));
    assert(invalid.calls == 0 && invalid.shutdowns == 0);
}
