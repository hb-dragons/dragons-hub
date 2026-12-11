#!/usr/bin/env bash
# capture-session.sh — pause the forwarder, record a timed capture, restore it.
#
# Usage: capture-session.sh <seconds> <label>
#
# Needs no sudo: the service runs as this user. Panel2Net.py is renamed for the
# duration so systemd's respawn fails cleanly and leaves the port free, then
# renamed back on exit (also on Ctrl-C or a dropped ssh session); systemd brings
# the forwarder back within RestartSec. Do not kill the process in a loop
# instead: reopening the port repeatedly re-initialises the panel and the
# capture turns into its self-test sweep.
set -euo pipefail

secs="${1:?usage: capture-session.sh <seconds> <label>}"
label="${2:?missing label}"
DIR=/home/hb/Panel2Net
HERE="$(cd "$(dirname "$0")" && pwd)"

restore() { [ -f "$DIR/Panel2Net.py.cap" ] && mv "$DIR/Panel2Net.py.cap" "$DIR/Panel2Net.py"; }
trap restore EXIT HUP INT TERM

mv "$DIR/Panel2Net.py" "$DIR/Panel2Net.py.cap"
pkill -u "$(id -un)" -f "$DIR/Panel2Net.py" || true
sleep 1
"$DIR/.venv/bin/python3" "$HERE/capture-timed.py" "$secs" "$label"
