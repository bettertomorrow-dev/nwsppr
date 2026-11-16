#pragma once
#include <cstddef>
#include <cstdint>

// Platform operations must return false on any failure, including expiration of
// the single deadline established by begin(). shutdown() must issue no panel
// commands and must remove power and driven highs, including after partial init.
struct PanelOps {
    virtual ~PanelOps() = default;
    virtual bool begin() = 0;
    virtual bool reset() = 0;
    virtual bool ready() = 0;
    virtual bool command(uint8_t byte) = 0;
    virtual bool data(const uint8_t* bytes, size_t size) = 0;
    virtual bool delay_ms(unsigned ms) = 0;
    virtual bool shutdown() = 0;
};

// The caller must retain an in-progress marker before calling and latch any
// failure across resets. A successful result includes panel sleep and rail off.
bool panel_refresh(PanelOps& panel, const uint8_t* frame, size_t length);
