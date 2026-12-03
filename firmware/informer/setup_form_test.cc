#include "setup_form.h"
#include <cassert>
#include <cstdio>
#include <string>
static bool have_wifi=true,have_server=true;
esp_err_t LoadWifiProfile(WifiProfile& p) { if(!have_wifi)return ESP_ERR_NVS_NOT_FOUND; p={}; strcpy(p.ssid,"saved");strcpy(p.password,"private");return ESP_OK; }
esp_err_t LoadServerProfile(ServerProfile& p) { if(!have_server)return ESP_ERR_NVS_NOT_FOUND;p={};strcpy(p.endpoint,"http://192.168.100.22:8088/v1/frame");strcpy(p.token,"saved-token");return ESP_OK; }
using namespace informer::setup_detail;
int main(int argc, char** argv) {
 if (argc == 2) { SetupCandidate c{}; if (!parse_connection(argv[1], c)) return 1; std::printf("%s\n%s\n", c.endpoint, c.token); return 0; }
 char one[8]{}, two[8]{}; FormField fields[] = {{"a", one, sizeof one}, {"b", two, sizeof two}};
 auto fieldcheck=[&](std::string body,bool expected){ assert(parse_fields(body.data(),fields,2)==expected); };
 fieldcheck("a=x&b=y",true); fieldcheck("a=x&a=y",false); fieldcheck("a=x&b=y&c=z",false);
 fieldcheck("a=x&b=%00",false); fieldcheck("a=x&b",false);
 assert(valid_text("Kaapelitehdas") && valid_text("Äänekoski"));
 assert(!valid_text("\xc0\x80") && !valid_text("\xed\xa0\x80") && !valid_text("\xc2\x80"));
 uint32_t revision=0; assert(revision_number("4294967295", revision) && revision==UINT32_MAX);
 assert(!revision_number("4294967296", revision) && !revision_number("-1", revision));
 SetupCandidate stored{};strcpy(stored.ssid,"saved");assert(resolve_wifi(stored));assert(!strcmp(stored.password,"private"));
 SetupCandidate open{};strcpy(open.ssid,"other open network");assert(resolve_wifi(open));assert(!open.password[0]);
 SetupCandidate original{};assert(resolve_saved(original));assert(!strcmp(original.token,"saved-token")&&!strcmp(original.ssid,"saved"));assert(!configuration_changed(original));
 strcpy(original.password,"different");assert(configuration_changed(original));strcpy(original.password,"private");
 strcpy(original.token,"different");assert(configuration_changed(original));strcpy(original.token,"saved-token");
 have_server=false;assert(configuration_changed(original));have_server=true;
 have_wifi=false;assert(configuration_changed(original));have_wifi=true;
 SetupCandidate missingServer{};have_server=false;assert(!resolve_saved(missingServer));have_server=true;
 SetupCandidate missingWifi{};have_wifi=false;assert(!resolve_saved(missingWifi));
 puts("setup form checks passed");
}
