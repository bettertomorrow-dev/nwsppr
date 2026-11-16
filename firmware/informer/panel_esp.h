#pragma once
#include "panel_sequence.h"

// One instance owns GPIO 6 and 8-13 for one refresh. Not thread-safe.
class EspPanel final : public PanelOps {
public:
    bool begin() override;
    bool reset() override;
    bool ready() override;
    bool command(uint8_t byte) override;
    bool data(const uint8_t* bytes, size_t size) override;
    bool delay_ms(unsigned ms) override;
    bool shutdown() override;
private:
    bool transfer(bool is_data, const uint8_t* bytes, size_t size);
    bool within_deadline() const;
    int64_t deadline_ = 0;
};
