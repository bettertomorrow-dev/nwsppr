#pragma once
#include <cstddef>
#include <cstdint>

enum class FetchError { ok, invalid_argument, nvs, missing_config, wifi, wifi_timeout, http, http_timeout, invalid_response };
// Negative battery values mean unknown. Buffer contents are usable only on ok.
FetchError fetch_frame(uint8_t* buffer, size_t len, int battery_mv, int battery_percent, uint64_t& snapshotEpoch);

// Candidate connection tests never write NVS. wifi_ok is set after DHCP even
// when the server request fails. Every created network resource is released.
FetchError fetch_frame_with_config(const char* ssid, const char* password,
 const char* endpoint, const char* token, uint8_t* buffer, size_t len,
 int battery_mv, int battery_percent, uint64_t& snapshotEpoch, bool& wifi_ok);

// Association and DHCP only: no HTTP, frame buffer, server token or NVS writes.
FetchError test_wifi_with_config(const char* ssid, const char* password);
