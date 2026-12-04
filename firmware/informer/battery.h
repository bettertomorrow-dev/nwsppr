#pragma once

enum class BatteryState { Unknown, Normal, Warning, Critical };
enum class ChargingState { Unknown, Charging, NotCharging };

struct BatteryReading {
    int mv;
    int percent;
    ChargingState charging;
};
struct BatteryThresholds { int warn_mv; int critical_mv; int hysteresis_mv; };
struct BatteryDecision { BatteryState state; bool alert; bool configured; bool config_error = false; };

BatteryReading MeasureBattery();
BatteryDecision BatteryPolicy(int mv, BatteryThresholds thresholds, BatteryState previous);

bool BatteryBlocksUpdate(BatteryDecision decision, BatteryState previous);
