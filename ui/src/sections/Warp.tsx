import { AwgNotice, useAwg } from '../ui/AwgNeed'
import { useEffect, useRef, useState } from 'preact/hooks'
import { Icon } from '../icons'
import { canWrite, edit, useStore } from '../store'
import { arr, coreAtLeast, isConnection, outTitle, safeId, str, uniqueKey } from '../model'
import { rpc, type Obj } from '../rpc'
import { Block, Btn, Field, IconBtn, Page, Row, Seg, State, SvcIco, Switch, Group } from '../ui/kit'
import { Select } from '../ui/Select'
import { Countries } from '../ui/Countries'
import { removalNote, removeConnection, rulesUsing } from '../route'
import { WarpZm } from './WarpZm'

/* Ответ warp-status (docs/warp-owner.md ядра): читаем осторожно — незамеренное приходит null. */
type Member = {
  member: number; phase?: string; ok?: boolean | null; ip?: string | null; port?: number | null; seen_country?: string | null; colo?: string | null
  colo_country?: string | null; rtt_ms?: number | null; loss?: number | null; pinned?: boolean; capabilities?: string[]; rx?: string; tx?: string
  out?: string; exit_ip?: string | null; reason?: string | null
}
/* Настоящий warp-status ядра: health, endpoint{ip,port}, geo{colo,colo_country,seen_country,ip}, pin, metrics.
   Сводим к плоскому виду карточки; плоские поля старого черновика тоже понимаем. */
const HEALTH: Record<string, string> = { healthy: 'ready', degraded: 'degraded', starting: 'starting', probing: 'starting', unhealthy: 'failed', dead: 'failed', down: 'failed', failed: 'failed', stopped: 'stopped', unknown: 'unknown', ineligible: 'ineligible' }
function norm(r: any): Member {
  const g = r?.geo ?? {}, ep = r?.endpoint ?? {}, mt = r?.metrics ?? {}
  return {
    ...r, member: Number(r?.member),
    phase: r?.phase ?? HEALTH[String(r?.health ?? '')] ?? undefined,
    ok: r?.ok ?? (r?.health ? r.health === 'healthy' : null),
    ip: r?.ip ?? ep.ip ?? null, port: r?.port ?? ep.port ?? null,
    seen_country: r?.seen_country ?? g.seen_country ?? null, colo: r?.colo ?? g.colo ?? null, colo_country: r?.colo_country ?? g.colo_country ?? null,
    rtt_ms: r?.rtt_ms ?? mt.rtt_ms ?? mt.latency_ms ?? null, loss: r?.loss ?? mt.loss ?? null,
    pinned: r?.pinned ?? (r?.pin != null), exit_ip: g.ip ?? r?.exit_ip ?? null,
  }
}
type WStatus = { config_rev?: string; phase?: string; in_use?: boolean; pick?: string; selected?: number | null; members?: Member[]; active_job?: { request_id: string } | null; repair?: { events?: { at: number; member: number; code: string }[] } }
/* warp trace (SteerUI): журнал warpbox и супервизора по этому выходу + состояние процесса из status ядра. */
type LogLine = { at: string; level: 'info' | 'warn' | 'error'; text: string }
type Trace = { log?: LogLine[]; logread?: boolean; helper?: { up?: boolean | null; pid?: number | null; why?: string | null; alive?: string[] | null; group_why?: string | null } | null; plugin?: { state?: string; why?: string | null; version?: string | null } | null }
type Caps = { actions?: string[]; transports?: string[]; repair_modes?: string[]; registration_policy?: { builtin_bootstrap?: boolean; fallback?: string }; bootstrap_profile?: 'file' | 'builtin' | 'disabled' }
/* warpbox 2.5: строка ремонта члена. stage 1–2 — смена точки, с 3-й новые ключи; после max_attempts суточный повтор. */
type RepairRow = { member: number; state?: string; attempts?: number; stage?: number; reason?: string; last_result?: string; next_attempt_at?: number | null; daily_retry_at?: number | null }

const PHASE: Record<string, [string, string]> = {
  ready: ['ok', 'работает'], degraded: ['warn', 'частично'], starting: ['idle', 'запускается'], failed: ['bad', 'не работает'],
  stopped: ['bad', 'не запущен'], not_applied: ['idle', 'не применён'], unknown: ['idle', 'ещё не проверен'], ineligible: ['warn', 'страна не подходит'],
}
const ACTION: Record<string, string> = {
  repick: 'Подобрать другую точку', restart: 'Переподключить', rotate: 'Новые ключи', repair_reset: 'Сбросить попытки ремонта', unpin: 'Открепить',
}
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')

export default function Warp() {
  const st = useStore()
  const w = canWrite()
  const awg = useAwg()
  const enable = w && (awg.status?.loaded || awg.canInstall)
  const has = (st.state?.kinds ?? []).includes('warp')
  const warps = Object.entries(st.draft?.outputs ?? {}).filter(([, o]) => str(o.kind) === 'warp')
  const [caps, setCaps] = useState<Caps | null>(null)
  useEffect(() => { if (has) rpc.warp('caps').then((r) => setCaps(r.reply ?? {}), () => setCaps({})) }, [has])

  if (!has) return (
    <Page title="WARP" sub="Бесплатный VPN Cloudflare — роутер сам регистрирует устройства и подбирает рабочие точки">
      <AwgNotice awg={awg} />
      <WarpZm />
      <div class="sr-callout">WARP силами ядра требует плагина <b>warpbox</b>, блок выше работает без него. Установка: <span class="sr-mono">steer plugin install warpbox</span>. Ставится в «Настройки».</div>
    </Page>
  )
  const create = async (transport: string, count: number) => {
    if (!enable || !await awg.ensure()) return
    edit((d) => {
      d.outputs ??= {}
      if (Object.values(d.outputs).some(o => o.kind === 'warp')) return
      const n = uniqueKey(safeId('warp', 'warp'), d.outputs)
      d.outputs[n] = { kind: 'warp', count, transport, exclude_countries: ['RU'] }
    })
  }
  return (
    <Page title="WARP" sub="Бесплатный VPN Cloudflare. Роутер сам регистрирует устройства, подбирает быстрые точки и чинит упавшие.">
      <AwgNotice awg={awg} />
      <WarpZm />
      {!warps.length && (
        <Block title="WARP силами ядра (warpbox)">
          <p class="sr-small sr-sec" style={{ marginBottom: 12 }}>Появится подключение «warp» — выберите его в нужных правилах на вкладке «Правила и VPN». Выбирая транспорт, вы разрешаете установить неподписанные OpenWrt пакеты AmneziaWG с GitHub, если модуль не загружен.</p>
          <div class="sr-grid sr-grid-3">
            <WarpPreset title="AmneziaWG" text="Быстрый, с обфускацией. Подходит почти всем." mark="WG" color="#88171a" disabled={!enable} onClick={() => create('awg', 2)} />
            <WarpPreset title="MASQUE" text="Как официальный клиент: HTTP/3 на 443 порту. Если WireGuard режут." mark="H3" color="#f38020" disabled={!enable || (caps?.transports ? !caps.transports.includes('masque') : false)} onClick={() => create('masque', 2)} />
          </div>
        </Block>
      )}
      {warps.map(([name, o]) => <WarpOut key={name} name={name} o={o} caps={caps}  awgLoaded={awg.status?.loaded} />)}
    </Page>
  )
}

