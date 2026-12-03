#!/bin/sh
set -eu
source_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
repo=$(CDPATH= cd -- "$source_dir/../.." && pwd -P)
data_dir=${XDG_DATA_HOME:-$HOME/.local/share}/nwsppr
user="$(rtk proxy id -u):$(rtk proxy id -g)"

case "${1:-}" in
  build)
    variant=$2
    shift 2
    out="$data_dir/$variant"
    rtk proxy mkdir -p "$out"
    set -- -v "$source_dir:/informer:ro" -v "$out:/build" -w /informer/app \
      nwsppr-firmware:local sh -ec '
        node /informer/portal/build.mjs /build/setup.html
        exec idf.py -B /build -D SDKCONFIG=/build/sdkconfig "$@" build
      ' sh "$@"
    ;;
  test)
    set -- -v "$source_dir:/informer:ro" -w /informer nwsppr-firmware:local \
      sh /informer/run-native-tests.sh
    ;;
  serial)
    if [ "$#" -lt 4 ] || [ ! -c "$2" ] || [ ! -r "$2" ] || [ ! -w "$2" ]; then
      printf '%s\n' 'Usage: tooling.sh serial /dev/ttyACM0 /private/backup-dir esptool-command [args...]' \
        'Use a serial device that your Linux user can read and write.' >&2
      exit 2
    fi
    port=$(rtk proxy realpath -- "$2")
    backup=$(CDPATH= cd -- "$3" && pwd -P)
    case "$backup" in
      "$repo"|"$repo/"*|/) printf '%s\n' 'Use a dedicated private backup directory outside the checkout.' >&2; exit 2 ;;
    esac
    shift 3
    set -- --device "$port:/dev/nwsppr:rw" --group-add "$(rtk proxy stat -c %g "$port")" \
      -v "$backup:/backup" -w /backup nwsppr-firmware:local sh -ec '
        umask 077
        exec python -m esptool --chip esp32s3 --port /dev/nwsppr --before no-reset --after no-reset "$@"
      ' sh "$@"
    ;;
  *)
    printf '%s\n' 'Usage: tooling.sh build|test|serial' >&2
    exit 2
    ;;
esac

rtk proxy docker build -t nwsppr-firmware:local -f "$source_dir/app/Dockerfile" "$repo"
exec rtk proxy docker run --rm --init --user "$user" -e HOME=/tmp "$@"
