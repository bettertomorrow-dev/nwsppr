#include "battery.h"
#include <algorithm>
#include <cstdint>
#include <climits>

#ifdef ESP_PLATFORM
#include "esp_adc/adc_oneshot.h"
#include "esp_adc/adc_cali.h"
#include "esp_adc/adc_cali_scheme.h"
#endif

BatteryReading MeasureBattery() {
    BatteryReading result{-1, -1, ChargingState::Unknown};
#ifdef ESP_PLATFORM
    adc_oneshot_unit_handle_t adc = nullptr;
    adc_cali_handle_t cali = nullptr;
    adc_oneshot_unit_init_cfg_t unit{};
    unit.unit_id = ADC_UNIT_1;
    adc_oneshot_chan_cfg_t channel{};
    channel.atten = ADC_ATTEN_DB_12;
    channel.bitwidth = ADC_BITWIDTH_12;
    adc_cali_curve_fitting_config_t calibration{};
    calibration.unit_id = ADC_UNIT_1;
    calibration.chan = ADC_CHANNEL_3;
    calibration.atten = ADC_ATTEN_DB_12;
    calibration.bitwidth = ADC_BITWIDTH_12;
    int sum = 0;
    bool ok = adc_oneshot_new_unit(&unit, &adc) == ESP_OK;
    if (ok) ok = adc_oneshot_config_channel(adc, ADC_CHANNEL_3, &channel) == ESP_OK;
    if (ok) ok = adc_cali_create_scheme_curve_fitting(&calibration, &cali) == ESP_OK;
    for (int i = 0; ok && i < 10; ++i) {
        int raw = 0, mv = 0;
        ok = adc_oneshot_read(adc, ADC_CHANNEL_3, &raw) == ESP_OK &&
             adc_cali_raw_to_voltage(cali, raw, &mv) == ESP_OK && mv >= 0 && mv <= 10000;
        if (ok) sum += mv * 2;
    }
    if (cali) adc_cali_delete_scheme_curve_fitting(cali);
    if (adc) adc_oneshot_del_unit(adc);
    if (ok && sum > 0) {
        result.mv = sum / 10;
        const int64_t v = result.mv;
        // Upstream polynomial, not validated on this battery.
        result.percent = static_cast<int>(std::clamp((-v * v + 9016 * v - 19189000) / 10000, int64_t{0}, int64_t{100}));
    }
#endif
    return result;
}

BatteryDecision BatteryPolicy(int mv, BatteryThresholds t, BatteryState previous) {
    const bool configured = t.critical_mv > 0 && t.warn_mv > t.critical_mv &&
        t.hysteresis_mv >= 0 && t.warn_mv <= INT_MAX - t.hysteresis_mv;
    if (!configured || mv <= 0) return {BatteryState::Unknown, false, configured};
    BatteryState state;
    if (mv <= t.critical_mv || (previous == BatteryState::Critical && mv <= t.critical_mv + t.hysteresis_mv))
        state = BatteryState::Critical;
    else if (mv <= t.warn_mv || ((previous == BatteryState::Warning || previous == BatteryState::Critical) && mv <= t.warn_mv + t.hysteresis_mv))
        state = BatteryState::Warning;
    else state = BatteryState::Normal;
    const bool alert = (state == BatteryState::Critical && previous != BatteryState::Critical) ||
        (state == BatteryState::Warning && previous != BatteryState::Warning && previous != BatteryState::Critical);
    return {state, alert, true};
}

bool BatteryBlocksUpdate(BatteryDecision d, BatteryState previous) {
    return d.config_error || d.state == BatteryState::Critical ||
        (d.configured && d.state == BatteryState::Unknown && previous == BatteryState::Critical);
}
