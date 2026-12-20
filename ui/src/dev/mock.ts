/* Подставной роутер для превью: контракт docs/rpc-v2.md на данных в памяти. Только для разработки. */
import catalogJson from '../../../assets/catalog/index.json'
import type { Bridge, CoreStatus, Json, PatchOp, RecheckStandalone, RecheckOutput, Spec } from '../rpc'

const spec: Spec = {
  version: 2,
  dns: { mode: 'fakeip', upstream: 'all', upstreams: { cloudflare: { url: 'https://cloudflare-dns.com/dns-query', ips: ['1.1.1.1', '1.0.0.1'], fragment: true }, adguard_doq: { url: 'quic://dns.adguard-dns.com', ips: ['94.140.14.14'] }, my_dot: { url: 'tls://common.dot.dns.yandex.net', out: 'nl' }, all: { servers: ['adguard_doq', 'cloudflare'], mode: 'failover' } }, bootstrap: ['77.88.8.8'] },
  clients: { tv: { mac: ['3c:22:fb:7a:41:9e'] } },
  lists: {
    cat_youtube: { srs: ['lists/itdoginfo/domains/youtube.srs'] }, cat_discord: { srs: ['lists/itdoginfo/domains/discord.srs'] },
    cat_meta: { srs: ['lists/itdoginfo/domains/meta.srs'] }, cat_telegram: { srs: ['lists/itdoginfo/domains/telegram.srs'] },
    cat_anthropic: { srs: ['lists/b4geoip/anthropic.srs'] }, my_sites: { domains_file: ['lists/user/my_sites.lst'] },
  },
  outputs: {
    nl: { kind: 'tunnel', protocol: 'vless', subscription: 'sub/stresskvn', active: 2, by: 'site', tags: ['Быстрый'] },
    wg0: { kind: 'interface', device: 'wg0', tags: ['LTE', 'Мобильный'] },
    home: { kind: 'awg', conf: 'awg/home.conf' },
    warp: { kind: 'warp', count: 3, transport: 'awg', countries: ['NL', 'DE', 'FI'], exclude_countries: ['RU'] },
    telegram: { kind: 'tgws', domain: 'tg.example.net' },
    direct: { kind: 'direct' }, block: { kind: 'block' },
  },
  rules: [
    { name: 'Телевизор в зале', for: ['tv'], to: ['all'], out: 'wg0', scope: 'device' },
    { name: 'Видео и соцсети', to: ['cat_youtube', 'cat_meta', 'cat_discord'], out: 'nl', torrent: 'direct', x_unknown_field: 'сохраняется' },
    { name: 'Telegram', to: ['cat_telegram'], out: 'telegram' },
    { name: 'ИИ-сервисы', to: ['cat_anthropic'], out: 'warp' },
    { name: 'Мои сайты', to: ['my_sites'], out: 'home', enabled: false },
  ],
}
let rev = 1
const plugins: Record<string, string> = { warpbox: '1.6.0', tgws: '2.3.0', vless: '2.3.0', awg: '2.3.0', net1: '1.5.0' }
const fresh = new URLSearchParams(location.search).get('core') === 'absent'
/* ?zm=1 — Steer настроен из ZapretManager: мастер переноса; ?zm=fail — ядро отказало предпросмотру. */
const zmParam = new URLSearchParams(location.search).get('zm')
let zmPending = !!zmParam
let coreInstalled = !fresh
const v25 = new URLSearchParams(location.search).get('core') !== '2.4'
/* ?core=2.7.5 — ядро с удалённым доступом (по умолчанию раздел «Удалённый доступ» просит обновить steer). */
const v275 = new URLSearchParams(location.search).get('core') === '2.7.5'
const v27 = new URLSearchParams(location.search).get('core') === '2.7' || v275
const v26 = new URLSearchParams(location.search).get('core') === '2.6'
const coreVersion = fresh ? '2.4.1' : v275 ? '2.7.5' : v27 ? '2.7.0' : v26 ? '2.6.0' : v25 ? '2.5.0' : '2.3.1'
const azProfiles = (data: unknown) => [{ kind: 'awg' }, ...(String(data).startsWith('vpn://') ?
  [{ kind: 'tunnel', protocol: 'vless' }, { kind: 'tunnel', protocol: 'shadowsocks' }] : [])]
