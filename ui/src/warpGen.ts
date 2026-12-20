/* Построитель конфигураций Cloudflare WARP:
 * WireGuard / AmneziaWG (1.0 / 2.0 / 3.0 / 3.1), Clash / Mihomo YAML и WireSock.
 * Набор параметров, пресеты и форматы — по мотивам:
 * - nellimonix/warp-config-generator-vercel (MIT, Copyright (c) 2025 nellimonix)
 * - vernette/warpscout (MIT, Copyright (c) 2026 Nikita S.)
 */

export type WarpFormat = 'awg' | 'clash' | 'wiresock'
export type AwgProtocol = 'awg10' | 'awg20' | 'awg30' | 'awg31'
export type Awg30Key =
  | 'contentPaddingAddition'
  | 'rekeyAfterTime'
  | 'rekeyTimeout'
  | 'rejectAfterTime'
  | 'keepaliveTimeout'
  | 'maxHandshakeAttempts'

export type WarpI1Mode = 'quic' | 'quic2' | 'dns' | 'stun' | 'sip' | 'sip_invite' | 'icloud' | 'sni'

export const AWG_PROTOCOLS: { id: AwgProtocol; label: string; hint: string }[] = [
  { id: 'awg10', label: 'AWG 1.0', hint: 'Jc, Jmin, Jmax, S1, S2, H1–H4' },
  { id: 'awg20', label: 'AWG 2.0', hint: 'Маска первого пакета (I1)' },
  { id: 'awg30', label: 'AWG 3.0', hint: 'Padding и рандомизация таймеров' },
  { id: 'awg31', label: 'AWG 3.1', hint: 'RandomTrailers и DisableCookies' },
]

export const AWG_JUNK_PRESETS = {
  default: { label: '6 / 10 / 50', jc: 6, jmin: 10, jmax: 50 },
  '16_40_70': { label: '16 / 40 / 70', jc: 16, jmin: 40, jmax: 70 },
  '30_10_30': { label: '30 / 10 / 30', jc: 30, jmin: 10, jmax: 30 },
} as const

export const AWG30_PARAMETERS: {
  key: Awg30Key
  name: string
  yaml: string
  def: string
  random: [number, number, number, number]
}[] = [
  { key: 'contentPaddingAddition', name: 'ContentPaddingAddition', yaml: 'content-padding-addition', def: '27-97', random: [5, 49, 50, 110] },
  { key: 'rekeyAfterTime', name: 'RekeyAfterTime', yaml: 'rekey-after-time', def: '116-131', random: [50, 99, 100, 150] },
  { key: 'rekeyTimeout', name: 'RekeyTimeout', yaml: 'rekey-timeout', def: '6-9', random: [3, 9, 10, 15] },
  { key: 'rejectAfterTime', name: 'RejectAfterTime', yaml: 'reject-after-time', def: '171-196', random: [50, 99, 100, 200] },
  { key: 'keepaliveTimeout', name: 'KeepaliveTimeout', yaml: 'keepalive-timeout', def: '9-16', random: [5, 10, 11, 25] },
  { key: 'maxHandshakeAttempts', name: 'MaxHandshakeAttempts', yaml: 'max-handshake-attempts', def: '18-26', random: [5, 24, 25, 40] },
]

export const WARP_POOLS_V4 = [
  '8.6.112.', '8.34.70.', '8.34.146.', '8.35.211.', '8.39.125.', '8.39.204.', '8.39.214.', '8.47.69.',
  '162.159.192.', '162.159.193.', '162.159.195.',
  '188.114.96.', '188.114.97.', '188.114.98.', '188.114.99.',
]

export const WARP_PRIMARY_PORTS = [2408, 500, 1701, 4500, 987]

export const WARP_ENDPOINTS: { id: string; label: string; value: string }[] = [
  { id: 'default', label: 'По умолчанию (162.159.195.1:500)', value: '162.159.195.1:500' },
  { id: 'engage', label: 'engage.cloudflareclient.com:2408', value: 'engage.cloudflareclient.com:2408' },
  { id: 'fra1', label: 'FRA #1 (188.114.97.66:4500)', value: '188.114.97.66:4500' },
  { id: 'fra2', label: 'FRA #2 (188.114.96.125:4500)', value: '188.114.96.125:4500' },
]

export const WARP_DNS_PRESETS: { id: string; label: string; v4: string; v6: string }[] = [
  { id: 'cf', label: 'Cloudflare', v4: '1.1.1.1, 1.0.0.1', v6: '2606:4700:4700::1111, 2606:4700:4700::1001' },
  { id: 'adguard', label: 'AdGuard', v4: '94.140.14.14, 94.140.15.15', v6: '2a10:50c0::ad1:ff, 2a10:50c0::ad2:ff' },
  { id: 'google', label: 'Google', v4: '8.8.8.8, 8.8.4.4', v6: '2001:4860:4860::8888, 2001:4860:4860::8844' },
  { id: 'quad9', label: 'Quad9', v4: '9.9.9.9, 149.112.112.112', v6: '2620:fe::fe, 2620:fe::9' },
  { id: 'none', label: 'Без DNS', v4: '', v6: '' },
]

