# English LazyYoun firmware

`english.py` translates the main menu, settings, gallery, Wi-Fi setup screens,
and image-upload web page. It also translates common prompts on other pages.
Optional lunar/almanac content and externally supplied text retain their language.
The Wi-Fi provisioning page uses its existing English translation.

The script requires LazyYoun commit
`8907e59300fde3b77a385dba9f3070b0de17b4c8` from the `2bp` branch. This source is
newer than the manufacturer's prebuilt image. Local builds identify themselves
as `6.5.9-en.1`. The settings sidebar is widened for English labels.

Build from a clean checkout using Espressif's ESP-IDF 6.0 container:

```sh
rtk git clone --branch 2bp https://github.com/LazyYoun/youn-ink-fourcolor-firmware.git /tmp/lazyyoun
rtk git -C /tmp/lazyyoun checkout 8907e59300fde3b77a385dba9f3070b0de17b4c8
rtk proxy python3 firmware/english.py /tmp/lazyyoun
rtk proxy docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -e GIT_CONFIG_COUNT=1 -e GIT_CONFIG_KEY_0=safe.directory -e 'GIT_CONFIG_VALUE_0=*' \
  -v /tmp/lazyyoun:/project -w /project/firmware \
  espressif/idf@sha256:59df146f64aa0b13886a13a74682ad157482b446f5cc16582500803c95c71401 \
  idf.py set-target esp32s3 build
```

The translation script checks the source revision, preserves format argument
types and order, and rejects untranslated literals in the core screens and
upload page. A full ESP-IDF build checks the resulting C++.

Flashing requires the NOTE4C four-color configuration, a verified original
flash backup, and matching partition tables. See the local installation record
in `AGENTS.md`. Build outputs, source checkout, toolchain, and private backups
are kept outside this repository.
