import type { ComponentChildren } from 'preact'
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { rpc, type Z2Group, type Z2Item, type Z2Key, type Z2LogEntry, type Z2Progress, type Z2Results, type Z2Status, type Z2Target } from '../rpc'
import { Icon } from '../icons'
import { Block, Btn, Field, Group, Page, Row, Seg, Spin, State, Switch } from '../ui/kit'
import { Select } from '../ui/Select'
import { feed, startTask, taskFor, taskOpen } from '../ui/tasks'

/* Тест стратегий и автоподбор для zapret2. Порядок подбора — как в Zapret Manager (StressOzz, Apache-2.0):
 * замер без zapret2, перебор, лучшая сверху; автоподбор меняет стратегию, только если она открывает заметно больше. */
const sub = 'Роутер сам перебирает стратегии zapret2 на заблокированных сайтах и показывает, какая открывает больше всего у вашего провайдера.'
const msg = (e: unknown) => e instanceof Error ? e.message : 'Не удалось выполнить запрос'
const date = (s: number) => new Date(s * 1000).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const MODES: { v: Z2Key; label: string }[] = [
  { v: 'main', label: 'Основная' }, { v: 'youtube', label: 'YouTube' }, { v: 'domains', label: 'Ваши сайты' },
  { v: 'custom', label: 'Свои' }, { v: 'current', label: 'Текущая' },
]
const KEY_LABEL: Record<Z2Key, string> = { main: 'Основная', youtube: 'YouTube', domains: 'Ваши сайты', custom: 'Свои', current: 'Текущая' }
const TIMES = ['01:00', '02:00', '03:00', '04:00', '05:00', '06:00']
const RESULT: Record<string, (e: Z2LogEntry) => string> = {
  applied: (e) => `применена ${e.best}: ${e.best_ok} из ${e.total}, было ${e.cur_ok}`,
  kept: (e) => e.best === e.cur ? `${e.cur} и так лучшая: ${e.best_ok} из ${e.total}` : `оставлена ${e.cur || 'текущая'}: ${e.best ?? 'другие'} не лучше (${e.best_ok} из ${e.total} против ${e.cur_ok})`,
  close: (e) => `${e.best} лучше всего на ${e.best_ok - e.cur_ok} — в пределах погрешности, оставлена ${e.cur || 'текущая'}`,
  ctrl: () => 'сайты открываются и без zapret2, стратегию не меняли',
  useless: (e) => `ни одна не открыла больше, чем без zapret2 (${e.ctrl_ok} из ${e.total})`,
  nochange: () => 'включено «Не менять стратегию»',
  none: () => 'лучшую определить не удалось, оставлена текущая',
  rollback: (e) => `после применения ${e.best} открылось меньше — вернули ${e.cur || 'прежнюю'}`,
  error: (e) => e.message || 'подбор не удался',
}
const toneOf = (r: string) => r === 'applied' ? 'ok' : r === 'error' || r === 'rollback' ? 'bad' : 'idle'

const Z2_TITLE = { install: 'Установка zapret2', test: 'Тест стратегий zapret2', auto: 'Автоподбор zapret2' } as const
/** Ход задания zapret2 → окно задания. Окно открывается только для задания, которое застали идущим. */
function z2Task(p: Z2Progress | null) {
  if (!p?.started) return
  const key = `z2:${p.kind}:${p.started}`
  if (!p.running && !taskOpen(key)) return
  const h = taskFor(key, Z2_TITLE[p.kind])
  const log = p.log.filter((l) => !l.startsWith('!! '))
  feed(h, log.join('\n'), p.running && p.total ? `${p.message || log[log.length - 1] || ''} (${p.n ?? 0} из ${p.total})`.trim() : undefined)
  if (p.running) return
  if (p.state === 'failed') h.fail(p.message || 'Не получилось.', p.log.join('\n'))
  else h.done(p.kind === 'install' ? p.message : undefined)
}

