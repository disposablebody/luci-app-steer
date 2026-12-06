import { AwgNotice, useAwg } from '../ui/AwgNeed'
import { useEffect, useState } from 'preact/hooks'
import { Icon } from '../icons'
import { canWrite, edit, useStore } from '../store'
import { arr, isConnection, outTitle, safeId, str, uniqueKey } from '../model'
import { rpc, type Obj } from '../rpc'
import { Block, Btn, Field, IconBtn, Page, Seg, State, SvcIco, Switch, Group } from '../ui/kit'
import { Select } from '../ui/Select'
import { Countries } from '../ui/Countries'
import { removalNote, removeConnection, rulesUsing } from '../route'

/* Ответ warp-status (docs/warp-owner.md ядра): читаем осторожно — незамеренное приходит null. */
type Member = {
  member: number; phase?: string; ok?: boolean | null; ip?: string | null; port?: number | null; seen_country?: string | null; colo?: string | null
  colo_country?: string | null; rtt_ms?: number | null; loss?: number | null; pinned?: boolean; capabilities?: string[]; rx?: string; tx?: string
  out?: string; exit_ip?: string | null; reason?: string | null
}
/* Настоящий warp-status ядра: health, endpoint{ip,port}, geo{colo,colo_country,seen_country,ip}, pin, metrics.
   Сводим к плоскому виду карточки; плоские поля старого черновика тоже понимаем. */
const HEALTH: Record<string, string> = { healthy: 'ready', degraded: 'degraded', starting: 'starting', probing: 'starting', unhealthy: 'failed', dead: 'failed', down: 'failed', failed: 'failed', stopped: 'stopped' }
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
type Caps = { actions?: string[]; transports?: string[]; repair_modes?: string[] }

