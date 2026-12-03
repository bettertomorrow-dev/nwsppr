#include "network_fetch.h"
#include "app/main/button_audio.h"
#include "config_store.h"
#include "frame_validation.h"
#include "network_retry.h"
#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <cerrno>
#include <cctype>
#include <strings.h>
#include <fcntl.h>
#include <unistd.h>
#include "lwip/sockets.h"
#include "lwip/inet.h"
#include "esp_event.h"
#include "esp_netif.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "freertos/task.h"
#include "nvs.h"
#include "nvs_flash.h"

namespace {
constexpr EventBits_t kIp = 1, kFail = 2;
constexpr int64_t kNetworkStageUs = 30LL * 1000000;
TickType_t ticks_until(int64_t remaining_us) {
    const auto ticks = pdMS_TO_TICKS((remaining_us + 999) / 1000);
    return ticks > 0 ? ticks : 1;
}
[[noreturn]] void unsafe_network() { DisableButtonAudio(); ESP_LOGE("network", "Network shutdown failed; staying awake"); for (;;) vTaskDelay(pdMS_TO_TICKS(1000)); }
void wifi_event(void* arg, esp_event_base_t base, int32_t id, void*) {
    auto group = static_cast<EventGroupHandle_t>(arg);
    if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) {
        xEventGroupClearBits(group, kFail);
        xEventGroupSetBits(group, kIp);
    }
    if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) {
        xEventGroupClearBits(group, kIp);
        xEventGroupSetBits(group, kFail);
    }
}
int ready(int fd, bool write, int64_t deadline) {
    for (;;) {
        int64_t left = deadline - esp_timer_get_time();
        if (left <= 0) return 0;
        timeval tv{static_cast<long>(left / 1000000), static_cast<long>(left % 1000000)};
        fd_set set; FD_ZERO(&set); FD_SET(fd, &set);
        int n = select(fd + 1, write ? nullptr : &set, write ? &set : nullptr, nullptr, &tv);
        if (n > 0) return 1;
        if (!n) return 0;
        if (errno != EINTR) return -1;
    }
}
bool headers(char* text, FrameValidator& validator) {
    char *line = text, *end = strstr(line, "\r\n");
    if (!end) return false;
    *end = 0;
    if ((strncmp(line, "HTTP/1.1 200", 12) && strncmp(line, "HTTP/1.0 200", 12)) || (line[12] && line[12] != ' ')) return false;
    for (char* p = line; *p; ++p) if (static_cast<unsigned char>(*p) < 32 || *p == 127) return false;
    char type[64]{}, length[24]{}, format[32]{}, sha[65]{}, snapshot[24]{}, encoding[32]{};
    struct Field { const char* name; char* value; size_t size; unsigned bit; };
    Field fields[] = {{"Content-Type",type,sizeof type,1},{"Content-Length",length,sizeof length,2},
        {"X-Frame-Format",format,sizeof format,4},{"X-Frame-SHA256",sha,sizeof sha,8},
        {"X-Snapshot-Time",snapshot,sizeof snapshot,16},{"Content-Encoding",encoding,sizeof encoding,32}};
    unsigned seen = 0;
    line = end + 2;
    while (*line) {
        end = strstr(line, "\r\n"); if (!end) return false; *end = 0;
        char* colon = strchr(line, ':'); if (!colon || colon == line) return false;
        for (char* p = line; p < colon; ++p) if (!isalnum(static_cast<unsigned char>(*p)) && *p != '-') return false;
        *colon++ = 0;
        while (*colon == ' ' || *colon == '\t') ++colon;
        char* tail = colon + strlen(colon);
        while (tail > colon && (tail[-1] == ' ' || tail[-1] == '\t')) *--tail = 0;
        for (char* p = colon; *p; ++p) if (static_cast<unsigned char>(*p) < 32 || *p == 127) return false;
        if (!strcasecmp(line, "Transfer-Encoding")) return false;
        for (auto& f : fields) if (!strcasecmp(line, f.name)) {
            if ((seen & f.bit) || strlen(colon) >= f.size) return false;
            strcpy(f.value, colon); seen |= f.bit;
        }
        line = end + 2;
    }
    if ((seen & 31) != 31) return false;
    FrameMetadata m{200,type,length,format,sha,snapshot,(seen & 32) ? encoding : nullptr};
    return validator.begin(m) == FrameError::ok;
}
FetchError request_frame(const sockaddr_in& address, const char* host, const char* token,
                         uint8_t* buffer, int mv, int percent, uint64_t& epoch, int64_t deadline) {
    int fd = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (fd < 0) return FetchError::http;
    if (fd >= FD_SETSIZE) { close(fd); return FetchError::http; }
    FetchError result = FetchError::http;
    char request[768], path[100] = "/v1/frame";
    if (mv >= 2500 && mv <= 5000) snprintf(path + strlen(path), sizeof path - strlen(path), "?battery_mv=%d", mv);
    if (percent >= 0 && percent <= 100) snprintf(path + strlen(path), sizeof path - strlen(path), "%cbattery_percent=%d", strchr(path, '?') ? '&' : '?', percent);
    int count = snprintf(request, sizeof request, "GET %s HTTP/1.1\r\nHost: %s\r\nConnection: close\r\nAccept-Encoding: identity\r\nAuthorization: Bearer %s\r\n\r\n", path, host, token);
    FrameValidator validator(buffer);
    char header[4097]; size_t used = 0; bool begun = false;
    if (count < 0 || static_cast<size_t>(count) >= sizeof request || fcntl(fd, F_SETFL, O_NONBLOCK) < 0) goto done;
    if (connect(fd, reinterpret_cast<const sockaddr*>(&address), sizeof address) < 0 && errno != EINPROGRESS && errno != EINTR) goto done;
    { int n = ready(fd, true, deadline); if (n <= 0) { if (!n) result = FetchError::http_timeout; goto done; }
      int error = 0; socklen_t size = sizeof error; if (getsockopt(fd, SOL_SOCKET, SO_ERROR, &error, &size) || error) goto done; }
    for (int sent = 0; sent < count;) {
        int n = ready(fd, true, deadline); if (n <= 0) { if (!n) result = FetchError::http_timeout; goto done; }
        int w = send(fd, request + sent, count - sent, 0);
        if (w > 0) sent += w; else if (w == 0 || (errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR)) goto done;
    }
    for (;;) {
        int n = ready(fd, false, deadline); if (n <= 0) { if (!n) result = FetchError::http_timeout; goto done; }
        uint8_t data[1024]; int got = recv(fd, data, sizeof data, 0);
        if (got < 0) { if (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR) continue; goto done; }
        if (!got) {
            if (!used) goto done;
            result = begun && validator.finish() == FrameError::ok ? FetchError::ok : FetchError::invalid_response;
            if (result == FetchError::ok) epoch = validator.snapshot_time();
            goto done;
        }
        size_t pos = 0;
        if (!begun) {
            while (pos < static_cast<size_t>(got) && !begun) {
                if (used == 4096) { result = FetchError::invalid_response; goto done; }
                header[used++] = static_cast<char>(data[pos++]);
                if (used >= 4 && !memcmp(header + used - 4, "\r\n\r\n", 4)) {
                    header[used - 2] = 0;
                    if (!headers(header, validator)) { result = FetchError::invalid_response; goto done; }
                    begun = true;
                } else if (header[used - 1] == 0) { result = FetchError::invalid_response; goto done; }
            }
        }
        if (begun && validator.write(data + pos, got - pos) != FrameError::ok) { result = FetchError::invalid_response; goto done; }
    }
done:
    close(fd); return result;
}
}