export function useZapret2(active: boolean) {
  const [status, setStatus] = useState<Z2Status | null>(null)
  const [error, setError] = useState('')
  const gen = useRef(0)
  const refresh = useCallback(async () => {
    const id = ++gen.current
    try { const s = await rpc.z2Status(); if (id === gen.current) { setStatus(s); setError(''); z2Task(s.progress) } }
    catch (e) { if (id === gen.current) setError(msg(e)) }
  }, [])
  const running = !!status?.progress?.running
  useEffect(() => {
    if (!active) return
    let stop = false, timer = 0
    const tick = async () => { await refresh(); if (!stop) timer = window.setTimeout(tick, document.hidden ? 30000 : running ? 2500 : 15000) }
    void tick(); return () => { stop = true; ++gen.current; clearTimeout(timer) }
  }, [active, running, refresh])
  return { status, error, refresh }
}

export default function Zapret2() {
  const { status: st, error, refresh } = useZapret2(true)
  const [allow, setAllow] = useState(false)
  useEffect(() => { rpc.z2Access().then((r) => setAllow(r.access === true), () => setAllow(false)) }, [])
  return <Page title="Zapret2" sub={sub}>
    {error && <div class="sr-callout bad" role="alert">{error} <Btn sm onClick={refresh}>Повторить</Btn></div>}
    {!st ? !error && <Spin /> : !st.installed ? <Install st={st} allow={allow} refresh={refresh} />
      : st.format !== 'sections' ? <Legacy />
      : <Installed st={st} allow={allow} refresh={refresh} />}
  </Page>
}

function Legacy() {
  return <Block title="Эта сборка zapret2 не подходит">
    <p class="sr-small sr-sec">Здесь zapret2 настраивается одной строкой NFQWS2_OPT (сборка remittor/zapret-openwrt). Подбор работает со сборкой, где каждая стратегия — отдельная секция <span class="sr-mono">config strategy</span>: alex0310/zapret2-openwrt, её же ставит Zapret Manager.</p>
  </Block>
}