function WarpPreset({ title, text, mark, color, disabled, onClick }: { title: string; text: string; mark: string; color: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" class="sr-tile" style={{ textAlign: 'left', gap: 8 }} disabled={disabled} onClick={onClick}>
      <div class="sr-conn2-head"><SvcIco color={color} mark={mark} /><div class="sr-tile-name">{title}</div><Icon name="plus" size={16} /></div>
      <div class="sr-small sr-muted">{text}</div>
    </button>
  )
}

function WarpOut({ name, o, caps, awgLoaded }: { name: string; o: Obj; caps: Caps | null; awgLoaded?: boolean }) {
  const st = useStore()
  const w = canWrite()
  const [s, setS] = useState<WStatus | null>(null)
  const [err, setErr] = useState('')
  const [job, setJob] = useState<{ id: string; label: string; state: string; text?: string } | null>(null)
  const [nonce, setNonce] = useState(0)
  const [trace, setTrace] = useState<Trace | null>(null)
  const [logOpen, setLogOpen] = useState(false)
  const logRef = useRef(false); logRef.current = logOpen
  useEffect(() => {
    let stop = false, t = 0
    const tick = async () => {
      let ready = false
      try { const r = await rpc.warp('status', { out: name }); ready = r.reply?.phase === 'ready'; if (!stop) { setS(r.reply ?? {}); setErr('') } } catch (e) { if (!stop) setErr(e instanceof Error ? e.message : String(e)) }
      /* Журнал нужен, когда что-то не так или его открыли: logread и status ядра раз в 5 с на исправном WARP не гоняем. */
      if (!stop && (!ready || logRef.current)) { try { const r = await rpc.warp('trace', { out: name }); if (!stop) setTrace(r.reply ?? {}) } catch { /* старое ядро панели: журнала нет */ } }
      if (!stop) t = window.setTimeout(tick, 5000)
    }
    void tick(); return () => { stop = true; clearTimeout(t) }
  }, [name, nonce])
  useEffect(() => {
    if (!job || ['done', 'failed', 'partial', 'interrupted', 'rolled_back', 'rollback_failed', 'expired', 'skipped', 'registering', 'zm_done'].includes(job.state) || job.id === 'zm') return
    const t = window.setTimeout(async () => {
      try {
        const r = await rpc.warp('job', { out: name, request_id: job.id }); const rep = r.reply ?? {}
        const bad = (rep.results ?? []).filter((x: Obj) => x.error).map((x: Obj) => `туннель ${x.member}: ${regReason(str((x.error as Obj)?.message) || str((x.error as Obj)?.code))}`)
        const started = (rep.results ?? []).some((x: Obj) => x.state === 'registration_started')
        setJob({ ...job, state: started && !bad.length ? 'registering' : str(rep.state) || 'queued', text: bad.join('; ') || undefined })
        if (rep.state && rep.state !== 'queued' && rep.state !== 'running') setNonce((n) => n + 1)
      } catch (e) { setJob({ ...job, state: 'failed', text: e instanceof Error ? e.message : String(e) }) }
    }, 1500)
    return () => clearTimeout(t)
  }, [job])

  const act = async (member: number | 'all', action: string, extra: Obj = {}) => {
    if (!s?.config_rev) return
    const id = rid()
    const label = `${ACTION[action] ?? action}${member === 'all' ? ' — все' : ` — туннель ${member}`}`
    setJob({ id, label, state: 'queued' })
    try { await rpc.warp('action', { out: name, request_id: id, config_rev: s.config_rev, member, action, ...extra }) }
    catch (e) { const t = e instanceof Error ? e.message : String(e); setJob({ id, label, state: 'failed', text: /cancel_timeout/.test(t) ? 'плагин не успел остановить свой подбор — нажмите ещё раз через несколько секунд' : /busy/.test(t) ? 'уже выполняется другое ваше действие — дождитесь его окончания' : t }) }
  }
  /* Временная мера до 2.7.8: ключ как в Zapret Manager, без ядра — santa-atmo.ru, иначе реле wgcli.vercel.app,
     напрямую через WAN. По туннелю за вызов: rpcd ждёт не дольше 30 с. */
  const zmKeys = async () => {
    const all = members.length ? members.map((m) => m.member) : Array.from({ length: count }, (_, i) => i + 1)
    let list = members.length ? members.filter((m) => !m.ip).map((m) => m.member) : all
    if (!list.length) {
      if (!confirm('У всех туннелей уже есть ключ. Заменить ключи всем туннелям ключами как в ZM?')) return
      list = all
    } else if (!confirm(`Получить ключ как в Zapret Manager для туннел${list.length > 1 ? 'ей' : 'я'} ${list.join(', ')}? Ключ берётся у santa-atmo.ru или через реле wgcli.vercel.app напрямую через WAN, без проверки рукопожатия.`)) return
    const label = 'Ключи как в ZM', lines: string[] = []
    let good = 0
    for (const n of list) {
      setJob({ id: 'zm', label, state: 'running', text: `туннель ${n}${lines.length ? ` · ${lines.join('; ')}` : ''}` })
      try {
        const r = await rpc.warp('key', { out: name, member: n })
        const rep = r.reply ?? {}
        if (rep.api) { good++; lines.push(`туннель ${n}: ${rep.api}, адрес ${rep.v4}`) }
        else lines.push(`туннель ${n}: ${str(rep.text).split('\n').filter(Boolean).pop() || 'ключ не получен'}`)
      } catch (e) { lines.push(`туннель ${n}: ${e instanceof Error ? e.message : String(e)}`) }
    }
    setJob({ id: 'zm', label, state: good === list.length ? 'zm_done' : good ? 'partial' : 'failed', text: lines.join('; ') })
    setNonce((x) => x + 1)
  }
  const set = (k: string, v: unknown) => edit((d) => { const x = d.outputs![name]; if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) delete x[k]; else x[k] = v as never })
  const count = Number(o.count ?? 1)
  const transport = str(o.transport) || 'awg'
  const phase = PHASE[s?.phase ?? ''] ?? ['idle', s ? str(s.phase) || 'нет данных' : 'загрузка…']
  const members = (s?.members ?? []).map(norm)
  /* Пока ни один туннель не зарегистрирован, ядро 2.7.7 отклоняет подбор точки, переподключение и даже
     «Новые ключи» (no_active_config, job_expired): регистрация идёт только при старте warpbox. */
  const registered = members.some((m) => !!m.ip)
  /* С 2.7.8 «Новые ключи» у незарегистрированного туннеля запускают регистрацию сразу. */
  const v278 = coreAtLeast(st.state?.core.version, '2.7.8')
  const allowed = new Set((caps?.actions ?? Object.keys(ACTION)).filter((a) => registered || a === 'repair_reset' || (v278 && a === 'rotate')))
  const users = rulesUsing(st.draft, name)
  const conns = Object.entries(st.draft?.outputs ?? {}).filter(([n, x]) => n !== name && isConnection(x) && str(x.kind) !== 'warp')

  return (
    <>
      <Block title={<span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>{outTitle(name, o)}<State tone={phase[0] as never} text={phase[1]} /></span>}
        note={users.length ? `Используют правила: ${users.map((r) => str(r.name)).join(', ')}` : 'Пока ни одно правило не ведёт в WARP — выберите его в правиле.'}
        actions={w ? <>
          {transport !== 'masque' && (!registered || !s?.config_rev) && <Btn sm onClick={() => void zmKeys()} disabled={!!job && ['queued', 'running'].includes(job.state)}>Ключи как в ZM</Btn>}
          {s?.config_rev && allowed.has('repick') && <Btn sm icon="refresh" onClick={() => void act('all', 'repick', { strategy: 'improve' })}>Найти точки быстрее</Btn>}
          {s?.config_rev && allowed.has('restart') && <Btn sm onClick={() => void act('all', 'restart')}>Переподключить все</Btn>}
        </> : null}>
        {err && <div class="sr-callout bad" style={{ marginBottom: 10 }}>{/not_found/.test(err)
          ? 'WARP ещё не запущен на роутере: плагин не знает этого подключения. Так бывает, пока не загружен модуль AmneziaWG (для транспорта AWG) или настройки не применены. Загрузите модуль выше и примените настройки.'
          : /not_applied/.test(err) ? 'Настройки WARP ещё не применены: нажмите «Сохранить и применить». Если уже применяли — причина в журнале ниже.'
          : `Статус WARP недоступен: ${err}`}</div>}
        {job && (
          <div class={`sr-callout${['failed', 'rollback_failed', 'interrupted'].includes(job.state) ? ' bad' : ''}`} style={{ marginBottom: 10, display: 'flex', alignItems: 'center', gap: 10 }}>
            {['queued', 'running'].includes(job.state) && <span class="sr-spin" />}
            <span><b>{job.label}</b> — {({ queued: 'в очереди', running: 'выполняется', done: 'готово', partial: 'частично', failed: 'ошибка', rolled_back: 'не вышло, вернул прежнюю точку', rollback_failed: 'не вышло, туннель выключен', interrupted: 'прервано', unchanged: 'лучше не нашлось', skipped: 'пропущено', zm_done: 'ключи записаны, warpbox подхватит их в течение 2 минут', registering: 'регистрация запущена, итог — в журнале ниже' } as Record<string, string>)[job.state] ?? job.state}{job.text ? `: ${job.text}` : ''}</span>
            <span style={{ marginLeft: 'auto' }}><IconBtn icon="x" label="Скрыть" onClick={() => setJob(null)} /></span>
          </div>
        )}
        {s && <Steps s={s} trace={trace} transport={transport} awgLoaded={awgLoaded} />}
        <WarpLog trace={trace} problem={!!err || (!!s && s.phase !== 'ready')} open={logOpen} setOpen={(v) => { setLogOpen(v); if (v) setNonce((n) => n + 1) }} />
        <div class="sr-grid sr-grid-3">
          {(members.length ? members : Array.from({ length: count }, (_, i) => ({ member: i + 1 } as Member))).map((m) => (
            <Slot key={m.member} m={m} selected={s?.selected === m.member || (!!m.out && s?.selected === (m.out as never)) || (s?.selected == null && members.length === 1 && m.ok === true)} transport={transport} disabled={!w || !s?.config_rev || !!job && ['queued', 'running'].includes(job.state)}
              allowed={allowed} onAct={(a, x) => void act(m.member, a, x)} />
          ))}
        </div>
      </Block>

      <div class="sr-cols">
        <Block title="Туннели">
          <div class="sr-form">
            <Group label="Транспорт">
              <Seg full value={transport} disabled={!w} onChange={(v) => set('transport', v === 'awg' ? undefined : v)}
                options={[{ v: 'awg', label: 'AmneziaWG' }, ...((caps?.transports ?? ['awg', 'masque']).includes('masque') ? [{ v: 'masque', label: 'MASQUE (HTTP/3)' }] : [])]} />
            </Group>
            <div class="sr-row"><div class="sr-row-label">Сколько туннелей<small>Запасные включаются мгновенно, без подбора</small></div>
              <div class="sr-stepper">
                <button type="button" disabled={!w || count <= 1} onClick={() => set('count', count - 1 > 1 ? count - 1 : undefined)}>−</button>
                <b>{count}</b>
                <button type="button" disabled={!w || count >= 8} onClick={() => set('count', count + 1)}>+</button>
              </div>
            </div>
            <Group label="Какой туннель брать">
              <Seg full value={str(o.pick) || 'latency'} disabled={!w} onChange={(v) => set('pick', v === 'latency' ? undefined : v)}
                options={[{ v: 'latency', label: 'Самый быстрый' }, { v: 'order', label: 'По порядку' }]} />
            </Group>
            <div class="sr-row"><div class="sr-row-label">Искать точку быстрее<small>Раз в 10 минут; долгие соединения при смене рвутся</small></div>
              <Switch on={o.optimization !== false} disabled={!w} label="Оптимизация" onChange={(v) => set('optimization', v ? undefined : false)} /></div>
            <RepairField o={o} transport={transport} disabled={!w} v25={coreAtLeast(st.state?.core.version, '2.5.0')} set={(v) => set('repair', v)} />
          </div>
        </Block>
        <div class="sr-stack">
        <Block title="Страны и путь">
          <div class="sr-form">
            <Countries label="Только эти страны" hint={transport === 'masque' ? 'У MASQUE страну выбирает Cloudflare — здесь только наблюдение' : 'Пусто — любые'} value={arr(o.countries)} other={arr(o.exclude_countries)} disabled={!w} onChange={(v) => set('countries', v)} />
            <Countries label="Кроме стран" hint="Через колонию в России заблокированное не откроется" value={arr(o.exclude_countries)} other={arr(o.countries)} disabled={!w} onChange={(v) => set('exclude_countries', v)} />
            <Field label="Через другое подключение" hint="Если провайдер режет сам WARP">
              <Select disabled={!w} value={str(o.over)} onChange={(e) => set('over', (e.target as HTMLSelectElement).value)}>
                <option value="">напрямую</option>{conns.map(([n, x]) => <option key={n} value={n}>{outTitle(n, x)}</option>)}
              </Select>
            </Field>
            <div class="sr-row"><div class="sr-row-label">IPv6 через WARP</div>
              <Switch on={str(o.ipv6) !== 'off'} disabled={!w} label="IPv6" onChange={(v) => set('ipv6', v ? undefined : 'off')} /></div>
          </div>
        </Block>
        {caps?.registration_policy && 'builtin_bootstrap' in caps.registration_policy && <Registration caps={caps} />}
        </div>
      </div>
      {w && <Block title="Убрать WARP" note={users.length ? `Используют правила: ${users.map((r) => `«${str(r.name)}»`).join(', ')}` : 'Ни одно правило в WARP не ведёт'}>
        <Btn sm kind="danger" icon="trash" onClick={() => {
          const note = removalNote(st.draft, st.live, name)
          if (confirm(`Убрать WARP «${outTitle(name, o)}»? Туннели остановятся после «Сохранить и применить».${note}`)) edit((d) => { removeConnection(d, name) })
        }}>Удалить WARP</Btn>
      </Block>}
    </>
  )
}

