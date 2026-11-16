#pragma once
#include <cstddef>
#include <cstdint>
#include <cstring>

// Returns response length, or zero for unsupported/malformed queries.
inline size_t captive_dns_reply(uint8_t* p, size_t n, size_t capacity) {
    if (n < 17 || n > 512 || capacity < n || (p[2] & 0xfe) || p[3] ||
        p[4] || p[5] != 1 || p[6] || p[7] || p[8] || p[9] || p[10] || p[11] > 1) return 0;
    size_t pos = 12, name_len = 1;
    while (pos < n && p[pos]) {
        size_t label = p[pos++];
        if (label > 63 || label > n - pos || name_len + label + 1 > 255) return 0;
        name_len += label + 1; pos += label;
    }
    if (pos >= n || n - pos < 5) return 0;
    ++pos;
    size_t question_end = pos + 4;
    if (p[11]) {
        // Accept a well-formed EDNS OPT record, but do not echo its options.
        if (n - question_end < 11 || p[question_end] || p[question_end+1] || p[question_end+2] != 41) return 0;
        size_t options = (static_cast<size_t>(p[question_end+9]) << 8) | p[question_end+10];
        if (n - question_end != 11 + options) return 0;
    } else if (n != question_end) return 0;
    n = question_end; p[11] = 0;
    bool answer = p[pos] == 0 && p[pos + 1] == 1 && p[pos + 2] == 0 && p[pos + 3] == 1;
    if (answer && (n + 16 > capacity || n + 16 > 512)) return 0;
    p[2] = 0x84 | (p[2] & 1); p[3] = 0;
    p[6] = 0; p[7] = answer ? 1 : 0;
    if (answer) {
        const uint8_t record[] = {0xc0,0x0c,0,1,0,1,0,0,0,0,0,4,192,168,4,1};
        std::memcpy(p+n, record, sizeof record); n += sizeof record;
    }
    return n;
}
