import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { useState } from 'preact/hooks'
import { afterEach, expect, test } from 'vitest'
import { CheckedText, ListText, Modal } from '../src/ui/kit'

afterEach(cleanup)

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
