#!/bin/sh
set -eu
project=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
out="${XDG_DATA_HOME:-$HOME/.local/share}/nwsppr/wake-proof-build"
rtk proxy mkdir -p "$out"
rtk proxy docker run --rm --user "$(rtk proxy id -u):$(rtk proxy id -g)" -e HOME=/tmp \
  -v "$project:/project:ro" -v "$out:/build" -w /project \
  espressif/idf@sha256:59df146f64aa0b13886a13a74682ad157482b446f5cc16582500803c95c71401 \
  idf.py -B /build -D SDKCONFIG=/build/sdkconfig build
