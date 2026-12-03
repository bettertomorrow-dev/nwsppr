#pragma once
#include "network_fetch.h"
#include <cstdint>

namespace informer {
constexpr int64_t kNetworkRetryPauseUs = 250000;

template <typename Attempt, typename Clock, typename Sleep>
FetchError retry_network_until(int64_t deadline, FetchError timeout,
                              Attempt attempt, Clock now, Sleep sleep) {
    while (now() < deadline) {
        const auto result = attempt(deadline);
        if (now() >= deadline) return timeout;
        if (result != FetchError::wifi && result != FetchError::wifi_timeout &&
            result != FetchError::http && result != FetchError::http_timeout) return result;
        const auto left = deadline - now();
        if (left > 0) sleep(left < kNetworkRetryPauseUs ? left : kNetworkRetryPauseUs);
    }
    return timeout;
}
}
