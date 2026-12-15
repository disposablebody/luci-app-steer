import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { afterEach, expect, test, vi } from 'vitest'
import { bridge } from '../src/dev/mock'
import { rpc, setBridge, type Bridge, type Spec, type State } from '../src/rpc'
import { getStore, load } from '../src/store'
import { connections, routeOf, rulesUsing, setRoute } from '../src/route'
import { xsError, xsMasked, xsRestore } from '../src/xsteer'
import ConnEditor from '../src/sections/ConnEditor'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const draft = () => getStore().draft!.outputs!.xs
async function open(create: boolean, extra: Bridge = {}, version = '2.6.0') {
  const state = await bridge.state() as State
  const spec = structuredClone(state.spec!)
  if (!create) spec.outputs!.xs = { kind: 'xsteer', conf: 'xsteer/xs.conf', transport: 'auto', future: true }
  state.plugins.xsteer = '2.6.0'
  setBridge({ ...bridge, state: async () => ({ ...state, spec, core: { ...state.core, version } }), ...extra })
  await load()
  render(<ConnEditor name={create ? null : 'xs'} onBack={() => {}} />)
  if (create) fireEvent.click(screen.getByRole('button', { name: /xsteer/ }))
  return state
}
const input = (label: RegExp, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } })
const button = (label: string) => screen.getByRole('button', { name: label }) as HTMLButtonElement

test('Приглашение и PIN не попадают в черновик, проверка продолжает прежнюю заявку', async () => {
  const start = vi.fn(async () => ({ pending: true }))
  const enroll = vi.fn().mockResolvedValueOnce({ pending: true }).mockResolvedValueOnce({ pending: false, protocol: 2, conf: 'xsteer/new.conf' })
  await open(true, { xsteer_import: start, xsteer_enroll: enroll })
  input(/Приглашение или профиль/, 'xs2://2/NEVER')
  input(/^PIN/, '1234')
  expect(screen.getByLabelText(/^PIN/).getAttribute('type')).toBe('password')
  await waitFor(() => expect(button('Импортировать').disabled).toBe(false))
  fireEvent.click(button('Импортировать'))
  await screen.findByText(/Ждём одобрения/)
  expect(start).toHaveBeenCalledWith({ out: 'xs', data: 'xs2://2/NEVER', pin: '1234' })
  expect(draft()).toBeUndefined()
  fireEvent.click(button('Проверить одобрение'))
  await screen.findByText(/ещё не одобрена/)
  fireEvent.click(button('Проверить одобрение'))
  await waitFor(() => expect(draft()).toEqual({ kind: 'xsteer', conf: 'xsteer/new.conf', transport: 'auto' }))
  expect(enroll).toHaveBeenCalledWith({ out: 'xs' })
  expect(start).toHaveBeenCalledTimes(1)
  expect(getStore().files).toEqual({})
  expect(document.body.textContent).not.toContain('NEVER')
})

test('Продолжение после перезагрузки доступно без исходного приглашения', async () => {
  const enroll = vi.fn(async () => ({ pending: false, protocol: 2, conf: 'xsteer/saved.conf' }))
  await open(true, { xsteer_pending: async () => ({ outputs: ['saved'] }), xsteer_enroll: enroll })
  fireEvent.click(await screen.findByText(/Продолжить заявку/))
  fireEvent.click(button('Проверить одобрение'))
  await waitFor(() => expect(getStore().draft?.outputs?.saved?.conf).toBe('xsteer/saved.conf'))
  expect(enroll).toHaveBeenCalledWith({ out: 'saved' })
})

test('Steer 2.5 принимает xs://, но не xs2 и не параметры новой версии', async () => {
  const start = vi.fn(async () => ({ pending: false, protocol: 1, conf: 'xsteer/xs.conf' }))
  await open(true, { xsteer_import: start }, '2.5.1')
  expect(screen.getByText(/обновите Steer/)).toBeTruthy()
  input(/Ссылка или профиль/, 'xs2://2/NEVER')
  expect(button('Импортировать').disabled).toBe(true)
  expect(screen.queryByLabelText(/^PIN/)).toBeNull()
  input(/Ссылка или профиль/, 'xs://NEVER')
  await waitFor(() => expect(button('Импортировать').disabled).toBe(false))
  fireEvent.click(button('Импортировать'))
  await waitFor(() => expect(draft()).toEqual({ kind: 'xsteer', conf: 'xsteer/xs.conf' }))
  expect(screen.queryByText('QUIC')).toBeNull()
  expect(screen.getByRole('switch', { name: 'Поток поверх TCP' })).toBeTruthy()
})

test('Файл с приглашением, импорт без PIN и непрозрачная ошибка транспорта', async () => {
  const start = vi.fn(async () => { throw Error('xs2://2/NEVER') })
  await open(true, { xsteer_import: start })
  const upload = document.querySelector('input[type=file]')!
  Object.defineProperty(upload, 'files', { value: [new File(['xs2://2/NEVER\n'], 'invite.txt')] })
  fireEvent.input(upload)
  await screen.findByLabelText(/^PIN/)
  await waitFor(() => expect(button('Импортировать').disabled).toBe(false))
  fireEvent.click(button('Импортировать'))
  expect((await screen.findByRole('alert')).textContent).not.toContain('NEVER')
  expect(start).toHaveBeenCalledWith({ out: 'xs', data: 'xs2://2/NEVER', pin: '' })
  await expect(rpc.xsImport('xs', 'xs2://2/NEVER', '')).rejects.toMatchObject({ code: 'transport', detail: undefined })
})