static FetchError connect_candidate(const char* ssid, const char* password, const char* endpoint, const char* token, uint8_t* buffer, size_t len, int mv, int percent, uint64_t& snapshotEpoch, bool& wifi_ok, bool wifi_only) {
    snapshotEpoch = 0;
    wifi_ok = false;
    if (!ssid || !password || !*ssid || strlen(ssid)>32 || strlen(password)>64) return FetchError::invalid_argument;
    if (!wifi_only && (!buffer || len != kFrameSize || !endpoint || !token || !*token || strlen(endpoint)>511 || strlen(token)>255)) return FetchError::invalid_argument;
    if (nvs_flash_init() != ESP_OK) return FetchError::nvs;
    char host[32]{}, ip[16]{}; sockaddr_in address{};
    if (!wifi_only) {
    for (const char* p = token; *p; ++p) if (static_cast<unsigned char>(*p) <= 32 || static_cast<unsigned char>(*p) >= 127) return FetchError::missing_config;
    if (strncmp(endpoint, "http://", 7)) return FetchError::missing_config;
    const char* colon = strchr(endpoint + 7, ':');
    if (!colon || colon == endpoint + 7 || colon - (endpoint + 7) >= static_cast<ptrdiff_t>(sizeof ip)) return FetchError::missing_config;
    memcpy(ip, endpoint + 7, colon - (endpoint + 7));
    const char* port_text = colon + 1;
    const char* port_end = port_text;
    while (*port_end >= '0' && *port_end <= '9') ++port_end;
    if (port_end == port_text || port_end - port_text > 5 || strcmp(port_end, "/v1/frame")) return FetchError::missing_config;
    unsigned long port = strtoul(port_text, nullptr, 10);
    if (!port || port > 65535) return FetchError::missing_config;
    address.sin_family = AF_INET; address.sin_port = htons(static_cast<uint16_t>(port));
    if (inet_pton(AF_INET, ip, &address.sin_addr) != 1) return FetchError::missing_config;
    snprintf(host, sizeof host, "%s:%lu", ip, port);
    }
    esp_log_level_set("wifi", ESP_LOG_NONE);
    FetchError result = FetchError::wifi;
    EventGroupHandle_t group = xEventGroupCreate();
    esp_netif_t* netif = nullptr;
    esp_event_handler_instance_t wh = nullptr, ih = nullptr;
    bool loop = false, wifi = false, started = false;
    if (!group) return result;
    if (esp_netif_init() != ESP_OK) goto cleanup;
    if (esp_event_loop_create_default() != ESP_OK) goto cleanup;
    loop = true;
    netif = esp_netif_create_default_wifi_sta();
    if (!netif) goto cleanup;
    { wifi_init_config_t cfg = WIFI_INIT_CONFIG_DEFAULT(); if (esp_wifi_init(&cfg) != ESP_OK) goto cleanup; }
    wifi = true;
    if (esp_event_handler_instance_register(WIFI_EVENT, WIFI_EVENT_STA_DISCONNECTED, wifi_event, group, &wh) != ESP_OK ||
        esp_event_handler_instance_register(IP_EVENT, IP_EVENT_STA_GOT_IP, wifi_event, group, &ih) != ESP_OK) goto cleanup;
    { wifi_config_t cfg{}; memcpy(cfg.sta.ssid, ssid, strlen(ssid)); memcpy(cfg.sta.password, password, strlen(password));
      if (esp_wifi_set_storage(WIFI_STORAGE_RAM) != ESP_OK || esp_wifi_set_mode(WIFI_MODE_STA) != ESP_OK ||
          esp_wifi_set_config(WIFI_IF_STA, &cfg) != ESP_OK || esp_wifi_start() != ESP_OK) goto cleanup; }
    started = true;
    {
        const auto pause = [](int64_t us) { vTaskDelay(ticks_until(us)); };
        const auto await_ip = [&](int64_t deadline) {
            if (xEventGroupGetBits(group) & kIp) return FetchError::ok;
            xEventGroupClearBits(group, kFail);
            if (esp_wifi_connect() != ESP_OK) return FetchError::wifi;
            const auto left = deadline - esp_timer_get_time();
            if (left <= 0) return FetchError::wifi_timeout;
            const auto bits = xEventGroupWaitBits(group, kIp | kFail, pdFALSE, pdFALSE, ticks_until(left));
            if (bits & kFail) return FetchError::wifi;
            return (bits & kIp) ? FetchError::ok : FetchError::wifi_timeout;
        };
        result = informer::retry_network_until(esp_timer_get_time() + kNetworkStageUs,
            FetchError::wifi_timeout, await_ip, esp_timer_get_time, pause);
        if (result != FetchError::ok) goto cleanup;
        wifi_ok = true;
        if (!wifi_only) {
            result = informer::retry_network_until(esp_timer_get_time() + kNetworkStageUs, FetchError::http_timeout,
                [&](int64_t deadline) {
                    if (await_ip(deadline) != FetchError::ok) return FetchError::http;
                    return request_frame(address, host, token, buffer, mv, percent, snapshotEpoch, deadline);
                }, esp_timer_get_time, pause);
        }
    }
cleanup:
    if (started) { esp_wifi_disconnect(); if (esp_wifi_stop() != ESP_OK) unsafe_network(); }
    if (wh && esp_event_handler_instance_unregister(WIFI_EVENT, WIFI_EVENT_STA_DISCONNECTED, wh) != ESP_OK) unsafe_network();
    if (ih && esp_event_handler_instance_unregister(IP_EVENT, IP_EVENT_STA_GOT_IP, ih) != ESP_OK) unsafe_network();
    if (wifi && esp_wifi_deinit() != ESP_OK) unsafe_network();
    if (netif) esp_netif_destroy_default_wifi(netif);
    if (loop && esp_event_loop_delete_default() != ESP_OK) unsafe_network();
    vEventGroupDelete(group);
    return result;
}

