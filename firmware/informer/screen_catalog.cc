// Synthetic fixtures drawn by the same functions as the firmware.
#include "local_screen.h"
#include <array>
#include <cassert>
#include <fstream>
#include <string>

int main(int argc,char**argv) {
    assert(argc==2);
    const std::string dir=argv[1];
    std::array<uint8_t,informer::kFrameBytes> frame{};
    std::ofstream index(dir+"/local-screens.tsv");assert(index);
    const auto save=[&](const char* id,const char* label,const char* note) {
        std::ofstream out(dir+"/"+id+".bin",std::ios::binary);
        assert(out.write(reinterpret_cast<const char*>(frame.data()),frame.size()));
        index<<id<<'\t'<<label<<'\t'<<note<<'\n';
    };
    informer::draw_setup_screen(frame.data(),"nwsppr-deadbeef","ACD3479Q");
    save("setup-wifi","Setup Wi-Fi","Current 261 px QR. Synthetic AP credentials.");
    const auto notice=[&](const char* id,const char* label,const char* title,const char* detail,bool terminal,bool return_to_setup,const char* note) {
        informer::draw_setup_notice(frame.data(),title,detail,terminal,return_to_setup);
        save(id,label,note);
    };
    notice("setup-required","Setup required","SETUP REQUIRED","Wi-Fi or server settings missing.",true,false,"Missing saved settings after Cancel or a normal update. AP is off.");
    notice("connecting-test","Connecting: test","CONNECTING","Home Wi-Fi",false,true,"Temporary Wi-Fi/server test. The same setup AP returns afterward.");
    notice("connecting-save","Connecting: save","CONNECTING","Home Wi-Fi",false,false,"Main Save changes. Tests saved settings, then displays a result and sleeps.");
    notice("setup-complete","Setup complete","SETUP COMPLETE","Your display is ready.",true,false,"Final Save succeeded. This is the current result screen, before a short update.");
    notice("setup-failed-wifi","Setup failed: Wi-Fi","SETUP FAILED","Wi-Fi connection failed.",true,false,"Saved settings remain stored even when the final test fails.");
    notice("setup-failed-server","Setup failed: server","SETUP FAILED","Server connection failed.",true,false,"Wi-Fi passed but the final server test failed.");
    notice("settings-reset","Settings reset","SETTINGS RESET","Saved connections cleared.",true,false,"Confirmed portal reset. Does not clear the panel fault guard.");
    notice("setup-timeout","Setup timed out","SETUP TIMED OUT","Setup has ended.",true,false,"Five-minute AP window expired. AP is off.");
    notice("setup-closed","Setup closed: fallback","SETUP CLOSED","Setup has ended.",true,false,"Retained fallback notice. The Cancel button now skips this screen.");
    const auto error=[&](const char* id,const char* label,const char* detail,const char* attempted,const char* last,const char* battery) {
        informer::draw_error_screen(frame.data(),detail,attempted,last,battery);
        save(id,label,"Local error screen. Times and battery here are synthetic.");
    };
    error("update-failed","Update failed","Update failed","16.11.2026 21:45","16.11.2026 21:40","72% (4010 mV)");
    error("update-failed-unknown","Update failed: unknown state","Update failed",nullptr,nullptr,"Battery unknown");
    error("battery-settings-error","Battery settings error","Battery settings failed","16.11.2026 21:45","16.11.2026 21:40","Battery unknown");
    error("battery-read-error","Battery read error","Battery check failed","16.11.2026 21:45","16.11.2026 21:40","Battery unknown");
    informer::draw_battery_screen(frame.data(),false,"15% (3500 mV)");
    save("battery-low","Low battery","Available in firmware, but warnings are disabled on the device pending calibration. Synthetic voltage.");
    informer::draw_battery_screen(frame.data(),true,"5% (3300 mV)");
    save("battery-critical","Critical battery","Available in firmware, but warnings are disabled on the device pending calibration. Synthetic voltage.");
}
