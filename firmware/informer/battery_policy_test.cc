#include "battery.h"
#include <cassert>
#include <climits>
int main() {
    const BatteryThresholds t{3600, 3300, 100}; // synthetic, not device thresholds
    auto d = BatteryPolicy(3700, t, BatteryState::Unknown);
    assert(d.configured && d.state == BatteryState::Normal && !d.alert);
    d = BatteryPolicy(3600, t, d.state); assert(d.state == BatteryState::Warning && d.alert);
    d = BatteryPolicy(3690, t, d.state); assert(d.state == BatteryState::Warning && !d.alert);
    d = BatteryPolicy(3300, t, d.state); assert(d.state == BatteryState::Critical && d.alert);
    d = BatteryPolicy(3400, t, d.state); assert(d.state == BatteryState::Critical && !d.alert);
    d = BatteryPolicy(3401, t, d.state); assert(d.state == BatteryState::Warning && !d.alert);
    d = BatteryPolicy(3701, t, d.state); assert(d.state == BatteryState::Normal && !d.alert);
    d = BatteryPolicy(3200, t, d.state); assert(d.state == BatteryState::Critical && d.alert);
    d = BatteryPolicy(-1, t, d.state); assert(d.configured && d.state == BatteryState::Unknown && !d.alert);
    d = BatteryPolicy(3200, {0, 0, 0}, BatteryState::Normal); assert(!d.configured && d.state == BatteryState::Unknown);
    assert(!BatteryPolicy(3200, {3600, 3300, -1}, BatteryState::Normal).configured);
    assert(!BatteryPolicy(3200, {INT_MAX, 3300, 1}, BatteryState::Normal).configured);
    assert(!BatteryPolicy(3200, {3300, 3300, 0}, BatteryState::Normal).configured);
    assert(BatteryBlocksUpdate({BatteryState::Unknown,false,true},BatteryState::Critical));
    assert(!BatteryBlocksUpdate({BatteryState::Unknown,false,false},BatteryState::Critical));
    assert(!BatteryBlocksUpdate({BatteryState::Normal,false,true},BatteryState::Critical));
    assert(BatteryBlocksUpdate({BatteryState::Critical,false,true},BatteryState::Normal));
    assert(BatteryBlocksUpdate({BatteryState::Unknown,false,false,true},BatteryState::Normal));
    assert(MeasureBattery().mv == -1);
}