FetchError fetch_frame_with_config(const char* ssid, const char* password, const char* endpoint, const char* token, uint8_t* buffer, size_t len, int mv, int percent, uint64_t& snapshotEpoch, bool& wifi_ok) {
    return connect_candidate(ssid,password,endpoint,token,buffer,len,mv,percent,snapshotEpoch,wifi_ok,false);
}
FetchError test_wifi_with_config(const char* ssid, const char* password) {
    uint64_t epoch=0; bool wifi=false;
    return connect_candidate(ssid,password,nullptr,nullptr,nullptr,0,-1,-1,epoch,wifi,true);
}

FetchError fetch_frame(uint8_t* buffer, size_t len, int mv, int percent, uint64_t& snapshotEpoch) {
    snapshotEpoch = 0;
    if (nvs_flash_init() != ESP_OK) return FetchError::nvs;
    WifiProfile wifi{};
    ServerProfile server{};
    esp_err_t err = LoadWifiProfile(wifi);
    if (err == ESP_OK) err = LoadServerProfile(server);
    FetchError result;
    if (err != ESP_OK) result = err == ESP_ERR_NVS_NOT_FOUND ? FetchError::missing_config : FetchError::nvs;
    else {
        bool wifi_ok = false;
        result = fetch_frame_with_config(wifi.ssid, wifi.password, server.endpoint, server.token, buffer, len, mv, percent, snapshotEpoch, wifi_ok);
    }
    volatile unsigned char* w = reinterpret_cast<volatile unsigned char*>(&wifi);
    for (size_t i = 0; i < sizeof wifi; ++i) w[i] = 0;
    w = reinterpret_cast<volatile unsigned char*>(&server);
    for (size_t i = 0; i < sizeof server; ++i) w[i] = 0;
    return result;
}