function Install({ st, allow, refresh }: { st: Z2Status; allow: boolean; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const p = st.progress?.kind === 'install' ? st.progress : null
  const start = async () => {
    setBusy(true); setErr('')
    try { await rpc.z2Install(); await refresh() } catch (e) { startTask('Установка zapret2').fail(msg(e)); setErr(msg(e)) } finally { setBusy(false) }
  }
  const running = !!p?.running
  return <Block title="Zapret2 не установлен" note="Подбор стратегий работает только с установленным zapret2">
    <div class="sr-stack">
      <p class="sr-small sr-sec">Установка скачает с GitHub сборку zapret2 под ваш роутер (alex0310/zapret2-openwrt — её же ставит Zapret Manager), поставит пакет и запустит службу. Стратегии для перебора уже есть в панели.</p>
      {st.zapret1 && <div class="sr-callout">Установлен zapret первой версии. Он несовместим с zapret2 — сначала удалите его.</div>}
      <div><Btn kind="primary" disabled={!allow || busy || running || st.zapret1 || st.busy} onClick={() => void start()}>{running || busy ? <Spin /> : null}{running ? 'Устанавливаю…' : 'Установить zapret2'}</Btn></div>
      {!allow && <p class="sr-small sr-muted">Нужен вход в LuCI с правом записи.</p>}
      {p && <Progress p={p} />}
      {p?.state === 'failed' && !running && <p class="sr-state bad">{p.message}</p>}
      {err && <p class="sr-state bad" role="alert">{err}</p>}
    </div>
  </Block>
}

function Progress({ p }: { p: NonNullable<Z2Status['progress']> }) {
  const share = p.total ? Math.min(1, (p.n ?? 0) / p.total) : 0
  const last = p.log[p.log.length - 1] ?? ''
  return <div class="sr-z2-progress">
    {p.running && p.total ? <div class="sr-z2-meter" role="progressbar" aria-valuemin={0} aria-valuemax={p.total} aria-valuenow={p.n ?? 0} aria-label="Ход теста">
      <span class="accent" style={{ width: `${Math.round(share * 100)}%` }} /></div> : null}
    {p.running && <p class="sr-small">{p.phase === 'strategy' && p.total ? `Стратегия ${p.n} из ${p.total}: ` : ''}<b>{p.phase === 'strategy' ? p.name : last.replace(/^==> /, '')}</b></p>}
    <details class="sr-details sr-z2-log">
      <summary><Icon name="chevron" size={14} />Журнал</summary>
      <pre class="sr-mono">{p.log.join('\n')}</pre>
    </details>
  </div>
}

function Installed({ st, allow, refresh }: { st: Z2Status; allow: boolean; refresh: () => Promise<void> }) {
  const cur = (g: Z2Group) => st.groups[g].filter((m) => m.on).map((m) => m.name)
  const main = cur('main'), yt = cur('youtube')
  return <>
    <Block title="Сейчас" note={st.version ? `zapret2 ${st.version}` : undefined}>
      <div>
        <Row label="Служба"><State tone={st.service ? 'ok' : 'bad'} text={st.service ? 'Работает' : 'Остановлена'} /></Row>
        <Row label="Основная стратегия" hint={`В переборе: ${st.groups.main.length}`}><span class="sr-mono">{main.join(' + ') || 'не выбрана'}</span></Row>
        <Row label="YouTube" hint={`В переборе: ${st.groups.youtube.length}`}><span class="sr-mono">{yt.join(' + ') || 'не выбрана'}</span></Row>
      </div>
    </Block>
    <Test st={st} allow={allow} refresh={refresh} />
    <Results st={st} allow={allow} refresh={refresh} />
    <Auto st={st} allow={allow} refresh={refresh} />
  </>
}

function Test({ st, allow, refresh }: { st: Z2Status; allow: boolean; refresh: () => Promise<void> }) {
  const [mode, setMode] = useState<Z2Key>('main')
  const [target, setTarget] = useState<Z2Target>('sites')
  const [domains, setDomains] = useState(st.domains.join('\n'))
  const [custom, setCustom] = useState(st.custom)
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const p = st.progress && st.progress.kind !== 'install' ? st.progress : null
  const running = !!p?.running
  const needDomains = mode === 'domains' || (mode === 'custom' && target === 'domains')
  const n = mode === 'youtube' ? st.groups.youtube.length : mode === 'custom' ? (custom.match(/^\s*#/gm)?.length ?? 0) : mode === 'current' ? 0 : st.groups.main.length
  const minutes = Math.max(1, Math.round((n + 1) * (mode === 'domains' ? 0.2 : 0.75)))
  const hint: Record<Z2Key, string> = {
    main: `Перебор ${n} стратегий основной группы на заблокированных сайтах и узлах CDN. Около ${minutes} мин.`,
    youtube: `Перебор ${n} стратегий YouTube на 32 адресах YouTube и googlevideo. Около ${minutes} мин.`,
    domains: 'Стратегии основной группы на ваших сайтах, до 30. Нужно, когда важен конкретный сайт.',
    custom: 'Ваш список в формате Zapret Manager: строка «#имя», под ней аргументы nfqws2 — каждый с новой строки.',
    current: 'Проверяет то, что стоит сейчас, на заблокированных сайтах и YouTube. Ничего не меняет.',
  }
  const start = async () => {
    setBusy(true); setErr('')
    const list = domains.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean)
    try {
      await rpc.z2Test({ mode, ...(mode === 'custom' ? { target, custom } : {}), ...(needDomains ? { domains: list } : {}) })
      await refresh()
    } catch (e) { setErr(msg(e)) } finally { setBusy(false) }
  }
  const stop = async () => { try { await rpc.z2Stop(); await refresh() } catch (e) { setErr(msg(e)) } }
  const locked = !allow || busy || st.busy
  return <Block title="Тест стратегий" note="Во время теста zapret2 перезапускается на каждой стратегии. После теста настройки возвращаются, пока вы сами не примените лучшую.">
    <div class="sr-stack">
      <Group label="Что проверить"><Seg value={mode} options={MODES} disabled={running} onChange={(v) => { setMode(v); setErr('') }} /></Group>
      <p class="sr-small sr-sec">{hint[mode]}</p>
      {mode === 'custom' && <>
        <Field label="Свои стратегии" hint="Без кавычек, $, ` и \. До 30 стратегий. Список сохраняется на роутере.">
          <textarea class="sr-mono" rows={6} spellcheck={false} disabled={running} value={custom} placeholder={'#мой вариант\n--payload=tls_client_hello\n--lua-desync=multisplit:pos=1:seqovl=681:seqovl_pattern=blob_stun'} onInput={(e) => setCustom(e.currentTarget.value)} />
        </Field>
        <Group label="На каких сайтах"><Seg value={target} disabled={running} onChange={setTarget}
          options={[{ v: 'sites', label: 'Заблокированные' }, { v: 'youtube', label: 'YouTube' }, { v: 'domains', label: 'Ваши сайты' }]} /></Group>
      </>}
      {needDomains && <Field label="Ваши сайты" hint="По одному домену в строке или через запятую, до 30.">
        <textarea class="sr-mono" rows={3} spellcheck={false} disabled={running} value={domains} placeholder={'example.com\nmy.site.ru'} onInput={(e) => setDomains(e.currentTarget.value)} />
      </Field>}
      <div class="sr-z2-actions">
        {running
          ? <Btn kind="danger" disabled={!allow} onClick={() => void stop()}>Остановить</Btn>
          : <Btn kind="primary" disabled={locked || (mode !== 'current' && mode !== 'custom' && !n)} onClick={() => void start()}>{busy ? <Spin /> : null}Запустить тест</Btn>}
        {running && <span class="sr-small sr-sec">{p?.kind === 'auto' ? 'Идёт автоподбор' : `Идёт тест: ${KEY_LABEL[p?.key ?? 'main']}`}. Вкладку можно закрыть.</span>}
      </div>
      {!allow && <p class="sr-small sr-muted">Нужен вход в LuCI с правом записи.</p>}
      {err && <p class="sr-state bad" role="alert">{err}</p>}
      {p && (p.running || p.state === 'failed') && <Progress p={p} />}
      {p?.state === 'failed' && !p.running && <p class="sr-state bad">{p.message}</p>}
    </div>
  </Block>
}

function Results({ st, allow, refresh }: { st: Z2Status; allow: boolean; refresh: () => Promise<void> }) {
  const keys = (Object.keys(KEY_LABEL) as Z2Key[]).filter((k) => st.results[k])
  const live = st.progress?.running && st.progress.kind !== 'install' ? st.progress.key : undefined
  const [key, setKey] = useState<Z2Key | undefined>(live ?? keys[0])
  useEffect(() => { if (live) setKey(live) }, [live])
  const k = key && keys.includes(key) ? key : keys[0]
  const [res, setRes] = useState<Z2Results | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), [ok, setOk] = useState('')
  const stamp = k ? `${st.results[k]?.at}:${st.results[k]?.count}:${st.results[k]?.done}` : ''
  useEffect(() => {
    if (!k) { setRes(null); return }
    let stop = false
    rpc.z2Results(k).then((r) => { if (!stop) setRes(r.results) }, (e) => { if (!stop) setErr(msg(e)) })
    return () => { stop = true }
  }, [k, stamp])
  if (!keys.length || !k) return null
  const apply = async (it: Z2Item) => {
    setBusy(it.name); setErr(''); setOk('')
    try { await rpc.z2Apply({ key: k, name: it.name }); setOk(`Стратегия ${it.name} применена`); await refresh() }
    catch (e) { setErr(msg(e)) } finally { setBusy('') }
  }
  const clear = async () => { try { await rpc.z2Clear(k); setOk(''); await refresh() } catch (e) { setErr(msg(e)) } }
  const ctrl = res?.control?.ok ?? 0
  const now = new Set(res?.group ? st.groups[res.group].filter((m) => m.on).map((m) => m.name) : [])
  const running = !!st.progress?.running
  const note = res ? `${date(res.at)} · адресов: ${res.urls}${res.stopped ? ' · тест остановлен' : !res.done ? ' · идёт тест' : ''}` : undefined
  return <Block title="Результаты" note={note} actions={!running && allow ? <Btn sm kind="ghost" onClick={() => void clear()}>Очистить</Btn> : undefined}>
    <div class="sr-stack">
      {keys.length > 1 && <Seg value={k} options={keys.map((v) => ({ v, label: KEY_LABEL[v] }))} onChange={(v) => { setKey(v); setOpen(null) }} />}
      {ok && <p class="sr-state ok" role="status">{ok}</p>}
      {err && <p class="sr-state bad" role="alert">{err}</p>}
      {!res ? <Spin /> : <div class="sr-z2-list" role="list">
        {res.control && <ResultRow plain name="Без zapret2" hint="Контрольный замер" ok={res.control.ok} total={res.control.total} tone="idle" fails={res.control.fail} open={open === '\0'} onToggle={() => setOpen(open === '\0' ? null : '\0')} />}
        {res.items.map((it) => {
          const tone = it.error ? 'bad' : it.ok === it.total ? 'ok' : it.ok > ctrl || it.probe ? 'warn' : 'bad'
          const hint = it.error === 'blob' ? `Пропущена: в конфиге нет блоба ${it.detail}` : it.error === 'start' ? 'Пропущена: zapret2 не запустился с ней'
            : it.error ? 'Пропущена: конфиг не записался' : undefined
          return <ResultRow key={it.name} name={it.name} hint={hint} ok={it.ok} total={it.total} tone={tone} fails={it.error ? [] : it.fail} why={it.why} error={!!it.error}
            now={!it.probe && now.has(it.name) && it.source !== 'custom'} tag={it.source === 'catalog' ? 'набор' : it.source === 'custom' ? 'своя' : undefined} open={open === it.name} onToggle={() => setOpen(open === it.name ? null : it.name)}
            action={!it.probe && !it.error && res.done && allow ? <Btn sm disabled={!!busy || running} onClick={() => void apply(it)}>{busy === it.name ? <Spin /> : null}Применить</Btn> : undefined} />
        })}
        {!res.items.length && <p class="sr-block-note">Стратегии ещё не проверены</p>}
      </div>}
    </div>
  </Block>
}

function ResultRow({ name, hint, ok, total, tone, fails, why, open, onToggle, action, now, error, tag, plain }: {
  name: string; hint?: string; ok: number; total: number; tone: 'ok' | 'warn' | 'bad' | 'idle'; fails: string[]; why?: Record<string, string>
  open: boolean; onToggle: () => void; action?: ComponentChildren; now?: boolean; error?: boolean; tag?: string; plain?: boolean
}) {
  const share = total ? ok / total : 0
  return <div class={`sr-z2-row${open ? ' is-open' : ''}`} role="listitem">
    <button type="button" class="sr-z2-head" aria-expanded={fails.length ? open : undefined} disabled={!fails.length} onClick={onToggle}>
      <span class="sr-z2-name"><span class={plain ? 'sr-z2-plain' : 'sr-mono'}>{name}</span>{now && <span class="sr-z2-tag">сейчас</span>}{tag && <span class="sr-z2-tag muted" title={tag === 'набор' ? 'Из набора Zapret Manager: в конфиге zapret2 её нет, при применении добавится' : undefined}>{tag}</span>}{hint && <small>{hint}</small>}</span>
      {!error && <span class="sr-z2-meter" aria-hidden="true"><span class={tone} style={{ width: `${Math.round(share * 100)}%` }} /></span>}
      <span class="sr-z2-score">{error ? '—' : `${ok} / ${total}`}</span>
    </button>
    {action && <div class="sr-z2-act">{action}</div>}
    {open && fails.length > 0 && <div class="sr-z2-fails">
      <span class="sr-small sr-sec">Не открылись:</span>
      <div class="sr-chips">{fails.map((h) => <span key={h} class="sr-chip" title={why?.[h] === 'dns' ? 'Имя не нашлось в DNS' : why?.[h] === 'ip' ? 'Адрес недоступен — обход тут не поможет' : undefined}>{h}{why?.[h] ? <span class="sr-muted"> · {why[h] === 'dns' ? 'DNS' : 'адрес'}</span> : null}</span>)}</div>
    </div>}
  </div>
}

function Auto({ st, allow, refresh }: { st: Z2Status; allow: boolean; refresh: () => Promise<void> }) {
  const a = st.auto
  const [time, setTime] = useState(a.time), [mode, setMode] = useState(a.mode)
  const [yt, setYt] = useState(a.youtube), [nochange, setNochange] = useState(a.nochange)
  const [own, setOwn] = useState(!!a.time && !TIMES.includes(a.time))
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [ok, setOk] = useState('')
  const dirty = time !== a.time || mode !== a.mode || yt !== a.youtube || nochange !== a.nochange
  const valid = time === '' || /^([01]?\d|2[0-3]):[0-5]\d$/.test(time)
  const act = async (run: () => Promise<unknown>, done: string) => {
    setBusy(true); setErr(''); setOk('')
    try { await run(); setOk(done); await refresh() } catch (e) { setErr(msg(e)) } finally { setBusy(false) }
  }
  const save = () => void act(() => rpc.z2Auto({ time, mode, youtube: mode === 'main' && yt, nochange }), time ? `Автоподбор каждый день в ${time}` : 'Автоподбор выключен')
  const pick = own ? 'own' : time || 'off'
  const off = !allow || busy
  const last = [a.last_main, a.last_youtube].filter((e): e is Z2LogEntry => !!e)
  return <Block title="Автоподбор по расписанию" note="Провайдеры меняют фильтры. Раз в сутки роутер перебирает стратегии и ставит новую, только если она открывает заметно больше: на 5 %, но не меньше чем на 2 сайта.">
    <div class="sr-stack">
      <div class="sr-z2-auto">
        <Field label="Когда">
          <Select value={pick} disabled={off} onChange={(e) => {
            const v = (e.target as HTMLSelectElement).value
            if (v === 'own') { setOwn(true); setTime(time || '04:30') } else { setOwn(false); setTime(v === 'off' ? '' : v) }
          }}>
            <option value="off">Выключен</option>
            {TIMES.map((t) => <option key={t} value={t}>{`Каждый день в ${t}`}</option>)}
            <option value="own">Своё время</option>
          </Select>
        </Field>
        {own && <Field label="Время"><input type="time" class="sr-mono" disabled={off} value={time} onInput={(e) => setTime(e.currentTarget.value)} /></Field>}
        <Group label="Что подбирать"><Seg value={mode} disabled={off} onChange={setMode} options={[{ v: 'main', label: 'Основная' }, { v: 'youtube', label: 'Только YouTube' }]} /></Group>
      </div>
      <div>
        <Row label="Подбирать и стратегию для YouTube" hint="После основной — отдельно на адресах YouTube"><Switch label="Подбирать и стратегию для YouTube" on={mode === 'main' && yt} disabled={off || mode !== 'main'} onChange={setYt} /></Row>
        <Row label="Не менять стратегию" hint="Автоподбор ничего не трогает, пока включено"><Switch label="Не менять стратегию" on={nochange} disabled={off} onChange={setNochange} /></Row>
      </div>
      <div class="sr-z2-actions">
        <Btn kind="primary" disabled={off || !dirty || !valid} onClick={save}>Сохранить</Btn>
        <Btn disabled={off || st.busy} onClick={() => void act(() => rpc.z2Auto({ run: true }), 'Автоподбор запущен')}>Подобрать сейчас</Btn>
      </div>
      {ok && <p class="sr-state ok" role="status">{ok}</p>}
      {err && <p class="sr-state bad" role="alert">{err}</p>}
      {last.length > 0 && <div>{last.map((e) => <div key={e.kind} class="sr-z2-last"><span class="sr-small sr-sec">Последний запуск · {e.kind === 'main' ? 'основная' : 'YouTube'} · {date(e.at)}</span><State tone={toneOf(e.result)} text={RESULT[e.result]?.(e) ?? e.result} /></div>)}</div>}
      {a.log.length > 1 && <details class="sr-details">
        <summary><Icon name="chevron" size={14} />Журнал автоподбора</summary>
        <div>{[...a.log].reverse().map((e, i) => <Row key={i} label={`${date(e.at)} · ${e.kind === 'main' ? 'основная' : 'YouTube'}`}><span class="sr-small">{RESULT[e.result]?.(e) ?? e.result}</span></Row>)}</div>
      </details>}
    </div>
  </Block>
}
