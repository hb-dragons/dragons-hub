#!/usr/bin/env python3
"""Record the panel's serial stream with a timestamp on every read.

    capture-timed.py <seconds> <label> [port] [baud]

Writes ~/captures/<label>.tlog, one line per read: "<epoch ms> <hex bytes>".
Unlike capture-serial.sh this keeps the timing, so a capture can be lined up
against what was pressed on the console and replayed at its real pace.

Only one reader can own the port: stop panel2net first (capture-session.sh does
that without sudo and restores it afterwards).
"""
import os
import sys
import time

import serial


def main(argv):
    if len(argv) < 3:
        sys.stderr.write(__doc__)
        return 2
    seconds = float(argv[1])
    label = argv[2]
    port = argv[3] if len(argv) > 3 else '/dev/ttyACM0'
    baud = int(argv[4]) if len(argv) > 4 else 19200
    outdir = os.path.join(os.path.expanduser('~'), 'captures')
    os.makedirs(outdir, exist_ok=True)
    out = os.path.join(outdir, label + '.tlog')
    ser = serial.Serial(port, baud, timeout=0.05)
    ser.reset_input_buffer()
    total = 0
    deadline = time.time() + seconds
    with open(out, 'w') as f:
        while time.time() < deadline:
            chunk = ser.read(64)
            if chunk:
                total += len(chunk)
                f.write('%d %s\n' % (int(time.time() * 1000), chunk.hex()))
    ser.close()
    print('captured %d bytes in %ds -> %s' % (total, seconds, out))
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv))
