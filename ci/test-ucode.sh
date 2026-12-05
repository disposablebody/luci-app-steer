#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
: "${UCODE:=ucode}"
args=(-L "$repo/root/usr/share/ucode")
if [[ -n ${UCODE_MODULES:-} ]]; then args+=(-L "$UCODE_MODULES"); fi
work=$(mktemp -d); trap 'rm -rf -- "$work"' EXIT
export FAKE_STEER="$repo/tests/ucode/fake-steer" FAKE_CURL="$repo/tests/ucode/fake-curl"
for suite in read apply bootstrap plugins select nodes recheck subs awg; do
    export FIX="$work/$suite"; mkdir -m700 "$FIX"
    if [[ $suite == awg ]]; then
        for cmd in apk opkg curl modprobe init; do ln -s "$repo/tests/ucode/fake-awg" "$FIX/$cmd"; done
        printf '#!/bin/sh\nexec %q ' "$UCODE" > "$FIX/worker"
        printf '%q ' "${args[@]}" "$repo/tests/ucode/awg-worker.uc" >> "$FIX/worker"
        echo '"$@"' >> "$FIX/worker"; chmod +x "$FIX/worker"
    fi
    if [[ $suite == subs ]]; then
        sed -e "s|^tab=.*|tab=$FIX/crontabs/root|" -e "s|^cron=.*|cron=$FIX/cron|" -e "s|^lock=.*|lock=$FIX/cron.lock|" \
            "$repo/root/usr/libexec/steer-ui-sub-cron" > "$FIX/cron-helper"
        printf '#!/bin/sh\ntest "$1" = restart && echo restart >> "$FIX/cron-restarts"\n' > "$FIX/cron"
        chmod +x "$FIX/cron" "$FIX/cron-helper"
    fi
    "$UCODE" "${args[@]}" "$repo/tests/ucode/$suite.uc"
done
if [[ ${UCODE_CHECK_ENTRY:-0} == 1 ]]; then
    tmp="$work/entry"
    "$UCODE" "${args[@]}" -c -o "$tmp" "$repo/root/usr/share/rpcd/ucode/steer-ui.uc"
    "$UCODE" "${args[@]}" -c -o "$tmp" "$repo/root/usr/libexec/steer-ui-awg-install"
    "$UCODE" "${args[@]}" -c -o "$tmp" "$repo/root/usr/libexec/steer-ui-fw-sync"
    "$UCODE" "${args[@]}" -c -o "$tmp" "$repo/root/usr/libexec/steer-ui-sub-refresh"
fi
