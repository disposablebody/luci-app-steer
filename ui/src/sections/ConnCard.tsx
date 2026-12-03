import { arr, bytes, kindLabel, outBytes, outState, outTitle, str } from '../model'
import type { Live, Obj } from '../rpc'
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

/* История скорости по выходам: копится из опросов live (раз в 3 с), живёт пока открыта страница. */
type Sample = { at: number; down: number; up: number }
const hist = new Map<string, Sample[]>()
let lastAt = 0
function record(live: Live | null, names: string[]) {
  if (!live?.status || live.at === lastAt) return
  lastAt = live.at
  for (const n of names) {
    const b = outBytes(n, live)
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
const rate = (n: number) => (n < 1 ? '0' : bytes(n).replace(/ Б$/, ' Б') ) + '/с'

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

/** Строка «что внутри»: короткие факты из спеки по типу. */
function facts(name: string, o: Obj, live: Live | null): string[] {
  const k = str(o.kind)
  const s = live?.status?.outputs?.[name] ?? {}
  const f: string[] = []
  if (k === 'tunnel') {
    const act = Number(o.active ?? 1)
    f.push(str(o.subscription) ? 'подписка' : 'узел')
    if (act > 1) f.push(`пул ${act} узла`)
    if (o.by) f.push(({ site: 'по сайтам', site_client: 'по сайту и устройству' } as Record<string, string>)[str(o.by)] ?? str(o.by))
  }
  if (k === 'warp') { f.push(`${o.count ?? 1} × ${str(o.transport) || 'awg'}`); f.push(...arr(o.countries)) }
  if (k === 'group') f.push(({ order: 'резерв', latency: 'быстрейший', balance: 'баланс', manual: 'вручную' } as Record<string, string>)[str(o.pick) || 'order'] ?? '', arr(o.members).join(' → '))
  if (k === 'interface') f.push(str(o.device))
  if (k === 'awg') f.push(str(o.conf).replace(/^awg\//, ''))
  if (k === 'tgws') f.push(str(o.domain))
  if (o.over) f.push(`через ${str(o.over)}`)
  if (s.node) f.push(String(s.node))
  return f.filter(Boolean)
}

export function ConnCard({ name, o, live, used, names, onOpen }: { name: string; o: Obj; live: Live | null; used: number; names: string[]; onOpen: () => void }) {
  record(live, names)
  const s = outState(name, o, live)
  const b = outBytes(name, live)
  const r = rates(name)
  const now = r[r.length - 1] ?? { down: 0, up: 0 }
  const st = live?.status?.outputs?.[name] ?? {}
  const rtt = (st.rtt_ms ?? st.latency_ms) as number | undefined
  const endpoint = str(st.endpoint as string) || str(o.device) || (str(o.subscription) ? str(o.subscription).replace(/^sub\//, '') : '')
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
        <span class="sr-badge">{kindLabel(o)}</span>
      </div>
      <div class="sr-conn2-facts">{facts(name, o, live).map((x) => <span key={x}>{x}</span>)}</div>
      <div class="sr-conn2-traffic">
        <Spark data={r} tone={s.tone} />
        <div class="sr-conn2-rate">
          <span>↓ <b>{rate(now.down)}</b></span>
          <span class="sr-muted">↑ {rate(now.up)}</span>
        </div>
      </div>
      <div class="sr-tile-foot">
        <State tone={s.tone} text={rtt ? `${s.text} · ${rtt} мс` : s.text} />
        <span>{bytes(b.down + b.up)} · {used ? `правил: ${used}` : 'не используется'}</span>
      </div>
    </div>
  )
}
