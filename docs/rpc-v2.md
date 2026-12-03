# RPC `steer-ui` v2 — контракт панели luci-app-steer

Объект ubus `steer-ui` (rpcd, ucode). Все ответы — объект с `ok: true|false`. При отказе:
`{ ok: false, code: "<машинный код>", message: "<по-русски, для человека>", detail?: "<текст ядра>" }`.
Никаких произвольных путей и shell-команд из параметров. ACL: `luci-app-steer` read — все методы
чтения; write — `apply`, `warp` с `cmd: "action"`, `plugin_set`, `fetch_lists`.

Модель: панель держит **исходное дерево спеки** (то, что лежит в `/etc/steer/spec.yaml`, через
`steer spec source --json`) и правит его точечно. Неизвестные ключи никогда не теряются: бэкенд
не «пересобирает» спеку, а накладывает патч на текущий файл.

## Чтение

### `state` → состояние для первого экрана
```jsonc
{ "ok": true,
  "mode": "write" | "readonly_splify2" | "readonly_unverified" | "no_core" | "no_source",
  "reasons": ["…по-русски…"],          // почему не write
  "rev": "sha256:…",                    // ревизия исходного файла (хеш байтов)
  "spec": { …исходное дерево… } | null, // null — файла нет (пустая установка) или не читается
  "spec_error": "…",                    // если spec не прочитан
  "core": { "version": "2.3.0", "running": true, "enabled": true },
  "plugins": { "warpbox": "1.4.0", "tgws": "1.0.2", "awg": "…", "vless": "…", … }, // установленные плагины ядра
  "kinds": ["direct","block","interface","awg","group","tunnel","warp","tgws", …] // steer spec-schema: доступные виды выходов
}
```
`mode: write` — только когда splify2 точно не установлен, ядро умеет `spec source`, файл — стандартный
`/etc/steer/spec.yaml`. Если лежит только `spec.json` — `no_source` с причиной (миграцию не делаем).

### `live` → опрос каждые ~3 с (один вызов на весь экран)
```jsonc
{ "ok": true, "at": 1796323416,
  "status": { …`steer status --json` как есть… },   // outputs{name:{up,failed,unavail,reason,…}}, channels[{name,out,bytes,down_bytes,…}]
  "diag": { "warn": 0, "fail": 1 },                   // счётчики из последнего diag (кэш бэкенда ≤ 60 с)
  "hosts": [ { "mac": "aa:…", "ip": "192.168.1.50", "name": "Pixel-7" } ], // DHCP-аренды + /etc/ethers
  "ifaces": [ { "name": "wg0", "up": true, "kind": "wireguard" } ]       // netifd/ip link: для выбора устройства у interface
}
```

### `diag` → `steer diag --json` как есть (`checks[{id,verdict,what,why}]`, `warn`, `fail`).
### `explain` `{ target }` → `{ ok, text, rule?, output?, dns? }` — `steer explain`: target — домен (ASCII/IDN) или IP, валидировать.
### `dns_log` → `steer ctl dns-log` как есть (апстримы: name,url,proto,via,state,ok,fail,last_ms; последние имена).
### `catalog` → каталог списков splify2-lists
```jsonc
{ "ok": true, "version": "2026-12-03_02-07", "base_url": "…",
  "entries": [ { "id":"itdoginfo:youtube", "name":"YouTube", "category":"video", "file":"itdoginfo/youtube.srs",
                 "format":"srs"|"domains"|"prefixes", "url":"https://…", "present": true, "count": 412 } ] }
```
Источник — `lists.json` релиза splify2/splify2-lists (кэш на роутере `/etc/steer/lists/lists.json`, обновляется
`fetch_lists`). `present` — файл лежит в `/etc/steer/lists/<file>`. Категория — поле каталога или
сопоставление бэкенда (video, social, messengers, ai, games, cloud, other).

### `plugin_get` `{ id }` → `{ ok, settings: {…}, schema?: {…} }` — настройки плагина ядра (`steer plugin settings <id>`), для tgws.
### `warp` `{ cmd: "caps"|"status"|"job", args?: {…} }` → проброс `steer ctl warp-caps|warp-status|warp-job` (ветка ядра work/warpbox-zm, docs/warp-owner.md), ответ ядра как есть в поле `reply`.

## Запись

### `apply` `{ rev, patch, files? }`
```jsonc
patch: [
  { "op": "set",    "path": ["rules", 2, "enabled"], "value": false },
  { "op": "del",    "path": ["dns", "upstreams", "cf"] },
  { "op": "insert", "path": ["rules", 0], "value": { …правило… } },   // вставка в массив по индексу
  { "op": "move",   "path": ["rules", 3], "to": 0 }                   // перестановка в массиве
]
files: [                                  // необязательно; пути ТОЛЬКО внутри белого списка каталогов
  { "path": "lists/user/my-sites.lst", "text": "example.com\n…" },   // свой список
  { "path": "lists/itdoginfo/youtube.srs", "url": "https://github.com/…" }, // каталог: докачать, если нет
  { "path": "awg/home.conf", "text": "[Interface]…" },               // импорт AWG/WG
  { "path": "sub/nl", "url": "https://panel/sub/…" }                 // подписка туннеля
]
```
Белый список: `lists/`, `awg/`, `xsteer/`, `sub/` под `/etc/steer`; без `..`, без симлинков наружу; лимиты
(текст ≤ 1 МиБ, скачивание ≤ 8 МиБ, только https, таймаут). Порядок: замок → сверить `rev` с текущим файлом
(не совпал — `{ok:false, code:"conflict", rev:<текущая>}`) → `steer spec source --json` текущего файла →
применить патч (неверный путь/тип — `code:"patch"`) → записать файлы во временные → JSON-текстом во
временный `spec.yaml` рядом → `steer ctl check` (отказ — `code:"check"`, `detail` — текст ядра, ничего не
меняется) → переименовать файлы и спеку атомарно (бэкап прежней `spec.yaml.prev`) → `steer ctl apply`
(отказ — откат к бэкапу и `code:"apply"`) → `{ ok:true, rev:<новая>, warn? }`.
При `mode != write` — `code:"readonly"`.

### `warp` `{ cmd: "action", args }` → `steer ctl warp-action` (только действия из warp-caps).
### `plugin_set` `{ id, settings }` → записать настройки плагина (tgws), применить, `{ok}`.
### `fetch_lists` → обновить `lists.json` и уже используемые файлы каталога; `{ ok, updated, failed[] }`.
### `engine` `{ action: "start"|"stop"|"restart" }` → `/etc/init.d/steer …`; `{ ok, running }`.
