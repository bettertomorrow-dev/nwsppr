#pragma once
#include "setup_mode.h"
#include "config_store.h"
#include "nvs.h"
#include <cstring>
#include <cstdio>
#include <cstddef>
#include <cstdint>
#include <sys/socket.h>
#include <arpa/inet.h>
namespace informer::setup_detail {
// Strict URL form decoding: duplicate, missing and unknown fields are rejected.
inline int hex(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}
inline bool decode(const char* in, size_t len, char* out, size_t cap) {
    size_t n = 0;
    for (size_t i = 0; i < len; ++i) {
        unsigned char c = in[i];
        if (c == '%') {
            if (i + 2 >= len || hex(in[i+1]) < 0 || hex(in[i+2]) < 0) return false;
            c = (hex(in[i+1]) << 4) | hex(in[i+2]); i += 2;
        } else if (c == '+') c = ' ';
        if (c < 32 || c == 127 || n + 1 >= cap) return false;
        out[n++] = c;
    }
    out[n] = 0;
    return true;
}
inline bool parse(char* body, SetupCandidate& c, const char* nonce, bool credentials) {
    unsigned seen = 0;
    for (char* part = body; part;) {
        char* next = std::strchr(part, '&');
        if (next) *next++ = 0;
        char* eq = std::strchr(part, '=');
        if (!eq) return false;
        *eq++ = 0;
        char* dst; size_t cap; unsigned bit;
        if (!std::strcmp(part, "csrf")) { dst=nullptr; cap=33; bit=16; }
        else if (credentials && !std::strcmp(part, "ssid")) { dst=c.ssid; cap=sizeof(c.ssid); bit=1; }
        else if (credentials && !std::strcmp(part, "password")) { dst=c.password; cap=sizeof(c.password); bit=2; }
        else if (credentials && !std::strcmp(part, "endpoint")) { dst=c.endpoint; cap=sizeof(c.endpoint); bit=4; }
        else if (credentials && !std::strcmp(part, "token")) { dst=c.token; cap=sizeof(c.token); bit=8; }
        else return false;
        if (seen & bit) return false;
        if (bit == 16) { char value[33]; if (!decode(eq, std::strlen(eq), value, sizeof(value)) || std::strlen(value) != 32 || std::strcmp(value, nonce)) return false; }
        else if (!decode(eq, std::strlen(eq), dst, cap)) return false;
        seen |= bit; part = next;
    }
    if (seen != (credentials ? 31u : 16u)) return false;
    if (!credentials) return true;
    if (!c.ssid[0] && c.password[0]) return false;
    for (const unsigned char* p = reinterpret_cast<unsigned char*>(c.token); *p; ++p)
        if (*p < 33 || *p > 126) return false;
    if (!c.endpoint[0]) return true;
    // Proof endpoint is deliberately limited to a numeric IPv4 host and explicit port.
    if (std::strncmp(c.endpoint, "http://", 7)) return false;
    const char* host = c.endpoint + 7;
    const char* colon = std::strchr(host, ':');
    if (!colon || colon == host || colon - host >= 16) return false;
    char ip[16] = {}; std::memcpy(ip, host, colon - host);
    in_addr addr{};
    if (inet_pton(AF_INET, ip, &addr) != 1) return false;
    const char* port = colon + 1; unsigned value = 0;
    if (*port < '0' || *port > '9') return false;
    while (*port >= '0' && *port <= '9') {
        value = value * 10 + (*port++ - '0');
        if (value > 65535) return false;
    }
    return value && !std::strcmp(port, "/v1/frame");
}
// UTF-8 with no control characters, overlong encodings, or surrogate code points.
inline bool valid_text(const char* text) {
    const auto* p = reinterpret_cast<const unsigned char*>(text);
    while (*p) {
        uint32_t cp; unsigned extra;
        if (*p < 0x80) { cp=*p++; extra=0; }
        else if (*p >= 0xc2 && *p <= 0xdf) { cp=*p++ & 0x1f; extra=1; }
        else if (*p >= 0xe0 && *p <= 0xef) { cp=*p++ & 0x0f; extra=2; }
        else if (*p >= 0xf0 && *p <= 0xf4) { cp=*p++ & 7; extra=3; }
        else return false;
        for (unsigned i=0; i<extra; ++i) {
            if ((*p & 0xc0) != 0x80) return false;
            cp=(cp<<6) | (*p++ & 0x3f);
        }
        if ((extra==2 && cp<0x800) || (extra==3 && cp<0x10000) ||
            cp>0x10ffff || (cp>=0xd800 && cp<=0xdfff) || cp<32 || (cp>=0x7f && cp<=0x9f)) return false;
    }
    return true;
}
// Exact URL-encoded field set. Each destination includes its terminating byte.
struct FormField { const char* name; char* value; size_t capacity; };
inline bool parse_fields(char* body, FormField* fields, size_t count) {
    if (!count || count > 16) return false;
    unsigned seen = 0;
    for (char* part = body; part;) {
        char* next = std::strchr(part, '&');
        if (next) *next++ = 0;
        char* eq = std::strchr(part, '=');
        if (!eq) return false;
        *eq++ = 0;
        size_t i = 0;
        while (i < count && std::strcmp(part, fields[i].name)) ++i;
        if (i == count || (seen & (1u << i)) ||
            !decode(eq, std::strlen(eq), fields[i].value, fields[i].capacity)) return false;
        seen |= 1u << i;
        part = next;
    }
    return seen == (1u << count) - 1;
}
inline bool revision_number(const char* value, uint32_t& result) {
    if (!*value) return false;
    uint32_t n = 0;
    for (const char* p = value; *p; ++p) {
        if (*p < '0' || *p > '9' || n > (UINT32_MAX - (*p - '0')) / 10) return false;
        n = n * 10 + (*p - '0');
    }
    result = n;
    return true;
}
// Parse the pasted connection string as data. The caller keeps the raw draft.
inline bool parse_connection(const char* input, SetupCandidate& candidate) {
    const char* first = input;
    auto space = [](unsigned char c) { return c == ' ' || (c >= 9 && c <= 13); };
    while (space(*first)) ++first;
    const char* end = first + std::strlen(first);
    while (end > first && space(end[-1])) --end;
    if (end - first < 7 || std::strncmp(first, "http://", 7)) return false;
    const char* host = first + 7;
    const char* colon = host;
    while (colon < end && *colon != ':') ++colon;
    if (colon == host || colon == end || colon - host >= 16) return false;
    char ip[16]{}; std::memcpy(ip, host, colon - host);
    in_addr addr{};
    if (inet_pton(AF_INET, ip, &addr) != 1) return false;
    const char* port = colon + 1;
    if (port == end || *port < '1' || *port > '9') return false;
    const char* p = port; unsigned number = 0;
    while (p < end && *p >= '0' && *p <= '9') {
        number = number * 10 + (*p++ - '0');
        if (number > 65535) return false;
    }
    constexpr char query[] = "/?token=";
    if (end - p < static_cast<ptrdiff_t>(sizeof(query)) ||
        std::memcmp(p, query, sizeof(query) - 1)) return false;
    const char* value = p + sizeof(query) - 1;
    char token[sizeof candidate.token]{}; size_t n = 0;
    for (const char* q = value; q < end; ++q) {
        unsigned char c = *q;
        if (c == '%') {
            if (end - q < 3 || hex(q[1]) < 0 || hex(q[2]) < 0) return false;
            c = (hex(q[1]) << 4) | hex(q[2]); q += 2;
        } else if (c == '&' || c == '#') return false;
        if (c < 33 || c > 126 || n + 1 >= sizeof token) return false;
        token[n++] = c;
    }
    if (!n) return false;
    int written = std::snprintf(candidate.endpoint, sizeof candidate.endpoint,
                                "http://%s:%u/v1/frame", ip, number);
    if (written < 0 || static_cast<size_t>(written) >= sizeof candidate.endpoint) return false;
    std::memcpy(candidate.token, token, n + 1);
    std::memset(token, 0, sizeof token);
    return true;
}
inline bool resolve_wifi(SetupCandidate& c) {
    if(c.ssid[0] && c.password[0])return true;
    if(!c.ssid[0] && c.password[0])return false;
    WifiProfile saved{};const auto err=LoadWifiProfile(saved);
    bool ok=err==ESP_OK || (err==ESP_ERR_NVS_NOT_FOUND && c.ssid[0]);
    if(err==ESP_OK){
        if(!c.ssid[0])std::memcpy(c.ssid,saved.ssid,sizeof c.ssid);
        if(!std::strcmp(c.ssid,saved.ssid))std::memcpy(c.password,saved.password,sizeof c.password);
    }
    volatile unsigned char* wipe=reinterpret_cast<volatile unsigned char*>(&saved);
    for(size_t i=0;i<sizeof saved;++i)wipe[i]=0;
    return ok;
}
inline bool resolve_saved(SetupCandidate& c) {
    bool ok = true;
    ok=resolve_wifi(c);
    if (ok && (!c.endpoint[0] || !c.token[0])) {
        ServerProfile saved{};
        ok = LoadServerProfile(saved) == ESP_OK;
        if (ok) {
            if (!c.endpoint[0]) std::memcpy(c.endpoint,saved.endpoint,sizeof c.endpoint);
            if (!c.token[0]) std::memcpy(c.token,saved.token,sizeof c.token);
        }
        volatile unsigned char* wipe = reinterpret_cast<volatile unsigned char*>(&saved);
        for (size_t i=0; i<sizeof saved; ++i) wipe[i]=0;
    }
    return ok;
}
// Compare resolved values without returning stored secrets to the browser.
inline bool configuration_changed(const SetupCandidate& c) {
    WifiProfile w{};ServerProfile s{};
    const auto we=LoadWifiProfile(w),se=LoadServerProfile(s);
    const bool readable=(we==ESP_OK||we==ESP_ERR_NVS_NOT_FOUND)&&(se==ESP_OK||se==ESP_ERR_NVS_NOT_FOUND);
    const bool changed=readable&&(we!=ESP_OK||se!=ESP_OK||std::strcmp(c.ssid,w.ssid)||std::strcmp(c.password,w.password)||std::strcmp(c.endpoint,s.endpoint)||std::strcmp(c.token,s.token));
    volatile unsigned char* wp=reinterpret_cast<volatile unsigned char*>(&w);for(size_t i=0;i<sizeof w;++i)wp[i]=0;
    volatile unsigned char* sp=reinterpret_cast<volatile unsigned char*>(&s);for(size_t i=0;i<sizeof s;++i)sp[i]=0;
    return changed;
}

}