/* «Что происходит»: путь туннеля по шагам из warp-status. Ни одного числа, которого нет в ответе ядра. */
const EVENT: Record<string, string> = {
  no_candidate: 'точки отвечают, но все отсеяны фильтром стран',
  interrupted: 'задание прервано: служба steer перезапускалась', rollback_failed: 'не удалось вернуть прежнюю точку', no_active_config: 'у туннеля ещё нет рабочей настройки: сначала должна пройти регистрация в Cloudflare',
  unchanged: 'лучшей точки не нашлось', changed: 'точка сменена', cancelled_by_apply: 'отменено применением настроек', repair_reset: 'попытки ремонта сброшены',
  registration_failed: 'регистрация не удалась', registration_started: 'регистрация запущена вручную', register_outcome_unknown: 'регистрация: ответ Cloudflare потерян, следующая попытка — с новым ключом', enrollment_failed: 'Cloudflare не включил устройство',
  no_candidate_country: 'точки отвечают, но все отсеяны фильтром стран', geo_rejected: 'сайты видят страну из «Кроме стран»', geo_unknown: 'страна выхода ещё не проверена',
  key_rejected: 'Cloudflare не принимает ключ туннеля',
  underlay_unavailable: 'выбранное подключение не открывает Cloudflare', wan_unavailable: 'нет связи с Cloudflare',
  verification_unavailable: 'ключ получен, но точки WARP не ответили на рукопожатие', key_not_accepted: 'точки WARP не приняли выданный ключ',
  rate_limited: 'лимит регистраций исчерпан (роутер делает не больше 12 в сутки и не чаще раза в 2 минуты, или Cloudflare ответил 429), попробует позже', io_error: 'ошибка записи на роутере', job_deadline: 'задание не уложилось во время',
}
/** Причина ядра «код: что пробовалось» → понятный текст и подробности (адреса и ответы, без ключей). */
export function regReason(reason: string): string {
  const i = reason.indexOf(': ')
  const code = i > 0 ? reason.slice(0, i) : reason
  const text = EVENT[code]
  if (!text) return reason
  return i > 0 ? `${text} (${reason.slice(i + 2)})` : text
}
const JUNK: Record<string, string> = { zm: 'ZM 4/40/70', ZM: 'ZM 4/40/70', wide: 'широкий 8/50/1000', small: 'мелкий 16/8/80' }
type Tone = 'ok' | 'warn' | 'bad' | 'idle'
const ago = (sec: number) => sec < 90 ? `${Math.round(sec)} с назад` : sec < 5400 ? `${Math.round(sec / 60)} мин назад` : `${Math.round(sec / 3600)} ч назад`
const kb = (n: number) => n < 1024 ? `${n} Б` : `${(n / 1024).toFixed(1)} КБ`
function memberSteps(r: any, transport: string, awgLoaded?: boolean, last?: string, now?: string): { tone: Tone; what: string; why?: string }[] {
  const mt = r?.metrics ?? {}, ep = r?.endpoint ?? {}, g = r?.geo ?? {}
  const tx = Number(mt.tx_bytes ?? 0), rx = Number(mt.rx_bytes ?? 0), hs = mt.handshake_age_s
  const reason = str(r?.reason)
  const out: { tone: Tone; what: string; why?: string }[] = []
  if (transport !== 'masque') out.push(awgLoaded === false ? { tone: 'bad', what: 'Модуль AmneziaWG не загружен', why: 'Без него туннель не поднять. Установите модуль кнопкой выше.' }
    : { tone: awgLoaded ? 'ok' : 'idle', what: awgLoaded ? 'Модуль AmneziaWG загружен' : 'Модуль AmneziaWG: проверяю' })
  const regBad = /regist|enroll|rate_limited|outcome|underlay|wan_unavailable|verification|key_not_accepted/.test(reason)
  const via = r?.registration?.via === 'bootstrap' ? '. Ключ получен через загрузочный туннель' : ''
  out.push(ep.ip ? { tone: 'ok', what: 'Устройство зарегистрировано в Cloudflare', why: `Точка входа ${ep.ip}${ep.port ? ':' + ep.port : ''}${via}` }
    : regBad ? { tone: 'bad', what: 'Регистрация в Cloudflare не прошла', why: regReason(reason) }
    : r?.registration?.api ? { tone: 'warn', what: 'Ключ есть, точка входа ещё не выбрана', why: now ? `Сейчас: ${now}` : 'warpbox ищет отвечающую точку Cloudflare' }
    : { tone: 'idle', what: 'Регистрация в Cloudflare: ждёт', why: now ? `Сейчас: ${now}` : undefined })
  if (!ep.ip) return out
  if (hs != null) out.push({ tone: Number(hs) > 180 ? 'warn' : 'ok', what: 'Cloudflare отвечает', why: `Последнее рукопожатие ${ago(Number(hs))}` })
  else if (r.reason === 'key_rejected' || last === 'key_rejected') out.push({ tone: 'bad', what: 'Cloudflare не принимает ключ этого туннеля', why: `Точка исправна: ей отвечает ключ разведки, а ключу туннеля нет. Плагин сам получает новый ключ всеми путями (напрямую, через другие подключения, через ReCheck) и проверяет его рукопожатием${r.registration?.api ? `; текущий ключ получен через ${r.registration.api}` : ''}.` })
  else if (last === 'reregistered') out.push({ tone: 'ok', what: 'Получен новый ключ, Cloudflare его принял', why: r.registration?.via ? `Регистрация прошла через «${r.registration.via}».` : undefined })
  else if (last === 'rollback_failed' && tx > 0 && rx === 0 && r.registration && !r.registration.verified) out.push({ tone: 'bad', what: 'Ключ туннеля, похоже, не принят Cloudflare', why: 'Подбор находит отвечающие точки, но этому туннелю ни одна не отвечает. Ключ не проверен рукопожатием. Нажмите «Новые ключи»: плагин получит ключ всеми путями и примет только тот, что ответит.' })
  else if (last === 'no_candidate' || reason === 'no_candidate_country') out.push({ tone: 'bad', what: 'Подходящих точек нет: все отсеяны фильтром стран', why: 'Разведка нашла точки, Cloudflare на них отвечает, но через каждую сайты видят страну из «Кроме стран» (сейчас Cloudflare выдаёт российские адреса выхода). Ослабьте фильтр стран ниже — или WARP подождёт, пока появятся подходящие точки; старая точка до тех пор молчит.' })
  else if (tx > 0 && rx === 0) out.push({ tone: 'bad', what: 'Cloudflare не отвечает на рукопожатие', why: `Роутер отправил ${kb(tx)}, в ответ не пришло ни байта. Так бывает, когда провайдер режет WireGuard к Cloudflare: попробуйте транспорт MASQUE или «Через другое подключение» ниже.` })
  else out.push({ tone: 'idle', what: 'Рукопожатие с Cloudflare: жду ответа', why: now ? `Сейчас: ${now}` : undefined })
  const disguise = [r?.mask && `маска ${r.mask}`, r?.junk_profile && `набор ${JUNK[str(r.junk_profile)] ?? r.junk_profile}`].filter(Boolean).join(' · ')
  if (hs == null && disguise) out[out.length - 1].why = `${out[out.length - 1].why ?? ''}${out[out.length - 1].why ? ' ' : ''}Сейчас: ${disguise}. Если точка молчит, плагин сам перебирает маски и наборы.`
  if (hs == null) return out
  if (r?.mask || r?.junk_profile) out.push({ tone: 'ok', what: 'Маскировка AmneziaWG', why: [r.mask && `маска ${r.mask}`, r.junk_profile && `набор ${JUNK[str(r.junk_profile)] ?? r.junk_profile}`].filter(Boolean).join(' · ') })
  if (r?.reason === 'ru_colo_fallback') out.push({ tone: 'warn', what: str(r.reason_message) || 'Работает через Россию', why: 'Зарубежной точки сейчас нет, держу российскую, чтобы WARP не пропадал. Зарубежную ищу на следующем круге. Заблокированные сайты через неё могут не открыться' })
  if (reason === 'geo_rejected' || g.verdict === 'rejected') out.push({ tone: 'bad', what: 'Сайты видят страну из «Кроме стран»', why: `Через эту точку сайты видят ${g.seen_country ?? 'неподходящую страну'}${g.colo ? ` (колония ${g.colo})` : ''}. Туннель держу в резерве, трафик через него не пускаю. Плагин ищет другую точку; если таких нет, ослабьте фильтр стран.` })
  else if (reason === 'geo_unknown') out.push({ tone: 'warn', what: 'Страна выхода ещё не проверена', why: 'При фильтре стран туннель включается только после проверки, какую страну видят сайты. Проверка идёт через сам туннель раз в несколько минут.' })
  // WARP отдаёт сайтам страну абонента, а не колонии: из России это RU даже через Стокгольм. Сам туннель
  // исправен, но гео-блоки России через него не обходятся — говорим прямо, чтобы не искали поломку.
  if (str(g.seen_country) === 'RU' && g.colo && !['DME', 'SVX', 'LED', 'KJA', 'REN', 'OVB', 'KZN', 'AER', 'VVO'].includes(str(g.colo)))
    out.push({ tone: 'warn', what: 'Сайты видят Россию', why: `Узел ${g.colo} зарубежный, но Cloudflare сообщает сайтам вашу страну — RU. Блокировки провайдера WARP обходит, а сервисы, которые сами закрыты для России, через него не откроются: для них выберите в правиле другое подключение.` })
  out.push(g.colo || g.seen_country ? { tone: 'ok', what: 'Трафик идёт через WARP', why: [g.colo && `колония ${g.colo}`, g.seen_country && `сайты видят страну ${g.seen_country}`].filter(Boolean).join(', ') }
    : { tone: 'idle', what: 'Проверяю, куда выходит трафик' })
  return out
}
/** Последняя содержательная строка журнала: на ней warpbox и стоит. Предупреждение важнее последней «info». */
/** Строки журнала после последнего запуска warpbox: что было до перезапуска, к нынешнему состоянию не относится. */
export function sinceStart(log: LogLine[]): LogLine[] {
  for (let i = log.length - 1; i >= 0; i--) if (/^supervise: warp \S+ запущен/.test(log[i].text)) return log.slice(i)
  return log
}
function lastWord(t: Trace | null): LogLine | undefined {
  const log = sinceStart(t?.log ?? [])
  const tail = log.slice(-6)
  return [...tail].reverse().find((l) => l.level !== 'info') ?? log[log.length - 1]
}
/** Шаг про сам процесс warpbox: плагин ядра загружен, процесс жив, иначе — почему нет. */
function processStep(s: any, t: Trace | null): { tone: Tone; what: string; why?: string } | null {
  const pl = t?.plugin, h = t?.helper
  if (pl && pl.state && pl.state !== 'enabled') return { tone: 'bad', what: 'Плагин warpbox не загрузился в ядро', why: `${pl.why ?? 'причина не сообщена'}. Переустановите плагин в «Настройки» → «Плагины ядра» (версия должна совпадать с ядром${pl.version ? `, сейчас ${pl.version}` : ''}).` }
  if (s?.phase === 'stopped' || (h && h.pid === 0)) return { tone: 'bad', what: 'Процесс warpbox не запущен', why: h?.why ? `Остановился: ${h.why}` : lastWord(t)?.text ? `Последнее в журнале: ${lastWord(t)!.text}` : 'Супервизор ядра его не держит. Нажмите «Сохранить и применить» или посмотрите журнал ниже.' }
  const regd = (s?.members ?? []).some((m: any) => m?.endpoint?.ip || m?.ip)
  if (!regd && s?.repair?.mode === 'off') return { tone: 'bad', what: 'Ремонт выключен, а ни один туннель не зарегистрирован', why: 'С режимом «не чинить» warpbox после неудачного старта больше не пробует получить ключи. Ниже в «Если туннель сломался» выберите «чинить через 5 минут» и примените.' }
  if (s?.phase === 'starting') return { tone: 'idle', what: 'warpbox запускается', why: lastWord(t)?.text ? `Сейчас: ${lastWord(t)!.text}` : 'Регистрирует устройства и подбирает точки входа, обычно до минуты.' }
  if (h?.why) return { tone: 'warn', what: 'warpbox сообщил о проблеме', why: h.why }
  return null
}
function Steps({ s, trace, transport, awgLoaded }: { s: any; trace: Trace | null; transport: string; awgLoaded?: boolean }) {
  const raw: any[] = Array.isArray(s.members) ? s.members : []
  const proc = processStep(s, trace)
  const cur = s.phase !== 'ready' ? lastWord(trace)?.text : undefined
  const now = Number(s.sampled_at) || Date.now() / 1000
  const events: { at: number; member: number; code: string; args?: Obj }[] = (s.repair?.events ?? []).slice(0, 8)
  const ico: Record<Tone, string> = { ok: 'check', warn: 'info', bad: 'shield', idle: 'info' }
  return (
    <div class="sr-steps">
      <div class="sr-steps-head"><b>Что происходит</b>{s.active_job ? <span class="sr-state"><span class="sr-spin" />идёт задание</span> : <span class="sr-muted sr-small">обновляется каждые 5 секунд</span>}</div>
      {proc && <MemberSteps title="Плагин WARP" steps={[proc]} ico={ico} />}
      {raw.map((r) => {
        const row: RepairRow | undefined = (s.repair?.members ?? []).find((x: any) => x.member === r.member)
        const dev = str(r.device) || str(r.out), own = dev ? [...sinceStart(trace?.log ?? [])].reverse().find((l) => l.text.includes(`${dev}:`) || l.text.includes(`член ${dev}:`)) : undefined
        const steps = memberSteps(r, transport, awgLoaded, row?.last_result, (r.health !== 'healthy' ? own?.text : undefined) ?? cur)
        const rep = repairStep(row, s.repair?.max_attempts)
        if (rep) steps.push(rep)
        return <MemberSteps key={r.member} title={raw.length > 1 ? `Туннель ${r.member}` : 'Туннель'} steps={steps} ico={ico} />
      })}
      {events.length > 0 && (
        <details class="sr-steps-log"><summary>Последние события</summary>
          {events.map((e, i) => <div key={i} class="sr-small"><span class="sr-muted">{ago(Math.max(0, now - e.at))}</span> · туннель {e.member}: {EVENT[e.code] ?? e.code}{argText(e.args)}</div>)}
        </details>
      )}
    </div>
  )
}

