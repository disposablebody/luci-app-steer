import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, expect, test } from 'vitest'
import { bridge } from '../src/dev/mock'
import { setBridge, type Spec } from '../src/rpc'
import { getStore, load } from '../src/store'
import { ListEditor } from '../src/sections/ListEditor'

afterEach(() => cleanup())
const base = { srs: ['lists/yt.srs'] }
async function setup() {
  const state = await bridge.state() as { spec: Spec }
  const spec = structuredClone(state.spec)
  spec.lists = { ...spec.lists, cat_yt: { ...base, proto: 'tcp' } }
  setBridge({ ...bridge, state: async () => ({ ...state, spec }),
    list_view: async (a) => ({ ok: true, base: (a as { list: unknown }).list, edit: null, missing: [], total: { domains: 2, prefixes: 0 }, found: 2, truncated: false, domains: ['a.example', 'b.example'], prefixes: [] }) })
  await load()
}

test('Правка списка: исходник не меняется, правки — в файле рядом, спека ссылается на собранные файлы', async () => {
  await setup()
  render(<ListEditor name="cat_yt" onClose={() => {}} />)
  fireEvent.click(await screen.findByLabelText('Убрать a.example'))
  fireEvent.input(screen.getByLabelText('Добавить в список'), { target: { value: 'C.example\n203.0.113.0/24 bad!' } })
  fireEvent.click(screen.getByText('Добавить'))
  expect(screen.getByRole('alert').textContent).toContain('bad!')
  fireEvent.click(screen.getByText('Готово'))
  const st = getStore()
  expect(st.draft!.lists!.cat_yt).toEqual({ proto: 'tcp', domains_file: ['lists/ui-edit/cat_yt.lst'], prefixes_file: ['lists/ui-edit/cat_yt.ip.lst'] })
  const f = st.files['lists/ui-edit/cat_yt.json'] as { text: string }
  expect(JSON.parse(f.text)).toEqual({ base, add: ['c.example', '203.0.113.0/24'], remove: ['a.example'] })

  // Повторное открытие берёт правки из черновика; «Вернуть исходный» возвращает список каталога.
  cleanup()
  render(<ListEditor name="cat_yt" onClose={() => {}} />)
  expect(await screen.findByText('c.example')).toBeTruthy()
  fireEvent.click(screen.getByText('Вернуть исходный'))
  fireEvent.click(screen.getByText('Готово'))
  expect(getStore().draft!.lists!.cat_yt).toEqual({ proto: 'tcp', ...base })
  expect(getStore().files['lists/ui-edit/cat_yt.json']).toBeUndefined()
})
