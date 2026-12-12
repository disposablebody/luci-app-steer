import { useEffect, useState } from 'preact/hooks'
import { Icon } from '../icons'
import { arr, str, uniqueKey } from '../model'
import { configError, limits } from '../recheckConfig'
import { rpc, type Json, type Obj, type RecheckOutput, type RecheckPlugin, type RecheckPresets, type RecheckPresetScore } from '../rpc'
import { canWrite, edit, useStore } from '../store'
import { Block, Btn, Field, Group, Modal, Row, Seg, State, Switch } from '../ui/kit'

/* ReCheck как плагин steer: выход `kind: recheck`. Наверху — что он делает сейчас и какой трафик в него идёт,
   ниже — что выучил, ещё ниже — настройки. Внутренности движка (PID, эпоха, очереди) — в «Расширенном». */

export type OpenRule = (v: { page: 'rule'; index: number }) => void
const counters = [['prefix_packets', 'первых пакетов проверено'], ['watch_packets', 'под наблюдением']] as const
const states = { confirmed: 'Обход подтверждён', trial: 'Пробный обход', none: 'Обход не нужен' } as const
const tones = { confirmed: 'ok', trial: 'warn', none: 'idle' } as const
/* Стадии 0.3.0: «проба» распалась на честные исходы. */
const stages: Record<string, [string, 'ok' | 'warn' | 'idle' | 'bad']> = {
  confirmed: ['Обход подтверждён', 'ok'], provisional: ['Пробный обход', 'warn'],
  handshake_only: ['Соединяется, передача не проверена', 'warn'], unfit_test: ['Проверить не удалось', 'idle'], none: ['Обход не нужен', 'idle'],
}
const kb = (n: number) => n < 1024 ? `${n} Б` : `${Math.round(n / 1024)} КиБ`
function when(at?: number | string) {
  if (!at) return ''
  if (typeof at === 'string') return at
  return new Date(at < 1e11 ? at * 1000 : at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}
/** Ядро отдаёт число адресов цели (адреса клиентам не показываем); старый ответ — список. */
const count = (v: unknown) => Array.isArray(v) ? v.length : typeof v === 'number' ? v : 0
const plural = (n: number, one: string, few: string, many: string) => { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? one : m >= 2 && m <= 4 && (h < 12 || h > 14) ? few : many }

export default function Plugin({ status, stale, open, refresh }: { status: RecheckPlugin; stale: boolean; open: OpenRule; refresh: () => Promise<void> }) {
  const st = useStore(), cfg = st.draft?.outputs ?? {}
  const [rights, setRights] = useState({ apply: false, forget: false })
  useEffect(() => {
    let active = true
    const access = (m: 'apply' | 'recheck_forget') => rpc.recheckAccess(m).then(r => r.access === true, () => false)
    Promise.all([access('apply'), access('recheck_forget')]).then(([apply, forget]) => { if (active) setRights({ apply, forget }) })
    return () => { active = false }
  }, [])
  const writable = canWrite() && !stale && !st.applying
  const editOK = writable && rights.apply
  const names = [...new Set([...Object.keys(status.outputs), ...Object.keys(cfg).filter(n => cfg[n].kind === 'recheck')])]
  if (!names.length) return (
    <Block title="ReCheck установлен, но не подключён">
      <p class="sr-small sr-sec">Подключите его и выберите, какой прямой трафик он будет проверять. До «Сохранить и применить» ничего не меняется.</p>
      <div style={{ marginTop: 12 }}><Btn kind="primary" disabled={!editOK} onClick={() => edit(d => { d.outputs ??= {}; d.outputs[uniqueKey('recheck', d.outputs)] = { kind: 'recheck', on_fail: 'direct' } })}>Подключить</Btn></div>
    </Block>
  )
  return <>{names.map(name => <Output key={name} name={name} many={names.length > 1} live={status.outputs[name]} o={cfg[name]} editOK={editOK} allowForget={writable && rights.forget} open={open} refresh={refresh} />)}</>
}

function Output({ name, many, live, o, editOK, allowForget, open, refresh }: { name: string; many: boolean; live?: RecheckOutput; o?: Obj; editOK: boolean; allowForget: boolean; open: OpenRule; refresh: () => Promise<void> }) {
  const st = useStore()
  const rules = (st.draft?.rules ?? []).map((r, i) => ({ r, i })).filter(({ r }) => str(r.out) === name)
  const sites = live?.sites ?? []
  const fixed = sites.filter(s => s.state !== 'none').length
  /* steer 2.5.0: движок жив, но не ответил панели за 5 с — это не «не запущен». Трафик при этом идёт. */
  const slow = live?.info_error === 'unavailable'
  const tone = !live ? 'idle' : slow ? 'warn' : live.up === false ? 'bad' : live.up ? 'ok' : 'idle'
  const text = !live ? 'появится после применения' : slow ? 'движок не ответил за 5 с' : live.up === false ? (live.info_error === 'not_running' ? 'движок не запущен' : 'не работает') : live.up ? 'работает' : 'состояние неизвестно'
  const propose = (all: boolean) => {
    let index = 0
    edit(d => { d.rules ??= []; index = d.rules.push({ name: 'Под DPI через ReCheck', out: name, to: all ? ['all'] : [] }) - 1 })
    open({ page: 'rule', index })
  }
  return <>
    <Block title={many ? `ReCheck · ${name}` : 'Сейчас'} actions={<State tone={tone} text={text} />}>
      {slow && <div class="sr-callout" style={{ marginBottom: 12 }}>Движок занят и не успел ответить панели. Трафик через ReCheck идёт как обычно, сведения обновятся при следующем опросе. Если так держится несколько минут, перезапустите ядро в «Настройках»</div>}
      {live?.counters && <div class="sr-rc-metrics">
        <div><b>{sites.length.toLocaleString('ru-RU')}</b><small>{plural(sites.length, 'сайт изучен', 'сайта изучено', 'сайтов изучено')}</small></div>
        <div><b>{fixed.toLocaleString('ru-RU')}</b><small>с обходом</small></div>
        {counters.map(([k, label]) => <div key={k}><b>{live.counters?.[k]?.toLocaleString('ru-RU') ?? '—'}</b><small>{label}</small></div>)}
      </div>}
      <div class="sr-rc-rules">
        <span class="sr-small sr-sec">Через ReCheck идёт</span>
        {rules.length ? <div class="sr-chips">{rules.map(({ r, i }) => <button type="button" key={i} class="sr-chip sr-chip-btn" onClick={() => open({ page: 'rule', index: i })}>{str(r.name) || `Правило ${i + 1}`}{r.to === 'all' || arr(r.to).includes('all') ? <span class="sr-muted"> · весь остальной трафик</span> : null}</button>)}</div>
          : <>
            <p class="sr-small sr-muted">Пока ничего: ни одно правило не ведёт в ReCheck.</p>
            <div class="sr-rc-actions"><Btn sm disabled={!editOK} onClick={() => propose(false)}>Выбрать сервисы</Btn><Btn sm disabled={!editOK} onClick={() => propose(true)}>Весь остальной прямой трафик</Btn></div>
          </>}
      </div>
    </Block>
    {live?.presets && <Presets p={live.presets} />}
    {live && <Learned name={name} live={live} allowForget={allowForget} refresh={refresh} />}
    {o?.kind === 'recheck' && <Settings name={name} o={o} live={live} disabled={!editOK} ifaces={(st.live?.ifaces ?? []).map(i => i.name)} />}
  </>
}

/* Фоновый подбор: раз в несколько часов ReCheck сам перебирает рецепты на эталонных сайтах и доменах YouTube.
   Победитель применяется к новым сайтам, пока под сайт не выучен свой рецепт. */
const phases: Record<RecheckPresets['phase'], string> = {
  disabled: 'выключен', idle: 'ждёт следующего круга', dns: 'узнаёт адреса', sites: 'проверяет сайты', cdn: 'проверяет хостинги и CDN',
  youtube: 'проверяет YouTube', 'quic-sites': 'проверяет сайты по QUIC', 'quic-youtube': 'проверяет YouTube по QUIC',
}
/* Счёт линии. С ReCheck 0.3.4 хосты делятся на три кучки: открылись напрямую (контроль, вроде госуслуг),
 * не открылись ничем (скорее блокировка по IP) и остальные — только по ним считается рецепт. У 0.3.3
 * этих чисел нет (null), тогда остаётся прежняя строка «открылось X из Y». */
function Score({ label, s }: { label: string; s: RecheckPresetScore | null | undefined }) {
  const fresh = !!s?.at
  if (!fresh || !s) return <Row label={label}><span class="sr-rc-site"><State tone="idle" text="ещё не проверялось" /></span></Row>
  const split = s.direct != null
  const all = split && s.hosts != null && s.direct === s.hosts
  const helped = !!s.name && s.name !== 'direct' && s.ok > 0
  const [tone, value] = s.no_bypass || all || (!split && s.name === 'direct') ? ['idle', 'обход не нужен']
    : helped ? ['ok', s.name!]
    : ['warn', 'ни один рецепт не помог']
  const facts = split ? [
    s.total ? `обход открыл ${s.ok} из ${s.total}` : '',
    s.direct ? `напрямую ${s.direct}` : '',
    s.dead ? `не открываются ничем ${s.dead}` : '',
    s.freeze_checked === false ? 'заморозку не проверял' : '',
  ] : [`открылось ${s.ok} из ${s.total}`]
  return <Row label={label} hint={[...facts, when(s.at)].filter(Boolean).join(' · ')}>
    <span class="sr-rc-site"><State tone={tone as 'ok' | 'warn' | 'idle'} text={value} /></span>
  </Row>
}
function Presets({ p }: { p: RecheckPresets }) {
  const off = p.phase === 'disabled'
  return <Block title="Пресеты" note={off ? undefined : 'Для новых сайтов, пока под них не выучен свой рецепт. Сайты, открывающиеся напрямую, и недоступные ничем в счёт не идут'}
    actions={<State tone={off ? 'idle' : p.running ? 'warn' : 'ok'} text={`подбор ${phases[p.phase]}`} />}>
    {off ? <p class="sr-small sr-muted">Фоновый подбор выключен в настройках ниже.</p>
      : <div class="sr-rc-list">
        <Score label="Сайты" s={p.sites} />
        {p.cdn !== undefined && <Score label="Хостинги и CDN" s={p.cdn} />}
        <Score label="YouTube" s={p.youtube} />
        {p.quic && <><Score label="Сайты · QUIC" s={p.quic.sites} /><Score label="YouTube · QUIC" s={p.quic.youtube} /></>}
      </div>}
  </Block>
}

function Learned({ name, live, allowForget, refresh }: { name: string; live: RecheckOutput; allowForget: boolean; refresh: () => Promise<void> }) {
  const [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const sites = live.sites ?? [], events = live.events ?? []
  async function forget() {
    setConfirm(false); setBusy(true); setError(''); setNotice('')
    try { await rpc.recheckForget(name); setNotice('Изученное удалено — ReCheck учится заново'); await refresh() }
    catch (e) { setError(e instanceof Error ? e.message : 'Не удалось очистить память') } finally { setBusy(false) }
  }
  return <>
    <Block title="Что изучил" count={sites.length || undefined} note={live.saved_at ? `Сохранено ${when(live.saved_at)}` : undefined}
      actions={(sites.length > 0 || !!live.saved_at) && <Btn sm kind="ghost" disabled={!allowForget || busy} onClick={() => setConfirm(true)}>Забыть</Btn>}>
      {sites.length ? <div class="sr-rc-list">{sites.map((s, i) => {
        const n = count(s.addresses)
        return <Row key={i} label={s.target} hint={[s.proto, n ? `${n} ${plural(n, 'адрес', 'адреса', 'адресов')}` : '', s.until ? `помнит до ${when(s.until)}` : ''].filter(Boolean).join(' · ')}>
          {(() => {
            const st = s.stage && stages[s.stage]
            const pr = s.live_probe ?? s.saved_probe
            const recipe = s.recipe_name ?? (s.recipe != null && s.recipe !== '' ? (Array.isArray(s.recipe) ? s.recipe.join(', ') : String(s.recipe)) : '')
            const last = pr && [pr.recipe_name && `проверка: ${pr.recipe_name}`, pr.http_status ? `HTTP ${pr.http_status}` : '', pr.body_bytes != null ? kb(pr.body_bytes) : '', pr.reason_text].filter(Boolean).join(' · ')
            return <span class="sr-rc-site">
              <State tone={st ? st[1] : tones[s.state] ?? 'idle'} text={st ? st[0] : states[s.state] ?? s.state} />
              {(s.stage ?? s.state) !== 'none' && recipe && <span class="sr-muted sr-small">{recipe}{s.recipe_id != null ? ` · №${s.recipe_id}` : ''}</span>}
              {last && <span class="sr-muted sr-small">{last}</span>}
            </span>
          })()}
        </Row>
      })}</div>
        : <p class="sr-small sr-muted">{live.sites ? 'Пока ничего. ReCheck учится, когда сайт из его правил не открывается напрямую.' : 'Список недоступен — обновите ядро роутера.'}</p>}
      {error && <p role="alert" class="sr-callout bad">{error}</p>}{notice && <p role="status" class="sr-small sr-sec">{notice}</p>}
    </Block>
    {events.length > 0 && <Block title="Последние события">
      <div class="sr-rc-list">{events.map((e, i) => <Row key={i} label={e.target} hint={when(e.at)}><span class="sr-small">{e.text}</span></Row>)}</div>
    </Block>}
    {confirm && <Modal title="Забыть изученное?" onClose={() => setConfirm(false)}>
      <p>ReCheck забудет найденные способы обхода и начнёт подбирать их заново. Отменить нельзя.</p>
      <div class="sr-modal-actions"><Btn onClick={() => setConfirm(false)}>Отмена</Btn><Btn kind="danger" disabled={!allowForget || busy} onClick={forget}>Забыть</Btn></div>
    </Modal>}
  </>
}

function Settings({ name, o, live, disabled, ifaces }: { name: string; o: Obj; live?: RecheckOutput; disabled: boolean; ifaces: string[] }) {
  const change = (k: string, v?: Json) => edit(d => { const out = d.outputs![name]; if (v === undefined || v === '' || v === false) delete out[k]; else out[k] = v })
  const error = configError(o), resources = arr(o['probe-resource'])
  return <Block title="Настройки" note="Попадут на роутер после «Сохранить и применить»">
    <div class="sr-form">
      <Group label="Если ReCheck не работает">
        <Seg full value={str(o.on_fail) || 'drop'} disabled={disabled} onChange={v => change('on_fail', v)}
          options={[{ v: 'direct', label: 'Пропускать как есть' }, { v: 'drop', label: 'Не пускать' }]} />
      </Group>
      <div>
        <Row label="Хранить изученное на флеше" hint="Иначе после перезагрузки роутера ReCheck учится заново"><Switch label="Хранить изученное на флеше" disabled={disabled} on={o.persist === true} onChange={v => change('persist', v)} /></Row>
        <Row label="Строгий режим" hint="Не пропускать пакеты, если ReCheck не успевает их проверить"><Switch label="Строгий режим" disabled={disabled} on={o.strict === true} onChange={v => change('strict', v)} /></Row>
        <Row label="Проверять зависшие загрузки" hint="ReCheck сам запрашивает ваш адрес, чтобы заметить обрыв"><Switch label="Проверять зависшие загрузки" disabled={disabled} on={o['watch-active'] === true} onChange={v => change('watch-active', v)} /></Row>
      </div>
      <Group label="Подбирать пресеты">
        <Seg full value={String(o['preset-hours'] ?? 6)} disabled={disabled} onChange={v => change('preset-hours', v === '6' ? undefined : Number(v))}
          options={[{ v: '0', label: 'Нет' }, { v: '3', label: 'Раз в 3 ч' }, { v: '6', label: 'Раз в 6 ч' }, { v: '24', label: 'Раз в сутки' }]} />
      </Group>
      {o['watch-active'] === true && <Field label="Адреса для проверки" hint="HTTPS-адрес с путём, по одному в строке, до четырёх. Только те, что можно запрашивать повторно">
        <textarea disabled={disabled} rows={3} class="sr-mono" value={resources.join('\n')} placeholder="https://example.org/health"
          onInput={e => change('probe-resource', e.currentTarget.value ? e.currentTarget.value.split('\n') : undefined)}
          onBlur={e => { const urls = e.currentTarget.value.split('\n').map(s => s.trim()).filter(Boolean); change('probe-resource', urls.length ? urls : undefined) }} />
      </Field>}
      <details class="sr-details">
        <summary><Icon name="chevron" size={16} />Расширенное <span class="sr-muted sr-small">— интерфейс, пределы памяти, файлы</span></summary>
        <div class="sr-form" style={{ marginTop: 12 }}>
          <Field label="Интерфейс" hint="Имя устройства Linux, например eth1. Пусто — как решит маршрутизация">
            <input disabled={disabled} maxLength={15} list={`rc-if-${name}`} value={str(o.interface)} placeholder="автоматически" onInput={e => change('interface', e.currentTarget.value)} />
          </Field>
          <datalist id={`rc-if-${name}`}>{ifaces.map(n => <option key={n} value={n} />)}</datalist>
          <div class="sr-form-2">{limits.map(([k, label]) => <Field key={k} label={label} hint={k === 'queue-len' ? '1…1048576, пусто — по умолчанию' : 'Пусто или 0 — без предела, иначе от 16'}>
            <input disabled={disabled} type="number" step="1" min={k === 'queue-len' ? 1 : 0} max={k === 'queue-len' ? 1048576 : undefined} value={str(o[k])} onInput={e => change(k, e.currentTarget.value === '' ? undefined : e.currentTarget.valueAsNumber)} />
          </Field>)}</div>
          {([['priors', 'Файл начального опыта'], ['ca', 'Файл доверенных CA']] as const).map(([k, label]) => <Field key={k} label={label} hint="Путь на роутере. Обычно не нужен"><input disabled={disabled} class="sr-mono" value={str(o[k])} onInput={e => change(k, e.currentTarget.value)} /></Field>)}
          {live && <p class="sr-small sr-muted">Движок: PID {live.pid ?? '—'} · эпоха {live.epoch ?? '—'} · очереди {live.queue ?? '—'} / {live.watch_queue ?? '—'} · {live.ready ? 'готов' : 'не готов'}{live.counters ? ` · решений ${live.counters.verdicts ?? 0}, проб ${live.counters.probes ?? 0}` : ''}</p>}
        </div>
      </details>
      {error && <p role="alert" class="sr-callout bad">{error}</p>}
    </div>
  </Block>
}