function Slot({ m, selected, transport, disabled, allowed, onAct }: { m: Member; selected: boolean; transport: string; disabled: boolean; allowed: Set<string>; onAct: (a: string, extra?: Obj) => void }) {
  const [menu, setMenu] = useState(false)
  const ph = PHASE[m.phase ?? ''] ?? (m.ok === true ? PHASE.ready : m.ok === false ? PHASE.failed : ['idle', 'нет данных'])
  const capsOf = (m.capabilities ?? Object.keys(ACTION)).filter((a) => allowed.has(a) && ACTION[a] && (a !== 'unpin' || m.pinned))
  const country = m.seen_country || m.colo_country
  return (
    <div class={`sr-tile sr-conn2${selected ? ' on' : ''}${ph[0] === 'bad' ? ' is-bad' : ''}`}>
      <div class="sr-conn2-head">
        <span class="sr-ico" style={{ background: '#f38020' }}>{country || 'CF'}</span>
        <div class="sr-conn2-id">
          <div class="sr-tile-name">Туннель {m.member}{selected && <span class="sr-badge" style={{ marginLeft: 6 }}>сейчас</span>}{m.pinned && <span class="sr-badge" style={{ marginLeft: 6 }}>закреплён</span>}</div>
          <div class="sr-tile-sub">{m.ip ? `${m.ip}:${m.port ?? ''}` : ' '}</div>
        </div>
        {capsOf.length > 0 && (
          <span class="sr-above" style={{ position: 'relative' }}>
            <IconBtn icon="settings" label="Действия" disabled={disabled} onClick={() => setMenu(!menu)} />
            {menu && (
              <div class="sr-menu" onMouseLeave={() => setMenu(false)}>
                {capsOf.map((a) => <button type="button" key={a} onClick={() => { setMenu(false); if (a !== 'rotate' || confirm('Новые ключи: регистрация нового устройства WARP. Не чаще раза в сутки на туннель. Продолжить?')) onAct(a, a === 'repick' ? { strategy: 'repair' } : {}) }}>{ACTION[a]}</button>)}
              </div>
            )}
          </span>
        )}
      </div>
      <div class="sr-conn2-facts">
        <span class="sr-proto">{transport === 'masque' ? 'MASQUE' : 'AmneziaWG'}</span>
        {m.colo && <span>колония {m.colo}{m.colo_country && m.colo_country !== m.seen_country ? ` (${m.colo_country})` : ''}</span>}
        {m.loss != null && m.loss > 0 && <span>потери {m.loss}%</span>}
        {m.reason === 'ru_colo_fallback' && <span>запасной, через Россию</span>}
      </div>
      <div class="sr-tile-foot">
        <State tone={ph[0] as never} text={m.rtt_ms != null ? `${ph[1]} · ${m.rtt_ms} мс` : ph[1]} />
        {country && <span title={m.exit_ip ? `Адрес выхода ${m.exit_ip}` : undefined}>сайты видят {country}</span>}
      </div>
    </div>
  )
}