const azPaths = new Map<string, string>()
let france = false
function changePath(a?: Record<string, unknown>) {
  if (a?.choice) france = ['FR', 'paris.example.xst'].includes(String(a.choice))
  return { rev: 'sha256:' + rev, out: a?.out, accepted: true, node: france ? 'paris.example.xst' : 'berlin.example.xst',
    country: france ? 'FR' : 'DE', transport: france ? 'tcp' : 'quic', rtt_us: france ? 43000 : 32400 }
}
const xsPending = new Set<string>()
if (v26 || v27) {
  plugins.xsteer = coreVersion
  plugins.net1 = v27 ? '1.14.0' : '1.12.0'
  spec.outputs!.xs = { kind: 'xsteer', conf: 'xsteer/xs.conf', transport: 'auto' }
}
let coreJob: CoreStatus['job']
let updJob: { id: string; target: 'core' | 'ui'; state: 'running' | 'done' | 'failed'; step: string; message: string } | undefined
const updDone: Record<string, boolean> = {}
let updLast: typeof updJob
let firstApply = fresh
const freshSpec: Spec = { version: 2 }
const rcMode = new URLSearchParams(location.search).get('recheck') ?? 'plugin'
if (rcMode === 'unconnected' || rcMode === 'plugin') plugins.recheck = '0.2.1'
if (rcMode === 'plugin') spec.outputs!.adaptive = { kind: 'recheck', on_fail: 'direct' }
const forgotten = new Set<string>()
function rcOutputs(): Record<string, RecheckOutput> {
  return Object.fromEntries(Object.entries(spec.outputs ?? {}).filter(([,o]) => o.kind === 'recheck').map(([name,o],i) => [name, {
    up: true, ready: true, pid: 2320+i, epoch: 3, interface: typeof o.interface === 'string' ? o.interface : 'eth1', queue: 4300+i*2, watch_queue: 4301+i*2,
    counters: {prefix_packets: 15374, watch_packets: 4820, verdicts: 20194, probes: 18},
    sites: forgotten.has(name) ? [] : [{target:'video.example.net',proto:'TCP',addresses:['192.0.2.10'],recipe:'Разрез',state:'confirmed',until:t0+1800000},{target:'rr1---sn-test.media.example.net',proto:'QUIC',addresses:['192.0.2.11'],recipe:'Ложный QUIC',state:'trial',until:t0+86400,stage:'handshake_only',recipe_id:107,recipe_name:'Ложный QUIC default ×2',saved_probe:{recipe_id:107,recipe_name:'Ложный QUIC default ×2',reason_text:'Нет ресурса для проверки передачи',http_status:0,body_bytes:0}}],
    events: [{at:t0,target:'video.example.net',kind:'confirmed',text:'Обход подтверждён'}], saved_at: forgotten.has(name) ? 0 : t0,
    presets: o['preset-hours'] === 0 ? {phase:'disabled',running:false,sites:null,youtube:null,quic:null} : {phase:'idle',running:false,
      sites:{name:'fake-md5+split',ok:11,total:12,direct:5,dead:1,hosts:18,no_bypass:false,at:Math.floor(t0/1000)-3600},
      cdn:{name:'fake-md5+split',ok:2,total:3,direct:32,dead:1,hosts:36,no_bypass:false,freeze_checked:true,at:Math.floor(t0/1000)-3600},
      youtube:{name:'yv08-hostfake-ts',ok:28,total:30,direct:0,dead:2,hosts:32,no_bypass:false,at:Math.floor(t0/1000)-3600},
      quic:{sites:{name:'direct',ok:0,total:0,direct:17,dead:1,hosts:18,no_bypass:true,at:Math.floor(t0/1000)-3500}, youtube:{name:null,ok:0,total:0,direct:0,dead:32,hosts:32,no_bypass:false,at:Math.floor(t0/1000)-3500}}},
  }]))
}
let pjob = { id: '', plugin: '', verb: '', polls: 0 }
let warpJob = { id: '', polls: 0 }
const hosts = [
  { mac: '3c:22:fb:7a:41:9e', ip: '192.168.1.20', name: 'LG-TV' }, { mac: 'a4:83:e7:11:22:33', ip: '192.168.1.31', name: 'Pixel-8' },
  { mac: 'f0:18:98:aa:bb:cc', ip: '192.168.1.40', name: 'MacBook-Pro' }, { mac: '00:1a:2b:3c:4d:5e', ip: '192.168.1.55', name: 'PS5' },
]
const t0 = Date.now()
const acc: Record<string, number> = {}
/* Монотонный счётчик: база + средняя скорость × время + накопленный шум (не убывает). */
const ctr = (key: string, base: number, perSec: number, k: number) => { acc[key] = (acc[key] ?? 0) + Math.random() * perSec * 2.5; return base + perSec * k + acc[key] }
/* Группы спеки (в том числе сгенерированные панелью для «Куда»): выбранный член, живые, задержки, закрепление. */
const pins: Record<string, string> = {}
const withGroups = (outs: Record<string, any>) => {
  for (const [n, o] of Object.entries(spec.outputs ?? {})) {
    if ((o as any).kind !== 'group') continue
    const members = ((o as any).members ?? []) as string[]
    const alive = members.filter((m) => outs[m]?.up !== false)
    const latency = Object.fromEntries(alive.map((m) => [m, outs[m]?.rtt_ms ?? 20 + (m.length * 7) % 40]))
    const best = [...alive].sort((a, b) => latency[a] - latency[b])[0] ?? null
    const selected = pins[n] && alive.includes(pins[n]) ? pins[n] : best
    outs[n] = { ...(outs[n] ?? {}), up: !!selected, group: { pick: (o as any).pick, members, alive, latency, selected, pinned: pins[n] ?? null } }
  }
  return outs
}
const live = () => {
  const k = (Date.now() - t0) / 1000
  return {
    ok: true, at: Math.floor(Date.now() / 1000),
    status: {
      features: ['output_tags', 'group_tags', 'group_pin', 'exclude', 'node_only_name', 'node_names'],
      outputs: withGroups({ ...Object.fromEntries(Object.entries(rcOutputs()).map(([name,r]) => [name,{kind:'recheck',up:r.up,queue:r.queue,watch_queue:r.watch_queue,exits:[],plugin:{id:'recheck',version:plugins.recheck,state:{pid:r.pid,ready:r.ready,epoch:r.epoch,interface:r.interface}}}])), nl: { up: true, rtt_ms: 38 + Math.round(Math.random() * 9), node: 'nl-ams-3', endpoint: 'ams3.example.net:443', exits: [{ node: 'nl-ams-3', ip: '203.0.113.41', cc: 'NL' }, { node: 'nl-ams-5', ip: '203.0.113.58', cc: 'NL' }] }, wg0: { up: true, rtt_ms: 12, endpoint: '198.51.100.7:51820', exit_ip: '198.51.100.7', exit_cc: 'DE' }, home: v27 ? { up: true, awg: { live: true, impl: 'userspace' } } : { up: false, failed: true, endpoint: 'home.example.org:51820' }, warp: { up: true, rtt_ms: 44, group: { pick: 'latency', selected: 'warp.1' } }, 'warp.1': { up: true, exit_ip: '104.28.40.17', exit_cc: 'NL' }, 'warp.2': { up: true }, telegram: { up: true, rtt_ms: 61 } }),
      channels: [
        { name: 'nl_dom', out: 'nl', bytes: ctr('nu', 4.1e8, 9e5, k), down_bytes: ctr('nd', 6.2e10, 3e7, k), channels: ['Видео и соцсети'] },
        { name: 'wg0_dev', out: 'wg0', bytes: ctr('wu', 2.2e8, 1e5, k), down_bytes: ctr('wd', 3.9e9, 2e6, k), channels: ['Телевизор в зале'] },
        { name: 'tg', out: 'telegram', bytes: ctr('tu', 1.1e7, 2e3, k), down_bytes: ctr('td', 8.3e7, 4e4, k), channels: ['Telegram'] },
        { name: 'warp_dom', out: 'warp', bytes: ctr('au', 3.4e6, 1e3, k), down_bytes: ctr('ad', 2.1e7, 9e3, k), channels: ['ИИ-сервисы'] },
      ],
    },
    diag: { warn: 0, fail: 1 }, hosts, ifaces: [{ name: 'warp.1', up: true, kind: 'wireguard' }, { name: 'warp.2', up: true, kind: 'wireguard' }, { name: 'wg0', up: true, kind: 'wireguard' }, { name: 'eth1', up: true }, { name: 'br-lan', up: true }],
  }
}
const catalog = { ok: true, ...(catalogJson as { version: string; entries: { file: string }[] }), entries: (catalogJson as { entries: { file: string }[] }).entries.map((e, i) => ({ ...e, present: i % 3 !== 0 })) }

