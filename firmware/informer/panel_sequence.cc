#include "panel_sequence.h"

bool panel_refresh(PanelOps& p, const uint8_t* frame, size_t length) {
    if (!frame || length != 30000) return false;
    bool ok = p.begin() && p.reset() && p.ready();
    const auto cmd = [&](uint8_t c) { return p.command(c); };
    const auto byte = [&](uint8_t b) { return p.data(&b, 1); };
    ok = ok && cmd(0xe9) && byte(0x01) && cmd(0x10) && p.ready();
    for (size_t y = 0; ok && y < 300; ++y) {
        ok = p.data(frame + y * 100, 100);
        if (ok && y % 16 == 15) ok = p.delay_ms(1);
    }
    ok = ok && cmd(0x04) && p.ready() && p.delay_ms(10);
    ok = ok && cmd(0x12) && byte(0x00) && p.delay_ms(10) && p.ready();
    ok = ok && cmd(0x02) && byte(0x00) && p.ready() && p.delay_ms(20);
    ok = ok && cmd(0x07) && byte(0xa5);
    const bool shut_down = p.shutdown();
    return ok && shut_down;
}
