#!/usr/bin/env python3
"""Apply the English UI to LazyYoun 8907e59. Usage: python3 english.py CHECKOUT."""

import json
from pathlib import Path
import re
import subprocess
import sys

# Keep matching labels identical across renderers and their event handlers.
# Optional almanac content and externally supplied text retain their language.
WORDS = dict(line.split("|", 1) for line in r"""
对话|Chat
电子书|Books
WiFi状态|Wi-Fi
设置|Settings
相册|Gallery
天气|Weather
热点|Hotspot
天气详情|Weather details
照片详情|Photo details
人生进度|Life progress
老黄历|Almanac
日志|Logs
年度进度|Year progress
日历|Calendar
对齐测试|Alignment
字体指标|Font metrics
传图模式|Image transfer
未知|Unknown
关闭|Off
开启|On
WiFi 配网|Wi-Fi setup
连接热点后打开页面配置 WiFi|Join hotspot, then open the URL
长按 BOOT 退出|Hold BOOT to exit
%d年%d月 ← →|%d-%02d < >
月|Month
日|Day
快速切换|Menu
UP/DN 选择  BOOT 进入|UP/DN select  BOOT open
已连接|Connected
未连接|Offline
已开启|On
已关闭|Off
未获取|Not set
系统|System
重启|Restart
执行|Run
轮播间隔|Slideshow
网络|Network
连接中|Connecting
局域网服务|LAN server
需先连接WiFi|Join Wi-Fi first
等待IP|Waiting for IP
局域网IP|LAN IP
省电模式|Sleep
手动进入|Enter sleep
关于|About
固件|Firmware
Sync sleep interval: 关闭|Sync sleep interval: Off
WiFi 传图|Image transfer
启动中...|Starting...
启动中，可先连接热点|Starting; join the hotspot
连接 |Join 
密码: 无|No password
密码: |Password: 
浏览器访问|Open in browser
设备已连接|Device connected
上传中...|Uploading...
处理图片...|Processing image...
传输完成!|Upload complete!
传输失败|Upload failed
功能|Features
语音唤醒|Voice wake
时钟显示|Clock
存储|Storage
存储空间|Storage
音量|Volume
电池方向|Battery icon
关机|Power off
日期格式|Date format
AI对话长度|Reply length
同步间隔|Sync interval
同步记录|Sync history
服务|Server
服务地址|Server URL
蓝牙|Bluetooth
未读取|Not read
设备名称|Device
型号|Model
固件版本|Firmware
硬件版本|Hardware
序列号|Serial
官方网站|Website
调试信息已显示|Debug info shown
调试信息|Debug info
已用空间|Used
总空间|Total
图片数量|Images
TXT数量|TXT files
音量调整|Volume
UP/DN 调整  BOOT 保存|UP/DN adjust  BOOT save
当前: |Current: 
本地自发现|Local discovery
远程服务器|Remote server
UP/DN 切换  BOOT 确认|UP/DN select  BOOT confirm
服务地址历史|Server history
无历史地址|No saved servers
(当前)|(current)
UP/DN 滚动  BOOT 选择|UP/DN scroll  BOOT select
选择主题|Choose theme
当前|Current
UP/DN 选择  BOOT 应用|UP/DN select  BOOT apply
固件更新|Firmware update
正在更新...|Updating...
更新失败|Update failed
正在获取版本列表...|Loading versions...
UP/DN 选择  BOOT 更新  长按取消|UP/DN select  BOOT update  Hold cancel
长按取消  BOOT 关闭|Hold cancel  BOOT close
确认更新?|Update firmware?
固件: |Firmware: 
确认更新|Update
取消|Cancel
UP/DN 选择  BOOT 确认  长按返回|UP/DN select  BOOT confirm  Hold back
连接中...|Connecting...
按 BOOT 返回|BOOT back
已断开|Disconnected
正在连接...|Connecting...
请稍候...|Please wait...
服务器|Server
网络已断开|Wi-Fi disconnected
按 BOOT 重新连接|BOOT reconnect
长按 BOOT 进入配网模式|Hold BOOT for Wi-Fi setup
暂无照片|No photos
等待推送|Waiting for upload
照片信息|Photo info
BOOT关闭|BOOT close
那年今日|On this day
暂无文案|No description
日期未知|Date unknown
地点未知|Place unknown
暂无回忆|No memories
通过 /api/push_memory 推送图片和文案|Upload a photo to get started
UP上一张|UP previous
BOOT看详情|BOOT details
往年今日|On this day
UP/DN翻页|UP/DN page
无图片|No image
无法加载照片|Cannot load photo
删除照片|Delete photo
确认删除当前照片？|Delete this photo?
删除|Delete
UP/DN 切换  BOOT 确认|UP/DN select  BOOT confirm
正在录音并识别...|Recording...
AI 正在回复|AI is replying
按住BOOT开始说话|Hold BOOT to speak
回复中|Replying
发送|Send
思考中|Thinking
思考中%s|Thinking%s
正在聆听...|Listening...
暂无TXT文件|No TXT files
推送TXT到设备|Upload a TXT file
BOOT 选择|BOOT select
双击返回|Double-click back
文件为空或读取失败|Empty or unreadable file
请重新推送 TXT 后再打开|Upload the TXT file again
系统启动|System started
可用内存: %zu KB|Free memory: %zu KB
芯片: ESP32-S3|Chip: ESP32-S3
RTC 已初始化|RTC initialized
等待连接...|Waiting for Wi-Fi...
等待服务器...|Waiting for server...
暂无日志|No logs
%d条|%d entries
暂无新闻|No news
等待数据|Waiting for data
▶朗读|> Read
▶关闭|> Close
UP/DN 选按钮|UP/DN select
UP/DN 翻页|UP/DN page
BOOT 打开|BOOT open
字|chars
新闻预览|News preview
朗读|Read aloud
录音中...|Recording...
处理中...|Processing...
离线状态下无法使用语音|Voice requires a connection
完成|Done
暂无天气数据|No weather data
长按刷新|Hold to refresh
暂无天气详情|No weather details
等待天气数据|Waiting for weather
体感温度|Feels like
湿度|Humidity
能见度|Visibility
气压|Pressure
小时详情|Hourly forecast
现在|Now
体感 %s°C|Feels %s C
空气质量|Air quality
天气 --|Weather --
风向|Wind
风力|Wind force
紫外线|UV
每一天都值得珍惜|Make every day count
人生进度页已隐藏|Life progress hidden
在设置中重新开启|Enable it in Settings
%d岁%d月  已过%d%%|%dy %dm  %d%% elapsed
剩余天数 %d天|%d days left
剩余周末 %d个|%d weekends left
%04d年%02d月%02d日 %s|%04d-%02d-%02d %s
第X天/共Y天|Day X of Y
第%d天 / 共%d天|Day %d of %d
月份概览|Months
%d年%d月%d日|%d-%02d-%02d
%d年 %d月|%d-%02d
2026年 4月|2026-04
今天 %d月%d日 %s|Today %d-%02d %s
%d年%d月 共%d天|%d-%02d, %d days
%s 更新|Updated %s
湿度 %s%%|Humidity %s%%
当前 %s°C|Now %s C
zh-CN|en-US
""".strip("\n").splitlines())

