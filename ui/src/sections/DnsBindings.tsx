import { useState } from 'preact/hooks'
import { rpc, RpcError, type DnsFilters, type DnsMap } from '../rpc'
import { Block, Btn, Field, Spin } from '../ui/kit'

export function DnsBindings() {
  const [filters, setFilters] = useState<DnsFilters>({})
  const [page, setPage] = useState<DnsMap>()
  const [history, setHistory] = useState<string[]>([])
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [disabled, setDisabled] = useState(false)
  const read = async (cursors: string[] = []) => {
    if (busy) return
    setBusy(true); setError('')
    try {
      const cursor = cursors[cursors.length - 1]
      const args: DnsFilters = { limit: 32, ...(cursor ? { cursor } : {}) }
      for (const k of ['name', 'ip', 'channel'] as const) {
        const v = filters[k]?.trim()
        if (v) args[k] = v
      }
      const result = await rpc.dnsMap(args)
      setPage(result); setHistory(result.running ? cursors : [])
    } catch (e) {
      setPage(undefined); setHistory([])
      if (e instanceof RpcError && e.code === 'dnsmap.disabled') setDisabled(true)
      else setError(e instanceof RpcError ? e.message : 'Не удалось прочитать связки DNS.')
    } finally { setBusy(false) }
  }
  if (disabled) return null
  const filter = (key: 'name' | 'ip' | 'channel', label: string, example: string) =>
    <Field label={label}>
      <input placeholder={example} disabled={busy} value={filters[key] ?? ''} autoComplete="off" spellcheck={false}
        onInput={e => { setFilters({ ...filters, [key]: e.currentTarget.value }); setPage(undefined); setHistory([]); setError('') }}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void read() } }} />
    </Field>
  return <Block title="Связки DNS" note="Домены и адреса из памяти резолвера могут раскрыть историю запросов устройств. Фильтры ищут точное совпадение."
    actions={<Btn sm disabled={busy} onClick={() => read()}>{busy ? <Spin /> : page ? 'Обновить с начала' : 'Показать связки'}</Btn>}>
    <div class="sr-grid sr-grid-3">
      {filter('name', 'Домен', 'media.example')}
      {filter('ip', 'IPv4 или IPv6', '192.0.2.7')}
      {filter('channel', 'Канал', 'Видео')}
    </div>
    {error && <p class="sr-callout bad sr-small" role="alert">{error}</p>}
    {page && (!page.running ? <p class="sr-small sr-muted">Резолвер DNS не запущен.</p> : <>
      {page.entries.length ? <div class="sr-dns-bindings">
        <table class="sr-small">
          <thead><tr><th>Домен</th><th>IP для клиента</th><th>Настоящий IP</th><th>TTL</th><th>Канал</th><th>Выход</th></tr></thead>
          <tbody>{page.entries.map((row, i) => <tr key={i}>
            <td>{row.name}</td>
            <td><span class="sr-mono">{row.ip}</span><small>IPv{row.family} · {row.source}</small></td>
            <td class="sr-mono">{row.backend ?? '—'}</td>
            <td>{row.ttl === null ? '—' : row.ttl + ' с'}</td>
            <td>{row.channel ?? '—'}</td><td>{row.out ?? '—'}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p class="sr-small sr-muted">{page.next ? 'На этой странице совпадений нет. Проверьте следующую.' : 'На этой странице связок нет.'}</p>}
      <div class="sr-xs-actions">
        <Btn sm disabled={busy || !history.length} onClick={() => read(history.slice(0, -1))}>Назад</Btn>
        <span class="sr-small">Страница {history.length + 1}</span>
        <Btn sm disabled={busy || !page.next} onClick={() => page.next && read([...history, page.next])}>Далее</Btn>
      </div>
    </>)}
  </Block>
}
