import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import { afterEach, expect, test, vi } from 'vitest'
import App from '../src/App'
import { bridge } from '../src/dev/mock'
import { setBridge, type Spec } from '../src/rpc'
import { getStore } from '../src/store'

afterEach(() => { cleanup(); sessionStorage.clear() })
async function openConn(name: string, patch: (s: Spec) => void = () => {}) {
  const state = await bridge.state() as { spec: Spec }; const spec = structuredClone(state.spec); patch(spec)
  setBridge({ ...bridge, state: async () => ({ ...state, spec }), apply: vi.fn(async () => ({ ok: true })) })
  sessionStorage.setItem('steer-ui:section', 'rules'); render(<App />)
  await screen.findByLabelText('Настроить: nl')
  for (const b of screen.queryAllByText(/Показать ещё/)) fireEvent.click(b)
  fireEvent.click(await screen.findByLabelText(`Настроить: ${name}`))
  await screen.findByRole('heading', { name })
}
const out = (n: string) => getStore().draft!.outputs![n]
/** Свой Select панели: открыть кнопку с текущим значением и выбрать пункт. */
async function choose(current: RegExp, option: RegExp) {
  fireEvent.click(screen.getAllByRole('button').find((b) => current.test(b.textContent ?? ''))!)
  fireEvent.click(await screen.findByRole('option', { name: option }))
}

test('Группа: веса у баланса, лишние ключи уходят при смене способа', async () => {
  await openConn('gr', (s) => { s.outputs!.gr = { kind: 'group', pick: 'latency', members: ['nl', 'wg0'], tolerance: 10, only: ['NL'] } })
  await choose(/^самый быстрый$/, /баланс/)
  expect(out('gr')).toEqual({ kind: 'group', pick: 'balance', members: ['nl', 'wg0'] })
  fireEvent.input(await screen.findByLabelText('Вес wg0'), { target: { value: '3' } })
  expect(out('gr').weights).toEqual([1, 3])
  fireEvent.click(screen.getAllByLabelText('Выше')[1])
  expect(out('gr')).toMatchObject({ members: ['wg0', 'nl'], weights: [3, 1] })
  await choose(/^баланс между всеми$/, /вручную/)
  expect(out('gr')).toEqual({ kind: 'group', pick: 'manual', members: ['wg0', 'nl'] })
})

test('Пул туннеля: «самые быстрые» с допуском; молчание меньше 5 с не пишется', async () => {
  await openConn('nl')
  fireEvent.click(screen.getByText('Самые быстрые'))
  expect(out('nl').pick).toBe('latency')
  fireEvent.input(await screen.findByPlaceholderText('50'), { target: { value: '25' } })
  expect(out('nl').tolerance).toBe(25)
  fireEvent.input(screen.getByPlaceholderText('20'), { target: { value: '70000' } })
  expect(out('nl').silence).toBeUndefined()
  fireEvent.click(screen.getByText('По порядку'))
  expect(out('nl').pick).toBeUndefined(); expect(out('nl').tolerance).toBeUndefined()
})

test('Hysteria2: только интервал и молчание', async () => {
  await openConn('hy', (s) => { s.outputs!.hy = { kind: 'tunnel', protocol: 'hysteria2', subscription: 'sub/hy' } })
  expect(screen.queryByText('Самые быстрые')).toBeNull(); expect(screen.queryByText('Сколько узлов держать')).toBeNull()
  expect(screen.getByPlaceholderText('30')).toBeTruthy()
})

test('xsteer: поток и порт; выключение убирает порт', async () => {
  await openConn('xs', (s) => { s.outputs!.xs = { kind: 'xsteer', conf: 'xsteer/xs.conf' } })
  fireEvent.click(screen.getByRole('switch', { name: 'Поток поверх TCP' }))
  fireEvent.input(await screen.findByPlaceholderText('как в Endpoint'), { target: { value: '8443' } })
  expect(out('xs')).toMatchObject({ stream: true, stream_port: 8443 })
  fireEvent.click(screen.getByRole('switch', { name: 'Поток поверх TCP' }))
  expect(out('xs')).toEqual({ kind: 'xsteer', conf: 'xsteer/xs.conf' })
})

test('DNS: сроки кэша и трассировка', async () => {
  setBridge({ ...bridge, apply: vi.fn(async () => ({ ok: true })) })
  sessionStorage.setItem('steer-ui:section', 'dns'); render(<App />)
  await waitFor(() => expect(getStore().draft).toBeTruthy())
  fireEvent.click(await screen.findByRole('switch', { name: 'Кэш' }))
  fireEvent.input(await screen.findByPlaceholderText('3600'), { target: { value: '600' } })
  fireEvent.input(screen.getByPlaceholderText('10'), { target: { value: '900' } })
  expect(getStore().draft!.dns!.cache_ttl).toEqual({ max: 600, min: 900 })
  expect(screen.getByText(/ядро такое не примет/)).toBeTruthy()
  fireEvent.click(screen.getByRole('switch', { name: 'Трассировка' }))
  expect(getStore().draft!.dns!.traceroute_hops).toBe(true)
  void within
})
