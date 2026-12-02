#!/bin/sh
set -eu
project=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
root=$(CDPATH= cd -- "$project/.." && pwd)
out="${XDG_DATA_HOME:-$HOME/.local/share}/nwsppr/informer-timer-proof-build"
rtk proxy mkdir -p "$out"
rtk proxy node "$root/portal/build.mjs" "$out/setup.html"
rtk proxy docker run --rm --user "$(rtk proxy id -u):$(rtk proxy id -g)" -e HOME=/tmp \
  -v "$root:/informer:ro" -v "$out:/build" -w /informer/app \
  espressif/idf@sha256:59df146f64aa0b13886a13a74682ad157482b446f5cc16582500803c95c71401 \
  idf.py -B /build -D INFORMER_AUDIO_PROOF=OFF -D INFORMER_DIAGNOSTIC=ON -D INFORMER_TIMER_PROOF=ON -D SDKCONFIG=/build/sdkconfig build
