import { useEffect, useState } from 'preact/hooks'
import { Icon } from '../icons'
import { addFile, canWrite, edit, getStore, useStore } from '../store'
import { arr, catalogServices, listNameFor, listObjFor, ruleOn, str } from '../model'
import { rpc, type Obj } from '../rpc'
import { Block, Btn, Field, Page, Seg, SvcIco, Switch, Group } from '../ui/kit'
import { ConnCard } from './ConnCard'
import { removeConnection } from '../route'

const DOMAIN = /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$/

export default function Telegram() {
  const st = useStore()
  const w = canWrite()
  const has = (st.state?.kinds ?? []).includes('tgws')
  const outs = Object.entries(st.draft?.outputs ?? {}).filter(([, o]) => str(o.kind) === 'tgws')
  const sub = 'Telegram через Cloudflare — без прокси и настроек в приложении на телефонах и компьютерах'
  if (!has) return (
    <Page title="Telegram" sub={sub}>
      <div class="sr-callout">Нужен плагин ядра <b>tgws</b> (мост Telegram, репозиторий splify2-extended-plugins). Поставить можно в «Настройки».</div>
    </Page>
  )
  if (!outs.length) return <Page title="Telegram" sub={sub}><Enable /></Page>
  const [name, o] = outs[0]
  return (
    <Page title="Telegram" sub={sub}>
      <div class="sr-cols">
        <div class="sr-stack">
          <ConnCard name={name} o={o} live={st.live} names={[name]} used={(st.draft?.rules ?? []).filter((r) => str(r.out) === name).length} onOpen={() => {}} />
          <TgRule name={name} />
          <Block title="Мост">
            <div class="sr-form">
              <Field label="Домен моста" hint="Домен за Cloudflare, который ведёт в Telegram">
                <input class="sr-mono" disabled={!w} value={str(o.domain)} placeholder="публичные домены" onInput={(e) => edit((d) => { const v = (e.target as HTMLInputElement).value.trim(); if (v) d.outputs![name].domain = v; else delete d.outputs![name].domain })} />
              </Field>
              <Group label="Если мост не работает">
                <Seg full value={str(o.on_fail) || 'drop'} disabled={!w} onChange={(v) => edit((d) => { if (v === 'drop') delete d.outputs![name].on_fail; else d.outputs![name].on_fail = v })}
                  options={[{ v: 'drop', label: 'Не пускать' }, { v: 'direct', label: 'Напрямую' }, { v: 'zapret', label: 'Через zapret' }]} />
              </Group>
            </div>
          </Block>
        </div>
        <PluginSettings />
      </div>
      {w && <Remove name={name} />}
    </Page>
  )
}

