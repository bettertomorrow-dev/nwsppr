#pragma once
#include "setup_form.h"
#include <cstring>
namespace informer::setup_detail {
struct ScanItem { char ssid[33]{}; int rssi = 0; unsigned security = 0; };
inline constexpr unsigned kMaxScanResults = 40;
struct ScanResults {
    ScanItem items[kMaxScanResults]{}; unsigned count = 0;
    void add(const char* ssid, int rssi, unsigned security, const char* own) {
        size_t len = strnlen(ssid,33);
        if (!len || len > 32 || !valid_text(ssid) || !std::strcmp(ssid,own)) return;
        for (unsigned i=0;i<count;++i) {
            if (items[i].security == security && !std::strcmp(items[i].ssid,ssid)) {
                if (rssi <= items[i].rssi) return;
                for (unsigned j=i+1;j<count;++j) items[j-1]=items[j];
                --count; break;
            }
        }
        unsigned pos=0; while(pos<count && items[pos].rssi>=rssi) ++pos;
        if(pos>=kMaxScanResults) return;
        if(count<kMaxScanResults) ++count;
        for(unsigned i=count-1;i>pos;--i) items[i]=items[i-1];
        std::memcpy(items[pos].ssid,ssid,len+1); items[pos].rssi=rssi; items[pos].security=security;
    }
};
}
