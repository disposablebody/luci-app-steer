import { AwgNeed, needsAwg } from '../ui/AwgNeed'
import { useEffect, useState } from 'preact/hooks'
import { Icon } from '../icons'
import { addFile, canWrite, edit, getStore, useStore } from '../store'
import { NodeSettings, SkippedNodes } from './NodeSettings'
import { arr, bytes, isConnection, isGenerated, kindLabel, outBytes, outState, outTitle, safeId, str, uniqueKey } from '../model'
import { hasMethod, rpc, type Obj, type SubInfo } from '../rpc'
import { forgetNodes } from '../nodes'
import { removalNote, removeConnection, rulesUsing } from '../route'
import { VariantsBadge } from './ConnCard'
import { Block, Btn, Field, Group as Labeled, IconBtn, Page, Row, Seg, Spin, State, Switch } from '../ui/kit'
import { Select } from '../ui/Select'
import { Num } from '../ui/Num'
import { Countries } from '../ui/Countries'
import { hasWord, Words } from '../ui/Words'

type NewKind = 'awg' | 'xsteer' | 'tunnel' | 'interface' | 'group'
const TYPES: { k: NewKind | 'warp' | 'tgws'; title: string; text: string; color: string; mark: string }[] = [
  { k: 'awg', title: 'WireGuard / AmneziaWG', text: 'Вставить или загрузить файл .conf', color: '#88171a', mark: 'WG' },
  { k: 'tunnel', title: 'VLESS, Hysteria2, прокси', text: 'Подписка по ссылке или ссылки узлов', color: '#5e72e4', mark: 'VL' },
  { k: 'xsteer', title: 'xsteer', text: 'Свой туннель steer с обликом TLS: файл .conf от хаба', color: '#334155', mark: 'XS' },
  { k: 'interface', title: 'Интерфейс роутера', text: 'Уже настроенный в OpenWrt: wg0, pppoe…', color: '#475569', mark: 'IF' },
  { k: 'group', title: 'Группа', text: 'Резерв по порядку, самый быстрый или баланс', color: '#0f766e', mark: 'GR' },
  { k: 'warp', title: 'Cloudflare WARP', text: 'На вкладке WARP', color: '#f38020', mark: 'CF' },
  { k: 'tgws', title: 'Telegram', text: 'Мост tgws — на вкладке Telegram', color: '#229ed9', mark: 'TG' },
]
const PROTOCOLS = [['vless', 'VLESS'], ['hysteria2', 'Hysteria2'], ['trojan', 'Trojan'], ['shadowsocks', 'Shadowsocks'], ['vmess', 'VMess'], ['socks', 'SOCKS'], ['http', 'HTTP']]

export default function ConnEditor({ name, onBack }: { name: string | null; onBack: () => void }) {
  const [created, setCreated] = useState<string | null>(null)
  const cur = name ?? created
  if (!cur) return <NewConn onBack={onBack} onCreated={setCreated} />
  return <EditConn name={cur} onBack={onBack} />
}

