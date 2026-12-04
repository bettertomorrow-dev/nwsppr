#!/bin/sh
set -eu
exec sh "$(dirname -- "$0")/tooling.sh" test
