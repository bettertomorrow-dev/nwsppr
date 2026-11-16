#pragma once

#include <cstddef>
#include <cstdint>

#ifdef ESP_PLATFORM
#include <psa/crypto.h>
#else
#include <openssl/evp.h>
#endif

constexpr size_t kFrameSize = 30000;

enum class FrameError {
    ok, status, content_type, content_length, format, checksum_metadata,
    snapshot_time, content_encoding, body_too_long, body_too_short,
    checksum_mismatch, hash_failure, invalid_state
};

struct FrameMetadata {
    int status;
    const char* content_type;
    const char* content_length;
    const char* format;
    const char* sha256;
    const char* snapshot_time;
    // nullptr means the Content-Encoding header was absent.
    const char* content_encoding;
};

// The caller owns a kFrameSize buffer and must not display it until finish()
// returns ok. Feed every received byte, including any beyond Content-Length.
class FrameValidator {
public:
    explicit FrameValidator(uint8_t* buffer);
    ~FrameValidator();
    FrameValidator(const FrameValidator&) = delete;
    FrameValidator& operator=(const FrameValidator&) = delete;
    FrameError begin(const FrameMetadata& metadata);
    FrameError write(const uint8_t* data, size_t length);
    FrameError finish();
    uint64_t snapshot_time() const { return snapshot_time_; }
private:
    uint8_t* buffer_;
    size_t size_ = 0;
    uint64_t snapshot_time_ = 0;
    uint8_t expected_[32] = {};
    FrameError error_ = FrameError::invalid_state;
    bool started_ = false;
    bool finished_ = false;
#ifdef ESP_PLATFORM
    psa_hash_operation_t hash_ = PSA_HASH_OPERATION_INIT;
#else
    EVP_MD_CTX* hash_;
#endif
};
