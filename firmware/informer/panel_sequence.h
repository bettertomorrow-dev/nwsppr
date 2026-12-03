#pragma once
#include <cstddef>
#include <cstdint>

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

bool panel_refresh(PanelOps& panel, const uint8_t* frame, size_t length);
