#include "config_store.h"
#include "nvs.h"
#include <cstring>

namespace {
// The stored bytes have no struct padding and use a little-endian version.
template <size_t A, size_t B>
esp_err_t validate(const char (&first)[A], const char (&second)[B], bool second_required) {
    if (!memchr(first, 0, A) || !memchr(second, 0, B) || !first[0] || (second_required && !second[0]))
        return ESP_ERR_INVALID_ARG;
    return ESP_OK;
}

template <size_t A, size_t B>
esp_err_t load(const char* ns, const char* key1, const char* key2,
               char (&first)[A], char (&second)[B], bool second_required) {
    memset(first,0,A); memset(second,0,B);
    nvs_handle_t h;
    esp_err_t err = nvs_open(ns, NVS_READONLY, &h);
    if (err != ESP_OK) return err;
    unsigned char blob[4 + A + B]{};
    size_t size = sizeof blob;
    err = nvs_get_blob(h, "profile", blob, &size);
    if (err == ESP_ERR_NVS_NOT_FOUND) {
        size_t a = A, b = B;
        err = nvs_get_str(h, key1, first, &a);
        if (err == ESP_OK) err = nvs_get_str(h, key2, second, &b);
    } else if (err == ESP_OK) {
        if (size != sizeof blob) err = ESP_ERR_NVS_INVALID_LENGTH;
        else if (blob[0]==2 && !blob[1] && !blob[2] && !blob[3]) {
            bool empty=true; for(size_t i=4;i<sizeof blob;++i) if(blob[i])empty=false;
            err=empty?ESP_ERR_NVS_NOT_FOUND:ESP_ERR_INVALID_VERSION;
        }
        else if (blob[0] != 1 || blob[1] || blob[2] || blob[3]) err = ESP_ERR_INVALID_VERSION;
        else {
            memcpy(first, blob + 4, A);
            memcpy(second, blob + 4 + A, B);
        }
    }
    nvs_close(h);
    if (err == ESP_OK) err = validate(first, second, second_required);
    volatile unsigned char* wipe = blob;
    for (size_t i = 0; i < sizeof blob; ++i) wipe[i] = 0;
    if (err != ESP_OK) { memset(first, 0, A); memset(second, 0, B); }
    return err;
}

template <size_t A, size_t B>
esp_err_t save(const char* ns, const char (&first)[A], const char (&second)[B], bool second_required) {
    esp_err_t err = validate(first, second, second_required);
    if (err != ESP_OK) return err;
    unsigned char blob[4 + A + B]{};
    blob[0] = 1;
    memcpy(blob + 4, first, strlen(first));
    memcpy(blob + 4 + A, second, strlen(second));
    nvs_handle_t h;
    err = nvs_open(ns, NVS_READWRITE, &h);
    if (err == ESP_OK) {
        err = nvs_set_blob(h, "profile", blob, sizeof blob);
        if (err == ESP_OK) err = nvs_commit(h);
        nvs_close(h);
    }
    volatile unsigned char* wipe = blob;
    for (size_t i = 0; i < sizeof blob; ++i) wipe[i] = 0;
    return err;
}
}

esp_err_t LoadWifiProfile(WifiProfile& p) { return load("wifi", "ssid", "password", p.ssid, p.password, false); }
esp_err_t SaveWifiProfile(const WifiProfile& p) { return save("wifi", p.ssid, p.password, false); }
esp_err_t LoadServerProfile(ServerProfile& p) { return load("informer", "endpoint", "token", p.endpoint, p.token, true); }
esp_err_t SaveServerProfile(const ServerProfile& p) { return save("informer", p.endpoint, p.token, true); }

namespace {
template<size_t A,size_t B> esp_err_t forget(const char* ns) {
    unsigned char tombstone[4+A+B]{};tombstone[0]=2;
    nvs_handle_t h;esp_err_t err=nvs_open(ns,NVS_READWRITE,&h);
    if(err==ESP_OK){err=nvs_set_blob(h,"profile",tombstone,sizeof tombstone);if(err==ESP_OK)err=nvs_commit(h);nvs_close(h);}
    return err;
}
}
esp_err_t ForgetWifiProfile(){return forget<sizeof(WifiProfile::ssid),sizeof(WifiProfile::password)>("wifi");}
esp_err_t ResetSetupProfiles(){
    const auto wifi=ForgetWifiProfile();
    const auto server=forget<sizeof(ServerProfile::endpoint),sizeof(ServerProfile::token)>("informer");
    return wifi!=ESP_OK?wifi:server;
}