/** Первое включение: домен + правило для каталога Telegram одним действием. */
function Enable() {
  const st = useStore()
  const [domain, setDomain] = useState('')
  const ok = DOMAIN.test(domain.trim())
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const go = () => {
    edit((d) => {
      d.outputs ??= {}
      d.outputs.telegram = { kind: 'tgws', domain: domain.trim() }
    })
    ensureRule('telegram')
  }
  /* Без своего домена: публичные зоны сообщества (default_domains в настройках плагина, ядро 2.3.1+ с work/231-steerui). */
  const goPublic = async () => {
    setBusy(true); setErr('')
    try {
      const got = await rpc.pluginGet('tgws')
      // Ключи, которых нет в схеме плагина (остались от старой версии), бэкенд отвергнет — их не отправляем.
      const props = (got.schema?.properties ?? {}) as Obj
      const cur = Object.fromEntries(Object.entries(got.settings ?? {}).filter(([k]) => k in props))
      if (!cur.default_domains) await rpc.pluginSet('tgws', { ...cur, default_domains: true })
      edit((d) => { d.outputs ??= {}; d.outputs.telegram = { kind: 'tgws' } })
      ensureRule('telegram')
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
    setBusy(false)
  }
  return (
    <Block>
      <div class="sr-hero" style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        <SvcIco color="#229ed9" mark="TG" />
        <div class="sr-form" style={{ flex: 1 }}>
          <div><b>Включить мост Telegram</b><p class="sr-small sr-sec" style={{ marginTop: 4 }}>Роутер перехватит соединения Telegram и проведёт их через Cloudflare по WebSocket. Работает на всех устройствах сети сразу.</p></div>
          <Field label="Домен моста" hint="Домен за Cloudflare, который ведёт в Telegram. Есть у вашего сервера или в списках сообщества.">
            <div style={{ display: 'flex', gap: 8 }}>
              <input class="sr-mono" value={domain} placeholder="tg.example.net" onInput={(e) => setDomain((e.target as HTMLInputElement).value)} />
              <Btn kind="primary" disabled={!ok || !canWrite() || !st.catalog} onClick={go}>Включить</Btn>
            </div>
          </Field>
          <div class="sr-or"><span>или</span></div>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <Btn disabled={busy || !canWrite() || !st.catalog} onClick={() => void goPublic()}>{busy ? 'Включаю…' : 'Включить без своего домена'}</Btn>
            <span class="sr-small sr-sec">Публичные домены проектов tgws (20 зон Cloudflare). Проще, но их может заблокировать провайдер — свой домен надёжнее.</span>
          </div>
          {err && <p class="sr-small sr-state bad">{err}</p>}
          {!st.catalog && <p class="sr-small sr-muted">{st.catalogError ? `Каталог списков не загрузился: ${st.catalogError}` : 'Каталог списков загружается — без него не из чего собрать правило.'}</p>}
        </div>
      </div>
    </Block>
  )
}

/** Правило «Telegram → мост»: найти существующее или создать из каталога. */
function ensureRule(out: string) {
  const s = getStore()
  // id в каталоге — с источником (svc_itdoginfo_telegram, itdoginfo:telegram…): ищем по названию.
  const svc = catalogServices(s.catalog).find((x) => /^telegram$/i.test(x.name.trim()) && x.entry)
  edit((d) => {
    d.rules ??= []
    const ex = d.rules.find((r) => str(r.out) === out)
    if (ex) { delete ex.enabled; return }
    // Ядро не примет правило моста без списков (to пустой) — без списка Telegram правило не заводим.
    if (!svc?.entry) return
    d.lists ??= {}
    // Тот же файл уже заведён другим правилом — переиспользовать список, а не плодить копию.
    const obj = listObjFor(svc.entry)
    const same = Object.entries(d.lists).find(([, l]) => JSON.stringify(l) === JSON.stringify(obj))?.[0]
    const ln = same ?? listNameFor(svc)
    if (!d.lists[ln]) d.lists[ln] = obj
    d.rules.unshift({ name: 'Telegram', to: [ln], out })
  })
  if (svc?.entry && !svc.entry.present && svc.entry.url) addFile({ path: 'lists/' + svc.entry.file, url: svc.entry.url })
}

function TgRule({ name }: { name: string }) {
  const st = useStore()
  const rules = (st.draft?.rules ?? []).map((r, i) => [r, i] as const).filter(([r]) => str(r.out) === name)
  const on = rules.some(([r]) => ruleOn(r))
  return (
    <Block>
      <div class="sr-row" style={{ padding: 0 }}>
        <div class="sr-row-label">Направлять Telegram в мост
          <small>{rules.length ? `Правило: ${rules.map(([r, i]) => `№${i + 1} «${str(r.name)}»`).join(', ')}` : 'Правила пока нет — включите, и я его создам'}</small>
        </div>
        <Switch on={on} disabled={!canWrite()} label="Правило Telegram" onChange={(v) => {
          if (v) ensureRule(name)
          else edit((d) => { for (const r of d.rules ?? []) if (str(r.out) === name) r.enabled = false })
        }} />
      </div>
    </Block>
  )
}

/** Выключить Telegram совсем: мост и правила, что вели только в него. Списки и плагин остаются. */
function Remove({ name }: { name: string }) {
  const st = useStore()
  const rules = (st.draft?.rules ?? []).filter((r) => str(r.out) === name)
  return (
    <Block title="Выключить Telegram" note={rules.length ? `Вместе с мостом уйдёт правило: ${rules.map((r) => `«${str(r.name)}»`).join(', ')} — Telegram пойдёт как раньше, по остальным правилам` : 'Правил на мост нет'}>
      <Btn sm kind="danger" icon="trash" onClick={() => {
        if (confirm('Выключить мост Telegram? Мост и его правило удалятся после «Сохранить и применить». Плагин tgws и его настройки останутся — включить снова можно здесь же.'))
          edit((d) => { d.rules = (d.rules ?? []).filter((r) => str(r.out) !== name); removeConnection(d, name) })
      }}>Выключить мост</Btn>
    </Block>
  )
}

/* Настройки плагина tgws (settings.schema.json): сохраняются отдельно от спеки, своей кнопкой. */
function PluginSettings() {
  const st = useStore()
  const w = canWrite()
  const [base, setBase] = useState<Obj | null>(null)
  const [cur, setCur] = useState<Obj>({})
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  useEffect(() => { rpc.pluginGet('tgws').then((r) => { setBase(r.settings ?? {}); setCur(r.settings ?? {}) }, (e) => setErr(e instanceof Error ? e.message : String(e))) }, [])
  const set = (k: string, v: unknown) => { setSaved(false); setCur((c) => { const n = { ...c }; if (v === undefined || (Array.isArray(v) && !v.length)) delete n[k]; else n[k] = v as never; return n }) }
  const dirty = base && JSON.stringify(base) !== JSON.stringify(cur)
  const save = async () => {
    setBusy(true); setErr('')
    try { await rpc.pluginSet('tgws', cur); setBase(cur); setSaved(true) } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
    setBusy(false)
  }
  const lines = (k: string) => arr(cur[k]).join('\n')
  const setLines = (k: string, t: string) => set(k, t.split('\n').map((x) => x.trim()).filter(Boolean))
  // Туннели WARP создаёт steer (warp.1, warp.2): в списке интерфейсов системы их нет — берём из выходов
  // вида warp в спеке и их членов в статусе. awg0 и прочие wg — не WARP, их не предлагаем первыми.
  const warpOuts = Object.entries(st.draft?.outputs ?? {}).filter(([, o]) => str((o as Obj).kind) === 'warp').map(([n]) => n)
  const warpDevs = Object.entries(st.live?.status?.outputs ?? {})
    .filter(([n, o]) => warpOuts.some((w) => n.startsWith(w + '.')) && o.device).map(([, o]) => String(o.device))
  const ifaces = [...new Set([...warpDevs, ...(st.live?.ifaces ?? []).map((i) => i.name).filter((n) => /warp|cf/i.test(n))])]
  return (
    <Block title="Настройки моста" note="Сохраняются сразу, отдельно от «Сохранить и применить»."
      actions={w && <Btn sm kind={dirty ? 'primary' : undefined} disabled={!dirty || busy} onClick={() => void save()}>{saved && !dirty ? <><Icon name="check" size={14} />Сохранено</> : 'Сохранить'}</Btn>}>
      {err && <div class="sr-callout bad" style={{ marginBottom: 10 }}>{err}</div>}
      {!base ? <p class="sr-muted sr-small">{err ? '' : 'Загружаю…'}</p> : (
        <div class="sr-form">
          <div class="sr-row"><div class="sr-row-label">Подбирать пути сам<small>Пути до дата-центров меряются при запуске и каждые 6 часов</small></div>
            <Switch on={cur.pick !== false} disabled={!w} label="Автоподбор" onChange={(v) => set('pick', v ? undefined : false)} /></div>
          <ListField label="Запасные домены" hint="Если домен моста не отвечает — по порядку" value={arr(cur.domains)} disabled={!w} valid={(x) => DOMAIN.test(x)} placeholder="tg2.example.net" onChange={(v) => set('domains', v)} />
          <div class="sr-row"><div class="sr-row-label">Встроенные домены Cloudflare<small>Запасной общий список из 20 публичных доменов — после ваших. Чужой посредник видит IP роутера</small></div>
            <Switch on={!!cur.default_domains} disabled={!w} label="Встроенные домены Cloudflare" onChange={(v) => set('default_domains', v || undefined)} /></div>
          <div class="sr-row"><div class="sr-row-label">Чередовать домены<small>Новые соединения расходятся по доменам Cloudflare по очереди, а не всегда через первый</small></div>
            <Switch on={!!cur.cf_balance} disabled={!w} label="Чередовать домены Cloudflare" onChange={(v) => set('cf_balance', v || undefined)} /></div>
          <ListField label="Туннели WARP" hint="Интерфейсы WARP с выходом за границу — мост пробует их первыми" value={arr(cur.warp)} disabled={!w} valid={(x) => /^[A-Za-z0-9_.-]{1,15}$/.test(x)} placeholder={ifaces[0] ?? 'warp0'} suggestions={ifaces} onChange={(v) => set('warp', v)} />
          <details class="sr-details">
            <summary><Icon name="chevron" size={16} />Для опытных — пути и адреса дата-центров</summary>
            <div class="sr-form" style={{ marginTop: 10 }}>
              <Field label="Пути дата-центров" hint="«2 ws домен» — через домен, «4 direct» — не перехватывать, «2m» — медиа">
                <textarea rows={3} class="sr-mono" disabled={!w} value={lines('routes')} placeholder="2 ws tg.example.net" onInput={(e) => setLines('routes', (e.target as HTMLTextAreaElement).value)} />
              </Field>
              <Field label="Ещё адреса дата-центров" hint="«адрес[/маска] номер [media]»">
                <textarea rows={2} class="sr-mono" disabled={!w} value={lines('dc_addresses')} placeholder="149.154.167.220 2" onInput={(e) => setLines('dc_addresses', (e.target as HTMLTextAreaElement).value)} />
              </Field>
              <div class="sr-row"><div class="sr-row-label">Сначала Cloudflare<small>Пробовать домены Cloudflare раньше прямого WebSocket к Telegram</small></div>
                <Switch on={!!cur.cf_priority} disabled={!w} label="Сначала Cloudflare" onChange={(v) => set('cf_priority', v || undefined)} /></div>
              <div class="sr-row"><div class="sr-row-label">IPv6 до моста<small>Разрешить роутеру подключаться к WebSocket по IPv6. Устройства в сети это не меняет</small></div>
                <Switch on={!!cur.upstream_ipv6} disabled={!w} label="IPv6 до моста" onChange={(v) => set('upstream_ipv6', v || undefined)} /></div>
              <div class="sr-row"><div class="sr-row-label">Журнал каждого соединения</div>
                <Switch on={!!cur.verbose} disabled={!w} label="Подробный журнал" onChange={(v) => set('verbose', v || undefined)} /></div>
            </div>
          </details>
        </div>
      )}
    </Block>
  )
}

function ListField({ label, hint, value, disabled, valid, placeholder, suggestions = [], onChange }: { label: string; hint: string; value: string[]; disabled: boolean; valid: (x: string) => boolean; placeholder: string; suggestions?: string[]; onChange: (v: string[]) => void }) {
  const [t, setT] = useState('')
  const add = (x: string) => { const v = x.trim(); if (v && valid(v) && !value.includes(v)) onChange([...value, v]); setT('') }
  const up = (i: number) => { const v = value.slice(); [v[i - 1], v[i]] = [v[i], v[i - 1]]; onChange(v) }
  return (
    <div class="sr-field"><span>{label}</span>
      <div class="sr-chips">
        {value.map((x, i) => (
          <span class="sr-chip sr-mono" key={x}>{value.length > 1 && <span class="sr-muted">{i + 1}</span>}{x}
            {!disabled && i > 0 && <button type="button" aria-label="Раньше" onClick={() => up(i)}><Icon name="up" size={12} /></button>}
            {!disabled && <button type="button" aria-label={`Убрать ${x}`} onClick={() => onChange(value.filter((y) => y !== x))}><Icon name="x" size={12} /></button>}
          </span>
        ))}
        {!disabled && suggestions.filter((s) => !value.includes(s)).map((s) => <button type="button" key={s} class="sr-chip sr-chip-btn" onClick={() => add(s)}>+ {s}</button>)}
      </div>
      {!disabled && (
        <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
          <input class="sr-mono" value={t} placeholder={placeholder} onInput={(e) => setT((e.target as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(t) } }} />
          <Btn sm disabled={!valid(t.trim())} onClick={() => add(t)}>Добавить</Btn>
        </div>
      )}
      <small>{hint}</small>
    </div>
  )
}
