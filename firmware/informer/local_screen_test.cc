#include "local_screen.h"
#include "vendor/qrcode/qrcodegen.h"
#include <algorithm>
#include <array>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <utility>

int main(){
 std::array<uint8_t,informer::kFrameBytes+2> guarded{};guarded.front()=77;guarded.back()=88;
 auto*f=guarded.data()+1;
 informer::draw_setup_screen(f,"nwsppr-deadbeef","ACD3479Q","Connected");
 assert(guarded.front()==77&&guarded.back()==88);
 assert(f[0] == 0xaa);
 int ink=0;for(int i=0;i<120000;i++)ink+=((f[i>>2]>>(6-2*(i&3)))&3)==0;assert(ink>1000);
 auto pixel=[&](int x,int y){int i=x*400+399-y;return (f[i>>2]>>(6-2*(i&3)))&3;};
 for(int y=370;y<400;y++)assert(pixel(0,y)==2&&pixel(299,y)==2);
 int logo_red=0;for(int y=11;y<42;y++)for(int x=18;x<182;x++)logo_red+=pixel(x,y)==3;
 assert(logo_red>0);
 uint8_t tmp[qrcodegen_BUFFER_LEN_FOR_VERSION(10)],qr[qrcodegen_BUFFER_LEN_FOR_VERSION(10)];
 assert(qrcodegen_encodeText("WIFI:T:WPA;S:nwsppr-deadbeef;P:ACD3479Q;;",tmp,qr,qrcodegen_Ecc_MEDIUM,1,10,qrcodegen_Mask_AUTO,true));
 const int n=qrcodegen_getSize(qr),scale=std::min(261/n,297/(n+4)),x=(300-n*scale)/2,y=370-(n+2)*scale;
 assert(n*scale==261);
 assert(x>=2*scale&&300-x-n*scale>=2*scale);
 assert(y-2*scale>=73&&y+(n+2)*scale==370);
 for(const auto& row: {std::pair<int,int>{46,63},{64,78}}){
  int left=300,right=-1;
  for(int py=row.first;py<row.second;py++)for(int px=0;px<300;px++)if(pixel(px,py)==0){left=std::min(left,px);right=std::max(right,px);}
  assert(left==18&&right==278&&right-left+1==261);
 }
 for(int py=78;py<370;py++)for(int px=1;px<299;px++){
  const bool inside=px>=x&&px<x+n*scale&&py>=y&&py<y+n*scale;
  const bool dark=inside&&qrcodegen_getModule(qr,(px-x)/scale,(py-y)/scale);
  assert(pixel(px,py)==(dark?0:1));
 }
 FILE* out=std::fopen("/tmp/nwsppr-setup-frame.bin","wb");assert(out);assert(std::fwrite(f,1,30000,out)==30000);std::fclose(out);
 informer::draw_setup_screen(f,"Demo;Network","fake\\pass;word","Connected");
 assert(guarded.front()==77&&guarded.back()==88);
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
