#pragma once
#include <cstddef>
#include <cstdint>

namespace informer {
constexpr char kSetupPasswordAlphabet[] = "ACDEFHJKMNPQRTUVWXY3479";
constexpr size_t kSetupPasswordLength = 8;

template <typename RandomByte>
void generate_setup_password(char (&password)[kSetupPasswordLength + 1], RandomByte random_byte) {
    constexpr size_t count = sizeof(kSetupPasswordAlphabet) - 1;
    constexpr unsigned limit = 256 - 256 % count;
    for (size_t i = 0; i < kSetupPasswordLength;) {
        const uint8_t byte = random_byte();
        if (byte < limit) password[i++] = kSetupPasswordAlphabet[byte % count];
    }
    password[kSetupPasswordLength] = '\0';
}
}
