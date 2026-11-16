// c++ -std=c++17 -Wall -Wextra -Werror -I firmware/informer/config_store_test_stubs firmware/informer/config_store.cc firmware/informer/config_store_test.cc -o /tmp/config-store-test && /tmp/config-store-test
#include "config_store.h"
#include "nvs.h"
#include <cassert>
#include <cstring>
#include <vector>
#include <string>
static std::vector<unsigned char> blobs[2];
static int blob_error = ESP_OK,fail_write_handle=-1;
esp_err_t nvs_open(const char* ns, int, nvs_handle_t* h) { *h = !strcmp(ns, "wifi") ? 0 : 1; return ESP_OK; }
void nvs_close(nvs_handle_t) {}
esp_err_t nvs_get_blob(nvs_handle_t h, const char*, void* out, size_t* size) {
    if (blob_error) return blob_error;
    if (blobs[h].empty()) return ESP_ERR_NVS_NOT_FOUND;
    if (*size < blobs[h].size()) return ESP_ERR_NVS_INVALID_LENGTH;
    *size = blobs[h].size(); memcpy(out, blobs[h].data(), *size); return ESP_OK;
}
esp_err_t nvs_get_str(nvs_handle_t, const char* key, char* out, size_t* size) {
    const char* value = !strcmp(key, "ssid") ? "legacy" : !strcmp(key,"endpoint")?"http://legacy":!strcmp(key,"token")?"legacy-token":"";
    size_t n = strlen(value) + 1; if (*size < n) return ESP_ERR_NVS_INVALID_LENGTH;
    memcpy(out, value, n); *size = n; return ESP_OK;
}
esp_err_t nvs_set_blob(nvs_handle_t h, const char*, const void* data, size_t size) {
    if(h==fail_write_handle)return ESP_ERR_INVALID_ARG;
    auto p = static_cast<const unsigned char*>(data); blobs[h].assign(p, p + size); return ESP_OK;
}
esp_err_t nvs_commit(nvs_handle_t) { return ESP_OK; }
int main() {
    WifiProfile w{}, out{}; strcpy(w.ssid, "home"); strcpy(w.password, "secret");
    assert(SaveWifiProfile(w) == ESP_OK && LoadWifiProfile(out) == ESP_OK);
    assert(!strcmp(w.ssid, out.ssid) && !strcmp(w.password, out.password));
    ServerProfile s{}, sout{}; strcpy(s.endpoint, "http://host"); strcpy(s.token, "token");
    assert(SaveServerProfile(s) == ESP_OK && LoadServerProfile(sout) == ESP_OK);
    assert(!strcmp(s.endpoint, sout.endpoint) && !strcmp(s.token, sout.token));
    blobs[0][0] = 2; assert(LoadWifiProfile(out) == ESP_ERR_INVALID_VERSION);
    blobs[0][0] = 1; blobs[0].pop_back(); assert(LoadWifiProfile(out) == ESP_ERR_NVS_INVALID_LENGTH);
    assert(SaveWifiProfile(w) == ESP_OK); memset(blobs[0].data()+4, 'x', sizeof w.ssid);
    assert(LoadWifiProfile(out) == ESP_ERR_INVALID_ARG);
    assert(SaveWifiProfile(w) == ESP_OK); blobs[0][4] = 0; assert(LoadWifiProfile(out) == ESP_ERR_INVALID_ARG);
    s.token[0] = 0; assert(SaveServerProfile(s) == ESP_ERR_INVALID_ARG);
    w.password[0] = 0; assert(SaveWifiProfile(w) == ESP_OK && LoadWifiProfile(out) == ESP_OK);
    blob_error = ESP_ERR_NVS_TYPE_MISMATCH; assert(LoadWifiProfile(out) == blob_error);
    blob_error = 0; blobs[0].clear(); assert(LoadWifiProfile(out) == ESP_OK && !strcmp(out.ssid, "legacy"));
    assert(ForgetWifiProfile()==ESP_OK && LoadWifiProfile(out)==ESP_ERR_NVS_NOT_FOUND);
    assert(!out.ssid[0] && !out.password[0]);
    assert(LoadServerProfile(sout)==ESP_OK);
    strcpy(w.ssid,"new home");assert(SaveWifiProfile(w)==ESP_OK && LoadWifiProfile(out)==ESP_OK);
    assert(!strcmp(out.ssid,"new home"));
    blobs[0].clear();blobs[1].clear();assert(LoadWifiProfile(out)==ESP_OK&&LoadServerProfile(sout)==ESP_OK);
    assert(ResetSetupProfiles()==ESP_OK);assert(LoadWifiProfile(out)==ESP_ERR_NVS_NOT_FOUND&&LoadServerProfile(sout)==ESP_ERR_NVS_NOT_FOUND);
    assert(!out.ssid[0]&&!out.password[0]&&!sout.endpoint[0]&&!sout.token[0]);
    strcpy(s.token,"new-token");assert(SaveWifiProfile(w)==ESP_OK&&SaveServerProfile(s)==ESP_OK);
    fail_write_handle=1;assert(ResetSetupProfiles()!=ESP_OK);assert(LoadWifiProfile(out)==ESP_ERR_NVS_NOT_FOUND);assert(LoadServerProfile(sout)==ESP_OK);
    fail_write_handle=-1;assert(ResetSetupProfiles()==ESP_OK);assert(LoadServerProfile(sout)==ESP_ERR_NVS_NOT_FOUND);

}
