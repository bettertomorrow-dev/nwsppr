#include "network_retry.h"
#include <cassert>

int main() {
    int64_t now=0;
    int attempts=0;
    const auto clock=[&]{return now;};
    const auto sleep=[&](int64_t us){assert(us>0&&us<=250000);now+=us;};
    auto result=informer::retry_network_until(30000000,FetchError::wifi_timeout,
        [&](int64_t deadline){assert(deadline==30000000);return ++attempts<3?FetchError::wifi:FetchError::ok;},clock,sleep);
    assert(result==FetchError::ok&&attempts==3&&now==500000);
    now=0;attempts=0;
    result=informer::retry_network_until(30000000,FetchError::wifi_timeout,
        [&](int64_t){++attempts;return FetchError::wifi;},clock,sleep);
    assert(result==FetchError::wifi_timeout&&now==30000000&&attempts==120);
    now=0;attempts=0;
    result=informer::retry_network_until(30000000,FetchError::http_timeout,
        [&](int64_t deadline){assert(deadline==30000000);++attempts;now=now+20000000<deadline?now+20000000:deadline;return FetchError::http;},clock,sleep);
    assert(result==FetchError::http_timeout&&attempts==2&&now==30000000);
    now=0;attempts=0;
    result=informer::retry_network_until(30000000,FetchError::http_timeout,
        [&](int64_t){return ++attempts<3?FetchError::http:FetchError::ok;},clock,sleep);
    assert(result==FetchError::ok&&attempts==3);
    now=0;attempts=0;
    result=informer::retry_network_until(30000000,FetchError::http_timeout,
        [&](int64_t){++attempts;return FetchError::invalid_response;},clock,sleep);
    assert(result==FetchError::invalid_response&&attempts==1&&now==0);
    now=30000000;attempts=0;
    result=informer::retry_network_until(30000000,FetchError::http_timeout,
        [&](int64_t){++attempts;return FetchError::ok;},clock,sleep);
    assert(result==FetchError::http_timeout&&attempts==0);
}