const PHASE: Record<string, [string, string]> = {
  ready: ['ok', 'работает'], degraded: ['warn', 'частично'], starting: ['idle', 'запускается'], failed: ['bad', 'не работает'],
  stopped: ['idle', 'остановлен'], not_applied: ['idle', 'не применён'],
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
      <div class="sr-callout">Нужен плагин ядра <b>warpbox</b>: <span class="sr-mono">steer plugin install warpbox</span>. Ставится в «Настройки».</div>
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
      {!warps.length && (
        <Block title="Включить WARP">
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
  useEffect(() => {
    let stop = false, t = 0
    const tick = async () => {
      try { const r = await rpc.warp('status', { out: name }); if (!stop) { setS(r.reply ?? {}); setErr('') } } catch (e) { if (!stop) setErr(e instanceof Error ? e.message : String(e)) }
      if (!stop) t = window.setTimeout(tick, 5000)
    }
    void tick(); return () => { stop = true; clearTimeout(t) }
  }, [name, nonce])
  useEffect(() => {
    if (!job || ['done', 'failed', 'partial', 'interrupted', 'rolled_back', 'rollback_failed', 'expired'].includes(job.state)) return
    const t = window.setTimeout(async () => {
      try {
        const r = await rpc.warp('job', { out: name, request_id: job.id }); const rep = r.reply ?? {}
        const bad = (rep.results ?? []).filter((x: Obj) => x.error).map((x: Obj) => `туннель ${x.member}: ${str((x.error as Obj)?.message) || str((x.error as Obj)?.code)}`)
        setJob({ ...job, state: str(rep.state) || 'queued', text: bad.join('; ') || undefined })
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
  const set = (k: string, v: unknown) => edit((d) => { const x = d.outputs![name]; if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) delete x[k]; else x[k] = v as never })
  const count = Number(o.count ?? 1)
  const transport = str(o.transport) || 'awg'
  const phase = PHASE[s?.phase ?? ''] ?? ['idle', s ? str(s.phase) || 'нет данных' : 'загрузка…']
  const members = (s?.members ?? []).map(norm)
  const allowed = new Set(caps?.actions ?? Object.keys(ACTION))
  const users = rulesUsing(st.draft, name)
  const conns = Object.entries(st.draft?.outputs ?? {}).filter(([n, x]) => n !== name && isConnection(x) && str(x.kind) !== 'warp')
  const repair = (o.repair as Obj | undefined) ?? {}
  const repairV = str(repair.mode) === 'scheduled' ? `s${repair.delay_s ?? 1800}` : str(repair.mode) || 'legacy'

  return (
    <>
      <Block title={<span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>{outTitle(name, o)}<State tone={phase[0] as never} text={phase[1]} /></span>}
        note={users.length ? `Используют правила: ${users.map((r) => str(r.name)).join(', ')}` : 'Пока ни одно правило не ведёт в WARP — выберите его в правиле.'}
        actions={w && s?.config_rev ? <>
          {allowed.has('repick') && <Btn sm icon="refresh" onClick={() => void act('all', 'repick', { strategy: 'improve' })}>Найти точки быстрее</Btn>}
          {allowed.has('restart') && <Btn sm onClick={() => void act('all', 'restart')}>Переподключить все</Btn>}
        </> : null}>
        {err && <div class="sr-callout bad" style={{ marginBottom: 10 }}>Статус WARP недоступен: {err}</div>}
        {job && (
          <div class={`sr-callout${['failed', 'rollback_failed', 'interrupted'].includes(job.state) ? ' bad' : ''}`} style={{ marginBottom: 10, display: 'flex', alignItems: 'center', gap: 10 }}>
            {['queued', 'running'].includes(job.state) && <span class="sr-spin" />}
            <span><b>{job.label}</b> — {({ queued: 'в очереди', running: 'выполняется', done: 'готово', partial: 'частично', failed: 'ошибка', rolled_back: 'не вышло, вернул прежнюю точку', rollback_failed: 'не вышло, туннель выключен', interrupted: 'прервано', unchanged: 'лучше не нашлось' } as Record<string, string>)[job.state] ?? job.state}{job.text ? `: ${job.text}` : ''}</span>
            <span style={{ marginLeft: 'auto' }}><IconBtn icon="x" label="Скрыть" onClick={() => setJob(null)} /></span>
          </div>
        )}
        {s && <Steps s={s} transport={transport} awgLoaded={awgLoaded} />}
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
            <Field label="Если туннель сломался">
              <Select disabled={!w} value={repairV} onChange={(e) => {
                const v = (e.target as HTMLSelectElement).value
                set('repair', v === 'legacy' ? undefined : v === 'off' ? { mode: 'off' } : { mode: 'scheduled', delay_s: Number(v.slice(1)) })
              }}>
                <option value="legacy">чинить сразу</option><option value="s1800">чинить через 30 минут</option><option value="s3600">через час</option>
                <option value="s10800">через 3 часа</option><option value="off">не чинить, только переключиться на запасной</option>
              </Select>
            </Field>
          </div>
        </Block>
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
  interrupted: 'задание прервано: служба steer перезапускалась', rollback_failed: 'не удалось вернуть прежнюю точку', no_active_config: 'нет действующей настройки: WARP ещё не применён',
  unchanged: 'лучшей точки не нашлось', changed: 'точка сменена', cancelled_by_apply: 'отменено применением настроек', repair_reset: 'попытки ремонта сброшены',
  registration_failed: 'регистрация не удалась', register_outcome_unknown: 'регистрация: ответ Cloudflare потерян', enrollment_failed: 'Cloudflare не включил устройство',
  rate_limited: 'Cloudflare ограничил частоту регистраций, попробует позже', io_error: 'ошибка записи на роутере', job_deadline: 'задание не уложилось во время',
}
const JUNK: Record<string, string> = { zm: 'ZM 4/40/70', ZM: 'ZM 4/40/70', wide: 'широкий 8/50/1000', small: 'мелкий 16/8/80' }
type Tone = 'ok' | 'warn' | 'bad' | 'idle'
const ago = (sec: number) => sec < 90 ? `${Math.round(sec)} с назад` : sec < 5400 ? `${Math.round(sec / 60)} мин назад` : `${Math.round(sec / 3600)} ч назад`
const kb = (n: number) => n < 1024 ? `${n} Б` : `${(n / 1024).toFixed(1)} КБ`
function memberSteps(r: any, transport: string, awgLoaded?: boolean, last?: string): { tone: Tone; what: string; why?: string }[] {
  const mt = r?.metrics ?? {}, ep = r?.endpoint ?? {}, g = r?.geo ?? {}
  const tx = Number(mt.tx_bytes ?? 0), rx = Number(mt.rx_bytes ?? 0), hs = mt.handshake_age_s
  const reason = str(r?.reason)
  const out: { tone: Tone; what: string; why?: string }[] = []
  if (transport !== 'masque') out.push(awgLoaded === false ? { tone: 'bad', what: 'Модуль AmneziaWG не загружен', why: 'Без него туннель не поднять. Установите модуль кнопкой выше.' }
    : { tone: awgLoaded ? 'ok' : 'idle', what: awgLoaded ? 'Модуль AmneziaWG загружен' : 'Модуль AmneziaWG: проверяю' })
  const regBad = /regist|enroll|rate_limited|outcome/.test(reason)
  out.push(ep.ip ? { tone: 'ok', what: 'Устройство зарегистрировано в Cloudflare', why: `Точка входа ${ep.ip}${ep.port ? ':' + ep.port : ''}` }
    : regBad ? { tone: 'bad', what: 'Регистрация в Cloudflare не прошла', why: EVENT[reason] ?? reason }
    : { tone: 'idle', what: 'Регистрация в Cloudflare: ждёт' })
  if (!ep.ip) return out
  if (hs != null) out.push({ tone: Number(hs) > 180 ? 'warn' : 'ok', what: 'Cloudflare отвечает', why: `Последнее рукопожатие ${ago(Number(hs))}` })
  else if (r.reason === 'key_rejected' || last === 'key_rejected') out.push({ tone: 'bad', what: 'Cloudflare не принимает ключ этого туннеля', why: `Точка исправна: ей отвечает ключ разведки, а ключу туннеля нет. Плагин сам получает новый ключ всеми путями (напрямую, через другие подключения, через ReCheck) и проверяет его рукопожатием${r.registration?.api ? `; текущий ключ получен через ${r.registration.api}` : ''}.` })
  else if (last === 'reregistered') out.push({ tone: 'ok', what: 'Получен новый ключ, Cloudflare его принял', why: r.registration?.via ? `Регистрация прошла через «${r.registration.via}».` : undefined })
  else if (last === 'rollback_failed' && tx > 0 && rx === 0 && r.registration && !r.registration.verified) out.push({ tone: 'bad', what: 'Ключ туннеля, похоже, не принят Cloudflare', why: 'Подбор находит отвечающие точки, но этому туннелю ни одна не отвечает. Ключ не проверен рукопожатием. Нажмите «Новые ключи»: плагин получит ключ всеми путями и примет только тот, что ответит.' })
  else if (last === 'no_candidate') out.push({ tone: 'bad', what: 'Подходящих точек нет: все отсеяны фильтром стран', why: 'Разведка нашла точки, Cloudflare на них отвечает, но через каждую сайты видят страну из «Кроме стран» (сейчас Cloudflare выдаёт российские адреса выхода). Ослабьте фильтр стран ниже — или WARP подождёт, пока появятся подходящие точки; старая точка до тех пор молчит.' })
  else if (tx > 0 && rx === 0) out.push({ tone: 'bad', what: 'Cloudflare не отвечает на рукопожатие', why: `Роутер отправил ${kb(tx)}, в ответ не пришло ни байта. Так бывает, когда провайдер режет WireGuard к Cloudflare: попробуйте транспорт MASQUE или «Через другое подключение» ниже.` })
  else out.push({ tone: 'idle', what: 'Рукопожатие с Cloudflare: жду ответа' })
  const disguise = [r?.mask && `маска ${r.mask}`, r?.junk_profile && `набор ${JUNK[str(r.junk_profile)] ?? r.junk_profile}`].filter(Boolean).join(' · ')
  if (hs == null && disguise) out[out.length - 1].why = `${out[out.length - 1].why ?? ''}${out[out.length - 1].why ? ' ' : ''}Сейчас: ${disguise}. Если точка молчит, плагин сам перебирает маски и наборы.`
  if (hs == null) return out
  if (r?.mask || r?.junk_profile) out.push({ tone: 'ok', what: 'Маскировка AmneziaWG', why: [r.mask && `маска ${r.mask}`, r.junk_profile && `набор ${JUNK[str(r.junk_profile)] ?? r.junk_profile}`].filter(Boolean).join(' · ') })
  out.push(g.colo || g.seen_country ? { tone: 'ok', what: 'Трафик идёт через WARP', why: [g.colo && `колония ${g.colo}`, g.seen_country && `сайты видят страну ${g.seen_country}`].filter(Boolean).join(', ') }
    : { tone: 'idle', what: 'Проверяю, куда выходит трафик' })
  return out
}
function Steps({ s, transport, awgLoaded }: { s: any; transport: string; awgLoaded?: boolean }) {
  const raw: any[] = Array.isArray(s.members) ? s.members : []
  const now = Number(s.sampled_at) || Date.now() / 1000
  const events: { at: number; member: number; code: string }[] = (s.repair?.events ?? []).slice(0, 5)
  const ico: Record<Tone, string> = { ok: 'check', warn: 'info', bad: 'shield', idle: 'info' }
  return (
    <div class="sr-steps">
      <div class="sr-steps-head"><b>Что происходит</b>{s.active_job ? <span class="sr-state"><span class="sr-spin" />идёт задание</span> : <span class="sr-muted sr-small">обновляется каждые 5 секунд</span>}</div>
      {raw.map((r) => (
        <div key={r.member}>
          {raw.length > 1 && <div class="sr-steps-member">Туннель {r.member}</div>}
          {memberSteps(r, transport, awgLoaded, (s.repair?.members ?? []).find((x: any) => x.member === r.member)?.last_result).map((x, i) => (
            <div key={i} class={`sr-check sr-check-${x.tone}`}>
              <span class="sr-check-ico"><Icon name={ico[x.tone]} size={16} /></span>
              <div><div class="sr-check-what">{x.what}</div>{x.why && <div class="sr-check-why">{x.why}</div>}</div>
            </div>
          ))}
        </div>
      ))}
      {events.length > 0 && (
        <details class="sr-steps-log"><summary>Последние события</summary>
          {events.map((e, i) => <div key={i} class="sr-small"><span class="sr-muted">{ago(Math.max(0, now - e.at))}</span> · туннель {e.member}: {EVENT[e.code] ?? e.code}</div>)}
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
      </div>
      <div class="sr-tile-foot">
        <State tone={ph[0] as never} text={m.rtt_ms != null ? `${ph[1]} · ${m.rtt_ms} мс` : ph[1]} />
        {country && <span>сайты видят: {country}{m.exit_ip ? ` · ${m.exit_ip}` : ''}</span>}
      </div>
    </div>
  )
}

