#!/usr/bin/env bash
# Host libuci CLI, isolated config and deltas. No fw4/nft, service or network.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
export UCI_BIN=${UCI_BIN:-$(command -v uci)}
[[ -x $UCI_BIN ]] || { echo 'Set UCI_BIN to a host uci executable' >&2; exit 1; }
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
export work; mkdir "$work"/{bin,config,delta,run}
cat > "$work/bin/uci" <<'SH'
#!/bin/sh
exec "$UCI_BIN" -c "$work/config" -t "$work/delta" "$@"
SH
cat > "$work/bin/fw4" <<'SH'
#!/bin/sh
test "$*" = reload || exit 1
echo reload >> "$work/reloads"; test ! -f "$work/fail-reload"
SH
cat > "$work/bin/steer" <<'SH'
#!/bin/sh
set -eu
[ "$1 $2 $3 $4 $6" = 'outputs --spec /etc/steer/spec.yaml --kind --devices' ]
case $5 in awg|plugin-device) cat "$work/$5";; *) exit 2;; esac
SH
chmod +x "$work/bin/"*; export PATH="$work/bin:$PATH"
sed -e "s|^run=/var/run|run=$work/run|" -e "s|/etc/config/firewall|$work/config/firewall|g" \
    "$repo/root/usr/libexec/steer-ui-fw-zone" > "$work/helper"
zone() { sh "$work/helper" "$@"; }
refused() { if "$@"; then echo 'Expected refusal' >&2; exit 1; fi; }
cat > "$work/config/firewall" <<'UCI'
config zone 'home'
    option name 'lan'
    list network 'lan'
    list device 'wg-user'
config forwarding
    option src 'lan'
    option dest 'wan'
UCI
orig=$(uci show firewall); touch "$work/"{awg,plugin-device,reloads}
zone; [[ ! -s $work/reloads ]]
printf '%s\n' warp.2 warp.1 warp.1 > "$work/awg"; echo masque.1 > "$work/plugin-device"
zone & a=$!; zone & b=$!; wait "$a"; wait "$b"
z=firewall.steer_ui_zone; f=firewall.steer_ui_lan
for opt in name:steer input:REJECT output:ACCEPT forward:REJECT masq:0 mtu_fix:1; do [[ $(uci get "$z.${opt%:*}") = "${opt#*:}" ]]; done
[[ $(uci get "$z.device") = 'masque.1 warp.1 warp.2' && $(uci get "$f.src") = lan && $(uci get "$f.dest") = steer ]]
[[ $(wc -l < "$work/reloads") = 1 && $(uci get firewall.home.device) = wg-user ]]
# Incomplete inventory or uncommitted global changes must not clear devices or commit neighbours.
rm "$work/plugin-device"; refused zone; touch "$work/plugin-device"
uci set firewall.home.input=DROP; refused zone; [[ -n $(uci changes firewall) ]]; uci revert firewall
[[ $(uci get "$z.device") = 'masque.1 warp.1 warp.2' && $(wc -l < "$work/reloads") = 1 ]]
echo 'wg*' > "$work/awg"; refused zone
: > "$work/awg"; touch "$work/fail-reload"; refused zone; rm "$work/fail-reload"
refused uci -q get "$z.device"; zone; zone; [[ $(wc -l < "$work/reloads") = 3 ]]
zone remove; zone remove; [[ $(uci show firewall) = "$orig" && $(wc -l < "$work/reloads") = 4 ]]
# Name collision with an anonymous zone and then with a foreign named section.
echo 'warp.1' > "$work/awg"; uci add firewall zone >/dev/null; uci set 'firewall.@zone[-1].name=steer'; uci commit firewall
foreign=$(uci show firewall); refused zone; zone remove; [[ $(uci show firewall) = "$foreign" ]]
uci delete 'firewall.@zone[-1]'; uci set "$f=forwarding"; uci set "$f.src=lan"; uci set "$f.dest=steer"; uci commit firewall
foreign=$(uci show firewall); refused zone; zone remove; [[ $(uci show firewall) = "$foreign" && $(wc -l < "$work/reloads") = 4 ]]
echo 'firewall: inventory, lock, idempotency, pending edits, reload retry, ownership and uninstall: OK'
