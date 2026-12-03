#include "button_audio.h"
#include "esp_timer.h"
#include <cstdlib>
#include <cstdio>
#include <ctime>
#include <sys/time.h>
#include "driver/gpio.h"
#include "driver/rtc_io.h"
#include "esp_attr.h"
#include "esp_sleep.h"
#include "esp_system.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "nvs.h"
#include "nvs_flash.h"
#include "battery.h"
#include "config_store.h"
#include "esp_log.h"
#include "frame_validation.h"
#include "local_screen.h"
#include "network_fetch.h"
#include "panel_esp.h"
#include "setup_mode.h"

#ifdef INFORMER_TIMER_PROOF
constexpr int64_t interval = 60LL * 1000000;
#else
constexpr int64_t interval = 6LL * 60 * 60 * 1000000;
#endif
constexpr uint32_t magic = 0x494e4632;
struct Retained { uint32_t magic; int64_t deadline; bool release, fault, in_progress, clock_valid; int battery; uint64_t last_success; };
RTC_NOINIT_ATTR static Retained state;
static nvs_handle_t store;
static bool storage_ok, panel_fault;
static uint8_t *frame;
static BatteryReading battery;
#ifdef INFORMER_DIAGNOSTIC
enum Field { RESET, WAKE, ENTRY, PRE_MAGIC, PRE_RELEASE, PRE_FAULT, PRE_PROGRESS,
 PRE_CLOCK, PRE_BATTERY, INIT_ERR, OPEN_ERR, FAULT_ERR, FAULT_VALUE,
 SSID_OPEN, SSID_QUERY, SSID_PRESENT, PASSWORD_OPEN, PASSWORD_QUERY, PASSWORD_PRESENT, ENDPOINT_OPEN, ENDPOINT_QUERY, ENDPOINT_PRESENT,
 TOKEN_OPEN, TOKEN_QUERY, TOKEN_PRESENT, DUE, MANUAL, INITIAL, HELD_MS, RELEASE_AFTER, BRANCH, VETO, FETCH, BATTERY_MV,
 BATTERY_STATE, BATTERY_ALERT, BATTERY_CONFIGURED, EXT_ERR, TIMER_ERR, FIELDS };
