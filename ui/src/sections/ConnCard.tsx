import { useEffect, useState } from 'preact/hooks'
import { Icon } from '../icons'
import { arr, bytes, kindLabel, outState, outTitle, plural, str } from '../model'
import type { Live, Obj } from '../rpc'
import { useStore } from '../store'
import { useNodes, variantCount, variantsText } from '../nodes'
import { SvcIco, State } from '../ui/kit'

/* Иконка подключения по типу/протоколу — как плитки сервисов ZM. */
const ICON: Record<string, [string, string]> = {
  vless: ['#5e72e4', 'VL'], hysteria2: ['#8b5cf6', 'HY'], trojan: ['#be123c', 'TJ'], shadowsocks: ['#0ea5e9', 'SS'], vmess: ['#6366f1', 'VM'],
  socks: ['#64748b', 'SO'], http: ['#64748b', 'HT'], awg: ['#88171a', 'WG'], interface: ['#475569', 'IF'], warp: ['#f38020', 'CF'],
  tgws: ['#229ed9', 'TG'], group: ['#0f766e', 'GR'], xsteer: ['#334155', 'XS'],
}
export function connIcon(o: Obj): [string, string] {
  const k = str(o.kind)
  return ICON[k === 'tunnel' ? str(o.protocol) : k] ?? ['#475569', k.slice(0, 2).toUpperCase()]
}

/* История скорости по выходам: копится из опросов live (раз в 3 с), живёт пока открыта страница.
 * Трафик правила, ведущего в группу, ядро считает на группе. Прирост за опрос относим и к группе,
 * и к члену, которого группа выбрала в этот момент (по цепочке: группа → warp → warp.2), чтобы
 * у finka не было «нет трафика», когда через неё идёт всё правило «Финляндия». */
type Sample = { at: number; down: number; up: number }
const hist = new Map<string, Sample[]>()
const acc = new Map<string, { down: number; up: number }>()
const prevCh = new Map<string, { down: number; up: number }>()
let lastAt = 0
export function chain(out: string, live: Live | null): string[] {
  const outs = live?.status?.outputs ?? {}
  const seen: string[] = []
  let cur: string | undefined = out
  while (cur && !seen.includes(cur) && seen.length < 8) {
    seen.push(cur)
    const g: { selected?: string; active?: string; current?: string } | undefined = (outs[cur] as any)?.group
    cur = g ? (g.selected ?? g.active ?? g.current) : undefined
  }
  return seen
}
/** Байты выхода: свои каналы и каналы групп, которые сейчас выбрали этот выход. */
export function viaBytes(name: string, live: Live | null) {
  let down = 0, up = 0
  for (const c of live?.status?.channels ?? []) {
    const own = c.out === name || c.out?.startsWith(name + '.')
    if (own || chain(c.out, live).slice(1).includes(name)) { up += c.bytes ?? 0; down += c.down_bytes ?? 0 }
  }
  return { down, up }
}
function record(live: Live | null, names: string[]) {
  if (!live?.status || live.at === lastAt) return
  lastAt = live.at
  for (const c of live.status.channels ?? []) {
    const cur = { down: c.down_bytes ?? 0, up: c.bytes ?? 0 }
    const was = prevCh.get(c.name)
    prevCh.set(c.name, cur)
    if (!was) continue
    const d = { down: Math.max(0, cur.down - was.down), up: Math.max(0, cur.up - was.up) }
    const hit = new Set(chain(c.out, live))
    for (const n of names) if (!hit.has(n) && c.out?.startsWith(n + '.')) hit.add(n)
    for (const n of hit) { const a = acc.get(n) ?? { down: 0, up: 0 }; a.down += d.down; a.up += d.up; acc.set(n, a) }
  }
  for (const n of names) {
    const b = acc.get(n) ?? { down: 0, up: 0 }
    const h = hist.get(n) ?? []
    h.push({ at: live.at, ...b })
    if (h.length > 41) h.shift()
    hist.set(n, h)
  }
}
function rates(name: string) {
  const h = hist.get(name) ?? []
  const r: { down: number; up: number }[] = []
  for (let i = 1; i < h.length; i++) {
    const dt = Math.max(1, h[i].at - h[i - 1].at)
    r.push({ down: Math.max(0, (h[i].down - h[i - 1].down) / dt), up: Math.max(0, (h[i].up - h[i - 1].up) / dt) })
  }
  return r
}
const rate = (n: number) => (n < 1 ? '0' : bytes(n)) + '/с'

