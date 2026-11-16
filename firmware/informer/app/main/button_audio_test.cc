#include "button_audio_pcm.h"
#include "button_audio_lifecycle.h"
#include <algorithm>
#include <cassert>
#include <cstdlib>
#include <vector>

static void state_tests() {
    assert(ButtonCueForHeldMs(0) == ButtonCue::Short);
    assert(ButtonCueForHeldMs(3990) == ButtonCue::Short);
    assert(ButtonCueForHeldMs(4000) == ButtonCue::Long);
    assert(ButtonCueForHeldMs(5000) == ButtonCue::Long);
    assert(kButtonAudioInitWindowUs == 150000);
    assert(kButtonAudioSettleUs == 200000);
    assert(kButtonAudioFirstPcmWindowUs == 350000);
    for (ButtonCue cue : {ButtonCue::Short, ButtonCue::Long}) {
        ButtonAudioState delayed;
        assert(delayed.recognize(cue, 1000000));
        delayed.release_gate();
        assert(delayed.begin(1149999)); // amp admission is just inside 150 ms
        assert(ButtonAudioStartRemainingMs(delayed.recognized_us, 1349000) == 1);
        assert(ButtonAudioStartRemainingMs(delayed.recognized_us, 1350000) == 0);
    }
    ButtonAudioState late_init;
    assert(late_init.recognize(ButtonCue::Short, 2000000));
    late_init.release_gate();
    assert(!late_init.begin(2150000)); // amp admission expires at 150 ms

    ButtonAudioState short_press;
    assert(short_press.recognize(ButtonCue::Short, 1000));
    assert(!short_press.may_start(1000));
    assert(!short_press.expired(150999));
    assert(short_press.expired(151000));
    short_press.release_gate();
    assert(!short_press.begin(151000)); // stale while ADC gate was closed

    ButtonAudioState gated_long;
    assert(gated_long.recognize(ButtonCue::Long, 4000000));
    assert(!gated_long.may_start(4000000)); // recognition does not power audio
    gated_long.release_gate();
    assert(gated_long.begin(4050000)); // gate release within the fresh window
    assert(!gated_long.begin(4050000)); // one start per gesture
    assert(!gated_long.recognize(ButtonCue::Short, 4050000)); // long release adds no cue

    ButtonAudioState stale_long;
    assert(stale_long.recognize(ButtonCue::Long, 0));
    stale_long.release_gate();
    assert(!stale_long.begin(150000)); // long cue cannot play after its start deadline

    ButtonAudioState cancelled;
    assert(cancelled.recognize(ButtonCue::Short, 0));
    cancelled.release_gate();
    cancelled.cancel();
    assert(!cancelled.may_start(1)); // pending cue cannot restart after stop
    assert(!cancelled.recognize(ButtonCue::Long, 1));
    assert(cancelled.notify_after_create(false)); // stop raced task publication

    ButtonAudioState enabled;
    assert(!enabled.notify_after_create(false));
    assert(enabled.notify_after_create(true)); // audio was disabled during creation
}

static void proof_settle_tests() {
    int64_t now = 1000000;
    int waits = 0;
    assert(RunButtonAudioSettle([&] { return now; }, [] { return false; }, [&] {
        ++waits;
        now += 10000;
    }));
    assert(waits == 20 && now == 1200000);

    now = 0;
    waits = 0;
    bool stopped = false;
    int cleanup_count = 0, drain_count = 0;
    auto result = RunButtonAudioLifecycle(
        [] { return true; },
        [&] {
            return RunButtonAudioSettle([&] { return now; }, [&] { return stopped; }, [&] {
                ++waits;
                now += 10000;
                if (now >= 50000)
                    stopped = true;
            });
        },
        [&] { ++drain_count; return true; },
        [&] { ++cleanup_count; return true; },
        [&] { return stopped; });
    assert(!result.cue_ok && result.cleanup_ok);
    assert(stopped && waits == 5 && drain_count == 0 && cleanup_count == 1);
}

