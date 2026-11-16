#include "setup_scan.h"
#include <cassert>
using namespace informer::setup_detail;
int main() {
    ScanResults r{};
    r.add("",-20,0,"own"); r.add("own",-20,0,"own"); r.add("\xc0\x80",-20,0,"own");
    r.add("home",-80,1,"own"); r.add("guest",-30,0,"own"); r.add("home",-40,1,"own");
    r.add("home",-50,2,"own");
    assert(r.count==3 && !strcmp(r.items[0].ssid,"guest") && r.items[1].rssi==-40 && r.items[2].security==2);
    for (int i=0;i<60;++i) { char s[16]; std::snprintf(s,sizeof s,"ap%d",i); r.add(s,-100+i,1,"own"); }
    assert(r.count==40 && r.items[39].rssi>=-77);
}