struct Diagnostic { uint32_t version, next, count; int32_t records[8][FIELDS]; };
static_assert(sizeof(Diagnostic)==12 + 8 * FIELDS * sizeof(int32_t), "diagnostic blob layout");
static Diagnostic diag{};
static int32_t rec[FIELDS];
static void led(int level) { gpio_hold_dis(GPIO_NUM_3); gpio_set_level(GPIO_NUM_3, level); gpio_hold_en(GPIO_NUM_3); }
static void flashes(int count) { for (int i=0;i<count;i++) { led(0); vTaskDelay(pdMS_TO_TICKS(120)); led(1); vTaskDelay(pdMS_TO_TICKS(120)); } }
static void diag_fail() { while (true) { flashes(6); vTaskDelay(pdMS_TO_TICKS(1000)); } }
static void save_diag() {
    if (!storage_ok) diag_fail();
    size_t size=sizeof diag; esp_err_t e=nvs_get_blob(store,"diagnostic",&diag,&size);
    if (e==ESP_ERR_NVS_NOT_FOUND) { diag={}; diag.version=1; }
    else if (e!=ESP_OK || size!=sizeof diag || diag.version!=1 || diag.next>=8 || diag.count>8) diag_fail();
    for (int i=0;i<FIELDS;i++) diag.records[diag.next][i]=rec[i];
    diag.next=(diag.next+1)%8; if (diag.count<8) ++diag.count;
    if (nvs_set_blob(store,"diagnostic",&diag,sizeof diag)!=ESP_OK || nvs_commit(store)!=ESP_OK) diag_fail();
}
#endif
static int64_t now() { timeval tv{}; gettimeofday(&tv, nullptr); return int64_t(tv.tv_sec)*1000000+tv.tv_usec; }
static void delay(int ms) { vTaskDelay(pdMS_TO_TICKS(ms)); }
static void output(gpio_num_t pin, int level) {
    gpio_set_level(pin, level);
    gpio_config_t cfg{}; cfg.pin_bit_mask = 1ULL << pin; cfg.mode = GPIO_MODE_OUTPUT;
    gpio_config(&cfg); gpio_hold_dis(pin); gpio_hold_en(pin);
}
#ifndef INFORMER_DIAGNOSTIC
static bool mark(uint8_t value) {
    return storage_ok && nvs_set_u8(store, "panel_fault", value) == ESP_OK && nvs_commit(store) == ESP_OK;
}
static bool refresh() {
    if (panel_fault || !frame || !mark(1)) { panel_fault = true; state.fault = true; return false; }
    state.in_progress = true;
    EspPanel panel;
    bool ok = panel_refresh(panel, frame, kFrameSize);
    if (ok && mark(0)) { state.in_progress = false; return true; }
    panel_fault = true; state.fault = true; return false;
}
static void battery_text(char *out, size_t len) {
    if (battery.mv < 0) snprintf(out, len, "Battery unknown");
    else if (battery.percent < 0) snprintf(out, len, "%d mV", battery.mv);
    else snprintf(out, len, "%d%% (%d mV)", battery.percent, battery.mv);
}
static void time_text(uint64_t epoch, char *out, size_t len) {
    if (!epoch) { snprintf(out, len, "Time unavailable"); return; }
    time_t t = static_cast<time_t>(epoch); tm local{};
    if (!localtime_r(&t, &local) || !strftime(out, len, "%d.%m.%Y %H:%M", &local)) snprintf(out, len, "Time unavailable");
}
static bool draw_setup(const char *ssid, const char *password, const char *message) {
    if (panel_fault || !frame) return false;
    informer::draw_setup_screen(frame, ssid, password, message); return refresh();
}
static bool draw_setup_notice(const char* title,const char* detail,bool terminal,bool return_to_setup) {
    if(panel_fault||!frame)return false;
    informer::draw_setup_notice(frame,title,detail,terminal,return_to_setup);return refresh();
}
static SetupProbeResult probe_wifi(const SetupCandidate& c) {
    if (panel_fault) return {false,false,"Display unavailable"};
    const bool ok=test_wifi_with_config(c.ssid,c.password)==FetchError::ok;
    return {ok,false,ok?"Wi-Fi connected":"Wi-Fi test failed"};
}
static SetupProbeResult probe(const SetupCandidate& c) {
    if (panel_fault || !frame) return {false, false, "Display unavailable"};
    bool wifi = false; uint64_t epoch = 0;
    auto result = fetch_frame_with_config(c.ssid, c.password, c.endpoint, c.token, frame, kFrameSize, battery.mv, battery.percent, epoch, wifi);
    return {wifi, result == FetchError::ok, result == FetchError::ok ? "Connection successful" : (wifi ? "Server test failed" : "Wi-Fi test failed")};
}
#endif
static bool missing_configuration() {
    WifiProfile wifi{}; ServerProfile server{};
    const auto w=LoadWifiProfile(wifi), t=LoadServerProfile(server);
#ifdef INFORMER_DIAGNOSTIC
    rec[SSID_QUERY]=rec[PASSWORD_QUERY]=w; rec[ENDPOINT_QUERY]=rec[TOKEN_QUERY]=t;
    rec[SSID_PRESENT]=rec[PASSWORD_PRESENT]=(w==ESP_OK);
    rec[ENDPOINT_PRESENT]=rec[TOKEN_PRESENT]=(t==ESP_OK);
#endif
    volatile unsigned char* p=reinterpret_cast<volatile unsigned char*>(&wifi);
    for (size_t i=0;i<sizeof wifi;++i) p[i]=0;
    p=reinterpret_cast<volatile unsigned char*>(&server);
    for (size_t i=0;i<sizeof server;++i) p[i]=0;
    if ((w!=ESP_OK && w!=ESP_ERR_NVS_NOT_FOUND) || (t!=ESP_OK && t!=ESP_ERR_NVS_NOT_FOUND)) {
        ESP_LOGE("informer","Configuration read failed: %d/%d",int(w),int(t)); return false;
    }
    return w==ESP_ERR_NVS_NOT_FOUND || t==ESP_ERR_NVS_NOT_FOUND;
}
static void update() {
    uint64_t epoch = 0;
    auto result = fetch_frame(frame, kFrameSize, battery.mv, battery.percent, epoch);
#ifdef INFORMER_DIAGNOSTIC
    rec[FETCH]=int(result);
    return;
#else
    uint64_t last = 0;
    if (result == FetchError::ok) {
        if (!state.clock_valid) {
            int64_t old = now(); timeval tv{static_cast<time_t>(epoch), 0};
            if (settimeofday(&tv, nullptr) == 0) { state.deadline += now()-old; state.clock_valid = true; }
        }
        if (refresh()) {
            state.last_success=epoch;
            auto saved=nvs_set_u64(store,"last_success",epoch);
            if (saved==ESP_OK) saved=nvs_commit(store);
            if (saved!=ESP_OK) ESP_LOGE("informer","Last-success persistence failed: %d",int(saved));
        }
    } else if (!panel_fault) {
        nvs_get_u64(store, "last_success", &last);
        if (state.last_success>last) last=state.last_success;
        char attempt[48], previous[48], power[48];
        time_text(state.clock_valid ? now()/1000000 : 0, attempt, sizeof attempt);
        time_text(last, previous, sizeof previous); battery_text(power, sizeof power);
        if (result == FetchError::missing_config)
            informer::draw_setup_notice(frame, "SETUP REQUIRED",
                "Wi-Fi or server settings\nare missing. Open setup to\nconfigure this device.", true, false);
        else informer::draw_error_screen(frame, "Update failed", attempt, previous, power);
        refresh();
    }
#endif
}
static BatteryDecision sample_battery() {
    battery = MeasureBattery();
    int32_t warn=0, crit=0, hyst=0;
    const auto w=storage_ok ? nvs_get_i32(store,"warn_mv",&warn) : ESP_ERR_INVALID_STATE;
    const auto c=storage_ok ? nvs_get_i32(store,"crit_mv",&crit) : ESP_ERR_INVALID_STATE;
    const auto h=storage_ok ? nvs_get_i32(store,"hyst_mv",&hyst) : ESP_ERR_INVALID_STATE;
    const bool read_error=(w!=ESP_OK && w!=ESP_ERR_NVS_NOT_FOUND) ||
        (c!=ESP_OK && c!=ESP_ERR_NVS_NOT_FOUND) || (h!=ESP_OK && h!=ESP_ERR_NVS_NOT_FOUND);
    const bool configured=w==ESP_OK && c==ESP_OK && h==ESP_OK;
    if (!configured) warn=crit=hyst=0;
    auto decision=BatteryPolicy(battery.mv,{warn,crit,hyst},static_cast<BatteryState>(state.battery));
    decision.config_error=read_error;
    if (read_error) ESP_LOGE("informer","Battery configuration read failed: %d/%d/%d",int(w),int(c),int(h));
#ifdef INFORMER_DIAGNOSTIC
    rec[BATTERY_MV]=battery.mv; rec[BATTERY_STATE]=int(decision.state); rec[BATTERY_ALERT]=decision.alert; rec[BATTERY_CONFIGURED]=decision.configured;
#endif
    if (decision.state!=BatteryState::Unknown) state.battery=int(decision.state);
    return decision;
}
#ifdef INFORMER_AUDIO_PROOF
static void run_audio_proof() {
    rtc_gpio_init(GPIO_NUM_0);
    rtc_gpio_set_direction(GPIO_NUM_0, RTC_GPIO_MODE_INPUT_ONLY);
    rtc_gpio_pullup_en(GPIO_NUM_0);
    rtc_gpio_pulldown_dis(GPIO_NUM_0);
    const int64_t end = esp_timer_get_time() + 300LL * 1000000;
    ESP_LOGI("audio_proof", "Ready for five minutes; release BOOT before each gesture");
    while (esp_timer_get_time() < end) {
        while (!rtc_gpio_get_level(GPIO_NUM_0) && esp_timer_get_time() < end) delay(10);
        while (rtc_gpio_get_level(GPIO_NUM_0) && esp_timer_get_time() < end) delay(10);
        if (esp_timer_get_time() >= end) break;
        const bool started = StartButtonAudio();
        const int64_t hold_start = esp_timer_get_time();
        while (!rtc_gpio_get_level(GPIO_NUM_0) && esp_timer_get_time() - hold_start < 4000000)
            delay(10);
        const int held = int((esp_timer_get_time() - hold_start) / 1000);
        const ButtonCue cue = ButtonCueForHeldMs(held);
        TryPlayButtonCue(cue);
        const int64_t adc_start = esp_timer_get_time();
        const BatteryReading reading = MeasureBattery();
        const int64_t adc_us = esp_timer_get_time() - adc_start;
        ReleaseButtonAudioBatteryGate();
        const bool stopped = StopButtonAudio();
        ESP_LOGI("audio_proof", "gesture=%s held_ms=%d task=%d adc_us=%lld adc_ok=%d stopped=%d",
                 cue == ButtonCue::Long ? "long" : "short", held, started,
                 static_cast<long long>(adc_us), reading.mv >= 0, stopped);
        if (!stopped) {
            ESP_LOGE("audio_proof", "Audio shutdown failed; staying awake");
            while (true) delay(1000);
        }
    }
    ESP_LOGI("audio_proof", "Window ended; audio off, reset to test again");
    while (true) delay(1000);
}
#endif
extern "C" void app_main() {
    output(GPIO_NUM_17, 1);
    output(GPIO_NUM_6, 0);
    output(GPIO_NUM_42, 0); output(GPIO_NUM_46, 0); output(GPIO_NUM_3, 1);
    gpio_deep_sleep_hold_en();
#ifdef INFORMER_AUDIO_PROOF
    run_audio_proof();
#endif
    auto reset = esp_reset_reason(); auto wake = esp_sleep_get_wakeup_cause();
#ifdef INFORMER_DIAGNOSTIC
    for (auto &v: rec) v=-1;
    rec[RESET]=int(reset); rec[WAKE]=int(wake); rec[ENTRY]=gpio_get_level(GPIO_NUM_0);
    rec[PRE_MAGIC]=state.magic==magic;
    if (state.magic==magic && reset!=ESP_RST_POWERON) { rec[PRE_RELEASE]=state.release; rec[PRE_FAULT]=state.fault;
        rec[PRE_PROGRESS]=state.in_progress; rec[PRE_CLOCK]=state.clock_valid; rec[PRE_BATTERY]=state.battery; }
    flashes(1);
#endif
    if (state.magic != magic || reset == ESP_RST_POWERON) state = {magic, now()+interval, false, false, false, false, int(BatteryState::Unknown), 0};
    rtc_gpio_init(GPIO_NUM_0); rtc_gpio_set_direction(GPIO_NUM_0, RTC_GPIO_MODE_INPUT_ONLY);
    rtc_gpio_pullup_en(GPIO_NUM_0); rtc_gpio_pulldown_dis(GPIO_NUM_0);
    setenv("TZ", "EET-2EEST,M3.5.0/3,M10.5.0/4", 1); tzset();
#ifdef INFORMER_DIAGNOSTIC
    rec[INIT_ERR]=nvs_flash_init();
    if (rec[INIT_ERR]==ESP_OK) rec[OPEN_ERR]=nvs_open("informer",NVS_READWRITE,&store);
    storage_ok=rec[INIT_ERR]==ESP_OK && rec[OPEN_ERR]==ESP_OK;
    uint8_t fault=0; if (storage_ok) rec[FAULT_ERR]=nvs_get_u8(store,"panel_fault",&fault);
    if (storage_ok && rec[FAULT_ERR]!=ESP_OK && rec[FAULT_ERR]!=ESP_ERR_NVS_NOT_FOUND) fault=1;
    rec[FAULT_VALUE]=fault;
    missing_configuration();
#else
    storage_ok = nvs_flash_init() == ESP_OK && nvs_open("informer", NVS_READWRITE, &store) == ESP_OK;
    uint8_t fault = 0;
    if (storage_ok) { const auto e=nvs_get_u8(store,"panel_fault",&fault);
        if (e!=ESP_OK && e!=ESP_ERR_NVS_NOT_FOUND) fault=1; }
#endif
    panel_fault = !storage_ok || fault || state.fault || state.in_progress;
#ifndef INFORMER_DIAGNOSTIC
    if (panel_fault && storage_ok) mark(1);
#endif
    if (state.clock_valid && now()/1000000 < 1577836800) {
        state.clock_valid=false; state.deadline=now()+interval;
    }
    const bool due=now()>=state.deadline || wake==ESP_SLEEP_WAKEUP_TIMER;
#ifdef INFORMER_DIAGNOSTIC
    rec[DUE]=due;
#endif
    BatteryDecision decision{BatteryState::Unknown,false,false};
    if (due) { decision=sample_battery(); state.deadline=now()+interval; }
#ifdef INFORMER_DIAGNOSTIC
    rec[VETO]=panel_fault ? 1 : 0;
#endif
    if (state.release) {
#ifdef INFORMER_DIAGNOSTIC
        rec[BRANCH]=1;
#endif
        int stable = 0; for (int i=0; i<20 && stable<5; ++i) { delay(10); stable = rtc_gpio_get_level(GPIO_NUM_0) ? stable+1 : 0; }
        if (stable == 5) state.release = false;
#ifndef INFORMER_DIAGNOSTIC
        if (due && decision.alert && !panel_fault) {
            frame=static_cast<uint8_t*>(malloc(kFrameSize));
            if (frame) { char power[48]; battery_text(power,sizeof power);
                informer::draw_battery_screen(frame,decision.state==BatteryState::Critical,power);refresh(); }
            free(frame);frame=nullptr;
        }
#endif
    } else {
        bool manual = wake == ESP_SLEEP_WAKEUP_EXT0, setup = false;
#ifndef INFORMER_DIAGNOSTIC
        if (manual) StartButtonAudio();
#endif
        if (manual) { const int64_t hold_start=esp_timer_get_time();
            while (!rtc_gpio_get_level(GPIO_NUM_0) && esp_timer_get_time()-hold_start < 4000000) delay(10);
            int held=int((esp_timer_get_time()-hold_start)/1000); setup = held >= 4000;
#ifndef INFORMER_DIAGNOSTIC
            TryPlayButtonCue(ButtonCueForHeldMs(held));
#endif
#ifdef INFORMER_DIAGNOSTIC
            rec[HELD_MS]=held;
#endif
        }
        bool initial = reset == ESP_RST_POWERON;
#ifdef INFORMER_DIAGNOSTIC
        rec[MANUAL]=manual; rec[INITIAL]=initial;
#endif
        if (initial && storage_ok && missing_configuration()) setup = true;
#ifdef INFORMER_DIAGNOSTIC
        rec[BRANCH]=setup ? 3 : (manual ? 2 : (due ? 4 : 0));
        if (manual && setup) { led(0); delay(2000); led(1); }
        else if (manual) flashes(3);
#endif
        if (!panel_fault && (manual || setup || due)) {
            if (!due) decision=sample_battery();
#ifndef INFORMER_DIAGNOSTIC
            if (manual) ReleaseButtonAudioBatteryGate();
#endif
            frame = static_cast<uint8_t*>(malloc(kFrameSize));
#ifndef INFORMER_DIAGNOSTIC
            if (frame && manual && !panel_fault && (decision.config_error ||
                (decision.configured && decision.state==BatteryState::Unknown && state.battery==int(BatteryState::Critical)))) {
                uint64_t previous=state.last_success; nvs_get_u64(store,"last_success",&previous);
                if (state.last_success>previous) previous=state.last_success;
                char attempted[48],last[48]; time_text(state.clock_valid ? now()/1000000 : 0,attempted,sizeof attempted);
                time_text(previous,last,sizeof last);
                informer::draw_error_screen(frame,decision.config_error ? "Battery settings failed" : "Battery check failed",attempted,last,"Battery unknown"); refresh();
            }
            if (frame && decision.alert) { char power[48]; battery_text(power,sizeof power); informer::draw_battery_screen(frame, decision.state == BatteryState::Critical, power); refresh(); }
#endif
#ifdef INFORMER_DIAGNOSTIC
            if (!frame) rec[VETO]=2;
            else if (BatteryBlocksUpdate(decision,static_cast<BatteryState>(state.battery))) rec[VETO]=3;
            else if (manual && !setup && decision.alert) rec[VETO]=4;
            if (frame && !setup && manual && !decision.alert && !BatteryBlocksUpdate(decision,static_cast<BatteryState>(state.battery))) update();
#else
            if (frame && !panel_fault && !BatteryBlocksUpdate(decision,static_cast<BatteryState>(state.battery))) {
                if (setup) {
                    ESP_LOGI("button_audio", "setup_start_us=%lld", static_cast<long long>(esp_timer_get_time()));
                    const auto result=run_setup(probe, draw_setup, probe_wifi, draw_setup_notice, battery.percent, battery.mv);
                    if (ShouldUpdateAfterSetup(result,panel_fault,
                        BatteryBlocksUpdate(decision,static_cast<BatteryState>(state.battery)))) update();
                } else if (manual && !decision.alert) {
                    ESP_LOGI("button_audio", "update_start_us=%lld", static_cast<long long>(esp_timer_get_time()));
                    update();
                }
            }
#endif
            free(frame); frame = nullptr;
        } else {
#ifndef INFORMER_DIAGNOSTIC
            if (manual) ReleaseButtonAudioBatteryGate();
#endif
        }
    }
#ifndef INFORMER_DIAGNOSTIC
    if (!StopButtonAudio()) {
        ESP_LOGE("informer", "Audio shutdown failed; staying awake");
        while (true) delay(1000);
    }
#endif
    if (!state.release) { int waited=0; while (!rtc_gpio_get_level(GPIO_NUM_0) && waited<2000) { delay(10); waited+=10; } state.release = !rtc_gpio_get_level(GPIO_NUM_0); }
    const auto ext_error=esp_sleep_enable_ext0_wakeup(GPIO_NUM_0,state.release ? 1 : 0);
    const int64_t remaining=state.deadline-now();
    const auto timer_error=esp_sleep_enable_timer_wakeup(remaining>0 ? remaining : 1);
#ifdef INFORMER_DIAGNOSTIC
    rec[RELEASE_AFTER]=state.release; rec[EXT_ERR]=ext_error; rec[TIMER_ERR]=timer_error;
    save_diag(); flashes(2);
#endif
    if (ext_error!=ESP_OK || timer_error!=ESP_OK)
        ESP_LOGE("informer","Wake configuration failed: %d/%d",int(ext_error),int(timer_error));
    if (storage_ok) nvs_close(store);
    if (ext_error!=ESP_OK && timer_error!=ESP_OK) while (true) delay(1000);
    esp_deep_sleep_start();
}
