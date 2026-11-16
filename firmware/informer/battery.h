#pragma once

enum class BatteryState { Unknown, Normal, Warning, Critical };
enum class ChargingState { Unknown, Charging, NotCharging };

struct BatteryReading {
    int mv;       // -1 means unknown
    int percent;  // -1 means unknown; otherwise an unvalidated estimate
    ChargingState charging;
};
struct BatteryThresholds { int warn_mv; int critical_mv; int hysteresis_mv; };
struct BatteryDecision { BatteryState state; bool alert; bool configured; bool config_error = false; };

// Call before Wi-Fi; no platform-independent measurement is available.
BatteryReading MeasureBattery();
// On Unknown, retain the last known state for the next call.
BatteryDecision BatteryPolicy(int mv, BatteryThresholds thresholds, BatteryState previous);

// A failed ADC read cannot override a previously critical, configured policy.
bool BatteryBlocksUpdate(BatteryDecision decision, BatteryState previous);
