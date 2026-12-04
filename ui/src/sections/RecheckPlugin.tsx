import { useEffect, useState } from 'preact/hooks'
import { arr, str, uniqueKey } from '../model'
import { configError, limits } from '../recheckConfig'
import { rpc, type Json, type Obj, type RecheckOutput, type RecheckPlugin } from '../rpc'
import { canWrite, edit, useStore } from '../store'
import { Block, Btn, Field, Modal, Row, State, Switch } from '../ui/kit'
import { Select } from '../ui/Select'

export type OpenRule = (v: { page: 'rule'; index: number }) => void
const counters = [['prefix_packets', 'Первых пакетов проверено'], ['watch_packets', 'Пакетов под наблюдением'], ['verdicts', 'Решений'], ['probes', 'Проверок']] as const
const states = { confirmed: 'Подтверждён', trial: 'Пробный обход', none: 'Без обхода' }
function when(at?: number | string) {
  if (!at) return ''
  if (typeof at === 'string') return at
  return new Date(at < 1e11 ? at * 1000 : at).toLocaleString('ru-RU')
}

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
  const names = new Set([...Object.keys(status.outputs), ...Object.keys(cfg).filter(n => cfg[n].kind === 'recheck')])
  function connect() {
    edit(d => { d.outputs ??= {}; d.outputs[uniqueKey('recheck', d.outputs)] = { kind: 'recheck', on_fail: 'direct' } })
  }
  function propose(out: string, all: boolean) {
    let index = 0
    edit(d => { d.rules ??= []; index = d.rules.push({ name: 'Под DPI через ReCheck', out, to: all ? ['all'] : [] }) - 1 })
    open({ page: 'rule', index })
  }
  if (!names.size) return <Block title="ReCheck установлен, но не подключён" note="Добавьте выход в черновик. Какие сервисы через него пойдут, вы выберете отдельно.">
    <Btn kind="primary" disabled={!editOK} onClick={connect}>Подключить</Btn></Block>
  return <>{[...names].map(name => {
    const o = cfg[name], live = status.outputs[name]
    return <Block key={name} title={`Выход · ${name}`} note={live ? (st.state?.plugins.recheck && `ReCheck ${st.state.plugins.recheck}`) : 'В черновике. Выход появится после применения.'}>
      {live && <Runtime name={name} data={live} allowForget={writable && rights.forget} refresh={refresh} />}
      {o?.kind === 'recheck' && <>
        {!st.draft?.rules?.some(r => r.out === name) && <Block title="Предложение: Под DPI через ReCheck" note="Добавить правило в конец списка? Более ранние правила сохранят приоритет. Можно оставить выход без правила.">
          <div class="sr-modal-actions"><Btn disabled={!editOK} onClick={() => propose(name, false)}>Выбрать сервисы</Btn>
            <Btn disabled={!editOK} onClick={() => propose(name, true)}>Весь остальной прямой трафик</Btn></div></Block>}
        <Settings name={name} o={o} disabled={!editOK} ifaces={(st.live?.ifaces ?? []).map(i => i.name)} />
      </>}
    </Block>
  })}</>
}

