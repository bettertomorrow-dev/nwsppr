// Native: c++ -std=c++17 -Wall -Wextra -Werror -I firmware/informer -I firmware/informer/config_store_test_stubs firmware/informer/setup_form_test.cc -o /tmp/setup-form-test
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
 const char* nonce="0123456789abcdef0123456789abcdef";
 const std::string base=std::string("csrf=")+nonce+"&ssid=&password=&endpoint=&token=";
 auto check=[&](std::string s,bool expect,bool credentials=true){SetupCandidate c{};assert(parse(s.data(),c,nonce,credentials)==expect);return c;};
 auto c=check(base,true);assert(resolve_saved(c));assert(!strcmp(c.token,"saved-token")&&!strcmp(c.ssid,"saved"));
 check(base+"&csrf="+nonce,false);check(base+"&unknown=x",false);
 check("csrf=wrong&ssid=&password=&endpoint=&token=",false);
 check(base+"%00",false);check(base+"%x1",false);
 check(std::string("csrf=")+nonce,true,false);
 check(std::string("csrf=")+nonce+"&ssid=x",false,false);
 check(std::string("csrf=")+nonce+"&ssid="+std::string(33,'a')+"&password=&endpoint=&token=",false);
 check(std::string("csrf=")+nonce+"&ssid=x&password=&endpoint=http%3A%2F%2F192.168.100.22%3A8088%2Fv1%2Fframe&token=new",true);
 check(std::string("csrf=")+nonce+"&ssid=x&password=&endpoint=http%3A%2F%2Fbad%3A8088%2Fv1%2Fframe&token=x",false);
 SetupCandidate stored{};strcpy(stored.ssid,"saved");assert(resolve_wifi(stored));assert(!strcmp(stored.password,"private"));
 SetupCandidate open{};strcpy(open.ssid,"other open network");assert(resolve_wifi(open));assert(!open.password[0]);
 SetupCandidate original{};assert(resolve_saved(original));assert(!configuration_changed(original));
 strcpy(original.password,"different");assert(configuration_changed(original));strcpy(original.password,"private");
 strcpy(original.token,"different");assert(configuration_changed(original));strcpy(original.token,"saved-token");
 have_server=false;assert(configuration_changed(original));have_server=true;
 have_wifi=false;assert(configuration_changed(original));have_wifi=true;
 have_server=false;c=check(base,true);assert(!resolve_saved(c));have_server=true;have_wifi=false;c=check(base,true);assert(!resolve_saved(c));
 puts("setup form checks passed");
}
