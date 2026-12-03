#!/bin/sh
set -eu
exec rtk proxy sh "$(dirname -- "$0")/../tooling.sh" build informer-diagnostic-build \
  -D INFORMER_AUDIO_PROOF=OFF -D INFORMER_DIAGNOSTIC=ON -D INFORMER_TIMER_PROOF=OFF
