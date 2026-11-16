#include "local_screen.h"
#include "local_font.h"
#include "vendor/qrcode/qrcodegen.h"
#include <algorithm>
#include <cstdio>
#include <cstring>
#include <string>

namespace informer { namespace {
constexpr uint8_t white=1, black=0, red=3;
void pixel(uint8_t*f,int x,int y,uint8_t c){if(x>=0&&x<300&&y>=0&&y<400) { const int i=x*400+399-y, shift=6-2*(i&3); f[i>>2]=uint8_t((f[i>>2]&~(3<<shift))|((c&3)<<shift)); }}
void box(uint8_t*f,int x,int y,int w,int h,uint8_t c){for(int j=0;j<h;j++)for(int i=0;i<w;i++)pixel(f,x+i,y+j,c);}
void glyph(uint8_t*f,int x,int y,char ch,int scale,uint8_t ink){
 unsigned c=static_cast<unsigned char>(ch);if(c<32||c>126)c='?';
 for(int r=0;r<14;r++)for(int col=0;col<8;col++)if(kLocalFont[c-32][r]&(1<<(7-col)))box(f,x+col*scale,y+r*scale,scale,scale,ink);
}
void print(uint8_t*f,int x,int y,const char*s,int scale=1,uint8_t ink=black,int width=276){int start=x;for(;s&&*s&&y+14*scale<=400;s++){char c=*s;if(x+8*scale>start+width||c=='\n'){x=start;y+=16*scale;if(c=='\n')continue;}glyph(f,x,y,c,scale,ink);x+=8*scale;}}
void label(uint8_t*f,int y,const char*s,uint8_t c=black){print(f,12,y,s,1,c);}
void clear(uint8_t*f){std::fill(f,f+30000,uint8_t(0x55));}
std::string value(const char*s,const char*fallback){if(!s||!*s)return fallback;std::string o;for(;*s&&o.size()<200;s++)if((unsigned char)*s>=32&&(unsigned char)*s<127)o+=*s;return o.empty()?fallback:o;}
std::string esc(const char*s){std::string o;for(;*s;s++){if(*s=='\\'||*s==';'||*s==','||*s==':'||*s=='"')o+='\\';o+=*s;}return o;}
void draw_qr(uint8_t*f,const std::string&s,const std::string&p){char payload[512];std::snprintf(payload,sizeof(payload),"WIFI:T:WPA;S:%s;P:%s;;",s.c_str(),p.c_str());uint8_t tmp[qrcodegen_BUFFER_LEN_FOR_VERSION(10)],code[qrcodegen_BUFFER_LEN_FOR_VERSION(10)];if(!qrcodegen_encodeText(payload,tmp,code,qrcodegen_Ecc_MEDIUM,1,10,qrcodegen_Mask_AUTO,true))return;int n=qrcodegen_getSize(code),scale=std::min(4,180/(n+8)),x=(300-(n+8)*scale)/2,y=66;for(int r=0;r<n;r++)for(int c=0;c<n;c++)if(qrcodegen_getModule(code,c,r))box(f,x+(c+4)*scale,y+(r+4)*scale,scale,scale,black);}
}
void draw_setup_screen(uint8_t*f,const char*ssid,const char*password,const char*message){if(!f)return;clear(f);print(f,12,8,"WI-FI SETUP",2,red);label(f,44,"Join this network");std::string s=value(ssid,"Unavailable").substr(0,32),p=value(password,"Unavailable").substr(0,64);draw_qr(f,esc(s.c_str()),esc(p.c_str()));label(f,250,"SSID:");print(f,12,268,s.c_str());label(f,292,"Password:");print(f,12,310,p.c_str());print(f,12,350,value(message,"Open setup page").substr(0,34).c_str());print(f,12,365,"Hold BOOT 4s: timetable");print(f,12,380,"http://192.168.4.1/");}
void draw_error_screen(uint8_t*f,const char*error,const char*attempted,const char*last,const char*battery){if(!f)return;clear(f);print(f,12,10,"UPDATE FAILED",2,red);print(f,12,52,value(error,"Unknown error").substr(0,64).c_str());label(f,110,"Failed at");print(f,12,132,value(attempted,"Time unavailable").substr(0,48).c_str());label(f,186,"Last success");print(f,12,208,value(last,"Time unavailable").substr(0,48).c_str());label(f,270,"Battery");print(f,12,292,value(battery,"Unknown").substr(0,48).c_str());print(f,12,374,"NO NEW DATA",1,red);}
void draw_setup_notice(uint8_t*f,const char*title,const char*detail,bool terminal,bool return_to_setup){
 if(!f)return;
 clear(f);print(f,12,24,value(title,"SETUP").substr(0,34).c_str(),2,red);
 print(f,12,100,value(detail,"Please wait").substr(0,120).c_str());
 if(terminal){print(f,12,230,"1 short press: update");print(f,12,264,"Hold round button for");print(f,12,284,"4 seconds: setup");print(f,12,350,"Device is going to sleep.");}
 else if(!return_to_setup){print(f,12,220,"Testing saved settings.");print(f,12,240,"The result will appear");print(f,12,260,"here, then device sleeps.");}
 else{print(f,12,220,"Setup Wi-Fi will return");print(f,12,240,"soon. Reconnect to it");print(f,12,260,"and continue in browser.");}
}
void draw_battery_screen(uint8_t*f,bool critical,const char*battery){if(!f)return;clear(f);print(f,12,48,critical?"BATTERY CRITICAL":"LOW BATTERY",2,red);print(f,12,100,value(battery,"Battery unknown").substr(0,32).c_str());print(f,12,220,critical?"CHARGE DEVICE":"PLEASE CHARGE SOON");}
}
