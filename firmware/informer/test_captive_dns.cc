#include "captive_dns.h"
#include <cassert>
#include <cstring>
int main() {
    const uint8_t q[] = {0x12,0x34,1,0,0,1,0,0,0,0,0,0,3,'w','w','w',7,'e','x','a','m','p','l','e',0,0,1,0,1};
    uint8_t b[513];
    auto reset = [&] { std::memcpy(b,q,sizeof q); };
    reset(); assert(captive_dns_reply(b,sizeof q,512)==sizeof q+16); assert(b[0]==0x12 && b[1]==0x34 && b[2]==0x85 && b[7]==1 && b[sizeof q]==0xc0 && b[sizeof q+12]==192 && b[sizeof q+15]==1);
    reset(); b[sizeof q-3]=28; assert(captive_dns_reply(b,sizeof q,512)==sizeof q && b[7]==0);
    reset(); assert(!captive_dns_reply(b,sizeof q-1,512));
    reset(); b[12]=0xc0; assert(!captive_dns_reply(b,sizeof q,512));
    reset(); b[5]=2; assert(!captive_dns_reply(b,sizeof q,512));
    reset(); b[2]=0x81; assert(!captive_dns_reply(b,sizeof q,512));
    reset(); assert(!captive_dns_reply(b,513,513));
    reset(); assert(!captive_dns_reply(b,sizeof q,sizeof q));
    reset(); b[11]=1; const uint8_t opt[]={0,0,41,4,0,0,0,0,0,0,0}; std::memcpy(b+sizeof q,opt,sizeof opt); assert(captive_dns_reply(b,sizeof q+sizeof opt,512)==sizeof q+16 && !b[11]);
    reset(); b[11]=1; std::memcpy(b+sizeof q,opt,sizeof opt); b[sizeof q+10]=1; assert(!captive_dns_reply(b,sizeof q+sizeof opt,512));
}