/* Когда чинить. 2.5: legacy у AWG — пауза 300 с (как в Zapret-Manager), scheduled — любая 1–10800 с, до 4 попыток:
   две смены точки, затем новые ключи; после четвёртой — повтор раз в сутки. 2.4.x знает только 1800/3600/10800. */
const DELAYS_25: [number, string][] = [[300, '5 минут'], [900, '15 минут'], [1800, '30 минут'], [3600, 'час'], [10800, '3 часа']]
const DELAYS_24: [number, string][] = [[1800, '30 минут'], [3600, 'час'], [10800, '3 часа']]
function RepairField({ o, transport, disabled, v25, set }: { o: Obj; transport: string; disabled: boolean; v25: boolean; set: (v: Obj | undefined) => void }) {
  const r = (o.repair as Obj | undefined) ?? {}
  const mode = str(r.mode) || 'legacy'
  const delays = v25 ? DELAYS_25 : DELAYS_24
  const value = mode === 'scheduled' ? `s${r.delay_s ?? 1800}` : mode
  const known = value === 'legacy' || value === 'off' || delays.some(([d]) => `s${d}` === value)
  const legacyText = v25 && transport !== 'masque' ? 'через 5 минут, как в Zapret-Manager' : 'сразу'
  return (
    <Field label="Если туннель сломался" hint={v25 && mode !== 'off' ? 'Две попытки сменить точку, затем новые ключи. После четырёх неудач повтор раз в сутки' : undefined}>
      <Select disabled={disabled} value={value} onChange={(e) => {
        const v = (e.target as HTMLSelectElement).value
        set(v === 'legacy' ? undefined : v === 'off' ? { mode: 'off' } : { mode: 'scheduled', delay_s: Number(v.slice(1)) })
      }}>
        <option value="legacy">чинить {legacyText}</option>
        {delays.filter(([d]) => !(v25 && transport !== 'masque' && d === 300)).map(([d, t]) => <option key={d} value={`s${d}`}>чинить через {t}</option>)}
        {!known && <option value={value}>чинить через {Math.round(Number(r.delay_s) / 60)} мин</option>}
        <option value="off">не чинить, только переключиться на запасной</option>
      </Select>
    </Field>
  )
}

