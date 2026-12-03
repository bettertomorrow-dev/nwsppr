#!/bin/sh
set -eu
exec rtk proxy sh "$(dirname -- "$0")/tooling.sh" test
