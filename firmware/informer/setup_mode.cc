#include "setup_mode.h"
#include "setup_button.h"
#include "setup_exit_policy.h"
#include "app/main/button_audio.h"
#include "driver/rtc_io.h"
#include "esp_log.h"
#include "setup_form.h"
#include "setup_session.h"
#include "setup_scan.h"
#include "captive_dns.h"
#include "config_store.h"
#include <atomic>
#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <sys/socket.h>
#include <sys/time.h>
#include <fcntl.h>
#include <unistd.h>
#include <arpa/inet.h>
#include "nvs.h"
#include "nvs_flash.h"
#include "bootloader_random.h"
#include "esp_event.h"
#include "esp_http_server.h"
#include "esp_netif.h"
#include "esp_random.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"

extern const unsigned char setup_html_start[] asm("_binary_setup_html_start");
extern const unsigned char setup_html_end[] asm("_binary_setup_html_end");
namespace {
using namespace informer::setup_detail;
constexpr int64_t timeout_us = 300LL * 1000000;
struct Session {
    std::atomic<int64_t> activity{0};
    std::atomic<bool> finished{false}, pending{false}, exit_requested{false};
    SetupCandidate candidate{};
    DraftSession draft{};
    TestResult outcome{};
    WifiTestState wifi_test{};
    SetupProbe wifi_probe = nullptr;
    bool wifi_only = false, finalize=false, reset=false;
    int battery_percent=-1,battery_mv=-1;
    unsigned ap_generation=0;
    char saved_ssid[33]{}, return_view[12]="overview";
    char csrf[33]{}, id[33]{};
    unsigned test_id = 0;
    bool saved_wifi = false, saved_server = false;
    SemaphoreHandle_t scan_lock = nullptr;
    std::atomic<int> scan_event{0};
    std::atomic<bool> scan_fault{false};
    bool scanning = false, collecting = false, scan_disabled = false;
    uint16_t scan_remaining = 0;
    const char* scan_state = "idle";
    int64_t scan_started = 0, last_scan = 0;
    char own_ssid[24]{};
    ScanResults scan_results{};
    const char* result = "Waiting for a test.";
};
struct ButtonWatch {
    Session* session;
    std::atomic<bool> stop{false}, done{false}, failed{false};
};
[[noreturn]] void unsafe_setup() {
    DisableButtonAudio();
    ESP_LOGE("setup", "Setup shutdown failed; staying awake");
    for (;;) vTaskDelay(pdMS_TO_TICKS(1000));
}
void watch_button(void* arg) {
    auto* watch=static_cast<ButtonWatch*>(arg);
    if (!StopButtonAudio()) { watch->failed.store(true); watch->done.store(true); vTaskDelete(nullptr); return; }
    SetupButtonState state;
    bool audio_started=false, dispatched=false;
    while (!watch->stop.load()) {
        auto event=state.sample(rtc_gpio_get_level(GPIO_NUM_0)!=0,esp_timer_get_time());
        if (event==SetupButtonEvent::Press) {
            audio_started=StartButtonAudio();
            if (watch->stop.load()) break;
        } else if (event==SetupButtonEvent::ShortRelease) {
            if (audio_started && !StopButtonAudio()) { watch->failed.store(true); break; }
            audio_started=false;
        } else if (event==SetupButtonEvent::Long) {
            if (watch->stop.load()) break;
            if (audio_started) { TryPlayButtonCue(ButtonCue::Long); ReleaseButtonAudioBatteryGate(); dispatched=true; }
            watch->session->exit_requested.store(true);
            break;
        }
        vTaskDelay(pdMS_TO_TICKS(10));
    }
    if (audio_started && !dispatched && !StopButtonAudio()) watch->failed.store(true);
    watch->done.store(true);
    vTaskDelete(nullptr);
}
void join_button(ButtonWatch& watch) {
    watch.stop.store(true);
    const int64_t deadline=esp_timer_get_time()+2000000;
    while (!watch.done.load() && esp_timer_get_time()<deadline) vTaskDelay(pdMS_TO_TICKS(10));
    if (!watch.done.load() || watch.failed.load()) unsafe_setup();
}
void secure_clear(void* data, size_t length) {
    volatile unsigned char* p = static_cast<volatile unsigned char*>(data);
    while (length--) *p++ = 0;
}
bool expired(Session* s) { return s->finished.load() || esp_timer_get_time() - s->activity.load() >= timeout_us; }
unsigned remaining(Session* s) {
    int64_t left = timeout_us - (esp_timer_get_time() - s->activity.load());
    return left > 0 ? static_cast<unsigned>((left + 999999) / 1000000) : 0;
}
const char* boolean(bool b) { return b ? "true" : "false"; }
esp_err_t json(httpd_req_t* req, const char* text) {
    httpd_resp_set_type(req, "application/json");
    httpd_resp_set_hdr(req, "Cache-Control", "no-store");
    return httpd_resp_sendstr(req, text);
}
esp_err_t error(httpd_req_t* req, const char* status, const char* code) {
    char msg[128]; std::snprintf(msg, sizeof msg, "{\"error\":\"%s\"}", code);
    httpd_resp_set_status(req, status); return json(req, msg);
}
bool host_ok(httpd_req_t* req) {
    char host[80]{};
    return httpd_req_get_hdr_value_str(req,"Host",host,sizeof host)==ESP_OK &&
        (!std::strcmp(host,"192.168.4.1") || !std::strcmp(host,"192.168.4.1:80"));
}
esp_err_t guard(httpd_req_t* req) {
    if (!host_ok(req)) return error(req,"403 Forbidden","invalid_host"), ESP_FAIL;
    auto* s = static_cast<Session*>(req->user_ctx);
    if (expired(s)) return error(req,"410 Gone","session_expired"), ESP_FAIL;
    return ESP_OK;
}
esp_err_t redirect(httpd_req_t* req);
esp_err_t page(httpd_req_t* req) {
    if (!host_ok(req)) return redirect(req);
    if (guard(req)!=ESP_OK) return ESP_OK;
    httpd_resp_set_type(req,"text/html; charset=utf-8");
    httpd_resp_set_hdr(req,"Cache-Control","no-store");
    return httpd_resp_send(req,reinterpret_cast<const char*>(setup_html_start),setup_html_end-setup_html_start);
}
esp_err_t redirect(httpd_req_t* req) {
    httpd_resp_set_status(req,"302 Found");
    httpd_resp_set_hdr(req,"Cache-Control","no-store");
    httpd_resp_set_hdr(req,"Location","http://192.168.4.1/?portal=1");
    return httpd_resp_send(req,nullptr,0);
}
void drain_dns(int fd) {
    for (int i=0;i<8;++i) {
        uint8_t packet[513]; sockaddr_in peer{}; socklen_t len=sizeof peer;
        int n=recvfrom(fd,packet,sizeof packet,0,reinterpret_cast<sockaddr*>(&peer),&len);
        if(n<0) break;
        size_t out=captive_dns_reply(packet,static_cast<size_t>(n),512);
        if(out) sendto(fd,packet,out,0,reinterpret_cast<sockaddr*>(&peer),len);
    }
}
esp_err_t read_body(httpd_req_t* req, char* body) {
    int fd=httpd_req_to_sockfd(req); timeval previous{}; socklen_t size=sizeof previous;
    if(fd<0 || getsockopt(fd,SOL_SOCKET,SO_RCVTIMEO,&previous,&size)!=0) return ESP_FAIL;
    int64_t deadline=esp_timer_get_time()+10000000; int got=0; esp_err_t result=ESP_OK;
    while(got<req->content_len) {
        int64_t left=deadline-esp_timer_get_time(); if(left<=0) { result=ESP_ERR_TIMEOUT; break; }
        timeval wait{static_cast<time_t>(left/1000000),static_cast<suseconds_t>(left%1000000)};
        if(setsockopt(fd,SOL_SOCKET,SO_RCVTIMEO,&wait,sizeof wait)!=0) { result=ESP_FAIL; break; }
        int n=httpd_req_recv(req,body+got,req->content_len-got);
        if(n<=0) { result=ESP_ERR_TIMEOUT; break; } got+=n;
    }
    if(esp_timer_get_time()>deadline) result=ESP_ERR_TIMEOUT;
    if(setsockopt(fd,SOL_SOCKET,SO_RCVTIMEO,&previous,sizeof previous)!=0) result=ESP_FAIL;
    if(result!=ESP_OK) secure_clear(body,2049);
    return result;
}
// The HTTP task owns draft and results. The main task touches them only after httpd_stop joins it.
bool post(httpd_req_t* req, char* body, FormField* fields, size_t count) {
    if(guard(req)!=ESP_OK) return false;
    if(static_cast<Session*>(req->user_ctx)->exit_requested.load()) { error(req,"409 Conflict","setup_exiting"); return false; }
    char origin[80]{}; esp_err_t o=httpd_req_get_hdr_value_str(req,"Origin",origin,sizeof origin);
    if(o!=ESP_ERR_NOT_FOUND && (o!=ESP_OK || std::strcmp(origin,"http://192.168.4.1"))) {
        error(req,"403 Forbidden","invalid_origin"); return false;
    }
    if(req->content_len>2048) { error(req,"413 Payload Too Large","body_too_large"); return false; }
    char type[80]{};
    if(req->content_len<=0 || httpd_req_get_hdr_value_str(req,"Content-Type",type,sizeof type)!=ESP_OK ||
       std::strcmp(type,"application/x-www-form-urlencoded")) { error(req,"400 Bad Request","invalid_request"); return false; }
    if(read_body(req,body)!=ESP_OK) { error(req,"408 Request Timeout","request_timeout"); return false; }
    if(expired(static_cast<Session*>(req->user_ctx))) { secure_clear(body,2049); error(req,"410 Gone","session_expired"); return false; }
    if(static_cast<Session*>(req->user_ctx)->exit_requested.load()) { secure_clear(body,2049); error(req,"409 Conflict","setup_exiting"); return false; }
    if(std::memchr(body,0,req->content_len)) { secure_clear(body,2049); error(req,"400 Bad Request","invalid_form"); return false; }
    // Check the nonce independently so missing and invalid nonce receive 403.
    char nonce[33]{}; bool found=false;
    for(const char* p=body; *p;) {
        const char* end=std::strchr(p,'&'); if(!end) end=p+std::strlen(p);
        if(end-p>=5 && !std::strncmp(p,"csrf=",5)) {
            if(found) { secure_clear(body,2049); error(req,"400 Bad Request","invalid_form"); return false; }
            if(!decode(p+5,end-p-5,nonce,sizeof nonce)) { secure_clear(body,2049); error(req,"403 Forbidden","invalid_csrf"); return false; }
            found=true;
        }
        p=*end ? end+1 : end;
    }
    auto* s=static_cast<Session*>(req->user_ctx);
    if(!found || std::strcmp(nonce,s->csrf)) { secure_clear(body,2049); error(req,"403 Forbidden","invalid_csrf"); return false; }
    bool valid=parse_fields(body,fields,count);
    secure_clear(body,2049);
    if(!valid) { error(req,"400 Bad Request","invalid_form"); return false; }
    return true;
}
// JSON strings use a worst-case six bytes per input byte.
void append_string(char*& out,const char* text) {
    *out++='"';
    for(const unsigned char* p=reinterpret_cast<const unsigned char*>(text);*p;++p) {
        if(*p=='"'||*p=='\\') { *out++='\\'; *out++=*p; }
        else if(*p<32) { std::sprintf(out,"\\u%04x",*p); out+=6; }
        else *out++=*p;
    }
    *out++='"'; *out=0;
}
bool has_changes(Session* s) {
    SetupCandidate c{};std::memcpy(c.ssid,s->draft.draft.ssid,sizeof c.ssid);std::memcpy(c.password,s->draft.draft.password,sizeof c.password);
    bool valid=(!s->draft.draft.connection[0]||parse_connection(s->draft.draft.connection,c))&&resolve_saved(c);
    bool ready=valid?configuration_changed(c):s->draft.draft.ssid[0]||s->draft.draft.password[0]||s->draft.draft.connection[0];
    secure_clear(&c,sizeof c);return ready;
}
esp_err_t session_info(httpd_req_t* req) {
    if(guard(req)!=ESP_OK) return ESP_OK;
    auto* s=static_cast<Session*>(req->user_ctx);
    char out[700]; std::snprintf(out,sizeof out,"{\"id\":\"%s\",\"csrf\":\"%s\",\"remaining_seconds\":%u,\"saved\":{\"wifi\":%s,\"server\":%s},\"limits\":{\"ssid_bytes\":32,\"password_bytes\":64,\"connection_bytes\":832}}",s->id,s->csrf,remaining(s),boolean(s->saved_wifi),boolean(s->saved_server));
    char* tail=out+std::strlen(out)-1;tail+=std::sprintf(tail,",\"ap_generation\":%u,\"saved_ssid\":",s->ap_generation);append_string(tail,s->saved_ssid);tail+=std::sprintf(tail,",\"battery\":{\"percent\":%d,\"millivolts\":%d}}",s->battery_percent,s->battery_mv);
    return json(req,out);
}
esp_err_t status(httpd_req_t* req) {
    if(guard(req)!=ESP_OK) return ESP_OK;
    auto* s=static_cast<Session*>(req->user_ctx);
    const auto& w=s->outcome.wifi; const auto& v=s->outcome.server;
    char out[1200];
    std::snprintf(out,sizeof out,R"JSON({"session_id":"%s","phase":"%s","remaining_seconds":%u,"test_id":%u,"tested_revision":%lld,"test_scope":"%s","wifi_tested_revision":%lld,"wifi":{"tested":%s,"ok":%s,"saved":%s},"server":{"tested":%s,"ok":%s,"saved":%s},"error":"%s"})JSON",
        s->id,s->pending.load()?(s->reset?"resetting":s->finalize?"finalizing":"testing"):s->test_id?"complete":"idle",remaining(s),s->test_id,
        static_cast<long long>(s->draft.tested_revision),s->wifi_only?"wifi":"all",static_cast<long long>(s->wifi_test.revision),
        boolean(w.tested),boolean(w.ok),boolean(w.saved),boolean(v.tested),boolean(v.ok),boolean(v.saved),s->outcome.error);
    char* tail=out+std::strlen(out)-1;tail+=std::sprintf(tail,",\"draft_revision\":%u,\"has_changes\":%s",static_cast<unsigned>(s->draft.revision),boolean(has_changes(s)));tail+=std::sprintf(tail,",\"ap_generation\":%u,\"return_view\":\"%s\",\"saved\":{\"wifi\":%s,\"server\":%s},\"saved_ssid\":",s->ap_generation,s->return_view,boolean(s->saved_wifi),boolean(s->saved_server));append_string(tail,s->saved_ssid);std::strcpy(tail,"}");
    return json(req,out);
}
esp_err_t draft_read(httpd_req_t* req) {
    char body[2049]{}, csrf[33]{}; FormField f[]={{"csrf",csrf,sizeof csrf}};
    if(!post(req,body,f,1)) return ESP_OK;
    auto* s=static_cast<Session*>(req->user_ctx);
    if(s->pending.load()) return error(req,"409 Conflict","busy");
    char* out=static_cast<char*>(std::malloc(6000)); if(!out) return error(req,"500 Internal Server Error","out_of_memory");
    char* p=out; p+=std::sprintf(p,"{\"revision\":%u,\"has_changes\":%s,\"ssid\":",static_cast<unsigned>(s->draft.revision),boolean(has_changes(s))); append_string(p,s->draft.draft.ssid);
    p+=std::sprintf(p,",\"password\":"); append_string(p,s->draft.draft.password);
    p+=std::sprintf(p,",\"connection\":"); append_string(p,s->draft.draft.connection); *p++='}'; *p=0;
    esp_err_t r=json(req,out); secure_clear(out,6000); std::free(out); return r;
}
esp_err_t draft_write(httpd_req_t* req) {
    char body[2049]{}, csrf[33]{}, rev[11]{}; Draft next{};
    FormField f[]={{"csrf",csrf,sizeof csrf},{"revision",rev,sizeof rev},{"ssid",next.ssid,sizeof next.ssid},{"password",next.password,sizeof next.password},{"connection",next.connection,sizeof next.connection}};
    if(!post(req,body,f,5)) { secure_clear(&next,sizeof next); return ESP_OK; }
    auto* s=static_cast<Session*>(req->user_ctx);
    uint32_t revision; if(!revision_number(rev,revision)) { secure_clear(&next,sizeof next); return error(req,"400 Bad Request","invalid_revision"); }
    if(!valid_text(next.ssid) || !valid_text(next.password) || !valid_text(next.connection)) {
        secure_clear(&next,sizeof next); return error(req,"400 Bad Request","invalid_form");
    }
    if(s->pending.load() || revision!=s->draft.revision) { secure_clear(&next,sizeof next); return error(req,"409 Conflict","stale_revision"); }
    s->draft.activity_us=s->activity.load();
    if(!s->draft.update(next,revision,esp_timer_get_time())) {
        secure_clear(&next,sizeof next);
        return expired(s) ? error(req,"410 Gone","session_expired") : error(req,"409 Conflict","stale_revision");
    }
    secure_clear(&next,sizeof next);
    char out[80]; std::snprintf(out,sizeof out,"{\"revision\":%u,\"has_changes\":%s}",static_cast<unsigned>(s->draft.revision),boolean(has_changes(s))); return json(req,out);
}
void scan_event_handler(void* arg, esp_event_base_t, int32_t, void* data) {
    auto* s=static_cast<Session*>(arg);
    auto* event=static_cast<wifi_event_sta_scan_done_t*>(data);
    s->scan_event.store(event && event->status==0 ? 1 : 2);
}
void stop_scan(Session* s) {
    if(s->scanning) {
        if(!s->collecting && esp_wifi_scan_stop()!=ESP_OK) s->scan_fault.store(true);
        if(esp_wifi_clear_ap_list()!=ESP_OK) s->scan_fault.store(true);
        s->scanning=false; s->collecting=false; s->scan_disabled=true; s->scan_state="error";
    }
    s->scan_event.store(0);
}
void service_scan(Session* s) {
    xSemaphoreTake(s->scan_lock,portMAX_DELAY);
    if(s->scanning) {
        int event=s->scan_event.exchange(0);
        if(esp_timer_get_time()-s->scan_started>=15000000 || event==2) {
            if(event) s->collecting=true; // Completion already ended the radio scan.
            stop_scan(s);
        } else {
            if(event==1 && !s->collecting) {
                s->scan_results={};
                if(esp_wifi_scan_get_ap_num(&s->scan_remaining)!=ESP_OK) stop_scan(s);
                else s->collecting=true;
            }
            for(unsigned i=0;s->scanning && s->collecting && s->scan_remaining && i<8;++i) {
                wifi_ap_record_t record{};
                if(esp_wifi_scan_get_ap_record(&record)!=ESP_OK) { stop_scan(s); break; }
                --s->scan_remaining;
                unsigned security=record.authmode==WIFI_AUTH_OPEN ? 0 :
                    (record.authmode==WIFI_AUTH_WPA2_PSK || record.authmode==WIFI_AUTH_WPA_WPA2_PSK || record.authmode==WIFI_AUTH_WPA2_WPA3_PSK) ? 1 : 2;
                s->scan_results.add(reinterpret_cast<const char*>(record.ssid),record.rssi,security,s->own_ssid);
            }
            if(s->scanning && s->collecting && !s->scan_remaining) {
                s->scanning=false; s->collecting=false; s->scan_state="done";
            }
        }
    }
    xSemaphoreGive(s->scan_lock);
}
esp_err_t scan_get(httpd_req_t* req) {
    if(guard(req)!=ESP_OK) return ESP_OK;
    auto* s=static_cast<Session*>(req->user_ctx);
    char* out=static_cast<char*>(std::malloc(kMaxScanResults * (2 * 32 + 96) + 128));
    if(!out) return error(req,"500 Internal Server Error","out_of_memory");
    xSemaphoreTake(s->scan_lock,portMAX_DELAY);
    int64_t left=s->last_scan ? 10000000-(esp_timer_get_time()-s->last_scan) : 0;
    unsigned retry=left>0 ? static_cast<unsigned>((left+999999)/1000000) : 0;
    char* p=out; p+=std::sprintf(p,"{\"state\":\"%s\",\"error\":\"%s\",\"retry_after\":%u,\"networks\":[",s->scan_state,!std::strcmp(s->scan_state,"error")?"scan_failed":"",retry);
    if(!std::strcmp(s->scan_state,"done")) for(unsigned i=0;i<s->scan_results.count;++i) {
        auto& item=s->scan_results.items[i]; if(i) *p++=',';
        p+=std::sprintf(p,"{\"ssid\":"); append_string(p,item.ssid);
        p+=std::sprintf(p,",\"rssi\":%d,\"security\":\"%s\",\"supported\":%s}",item.rssi,item.security==0?"open":item.security==1?"wpa2":"unsupported",boolean(item.security!=2));
    }
    std::strcpy(p,"]}"); xSemaphoreGive(s->scan_lock);
    esp_err_t r=json(req,out); std::free(out); return r;
}
esp_err_t scan_post(httpd_req_t* req) {
    char body[2049]{}, csrf[33]{}; FormField f[]={{"csrf",csrf,sizeof csrf}};
    if(!post(req,body,f,1)) return ESP_OK;
    auto* s=static_cast<Session*>(req->user_ctx);
    if(s->pending.load()) return error(req,"409 Conflict","busy");
    xSemaphoreTake(s->scan_lock,portMAX_DELAY);
    int64_t now=esp_timer_get_time();
    if(expired(s)) { xSemaphoreGive(s->scan_lock); return error(req,"410 Gone","session_expired"); }
    if(s->scan_fault.load()) { xSemaphoreGive(s->scan_lock); return error(req,"503 Service Unavailable","scan_failed"); }
    if(s->scanning) { xSemaphoreGive(s->scan_lock); return error(req,"409 Conflict","busy"); }
    if(s->scan_disabled) { xSemaphoreGive(s->scan_lock); return error(req,"503 Service Unavailable","scan_unavailable"); }
    if(s->last_scan && now-s->last_scan<10000000) { xSemaphoreGive(s->scan_lock); return error(req,"429 Too Many Requests","scan_cooldown"); }
    wifi_scan_config_t config{}; config.show_hidden=false; config.scan_type=WIFI_SCAN_TYPE_ACTIVE;
    config.scan_time.active.min=30; config.scan_time.active.max=100;
    s->scan_event.store(0);
    esp_err_t started=esp_wifi_scan_start(&config,false);
    if(started==ESP_OK) { s->scan_started=now; s->last_scan=now; s->scanning=true; s->scan_state="scanning"; s->scan_results={};  }
    else { s->scan_state="error"; s->scan_disabled=true; }
    xSemaphoreGive(s->scan_lock);
    if(started!=ESP_OK) return error(req,"500 Internal Server Error","scan_failed");
    return json(req,"{}");
}
esp_err_t begin_test(httpd_req_t* req, bool wifi_only, bool finalize=false) {
    char body[2049]{}, csrf[33]{}, rev[11]{},view[12]="network";
    const bool has_view=req->content_len>0 && httpd_req_get_hdr_value_len(req,"X-Setup-View")>0;
    FormField f[]={{"csrf",csrf,sizeof csrf},{"revision",rev,sizeof rev}};
    if(!post(req,body,f,2)) return ESP_OK;
    if(has_view){if(httpd_req_get_hdr_value_str(req,"X-Setup-View",view,sizeof view)!=ESP_OK || (std::strcmp(view,"network")&&std::strcmp(view,"custom")))return error(req,"400 Bad Request","invalid_view");}
    auto* s=static_cast<Session*>(req->user_ctx);
    if(wifi_only && !s->wifi_probe) return error(req,"503 Service Unavailable","wifi_test_unavailable");
    uint32_t revision; if(!revision_number(rev,revision)) return error(req,"400 Bad Request","invalid_revision");
    if(s->pending.load() || revision!=s->draft.revision) return error(req,"409 Conflict","stale_revision");
    xSemaphoreTake(s->scan_lock,portMAX_DELAY);
    bool scanning=s->scanning, scan_fault=s->scan_fault.load();
    xSemaphoreGive(s->scan_lock);
    if(scan_fault) return error(req,"503 Service Unavailable","scan_failed");
    if(scanning) return error(req,"409 Conflict","busy");
    SetupCandidate candidate{};
    std::memcpy(candidate.ssid,s->draft.draft.ssid,sizeof candidate.ssid);
    std::memcpy(candidate.password,s->draft.draft.password,sizeof candidate.password);
    if(!wifi_only&&s->draft.draft.connection[0]&&!parse_connection(s->draft.draft.connection,candidate)){secure_clear(&candidate,sizeof candidate);return error(req,"400 Bad Request","invalid_connection");}
    bool valid=wifi_only?resolve_wifi(candidate):resolve_saved(candidate);
    if(!valid) { secure_clear(&candidate,sizeof candidate); return error(req,"400 Bad Request","invalid_configuration"); }
    if(expired(s)) { secure_clear(&candidate,sizeof candidate); return error(req,"410 Gone","session_expired"); }
    s->candidate=candidate; secure_clear(&candidate,sizeof candidate);
    char out[40]; std::snprintf(out,sizeof out,"{\"test_id\":%u}",s->test_id+1);
    esp_err_t r=json(req,out);
    if(r==ESP_OK) { if(!wifi_only)s->draft.tested_revision=revision; s->wifi_only=wifi_only; s->finalize=finalize;std::strcpy(s->return_view,wifi_only?view:"overview"); s->wifi_test={static_cast<int64_t>(revision),false,false}; ++s->test_id; s->outcome={};  s->pending.store(true); }
    else secure_clear(&s->candidate,sizeof s->candidate);
    return r;
}
esp_err_t test(httpd_req_t* req) { return begin_test(req,false); }
esp_err_t wifi_test(httpd_req_t* req) { return begin_test(req,true); }
esp_err_t complete(httpd_req_t* req) { return begin_test(req,false,true); }
esp_err_t wifi_apply(httpd_req_t* req) {
    char body[2049]{},csrf[33]{},rev[11]{};
    FormField f[]={{"csrf",csrf,sizeof csrf},{"revision",rev,sizeof rev}};
    if(!post(req,body,f,2))return ESP_OK;
    auto* s=static_cast<Session*>(req->user_ctx);uint32_t revision;
    if(!revision_number(rev,revision))return error(req,"400 Bad Request","invalid_revision");
    if(s->pending.load())return error(req,"409 Conflict","busy");
    if(revision!=s->draft.revision)return error(req,"409 Conflict","stale_revision");
    SetupCandidate c{};std::memcpy(c.ssid,s->draft.draft.ssid,sizeof c.ssid);std::memcpy(c.password,s->draft.draft.password,sizeof c.password);
    const bool valid=resolve_wifi(c);secure_clear(&c,sizeof c);
    if(!valid)return error(req,"400 Bad Request","invalid_configuration");
    return json(req,"{\"applied\":true}");
}
esp_err_t wifi_forget(httpd_req_t* req) {
    char body[2049]{},csrf[33]{};FormField f[]={{"csrf",csrf,sizeof csrf}};if(!post(req,body,f,1))return ESP_OK;
    auto*s=static_cast<Session*>(req->user_ctx);if(s->pending.load())return error(req,"409 Conflict","busy");
    if(nvs_flash_init()!=ESP_OK||ForgetWifiProfile()!=ESP_OK)return error(req,"500 Internal Server Error","persistence_failed");
    s->saved_wifi=false;secure_clear(s->saved_ssid,sizeof s->saved_ssid);secure_clear(s->draft.draft.ssid,sizeof s->draft.draft.ssid);secure_clear(s->draft.draft.password,sizeof s->draft.draft.password);++s->draft.revision;s->wifi_test={};s->outcome={};s->test_id=0;s->wifi_only=false;std::strcpy(s->return_view,"overview");
    char out[64];std::snprintf(out,sizeof out,"{\"forgotten\":true,\"revision\":%u}",static_cast<unsigned>(s->draft.revision));return json(req,out);
}
esp_err_t extend_session(httpd_req_t*req){
    char body[2049]{},csrf[33]{},generation[11]{};FormField f[]={{"csrf",csrf,sizeof csrf},{"generation",generation,sizeof generation}};if(!post(req,body,f,2))return ESP_OK;
    auto*s=static_cast<Session*>(req->user_ctx);uint32_t value;if(!revision_number(generation,value)||value!=s->ap_generation)return error(req,"409 Conflict","ap_window_changed");
    if(s->pending.load())return error(req,"409 Conflict","busy");
    s->activity.fetch_add(timeout_us);
    char out[100];std::snprintf(out,sizeof out,"{\"remaining_seconds\":%u,\"ap_generation\":%u}",remaining(s),s->ap_generation);return json(req,out);
}
esp_err_t reset_settings(httpd_req_t* req) {
    char body[2049]{},csrf[33]{};FormField f[]={{"csrf",csrf,sizeof csrf}};
    if(!post(req,body,f,1))return ESP_OK;
    auto*s=static_cast<Session*>(req->user_ctx);if(s->pending.load())return error(req,"409 Conflict","busy");
    const auto result=nvs_flash_init()==ESP_OK?ResetSetupProfiles():ESP_FAIL;
    WifiProfile w{};ServerProfile v{};s->saved_wifi=LoadWifiProfile(w)==ESP_OK;s->saved_server=LoadServerProfile(v)==ESP_OK;
    std::memcpy(s->saved_ssid,w.ssid,sizeof s->saved_ssid);secure_clear(&w,sizeof w);secure_clear(&v,sizeof v);
    if(result!=ESP_OK)return error(req,"500 Internal Server Error","reset_failed");
    s->draft.wipe();secure_clear(&s->candidate,sizeof s->candidate);s->reset=true;
    const auto response=json(req,"{\"reset\":true}");s->pending.store(true);return response;
}
esp_err_t finish(httpd_req_t* req) {
    char body[2049]{}, csrf[33]{}, discard[2]{}; FormField f[]={{"csrf",csrf,sizeof csrf},{"discard",discard,sizeof discard}};
    if(!post(req,body,f,2)) return ESP_OK;
    auto* s=static_cast<Session*>(req->user_ctx);
    if(std::strcmp(discard,"0") && std::strcmp(discard,"1")) return error(req,"400 Bad Request","invalid_form");
    if(s->pending.load()) return error(req,"409 Conflict","busy");
    xSemaphoreTake(s->scan_lock,portMAX_DELAY); bool scanning=s->scanning; xSemaphoreGive(s->scan_lock);
    if(scanning) return error(req,"409 Conflict","busy");
    if(s->draft.untested() && !std::strcmp(discard,"0")) return error(req,"409 Conflict","untested_changes");
    if(expired(s)) return error(req,"410 Gone","session_expired");
     esp_err_t r=json(req,"{\"finished\":true}"); s->draft.wipe(); s->finished.store(true); return r;
}
} // namespace