for chinese, english in zip("周日 周一 周二 周三 周四 周五 周六".split(),
                            "Sun Mon Tue Wed Thu Fri Sat".split()):
    WORDS[chinese] = english
for month, name in enumerate("Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(), 1):
    WORDS[f"{month}月"] = name

WEB = dict(line.split("|", 1) for line in """
墨水屏传图|E-paper images
读取服务地址...|Loading device address...
设置|Settings
说明|Help
功能说明|Help
支持 1 BP 黑白和 2 BP 四色图片上传，保存后可在设备相册查看。|Upload monochrome or four-color images, then view them in the device gallery.
轮播关闭后，大图会固定停在当前图片；开启后，设备在相册大图模式按周期自动切换。|Turn slideshow off to keep the current image. Turn it on to cycle through gallery images.
局域网服务开启时，页面顶部会显示设备本地 IP，可用手机或 NAS/本地 server 管理图片。|With LAN server enabled, use the device IP above to manage images from your phone or computer.
关闭服务只停止本地传图网页；关闭并省电会停止服务和 WiFi，进入 deep sleep，按 BOOT 唤醒。|Stop server closes this page. Sleep stops Wi-Fi too. Press BOOT to wake.
极致省电建议：选好大图，关闭轮播，再执行关闭并省电，墨水屏会保留最后画面。|To save power, display an image, turn slideshow off, then sleep. The screen keeps its image.
发送图片|Upload image
先选择图片，预览转换效果，再发送到设备。|Choose an image, check the preview, then send it.
1 BP 黑白|1-bit black/white
2 BP 四色|2-bit four-color
选择图片|Choose image
发送|Send
等待选择|Choose an image
相册轮播周期|Slideshow interval
关闭并省电|Sleep
关闭服务|Stop server
关闭|Off
保存设置|Save settings
设备图片|Device images
刷新|Refresh
删除选中|Delete selected
读取中...|Loading...
标题|Title
日期|Date
地点|Place
文案|Description
保存信息|Save details
上移|Move up
下移|Move down
删除这张|Delete image
服务地址读取失败|Cannot read device address
转换中...|Converting...
已预览|Preview ready:
，确认后点击发送|; click Send to upload
图片处理失败|Cannot process image
上传中...|Uploading...
已发送并保存|Uploaded and saved
失败: |Failed: 
网络错误|Network error
 张图片？| images?
 张| images
暂无图片|No images
读取失败|Cannot load data
确认删除这张图片？|Delete this image?
已切到设备大图|Displaying on device
展示失败|Cannot display image
展示|Display
轮播关闭|Slideshow off
轮播 |Slideshow 
服务开启 |Server on 
服务将关闭|Server stopping
已保存 |Saved 
已关闭|Off
保存失败|Cannot save
关闭本地传图服务？|Stop the image server?
服务正在关闭|Server stopping
关闭服务、WiFi 并进入省电模式？|Stop Wi-Fi and sleep?
设备正在进入省电模式|Device going to sleep
确认删除 |Delete 
需要400x300 2bpp四色数据|Expected 400x300 2bpp pixels
需要400x300 1bpp数据|Expected 400x300 1bpp pixels
WiFi四色图片|Wi-Fi four-color image
WiFi黑白图片|Wi-Fi monochrome image
手机 WiFi 传图 · 2 BP 四色|Wi-Fi upload: four-color
手机 WiFi 传图 · 1 BP 黑白|Wi-Fi upload: monochrome
""".strip("\n").splitlines())

def placeholders(text):
    return re.findall(r"%(?!%)(?:[-+ #0]*\d*(?:\.\d+)?)(?:z|ll|l)?[sdiuf]", text)


if __name__ == "__main__":
    revision = subprocess.check_output(
        ["git", "-C", sys.argv[1], "rev-parse", "HEAD"], text=True).strip()
    assert revision == "8907e59300fde3b77a385dba9f3070b0de17b4c8", revision
    # Width changes are allowed; argument types and their order must survive.
    for before, after in WORDS.items():
        assert [p[-1] for p in placeholders(before)] == [p[-1] for p in placeholders(after)], before
    root = Path(sys.argv[1]) / "firmware/main"
    files = [root / "application.cc", root / "ui/rawdraw_ui_manager.cc",
             root / "boards/zectrix-s3-epaper-4.2/zectrix-s3-epaper-4.2.cc",
             root / "boards/zectrix-s3-epaper-4.2/FT/factory_test_service.cc",
             *sorted((root / "ui/renderers/rawdraw").glob("*.cc")),
             *sorted((root / "rawdraw/components").glob("*.cc"))]
    string = re.compile(r'"(?:[^"\\]|\\.)*"')
    changed = 0
    for path in files:
        before = path.read_text()
        if path.name == "ap_transfer_server.cc":
            after = before
            for chinese in sorted(WEB, key=len, reverse=True):
                after = after.replace(chinese, WEB[chinese])
        else:
            after = string.sub(lambda m: json.dumps(WORDS[m[0][1:-1]], ensure_ascii=False)
                               if m[0][1:-1] in WORDS else m[0], before)
        if path.name == "settings_renderer.cc":
            after = after.replace("kSettingsNavDividerX = 90;", "kSettingsNavDividerX = 116;")
        if path.name == "log_renderer.cc":
            after = after.replace("char count_buf[16]", "char count_buf[32]")
        if path.name == "rawdraw_ui_manager.cc":
            after = after.replace('std::to_string(m) + "Month" + std::to_string(d) + "Day"',
                                  'std::to_string(m) + "/" + std::to_string(d)')
        if path.name == "calendar.cc":
            after = after.replace('{"Day", "一", "二", "三", "四", "五", "六"}',
                                  '{"Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"}')
        if before != after:
            path.write_text(after)
            changed += 1
        if path.name in {"application.cc", "rawdraw_ui_manager.cc", "settings_renderer.cc",
                          "ap_transfer_renderer.cc", "wifi_renderer.cc", "photo_gallery.cc"}:
            remaining = [m[0] for m in string.finditer(after)
                         if re.search(r"[\u4e00-\u9fff]", m[0])]
            assert not remaining, (path, remaining)
        if path.name == "ap_transfer_server.cc":
            html = after.split('R"HTML(', 1)[1].split(')HTML"', 1)[0]
            assert not re.search(r"[\u4e00-\u9fff]", html), "Untranslated upload page"
    assert changed, "No changes applied; use a clean LazyYoun checkout"
    for path in [root.parent / "CMakeLists.txt", root / "CMakeLists.txt"]:
        before = path.read_text()
        after = before.replace('"6.5.9"', '"6.5.9-en.1"').replace(
            '\\"6.5.9\\"', '\\"6.5.9-en.1\\"')
        if before != after:
            path.write_text(after)
    print(f"Applied English strings to {changed} source files")
