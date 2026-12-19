#!/usr/bin/env bash
# Host libuci CLI, isolated config and deltas. No fw4/nft, service or network.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
export UCI_BIN=${UCI_BIN:-$(command -v uci)}
[[ -x $UCI_BIN ]] || { echo 'Set UCI_BIN to a host uci executable' >&2; exit 1; }
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
export work; mkdir "$work"/{bin,config,delta,run,links}
cat > "$work/bin/uci" <<'SH'
#!/bin/sh
case " $* " in *" commit firewall "*) echo commit >> "$work/commits";; esac
exec "$UCI_BIN" -c "$work/config" -t "$work/delta" "$@"
SH
cat > "$work/bin/ubus" <<'SH'
#!/bin/sh
[ "$*" = 'call network.interface dump' ] || exit 2
cat "$work/dump"
SH
cat > "$work/bin/fw4" <<'SH'
#!/bin/sh
test "$*" = reload || exit 1
echo reload >> "$work/reloads"; test ! -f "$work/fail-reload"
SH
cat > "$work/bin/steer" <<'SH'
#!/bin/sh
set -eu
if [ "$*" = 'spec source --json --spec /etc/steer/spec.yaml' ]; then
    cat "$work/spec.json"; exit
fi
[ "$1 $2 $3 $4" = 'outputs --spec /etc/steer/spec.yaml --devices' ]
shift 4
case "$*" in '') cat "$work/all";; '--kind interface') cat "$work/netifd";; *) exit 2;; esac
SH
chmod +x "$work/bin/"*; export PATH="$work/bin:$PATH"
sed -e "s|^run=/var/run|run=$work/run|" -e "s|/etc/config/firewall|$work/config/firewall|g" \
    -e "s|/sys/class/net|$work/links|" \
    -e "s|/usr/share/steer-ui/fw-if-members.uc|$repo/root/usr/share/steer-ui/fw-if-members.uc|" \
    "$repo/root/usr/libexec/steer-ui-fw-zone" > "$work/helper"
zone() { sh "$work/helper" "$@"; }
refused() { if "$@"; then echo 'Expected refusal' >&2; exit 1; fi; }
cat > "$work/config/firewall" <<'UCI'
config zone 'home'
    option name 'lan'
    list network 'lan'
    list device 'wg-user'
config zone
    option name 'wan'
    list network 'uplink'
    list device 'wg.10'
    list subnet 'other0'
config forwarding
    option src 'lan'
    option dest 'wan'
UCI
orig=$(uci show firewall); touch "$work/"{all,netifd,reloads,commits}
echo '{"version":2}' > "$work/spec.json"
iz=firewall.steer_ui_ifzone; il=firewall.steer_ui_iflan
cat > "$work/dump" <<'JSON'
{"interface":[{"interface":"lan","device":"br-lan"},
              {"interface":"uplink","device":"eth1","l3_device":"pppoe-wan"},
              {"interface":"other_alias","l3_device":"pppoe-wan"},
              {"interface":"finka","device":"awg0","l3_device":"awg0"}]}
JSON
zone; [[ ! -s $work/reloads && ! -s $work/commits ]]
printf '%s\n' lo br-lan wg-user wg.10 wg.1 eth1 pppoe-wan other0 awg0 awg0 > "$work/netifd"
# Mixed plugin inventory, including a future plugin and a group repeating vless.
cp "$work/netifd" "$work/all"
printf '%s\n' wgX1 warp.2 warp.1 masque.1 vless hy2 proxy xsteer future vless >> "$work/all"
zone & a=$!; zone & b=$!; wait "$a"; wait "$b"
z=firewall.steer_ui_zone; f=firewall.steer_ui_lan
for opt in name:steer input:REJECT output:ACCEPT forward:REJECT masq:0 mtu_fix:1; do [[ $(uci get "$z.${opt%:*}") = "${opt#*:}" ]]; done
[[ $(uci get "$z.device") = 'future hy2 masque.1 proxy vless warp.1 warp.2 wgX1 xsteer' && $(uci get "$f.src") = lan && $(uci get "$f.dest") = steer ]]
[[ $(wc -l < "$work/reloads") = 1 && $(uci get firewall.home.device) = wg-user ]]
for opt in type:luci-app-steer name:steer_if input:REJECT output:ACCEPT forward:REJECT masq:1 mtu_fix:1 network:finka device:wg.1; do
    [[ $(uci get "$iz.${opt%:*}") = "${opt#*:}" ]]
