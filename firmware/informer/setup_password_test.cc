#include "setup_password.h"
#include <cassert>
#include <cstring>

int main() {
    char password[informer::kSetupPasswordLength + 1];
    unsigned next = 0;
    for (int session = 0; session < 256; ++session) {
        informer::generate_setup_password(password, [&] { return uint8_t(next++); });
        assert(std::strlen(password) == 8);
        for (char c : password) if (c) {
            assert(std::strchr(informer::kSetupPasswordAlphabet, c));
            assert(!std::strchr("O0IL1S5Z2B8G6abcdefghijklmnopqrstuvwxyz", c));
        }
    }
    next = 0;
    informer::generate_setup_password(password, [&] { return uint8_t(next++ == 0 ? 255 : next - 2); });
    assert(std::strncmp(password, informer::kSetupPasswordAlphabet, 8) == 0);
    assert(next == 9);
}