static void pcm_tests() {
    assert(kButtonAudioRate == 16000);
    assert(kShortSamples == 480 && kLongSamples == 960);
    assert(kShortSamples * 1000 / kButtonAudioRate == 30);
    assert(kLongSamples * 1000 / kButtonAudioRate == 60);
    int measured_peaks[2] = {};
    for (auto cue : {ButtonCue::Short, ButtonCue::Long}) {
        const size_t n = cue == ButtonCue::Short ? kShortSamples : kLongSamples;
        int peak = 0;
        bool audible = false;
        uint64_t short_hash = 14695981039346656037ULL;
        for (size_t i = 0; i < n; ++i) {
            const int sample = ButtonAudioSample(cue, i);
            peak = std::max(peak, std::abs(sample));
            audible |= sample != 0;
            if (cue == ButtonCue::Short) {
                const uint16_t bits = static_cast<uint16_t>(sample);
                short_hash = (short_hash ^ (bits & 0xff)) * 1099511628211ULL;
                short_hash = (short_hash ^ (bits >> 8)) * 1099511628211ULL;
            }
        }
        measured_peaks[cue == ButtonCue::Short ? 0 : 1] = peak;
        assert(ButtonAudioSample(cue, 0) == 0);
        assert(ButtonAudioSample(cue, n - 1) == 0);
        assert(ButtonAudioSample(cue, n) == 0);
        assert(audible && peak > 0 && peak < 32768);
        if (cue == ButtonCue::Short)
            assert(short_hash == 8704852020729925201ULL); // unchanged PCM
    }
    assert(measured_peaks[0] == kButtonAudioPeak);
    assert(measured_peaks[1] == kButtonAudioLongPeak);
    assert(measured_peaks[1] == 2 * measured_peaks[0]);
}

static void lifecycle_tests() {
    {
        std::vector<int> calls;
        auto result = RunButtonAudioLifecycle(
            [&] { calls.push_back(1); return true; },
            [&] { calls.push_back(2); return true; },
            [&] { calls.push_back(3); return true; },
            [&] { calls.push_back(4); return true; }, [] { return false; });
        assert(result.cue_ok && result.cleanup_ok && (calls == std::vector<int>{1, 2, 3, 4}));
    }
    {
        std::vector<int> calls;
        auto result = RunButtonAudioLifecycle(
            [&] { calls.push_back(1); return false; },
            [&] { calls.push_back(2); return true; },
            [&] { calls.push_back(3); return true; },
            [&] { calls.push_back(4); return true; }, [] { return false; });
        assert(!result.cue_ok && result.cleanup_ok && (calls == std::vector<int>{1, 4}));
    }
    {
        std::vector<int> calls;
        auto result = RunButtonAudioLifecycle(
            [&] { calls.push_back(1); return true; },
            [&] { calls.push_back(2); return false; },
            [&] { calls.push_back(3); return true; },
            [&] { calls.push_back(4); return true; }, [] { return false; });
        assert(!result.cue_ok && result.cleanup_ok && (calls == std::vector<int>{1, 2, 4}));
    }
    {
        std::vector<int> calls;
        auto result = RunButtonAudioLifecycle(
            [&] { calls.push_back(1); return true; },
            [&] { calls.push_back(2); return true; },
            [&] { calls.push_back(3); return false; },
            [&] { calls.push_back(4); return true; }, [] { return false; });
        assert(!result.cue_ok && result.cleanup_ok && (calls == std::vector<int>{1, 2, 3, 4}));
    }
    {
        std::vector<int> calls;
        bool stopped = true; // pending cue cancelled before worker starts
        auto result = RunButtonAudioLifecycle(
            [&] { calls.push_back(1); return true; },
            [&] { calls.push_back(2); return true; },
            [&] { calls.push_back(3); return true; },
            [&] { calls.push_back(4); return true; }, [&] { return stopped; });
        assert(!result.cue_ok && result.cleanup_ok && (calls == std::vector<int>{4}));
    }
    {
        std::vector<int> calls;
        bool stopped = false;
        auto result = RunButtonAudioLifecycle(
            [&] { calls.push_back(1); stopped = true; return true; },
            [&] { calls.push_back(2); return true; },
            [&] { calls.push_back(3); return true; },
            [&] { calls.push_back(4); return true; }, [&] { return stopped; });
        assert(!result.cue_ok && result.cleanup_ok && (calls == std::vector<int>{1, 4}));
    }
    {
        std::vector<int> calls;
        bool stopped = false;
        auto result = RunButtonAudioLifecycle(
            [&] { calls.push_back(1); return true; },
            [&] { calls.push_back(2); stopped = true; return true; },
            [&] { calls.push_back(3); return true; },
            [&] { calls.push_back(4); return true; }, [&] { return stopped; });
        assert(!result.cue_ok && result.cleanup_ok && (calls == std::vector<int>{1, 2, 4}));
    }
    {
        auto result = RunButtonAudioLifecycle(
            [] { return true; }, [] { return true; }, [] { return true; },
            [] { return false; }, [] { return false; });
        assert(result.cue_ok && !result.cleanup_ok);
    }
    {
        auto result = RunButtonAudioLifecycle(
            [] { return false; }, [] { return true; }, [] { return true; },
            [] { return false; }, [] { return false; });
        assert(!result.cue_ok && !result.cleanup_ok);
    }
}

int main() {
    state_tests();
    pcm_tests();
    lifecycle_tests();
    proof_settle_tests();
}
