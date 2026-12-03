#!/bin/sh
set -eu
test_root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
task_test_dir=$(mktemp -d)
trap 'rm -rf "$task_test_dir"' EXIT
cd "$test_root"
c++ -std=c++17 -Wall -Wextra -Werror frame_validation.cc frame_validation_test.cc -lcrypto -o "$task_test_dir/frame"
"$task_test_dir/frame"
c++ -std=c++17 -Wall -Wextra -Werror network_retry_test.cc -o "$task_test_dir/network-retry"
"$task_test_dir/network-retry"
c++ -std=c++17 -Wall -Wextra -Werror panel_sequence.cc panel_sequence_test.cc -o "$task_test_dir/panel"
"$task_test_dir/panel"
c++ -std=c++17 -Wall -Wextra -Werror -I app/main app/main/button_audio_test.cc -o "$task_test_dir/button-audio"
"$task_test_dir/button-audio"
c++ -std=c++17 -Wall -Wextra -Werror setup_button_test.cc -o "$task_test_dir/setup-button"
"$task_test_dir/setup-button"
c++ -std=c++17 -Wall -Wextra -Werror setup_password_test.cc -o "$task_test_dir/setup-password"
"$task_test_dir/setup-password"
c++ -std=c++17 -Wall -Wextra -Werror setup_exit_policy_test.cc -o "$task_test_dir/setup-exit-policy"
"$task_test_dir/setup-exit-policy"
c++ -std=c++17 -Wall -Wextra -Werror battery.cc battery_policy_test.cc -o "$task_test_dir/battery"
"$task_test_dir/battery"
c++ -std=c++17 -Wall -Wextra -Werror -I config_store_test_stubs config_store.cc config_store_test.cc -o "$task_test_dir/config"
"$task_test_dir/config"
c++ -std=c++17 -Wall -Wextra -Werror -I config_store_test_stubs setup_form_test.cc -o "$task_test_dir/form"
"$task_test_dir/form"
python3 - "$task_test_dir/form" connection-fixtures.json <<'PYTEST'
import json, subprocess, sys
for case in json.load(open(sys.argv[2], encoding="utf-8")):
    result = subprocess.run([sys.argv[1], case["input"]], capture_output=True, text=True)
    assert (result.returncode == 0) == case["valid"], case
    if case["valid"]:
        assert result.stdout.splitlines() == [case["endpoint"], case["token"]], case
print("shared connection fixtures passed")
PYTEST
c++ -std=c++17 -Wall -Wextra -Werror setup_session_test.cc -o "$task_test_dir/session"
"$task_test_dir/session"
c++ -std=c++17 -Wall -Wextra -Werror -I config_store_test_stubs setup_scan_test.cc -o "$task_test_dir/scan"
"$task_test_dir/scan"
c++ -std=c++17 -Wall -Wextra -Werror test_captive_dns.cc -o "$task_test_dir/dns"
"$task_test_dir/dns"
cc -std=c99 -Wall -Wextra -Werror -c vendor/qrcode/qrcodegen.c -o "$task_test_dir/qr.o"
c++ -std=c++17 -Wall -Wextra -Werror -I vendor/qrcode local_screen.cc local_screen_test.cc "$task_test_dir/qr.o" -o "$task_test_dir/screen"
"$task_test_dir/screen"
python3 app/decode-diagnostic.py --test
