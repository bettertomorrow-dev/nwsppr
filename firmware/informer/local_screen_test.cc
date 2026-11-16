#include "local_screen.h"
#include <algorithm>
#include <array>
#include <cassert>
#include <cstdint>
#include <cstdio>

int main(){
 std::array<uint8_t,informer::kFrameBytes+2> guarded{};guarded.front()=77;guarded.back()=88;
 auto*f=guarded.data()+1;
 informer::draw_setup_screen(f,"Demo;Network","fake\\pass;word","Connected");
 assert(guarded.front()==77&&guarded.back()==88);
 assert(f[0] == 0x55);
 int ink=0;for(int i=0;i<120000;i++)ink+=((f[i>>2]>>(6-2*(i&3)))&3)==0;assert(ink>1000);
 FILE* out=std::fopen("/tmp/nwsppr-setup-frame.bin","wb");assert(out);assert(std::fwrite(f,1,30000,out)==30000);std::fclose(out);
 informer::draw_error_screen(f,nullptr,nullptr,"2026-11-15 12:00","4.0V");
 assert(guarded.front()==77&&guarded.back()==88);
 assert(f[0] == 0x55);
 informer::draw_battery_screen(f,true,"3.2 V");
 assert(guarded.front()==77&&guarded.back()==88);
 assert(f[0] == 0x55);
 informer::draw_setup_notice(f,"CONNECTING","Home Wi-Fi",false);
 assert(guarded.front()==77&&guarded.back()==88);
 std::array<uint8_t,informer::kFrameBytes> progress{};std::copy(f,f+informer::kFrameBytes,progress.begin());
 out=std::fopen("/tmp/nwsppr-setup-progress.bin","wb");assert(out);assert(std::fwrite(f,1,30000,out)==30000);std::fclose(out);
 informer::draw_setup_notice(f,"CONNECTING","Home Wi-Fi",false,false);
 assert(!std::equal(progress.begin(),progress.end(),f));
 informer::draw_setup_notice(f,"SETUP FAILED","Server connection failed.",true);
 assert(guarded.front()==77&&guarded.back()==88);
 assert(!std::equal(progress.begin(),progress.end(),f));
 out=std::fopen("/tmp/nwsppr-setup-result.bin","wb");assert(out);assert(std::fwrite(f,1,30000,out)==30000);std::fclose(out);
 std::puts("local screen native checks passed");
}
