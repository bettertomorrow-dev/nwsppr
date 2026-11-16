#include "frame_validation.h"
#include <cassert>
#include <cstdio>
#include <cstring>

int main() {
    uint8_t body[kFrameSize] = {}, buffer[kFrameSize];
    for (size_t i = 0; i < kFrameSize; ++i) body[i] = static_cast<uint8_t>(i);
    unsigned char digest[32]; unsigned int digest_len = 0;
    assert(EVP_Digest(body, sizeof(body), digest, &digest_len, EVP_sha256(), nullptr) == 1);
    char checksum[65];
    for (size_t i = 0; i < 32; ++i) std::sprintf(checksum + i * 2, "%02x", digest[i]);
    FrameMetadata m{200, "application/octet-stream", "30000", "bwry2bpp-v1", checksum, "1794700000", nullptr};
    {
        FrameValidator v(buffer); assert(v.begin(m) == FrameError::ok);
        assert(v.write(body, 12345) == FrameError::ok);
        assert(v.write(body + 12345, sizeof(body) - 12345) == FrameError::ok);
        assert(v.finish() == FrameError::ok); assert(std::memcmp(body, buffer, sizeof(body)) == 0);
        assert(v.snapshot_time() == 1794700000ULL);
    }
    {
        FrameValidator v(buffer); assert(v.begin(m) == FrameError::ok);
        body[0] ^= 1; assert(v.write(body, sizeof(body)) == FrameError::ok);
        assert(v.finish() == FrameError::checksum_mismatch); body[0] ^= 1;
    }
    { FrameValidator v(buffer); assert(v.begin(m) == FrameError::ok); assert(v.write(body, 1) == FrameError::ok); assert(v.finish() == FrameError::body_too_short); }
    { FrameValidator v(buffer); assert(v.begin(m) == FrameError::ok); assert(v.write(body, sizeof(body)) == FrameError::ok); assert(v.write(body, 1) == FrameError::body_too_long); assert(v.finish() == FrameError::body_too_long); }
    { auto bad = m; bad.content_length = "29999"; FrameValidator v(buffer); assert(v.begin(bad) == FrameError::content_length); }
    { auto bad = m; bad.format = "other"; FrameValidator v(buffer); assert(v.begin(bad) == FrameError::format); }
    { auto bad = m; bad.sha256 = "INVALID"; FrameValidator v(buffer); assert(v.begin(bad) == FrameError::checksum_metadata); }
    { auto bad = m; bad.status = 302; FrameValidator v(buffer); assert(v.begin(bad) == FrameError::status); }
    { auto bad = m; bad.content_encoding = "gzip"; FrameValidator v(buffer); assert(v.begin(bad) == FrameError::content_encoding); }
    { auto bad = m; bad.content_type = "text/plain"; FrameValidator v(buffer); assert(v.begin(bad) == FrameError::content_type); }
    { auto bad = m; bad.snapshot_time = "999999999999999999999"; FrameValidator v(buffer); assert(v.begin(bad) == FrameError::snapshot_time); }
    std::puts("frame validation tests passed");
}
