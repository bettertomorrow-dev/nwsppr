# Informer network fetch helper

`fetch_frame` reads `wifi/ssid`, `wifi/password`, `informer/endpoint` and
`informer/token` from NVS without writing or erasing it. An empty password is
accepted for an open network. The endpoint must be a numeric IPv4 URL of the
form `http://192.168.1.2:8080/v1/frame`. DNS names, HTTPS, omitted ports,
queries, fragments and other paths are unsupported and rejected. The token
must contain printable non-space ASCII, with no CR or LF.

The caller supplies a 30,000-byte buffer and may use it only on `ok`. Battery
values outside the contract range are omitted. The snapshot time is returned
only after validation. The helper owns the default event loop and Wi-Fi during
the call, so it must run without another network owner. It makes one Wi-Fi
attempt with a 30-second association/DHCP limit. A separate absolute 30-second
limit covers nonblocking connect, send, headers, body and connection close.
The server must close its connection after the response. Headers are limited to
4096 bytes; transfer encoding, compression, invalid metadata, duplicate required
headers, truncated bodies and extra body bytes are rejected.

Build with ESP-IDF components `mbedtls`, `nvs_flash`, `esp_wifi`, `esp_netif`,
`lwip`, `esp_event` and `esp_timer`. The helper disables the IDF `wifi` log tag
before configuring credentials; it does not log the endpoint or token. Other
application logging and global debug settings must not expose NVS contents.
No physical device or network behavior has been verified for this helper.

`test_wifi_with_config(ssid,password)` reuses the bounded station association/DHCP lifecycle without a frame buffer or HTTP request. It never reads a server token or writes credential profiles. The setup Wi-Fi-only callback uses it for the separate Test connection action; `/wifi/apply` only validates the RAM draft; only main Save changes persists Wi-Fi/server profile edits before the final test. The existing full frame-fetch interface and authenticated HTTP validation are unchanged.