SetupExit run_setup(SetupProbe probe, SetupDraw draw, SetupProbe wifi_probe, SetupNotice notice,int battery_percent,int battery_mv) {
    if (!probe || !draw) return SetupExit::Fault;
    bool ok = false, loop = false, wifi = false, started = false;
    esp_netif_t* ap = nullptr;
    esp_netif_t* station = nullptr;
    esp_event_handler_instance_t scan_handler = nullptr;
    httpd_handle_t server = nullptr;
    int dns_fd = -1;
    bool result_pending=false, terminal_drawn=false;
    esp_netif_dns_info_t dns_info{};
    uint8_t offer_dns = 1;
    sockaddr_in dns_addr{};
    Session session;
    ButtonWatch watch{&session};
    bool watcher_started=false;
    SetupExit exit=SetupExit::Sleep;
    session.wifi_probe=wifi_probe;session.battery_percent=battery_percent;session.battery_mv=battery_mv;
    char ssid[24] = {}, password[17] = {};
    esp_netif_ip_info_t ip = {};
    wifi_init_config_t init = WIFI_INIT_CONFIG_DEFAULT();
    wifi_config_t config = {};
    httpd_config_t http = HTTPD_DEFAULT_CONFIG();
    http.stack_size = 12288;
    http.max_uri_handlers = 18;
    http.uri_match_fn = httpd_uri_match_wildcard;
    httpd_uri_t routes[] = {
        { .uri = "/", .method = HTTP_GET, .handler = page, .user_ctx = &session },
        { .uri = "/session", .method = HTTP_GET, .handler = session_info, .user_ctx = &session },
        { .uri = "/status", .method = HTTP_GET, .handler = status, .user_ctx = &session },
        { .uri = "/draft", .method = HTTP_POST, .handler = draft_write, .user_ctx = &session },
        { .uri = "/draft/read", .method = HTTP_POST, .handler = draft_read, .user_ctx = &session },
        { .uri = "/scan", .method = HTTP_GET, .handler = scan_get, .user_ctx = &session },
        { .uri = "/scan", .method = HTTP_POST, .handler = scan_post, .user_ctx = &session },
        { .uri = "/test", .method = HTTP_POST, .handler = test, .user_ctx = &session },
        { .uri = "/wifi/test", .method = HTTP_POST, .handler = wifi_test, .user_ctx = &session },
        { .uri = "/wifi/apply", .method = HTTP_POST, .handler = wifi_apply, .user_ctx = &session },
        { .uri = "/wifi/forget", .method = HTTP_POST, .handler = wifi_forget, .user_ctx = &session },
        { .uri = "/session/extend", .method = HTTP_POST, .handler = extend_session, .user_ctx = &session },
        { .uri = "/complete", .method = HTTP_POST, .handler = complete, .user_ctx = &session },
        { .uri = "/reset", .method = HTTP_POST, .handler = reset_settings, .user_ctx = &session },
        { .uri = "/finish", .method = HTTP_POST, .handler = finish, .user_ctx = &session },
        { .uri = "/*", .method = HTTP_GET, .handler = redirect, .user_ctx = &session },
    };
    // Boot entropy source supplies hardware randomness before Wi-Fi starts.
    bootloader_random_enable();
    unsigned char random[4];
    esp_fill_random(random, sizeof(random));
    std::snprintf(ssid, sizeof(ssid), "nwsppr-%02x%02x%02x%02x", random[0], random[1], random[2], random[3]);
    constexpr char alphabet[] = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    for (unsigned i = 0; i < sizeof(password) - 1; ) {
        unsigned char byte;
        esp_fill_random(&byte, 1);
        if (byte < 248) password[i++] = alphabet[byte % 62];
    }
    unsigned char nonce[16]; esp_fill_random(nonce, sizeof(nonce));
    for (unsigned i = 0; i < sizeof(nonce); ++i) std::snprintf(session.csrf + i * 2, 3, "%02x", nonce[i]);
    esp_fill_random(nonce, sizeof nonce);
    for (unsigned i = 0; i < sizeof(nonce); ++i) std::snprintf(session.id + i * 2, 3, "%02x", nonce[i]);
    std::memset(nonce,0,sizeof nonce);
    bootloader_random_disable();
    if (xTaskCreate(watch_button,"setup_button",3072,&watch,5,nullptr)!=pdPASS) goto cleanup;
    watcher_started=true;
    std::memcpy(session.own_ssid,ssid,sizeof ssid);
    session.scan_lock=xSemaphoreCreateMutex();
    if (!session.scan_lock) goto cleanup;
    if (nvs_flash_init() == ESP_OK) {
        WifiProfile wp{}; ServerProfile sp{};
        session.saved_wifi = LoadWifiProfile(wp) == ESP_OK;
        if(session.saved_wifi)std::memcpy(session.saved_ssid,wp.ssid,sizeof session.saved_ssid);
        session.saved_server = LoadServerProfile(sp) == ESP_OK;
        secure_clear(&wp,sizeof wp); secure_clear(&sp,sizeof sp);
    }
    if (esp_netif_init() != ESP_OK) goto cleanup;
restart_ap:
    if (watch.failed.load()) unsafe_setup();
    if (session.exit_requested.load()) { ok=true; exit=SetupExit::Timetable; goto cleanup; }
    if (esp_event_loop_create_default() != ESP_OK) goto cleanup;
    loop = true;
    ap = esp_netif_create_default_wifi_ap();
    station = esp_netif_create_default_wifi_sta();
    if (!ap || !station) goto cleanup;
    session.scan_event.store(0);
    if (esp_event_handler_instance_register(WIFI_EVENT,WIFI_EVENT_SCAN_DONE,scan_event_handler,&session,&scan_handler)!=ESP_OK) goto cleanup;
    ip.ip.addr = ESP_IP4TOADDR(192, 168, 4, 1);
    ip.gw.addr = ESP_IP4TOADDR(192, 168, 4, 1);
    ip.netmask.addr = ESP_IP4TOADDR(255, 255, 255, 0);
    dns_info.ip.type = ESP_IPADDR_TYPE_V4;
    dns_info.ip.u_addr.ip4.addr = ip.ip.addr;
    if (esp_netif_dhcps_stop(ap) != ESP_OK || esp_netif_set_ip_info(ap, &ip) != ESP_OK ||
        esp_netif_set_dns_info(ap, ESP_NETIF_DNS_MAIN, &dns_info) != ESP_OK ||
        esp_netif_dhcps_option(ap, ESP_NETIF_OP_SET, ESP_NETIF_DOMAIN_NAME_SERVER, &offer_dns, sizeof offer_dns) != ESP_OK ||
        esp_netif_dhcps_start(ap) != ESP_OK) goto cleanup;
    if (esp_wifi_init(&init) != ESP_OK) goto cleanup;
    wifi = true;
    if (esp_wifi_set_storage(WIFI_STORAGE_RAM) != ESP_OK) goto cleanup;
    std::memcpy(config.ap.ssid, ssid, std::strlen(ssid));
    std::memcpy(config.ap.password, password, std::strlen(password));
    config.ap.ssid_len = std::strlen(ssid);
    config.ap.max_connection = 4;
    config.ap.authmode = WIFI_AUTH_WPA2_PSK;
    if (esp_wifi_set_mode(WIFI_MODE_APSTA) != ESP_OK ||
        esp_wifi_set_config(WIFI_IF_AP, &config) != ESP_OK ||
        esp_wifi_start() != ESP_OK) goto cleanup;
    started = true;
    dns_fd = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    if (dns_fd < 0 || fcntl(dns_fd, F_SETFL, O_NONBLOCK) < 0) goto cleanup;
    dns_addr.sin_family = AF_INET; dns_addr.sin_port = htons(53);
    dns_addr.sin_addr.s_addr = ip.ip.addr;
    if (bind(dns_fd, reinterpret_cast<sockaddr*>(&dns_addr), sizeof dns_addr) != 0) goto cleanup;
    if (!session.activity.load()) {
        if (!draw(ssid, password, "Join Wi-Fi and open http://192.168.4.1/")) goto cleanup;

    }
    if (watch.failed.load()) unsafe_setup();
    if (session.exit_requested.load()) { ok=true; exit=SetupExit::Timetable; goto cleanup; }
    if (result_pending) {
        if (!draw(ssid,password,session.result)) goto cleanup;
        result_pending=false;
    }
    if (watch.failed.load()) unsafe_setup();
    if (session.exit_requested.load()) { ok=true; exit=SetupExit::Timetable; goto cleanup; }
    session.activity.store(esp_timer_get_time());++session.ap_generation;
    if (httpd_start(&server, &http) != ESP_OK) goto cleanup;
    for (const auto& route : routes) {
        if (httpd_register_uri_handler(server, &route) != ESP_OK) goto cleanup;
    }
    while (!session.finished.load() && (session.pending.load() || !expired(&session))) {
        if (watch.failed.load()) unsafe_setup();
        if (session.exit_requested.load()) { exit=SetupExit::Timetable; break; }
        if (session.pending.load()) {
            // httpd_stop joins the handler before session data or networking is touched.
            if (httpd_stop(server) != ESP_OK) unsafe_setup();
            server = nullptr;
            close(dns_fd); dns_fd = -1;
            xSemaphoreTake(session.scan_lock,portMAX_DELAY); stop_scan(&session); xSemaphoreGive(session.scan_lock);
            if (session.scan_fault.load()) unsafe_setup();
            if (scan_handler && esp_event_handler_instance_unregister(WIFI_EVENT,WIFI_EVENT_SCAN_DONE,scan_handler)!=ESP_OK) unsafe_setup();
            scan_handler=nullptr;
            if (esp_wifi_stop() != ESP_OK) unsafe_setup();
            started = false;
            if (esp_wifi_deinit() != ESP_OK) unsafe_setup();
            wifi = false;
            esp_netif_destroy_default_wifi(station); station = nullptr;
            esp_netif_destroy_default_wifi(ap); ap = nullptr;
            if (esp_event_loop_delete_default() != ESP_OK) unsafe_setup();
            loop = false;
            const auto action=SelectSetupPendingAction(session.exit_requested.load(),session.finalize);
            if (action==SetupPendingAction::Exit) { exit=SetupExit::Timetable; break; }
            if(session.reset){
                if(notice&&!notice("SETTINGS RESET","Saved connections cleared.",true,false))goto cleanup;
                terminal_drawn=notice!=nullptr;
                session.finished.store(true);session.pending.store(false);break;
            }
            bool ws=false,ss=false;
            if(session.finalize){
                WifiProfile wp{};ServerProfile sp{};
                std::memcpy(wp.ssid,session.candidate.ssid,sizeof wp.ssid);std::memcpy(wp.password,session.candidate.password,sizeof wp.password);
                std::memcpy(sp.endpoint,session.candidate.endpoint,sizeof sp.endpoint);std::memcpy(sp.token,session.candidate.token,sizeof sp.token);
                const bool nvs_ok=nvs_flash_init()==ESP_OK;ws=nvs_ok&&SaveWifiProfile(wp)==ESP_OK;ss=nvs_ok&&SaveServerProfile(sp)==ESP_OK;
                secure_clear(&wp,sizeof wp);secure_clear(&sp,sizeof sp);
            }
            if(watch.failed.load()) unsafe_setup();
            if(session.exit_requested.load()) { exit=SetupExit::Timetable; break; }
            if((!session.finalize||(ws&&ss))&&notice&&!notice("CONNECTING",session.candidate.ssid,false,!session.finalize))goto cleanup;
            if(watch.failed.load()) unsafe_setup();
            if(session.exit_requested.load()) { exit=SetupExit::Timetable; break; }
            SetupProbeResult r={false,false,"Could not save settings."};
            if(!session.finalize||(ws&&ss))r=session.wifi_only?session.wifi_probe(session.candidate):probe(session.candidate);
            if(watch.failed.load()) unsafe_setup();
            if(session.exit_requested.load()) { exit=SetupExit::Timetable; break; }
            session.outcome.record(r.wifi_ok,r.server_ok,ws,ss);
            if(session.wifi_only)session.outcome.record_wifi(r.wifi_ok);
            else if(!session.finalize)session.outcome.error=!r.wifi_ok?"wifi_failed":!r.server_ok?"server_failed":"";
            session.wifi_test.ok=r.wifi_ok;session.wifi_test.saved=ws;
            if(session.finalize){
                const bool success=ws&&ss&&r.wifi_ok&&r.server_ok;
                const char* detail=!ws||!ss?"Could not save settings.":!r.wifi_ok?"Wi-Fi connection failed.":!r.server_ok?"Server connection failed.":"Your display is ready.";
                secure_clear(&session.candidate,sizeof session.candidate);
                if(notice&&!notice(success?"SETUP COMPLETE":"SETUP FAILED",detail,true,false))goto cleanup;
                terminal_drawn=notice!=nullptr;
                session.finished.store(true);session.pending.store(false);break;
            }
            secure_clear(&session.candidate,sizeof session.candidate);
            session.result=r.wifi_ok?(session.wifi_only?"Wi-Fi connected.":r.server_ok?"Connection test passed.":"Server test failed."):"Wi-Fi test failed.";
            session.pending.store(false);
            result_pending=true;
            goto restart_ap;
        }
        service_scan(&session);
        if (session.scan_fault.load()) unsafe_setup();
        drain_dns(dns_fd);
        vTaskDelay(pdMS_TO_TICKS(100));
    }
    if (watch.failed.load()) unsafe_setup();
    if (session.exit_requested.load()) exit=SetupExit::Timetable;
    if (ShouldDrawSetupClosed(session.exit_requested.load(),terminal_drawn,notice!=nullptr)) {
        if (!notice(session.finished.load()?"SETUP CLOSED":"SETUP TIMED OUT", "Setup has ended.", true, false)) goto cleanup;
    }
    ok = true;
cleanup:
    if (dns_fd >= 0) close(dns_fd);
    if (watcher_started) join_button(watch);
    if (ok && session.exit_requested.load()) exit=SetupExit::Timetable;
    if (server && httpd_stop(server) != ESP_OK) unsafe_setup();
    if (session.scan_lock) { xSemaphoreTake(session.scan_lock,portMAX_DELAY); stop_scan(&session); xSemaphoreGive(session.scan_lock); }
    if (session.scan_fault.load()) unsafe_setup();
    if (scan_handler && esp_event_handler_instance_unregister(WIFI_EVENT,WIFI_EVENT_SCAN_DONE,scan_handler)!=ESP_OK) unsafe_setup();
    if (started && esp_wifi_stop() != ESP_OK) unsafe_setup();
    if (wifi && esp_wifi_deinit() != ESP_OK) unsafe_setup();
    if (station) esp_netif_destroy_default_wifi(station);
    if (ap) esp_netif_destroy_default_wifi(ap);
    if (loop && esp_event_loop_delete_default() != ESP_OK) unsafe_setup();
    secure_clear(&session.candidate, sizeof(session.candidate));
    session.draft.wipe();
    if (session.scan_lock) vSemaphoreDelete(session.scan_lock);
    std::memset(ssid, 0, sizeof(ssid));
    std::memset(password, 0, sizeof(password));
    std::memset(&config, 0, sizeof(config));
    return ok ? exit : SetupExit::Fault;
}
