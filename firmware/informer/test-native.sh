#!/bin/sh
set -eu
test_root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
task_test_dir=$(rtk proxy mktemp -d)
trap 'rtk proxy rm -rf "$task_test_dir"' EXIT
cd "$test_root"
rtk proxy c++ -std=c++17 -Wall -Wextra -Werror frame_validation.cc frame_validation_test.cc -lcrypto -o "$task_test_dir/frame"
rtk proxy "$task_test_dir/frame"
rtk proxy c++ -std=c++17 -Wall -Wextra -Werror network_retry_test.cc -o "$task_test_dir/network-retry"
rtk proxy "$task_test_dir/network-retry"
rtk proxy c++ -std=c++17 -Wall -Wextra -Werror panel_sequence.cc panel_sequence_test.cc -o "$task_test_dir/panel"
rtk proxy "$task_test_dir/panel"
rtk proxy c++ -std=c++17 -Wall -Wextra -Werror -I app/main app/main/button_audio_test.cc -o "$task_test_dir/button-audio"
rtk proxy "$task_test_dir/button-audio"
rtk proxy c++ -std=c++17 -Wall -Wextra -Werror setup_button_test.cc -o "$task_test_dir/setup-button"
rtk proxy "$task_test_dir/setup-button"
rtk proxy c++ -std=c++17 -Wall -Wextra -Werror setup_password_test.cc -o "$task_test_dir/setup-password"
rtk proxy "$task_test_dir/setup-password"
rtk proxy c++ -std=c++17 -Wall -Wextra -Werror setup_exit_policy_test.cc -o "$task_test_dir/setup-exit-policy"
rtk proxy "$task_test_dir/setup-exit-policy"
rtk proxy c++ -std=c++17 -Wall -Wextra -Werror battery.cc battery_policy_test.cc -o "$task_test_dir/battery"
rtk proxy "$task_test_dir/battery"
rtk proxy c++ -std=c++17 -Wall -Wextra -Werror -I config_store_test_stubs config_store.cc config_store_test.cc -o "$task_test_dir/config"
rtk proxy "$task_test_dir/config"
rtk proxy c++ -std=c++17 -Wall -Wextra -Werror -I config_store_test_stubs setup_form_test.cc -o "$task_test_dir/form"
rtk proxy "$task_test_dir/form"
rtk proxy python3 - "$task_test_dir/form" connection-fixtures.json <<'PYTEST'
import json, subprocess, sys
for case in json.load(open(sys.argv[2], encoding="utf-8")):
    result = subprocess.run([sys.argv[1], case["input"]], capture_output=True, text=True)
    assert (result.returncode == 0) == case["valid"], case
    if case["valid"]:
        assert result.stdout.splitlines() == [case["endpoint"], case["token"]], case
print("shared connection fixtures passed")
PYTEST
rtk proxy c++ -std=c++17 -Wall -Wextra -Werror setup_session_test.cc -o "$task_test_dir/session"
rtk proxy "$task_test_dir/session"
rtk proxy c++ -std=c++17 -Wall -Wextra -Werror -I config_store_test_stubs setup_scan_test.cc -o "$task_test_dir/scan"
rtk proxy "$task_test_dir/scan"
rtk proxy c++ -std=c++17 -Wall -Wextra -Werror test_captive_dns.cc -o "$task_test_dir/dns"
rtk proxy "$task_test_dir/dns"
rtk proxy cc -std=c99 -Wall -Wextra -Werror -c vendor/qrcode/qrcodegen.c -o "$task_test_dir/qr.o"
rtk proxy c++ -std=c++17 -Wall -Wextra -Werror -I vendor/qrcode local_screen.cc local_screen_test.cc "$task_test_dir/qr.o" -o "$task_test_dir/screen"
rtk proxy "$task_test_dir/screen"
rtk proxy python3 app/decode-diagnostic.py --test