function Spark({ data, tone }: { data: { down: number; up: number }[]; tone: string }) {
  const W = 200, H = 30, n = 40
  const pts = [...Array(Math.max(0, n - data.length)).fill({ down: 0, up: 0 }), ...data.slice(-n)]
  const max = Math.max(1, ...pts.map((p) => p.down), ...pts.map((p) => p.up))
  const line = (k: 'down' | 'up') => pts.map((p, i) => `${((i / (n - 1)) * W).toFixed(1)},${(H - 2 - (p[k] / max) * (H - 4)).toFixed(1)}`).join(' ')
  const color = tone === 'bad' ? 'var(--an-danger)' : 'var(--an-accent)'
  return (
    <svg class="sr-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <polygon points={`0,${H} ${line('down')} ${W},${H}`} fill={color} opacity=".14" />
      <polyline points={line('down')} fill="none" stroke={color} stroke-width="1.5" vector-effect="non-scaling-stroke" />
      <polyline points={line('up')} fill="none" stroke="var(--an-text-muted)" stroke-width="1" stroke-dasharray="3 3" vector-effect="non-scaling-stroke" />
    </svg>
  )
}

/* IP выхода — что видят сайты. Ядро (work/231-steerui) отдаёт: exit_ip (interface/awg/xsteer), geo_ip (узел подписки),
   exits[] (пул подписки: по IP на задействованный узел), у WARP — geo.ip членов; у группы — IP выбранного члена. */
type Exit = { ip: string; cc?: string; node?: string | number }
export function exitsOf(name: string, live: Live | null, seen = new Set<string>()): Exit[] {
  if (seen.has(name)) return []
  seen.add(name)
  const s = (live?.status?.outputs?.[name] ?? {}) as Record<string, any>
  const out: Exit[] = []
  for (const e of (Array.isArray(s.exits) ? s.exits : [])) if (e?.ip) out.push({ ip: String(e.ip), cc: e.cc, node: e.node })
  if (!out.length) {
    const ip = s.exit_ip ?? s.geo_ip ?? s.geo?.ip
    if (ip) out.push({ ip: String(ip), cc: s.exit_cc ?? s.geo_cc ?? s.geo?.seen_country })
  }
  if (!out.length && Array.isArray(s.plugin?.state?.members))
    for (const m of s.plugin.state.members) if (m?.geo?.ip) out.push({ ip: String(m.geo.ip), cc: m.geo.seen_country, node: m.member })
  if (!out.length && s.group?.selected) out.push(...exitsOf(String(s.group.selected), live, seen))
  return out
}

const EYE_KEY = 'steer-ui:show-ip'
function ExitIp({ name, live }: { name: string; live: Live | null }) {
  const [show, setShow] = useState(() => sessionStorage.getItem(EYE_KEY) === '1')
  useEffect(() => { const f = () => setShow(sessionStorage.getItem(EYE_KEY) === '1'); window.addEventListener(EYE_KEY, f); return () => window.removeEventListener(EYE_KEY, f) }, [])
  const ex = exitsOf(name, live)
  if (!ex.length) return null
  const toggle = (e: Event) => { e.stopPropagation(); const v = !show; setShow(v); sessionStorage.setItem(EYE_KEY, v ? '1' : '0'); window.dispatchEvent(new Event(EYE_KEY)) }
  const all = ex.map((x) => `${x.ip}${x.cc ? ` (${x.cc})` : ''}`).join('\n')
  return (
    <span class="sr-exit-ip sr-above" title={show ? `IP выхода:\n${all}` : 'Показать IP выхода'}>
      <span class="sr-mono">{show ? ex[0].ip : '•••.•••.•••.•••'}</span>
      {ex.length > 1 && <span class="sr-muted">+{ex.length - 1}</span>}
      <button type="button" class="sr-eye" aria-label={show ? 'Скрыть IP выхода' : 'Показать IP выхода'} aria-pressed={show} onClick={toggle}>
        <Icon name={show ? 'eyeOff' : 'eye'} size={13} />
      </button>
    </span>
  )
}