done
refused uci -q get "$iz.masq6"
[[ $(uci get "$il.type") = luci-app-steer && $(uci get "$il.src") = lan && $(uci get "$il.dest") = steer_if ]]
zone; [[ $(wc -l < "$work/commits") = 1 && $(wc -l < "$work/reloads") = 1 ]]
# A missing or malformed dump is not an empty dump. Preserve both zones on failure.
mv "$work/dump" "$work/good-dump"; refused zone
echo '{}' > "$work/dump"; refused zone; mv "$work/good-dump" "$work/dump"
[[ $(wc -l < "$work/commits") = 1 && $(uci get "$iz.network") = finka ]]
# Incomplete inventory or uncommitted global changes must not clear devices or commit neighbours.
mv "$work/all" "$work/saved"; refused zone; mv "$work/saved" "$work/all"
rm "$work/netifd"; refused zone; touch "$work/netifd"
uci set firewall.home.input=DROP; refused zone; [[ -n $(uci changes firewall) ]]; uci revert firewall
[[ $(uci get "$z.device") = 'future hy2 masque.1 proxy vless warp.1 warp.2 wgX1 xsteer' && $(wc -l < "$work/reloads") = 1 ]]
echo 'wg*' > "$work/all"; refused zone
: > "$work/all"; touch "$work/fail-reload"; refused zone; rm "$work/fail-reload"
refused uci -q get "$iz"; refused uci -q get "$il"; refused uci -q get "$z.device"; zone; zone; [[ $(wc -l < "$work/reloads") = 3 ]]
zone remove; zone remove; [[ $(uci show firewall) = "$orig" && $(wc -l < "$work/reloads") = 4 ]]
# Name collision with an anonymous zone and then with a foreign named section.
echo 'warp.1' > "$work/all"; uci add firewall zone >/dev/null; uci set 'firewall.@zone[-1].name=steer'; uci commit firewall
foreign=$(uci show firewall); refused zone; zone remove; [[ $(uci show firewall) = "$foreign" ]]
uci delete 'firewall.@zone[-1]'; uci set "$f=forwarding"; uci set "$f.src=lan"; uci set "$f.dest=steer"; uci commit firewall
foreign=$(uci show firewall); refused zone; zone remove; [[ $(uci show firewall) = "$foreign" && $(wc -l < "$work/reloads") = 4 ]]
uci delete "$f"; uci commit firewall
# A user interface can appear in netifd later and subsequently move into wan.
echo awg0 > "$work/netifd"; cp "$work/netifd" "$work/all"
echo '{"interface":[]}' > "$work/dump"; zone
[[ $(uci get "$iz.device") = awg0 ]]; refused uci -q get "$iz.network"; refused uci -q get "$z"
echo '{"interface":[{"interface":"finka","l3_device":"awg0"}]}' > "$work/dump"; zone
[[ $(uci get "$iz.network") = finka ]]; refused uci -q get "$iz.device"
wan='firewall.@zone[1]'; uci add_list "$wan.network=finka"; uci commit firewall; zone
refused uci -q get "$iz"; refused uci -q get "$il"; [[ $(uci get "$wan.network") = 'uplink finka' ]]
uci del_list "$wan.network=finka"; uci commit firewall; zone
[[ $(uci get "$iz.network") = finka ]]; zone remove; zone remove; [[ $(uci show firewall) = "$orig" ]]
# Reject both reserved IDs and the zone name, even if the colliding zone covers awg0.
for collision in "$iz" "$il" name; do
    case $collision in
        name) uci add firewall zone >/dev/null; ref='firewall.@zone[-1]'; uci set "$ref.name=steer_if"; uci add_list "$ref.network=finka";;
        *) ref=$collision; uci set "$ref=zone";;
    esac
    uci commit firewall; foreign=$(uci show firewall); refused zone; zone remove
    [[ $(uci show firewall) = "$foreign" ]]; uci delete "$ref"; uci commit firewall
done

# Mesh in LAN needs no extra forwarding. Discover raw devices even without netifd.
echo '{"version":2,"dns":{"mesh_clients":true}}' > "$work/spec.json"
touch "$work/links/tailscale0"
printf '%s\n' awg0 > "$work/netifd"; printf '%s\n' awg0 warp.1 > "$work/all"
mesh_refs() { uci -X show firewall | sed -n 's/^\(firewall\.steer_ui_mesh_.*\)\.type=.luci-app-steer.$/\1/p'; }
uci add_list firewall.home.device=tailscale0; uci commit firewall
zone 2>"$work/warnings"; [[ ! -s $work/warnings && -z $(mesh_refs) ]]
[[ $(uci get "$f.src") = lan && $(uci get "$il.src") = lan ]]

