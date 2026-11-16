#!/usr/bin/env python3
"""Decode an extracted informer/diagnostic blob, never a whole NVS dump."""
import json
import struct
import sys

FIELDS = '''reset wake entry pre_magic pre_release pre_fault pre_progress pre_clock pre_battery init_err open_err fault_err fault_value ssid_open ssid_query ssid_present password_open password_query password_present endpoint_open endpoint_query endpoint_present token_open token_query token_present due manual initial held_ms release_after branch veto fetch battery_mv battery_state battery_alert battery_configured ext_err timer_err'''.split()
FORMAT = '<III' + 'i' * (8 * len(FIELDS))

def decode(data):
    if len(data) != struct.calcsize(FORMAT):
        raise ValueError('wrong diagnostic blob size')
    version, next_slot, count, *values = struct.unpack(FORMAT, data)
    if version != 1 or next_slot >= 8 or count > 8:
        raise ValueError('invalid diagnostic header')
    records = [dict(zip(FIELDS, values[i * len(FIELDS):(i + 1) * len(FIELDS)])) for i in range(8)]
    return [records[(next_slot - count + i) % 8] for i in range(count)]

if __name__ == '__main__':
    if sys.argv[1:] == ['--test']:
        data = struct.pack(FORMAT, 1, 1, 1, *range(8 * len(FIELDS)))
        assert decode(data)[0]['timer_err'] == len(FIELDS) - 1
        wrapped = struct.pack(FORMAT, 1, 2, 8, *range(8 * len(FIELDS)))
        assert [r['reset'] for r in decode(wrapped)] == [i * len(FIELDS) for i in (2, 3, 4, 5, 6, 7, 0, 1)]
        try: decode(data[:-1])
        except ValueError: pass
        else: raise AssertionError('accepted truncated blob')
    elif len(sys.argv) == 2:
        with open(sys.argv[1], 'rb') as f: print(json.dumps(decode(f.read()), indent=2))
    else:
        sys.exit('usage: decode-diagnostic.py EXTRACTED_BLOB | --test')