function applyPatch(root: Json, ops: PatchOp[]) {
  for (const op of ops) {
    const path = op.path.slice(); const last = path.pop()!
    let cur = root as Record<string | number, Json>
    for (const p of path) cur = cur[p] as Record<string | number, Json>
    if (op.op === 'set') cur[last] = op.value
    else if (op.op === 'del') { if (Array.isArray(cur)) cur.splice(last as number, 1); else delete cur[last] }
    else if (op.op === 'insert') (cur as unknown as Json[]).splice(last as number, 0, op.value)
    else if (op.op === 'move') { const a = (cur as Record<string, Json>)[last] as Json[]; void a; const arr2 = cur as unknown as Json[]; const [x] = arr2.splice(last as number, 1); arr2.splice(op.to, 0, x) }
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const rc: RecheckStandalone = {
  mode: 'standalone',
  installed: true, running: true, enabled: true, version: '0.1.0-r2', wan: 'wan', wan_dev: 'eth1', lan_devs: 'br-lan', interfaces: ['lan','wan','wan6'],
  table: true, conflict: false, strict: false, persist: false, watch_active: true, catalog_priors: false, catalog_label: '', resource_count: 2,
  cache_limit: 0, family_limit: 0, predict_limit: 0, queue: 4350, watch_queue: 4351, queued: 15374, watched: 4820, saved: t0,
  sites: ['video.example.net','media.example.org','chat.example.net','static.example.org'].map((host,i) => ({ host, ips: [`192.0.2.${10+i}`],
    transport: i === 1 ? 'QUIC' : 'TCP', mods: [[0], [4,6], [1], []][i], confirmed: i < 2, until: t0 + 1800000 })),
  events: [{time:'12:05:14',kind:'confirmed',host:'video.example.net',ip:'192.0.2.10'}, {time:'12:05:13',kind:'probe-start',host:'video.example.net',ip:'192.0.2.10'},
    {time:'12:05:12',kind:'direct-failed',host:'video.example.net',ip:'192.0.2.10'}],
}
const rcAbsent = () => rcMode === 'absent'
const rcUnsupported = {ok:false,code:'unsupported',message:'В режиме плагина используйте спеку.'}
const rcMissing = { ok: false, code: 'not_installed', message: 'ReCheck не установлен. Он ставится плагином steer' }
let subEvery = 86400

/* Zapret2: ?z2=absent — не установлен, ?z2=legacy — сборка с одной строкой NFQWS2_OPT, ?z2=run — тест идёт.
 * Тест идёт по шагу на каждый опрос, журнал — строками Zapret Manager. */
const z2Param = new URLSearchParams(location.search).get('z2')
const z2 = {
  game: { variant: null } as { variant: string | null; fake?: string; xtreme?: boolean },
  installed: z2Param !== 'absent', installPolls: -1, started: 0, legacy: z2Param === 'legacy',
  main: [{ name: 'V_circular', source: 'config', on: true }, { name: 'v1', source: 'config', on: false }, { name: 'v2', source: 'config', on: false },
    { name: 'v3', source: 'config', on: false }, { name: 'v4', source: 'catalog', on: false }, { name: 'v5', source: 'catalog', on: false },
    { name: 'v6', source: 'catalog', on: false }, { name: 'v7', source: 'catalog', on: false }, { name: 'v8', source: 'catalog', on: false },
    { name: 'v9', source: 'catalog', on: false }, { name: 'v10', source: 'catalog', on: false }, { name: 'alt11', source: 'catalog', on: false },
    { name: 'MAIN_TLS_v1', source: 'catalog', on: false, missing: 'blob_tls_clienthello_www_4pda_to' }] as { name: string; source: string; on: boolean; missing?: string }[],
  youtube: [{ name: 'youtube', source: 'config', on: true }, ...['Yt', 'Yv01', 'Yv02', 'Yv03', 'Yv04', 'Yv05', 'Yv06', 'Yv07'].map((name) => ({ name, source: 'catalog', on: false }))] as { name: string; source: string; on: boolean }[],
  flowseal: ['general', 'general (ALT)', 'general (ALT2)', 'general (ALT3)', 'general (FAKE TLS AUTO)', 'general (SIMPLE FAKE)'],
  gvideo: [{ id: '1' }, { id: '2' }, { id: '3', why: '--wssize' }, { id: '4' }, { id: '5' }, { id: '6' }] as { id: string; why?: string }[],
  results: {} as Record<string, any>, progress: null as any,
  job: null as null | { key: string; queue: { name: string; source: string; tags?: string; error?: string; detail?: string }[]; urls: string[]; auto?: boolean },
  auto: { time: '04:00', mode: 'v_flowseal', youtube: true, nochange: false, log: [] as any[], last_main: null as any, last_youtube: null as any },
  domains: ['rutracker.org', 'nnmclub.to'], custom_domains: ['my.example.com'], custom: '#мой split\n--payload=tls_client_hello\n--lua-desync=multisplit:pos=1:seqovl=681:seqovl_pattern=blob_stun\n',
}
const Z2_SITES = ['gosuslugi.ru', 'esia.gosuslugi.ru', 'nalog.ru', 'lkfl2.nalog.ru', 'rutube.ru', 'ntc.party', 'instagram.com', 'facebook.com', 'rutracker.org', 'nnmclub.to',
  'rutor.info', 'openwrt.org', 'discord.com', 'x.com', 'forum.ru-board.com', 'play.google.com', 'downloads.openwrt.org', 'githubusercontent.com',
  'US.GH-HPRN', 'PL.AKM-01', 'SE.AKM-01', 'DE.AWS-01', 'US.AWS-01', 'US.CDN77-01']
const Z2_YT = ['youtu.be', 'youtube.com', 'i.ytimg.com', 'i9.ytimg.com', 'yt3.ggpht.com', 'googleapis.com', 'manifest.googlevideo.com', 'rr4---sn-q4flrnsl.googlevideo.com',
  'rr5---sn-n8v7knez.googlevideo.com', 'rr1---sn-gvnuxaxjvh-5gie.googlevideo.com', 'rr2---sn-hgn7ynek.googlevideo.com', 'rr1---sn-xguxaxjvh-gufl.googlevideo.com']
const z2Score: Record<string, number> = { V_circular: 17, v1: 21, v2: 14, v3: 22, v4: 9, v5: 22, v6: 19, v7: 12, v8: 6, v9: 16, v10: 20, alt11: 11, youtube: 9, Yt: 6, Yv01: 11, Yv02: 12, Yv03: 4, Yv04: 10,
  general: 18, 'general (ALT)': 20, 'general (ALT2)': 23, 'general (ALT3)': 15, 'general (FAKE TLS AUTO)': 21, 'general (SIMPLE FAKE)': 8 }
function z2Item(name: string, urls: string[], source: string, ok = z2Score[name] ?? (name.length * 3) % urls.length) {
  ok = Math.min(ok, urls.length)
  const fail = urls.filter((_, i) => (i * 7 + name.length) % urls.length >= ok)
  return { name, source, ok, total: urls.length, fail, why: Object.fromEntries(fail.map((h, i) => [h, i === 0 && fail.length > 2 ? 'ip' : h.includes('.') ? 'dpi' : 'dns'])), cand: {} }
}
/* sort -k1,1 -nr Zapret Manager: при равном числе — строка «имя → ok/tot» целиком в обратном порядке. */
function z2Sort(items: any[]) {
  const line = (x: any) => `${x.name} → ${x.ok}/${x.total}`
  return [...items].sort((a, b) => Number(!!a.error) - Number(!!b.error) || (a.error ? 0 : b.ok - a.ok || (line(a) < line(b) ? 1 : line(a) > line(b) ? -1 : 0)))
}
function z2Start(key: string, extra = '', auto = false) {
  const yt = /^(youtube|custom_yt)/.test(key) || key === 'gvonly', base = key === 'gvonly' ? extra.split(',')[0] : ''
  const ipid = /ipid/.test(extra), gv = /gv(\d+)/.exec(extra)?.[1] ?? null
  const rkey = /^(youtube|custom_yt)$/.test(key) ? key + (ipid ? '_ipid' : '') + (gv ? `_gv${gv}` : '') : key
  const urls = key === 'gvonly' && base === 'none' ? Z2_YT.filter((h) => h.endsWith('googlevideo.com')) : yt ? Z2_YT
    : key === 'domain' ? z2.domains : key === 'custom_dom' ? z2.custom_domains : Z2_SITES
  const tags = [gv ? `#gVideo${gv}` : '', ipid ? 'ip_id=zero' : ''].filter(Boolean)
  const own = z2.custom.split('\n').filter((l) => l.startsWith('#')).map((l) => ({ name: l.slice(1).trim(), source: 'custom' }))
  const mains = z2.main.map((m) => ({ name: m.name, source: m.source, ...(m.missing ? { error: 'blob', detail: m.missing } : {}) }))
  const fls = z2.flowseal.map((name) => ({ name, source: 'flowseal' }))
  const queue = key === 'current' ? [{ name: 'Заблокированные сайты', source: 'probe' }, { name: 'YouTube', source: 'probe' }]
    : key.startsWith('custom') ? own
    : key === 'flowseal' ? fls : key === 'v_flowseal' || key === 'domain' ? [...fls, ...mains]
    : key === 'gvonly' ? [...(base === 'none' ? [] : [{ name: 'без gVideo', source: 'config' }]), ...z2.gvideo.filter((g) => !g.why).map((g) => ({ name: `gVideo${g.id}`, source: 'gvideo', ...(base !== 'none' ? { tags: `#gVideo${g.id} · #${base}` } : {}) }))]
    : yt ? z2.youtube.map((m) => ({ name: m.name, source: m.source, ...(tags.length ? { tags: [...tags, '#' + m.name].join(' · ') } : {}) }))
    : mains
  z2.job = { key: rkey, queue, urls, auto }
  const ctrl = Math.round(urls.length * 0.25)
  z2.results[rkey] = { key: rkey, mode: key, extra: { ipid, gv, base: base || null }, at: Math.floor(Date.now() / 1000), urls: urls.length, names: urls, done: false, stopped: false, notes: [],
    control: key === 'current' ? null : { ok: ctrl, total: urls.length, fail: urls.slice(ctrl), why: Object.fromEntries(urls.slice(ctrl).map((h) => [h, 'dpi'])) },
    items: [], current: (yt ? z2.youtube : z2.main).filter((m) => m.on).map((m) => m.name) }
  z2.progress = { running: true, kind: auto ? 'auto' : 'test', state: 'running', key: rkey, phase: 'control', n: 0, total: queue.length, name: '', started: Date.now() / 1000,
    log: [...(auto ? ['==> Автоподбор: v + Flowseal, затем YouTube'] : []), '==> Собираем список сайтов', '==> Собираем стратегии', `==> Стратегий: ${queue.length}, адресов: ${urls.length}`,
      ...(yt && key !== 'gvonly' ? [tags.length ? `==> Дополнения к каждой стратегии:${ipid ? ' маскировка подменных пакетов (ip_id=zero)' : ''}${gv ? ` отдельный обход googlevideo.com (gVideo${gv})` : ''}` : '==> Стратегии проверяются как есть, без дополнений'] : []),
      '==> Контрольный тест: без обхода', `   результат: ${ctrl} из ${urls.length}`] }
}
function z2Step() {
  if (z2.installPolls >= 0) {
    z2.installPolls++
    const steps = ['Ищем последний выпуск zapret2 на GitHub (alex0310/zapret2-openwrt)…', 'Скачиваем zapret2-openwrt-1.0.9-r1-x86_64-25.12.6-apk.zip…', 'Установка пакета zapret2…', 'Включаем и запускаем zapret2…']
    if (z2.installPolls < steps.length) { z2.progress = { running: true, kind: 'install', started: z2.started, state: 'running', phase: 'install', log: steps.slice(0, z2.installPolls + 1) }; return }
    z2.installPolls = -1; z2.installed = true
    z2.progress = { running: false, kind: 'install', started: z2.started, state: 'done', message: 'zapret2 v1.0.9-r1 установлен.', log: [...steps, '==> zapret2 v1.0.9-r1 установлен.'] }
    return
  }
  const j = z2.job; if (!j) return
  const r = z2.results[j.key], q = j.queue[r.items.length]
  if (q && !z2.progress.stop) {
    const it = q.error ? { name: q.name, source: q.source, ok: 0, total: j.urls.length, fail: [], error: q.error, detail: q.detail }
      : { ...z2Item(q.name, j.urls, q.source), ...(q.tags ? { tags: q.tags } : {}), ...(q.source === 'probe' ? { probe: true, names: j.urls } : {}) }
    r.items = q.source === 'probe' ? [...r.items, it] : z2Sort([...r.items, it])
    const n = r.items.length
    z2.progress = { ...z2.progress, phase: 'strategy', n, name: q.name, log: [...z2.progress.log, `==> [${n}/${j.queue.length}] ${q.name}`, ...(q.tags ? [`   в стратегии: ${q.tags}`] : []),
      it.error ? `   пропущена: нет блоба ${q.detail}` : `   результат: ${it.ok} из ${it.total}`].slice(-60) }
    return
  }
  r.done = true; r.stopped = !!z2.progress.stop
  const best = r.items.find((x: any) => !x.error && !x.probe)
  z2.progress = { ...z2.progress, running: false, state: 'done', phase: 'done', log: [...z2.progress.log, r.stopped ? '==> Тест остановлен' : '==> Тест завершён',
    ...(best ? [`==> Лучшая: ${best.name} → ${best.ok}/${best.total}`] : []), '==> Готово: тестовый обход убран, zapret2 не трогали'] }
  if (j.auto && best) {
    const g = r.mode === 'youtube' ? 'youtube' : 'main'
    const cur = r.current.join(' + '), curOk = z2Score[r.current[0]] ?? 0, e = { at: Math.floor(Date.now() / 1000), kind: g, mode: r.mode, best: best.name, best_ok: best.ok, total: best.total, cur, cur_ok: curOk, ctrl_ok: r.control.ok, result: best.ok - curOk >= 2 ? 'applied' : 'close' }
    if (e.result === 'applied') for (const m of (z2 as any)[g]) m.on = m.name === best.name
    z2.auto.log = [...z2.auto.log, e].slice(-10); (z2.auto as any)['last_' + g] = e
  }
  z2.job = null
}
function z2Summary(r: any) {
  const best = r.items.find((x: any) => !x.error && !x.probe)
  return { at: r.at, done: r.done, stopped: r.stopped, count: r.items.length, control: r.control && { ok: r.control.ok, total: r.control.total }, best: best ? { name: best.name, ok: best.ok, total: best.total } : null }
}
{
  // Прошлые тесты: «v + Flowseal» и YouTube с маскировкой и gVideo2 — чтобы было что открыть.
  z2Start('youtube', 'ipid,gv2'); while (z2.job) z2Step()
  z2Start('v_flowseal'); while (z2.job) z2Step(); z2.results.v_flowseal.at -= 3 * 3600; z2.results.youtube_ipid_gv2.at -= 5 * 3600; z2.progress = null
  if (z2Param === 'run') { z2Start('v_flowseal'); for (let i = 0; i < 9; i++) z2Step() }
  const t = Math.floor(Date.now() / 1000)
  z2.auto.log = [{ at: t - 2 * 86400, kind: 'main', mode: 'v_flowseal', best: 'v1', best_ok: 21, total: 24, cur: 'v10', cur_ok: 20, ctrl_ok: 6, result: 'close' },
    { at: t - 86400, kind: 'main', mode: 'v_flowseal', best: 'V_circular', best_ok: 22, total: 24, cur: 'v10', cur_ok: 17, ctrl_ok: 6, result: 'applied' },
    { at: t - 86400 + 600, kind: 'youtube', mode: 'youtube', best: 'Yv02', best_ok: 12, total: 12, cur: 'youtube', cur_ok: 12, ctrl_ok: 2, result: 'kept' }]
  z2.auto.last_main = z2.auto.log[1]; z2.auto.last_youtube = z2.auto.log[2]
}

/* Удалённый доступ: ?remote=off|empty|qr|request|devices — экраны раздела по шагам. */
const remoteStage = new URLSearchParams(location.search).get('remote') ?? 'devices'
const rnow = Math.floor(Date.now() / 1000)
const remote = {
  enabled: remoteStage !== 'off', label: 'Дом', host: 'remote.steerui.click', profile: '/etc/steer/xsteer/xs.conf', profiles: ['/etc/steer/xsteer/xs.conf'], fingerprint: 'q3V9xLm2',
  link: remoteStage === 'off' ? { state: 'disabled', since: 0, error: '' } : { state: 'up', since: rnow - 7200, error: '' },
  devices: remoteStage === 'devices' ? [
    { id: 'a1', name: 'iPhone Пети', role: 'full', created: rnow - 86400 * 3, expires: rnow + 86400 * 27, expired: false, online: { since: rnow - 420, last: rnow - 2 } },
    { id: 'b2', name: 'Pixel 8', role: 'view', created: rnow - 86400 * 40, expires: rnow + 86400 * 325, expired: false, online: null },
  ] : [] as unknown[],
  pairings: remoteStage === 'request' ? [{ id: 'p1', expires: rnow + 540, pending: { sas: '445866', at: rnow - 5, name: 'iPhone Пети' } }]
    : remoteStage === 'qr' ? [{ id: 'p1', expires: rnow + 590, pending: null }] : [] as unknown[],
}
const remoteToken = 'Wl8kR2pQ7xN4vB1sT9yH3g'
const remoteSecret = 'AWSxAMw1hhBNYZp2u1-PV5dXq9H8bA4vXcQ1lZK0yGmP0t9oEaWx3vNcLkJ7pS2rU6eT4iO9yQ3wF8hD5gK1bZ0'

let afMinutes = 15
const hnow = Math.floor(Date.now() / 1000)
export const bridge: Bridge = {
  core_status: async () => ({ ok: true, installed: coreInstalled, ...(coreInstalled ? {version: coreVersion} : {}), arch: 'x86_64', mgr: 'apk', latest: '2.4.1', ...(coreJob ? {job: {...coreJob}} : {}) }),
  update_status: async () => ({ ok: true, core: { installed: coreInstalled, version: coreVersion, latest: '2.4.2', available: coreInstalled && !updDone.core },
    ui: { version: '0.1.0-r26', latest: '0.1.0-r27', available: !updDone.ui }, job: updJob ? { ...updJob } : null }),
  update_run: async (a) => {
    const target: 'core' | 'ui' = a?.target === 'ui' ? 'ui' : 'core'
    const job = { id: 'upd-' + Date.now(), target, state: 'running' as const, step: 'download', message: 'Скачиваю пакет…' }
    updJob = job
    void (async () => {
      await wait(900); Object.assign(job, { step: 'install', message: 'Устанавливаю…' })
      if (target === 'core') { await wait(900); Object.assign(job, { step: 'plugins', message: 'Обновляю плагины ядра…' }) }
      await wait(900); Object.assign(job, { state: 'done', message: 'Готово' }); updDone[target] = true; updJob = undefined
    })()
    return { ok: true, job: job.id }
  },
  core_install: async () => {
    if (coreInstalled) return { ok:false, code:'installed', message:'Ядро steer уже установлено.' }
    if (!coreJob) {
      const job: NonNullable<CoreStatus['job']> = {id:'core-1', state:'running', phase:'download', message:'Скачивание steer-core…'}
      coreJob = job
      void (async () => {
        await wait(800); Object.assign(job, {phase:'install', message:'Установка steer-core…'})
        await wait(800); Object.assign(job, {phase:'start', message:'Включение автозапуска steer…'})
        await wait(800); Object.assign(job, {state:'done', phase:'done', message:'Ядро steer установлено.'}); coreInstalled = true
      })()
    }
    return { ok:true, job:coreJob.id }
  },
  awg_status: async () => ({ ok: true, loaded: true, available: true, installed: { kmod: true, tools: true, luci: true }, board: { version: '25.12.6', arch: 'x86_64', target: 'x86/64' }, url_host: 'github.com' }),
  awg_install: async () => ({ ok: true, unchanged: true }),
  warp_zm_status: async () => ({ ok: true, keys: 2, job: null, tunnels: [
    { n: 1, device: 'suwarp1', endpoint: '188.114.97.1:4500', colo: 'AMS', up: true, handshake_age_s: 12, rx_bytes: 48234112, tx_bytes: 3120443 },
    { n: 2, device: 'suwarp2', endpoint: '162.159.192.7:2408', colo: 'FRA', up: true, handshake_age_s: 41, rx_bytes: 9123000, tx_bytes: 802311 },
  ], autofix: { minutes: afMinutes, log: [
    { at: Math.floor(Date.now() / 1000) - 7200, text: 'suwarp2: нет ответа 3 проверки подряд — новый адрес 162.159.192.7:2408' },
    { at: Math.floor(Date.now() / 1000) - 600, text: 'suwarp2: снова работает' },
  ] } }),
  spec_history: async () => ({ ok: true, items: [
    { id: `${hnow - 3600}-0`, at: hnow - 3600, outputs: 3, rules: 5 },
    { id: `${hnow - 86400}-0`, at: hnow - 86400, outputs: 2, rules: 4 },
    { id: `${hnow - 86400 * 3}-0`, at: hnow - 86400 * 3, outputs: 2, rules: 2 },
  ] }),
  spec_history_get: async () => ({ ok: true, spec: structuredClone(spec) }),
  warp_zm: async (a) => { if (a?.cmd === 'autofix') { afMinutes = Number(a.minutes) || 0; return { ok: true } } return { ok: true, job: '00000000-0000-4000-8000-00000000zm01' } },
  write_access: async () => ({ access: true }),
  remote_status: async () => ({ ok: true, ...remote }),
  remote_journal: async () => ({ ok: true, rows: remoteStage === 'devices' ? [
    { t: rnow - 86400 * 3, ev: 'pair_wait', dev: '', name: '', m: '', ok: null, note: 'iPhone Пети' },
    { t: rnow - 86400 * 3 + 20, ev: 'paired', dev: 'a1', name: 'iPhone Пети', m: '', ok: null, note: 'full' },
    { t: rnow - 600, ev: 'link_up', dev: '', name: '', m: '', ok: null, note: 'quic' },
    { t: rnow - 420, ev: 'connect', dev: 'a1', name: 'iPhone Пети', m: '', ok: null, note: 'full' },
    { t: rnow - 400, ev: 'call', dev: 'a1', name: 'iPhone Пети', m: 'steer-ui.state', ok: true, note: '' },
    { t: rnow - 380, ev: 'call', dev: 'a1', name: 'iPhone Пети', m: 'steer-ui.apply', ok: true, note: '' },
  ] : [] }),
  remote_set: async (a) => { Object.assign(remote, a); if (a?.enabled === false) remote.link = { state: 'disabled', since: 0, error: '' }; return { ok: true, ...remote } },
  remote_pair: async () => ({ ok: true, id: 'p1', token: remoteToken, expires: rnow + 590, url: `https://remote.steerui.click/${remoteToken}#${remoteSecret}` }),
  remote_confirm: async () => ({ ok: true, device: { id: 'a1', name: 'iPhone Пети', role: 'full', expires: rnow + 86400 * 30 } }),
  remote_cancel: async () => ({ ok: true }),
  remote_revoke: async () => ({ ok: true }),
  zapret2_status: async () => {
    z2Step()
    const results: Record<string, any> = {}
    for (const [k, r] of Object.entries(z2.results)) results[k] = z2Summary(r)
    return { ok: true, installed: z2.installed, zapret1: false, busy: !!z2.progress?.running, format: !z2.installed ? 'none' : z2.legacy ? 'legacy' : 'sections',
      version: z2.installed ? '1.0.9-r1' : null, service: true, groups: z2.installed ? { main: z2.main, youtube: z2.youtube } : { main: [], youtube: [] }, catalog: 31,
      tester: { nfqws: z2.installed, nft: true }, gvideo: z2.gvideo, gvideo_on: false, game: { ...z2.game, fakes: ['stun.bin', 'stun2.bin', 'quic_initial_4pda_to.bin', 'quic_initial_tencent_com.bin', 'tls_clienthello_sochi_park.bin', 'quic_initial_www_google_com.bin', 'quic_initial_steamcommunity_com.bin', 'quic_initial_5ka_ru.bin', 'quic_initial_rutube_ru.bin'], missing: ['stun2.bin', 'quic_initial_4pda_to.bin', 'quic_initial_tencent_com.bin', 'tls_clienthello_sochi_park.bin', 'quic_initial_steamcommunity_com.bin', 'quic_initial_5ka_ru.bin', 'quic_initial_rutube_ru.bin'], foreign: z2.game.variant ? [] : ['games_udp'] },
      progress: z2.progress, results, auto: z2.auto, domains: z2.domains, custom_domains: z2.custom_domains, custom: z2.custom }
  },
  zapret2_results: async (a) => ({ ok: true, results: z2.results[String(a?.key)] ?? null }),
  zapret2_test: async (a) => {
    if (z2.progress?.running) return { ok: false, code: 'busy', message: 'Тест или установка zapret2 уже идёт.' }
    if (Array.isArray(a?.domains)) { const d = (a!.domains as string[]).slice(0, 30); if (a?.mode === 'custom_dom') z2.custom_domains = d; else z2.domains = d }
    if (typeof a?.custom === 'string') { if (!/^\s*#/.test(a.custom)) return { ok: false, code: 'invalid_args', message: 'Каждая стратегия начинается со строки «#имя».' }; z2.custom = a.custom }
    z2Start(String(a?.mode), typeof a?.extra === 'string' ? a.extra : ''); return { ok: true }
  },
  zapret2_stop: async () => { if (z2.progress) z2.progress.stop = true; return { ok: true } },
  zapret2_apply: async (a) => {
    await wait(700)
    const r = z2.results[String(a?.key)], g = (r ? (/^(youtube|custom_yt|gvonly)/.test(r.key) ? 'youtube' : 'main') : a?.group) as 'main' | 'youtube'
    const list = (z2 as any)[g] as { name: string; on: boolean; source: string }[]
    if (!list.some((m) => m.name === a?.name)) list.push({ name: String(a?.name), source: 'config', on: false })
    for (const m of list) { m.on = m.name === a?.name; if (m.on) m.source = 'config' }
    return { ok: true }
  },
  zapret2_auto: async (a) => {
    if (a?.run) { z2Start(z2.auto.mode, '', true); return { ok: true } }
    Object.assign(z2.auto, { time: a?.time, mode: a?.mode, youtube: a?.youtube, nochange: a?.nochange }); return { ok: true }
  },
  zapret2_install: async () => { z2.installPolls = 0; z2.started = Math.floor(Date.now() / 1000); z2.progress = { running: true, kind: 'install', started: z2.started, state: 'running', log: ['Ищем последний выпуск zapret2…'] }; return { ok: true } },
  zapret2_discord: async (a) => { (z2 as Record<string, unknown>).discord = !!a?.on; return { ok: true, discord: !!a?.on } },
  zapret2_game: async (a) => { z2.game = a?.variant === 'off' ? { variant: null } : { variant: String(a?.variant), fake: String(a?.fake || 'stun.bin'), xtreme: !!a?.xtreme }; return { ok: true } },
  zapret2_clear: async (a) => { if (a?.key) delete z2.results[String(a.key)]; else { z2.results = {}; z2.auto.log = []; z2.auto.last_main = null; z2.auto.last_youtube = null }; return { ok: true } },

  recheck_status: async () => rcAbsent() ? rcMissing : plugins.recheck ? { ok:true, mode:'plugin', outputs:rcOutputs() } : { ok: true, ...rc, queued: rc.queued += rc.running ? 7 : 0, watched: rc.watched += rc.running ? 2 : 0 },
  recheck_set: async (a = {}) => {
    if (rcAbsent()) return rcMissing
    if (plugins.recheck) return rcUnsupported
    const { resources, ...patch } = a
    if (Array.isArray(resources)) rc.resource_count = resources.length
    Object.assign(rc, patch); rc.table = rc.running = rc.enabled
    return { ok: true }
  },
  recheck_forget: async (a) => {
    if (rcAbsent()) return rcMissing
    if (plugins.recheck && typeof a?.output === 'string' && spec.outputs?.[a.output]?.kind === 'recheck') forgotten.add(a.output)
    else if (!plugins.recheck && !a?.output) { rc.sites = []; rc.saved = 0 }
    else return {ok:false,code:'invalid_args'}
    return {ok:true}
  },
  recheck_catalog: async (a) => rcAbsent() ? rcMissing : plugins.recheck ? rcUnsupported : { ok: true, scope: a?.scope, provider_hint: a?.label === 'Демо',
    families: a?.scope === 'UDP' ? ['quic-fake'] : ['split', 'disorder'], first_base_recipe: 1, first_base_source: a?.label === 'Демо' ? 'provider' : 'global', revision: 'd2bdf67fec93b57bd726c77da4d6bb64c654ffca' },
  state: async () => zmPending ? { ok: true, mode: 'migrate_zm', reasons: [], rev: null, spec: null, core: { version: '2.4.8', running: true, enabled: true }, plugins: {}, plugins_available: [], kinds: [] } : fresh ? {
    ok:true, mode:coreInstalled ? 'write' : 'no_core', reasons:coreInstalled ? [] : ['Клиент Steer не установлен.'],
    rev:coreInstalled ? (firstApply ? 'absent' : `sha256:${rev}`) : null, spec:coreInstalled ? structuredClone(freshSpec) : null,
    core:{ version:coreInstalled ? coreVersion : null, running:coreInstalled && !firstApply, enabled:coreInstalled }, plugins:{}, plugins_available:[], kinds:coreInstalled ? ['direct','block','interface','group'] : [],
  } : ({ ok: true, mode: 'write', reasons: [], rev: `sha256:${rev}`, spec: JSON.parse(JSON.stringify(spec)), core: { version: coreVersion, running: true, enabled: true },
    plugins: { ...plugins },
    plugins_available: ['vless', 'warpbox', 'tgws', 'awg', 'hysteria2', 'proxy', 'xsteer', 'obfs', 'net1'].map((id) => ({ id, version: '2.3.0', source: id === 'tgws' ? 'repo' : 'seed', needs_network: id === 'awg' || id === 'tgws', installed: id in plugins })), kinds: [...(plugins.recheck ? ['recheck'] : []), 'direct', 'block', 'interface', 'awg', 'group', 'tunnel', 'warp', 'tgws', 'xsteer'] }),
  live: async () => fresh && firstApply ? {ok:false, code:'status', message:'Служба steer не запущена.'} : live(),
  catalog: async () => catalog,
  diag: async () => ({ ok: true, warn: 1, fail: 1, checks: [
    { id: 'output', verdict: 'fail', what: 'выход home: awg0 не отвечает, трафик канала остановлен', why: 'выход вернётся сам, как только устройство ответит; проверьте туннель и его сервер' },
    { id: 'doh', verdict: 'note', what: 'клиент может обходить DNS роутера', why: 'браузер с DNS-over-HTTPS резолвит сам: выключите DoH в браузере или пользуйтесь адресными списками' },
    ...['правила ядра steer в ядре Linux', 'скачанное считается', 'трафик забирается с br-lan', 'запросы DNS заворачиваются на ядро steer', 'резолвер доменных каналов работает', 'IPv6 наружу работает'].map((what, i) => ({ id: 'ok' + i, verdict: 'ok', what, why: '' })),
  ] }),
  explain: async (a) => { await wait(300); return { ok: true, text: `${String(a?.target)} → правило «Видео и соцсети» → nl (VLESS)\nDNS: all (adg)` } },
  dns_log: async () => ({ ok: true, upstreams: [{ name: 'adguard_doq', url: 'quic://dns.adguard-dns.com', proto: 'doq', state: 'ready', ok: 1840, fail: 2, last_ms: 23 }, { name: 'cloudflare', url: 'https://cloudflare-dns.com/dns-query', proto: 'doh', state: 'idle', ok: 112, fail: 0, last_ms: 31 }] }),
  plugin_get: async () => ({ ok: true, settings: { domains: ['tg2.example.net', 'tg3.example.org'], warp: ['warp.1'] } }),
  plugin_set: async () => ({ ok: true }),
  warp: async (a) => {
    const cmd = a?.cmd
    if (cmd === 'caps') return { ok: true, reply: { actions: ['scan', 'apply_candidate', 'unpin', 'repick', 'restart', 'rotate', 'repair_reset'], transports: ['awg', 'masque'], repair_modes: ['legacy', 'off', 'scheduled'], ...(v25 ? { registration_policy: { builtin_bootstrap: true, fallback: 'local_key_only' }, bootstrap_profile: 'builtin' } : {}) } }
    if (cmd === 'action') { warpJob = { id: String((a?.args as Record<string, unknown>)?.request_id), polls: 0 }; return { ok: true, reply: { state: 'queued' } } }
    if (cmd === 'key') { const n = Number(((a?.args as Record<string, unknown>)?.member as number) ?? 1); return { ok: true, reply: { text: `Туннель ${n}: ключ записан (santa-atmo.ru, адрес 172.16.0.${n + 1})`, api: 'santa-atmo.ru', v4: `172.16.0.${n + 1}` } } }
    if (cmd === 'trace') return { ok: true, reply: { logread: true, helper: { up: true, pid: 2154, why: null, alive: ['warp.1', 'warp.2'] }, plugin: { state: 'enabled', why: null, version: '2.7.7' }, log: [
      { at: '19.12 09:19:18', level: 'info', text: 'warp.3: регистрация через edge-client-api.vercel.app — ключ получен' },
      { at: '19.12 09:19:20', level: 'warn', text: 'разведка по одной, точка 188.114.97.192:2408 — молчит' },
      { at: '19.12 09:19:20', level: 'warn', text: '188.114.97.192:2408 — рукопожатия нет' },
      { at: '19.12 09:19:21', level: 'info', text: 'круг 1, колония/страна колонии/seen: HEL/FI/RU=2 DME/RU/RU=17 HKG/HK/RU=3; фильтр стран: 17' },
      { at: '19.12 09:23:17', level: 'warn', text: 'latency: группа warp, член warp.1: замер http://cp.cloudflare.com/generate_204 не удался — ответ 403 вместо 204/200' },
      { at: '19.12 09:43:17', level: 'info', text: 'supervise: warp warp запущен (pid 21549)' },
      { at: '19.12 09:43:18', level: 'info', text: 'warp.1: работает (162.159.192.143, колония HEL)' }] } }
    if (cmd === 'job') { warpJob.polls++; return { ok: true, reply: { state: warpJob.polls < 2 ? 'running' : 'done', results: [] } } }
    const n = Number((spec.outputs as Record<string, Record<string, unknown>>).warp?.count ?? 1)
    const geo = [['NL', 'AMS', '162.159.192.7', 2408, 41], ['DE', 'FRA', '188.114.97.3', 4500, 48], ['FI', 'HEL', '162.159.195.12', 500, 57], ['SE', 'ARN', '188.114.98.9', 1701, 63]]
    const now = Math.floor(Date.now() / 1000)
    return { ok: true, reply: { config_rev: 'r' + rev, phase: 'ready', in_use: true, pick: 'latency', selected: 1, active_job: null,
      ...(v25 ? { repair: { mode: 'legacy', max_attempts: 4, members: [{ member: 3, state: 'waiting', attempts: 2, stage: 3, reason: 'handshake_stale', last_result: 'failed', next_attempt_at: now + 720, daily_retry_at: null }] } } : {}),
      members: Array.from({ length: n }, (_, i) => { const g = geo[i % geo.length]; return { member: i + 1, out: `warp.${i + 1}`, device: `warp.${i + 1}`, impl: 'wireguard', health: i === 2 ? 'unhealthy' : 'healthy', reason: i === 2 ? 'handshake_stale' : v25 && i === 1 ? 'ru_colo_fallback' : null, reason_message: v25 && i === 1 ? 'Работает через Россию' : undefined, registration: v25 && i === 0 ? { via: 'bootstrap', api: 'api.cloudflareclient.com', verified: true } : undefined, endpoint: { ip: g[2], port: g[3] }, pin: i === 1 ? { ip: g[2], port: g[3] } : null, geo: { colo: g[1], colo_country: g[0], seen_country: g[0], ip: `104.28.${40 + i}.${17 + i * 3}` }, metrics: { handshake_age_s: i === 2 ? null : 30, rtt_ms: i === 2 ? null : (g[4] as number) + Math.round(Math.random() * 6), rx_bytes: '51688', tx_bytes: '22596' }, capabilities: ['repick', 'restart', 'rotate', 'repair_reset', 'unpin'] } }) } }
  },
  dns_map: async a => {
    const rows = [
      { name: 'video.example', ip: '192.0.2.7', family: 4, source: 'real-ip', ttl: 170, backend: null, channel: 'Видео', out: 'home' },
      { name: 'cdn.example', ip: 'fdfe:dcba:9876::1', family: 6, source: 'fake-ip', ttl: null, backend: '2001:db8::1', channel: 'Видео', out: 'nl' },
    ]
    return { schema: 1, running: true, next: null, entries: rows.filter(r => (!a?.name || a.name === r.name) &&
      (!a?.ip || a.ip === r.ip || a.ip === r.backend) && (!a?.channel || a.channel === r.channel)) }
  },
  amnezia_preview: async a => ({ outputs: azProfiles(a?.data) }),
  amnezia_import: async a => ({ outputs: azProfiles(a?.data).map((o, i) => {
    const path = o.kind === 'awg' ? 'awg/preview.conf' : 'sub/preview-' + i + '.sub'
    azPaths.set((a?.drafts as string[])[i], path)
    return o.kind === 'awg' ? { ...o, conf: path } : { ...o, subscription: path }
  }) }),
  amnezia_cleanup: async a => { for (const id of a?.drafts as string[]) azPaths.delete(id); return { ok: true } },
  awg_options: async a => ({ editable: true, path: azPaths.get(String(a?.draft)) ?? spec.outputs![String(a?.out)]?.conf,
    rev: 'sha256:example', sections: [{ Jc: '3', Jmin: '20', Jmax: '40', H1: '100-199' }, { PersistentKeepalive: '25' }] }),
  xsteer_pending: async () => ({ outputs: [...xsPending] }),
  xsteer_cleanup: async () => ({ ok: true }),
  xsteer_sub_import: async a => ({ pending: false, protocol: 2, conf: 'xsteer/' + a!.out + '.conf', title: 'Стенд', tail: String(a!.url).slice(-4) }),
  xsteer_sub_status: async a => a!.out !== 'xs' ? { none: true } : ({ tail: 'WXYZ', checked: Math.floor(Date.now() / 1000) - 300, profile: true,
    title: 'Стенд · Максим', status: 'active', reason: '', expire: 1798761600,
    traffic: { used: 12_400_000_000, limit: 50_000_000_000, reset: 'month', reset_at: 1767225600 }, speed: { down_mbps: 100, up_mbps: 100 },
    devices: { used: 2, limit: 3 }, enrolled: true, support: 'https://t.me/ssplify', update_hours: 12, min_steer: '2.7.0', outdated: false,
    nodes: [{ name: 'Нидерланды · Амстердам', country: 'NL', city: 'Амстердам', role: 'exit' }, { name: 'Финляндия · Хельсинки', country: 'FI', city: 'Хельсинки', role: 'exit' }],
    services: [{ id: 'discord', name: 'Discord', lists: ['svc_itdoginfo_discord', 'itdoginfo:discord'] }, { id: 'youtube', name: 'YouTube', lists: ['itdoginfo:youtube'] }] }),
  xsteer_sub_reenroll: async () => ({ rev: 'sha256:' + ++rev }),
  xsteer_rebuild: async a => v27 ? changePath(a) : ({ rev: 'sha256:' + ++rev }),
  xsteer_import: async a => {
    const out = String(a?.out), v2 = String(a?.data).startsWith('xs2://2/')
    if (v2) xsPending.add(out)
    return v2 ? { pending: true } : { pending: false, protocol: 1, conf: 'xsteer/' + out + '.conf' }
  },
  xsteer_enroll: async a => {
    xsPending.delete(String(a?.out))
    return { pending: false, protocol: 2, conf: 'xsteer/' + a?.out + '.conf' }
  },
  xsteer_status: async a => {
    const o = spec.outputs![String(a?.out)]
    if (v27) return { protocol: 2, up: true, ...changePath(a), active_transport: changePath(a).transport,
      active_node: changePath(a).node, resets: 1, last_down_code: 3, dropped: 2, drops: { queue: 2, tun: 0 } }
    return o?.transport ? { protocol: 2, up: true, transport: 'auto', active_transport: 'quic', token_label: 'Дом',
      node: ['FR', 'paris.example.xst'].includes(String(o.node)) ? 'paris.example.xst' : 'berlin.example.xst',
      device_until: 1893456000, rate_kbps: 21800, rtt_us: 32400 } : { protocol: 1, up: true }
  },
  xsteer_nodes: async a => {
    const fr = ['FR', 'paris.example.xst'].includes(String(spec.outputs![String(a?.out)]?.node))
    return { nodes: [
      { name: 'berlin.example.xst', country: 'DE', display: 'Берлин', transports: ['tcp', 'quic'], selected: !fr, load: 44, rtt_us: 32000 },
      { name: 'paris.example.xst', country: 'FR', display: 'Париж', transports: ['tcp'], selected: fr, load: 20, rtt_us: 43000 },
    ] }
  },
  xsteer_select: async a => {
    if (v27) return changePath(a)
    const o = spec.outputs![String(a?.out)]
    if (a?.choice === 'auto') { delete o.node; delete o.fixed_endpoint }
    else { o.node = String(a?.choice); o.fixed_endpoint = true }
    return { rev: 'sha256:' + ++rev }
  },
  xsteer_probe: async () => ({ results: [{ transport: 'quic', rtt_us: 32400, rate_kbps: 21800 }] }),
  apply: async (a) => {
    await wait(900)
    if (!coreInstalled || a?.rev !== (firstApply ? 'absent' : `sha256:${rev}`)) return { ok: false, code: 'conflict', message: 'conflict', rev: `sha256:${rev}` }
    applyPatch((fresh ? freshSpec : spec) as Json, a.patch as PatchOp[]); rev++; firstApply = false
    return { ok: true, rev: `sha256:${rev}` }
  },
  fetch_lists: async () => { await wait(800); return { ok: true, updated: 3, failed: [] } },
  engine: async () => ({ ok: true, running: true }),
  zm_migrate_scan: async () => ({ ok: true, source: 'zm', detected: true, spec_version: 2, zm_version: '26.12.6', core_version: '2.4.8', blocked: null, undo: null,
    outputs: [{ id: 'zm_warp', kind: 'interface', device: 'zmwarp', warp: true, protocol: null, subscription: null, members: 0, on_fail: 'direct' },
      { id: 'zm_vpn', kind: 'group', device: null, warp: false, protocol: 'vless', subscription: 'url', members: 3, on_fail: null }],
    sections: [{ id: 's1', kind: 'warp', selected: 6, devices: 0, effective_rules: 6, inventory_only: 0 }, { id: 's2', kind: 'vpn', selected: 3, devices: 2, effective_rules: 4, inventory_only: 1 }],
    rules: { total: 11, scoped: 4, all: 0, direct: 1 }, clients: 2, lists: { service: 9, exclude: 1, custom: 1 }, lan: { devices: 1, extra: 1 },
    policies: { dns_rules: 3, realip_rules: 1, ttl_min: 300, torrent: { direct: 1 }, quic: { block: 1 } },
    jobs: { autorestart: true, warp_repair: false, subscriptions: true, ping: false, lists: true, hotplug: true } }),
  zm_migrate_preview: async () => zmParam === 'fail' ? { ok: true, check: 'failed', plan: null, running_before: true, items: [], warnings: [] } : ({ ok: true, check: 'passed', plan: 'p1', running_before: true,
    items: [{ kind: 'output', id: 'warp', status: 'changed', code: 'netifd_unchanged' }, { kind: 'output', id: 'vpn', status: 'changed', code: 'subscription_cache' },
      { kind: 'list', id: 'YouTube', status: 'changed', code: 'catalog_plus_local' }, { kind: 'list', id: 'RuTracker', status: 'changed', code: 'local_copy' },
      { kind: 'rule', id: 'YouTube', status: 'kept', code: 'rule_name_kept' }, { kind: 'configuration', id: 'rules', status: 'kept', code: 'ordered_rules' },
      { kind: 'configuration', id: 'lan', status: 'kept', code: 'lan_devices' },
      { kind: 'configuration', id: 'policies', status: 'kept', code: 'effective_policies' }, { kind: 'configuration', id: 'zm', status: 'skipped', code: 'zm_automation' },
      { kind: 'configuration', id: 'selections', status: 'skipped', code: 'zm_selection_state' }],
    warnings: ['no_zm_actions', 'restart', 'local_lists_snapshot', 'zm_tasks_unchanged', 'undo_guard'] }),
  takeover_scan: async () => ({ ok: true, mode: 'write', reason: null, can: true, items: [{ id: 'perms', fix: true, text: 'Каталог /etc/steer или файлы в нём принадлежат не root или открыты на запись другим — права будут исправлены (root:root, без записи для группы и остальных).' }] }),
  takeover_reset: async () => { await new Promise((r) => setTimeout(r, 900)); return { ok: true, mode: 'write', backup: '/etc/steer-ui/reset-1797500000', log: ['Резервная копия: /etc/steer-ui/reset-1797500000', 'Удаляю /etc/steer и создаю заново…', 'Готово: чистая конфигурация, панель управляет steer.'] } },
  takeover_apply: async () => { await new Promise((r) => setTimeout(r, 900)); return { ok: true, mode: 'write', backup: '/etc/steer-ui/takeover-1797500000', log: ['Резервная копия: /etc/steer-ui/takeover-1797500000', 'Исправляю права /etc/steer…', 'Готово: панель управляет steer.'] } },
  zm_migrate_apply: async () => { await new Promise((r) => setTimeout(r, 800)); zmPending = false; return { ok: true, backup: 'zm-1796650000-a1b2c3d4e5f6', rev: `sha256:${rev}`, running: true } },
  zm_migrate_undo: async () => { zmPending = true; return { ok: true, backup: 'zm-1796650000-a1b2c3d4e5f6', running: true } },
  subs: async () => ({ ok: true, items: [{ path: 'sub/stresskvn', outputs: ['nl'], known: true, host: 'panel.example.net/…', every: subEvery, at: Math.floor(Date.now() / 1000) - 3 * 3600, ok: true, nodes: 6 }] }),
  sub_set: async (a) => { subEvery = Number(a?.every ?? 0); return { ok: true } },
  node_settings: async () => ({ ok: true, editable: true, path: 'sub/stresskvn', rev: 'sha256:f1', profiles: [{ packetEncoding: 'xudp', streamSettings: { network: 'xhttp', security: 'tls', xhttpSettings: { mode: 'packet-up', xmux: {}, scMinPostsIntervalMs: '30-50' } } }] }),
  plugin_status: async () => ({ ok: true, plugins: [{ id: 'net1', version: '1.9.10', state: 'enabled', update: '1.10.0', update_security: true, bad_versions: {}, used_by: ['vless'] }, { id: 'vless', version: '2.4.10', state: 'enabled', update: null, bad_versions: { '2.5.0': 'выход nl не поднялся за 60 с' } }], busy: false }),
  plugin_update: async (a) => { pjob = { id: 'j' + Date.now(), plugin: String(a?.id ?? 'all'), verb: 'update', polls: 0 }; return { ok: true, job: pjob.id } },
  plugin_migrate: async () => { pjob = { id: 'j' + Date.now(), plugin: 'net1', verb: 'migrate', polls: 0 }; return { ok: true, job: pjob.id } },
  sub_refresh: async () => ({ ok: true, changed: false, nodes: 6 }),
  nodes: async () => ({ ok: true, usable: 6, skipped: v25 ? 3 : 1, ...(v25 ? { skipped_other: 1, skipped_reasons: [{ reason: 'Неизвестный flow', count: 1, example: 'Paris 1' }, { reason: 'pinnedPeerCertificateChainSha256: хеш цепочки не поддержан', count: 1, example: '' }] } : {}), nodes: ['🇳🇱 Амстердам', '🇩🇪 Франкфурт', '🇫🇮 Хельсинки', '🇷🇺 📱 Мобильный #4', '🇵🇱 📱 Мобильный #9', '🇳🇱 ⚡️ Быстрые до 1 Гбит'].map((name, index) => ({ index, name, cc: name.slice(0, 4).includes('🇳🇱') ? 'NL' : '', type: 'ws', security: 'tls' })) }),
  select: async (a) => { const g = String(a?.group); if (a?.auto) delete pins[g]; else pins[g] = String(a?.member); return { ok: true } },
  plugin_install: async (a) => { pjob = { id: 'j' + Date.now(), plugin: String(a?.id), verb: 'install', polls: 0 }; return { ok: true, job: pjob.id } },
  plugin_remove: async (a) => { const id = String(a?.id); if (id === 'warpbox' || id === 'tgws') return { ok: false, code: 'in_use', message: 'Плагин нужен выходам текущей спеки.', detail: id === 'warpbox' ? 'warp' : 'telegram' }; pjob = { id: 'j' + Date.now(), plugin: id, verb: 'remove', polls: 0 }; return { ok: true, job: pjob.id } },
  plugin_job: async (a) => {
    if (coreJob && a?.job === coreJob.id) return {ok:true,...coreJob,log_tail:coreJob.message}
    if (String(a?.job).startsWith('upd-')) { if (updJob) updLast = updJob; const j = updJob ?? updLast; return { ok: true, state: j?.state ?? 'done', message: j?.message, log_tail: j?.message } }
    pjob.polls++
    const log = ['распаковываю из пакета ядра…', 'проверяю подпись…', pjob.verb === 'install' ? `ставлю ${pjob.plugin} 2.3.0` : `удаляю ${pjob.plugin}`, 'перечитываю схему видов'].slice(0, pjob.polls).join('\n')
    if (pjob.polls < 4) return { ok: true, state: 'running', log_tail: log }
    if (pjob.verb === 'install') plugins[pjob.plugin] = '2.3.0'; else delete plugins[pjob.plugin]
    return { ok: true, state: 'done', log_tail: log, version: '2.3.0' }
  },
}
