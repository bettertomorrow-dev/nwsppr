#pragma once
#include "esp_err.h"

struct WifiProfile { char ssid[33]; char password[65]; };
struct ServerProfile { char endpoint[512]; char token[256]; };

esp_err_t LoadWifiProfile(WifiProfile& profile);
esp_err_t SaveWifiProfile(const WifiProfile& profile);
esp_err_t LoadServerProfile(ServerProfile& profile);
esp_err_t SaveServerProfile(const ServerProfile& profile);

// A versioned tombstone prevents legacy credentials from reappearing.
esp_err_t ForgetWifiProfile();

// Clear both setup profiles without erasing unrelated device settings.
esp_err_t ResetSetupProfiles();