# A separate explicit zone and an anonymous zone with a logical netifd network.
uci del_list firewall.home.device=tailscale0; uci commit firewall
cat >> "$work/config/firewall" <<'UCI'
config zone 'ts'
    option name 'tailscale'
    list device 'tailscale*'
config zone
    option name 'mesh-zt'
    list network 'zt_net'
config zone 'negated'
    option name 'ignored'
    list device '!zt*'
config zone 'disabled'
    option name 'disabled'
    option enabled '0'
    list device 'zt-unzoned'
config forwarding 'steer_ui_mesh_foreign'
    option src 'tailscale'
    option dest 'steer'
    option enabled '0'
UCI
cat > "$work/dump" <<'JSON'
{"interface":[{"interface":"finka","l3_device":"awg0"},
              {"interface":"zt_net","device":"eth1","l3_device":"zt123"},
              {"interface":"unrelated","device":"zt-unzoned","l3_device":"eth2"}]}
JSON
touch "$work/links/zt-unzoned"
zone 2>"$work/warnings"
[[ $(cat "$work/warnings") = *zt-unzoned* && $(cat "$work/warnings") != *tailscale0* ]]
pairs() {
    for ref in $(mesh_refs); do echo "$(uci get "$ref.src") → $(uci get "$ref.dest")"; done | sort
}
[[ $(pairs) = $'mesh-zt → steer\nmesh-zt → steer_if\ntailscale → steer\ntailscale → steer_if' ]]
refs=$(mesh_refs); commits=$(wc -l < "$work/commits")
zone 2>"$work/warnings"; [[ $(mesh_refs) = "$refs" && $(wc -l < "$work/commits") = "$commits" ]]
# Keep only the forwarding whose destination still exists.
: > "$work/netifd"; echo warp.1 > "$work/all"; zone 2>"$work/warnings"
[[ $(pairs) = $'mesh-zt → steer\ntailscale → steer' ]]
# Move the logical network into LAN while the link survives; drop its old forwarding.
uci del_list 'firewall.@zone[-3].network=zt_net'; uci add_list firewall.home.network=zt_net; uci commit firewall
zone 2>"$work/warnings"; [[ $(pairs) = 'tailscale → steer' && $(cat "$work/warnings") != *zt123* ]]
echo '{"dns":{"mesh_clients":"false"}}' > "$work/spec.json"; refused zone
[[ $(pairs) = 'tailscale → steer' ]]
echo '{"dns":{"mesh_clients":false}}' > "$work/spec.json"; zone 2>"$work/warnings"
[[ -z $(mesh_refs) && ! -s $work/warnings && $(uci get firewall.steer_ui_mesh_foreign.enabled) = 0 ]]

# A generated ID collision is atomic and never adopted (even with the right kind).
echo '{"dns":{"mesh_clients":true}}' > "$work/spec.json"
collision=firewall.steer_ui_mesh_steer_7461696c7363616c65
uci set "$collision=forwarding"; uci set "$collision.src=lan"; uci commit firewall
foreign=$(uci show firewall); refused zone; [[ $(uci show firewall) = "$foreign" ]]
uci delete "$collision"; uci commit firewall; zone 2>"$work/warnings"
[[ $(pairs) = 'tailscale → steer' ]]
# Live fw4 chains lag the committed zone: reload until the device is there, refuse if it never is.
cat > "$work/bin/nft" <<'SH'
#!/bin/sh
[ "$*" = 'list chain inet fw4 input' ] || exit 2
cat "$work/live"
SH
chmod +x "$work/bin/nft"; touch "$work/reloads"
printf '\t\tiifname { "warp.1" } jump input_steer\n' > "$work/live"
r0=$(wc -l < "$work/reloads"); zone 2>"$work/warnings"; [[ $(wc -l < "$work/reloads") = "$r0" ]]
: > "$work/live"; refused zone 2>"$work/warnings"
[[ $(wc -l < "$work/reloads") = $((r0+2)) && $(cat "$work/warnings") = *'fw4 reload'* ]]
rm "$work/bin/nft"
# The embedded uninstall body must work after helper, CLI, and netifd are gone.
{ echo 'set -- remove'; cat "$work/helper"; } > "$work/postrm"
rm "$work/helper" "$work/bin/steer" "$work/bin/ubus"
sh "$work/postrm"; sh "$work/postrm"
[[ -z $(mesh_refs) && $(uci get firewall.steer_ui_mesh_foreign.enabled) = 0 ]]
refused uci -q get "$z"; refused uci -q get "$iz"
echo 'firewall: inventory, lock, idempotency, pending edits, reload retry, ownership, mesh and uninstall: OK'
