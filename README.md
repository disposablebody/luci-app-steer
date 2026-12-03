# Steer для LuCI

Бэкенд на ucode предоставляет объект `steer-ui`. [Контракт RPC v2](docs/rpc-v2.md) описывает исходное дерево спеки, точечные патчи, права доступа и восстановление после потери подтверждения ядра. При обнаружении splify2 запись запрещена. Пакет не устанавливает ядро. Для AWG и устройств плагинов он поддерживает собственную [зону fw4](docs/rpc-v2.md#зона-fw4); конфигурацию netifd не меняет.

## Сборка пакета

Linux, Node ≥ 22.12, npm, GNU tar/gzip; при сборке не от root — `fakeroot`. IPK (`all`, OpenWrt 23.05/24.10) собирает штатный OpenWrt `ipkg-build`, APK (`noarch`, 25.12) — `apk mkpkg` из apk-tools v3. Оба формата используют одно дерево файлов. `ipkg-build` один раз загружается в `build/` с проверкой SHA-256. На Linux x86_64 при отсутствии `apk` сборка так же кэширует статическую Alpine-версию; для своей версии задайте `APK=/путь/к/apk`.

```sh
ci/build-package.sh all                 # или ipk / apk; то же: make packages
ci/test-package.sh build/packages/*.ipk build/packages/*.apk
```

С `STEER_UI_DIST` можно передать абсолютный путь к уже собранному `ui/dist`. Пакеты не подписаны, если для APK не передан `APK_SIGN_KEY`. На роутере Node не требуется; Steer устанавливается отдельно. После установки/удаления перечитайте rpcd (`/etc/init.d/rpcd reload`) и очистите кэш меню (`rm -f /tmp/luci-indexcache.*`).

## Тесты

```sh
npm --prefix ui ci && npm --prefix ui test && npm --prefix ui run build
ci/build-ucode.sh /tmp/steer-ui-ucode
UCODE=/tmp/steer-ui-ucode/prefix/bin/ucode UCODE_CHECK_ENTRY=1 ci/test-ucode.sh
node tests/bridge.mjs                         # имена и порядок аргументов LuCI
```

Стендовые проверки: [инструкция QEMU](tests/qemu/README.md), [протокол ubus OpenWrt 24.10.8](docs/qa/rpc-v2-openwrt.json).
