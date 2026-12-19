#!/usr/bin/env bash
# Проект Vercel для remote.steerui.click: оболочка PWA статикой (public/r/) и функция-ретранслятор
# WebSocket (api/ws.js). Браузер видит только имя входа, адресов нод в сборке нет.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
out=${1:?каталог вывода}
rm -rf "$out"
mkdir -p "$out/public"
bash "$repo/ci/build-remote-web.sh" "$out/public/r" >/dev/null
cp -r "$repo/remote-vercel/api" "$repo/remote-vercel/package.json" "$repo/remote-vercel/vercel.json" "$out/"
echo "$out"