export interface WarpGenOptions {
  format: WarpFormat
  privateKey: string
  publicKey: string
  v4: string
  v6?: string
  endpoint: string
  allowedIPs: string
  dns: string
  ipv6: boolean
  mtu: number
  keepalive?: number
  protocols: AwgProtocol[]
  jc: number
  jmin: number
  jmax: number
  s1: number
  s2: number
  s3?: number
  s4?: number
  h1: number
  h2: number
  h3: number
  h4: number
  i1: string
  i2?: string
  sniDomain?: string
  ranges: Partial<Record<Awg30Key, string>>
  randomTrailers: boolean
  disableCookies: boolean
}

export function normalizeMtu(value: number, ipv6: boolean): number {
  const min = ipv6 ? 1280 : 576
  if (!Number.isInteger(value) || value < min || value > 9000)
    throw new Error(`MTU: укажите целое число от ${min} до 9000.`)
  return value
}

export function randomAwg30Ranges(): Record<Awg30Key, string> {
  const pick = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1))
  const out = {} as Record<Awg30Key, string>
  for (const p of AWG30_PARAMETERS) {
    const [a, b, c, d] = p.random
    out[p.key] = `${pick(a, b)}-${pick(c, d)}`
  }
  return out
}

export function randomWarpEndpoint(): string {
  const prefix = WARP_POOLS_V4[Math.floor(Math.random() * WARP_POOLS_V4.length)]
  const host = 1 + Math.floor(Math.random() * 253)
  const port = WARP_PRIMARY_PORTS[Math.floor(Math.random() * WARP_PRIMARY_PORTS.length)]
  return `${prefix}${host}:${port}`
}

export function awgProtocolLabel(protocols: AwgProtocol[]): string {
  const set = new Set(protocols)
  const names = AWG_PROTOCOLS.filter((p) => set.has(p.id)).map((p) => p.label.replace('AWG ', ''))
  return names.length ? `AWG ${names.join(' + ')}` : 'WireGuard'
}

export function validateAwgOptions(o: WarpGenOptions): string {
  if (!o.privateKey.trim() || !o.publicKey.trim()) return 'Нет ключей WARP — сначала сгенерируйте или вставьте их.'
  if (!o.v4.trim()) return 'Не задан адрес IPv4 туннеля.'
  if (!/^(\[[^\]]+\]|[a-zA-Z0-9.-]+):[0-9]{1,5}$/.test(o.endpoint.trim())) return 'Укажите точку входа в виде host:port.'
  const port = Number(o.endpoint.trim().split(':').pop())
  if (!Number.isInteger(port) || port < 1 || port > 65535) return 'Порт точки входа должен быть от 1 до 65535.'
  try { normalizeMtu(o.mtu, o.ipv6) } catch (e) { return e instanceof Error ? e.message : String(e) }
  const set = new Set(o.protocols)
  if (set.has('awg10')) {
    if (!Number.isInteger(o.jc) || o.jc < 0 || o.jc > 128) return 'Jc: от 0 до 128.'
    if (!Number.isInteger(o.jmin) || !Number.isInteger(o.jmax) || o.jmin < 0 || o.jmax > 1280 || o.jmin > o.jmax)
      return 'Jmin должен быть не больше Jmax (0–1280).'
  }
  if (set.has('awg30')) {
    for (const p of AWG30_PARAMETERS) {
      const val = (o.ranges[p.key] ?? '').trim() || p.def
      const m = /^(\d+)-(\d+)$/.exec(val)
      if (!m || Number(m[1]) > Number(m[2])) return `${p.name}: укажите диапазон, например ${p.def}.`
    }
  }
  return ''
}

function awgLines(o: WarpGenOptions, wiresockDomain?: string): string[] {
  const set = new Set(o.protocols)
  const lines: string[] = []
  if (set.has('awg10')) {
    lines.push(
      `Jc = ${o.jc}`, `Jmin = ${o.jmin}`, `Jmax = ${o.jmax}`,
      `S1 = ${o.s1}`, `S2 = ${o.s2}`,
      ...(o.s3 !== undefined ? [`S3 = ${o.s3}`] : []),
      ...(o.s4 !== undefined ? [`S4 = ${o.s4}`] : []),
      `H1 = ${o.h1}`, `H2 = ${o.h2}`, `H3 = ${o.h3}`, `H4 = ${o.h4}`,
    )
  }
  if (set.has('awg20')) {
    if (wiresockDomain) lines.push(`Id = ${wiresockDomain}`, 'Ip = quic', 'Ib = curl')
    else {
      if (o.i1.trim()) lines.push(`I1 = ${o.i1.trim()}`)
      if (o.i2?.trim()) lines.push(`I2 = ${o.i2.trim()}`)
    }
  }
  if (set.has('awg30')) {
    for (const p of AWG30_PARAMETERS) {
      const val = (o.ranges[p.key] ?? '').trim() || p.def
      lines.push(`${p.name} = ${val}`)
    }
  }
  if (set.has('awg31')) {
    if (o.randomTrailers) lines.push('RandomTrailers = on')
    if (o.disableCookies) lines.push('DisableCookies = on')
  }
  return lines
}