/* Регистрация (warpbox 2.5): встроенный загрузочный профиль Zapret-Manager помогает получить ключ, когда API Cloudflare режут. */
function Registration({ caps }: { caps: Caps }) {
  const w = canWrite()
  const [on, setOn] = useState(caps.registration_policy?.builtin_bootstrap !== false)
  const [ext, setExt] = useState(caps.registration_policy?.fallback === 'allow_external_key')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const src = caps.bootstrap_profile
  const save = async (policy: Obj, done: () => void) => {
    setBusy(true); setErr('')
    try { await rpc.pluginSet('warpbox', { registration_policy: policy }); done() }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  const toggle = (v: boolean) => save({ builtin_bootstrap: v }, () => setOn(v))
  const toggleExt = (v: boolean) => save({ fallback: v ? 'allow_external_key' : 'local_key_only' }, () => setExt(v))
  return (
    <Block title="Регистрация">
      <div class="sr-form">
        <Row label="Загрузочный туннель" hint={src === 'file' ? 'Используется ваш профиль /etc/steer/warp/bootstrap.reg. Он важнее встроенного'
          : 'Если API Cloudflare недоступно напрямую и через другие подключения, плагин поднимает временный туннель на общем ключе из Zapret-Manager и регистрирует через него ваш собственный ключ. Ваш трафик через него не идёт'}>
          <Switch on={src === 'file' || on} disabled={!w || busy || src === 'file'} label="Загрузочный туннель" onChange={(v) => void toggle(v)} />
        </Row>
        {caps.registration_policy && 'fallback' in caps.registration_policy && (
          <Row label="Готовый ключ santa-atmo.ru" hint={'Последний запас, как в Zapret Manager: если Cloudflare не выдал ключ ни напрямую, ни через реле, подключения и загрузочный туннель, плагин берёт готовую регистрацию у генератора santa-atmo.ru. Ключ создан чужим сервером, и его владелец знает закрытый ключ туннеля. Выключено — ключ создаётся только на роутере'}>
            <Switch on={ext} disabled={!w || busy} label="Готовый ключ santa-atmo.ru" onChange={(v) => void toggleExt(v)} />
          </Row>
        )}
        {err && <div class="sr-callout bad">{err}</div>}
      </div>
    </Block>
  )
}

const at = (t: number) => {
  const d = new Date(t * 1000), now = new Date()
  const hm = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === now.toDateString() ? `в ${hm}` : `${d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })} в ${hm}`
}
/** Строка о ремонте члена: какой шаг, что он делает и когда следующий. Без чисел, которых нет в ответе ядра. */
export function repairStep(row: RepairRow | undefined, max: number | undefined): { tone: Tone; what: string; why?: string } | null {
  if (!row || (!row.stage && !row.attempts && !row.next_attempt_at)) return null
  const lim = max ?? 4
  const stage = row.stage ?? 0
  const kind = stage >= 3 ? 'новые ключи и другая точка' : 'другая точка, ключ прежний'
  const next = row.daily_retry_at ?? row.next_attempt_at
  if (row.state === 'running') return { tone: 'warn', what: `Чиню: попытка ${stage} из ${lim}`, why: kind }
  if (row.daily_retry_at && (row.attempts ?? 0) >= lim)
    return { tone: 'bad', what: `${lim} попытки не помогли`, why: `Следующая попытка ${at(row.daily_retry_at)}. Кнопка «Сбросить попытки ремонта» в меню туннеля начнёт заново сейчас` }
  if (stage && next) return { tone: 'warn', what: `Починка: попытка ${stage} из ${lim} ${at(next)}`, why: kind }
  return null
}

/* Здоровый туннель — одна строка: «всё в порядке» и главное из последнего шага. Шаги раскрываются по нажатию.
   Туннель с проблемой показывает шаги сразу: там и объяснение, и что делать. */
function MemberSteps({ title, steps, ico }: { title: string; steps: { tone: Tone; what: string; why?: string }[]; ico: Record<Tone, string> }) {
  const bad = steps.filter((x) => x.tone !== 'ok')
  const good = steps.filter((x) => x.tone === 'ok')
  const [open, setOpen] = useState(false)
  const list = (xs: typeof steps) => xs.map((x, i) => (
    <div key={i} class={`sr-check sr-check-${x.tone}`}>
      <span class="sr-check-ico"><Icon name={ico[x.tone]} size={16} /></span>
      <div><div class="sr-check-what">{x.what}</div>{x.why && <div class="sr-check-why">{x.why}</div>}</div>
    </div>
  ))
  const last = good[good.length - 1]
  const tone = bad.some((x) => x.tone === 'bad') ? 'bad' : bad.length ? 'warn' : 'ok'
  /* Свёрнутая строка: здоровый туннель целиком или исправные шаги проблемного. Проблемы видны всегда. */
  return (
    <div>
      <button type="button" class="sr-steps-sum" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span class={`sr-dot ${tone}`} /><span class="sr-steps-sum-t">{title}</span>
        <span class="sr-muted">{bad.length ? `${good.length ? `${good.length} ${good.length === 1 ? 'шаг' : good.length < 5 ? 'шага' : 'шагов'} в порядке` : ''}` : `в порядке${last?.why ? ` · ${last.why}` : ''}`}</span>
        {good.length > 0 && <Icon name="chevron" size={16} />}
      </button>
      {open && list(good)}
      {list(bad)}
    </div>
  )
}

/** Аргументы события ремонта (точка, страна, попытка) — без ключей. */
function argText(a?: Obj): string {
  const xs = Object.entries(a ?? {}).filter(([k, v]) => v != null && v !== '' && !/key|token|secret|priv/i.test(k) && typeof v !== 'object').map(([k, v]) => `${k} ${v}`)
  return xs.length ? ` (${xs.join(', ')})` : ''
}

/* Журнал warpbox и супервизора по этому выходу: по нему видно, на каком шаге всё встало.
   При проблеме открыт сразу, на исправном WARP свёрнут и подгружается по открытию. */
function WarpLog({ trace, problem, open, setOpen }: { trace: Trace | null; problem: boolean; open: boolean; setOpen: (v: boolean) => void }) {
  const log = trace?.log ?? []
  const shown = open || problem
  const tone: Record<string, string> = { warn: 'var(--an-warn-ink)', error: 'var(--an-danger-ink)' }
  return (
    <details class="sr-steps-log" open={shown} style={{ marginBottom: 12 }} onToggle={(e) => { const v = (e.currentTarget as HTMLDetailsElement).open; if (v !== shown) setOpen(v) }}>
      <summary>Журнал warpbox{log.length ? ` · ${log.length} ${log.length === 1 ? 'строка' : log.length < 5 ? 'строки' : 'строк'}` : ''}</summary>
      {!trace ? <div class="sr-small sr-muted">загружаю…</div>
        : trace.logread === false ? <div class="sr-small sr-muted">Системный журнал недоступен (нет logread). Посмотрите вручную: logread | grep -i warp</div>
        : !log.length ? <div class="sr-small sr-muted">warpbox пока ничего не писал в журнал. Если WARP так и не запускается, нажмите «Сохранить и применить».</div>
        : <div class="sr-mono" style={{ fontSize: 12, maxHeight: 320, overflow: 'auto', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>
            {log.map((l, i) => <div key={i} style={l.level !== 'info' ? { color: tone[l.level] } : undefined}><span class="sr-muted">{l.at}</span> {l.text}</div>)}
          </div>}
    </details>
  )
}