function NewConn({ onBack, onCreated }: { onBack: () => void; onCreated: (n: string) => void }) {
  const st = useStore()
  const [kind, setKind] = useState<NewKind | null>(null)
  const [title, setTitle] = useState('')
  const [conf, setConf] = useState('')
  const [proto, setProto] = useState('vless')
  const [src, setSrc] = useState<'url' | 'links'>('url')
  const [sub, setSub] = useState('')
  const [dev, setDev] = useState('')
  const kinds = new Set(st.state?.kinds ?? [])
  const id = uniqueKey(safeId(title || (kind === 'awg' ? 'wg' : kind === 'xsteer' ? 'xs' : kind === 'tunnel' ? proto : kind === 'interface' ? dev : 'group') || 'out', 'out'), st.draft?.outputs)
  const ok = kind === 'awg' || kind === 'xsteer' ? /\[Interface\]/i.test(conf) && /\[Peer\]/i.test(conf)
    : kind === 'tunnel' ? (src === 'url' ? /^https?:\/\/\S+$/.test(sub.trim()) : /:\/\//.test(sub))
    : kind === 'interface' ? !!dev : kind === 'group'
  const create = () => {
    edit((d) => {
      d.outputs ??= {}
      if (kind === 'awg') d.outputs[id] = { kind: 'awg', conf: `awg/${id}.conf` }
      if (kind === 'xsteer') d.outputs[id] = { kind: 'xsteer', conf: `xsteer/${id}.conf` }
      if (kind === 'tunnel') d.outputs[id] = { kind: 'tunnel', protocol: proto, subscription: `sub/${id}` }
      if (kind === 'interface') d.outputs[id] = { kind: 'interface', device: dev }
      if (kind === 'group') d.outputs[id] = { kind: 'group', pick: 'order', members: Object.entries(d.outputs).filter(([n, o]) => isConnection(o) && !isGenerated(n) && str(o.kind) !== 'group').slice(0, 2).map(([n]) => n) }
    })
    if (kind === 'awg') addFile({ path: `awg/${id}.conf`, text: conf.trim() + '\n' })
    if (kind === 'xsteer') addFile({ path: `xsteer/${id}.conf`, text: conf.trim() + '\n' })
    if (kind === 'tunnel') addFile(src === 'url' ? { path: `sub/${id}`, url: sub.trim() } : { path: `sub/${id}`, text: sub.trim() + '\n' })
    onCreated(id)
  }
  const readFile = (f: File | undefined) => { if (f) void f.text().then((t) => { setConf(t); if (!title) setTitle(f.name.replace(/\.conf$/i, '')) }) }

  return (
    <div>
      <div class="sr-page-head" style={{ alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <IconBtn icon="back" label="Назад" onClick={kind ? () => setKind(null) : onBack} />
          <h1 class="sr-page-title">{kind ? TYPES.find((t) => t.k === kind)!.title : 'Новое подключение'}</h1>
        </div>
      </div>
      {needsAwg(kind) && <AwgNeed />}
      {!kind ? (
        <div class="sr-grid sr-grid-3">
          {TYPES.map((t) => {
            const off = (t.k === 'xsteer' && !kinds.has('xsteer')) || (t.k === 'tunnel' && !kinds.has('tunnel')) || (t.k === 'warp' && !kinds.has('warp')) || (t.k === 'tgws' && !kinds.has('tgws'))
            return (
              <button type="button" key={t.k} class="sr-tile" disabled={off} style={{ textAlign: 'left', ...(off ? { opacity: 0.5 } : {}) }}
                onClick={() => { if (t.k === 'warp' || t.k === 'tgws') { sessionStorage.setItem('steer-ui:section', t.k === 'warp' ? 'warp' : 'telegram'); location.reload() } else setKind(t.k) }}>
                <div class="sr-tile-top"><span class="sr-ico" style={{ background: t.color }}>{t.mark}</span><Icon name="chevron" size={16} /></div>
                <div class="sr-tile-name">{t.title}</div>
                <div class="sr-small sr-muted">{off ? 'нужен плагин ядра' : t.text}</div>
              </button>
            )
          })}
        </div>
      ) : (
        <Block>
          <div class="sr-form">
            <Field label="Название" hint={`Имя в настройках: ${id}`}><input value={title} placeholder="Например: Нидерланды" onInput={(e) => setTitle((e.target as HTMLInputElement).value)} /></Field>
            {kind === 'awg' && (
              <Field label="Файл конфигурации" hint="WireGuard и AmneziaWG (Jc, Jmin, S1, H1… внутри [Interface]) — одинаково.">
                <textarea rows={9} class="sr-mono" value={conf} placeholder={'[Interface]\nPrivateKey = …\nAddress = 10.0.0.2/32\n\n[Peer]\nPublicKey = …\nEndpoint = vpn.example.net:51820\nAllowedIPs = 0.0.0.0/0'} onInput={(e) => setConf((e.target as HTMLTextAreaElement).value)} />
                <label class="sr-btn sm" style={{ alignSelf: 'flex-start', marginTop: 6 }}><Icon name="upload" size={14} />Загрузить .conf<input type="file" accept=".conf,text/plain" style={{ display: 'none' }} onChange={(e) => readFile((e.target as HTMLInputElement).files?.[0])} /></label>
              </Field>
            )}
            {kind === 'xsteer' && (
              <Field label="Файл конфигурации" hint="Формат как у WireGuard: [Interface] с PrivateKey, Address, SNI и [Peer] хаба с Endpoint адресом. Хаб печатает его сам">
                <textarea rows={9} class="sr-mono" value={conf} placeholder={'[Interface]\nPrivateKey = …\nAddress = 10.7.0.2/24\nSNI = www.example.com\n\n[Peer]\nPublicKey = …\nEndpoint = 203.0.113.10:443\nAllowedIPs = 0.0.0.0/0'} onInput={(e) => setConf((e.target as HTMLTextAreaElement).value)} />
                <label class="sr-btn sm" style={{ alignSelf: 'flex-start', marginTop: 6 }}><Icon name="upload" size={14} />Загрузить .conf<input type="file" accept=".conf,text/plain" style={{ display: 'none' }} onChange={(e) => readFile((e.target as HTMLInputElement).files?.[0])} /></label>
              </Field>
            )}
            {kind === 'tunnel' && (
              <>
                <Field label="Протокол"><Select value={proto} onChange={(e) => setProto((e.target as HTMLSelectElement).value)}>{PROTOCOLS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
                <Seg value={src} onChange={setSrc} options={[{ v: 'url', label: 'Подписка по ссылке' }, { v: 'links', label: 'Ссылки узлов' }]} />
                {src === 'url'
                  ? <Field label="Ссылка на подписку" hint="Роутер скачает её при применении и будет обновлять раз в сутки. Частота — в карточке подключения"><input value={sub} placeholder="https://panel.example.net/sub/…" onInput={(e) => setSub((e.target as HTMLInputElement).value)} /></Field>
                  : <Field label="Ссылки узлов" hint="По одной в строке: vless://, hysteria2://, trojan://, ss://…"><textarea rows={5} class="sr-mono" value={sub} placeholder="vless://…" onInput={(e) => setSub((e.target as HTMLTextAreaElement).value)} /></Field>}
              </>
            )}
            {kind === 'interface' && (
              <Field label="Устройство" hint="Интерфейс должен уже быть настроен в Сеть → Интерфейсы.">
                <Select value={dev} onChange={(e) => setDev((e.target as HTMLSelectElement).value)}>
                  <option value="">— выберите —</option>
                  {(st.live?.ifaces ?? []).filter((i) => !/^(lo|br-lan)$/.test(i.name)).map((i) => <option key={i.name} value={i.name}>{i.name}{i.kind ? ` · ${i.kind}` : ''}{i.up ? '' : ' (выключен)'}</option>)}
                </Select>
              </Field>
            )}
            {kind === 'group' && <p class="sr-small sr-sec">Группа соберётся из ваших подключений — состав и способ выбора настроите на следующем шаге.</p>}
            <div><Btn kind="primary" disabled={!ok} onClick={create}>Добавить подключение</Btn></div>
          </div>
        </Block>
      )}
    </div>
  )
}

function EditConn({ name, onBack }: { name: string; onBack: () => void }) {
  const st = useStore()
  const o = st.draft?.outputs?.[name]
  const w = canWrite()
  if (!o) return <Page title="Подключение удалено"><Btn onClick={onBack}>Назад</Btn></Page>
  const set = (k: string, v: unknown) => edit((d) => { const x = d.outputs![name]; if (v === undefined || v === '') delete x[k]; else x[k] = v as never })
  const s = outState(name, o, st.live)
  const b = outBytes(name, st.live)
  const users = rulesUsing(st.draft, name)
  const kind = str(o.kind)
  const others = Object.entries(st.draft?.outputs ?? {}).filter(([n, x]) => n !== name && isConnection(x) && !isGenerated(n))
  const remove = () => {
    const note = removalNote(st.draft, st.live, name)
    if (!confirm(`Удалить подключение «${name}»?${note}`)) return
    edit((d) => { removeConnection(d, name) }); onBack()
  }
  const known = new Set(['kind', 'device', 'conf', 'protocol', 'subscription', 'on_fail', 'over', 'members', 'pick', 'active', 'by', 'transport', 'title', 'count', 'countries', 'domain', 'nodes', 'only', 'exclude', 'only_name', 'exclude_name', 'tags', 'ipv6', 'prefix', 'tolerance', 'interval', 'silence', 'insecure', 'url', 'idle_timeout', 'default', 'weights', 'obfs', 'stream', 'stream_port'])
  if (kind === 'recheck') for (const k of ['interface','strict','persist','watch-active','probe-resource','cache-limit','family-limit','predict-limit','queue-len','priors','ca']) known.add(k)
  const extra = Object.keys(o).filter((k) => !known.has(k))

  return (
    <div>
      <div class="sr-page-head" style={{ alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <IconBtn icon="back" label="Назад" onClick={onBack} />
          <h1 class="sr-page-title">{outTitle(name, o)}</h1><span class="sr-badge">{kindLabel(o)}</span>
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}><State tone={s.tone} text={s.text} /><span class="sr-muted sr-small">↓ {bytes(b.down)} ↑ {bytes(b.up)}</span></div>
      </div>
      {needsAwg(kind) && <AwgNeed />}
      <div class="sr-cols">
        <div class="sr-stack">
          <Block title={<>Подключение{kind === 'tunnel' && <VariantsBadge name={name} o={o} />}</>}>
            <div class="sr-form">
              {kind === 'interface' && (
                <Field label="Устройство"><Select disabled={!w} value={str(o.device)} onChange={(e) => set('device', (e.target as HTMLSelectElement).value)}>
                  {[str(o.device), ...(st.live?.ifaces ?? []).map((i) => i.name).filter((n) => n !== str(o.device) && !/^(lo|br-lan)$/.test(n))].map((n) => <option key={n} value={n}>{n}</option>)}
                </Select></Field>
              )}
              {kind === 'awg' && <AwgConf name={name} conf={str(o.conf) || `awg/${name}.conf`} />}
              {kind === 'tunnel' && (
                <>
                  <Field label="Протокол"><Select disabled={!w} value={str(o.protocol)} onChange={(e) => set('protocol', (e.target as HTMLSelectElement).value)}>{PROTOCOLS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
                  <SubSource name={name} path={str(o.subscription) || `sub/${name}`} />
                  <SubAuto path={str(o.subscription) || `sub/${name}`} />
                  <NarrowedNote name={name} o={o} />
                  <SkippedNodes name={name} on={!!str(o.subscription) && !st.files[str(o.subscription)]} />
                  <details class="sr-details">
                    <summary><Icon name="chevron" size={16} />Дополнительно <span class="sr-muted sr-small">— несколько узлов сразу, проверка узлов</span></summary>
                    <div class="sr-form" style={{ marginTop: 12 }}><Pool name={name} o={o} /></div>
                  </details>
                  {['vless', 'hysteria2'].includes(str(o.protocol) || 'vless') && (
                    <details class="sr-details">
                      <summary><Icon name="chevron" size={16} />Параметры узлов <span class="sr-muted sr-small">— {str(o.protocol) === 'hysteria2' ? 'порты, окна, отложенное подключение' : 'XHTTP, xmux, UDP'}</span></summary>
                      <div style={{ marginTop: 12 }}><NodeSettings name={name} protocol={str(o.protocol) || 'vless'} pending={!!st.files[str(o.subscription) || `sub/${name}`]} /></div>
                    </details>
                  )}
                </>
              )}
              {kind === 'interface' && <Obfs name={name} o={o} />}
              {kind === 'group' && <Group name={name} o={o} others={others.filter(([, x]) => o.pick !== 'latency' || x.kind !== 'recheck').map(([n]) => n)} />}
              {kind === 'recheck' && <p class="sr-small sr-sec">Настраивается на вкладке ReCheck.</p>}
              {(kind === 'warp' || kind === 'tgws') && <p class="sr-small sr-sec">Настраивается на вкладке {kind === 'warp' ? 'WARP' : 'Telegram'}.</p>}
              {kind === 'xsteer' && <Xsteer name={name} o={o} />}
            </div>
          </Block>
          {extra.length > 0 && (
            <Block title="Другие ключи" note="Панель их не меняет и сохраняет как есть.">
              <pre class="sr-mono" style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(Object.fromEntries(extra.map((k) => [k, o[k]])), null, 2)}</pre>
            </Block>
          )}
        </div>
        <div class="sr-stack">
          {kind !== 'recheck' && <Block title="Если подключение упало">
            <Seg full value={str(o.on_fail) || 'drop'} disabled={!w} onChange={(v) => set('on_fail', v === 'drop' ? undefined : v)}
              options={[{ v: 'drop', label: 'Не пускать' }, { v: 'direct', label: 'Напрямую' }, { v: 'zapret', label: 'Через zapret' }]} />
            <p class="sr-small sr-muted" style={{ marginTop: 8 }}>«Не пускать» безопаснее: трафик правила не утечёт мимо туннеля.</p>
          </Block>}
          {['tunnel', 'awg', 'xsteer', 'warp'].includes(kind) && (
            <Block title="Через другое подключение" note="Цепочка: сервер этого подключения доступен только через другое.">
              <Select disabled={!w} value={str(o.over)} onChange={(e) => set('over', (e.target as HTMLSelectElement).value)}>
                <option value="">напрямую</option>{others.map(([n]) => <option key={n} value={n}>{n}</option>)}
              </Select>
            </Block>
          )}
          {['interface', 'awg', 'tunnel', 'group'].includes(kind) && <V6 name={name} o={o} kind={kind} />}
          <Block title="Где используется">
            {users.length ? <div class="sr-chips">{users.map((r, i) => <span class="sr-chip" key={i}>{str(r.name)}</span>)}</div> : <span class="sr-muted sr-small">Ни одно правило сюда не ведёт.</span>}
            {w && <div style={{ marginTop: 12 }}><Btn sm kind="danger" icon="trash" onClick={remove}>Удалить подключение</Btn></div>}
          </Block>
        </div>
      </div>
    </div>
  )
}

function AwgConf({ name, conf }: { name: string; conf: string }) {
  const st = useStore()
  const pending = st.files[conf]
  const [text, setText] = useState('')
  return (
    <Field label="Конфигурация" hint={pending ? 'Новый файл будет записан при применении.' : `Файл на роутере: /etc/steer/${conf}. Вставьте новый, чтобы заменить.`}>
      <textarea rows={6} class="sr-mono" disabled={!canWrite()} value={text} placeholder="[Interface] … [Peer] …" onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
      <div><Btn sm disabled={!/\[Peer\]/i.test(text)} onClick={() => { addFile({ path: conf, text: text.trim() + '\n' }); edit((d) => { d.outputs![name].conf = conf }); setText('') }}>Заменить файл</Btn></div>
    </Field>
  )
}

function SubSource({ name, path }: { name: string; path: string }) {
  const st = useStore()
  const [url, setUrl] = useState('')
  const pending = st.files[path]
  return (
    <Field label="Подписка" hint={pending ? ('url' in pending ? `Скачается при применении: ${pending.url}` : 'Ссылки узлов запишутся при применении.') : `Файл: /etc/steer/${path}`}>
      <div style={{ display: 'flex', gap: 8 }}>
        <input style={{ minWidth: 0, flex: 1 }} disabled={!canWrite()} value={url} placeholder="Новая ссылка на подписку https://…" onInput={(e) => setUrl((e.target as HTMLInputElement).value)} />
        <Btn sm disabled={!/^https?:\/\/\S+$/.test(url.trim())} onClick={() => { addFile({ path, url: url.trim() }); edit((d) => { d.outputs![name].subscription = path }); setUrl('') }}>Обновить</Btn>
      </div>
    </Field>
  )
}

/* Какие ключи у какого pick: остальные при смене способа убираются, иначе ядро откажет. */
const PICK_KEYS: Record<string, string[]> = {
  latency: ['tolerance', 'interval', 'url', 'idle_timeout', 'only', 'exclude'], order: ['only', 'exclude'], manual: ['default'], balance: ['weights', 'by'],
}
function Group({ name, o, others }: { name: string; o: Obj; others: string[] }) {
  const w = canWrite()
  const members = arr(o.members)
  const pick = str(o.pick) || 'order'
  const weights = Array.isArray(o.weights) ? (o.weights as number[]) : []
  const setM = (m: string[]) => edit((d) => {
    const x = d.outputs![name]
    if (Array.isArray(x.weights)) { const old = arr(x.members); x.weights = m.map((n) => (x.weights as number[])[old.indexOf(n)] ?? 1); if ((x.weights as number[]).every((v) => v === 1)) delete x.weights }
    x.members = m
    if (x.default && !m.includes(str(x.default))) delete x.default
  })
  const setPick = (v: string) => edit((d) => {
    const x = d.outputs![name]
    for (const k of Object.values(PICK_KEYS).flat()) if (!PICK_KEYS[v]?.includes(k)) delete x[k]
    if (v === 'order') delete x.pick; else x.pick = v
  })
  const setW = (i: number, v: number | undefined) => edit((d) => {
    const x = d.outputs![name]
    const ws = members.map((_, k) => (Array.isArray(x.weights) ? (x.weights as number[])[k] : 1) ?? 1); ws[i] = v ?? 1
    if (ws.every((n) => n === 1)) delete x.weights; else x.weights = ws
  })
  const set = (k: string, v: unknown) => setKey(name, k, v)
  const live = getStore().live
  const free = others.filter((n) => !members.includes(n) && n !== name)
  return (
    <>
      <Field label="Как выбирать">
        <Select disabled={!w} value={pick} onChange={(e) => setPick((e.target as HTMLSelectElement).value)}>
          <option value="order">по порядку — следующий, если первый упал</option><option value="latency">самый быстрый</option>
          <option value="balance">баланс между всеми</option><option value="manual">вручную</option>
        </Select>
      </Field>
      <div class="sr-field"><span>Состав (сверху — главнее){pick === 'balance' && ' · вес — доля новых соединений'}</span>
        {members.map((m, i) => {
          const s = outState(m, getStore().draft?.outputs?.[m], live)
          return (
            <div key={m} class="sr-row" style={{ padding: '4px 0' }}>
              <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span class="sr-rule-num">{i + 1}</span>{m}<State tone={s.tone} text={s.text} /></span>
              <span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                {pick === 'balance' && <input type="number" class="sr-weight" min={1} max={100} disabled={!w} aria-label={`Вес ${m}`} value={weights[i] ?? 1}
                  onInput={(e) => { const n = Number(e.currentTarget.value); if (Number.isInteger(n) && n >= 1 && n <= 100) setW(i, n) }} />}
                {w && <><IconBtn icon="up" label="Выше" disabled={!i} onClick={() => { const x = members.slice(); [x[i - 1], x[i]] = [x[i], x[i - 1]]; setM(x) }} />
                  <IconBtn icon="x" label="Убрать" onClick={() => setM(members.filter((x) => x !== m))} /></>}
              </span>
            </div>
          )
        })}
        {w && free.length > 0 && (
          <Select value="" onChange={(e) => { const v = (e.target as HTMLSelectElement).value; if (v) setM([...members, v]) }}>
            <option value="">+ добавить в группу</option>{free.map((n) => <option key={n} value={n}>{n}</option>)}
          </Select>
        )}
      </div>
      {pick === 'manual' && <Field label="До первого выбора" hint="Какой член работает, пока вы не выбрали другой на карточке «Сейчас»">
        <Select disabled={!w} value={str(o.default)} onChange={(e) => set('default', (e.target as HTMLSelectElement).value)}>
          <option value="">первый в списке</option>{members.map((m) => <option key={m} value={m}>{m}</option>)}
        </Select>
      </Field>}
      {pick === 'balance' && <Field label="Делить">
        <Select disabled={!w} value={str(o.by)} onChange={(e) => set('by', (e.target as HTMLSelectElement).value)}>
          <option value="">каждое соединение отдельно</option><option value="site">один сайт — один член</option><option value="site_client">сайт у одного устройства — один член</option>
        </Select>
      </Field>}
      {(pick === 'latency' || pick === 'order') && <>
        <Countries label="Только страны" hint="По стране живого узла члена. Пусто — любые" value={arr(o.only)} other={arr(o.exclude)} disabled={!w} onChange={(v) => set('only', v)} />
        <Countries label="Кроме стран" hint="Член без известной страны берётся" value={arr(o.exclude)} other={arr(o.only)} disabled={!w} onChange={(v) => set('exclude', v)} />
      </>}
      {pick === 'latency' && <details class="sr-details">
        <summary><Icon name="chevron" size={16} />Замер скорости <span class="sr-muted sr-small">— адрес, интервал, допуск</span></summary>
        <div class="sr-form" style={{ marginTop: 12 }}>
          <Field label="Адрес проверки" hint="http:// или https://, ответ 204 или 200. Пусто — http://cp.cloudflare.com/generate_204">
            <input class="sr-mono" disabled={!w} value={str(o.url)} placeholder="http://cp.cloudflare.com/generate_204" onInput={(e) => { const v = e.currentTarget.value.trim(); if (!v || /^https?:\/\/\S+$/.test(v)) set('url', v) }} />
          </Field>
          <div class="sr-form-2">
            <Num label="Мерить каждые, с" hint="Пусто — 180" min={5} max={86400} placeholder="180" disabled={!w} value={o.interval} onChange={(v) => set('interval', v)} />
            <Num label="Менять, если быстрее на, мс" hint="Пусто — 50; 0 — строго самый быстрый" min={0} max={60000} placeholder="50" disabled={!w} value={o.tolerance} onChange={(v) => set('tolerance', v)} />
            <Num label="Не мерить без трафика дольше, с" hint="Пусто или 0 — мерить всегда" min={0} max={86400} placeholder="0" disabled={!w} value={o.idle_timeout} onChange={(v) => set('idle_timeout', v)} />
          </div>
        </div>
      </details>}
    </>
  )
}

/* Узлы подписки теперь выбираются в правилах. Старая спека могла сузить саму подписку (nodes, слова, страны) —
 * тогда и в правилах видна только часть: сказать об этом и дать вернуть все варианты. */
const NARROW_KEYS = ['nodes', 'only_name', 'exclude_name', 'only', 'exclude']
function NarrowedNote({ name, o }: { name: string; o: Obj }) {
  const keys = NARROW_KEYS.filter((k) => Array.isArray(o[k]) ? (o[k] as unknown[]).length > 0 : o[k] !== undefined)
  if (!keys.length) return null
  const what = [Array.isArray(o.nodes) && o.nodes.length ? 'выбранные узлы' : '', (o.only_name || o.only) ? 'фильтр «только»' : '', (o.exclude_name || o.exclude) ? 'фильтр «кроме»' : ''].filter(Boolean)
  return (
    <div class="sr-callout">
      <p class="sr-small">Подписка сужена: {what.join(', ')}. Так её настраивали раньше — теперь варианты выбираются в правилах, в «Куда».</p>
      {canWrite() && <div style={{ marginTop: 8 }}><Btn sm onClick={() => edit((d) => { for (const k of NARROW_KEYS) delete d.outputs![name][k] })}>Брать все варианты</Btn></div>}
    </div>
  )
}

/** Автообновление подписки: как часто роутер скачивает её заново (бэкенд subs / sub_set / sub_refresh). */
const EVERY: { v: string; label: string }[] = [{ v: '0', label: 'Выкл' }, { v: '21600', label: '6 ч' }, { v: '43200', label: '12 ч' }, { v: '86400', label: 'Сутки' }]
function SubAuto({ path }: { path: string }) {
  const st = useStore()
  const w = canWrite()
  const pending = st.files[path]
  const [info, setInfo] = useState<SubInfo | null | undefined>(undefined)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const load = () => rpc.subs().then((r) => setInfo(r.items.find((x) => x.path === path) ?? null)).catch(() => setInfo(null))
  useEffect(() => { if (hasMethod('subs')) void load(); else setInfo(null) }, [path, pending ? 1 : 0])
  if (!hasMethod('subs')) return <p class="sr-small sr-muted">Автообновление подписки появится с обновлением панели на роутере.</p>
  if (pending) return <p class="sr-small sr-muted">Автообновление включится после «Сохранить и применить»: раз в сутки, частоту можно поменять здесь же.</p>
  if (info === undefined) return <Spin />
  if (!info?.known) return <p class="sr-small sr-muted">Роутер не знает ссылку этой подписки — обновлять нечем. Вставьте ссылку заново выше: дальше она будет обновляться сама.</p>
  const every = String(info.every ?? 0)
  const run = async (what: string, f: () => Promise<unknown>) => {
    setBusy(what); setMsg('')
    try { await f(); await load() } catch (e) { setMsg(e instanceof Error ? e.message : String(e)) } finally { setBusy('') }
  }
  const when = info.at ? new Date(info.at * 1000).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''
  return (
    <div class="sr-form">
      <Labeled label="Обновлять подписку">
        <Seg full value={every} disabled={!w || !!busy} onChange={(v) => run('set', () => rpc.subSet(path, Number(v)))} options={EVERY} />
      </Labeled>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <span class="sr-small sr-muted">{info.host ? `${info.host} · ` : ''}{when ? `скачана ${when}` : 'ещё не скачивалась'}{info.ok === false ? ` — ошибка: ${info.message || info.code || 'не скачалась'}` : ''}</span>
        {w && <Btn sm disabled={!!busy} onClick={() => run('now', async () => { const r = await rpc.subRefresh(path); for (const n of info.outputs) forgetNodes(n); if ((r as { ok?: boolean; message?: string }).ok === false) throw new Error((r as { message?: string }).message || 'не скачалась') })}>{busy === 'now' ? 'Обновляю…' : 'Обновить сейчас'}</Btn>}
      </div>
      {msg && <p role="alert" class="sr-small sr-callout bad">{msg}</p>}
    </div>
  )
}

/* IPv6 подключения: «как решит ядро» (ключа нет) — по возможностям вида; routed/nat — только интерфейс и AWG. */
const V6_HINT: Record<string, string> = {
  '': 'Ядро решит само: на роутере — без подмены адресов, если туннель выдаёт свой префикс, иначе с подменой',
  routed: 'Хост на той стороне выдал префикс — устройства получают из него настоящие адреса IPv6',
  nat: 'Устройства выходят в IPv6 под адресом туннеля (подмена NAT66)',
  off: 'IPv6 через это подключение не идёт. Что делать с IPv6 таких правил — решает настройка семейства в правиле',
}
function V6({ name, o, kind }: { name: string; o: Obj; kind: string }) {
  const w = canWrite()
  const full = kind === 'interface' || kind === 'awg'
  const v = str(o.ipv6) as '' | 'routed' | 'nat' | 'off'
  const [prefix, setPrefix] = useState(str(o.prefix))
  const pOk = !prefix || /^[0-9a-f:]+::?\/(\d|[1-5]\d|6[0-4])$/i.test(prefix.trim())
  const set = (k: string, x?: string) => edit((d) => { const out = d.outputs![name]; if (x) out[k] = x; else delete out[k]; if (out.ipv6 !== 'routed') delete out.prefix })
  const opts = full ? [{ v: '' as const, label: 'Авто' }, { v: 'routed' as const, label: 'Префикс' }, { v: 'nat' as const, label: 'Подмена' }, { v: 'off' as const, label: 'Выкл' }]
    : [{ v: '' as const, label: 'Авто' }, { v: 'off' as const, label: 'Выкл' }]
  return (
    <Block title="IPv6">
      <Seg full value={full || v !== 'routed' && v !== 'nat' ? v : ''} disabled={!w} onChange={(x) => set('ipv6', x)} options={opts} />
      <p class="sr-small sr-muted" style={{ marginTop: 8 }}>{V6_HINT[v] ?? ''}</p>
      {v === 'routed' && <Field label="Префикс" hint="Например 2001:db8:1::/56. Пусто — взять из адресов сети">
        <input class="sr-mono" disabled={!w} value={prefix} placeholder="из адресов сети" onInput={(e) => setPrefix(e.currentTarget.value)} onBlur={() => pOk && set('prefix', prefix.trim() || undefined)} />
        {!pOk && <p role="alert" class="sr-small sr-callout bad">Нужен префикс длиной 1–64 без адреса хоста, например 2001:db8:1::/56</p>}
      </Field>}
    </Block>
  )
}

/** Изменить ключ выхода: undefined, пустая строка, false и пустой список убирают ключ (умолчание ядра). */
const setKey = (name: string, k: string, v: unknown) => edit((d) => {
  const x = d.outputs![name]
  if (v === undefined || v === '' || v === false || (Array.isArray(v) && !v.length)) delete x[k]; else x[k] = v as never
})

/* Пул узлов туннеля: у hysteria2 одно QUIC-соединение на все потоки — только interval и silence. */
function Pool({ name, o }: { name: string; o: Obj }) {
  const w = canWrite()
  const proto = str(o.protocol) || 'vless'
  const hy = proto === 'hysteria2'
  const set = (k: string, v: unknown) => setKey(name, k, v)
  const latency = str(o.pick) === 'latency'
  const active = Number(o.active ?? 1)
  return <>
    {!hy && <div class="sr-form-2">
      <Num label="Сколько узлов держать" hint="Больше одного — пул: трафик делится между ними" min={1} max={64} placeholder="1" disabled={!w} value={o.active}
        onChange={(v) => edit((d) => { const x = d.outputs![name]; if (!v || v === 1) { delete x.active; delete x.by } else x.active = v })} />
      <Field label="Делить трафик"><Select disabled={!w || active < 2} value={str(o.by)} onChange={(e) => set('by', (e.target as HTMLSelectElement).value)}>
        <option value="">по соединениям</option><option value="site">по сайтам</option><option value="site_client">по сайту и устройству</option></Select></Field>
    </div>}
    {!hy && <Labeled label="Какие узлы брать">
      <Seg full disabled={!w} value={latency ? 'latency' : 'order'} onChange={(v) => edit((d) => { const x = d.outputs![name]; if (v === 'latency') x.pick = 'latency'; else { delete x.pick; delete x.tolerance } })}
        options={[{ v: 'order', label: 'По порядку' }, { v: 'latency', label: 'Самые быстрые' }]} />
    </Labeled>}
    <details class="sr-details">
      <summary><Icon name="chevron" size={16} />Проверка узлов</summary>
      <div class="sr-form" style={{ marginTop: 12 }}>
        <div class="sr-form-2">
          <Num label="Проверять каждые, с" hint={latency ? 'И замер всех узлов. Пусто — 180' : 'Пусто — 60'} min={5} max={86400} placeholder={latency ? '180' : '60'} disabled={!w} value={o.interval} onChange={(v) => set('interval', v)} />
          {latency && <Num label="Менять узел, если быстрее на, мс" hint="Пусто — 50; 0 — на любой более быстрый" min={0} max={60000} placeholder="50" disabled={!w} value={o.tolerance} onChange={(v) => set('tolerance', v)} />}
          <Num label="Узел молчит дольше, с" hint={`Тогда узел проверяется сразу. 0 — не следить. Пусто — ${hy ? 30 : 20}`} min={0} max={32767} placeholder={hy ? '30' : '20'} disabled={!w} value={o.silence}
            onChange={(v) => set('silence', v !== undefined && v > 0 && v < 5 ? 5 : v)} />
        </div>
        {proto === 'vless' && <Row label="Не проверять сертификат узлов" hint="Нужно для узлов с allowInsecure. Включайте, только если доверяете сети до узла">
          <Switch label="Не проверять сертификат узлов" disabled={!w} on={o.insecure === true} onChange={(v) => set('insecure', v)} />
        </Row>}
        {o.insecure === true && <p class="sr-small sr-callout bad">Сертификаты узлов не проверяются — steer diag будет об этом напоминать.</p>}
      </div>
    </details>
  </>
}

/* WireGuard поверх поддельного TCP: у интерфейса, нужен плагин obfs. Включается, когда оба адреса верные. */
const hostPort = (v: string) => /^(\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:]+\]):\d{1,5}$/i.test(v.trim())
function Obfs({ name, o }: { name: string; o: Obj }) {
  const st = useStore(), w = canWrite()
  const ob = (o.obfs && typeof o.obfs === 'object' ? o.obfs : null) as Obj | null
  const has = !!st.state?.plugins?.obfs
  const [server, setServer] = useState(str(ob?.server)), [listen, setListen] = useState(str(ob?.listen) || '127.0.0.1:51820')
  const ok = hostPort(server) && hostPort(listen)
  const write = (sv: string, ls: string) => edit((d) => { d.outputs![name].obfs = { ...(ob ?? {}), server: sv.trim(), listen: ls.trim() } })
  if (!has && !ob) return <Row label="Обфускация" hint="WireGuard поверх поддельного TCP. Нужен плагин «Обфускация» — Настройки → Плагины"><span class="sr-muted sr-small">нет плагина</span></Row>
  return <>
    <Row label="Обфускация" hint="WireGuard поверх поддельного TCP — если провайдер режет UDP. На VPS нужен steer obfs-server">
      <Switch label="Обфускация" disabled={!w || (!ob && !ok)} on={!!ob} onChange={(v) => v ? write(server, listen) : edit((d) => { delete d.outputs![name].obfs })} />
    </Row>
    <div class="sr-form-2">
      <Field label="Сервер обфускации" hint="Адрес:порт на VPS цифрами">
        <input class="sr-mono" disabled={!w} value={server} placeholder="203.0.113.10:4567" onInput={(e) => { const v = e.currentTarget.value; setServer(v); if (ob && hostPort(v) && hostPort(listen)) write(v, listen) }} />
      </Field>
      <Field label="Локальный адрес" hint="Должен совпадать с Endpoint пира WireGuard">
        <input class="sr-mono" disabled={!w} value={listen} onInput={(e) => { const v = e.currentTarget.value; setListen(v); if (ob && hostPort(server) && hostPort(v)) write(server, v) }} />
      </Field>
    </div>
    {((server && !hostPort(server)) || (listen && !hostPort(listen))) && <p class="sr-small sr-callout bad">Нужен адрес:порт цифрами, например 203.0.113.10:4567</p>}
  </>
}

/* xsteer: файл конфигурации и транспорт потока. */
function Xsteer({ name, o }: { name: string; o: Obj }) {
  const w = canWrite()
  return <>
    <AwgConf name={name} conf={str(o.conf) || `xsteer/${name}.conf`} />
    <Row label="Поток поверх TCP" hint="Если UDP до хаба режется. Хаб должен принимать поток">
      <Switch label="Поток поверх TCP" disabled={!w} on={o.stream === true} onChange={(v) => edit((d) => { const x = d.outputs![name]; if (v) x.stream = true; else { delete x.stream; delete x.stream_port } })} />
    </Row>
    {o.stream === true && <Num label="Порт потока" hint="Пусто — порт хаба из Endpoint" min={1} max={65535} placeholder="как в Endpoint" disabled={!w} value={o.stream_port} onChange={(v) => setKey(name, 'stream_port', v)} />}
  </>
}