function Runtime({ name, data: r, allowForget, refresh }: { name: string; data: RecheckOutput; allowForget: boolean; refresh: () => Promise<void> }) {
  const [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('')
  async function forget() {
    setConfirm(false); setBusy(true); setError(''); setNotice('')
    try { await rpc.recheckForget(name); setNotice(`Изученное для ${name} удалено`); await refresh() }
    catch (e) { setError(e instanceof Error ? e.message : 'Не удалось очистить память') } finally { setBusy(false) }
  }
  return <>
    <State tone={r.up === false ? 'bad' : r.up ? 'ok' : 'idle'} text={r.up === false ? 'Не работает' : r.up ? 'Работает' : 'Состояние неизвестно'} />
    <Row label="Движок" hint={`PID: ${r.pid ?? '—'} · эпоха: ${r.epoch ?? '—'}`}>{r.ready === undefined ? 'Готовность неизвестна' : r.ready ? 'Готов' : 'Не готов'}</Row>
    <Row label="Интерфейс" hint={`Очереди: ${r.queue ?? '—'} / ${r.watch_queue ?? '—'}`}>{r.interface === '-' ? 'Автоматически' : r.interface || '—'}</Row>
    {r.info_error === 'not_running' && <p class="sr-block-note">Движок выхода не запущен.</p>}
    {r.counters ? <div class="sr-rc-metrics">{counters.map(([k,label]) => <div key={k}><b>{r.counters?.[k]?.toLocaleString('ru-RU') ?? '—'}</b><small>{label}</small></div>)}</div>
      : <p class="sr-block-note">Счётчики недоступны.</p>}
    <Block title="Изученные цели" count={r.sites?.length} note={r.saved_at ? `Сохранено ${when(r.saved_at)}` : undefined}>
      <div class="sr-rc-list">{r.sites?.map((s,i) => <Row key={i} label={s.target} hint={[s.proto, s.addresses?.join(', '), s.until && `до ${when(s.until)}`].filter(Boolean).join(' · ')}>
        {states[s.state]}{s.state !== 'none' && s.recipe != null && ` · ${String(s.recipe)}`}</Row>)}</div>
      {!r.sites?.length && <p class="sr-block-note">{r.sites ? 'Пока нет изученных целей' : 'Список целей недоступен'}</p>}
      <Btn sm kind="danger" disabled={!allowForget || busy} onClick={() => setConfirm(true)}>Забыть изученное</Btn>
      {error && <p role="alert" class="sr-callout bad">{error}</p>}{notice && <p role="status">{notice}</p>}
    </Block>
    <Block title="Последние события"><div class="sr-rc-list">{r.events?.map((e,i) => <Row key={i} label={e.target} hint={`${when(e.at)} · ${e.kind}`}>{e.text}</Row>)}</div>
      {!r.events?.length && <p class="sr-block-note">{r.events ? 'Пока нет событий' : 'События недоступны'}</p>}</Block>
    {confirm && <Modal title={`Забыть изученное для ${name}?`} onClose={() => setConfirm(false)}><p>Память этого выхода будет очищена сразу, без применения черновика. Отменить это нельзя.</p>
      <div class="sr-modal-actions"><Btn onClick={() => setConfirm(false)}>Отмена</Btn><Btn kind="danger" disabled={!allowForget || busy} onClick={forget}>Забыть изученное</Btn></div></Modal>}
  </>
}
function Settings({ name, o, disabled, ifaces }: { name: string; o: Obj; disabled: boolean; ifaces: string[] }) {
  const change = (k: string, v?: Json) => edit(d => { const out = d.outputs![name]; if (v === undefined || v === '') delete out[k]; else out[k] = v })
  const error = configError(o), resources = arr(o['probe-resource'])
  return <Block title="Настройки выхода" note="Изменения попадут на роутер только после «Сохранить и применить»."><div class="sr-stack">
    <Field label="Интерфейс Linux" hint="Имя устройства, не секции UCI. Пусто — автоматический маршрут."><input disabled={disabled} maxLength={15} list={`rc-if-${name}`} value={str(o.interface)} onInput={e => change('interface', e.currentTarget.value)} /></Field>
    <datalist id={`rc-if-${name}`}>{ifaces.map(n => <option key={n} value={n} />)}</datalist>
    <Field label="Если нет слушателя"><Select disabled={disabled} value={str(o.on_fail) || 'drop'} onChange={e => change('on_fail',e.target.value)}><option value="direct">Пропускать напрямую</option><option value="drop">Блокировать</option></Select></Field>
    {([['strict','Строгий режим','Блокировать при переполнении основной очереди'], ['persist','Хранить изученное на флеше','Сохранять обучение между перезагрузками'], ['watch-active','Проверять загрузки','Разрешить повторные GET к указанным ресурсам']] as const).map(([k,label,hint]) =>
      <Row key={k} label={label} hint={hint}><Switch label={label} disabled={disabled} on={o[k] === true} onChange={v => change(k,v)} /></Row>)}
    <Field label="Ресурсы проверки" hint="По одному HTTPS-адресу с путём в строке, до четырёх."><textarea disabled={disabled} rows={3} value={resources.join('\n')} onInput={e => change('probe-resource', e.currentTarget.value ? e.currentTarget.value.split('\n') : undefined)} onBlur={e => { const urls = e.currentTarget.value.split('\n').map(s => s.trim()).filter(Boolean); if (urls.join('\n') !== resources.join('\n')) change('probe-resource',urls.length ? urls : undefined) }} /></Field>
    <div class="sr-grid sr-grid-3">{limits.map(([k,label]) => <Field key={k} label={label} hint={k === 'queue-len' ? '1…1048576' : '0 — без предела, иначе от 16'}><input disabled={disabled} type="number" step="1" min={k === 'queue-len' ? 1 : 0} max={k === 'queue-len' ? 1048576 : undefined} value={str(o[k])} onInput={e => change(k,e.currentTarget.value === '' ? undefined : e.currentTarget.valueAsNumber)} /></Field>)}</div>
    {([['priors','Файл начального опыта'],['ca','Файл доверенных CA']] as const).map(([k,label]) => <Field key={k} label={label}><input disabled={disabled} value={str(o[k])} onInput={e => change(k,e.currentTarget.value)} /></Field>)}
    {error && <p role="alert" class="sr-callout bad">{error}</p>}
  </div></Block>
}
