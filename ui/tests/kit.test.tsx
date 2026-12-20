import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { useState } from 'preact/hooks'
import { afterEach, expect, test } from 'vitest'
import { CheckedText, ConfirmHost, ListText, Modal, askConfirm } from '../src/ui/kit'

afterEach(() => { cleanup(); sessionStorage.clear() })

function Lists({ rows, seen }: { rows?: number; seen: (string[] | undefined)[] }) {
  const [v, setV] = useState<string[]>([])
  return <ListText aria-label="list" rows={rows} value={v} onChange={(x) => { seen.push(x); setV(x ?? []) }} />
}

test('ListText keeps the separator while typing and normalises on blur', () => {
  const seen: (string[] | undefined)[] = []
  render(<Lists seen={seen} />)
  const el = screen.getByLabelText('list') as HTMLInputElement
  fireEvent.input(el, { target: { value: '1.1.1.1,' } })
  expect(el.value).toBe('1.1.1.1,')
  fireEvent.input(el, { target: { value: '1.1.1.1, 8.8.8.8' } })
  expect(seen.at(-1)).toEqual(['1.1.1.1', '8.8.8.8'])
  fireEvent.blur(el)
  expect(el.value).toBe('1.1.1.1, 8.8.8.8')
  fireEvent.input(el, { target: { value: ' ' } })
  expect(seen.at(-1)).toBeUndefined()
})

test('ListText with rows splits by line and keeps an empty trailing line', () => {
  const seen: (string[] | undefined)[] = []
  render(<Lists rows={3} seen={seen} />)
  const el = screen.getByLabelText('list') as HTMLTextAreaElement
  fireEvent.input(el, { target: { value: '2 ws a.example\n' } })
  expect(el.value).toBe('2 ws a.example\n')
  fireEvent.input(el, { target: { value: '2 ws a.example\n4 ws b.example' } })
  expect(seen.at(-1)).toEqual(['2 ws a.example', '4 ws b.example'])
})

test('CheckedText saves only valid values and keeps a half-typed one on screen', () => {
  const saved: string[] = []
  render(<CheckedText placeholder="url" value="" ok={(v) => !v || /^https?:\/\/\S+$/.test(v)} onChange={(v) => saved.push(v)} />)
  const el = screen.getByPlaceholderText('url') as HTMLInputElement
  fireEvent.input(el, { target: { value: 'http' } })
  expect(el.value).toBe('http')
  expect(el.getAttribute('aria-invalid')).toBe('true')
  expect(saved).toEqual([])
  fireEvent.input(el, { target: { value: 'https://a.example/204' } })
  expect(saved).toEqual(['https://a.example/204'])
  expect(el.getAttribute('aria-invalid')).toBeNull()
})

function Dialog() {
  const [open, setOpen] = useState(false)
  return <>
    <button onClick={() => setOpen(true)}>open</button>
    {open && <Modal title="Окно" onClose={() => setOpen(false)}><input aria-label="a" /><button>last</button></Modal>}
  </>
}

test('Modal is named by its title, keeps Tab inside and returns focus', () => {
  render(<Dialog />)
  const opener = screen.getByText('open')
  opener.focus(); fireEvent.click(opener)
  const dialog = screen.getByRole('dialog', { name: 'Окно' })
  expect(document.activeElement).toBe(dialog)
  screen.getByText('last').focus()
  fireEvent.keyDown(window, { key: 'Tab' })
  expect(document.activeElement).toBe(screen.getByLabelText('Закрыть'))
  fireEvent.keyDown(window, { key: 'Tab', shiftKey: true })
  expect(document.activeElement).toBe(screen.getByText('last'))
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(opener)
})

test('Select is named by its label together with the chosen value', async () => {
  const { Select } = await import('../src/ui/Select')
  render(<Select aria-label="Режим" value="b"><option value="a">Первый</option><option value="b">Второй</option></Select>)
  expect(screen.getByRole('button', { name: 'Режим Второй' })).toBeTruthy()
})

test('ConfirmHost resolves true on ok, false on cancel and Escape', async () => {
  render(<ConfirmHost />)
  let p1!: Promise<boolean>
  await act(async () => { p1 = askConfirm('Удалить?', { title: 'Точно?', ok: 'Да', danger: true }) })
  const d1 = await screen.findByRole('dialog', { name: 'Точно?' })
  const okBtn = screen.getByRole('button', { name: 'Да' })
  expect(okBtn.className).toContain('danger')
  expect(d1.textContent).toContain('Удалить?')
  fireEvent.click(okBtn)
  expect(await p1).toBe(true)

  let p2!: Promise<boolean>
  await act(async () => { p2 = askConfirm('Отмена кнопкой', { cancel: 'Нет' }) })
  await screen.findByRole('dialog')
  fireEvent.click(screen.getByRole('button', { name: 'Нет' }))
  expect(await p2).toBe(false)

  let p3!: Promise<boolean>
  await act(async () => { p3 = askConfirm('Отмена Escape') })
  await screen.findByRole('dialog')
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(await p3).toBe(false)
})

test('Explain popover stays open on text click and closes on Escape / close button', async () => {
  const { default: App } = await import('../src/App')
  const { bridge } = await import('../src/dev/mock')
  const { setBridge } = await import('../src/rpc')
  const { getStore } = await import('../src/store')
  const { waitFor } = await import('@testing-library/preact')
  setBridge({ ...bridge, explain: async () => ({ ok: true, text: 'route: direct' }) })
  sessionStorage.setItem('steer-ui:section', 'rules')
  render(<App />)
  await waitFor(() => expect(getStore().draft).toBeTruthy())
  fireEvent.input(screen.getByLabelText('Куда пойдёт сайт или IP'), { target: { value: 'example.com' } })
  fireEvent.click(screen.getByRole('button', { name: 'Проверить' }))
  const out = await screen.findByText('route: direct')
  fireEvent.click(out)
  expect(screen.getByText('route: direct')).toBeTruthy()
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByText('route: direct')).toBeNull())

  fireEvent.click(screen.getByRole('button', { name: 'Проверить' }))
  await screen.findByText('route: direct')
  fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }))
  await waitFor(() => expect(screen.queryByText('route: direct')).toBeNull())
})

test('App registers beforeunload handler when draft has unsaved changes', async () => {
  const { default: App } = await import('../src/App')
  const { bridge } = await import('../src/dev/mock')
  const { setBridge } = await import('../src/rpc')
  const { edit, discard, getStore } = await import('../src/store')
  const { waitFor } = await import('@testing-library/preact')
  setBridge({ ...bridge })
  sessionStorage.setItem('steer-ui:section', 'rules')
  render(<App />)
  await waitFor(() => expect(getStore().draft).toBeTruthy())
  const ev1 = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(ev1)
  expect(ev1.defaultPrevented).toBe(false)
  edit((d) => { d.rules ??= []; d.rules.push({ name: 'Tmp', to: [], out: 'direct' }) })
  await waitFor(() => {
    const ev2 = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(ev2)
    expect(ev2.defaultPrevented).toBe(true)
  })
  discard()
})
