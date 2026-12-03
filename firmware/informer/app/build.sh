#!/bin/sh
set -eu
exec rtk proxy sh "$(dirname -- "$0")/../tooling.sh" build informer-build \
  -D INFORMER_AUDIO_PROOF=OFF -D INFORMER_DIAGNOSTIC=OFF -D INFORMER_TIMER_PROOF=OFF
