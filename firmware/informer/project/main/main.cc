#include <sys/time.h>
#include "driver/gpio.h"
#include "driver/rtc_io.h"
#include "esp_attr.h"
#include "esp_log.h"
#include "esp_sleep.h"
#include "esp_system.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

static const char *TAG = "wake-proof";
static constexpr gpio_num_t button = GPIO_NUM_0;
static constexpr int64_t interval = 6LL * 60 * 60 * 1000000;
RTC_DATA_ATTR static int64_t deadline;
RTC_DATA_ATTR static bool awaiting_release;
RTC_DATA_ATTR static uint32_t marker;

static int64_t now() {
    timeval tv{}; gettimeofday(&tv, nullptr);
    return int64_t(tv.tv_sec) * 1000000 + tv.tv_usec;
}
static void delay_ms(int ms) { vTaskDelay(pdMS_TO_TICKS(ms)); }
static void output(gpio_num_t pin, int level) {
    gpio_set_level(pin, level);
    gpio_config_t config{};
    config.pin_bit_mask = 1ULL << pin;
    config.mode = GPIO_MODE_OUTPUT;
    ESP_ERROR_CHECK(gpio_config(&config));
    gpio_hold_dis(pin);
    gpio_hold_en(pin);
}
static void led(int level) {
    gpio_hold_dis(GPIO_NUM_3);
    gpio_set_level(GPIO_NUM_3, level);
    gpio_hold_en(GPIO_NUM_3);
}
static void blink(int count) {
    for (int i = 0; i < count; ++i) {
        led(0); delay_ms(200);
        led(1); delay_ms(200);
    }
}
extern "C" void app_main() {
    auto reset = esp_reset_reason();
    auto wake = esp_sleep_get_wakeup_cause();
    output(GPIO_NUM_17, 1); output(GPIO_NUM_6, 0);
    output(GPIO_NUM_42, 0); output(GPIO_NUM_46, 0); output(GPIO_NUM_3, 1);
    gpio_deep_sleep_hold_en();
    ESP_LOGI(TAG, "build 0.1.0 reset=%d wake=%d", int(reset), int(wake));
    rtc_gpio_init(button);
    rtc_gpio_set_direction(button, RTC_GPIO_MODE_INPUT_ONLY);
    rtc_gpio_pullup_en(button); rtc_gpio_pulldown_dis(button);
    if (reset != ESP_RST_DEEPSLEEP) {
        ESP_LOGI(TAG, "awake input observer for 30 seconds");
        int previous = -1;
        for (int i = 0; i < 300; ++i) {
            const int level = rtc_gpio_get_level(button);
            led(level ? 1 : 0);
            if (level != previous) {
                ESP_LOGI(TAG, "GPIO0 input=%d", level);
                previous = level;
            }
            delay_ms(100);
        }
        led(1);
        ESP_LOGI(TAG, "awake input observer finished");
    }
    if (marker != 0x57414b45 || reset == ESP_RST_POWERON || reset == ESP_RST_BROWNOUT) {
        marker = 0x57414b45; awaiting_release = false; deadline = now() + interval;
    }
    if (awaiting_release) {
        ESP_LOGI(TAG, "release housekeeping");
        // Require a stable release before returning to normal low-level wake.
        int stable = 0;
        for (int i = 0; i < 20 && stable < 5; ++i) {
            delay_ms(10); stable = rtc_gpio_get_level(button) ? stable + 1 : 0;
        }
        if (stable == 5) awaiting_release = false;
    } else if (wake == ESP_SLEEP_WAKEUP_EXT0) {
        int held = 0;
        while (!rtc_gpio_get_level(button) && held < 3000) { delay_ms(10); held += 10; }
        if (held >= 3000) {
            ESP_LOGI(TAG, "setup placeholder entered; diagnostic timeout 10 seconds");
            led(0);
            // Diagnostic only. Production setup must use five minutes.
            delay_ms(10000);
            led(1);
            ESP_LOGI(TAG, "setup placeholder expired");
        } else {
            ESP_LOGI(TAG, "short press; update placeholder");
            blink(3);
        }
    } else if (wake == ESP_SLEEP_WAKEUP_TIMER) {
        ESP_LOGI(TAG, "battery timer placeholder; no ADC");
    } else ESP_LOGI(TAG, "initial or reset wake");
    if (now() >= deadline) {
        ESP_LOGI(TAG, "battery deadline reached; no ADC");
        deadline = now() + interval;
    }
    if (!awaiting_release) {
        int waited = 0;
        while (!rtc_gpio_get_level(button) && waited < 2000) { delay_ms(10); waited += 10; }
        awaiting_release = !rtc_gpio_get_level(button);
    }
    ESP_LOGI(TAG, "sleep; awaiting_release=%d", awaiting_release);
    ESP_ERROR_CHECK(esp_sleep_enable_ext0_wakeup(button, awaiting_release ? 1 : 0));
    int64_t remaining = deadline - now();
    ESP_ERROR_CHECK(esp_sleep_enable_timer_wakeup(remaining > 0 ? remaining : 1));
    esp_deep_sleep_start();
}
