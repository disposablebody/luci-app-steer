import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import { afterEach, expect, test, vi } from 'vitest'
import { bridge } from '../src/dev/mock'
import { setBridge } from '../src/rpc'
import App from '../src/App'

afterEach(() => { cleanup(); sessionStorage.clear() })
function open(overrides: typeof bridge = {}) {
  setBridge({ ...bridge, ...overrides }); sessionStorage.setItem('steer-ui:section', 'zapret2'); render(<App />)
}
const absent = async () => ({ ok: true, installed: false, zapret1: false, busy: false, format: 'none', groups: { main: [], youtube: [] }, catalog: 31, progress: null, results: {},
  auto: { time: '', mode: 'main', youtube: false, nochange: false, log: [], last_main: null, last_youtube: null }, domains: [], custom: '' })

test('Вкладка Zapret2 стоит сразу над ReCheck', async () => {
  open()
  await screen.findByText('Тест стратегий')
  const names = within(screen.getAllByRole('navigation')[0]).getAllByRole('button').map((b) => b.textContent)
  expect(names[names.indexOf('Zapret2') + 1]).toBe('ReCheckbeta')
})

test('Без zapret2 вкладка предлагает установку отдельной кнопкой', async () => {
  const install = vi.fn(async () => ({ ok: true })); open({ zapret2_status: absent, zapret2_install: install })
  await screen.findByText('Zapret2 не установлен')
  expect(screen.queryByText('Тест стратегий')).toBeNull()
  const btn = screen.getByRole('button', { name: 'Установить zapret2' }); await waitFor(() => expect(btn.hasAttribute('disabled')).toBe(false))
  fireEvent.click(btn); await waitFor(() => expect(install).toHaveBeenCalledTimes(1))
})

test('При первом zapret установка закрыта и объяснено почему', async () => {
  open({ zapret2_status: async () => ({ ...(await absent()), zapret1: true }) })
  await screen.findByText(/zapret первой версии/)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Установить zapret2' }).hasAttribute('disabled')).toBe(true))
})

test('Сборка с NFQWS2_OPT не подходит для подбора', async () => {
  open({ zapret2_status: async () => ({ ...(await absent()), installed: true, format: 'legacy' }) })
  await screen.findByText('Эта сборка zapret2 не подходит')
  expect(screen.queryByRole('button', { name: 'Запустить тест' })).toBeNull()
})

test('Тест своих стратегий уходит с текстом и выбранными сайтами', async () => {
  const run = vi.fn(async () => ({ ok: true })); open({ zapret2_test: run })
  fireEvent.click(await screen.findByRole('button', { name: 'Свои' }))
  fireEvent.click(screen.getAllByRole('button', { name: 'Ваши сайты' }).at(-1)!)
  const boxes = screen.getAllByRole('textbox')
  fireEvent.input(boxes[0], { target: { value: '#a\n--lua-desync=fake' } })
  fireEvent.input(boxes[1], { target: { value: 'one.ru, two.ru\nthree.ru' } })
  const start = screen.getByRole('button', { name: 'Запустить тест' }); await waitFor(() => expect(start.hasAttribute('disabled')).toBe(false))
  fireEvent.click(start)
  await waitFor(() => expect(run).toHaveBeenCalledWith({ mode: 'custom', target: 'domains', custom: '#a\n--lua-desync=fake', domains: ['one.ru', 'two.ru', 'three.ru'] }))
})

test('Результаты: контроль, лучшая сверху, текущая помечена, применение по ключу', async () => {
  const apply = vi.fn(async () => ({ ok: true })); open({ zapret2_apply: apply })
  const list = await screen.findByRole('list')
  await waitFor(() => expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(5))
  const rows = within(list).getAllByRole('listitem')
  expect(rows[0].textContent).toContain('Без zapret2'); expect(rows[0].textContent).toContain('6 / 24')
  expect(rows[1].textContent).toMatch(/^v3/); expect(rows[1].textContent).toContain('22 / 24')
  const cur = rows.find((r) => r.textContent!.startsWith('V_circular'))!; expect(cur.textContent).toContain('сейчас')
  const skipped = rows.find((r) => r.textContent!.startsWith('MAIN_TLS_v1'))!
  expect(skipped.textContent).toContain('нет блоба'); expect(within(skipped).queryByRole('button', { name: 'Применить' })).toBeNull()
  fireEvent.click(within(rows[1]).getByRole('button', { name: /^v3/ })); expect(rows[1].textContent).toContain('Не открылись')
  const btn = within(rows[1]).getByRole('button', { name: 'Применить' }); await waitFor(() => expect(btn.hasAttribute('disabled')).toBe(false))
  fireEvent.click(btn); await waitFor(() => expect(apply).toHaveBeenCalledWith({ key: 'main', name: 'v3' }))
  await screen.findByText('Стратегия v3 применена')
})

test('Автоподбор: расписание сохраняется целиком, журнал на русском', async () => {
  const save = vi.fn(async () => ({ ok: true })); open({ zapret2_auto: save })
  expect((await screen.findAllByText('применена V_circular: 22 из 24, было 17')).length).toBe(2)
  expect(screen.getByText(/в пределах погрешности, оставлена v10/)).toBeTruthy()
  const nochange = screen.getByRole('switch', { name: 'Не менять стратегию' }); await waitFor(() => expect(nochange.hasAttribute('disabled')).toBe(false))
  fireEvent.click(nochange); fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))
  await waitFor(() => expect(save).toHaveBeenCalledWith({ time: '04:00', mode: 'main', youtube: true, nochange: true }))
  await screen.findByText('Автоподбор каждый день в 04:00')
  const now = screen.getByRole('button', { name: 'Подобрать сейчас' }); await waitFor(() => expect(now.hasAttribute('disabled')).toBe(false))
  fireEvent.click(now); await waitFor(() => expect(save).toHaveBeenCalledWith({ run: true }))
})

test('Без права записи кнопки закрыты', async () => {
  open({ write_access: async () => ({ access: false }) })
  await screen.findByText('Тест стратегий')
  expect(screen.getByRole('button', { name: 'Запустить тест' }).hasAttribute('disabled')).toBe(true)
  expect(screen.queryByRole('button', { name: 'Применить' })).toBeNull()
})
