#!/bin/sh
set -eu
exec rtk proxy sh "$(dirname -- "$0")/../tooling.sh" build informer-audio-proof-build \
  -D INFORMER_AUDIO_PROOF=ON -D INFORMER_DIAGNOSTIC=OFF -D INFORMER_TIMER_PROOF=OFF
