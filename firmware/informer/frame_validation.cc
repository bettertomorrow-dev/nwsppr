#include "frame_validation.h"

#include <cstring>

namespace {
constexpr uint64_t kStartOf2020Utc = 1577836800ULL;
constexpr uint64_t kEndOf2099Utc = 4102444799ULL;

bool equal(const char* value, const char* expected) {
    return value && std::strcmp(value, expected) == 0;
}
int hex(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    return -1;
}
}

FrameValidator::FrameValidator(uint8_t* buffer) : buffer_(buffer)
#ifndef ESP_PLATFORM
    , hash_(EVP_MD_CTX_new())
#endif
{
}
FrameValidator::~FrameValidator() {
#ifdef ESP_PLATFORM
    psa_hash_abort(&hash_);
#else
    EVP_MD_CTX_free(hash_);
#endif
}
FrameError FrameValidator::begin(const FrameMetadata& m) {
    if (started_ || !buffer_) return error_ = FrameError::invalid_state;
    started_ = true;
    if (m.status != 200) return error_ = FrameError::status;
    if (!equal(m.content_type, "application/octet-stream")) return error_ = FrameError::content_type;
    if (!equal(m.content_length, "30000")) return error_ = FrameError::content_length;
    if (!equal(m.format, "bwry2bpp-v1")) return error_ = FrameError::format;
    if (m.content_encoding && !equal(m.content_encoding, "identity")) return error_ = FrameError::content_encoding;
    if (!m.sha256 || std::strlen(m.sha256) != 64) return error_ = FrameError::checksum_metadata;
    for (size_t i = 0; i < 32; ++i) {
        int hi = hex(m.sha256[2 * i]), lo = hex(m.sha256[2 * i + 1]);
        if (hi < 0 || lo < 0) return error_ = FrameError::checksum_metadata;
        expected_[i] = static_cast<uint8_t>((hi << 4) | lo);
    }

    if (!m.snapshot_time || !*m.snapshot_time) return error_ = FrameError::snapshot_time;
    uint64_t epoch = 0;
    for (const char* p = m.snapshot_time; *p; ++p) {
        if (*p < '0' || *p > '9' || epoch > kEndOf2099Utc / 10)
            return error_ = FrameError::snapshot_time;
        epoch = epoch * 10 + (*p - '0');
        if (epoch > kEndOf2099Utc) return error_ = FrameError::snapshot_time;
    }
    if (epoch < kStartOf2020Utc) return error_ = FrameError::snapshot_time;
    snapshot_time_ = epoch;
#ifdef ESP_PLATFORM
    if (psa_crypto_init() != PSA_SUCCESS || psa_hash_setup(&hash_, PSA_ALG_SHA_256) != PSA_SUCCESS)
        return error_ = FrameError::hash_failure;
#else
    if (!hash_ || EVP_DigestInit_ex(hash_, EVP_sha256(), nullptr) != 1) return error_ = FrameError::hash_failure;
#endif
    return error_ = FrameError::ok;
}
FrameError FrameValidator::write(const uint8_t* data, size_t length) {
    if (!started_ || finished_) return FrameError::invalid_state;
    if (error_ != FrameError::ok) return error_;
    if (length > kFrameSize - size_) return error_ = FrameError::body_too_long;
    if (!data && length) return error_ = FrameError::invalid_state;
    if (!length) return FrameError::ok;
#ifdef ESP_PLATFORM
    if (psa_hash_update(&hash_, data, length) != PSA_SUCCESS) return error_ = FrameError::hash_failure;
#else
    if (EVP_DigestUpdate(hash_, data, length) != 1) return error_ = FrameError::hash_failure;
#endif
    std::memcpy(buffer_ + size_, data, length);
    size_ += length;
    return FrameError::ok;
}
FrameError FrameValidator::finish() {
    if (!started_ || finished_) return FrameError::invalid_state;
    finished_ = true;
    if (error_ != FrameError::ok) return error_;
    if (size_ != kFrameSize) return error_ = FrameError::body_too_short;
    uint8_t digest[32];
#ifdef ESP_PLATFORM
    size_t length = 0;
    if (psa_hash_finish(&hash_, digest, sizeof(digest), &length) != PSA_SUCCESS || length != sizeof(digest))
        return error_ = FrameError::hash_failure;
#else
    unsigned int length = 0;
    if (EVP_DigestFinal_ex(hash_, digest, &length) != 1 || length != sizeof(digest)) return error_ = FrameError::hash_failure;
#endif
    return error_ = std::memcmp(digest, expected_, sizeof(digest)) == 0 ? FrameError::ok : FrameError::checksum_mismatch;
}