test('Для клиента xsteer 1 видны хаб и режим, каталог не запрашивается', async () => {
  const nodes = vi.fn()
  await open(false, {
    xsteer_status: async () => ({ protocol: 1, up: true, hub: 'vpn.example:9443', stream: true }),
    xsteer_nodes: nodes,
  }, '2.5.0')
  expect(await screen.findByText('vpn.example:9443')).toBeTruthy()
  expect(screen.getByText('Поток TCP')).toBeTruthy()
  expect(nodes).not.toHaveBeenCalled()
})

test('Параметры, общие ключи выхода и правила со списками сохраняются вместе', async () => {
  await open(false)
  fireEvent.click(button('QUIC'))
  input(/Начальная нода/, 'DE')
  fireEvent.click(screen.getByRole('switch', { name: 'Закрепить ноду' }))
  input(/Приём, кбит/, '0')
  input(/Файл приглашения на роутере/, 'xsteer/xs.invite')
  input(/Файл профиля/, 'xsteer/home.conf')
  fireEvent.click(button('Напрямую'))
  expect(draft()).toMatchObject({ transport: 'quic', node: 'DE', fixed_endpoint: true, receive_kbps: 0,
    on_fail: 'direct', conf: 'xsteer/home.conf', bootstrap_file: 'xsteer/xs.invite', future: true })
  const s = structuredClone(getStore().draft!)
  expect(connections(s).some(([n]) => n === 'xs')).toBe(true)
  const lists = s.rules![1].to
  setRoute(s, 1, { ...routeOf(s, 'xs'), members: ['xs'] }, false)
  expect(s.rules![1]).toMatchObject({ to: lists, out: 'xs' })
  expect(rulesUsing(s, 'xs')).toHaveLength(1)
})

test('Ручное доверие проверяется и скрыто в полном редакторе', async () => {
  await open(false)
  const root = 'A'.repeat(43) + '=', cert = 'ab'.repeat(128)
  input(/Корневой ключ/, root)
  expect(xsError(draft())).toMatch(/сертификат/)
  input(/Сертификат устройства/, cert)
  expect(xsError(draft())).toMatch(/TLS/)
  input(/Имя TLS/, 'test.example')
  input(/Файл CA/, 'xsteer/ca.pem')
  expect(xsError(draft())).toBe('')
  const d = getStore().draft!, masked = xsMasked(d) as Spec
  expect(JSON.stringify(masked)).not.toContain(root)
  expect(JSON.stringify(masked)).not.toContain(cert)
  xsRestore(masked, d)
  expect(masked).toEqual(d)
  fireEvent.click(button('По умолчанию'))
  fireEvent.click(screen.getByRole('option', { name: 'Legacy' }))
  expect(draft().tls_name).toBeUndefined()
  expect(draft().tls_ca_file).toBeUndefined()
  expect(draft().tls_mode).toBe('legacy')
})

test('Состояние, замер, выбор страны с ревизией и подтверждение перестроения', async () => {
  const select = vi.fn(async () => ({ ok: true })), engine = vi.fn(async () => ({ running: true }))
  const state = await open(false, { xsteer_status: async () => ({ protocol: 2, up: true, node: 'berlin.example.xst', token_label: 'Дом' }), xsteer_select: select, engine })
  await screen.findByText(/Берлин · berlin.example.xst · DE/)
  fireEvent.click(button('Измерить путь'))
  await screen.findByText('Замер по файлу профиля')
  vi.stubGlobal('confirm', vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true))
  fireEvent.click(button('Перестроить путь'))
  expect(engine).not.toHaveBeenCalled()
  fireEvent.click(button('Перестроить путь'))
  expect(engine).toHaveBeenCalledWith({ action: 'restart' })
  await screen.findByText(/Берлин · berlin.example.xst · DE/)
  fireEvent.click((await screen.findByRole('group', { name: 'Каталог нод' })).querySelector('button')!)
  fireEvent.click(screen.getByRole('option', { name: 'Страна · FR' }))
  fireEvent.click(button('Закрепить и применить'))
  expect(select).toHaveBeenCalledWith({ out: 'xs', choice: 'FR', rev: state.rev })
})

test('Сеанс LuCI без записи видит каталог без команд управления', async () => {
  await open(false, {
    write_access: async () => ({ access: false }),
    xsteer_status: async () => ({ protocol: 2, up: true, node: 'berlin.example.xst' }),
  })
  await screen.findByText(/Берлин · berlin.example.xst · DE/)
  expect(screen.queryByText('Измерить путь')).toBeNull()
  expect(screen.queryByText('Перестроить путь')).toBeNull()
  expect(button('Импортировать').disabled).toBe(true)
  fireEvent.click(screen.getByRole('group', { name: 'Каталог нод' }).querySelector('button')!)
  expect(await screen.findByRole('option', { name: /Париж/ })).toBeTruthy()
})
