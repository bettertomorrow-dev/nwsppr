#include "panel_esp.h"
#include <driver/gpio.h>
#include <esp_timer.h>
#include <esp_rom_sys.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>

namespace {
constexpr gpio_num_t power = GPIO_NUM_6, busy = GPIO_NUM_8, rst = GPIO_NUM_9;
constexpr gpio_num_t dc = GPIO_NUM_10, cs = GPIO_NUM_11, clk = GPIO_NUM_12, mosi = GPIO_NUM_13;
constexpr gpio_num_t interface_pins[] = {busy, rst, dc, cs, clk, mosi};
constexpr uint64_t pins = (1ULL << 8) | (1ULL << 9) | (1ULL << 10) |
                          (1ULL << 11) | (1ULL << 12) | (1ULL << 13);
constexpr uint64_t outputs = pins & ~(1ULL << busy);
bool level(gpio_num_t pin, int value) { return gpio_set_level(pin, value) == ESP_OK; }
bool configure(uint64_t mask, gpio_mode_t mode) {
    gpio_config_t cfg = {};
    cfg.pin_bit_mask = mask; cfg.mode = mode;
    cfg.pull_up_en = GPIO_PULLUP_DISABLE; cfg.pull_down_en = GPIO_PULLDOWN_DISABLE;
    return gpio_config(&cfg) == ESP_OK;
}
}
bool EspPanel::within_deadline() const { return esp_timer_get_time() < deadline_; }
bool EspPanel::delay_ms(unsigned ms) {
    const int64_t end = esp_timer_get_time() + static_cast<int64_t>(ms) * 1000;
    while (esp_timer_get_time() < end) {
        if (!within_deadline()) return false;
        vTaskDelay(1);
    }
    return within_deadline();
}
bool EspPanel::begin() {
    deadline_ = esp_timer_get_time() + 120000000LL;
    // Preload and select GPIO before releasing holds left by shutdown.
    if (!level(power, 0) || !configure(1ULL << power, GPIO_MODE_OUTPUT) ||
        gpio_hold_dis(power) != ESP_OK || !configure(pins, GPIO_MODE_INPUT)) return false;
    for (auto pin : interface_pins) if (gpio_hold_dis(pin) != ESP_OK) return false;
    if (!level(power, 1) || !delay_ms(10)) return false;
    if (!level(clk, 0) || !level(mosi, 0) || !level(dc, 0) ||
        !level(cs, 1) || !level(rst, 1) || !configure(outputs, GPIO_MODE_OUTPUT)) return false;
    return within_deadline();
}
bool EspPanel::reset() {
    return within_deadline() && level(rst, 1) && delay_ms(10) && level(rst, 0) && delay_ms(20) &&
           level(rst, 1) && delay_ms(10);
}
bool EspPanel::ready() {
    while (within_deadline()) {
        if (gpio_get_level(busy)) return true;
        if (!delay_ms(50)) return false;
    }
    return false;
}
bool EspPanel::transfer(bool is_data, const uint8_t* bytes, size_t size) {
    if (!within_deadline() || (!bytes && size) || !level(dc, is_data) || !level(cs, 0)) return false;
    for (size_t i = 0; i < size; ++i) {
        if (!within_deadline()) return false;
        for (uint8_t mask = 0x80; mask; mask >>= 1) {
            if (!level(mosi, (bytes[i] & mask) != 0)) return false;
            esp_rom_delay_us(1);
            if (!level(clk, 1)) return false;
            esp_rom_delay_us(1);
            if (!level(clk, 0)) return false;
        }
    }
    return within_deadline() && level(cs, 1);
}
bool EspPanel::command(uint8_t byte) { return transfer(false, &byte, 1); }
bool EspPanel::data(const uint8_t* bytes, size_t size) { return transfer(true, bytes, size); }
bool EspPanel::shutdown() {
    bool ok = true;
    // No peripheral can continue clocking while the interface is disconnected.
    ok = configure(pins, GPIO_MODE_INPUT) && ok;
    ok = level(power, 0) && ok;
    ok = configure(1ULL << power, GPIO_MODE_OUTPUT) && ok;
    ok = (gpio_hold_dis(power) == ESP_OK) && ok;
    for (auto pin : interface_pins) ok = (gpio_hold_en(pin) == ESP_OK) && ok;
    ok = (gpio_hold_en(power) == ESP_OK) && ok;
    return ok;
}