function withMask(addr: string, mask: number): string {
  const a = addr.trim()
  return !a ? '' : a.includes('/') ? a : `${a}/${mask}`
}

function splitEndpoint(ep: string): [string, number] {
  const t = ep.trim()
  const idx = t.lastIndexOf(':')
  return [t.slice(0, idx).replace(/^\[|\]$/g, ''), Number(t.slice(idx + 1))]
}

function buildIni(o: WarpGenOptions, includeDns: boolean, wiresockDomain?: string): string {
  const addrs = [withMask(o.v4, 32), o.ipv6 && o.v6 ? withMask(o.v6, 128) : ''].filter(Boolean).join(', ')
  const allowed = o.allowedIPs.trim() || (o.ipv6 ? '0.0.0.0/0, ::/0' : '0.0.0.0/0')
  const head = [
    '[Interface]',
    `PrivateKey = ${o.privateKey.trim()}`,
    `Address = ${addrs}`,
    ...(includeDns && o.dns.trim() ? [`DNS = ${o.dns.trim()}`] : []),
    `MTU = ${o.mtu}`,
    ...awgLines(o, wiresockDomain),
  ]
  const peer = [
    '',
    '[Peer]',
    `PublicKey = ${o.publicKey.trim()}`,
    `AllowedIPs = ${allowed}`,
    `Endpoint = ${o.endpoint.trim()}`,
    ...(o.keepalive && o.keepalive > 0 ? [`PersistentKeepalive = ${o.keepalive}`] : []),
  ]
  return [...head, ...peer].join('\n') + '\n'
}

function buildClash(o: WarpGenOptions): string {
  const [server, port] = splitEndpoint(o.endpoint)
  const set = new Set(o.protocols)
  const has3 = set.has('awg30') || set.has('awg31')
  const yamlAwg = awgLines(o).map((line) => {
    const eq = line.indexOf(' = ')
    const k = line.slice(0, eq)
    const v = line.slice(eq + 3)
    const p = AWG30_PARAMETERS.find((x) => x.name === k)
    const key = p ? p.yaml : k === 'RandomTrailers' ? 'random-trailers' : k === 'DisableCookies' ? 'disable-cookies' : k.toLowerCase()
    const val = v === 'on' ? 'true' : v.startsWith('<') ? `'${v.replace(/'/g, "''")}'` : v
    return `      ${key}: ${val}`
  })
  const lines = [
    'proxies:',
    '  - name: WARP',
    '    type: wireguard',
    `    server: ${server}`,
    `    port: ${port}`,
    `    ip: ${o.v4.trim().replace(/\/.*/, '')}`,
    ...(o.ipv6 && o.v6 ? [`    ipv6: ${o.v6.trim().replace(/\/.*/, '')}`] : []),
    `    private-key: ${o.privateKey.trim()}`,
    `    public-key: ${o.publicKey.trim()}`,
    `    mtu: ${o.mtu}`,
    '    udp: true',
    '    remote-dns-resolve: true',
    ...(o.dns.trim() ? [`    dns: [${o.dns.split(',').map((s) => s.trim()).filter(Boolean).join(', ')}]`] : []),
    ...(o.keepalive && o.keepalive > 0 ? [`    keepalive: ${o.keepalive}`] : []),
    ...(yamlAwg.length ? ['    amnezia-wg-option:', ...(has3 ? ['      version: 3'] : []), ...yamlAwg] : []),
  ]
  return lines.join('\n') + '\n'
}

/** Чистый профиль `awg/warp-gen.conf` для подключения `kind: awg` в Steer (без `DNS =`). */
export function buildSteerAwgConf(o: WarpGenOptions): string {
  return buildIni(o, false)
}

export function buildWarpConfig(o: WarpGenOptions): { text: string; filename: string; ext: string; label: string } {
  const err = validateAwgOptions(o)
  if (err) throw new Error(err)
  const label = awgProtocolLabel(o.protocols)
  if (o.format === 'clash') return { text: buildClash(o), filename: 'warp-clash.yaml', ext: 'yaml', label }
  if (o.format === 'wiresock') {
    const dom = o.sniDomain?.trim() || undefined
    return { text: buildIni(o, true, dom), filename: 'warp-wiresock.conf', ext: 'conf', label }
  }
  return { text: buildIni(o, true), filename: o.protocols.length ? 'warp-amneziawg.conf' : 'warp-wireguard.conf', ext: 'conf', label }
}
