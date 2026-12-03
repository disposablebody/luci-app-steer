import { Fragment } from 'preact'
import { useState } from 'preact/hooks'
import { brand, catalog, categoryOf, matches, type Service } from '../catalog'
import { Dialog } from './ui'

const categories = ['Все', 'Видео', 'Соцсети', 'Мессенджеры', 'ИИ', 'Игры', 'Облака', 'Другое']
export type Selection = { selected: string[]; onToggle: (id: string) => void; disabled: boolean }
function Composition({ service }: { service: Service }) {
  return <section class="su-composition" aria-label={`Состав: ${service.name}`}>
    <h4>{service.name} · Состав</h4>
    <p class="su-muted">{service.source} · <code>{service.file}</code>{service.count != null ? ` · записей: ${service.count}` : ''}</p>
    {service.partial && <p>Показана только проиндексированная часть.</p>}
    {service.conditions?.length ? <p>Ограничения набора: {service.conditions.join(', ')}</p> : null}
    {!service.domains?.length && !service.prefixes?.length && <p>Записи этого набора не входят в локальный индекс.</p>}
    {!!service.domains?.length && <div><strong>Домены</strong><ul>{service.domains.map(x => <li key={x}>{x}</li>)}</ul></div>}
    {!!service.prefixes?.length && <div><strong>IP / подсети</strong><ul>{service.prefixes.map(x => <li key={x}>{x}</li>)}</ul></div>}
  </section>
}
function TileGrid({ items, selected, disabled, onToggle }: Selection & { items: Service[] }) {
  const [composition, setComposition] = useState<string>()
  return <div class="su-tiles">{[...items].sort((a,b) => Number(selected.includes(b.id))-Number(selected.includes(a.id))).map(service => {
    const badge = brand(service)
    const on = selected.includes(service.id)
    const open = composition === service.id
    return <Fragment key={service.id}><div class={`su-tile ${on ? 'su-selected' : ''}`}>
      <span class="su-brand" style={{ backgroundColor: badge.color }} aria-hidden="true">{badge.mark}</span>
      <div class="su-tile-text"><button type="button" class="su-tile-name" aria-label={`Состав: ${service.name}`} aria-expanded={open}
          onClick={() => setComposition(open ? undefined : service.id)}><span>{service.name}</span><small>{service.kind === 'Домены' ? 'Домены' : 'Подсети'}</small></button></div>
      <button type="button" class="su-info" title="Состав" aria-label={`Информация о списке: ${service.name}`} onClick={() => setComposition(open ? undefined : service.id)}>ⓘ</button>
      <button type="button" class="su-switch" role="switch" aria-label={service.name} aria-checked={on} disabled={disabled}
        onClick={() => onToggle(service.id)}><span /></button>
    </div>{open && <Composition service={service} />}</Fragment>
  })}</div>
}
export function ServiceSearch({ onClose, ...selection }: Selection & { onClose: () => void }) {
  const [query, setQuery] = useState('')
  const term = query.trim()
  const items = term ? catalog.entries.filter(entry => matches(entry, term)) : []
  return <Dialog title="Найти сайт или IP" className="su-search-dialog" onClose={onClose}>
    <div class="su-dialog-body">
      <label class="su-search">Домен или IP-адрес
        <input type="search" autofocus placeholder="youtube.com или IP-адрес" value={query} onInput={e => setQuery(e.currentTarget.value)} />
      </label>
      <p class="su-muted" role="status">{term && (items.length ? `Совпадений: ${items.length}. ` : 'В локальном индексе совпадений нет. ')}Индекс состава неполный: поиск не проверяет применённый маршрут.</p>
      {items.length > 0 && <TileGrid items={items} {...selection} />}
    </div>
  </Dialog>
}
export function Services({ onSearch, ...selection }: Selection & { onSearch: () => void }) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('Все')
  const [expanded, setExpanded] = useState(false)
  const term = query.trim().toLowerCase()
  const results = catalog.entries.filter(entry => (category === 'Все' || categoryOf(entry) === category) && (!term || entry.name.toLowerCase().includes(term)))
  results.sort((a,b) => Number(selection.selected.includes(b.id))-Number(selection.selected.includes(a.id)))
  const all = expanded || !!term || category !== 'Все'
  return <section class="su-services">
    <header class="su-section-head"><h4>Сервисы</h4>
      <button type="button" onClick={onSearch}>Найти сайт или IP <kbd>Ctrl+K</kbd></button>
    </header>
    <input class="su-name-search" type="search" aria-label="Фильтр по названию" placeholder="Фильтр по названию" value={query} onInput={e=>setQuery(e.currentTarget.value)} />
    <div class="su-filter" role="group" aria-label="Категории сервисов">{categories.map(c=><button type="button" key={c} aria-pressed={category===c} onClick={()=>setCategory(c)}>{c}</button>)}</div>
    <TileGrid items={all ? results : results.slice(0, Math.max(12,selection.selected.length))} {...selection} />
    {!results.length && <p class="su-muted">Ничего не найдено</p>}
    {!all && results.length > 12 && <button class="su-more" type="button" onClick={()=>setExpanded(true)}>Показать весь каталог ({results.length})</button>}
  </section>
}
