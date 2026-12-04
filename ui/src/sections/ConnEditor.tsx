import { useEffect, useState } from 'preact/hooks'
import { Icon } from '../icons'
import { addFile, canWrite, edit, getStore, useStore } from '../store'
import { arr, bytes, isConnection, isGenerated, kindLabel, outBytes, outState, outTitle, safeId, str, uniqueKey } from '../model'
import { hasMethod, rpc, type NodeInfo, type NodeList, type Obj } from '../rpc'
import { Block, Btn, Field, IconBtn, Page, Seg, Spin, State } from '../ui/kit'
import { Select } from '../ui/Select'
import { hasWord, Words } from '../ui/Words'

type NewKind = 'awg' | 'tunnel' | 'interface' | 'group'
const TYPES: { k: NewKind | 'warp' | 'tgws'; title: string; text: string; color: string; mark: string }[] = [
  { k: 'awg', title: 'WireGuard / AmneziaWG', text: 'Вставить или загрузить файл .conf', color: '#88171a', mark: 'WG' },
  { k: 'tunnel', title: 'VLESS, Hysteria2, прокси', text: 'Подписка по ссылке или ссылки узлов', color: '#5e72e4', mark: 'VL' },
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
  const id = uniqueKey(safeId(title || (kind === 'awg' ? 'wg' : kind === 'tunnel' ? proto : kind === 'interface' ? dev : 'group') || 'out', 'out'), st.draft?.outputs)
  const ok = kind === 'awg' ? /\[Interface\]/i.test(conf) && /\[Peer\]/i.test(conf)
    : kind === 'tunnel' ? (src === 'url' ? /^https?:\/\/\S+$/.test(sub.trim()) : /:\/\//.test(sub))
    : kind === 'interface' ? !!dev : kind === 'group'
  const create = () => {
    edit((d) => {
      d.outputs ??= {}
      if (kind === 'awg') d.outputs[id] = { kind: 'awg', conf: `awg/${id}.conf` }
      if (kind === 'tunnel') d.outputs[id] = { kind: 'tunnel', protocol: proto, subscription: `sub/${id}` }
      if (kind === 'interface') d.outputs[id] = { kind: 'interface', device: dev }
      if (kind === 'group') d.outputs[id] = { kind: 'group', pick: 'order', members: Object.entries(d.outputs).filter(([n, o]) => isConnection(o) && !isGenerated(n) && str(o.kind) !== 'group').slice(0, 2).map(([n]) => n) }
    })
    if (kind === 'awg') addFile({ path: `awg/${id}.conf`, text: conf.trim() + '\n' })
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
      {!kind ? (
        <div class="sr-grid sr-grid-3">
          {TYPES.map((t) => {
            const off = (t.k === 'tunnel' && !kinds.has('tunnel')) || (t.k === 'warp' && !kinds.has('warp')) || (t.k === 'tgws' && !kinds.has('tgws'))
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
            {kind === 'tunnel' && (
              <>
                <Field label="Протокол"><Select value={proto} onChange={(e) => setProto((e.target as HTMLSelectElement).value)}>{PROTOCOLS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
                <Seg value={src} onChange={setSrc} options={[{ v: 'url', label: 'Подписка по ссылке' }, { v: 'links', label: 'Ссылки узлов' }]} />
                {src === 'url'
                  ? <Field label="Ссылка на подписку" hint="Роутер скачает её при применении и будет обновлять."><input value={sub} placeholder="https://panel.example.net/sub/…" onInput={(e) => setSub((e.target as HTMLInputElement).value)} /></Field>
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
  const users = (st.draft?.rules ?? []).filter((r) => str(r.out) === name)
  const kind = str(o.kind)
  const others = Object.entries(st.draft?.outputs ?? {}).filter(([n, x]) => n !== name && isConnection(x) && !isGenerated(n))
  const remove = () => {
    if (users.length) { alert(`Подключение используют правила: ${users.map((r) => str(r.name)).join(', ')}. Сначала переключите их на другое.`); return }
    if (!confirm(`Удалить подключение «${name}»?`)) return
    edit((d) => { delete d.outputs![name] }); onBack()
  }
  const known = new Set(['kind', 'device', 'conf', 'protocol', 'subscription', 'on_fail', 'over', 'members', 'pick', 'active', 'by', 'transport', 'title', 'count', 'countries', 'domain', 'nodes', 'only', 'exclude', 'only_name', 'exclude_name', 'tags', 'ipv6', 'prefix'])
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
      <div class="sr-cols">
        <div class="sr-stack">
          <Block title="Подключение">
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
                  <Nodes name={name} o={o} />
                  <div class="sr-form-2">
                    <Field label="Сколько узлов держать" hint="Больше одного — пул: трафик делится между ними"><input type="number" min={1} max={8} disabled={!w} value={str(o.active) || '1'} onInput={(e) => { const v = Number((e.target as HTMLInputElement).value); set('active', v > 1 ? v : undefined) }} /></Field>
                    <Field label="Делить трафик"><Select disabled={!w} value={str(o.by)} onChange={(e) => set('by', (e.target as HTMLSelectElement).value)}>
                      <option value="">по соединениям</option><option value="site">по сайтам</option><option value="site_client">по сайту и устройству</option></Select></Field>
                  </div>
                </>
              )}
              {kind === 'group' && <Group name={name} o={o} others={others.filter(([, x]) => o.pick !== 'latency' || x.kind !== 'recheck').map(([n]) => n)} />}
              {kind === 'recheck' && <p class="sr-small sr-sec">Настраивается на вкладке ReCheck.</p>}
              {(kind === 'warp' || kind === 'tgws') && <p class="sr-small sr-sec">Настраивается на вкладке {kind === 'warp' ? 'WARP' : 'Telegram'}.</p>}
              {kind === 'xsteer' && <p class="sr-small sr-sec">xsteer: файл {str(o.conf) || `xsteer/${name}.conf`}</p>}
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
        <input disabled={!canWrite()} value={url} placeholder="Новая ссылка на подписку https://…" onInput={(e) => setUrl((e.target as HTMLInputElement).value)} />
        <Btn sm disabled={!/^https?:\/\/\S+$/.test(url.trim())} onClick={() => { addFile({ path, url: url.trim() }); edit((d) => { d.outputs![name].subscription = path }); setUrl('') }}>Обновить</Btn>
      </div>
    </Field>
  )
}

function Group({ name, o, others }: { name: string; o: Obj; others: string[] }) {
  const w = canWrite()
  const members = arr(o.members)
  const setM = (m: string[]) => edit((d) => { d.outputs![name].members = m })
  const live = getStore().live
  const free = others.filter((n) => !members.includes(n) && n !== name)
  return (
    <>
      <Field label="Как выбирать">
        <Select disabled={!w} value={str(o.pick) || 'order'} onChange={(e) => edit((d) => { d.outputs![name].pick = (e.target as HTMLSelectElement).value })}>
          <option value="order">по порядку — следующий, если первый упал</option><option value="latency">самый быстрый</option>
          <option value="balance">баланс между всеми</option><option value="manual">вручную</option>
        </Select>
      </Field>
      <div class="sr-field"><span>Состав (сверху — главнее)</span>
        {members.map((m, i) => {
          const s = outState(m, getStore().draft?.outputs?.[m], live)
          return (
            <div key={m} class="sr-row" style={{ padding: '4px 0' }}>
              <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span class="sr-rule-num">{i + 1}</span>{m}<State tone={s.tone} text={s.text} /></span>
              {w && <span><IconBtn icon="up" label="Выше" disabled={!i} onClick={() => { const x = members.slice(); [x[i - 1], x[i]] = [x[i], x[i - 1]]; setM(x) }} />
                <IconBtn icon="x" label="Убрать" onClick={() => setM(members.filter((x) => x !== m))} /></span>}
            </div>
          )
        })}
        {w && free.length > 0 && (
          <Select value="" onChange={(e) => { const v = (e.target as HTMLSelectElement).value; if (v) setM([...members, v]) }}>
            <option value="">+ добавить в группу</option>{free.map((n) => <option key={n} value={n}>{n}</option>)}
          </Select>
        )}
      </div>
    </>
  )
}

/** Какие узлы подписки брать: слова в имени узла и конкретные узлы из списка. */
function Nodes({ name, o }: { name: string; o: Obj }) {
  const st = useStore()
  const w = canWrite()
  const feats = st.live?.status?.features ?? []
  const set = (k: string, v: unknown) => edit((d) => { const x = d.outputs![name]; if (v === undefined || (Array.isArray(v) && !v.length)) delete x[k]; else x[k] = v as never })
  const [list, setList] = useState<NodeList | null>(null)
  const [open, setOpen] = useState(false)
  const pendingSub = !!st.files[str(o.subscription) || `sub/${name}`]
  useEffect(() => {
    if (!open || !hasMethod('nodes') || pendingSub) return
    let live = true
    rpc.nodes(name).then((r) => { if (live) setList(r) }).catch((e) => { if (live) setList({ ok: false, message: e instanceof Error ? e.message : String(e) }) })
    return () => { live = false }
  }, [open, name, pendingSub, st.live?.status?.outputs?.[name] ? 1 : 0])
  const picked = (o.nodes as (number | string)[] | undefined) ?? []
  const byName = feats.includes('node_names')
  const isOn = (n: NodeInfo) => picked.includes(byName ? n.name : n.index) || picked.includes(n.name) || picked.includes(n.index)
  const toggle = (n: NodeInfo) => {
    const key = byName ? n.name : n.index
    const rest = picked.filter((p) => p !== n.name && p !== n.index)
    set('nodes', isOn(n) ? rest : [...rest, key])
  }
  const onlyName = arr(o.only_name)
  const exName = arr(o.exclude_name)
  const words = [...onlyName]
  const [q, setQ] = useState('')
  const plug = ((st.live?.status?.outputs?.[name] as Obj | undefined)?.plugin as Obj | undefined)?.state as Obj | undefined
  const activeIdx = new Set(((plug?.active as Obj[] | undefined) ?? []).map((a) => Number(a.index)))
  const label = (n: NodeInfo) => n.name || `Узел ${n.index + 1}`
  const shown = (list?.nodes ?? []).filter((n) => (!words.length || hasWord(n.name, words)) && (!q || hasWord(label(n) + ' ' + (n.cc ?? '') + ' ' + (n.type ?? ''), [q])))
  const pickedFirst = [...shown.filter(isOn), ...shown.filter((n) => !isOn(n))]
  return (
    <div class="sr-form">
      <div class="sr-form-2">
        {feats.includes('node_only_name') && <Words label="Только со словами"  value={onlyName} disabled={!w} placeholder="Мобильный, LTE…" hint="В имени узла подписки. Пусто — любые" onChange={(v) => set('only_name', v)} />}
        {feats.includes('exclude') && <Words label="Кроме слов"  value={exName} disabled={!w} placeholder="Россия, Тест…" hint="Такие узлы не берутся никогда" onChange={(v) => set('exclude_name', v)} />}
      </div>
      <details class="sr-details" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
        <summary><Icon name="chevron" size={16} />Узлы подписки <span class="sr-muted sr-small">— {picked.length ? `выбрано ${picked.length}` : 'любой рабочий'}</span></summary>
        <div style={{ marginTop: 12 }}>
          {pendingSub ? <p class="sr-small sr-muted">Подписка скачается при применении — потом здесь появятся её узлы.</p>
            : !hasMethod('nodes') ? <p class="sr-small sr-muted">Список узлов появится с обновлением панели на роутере.</p>
            : !list ? <Spin />
            : list.ok === false ? <p class="sr-small sr-muted">{list.code === 'no_subscription' ? 'Подписка ещё не скачана — нажмите «Сохранить и применить».' : list.message}</p>
            : <>
              <p class="sr-small sr-sec" style={{ marginBottom: 8 }}>Отметьте узлы — туннель будет держаться только их. Ничего не отмечено — первый рабочий. Узлов: {list.usable ?? 0}{list.skipped ? `, ещё ${list.skipped} не подходят` : ''}.</p>
              {(list.nodes?.length ?? 0) > 8 && <input class="sr-nodes-q" value={q} placeholder="Найти: страна, слово, tcp…" onInput={(e) => setQ((e.target as HTMLInputElement).value)} />}
              {!byName && <p class="sr-small sr-muted" style={{ marginBottom: 8 }}>Ядро роутера помнит узлы по номеру: после обновления подписки выбор может съехать.</p>}
              <div class="sr-pick sr-nodes">
                {pickedFirst.map((n) => {
                  const on = isOn(n)
                  return (
                    <div key={n.index} class={`sr-pick-row${on ? ' on' : ''}`}>
                      <button type="button" role="checkbox" aria-checked={on} disabled={!w} onClick={() => toggle(n)}>
                        <span class="sr-tick" aria-hidden="true">{on && <Icon name="check" size={13} />}</span>
                        <span class={n.name ? '' : 'sr-muted'}>{label(n)}{!n.name && n.cc ? ` · ${n.cc}` : ''}</span>
                        <span class="sr-pick-meta sr-small">{activeIdx.has(n.index) && <span class="sr-badge">сейчас</span>}<span class="sr-muted">{n.excluded ? 'исключён словами' : n.type}</span></span>
                      </button>
                    </div>
                  )
                })}
                {!pickedFirst.length && <span class="sr-muted sr-small">Ничего не нашлось.</span>}
              </div>
            </>}
        </div>
      </details>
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
