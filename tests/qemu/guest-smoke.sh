#!/bin/sh
# Read-only smoke for an OpenWrt guest with the v2 package installed.
set -eu
expected=${1:-no_core}
state=$(ubus call steer-ui state '{}'); echo "$state"
test "$(echo "$state" | jsonfilter -e @.mode)" = "$expected"
check() {
    out=$(ubus call steer-ui "$1" "$2"); echo "$out"
    test "$(echo "$out" | jsonfilter -e @.ok)" = "$3"
}
check explain '{"target":"not valid"}' false
check catalog '{}' true
if [ "${2:-}" = live ]; then
    check live '{}' true; check diag '{}' true; check dns_log '{}' true
    check explain '{"target":"192.0.2.4"}' true
fi
for f in app.js app.css; do test -s "/www/luci-static/resources/steer-ui/$f"; done
printf 'Steer UI guest smoke: OK\n'