/** Строка «что внутри»: короткие факты из спеки по типу. */
function facts(name: string, o: Obj, live: Live | null): string[] {
  const k = str(o.kind)
  const s = live?.status?.outputs?.[name] ?? {}
  const f: string[] = []
  if (k === 'tunnel') {
    const act = Number(o.active ?? 1)
    if (!str(o.subscription)) f.push('узел')
    if (act > 1) f.push(`пул из ${act} ${plural(act, 'узла', 'узлов', 'узлов')}`)
    if (o.by) f.push(({ site: 'по сайтам', site_client: 'по сайту и устройству' } as Record<string, string>)[str(o.by)] ?? str(o.by))
  }
  if (k === 'xsteer') {
    if (o.transport) f.push(str(o.transport) === 'auto' ? 'Авто' : str(o.transport).toUpperCase())
    else if (o.stream) f.push('Поток TCP')
    if (o.fixed_endpoint) f.push('Узел закреплён')
  }
  if (k === 'warp') { f.push(`${o.count ?? 1} × ${str(o.transport) || 'awg'}`); f.push(...arr(o.countries)) }
  if (k === 'group') f.push(({ order: 'резерв', latency: 'быстрейший', balance: 'баланс', manual: 'вручную' } as Record<string, string>)[str(o.pick) || 'order'] ?? '', arr(o.members).join(' → '))
  if (k === 'interface') f.push(str(o.device))
  if (k === 'awg') {
    const file = str(o.conf).replace(/^awg\//, '')
    if (!/^az-[a-f0-9]{32}\.conf$/.test(file)) f.push(file)
    if (s.awg?.impl === 'userspace') f.push('TUN')
  }
  if (k === 'tgws') f.push(str(o.domain))
  if (o.over) f.push(`через ${str(o.over)}`)
  if (s.node) f.push(String(s.node))
  return f.filter(Boolean)
}

/** Бейдж «N вариантов» у подписки: сколько узлов из неё можно выбрать в правилах. */
export function VariantsBadge({ name, o }: { name: string; o: Obj }) {
  const st = useStore()
  const pending = !!st.files[str(o.subscription) || `sub/${name}`]
  const n = variantCount(useNodes(name, !!str(o.subscription) && !pending))
  return n === null ? null : <span class="sr-badge sr-variants-badge" title="Узлы подписки — их выбирают в правилах, в «Куда»">{variantsText(n)}</span>
}

export function ConnCard({ name, o, live, used, names, onOpen }: { name: string; o: Obj; live: Live | null; used: number; names: string[]; onOpen: () => void }) {
  record(live, names)
  const s = outState(name, o, live)
  const b = viaBytes(name, live)
  const r = rates(name)
  const now = r[r.length - 1] ?? { down: 0, up: 0 }
  const st = live?.status?.outputs?.[name] ?? {}
  const rtt = (st.rtt_ms ?? st.latency_ms) as number | undefined
  const endpoint = str(st.endpoint as string) || (o.kind === 'xsteer' && str(o.node)) || str(o.device) || (str(o.subscription) ? str(o.subscription).replace(/^sub\//, '').replace(/^az-[a-f0-9]{32}\.sub$/, 'AmneziaVPN') : '')
  const [color, mark] = connIcon(o)
  return (
    <div class={`sr-tile sr-conn2${s.tone === 'bad' ? ' is-bad' : ''}`}>
      <button type="button" class="sr-open" aria-label={`Настроить: ${name}`} onClick={onOpen} />
      <div class="sr-conn2-head">
        <SvcIco color={color} mark={mark} />
        <div class="sr-conn2-id">
          <div class="sr-tile-name">{outTitle(name, o)}</div>
          <div class="sr-tile-sub">{endpoint || ' '}</div>
        </div>
        <div class="sr-conn2-side">
          <span class="sr-badge">{kindLabel(o)}</span>
          <ExitIp name={name} live={live} />
        </div>
      </div>
      <div class="sr-conn2-facts">{str(o.kind) === 'tunnel' && <VariantsBadge name={name} o={o} />}{facts(name, o, live).map((x) => <span key={x}>{x}</span>)}</div>
      <div class="sr-conn2-traffic">
        {r.some((x) => x.down >= 1 || x.up >= 1) ? <>
          <Spark data={r} tone={s.tone} />
          <div class="sr-conn2-rate">
            <span>↓ <b>{rate(now.down)}</b></span>
            <span class="sr-muted">↑ {rate(now.up)}</span>
          </div>
        </> : <span class="sr-conn2-idle">нет трафика</span>}
      </div>
      <div class="sr-tile-foot">
        <State tone={s.tone} text={rtt ? `${s.text} · ${rtt} мс` : s.text} />
        <span>{bytes(b.down + b.up)} · {used ? `правил: ${used}` : 'не используется'}</span>
      </div>
    </div>
  )
}
