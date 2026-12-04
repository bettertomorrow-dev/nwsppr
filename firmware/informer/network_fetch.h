#pragma once
#include <cstddef>
#include <cstdint>

enum class FetchError { ok, invalid_argument, nvs, missing_config, wifi, wifi_timeout, http, http_timeout, invalid_response };
FetchError fetch_frame(uint8_t* buffer, size_t len, int battery_mv, int battery_percent, uint64_t& snapshotEpoch);

FetchError fetch_frame_with_config(const char* ssid, const char* password,
 const char* endpoint, const char* token, uint8_t* buffer, size_t len,
 int battery_mv, int battery_percent, uint64_t& snapshotEpoch, bool& wifi_ok);

FetchError test_wifi_with_config(const char* ssid, const char* password);
