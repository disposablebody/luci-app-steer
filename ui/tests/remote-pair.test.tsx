import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, expect, test } from 'vitest'
import { bridge } from '../src/dev/mock'
import { setBridge, type State } from '../src/rpc'
import { discard, load } from '../src/store'
import Remote from '../src/sections/Remote'

afterEach(() => { cleanup(); discard() })

// Часы браузера спешат на час: срок кода всё равно считается по часам роутера.
test('Код привязки не «истекает» сразу, если часы браузера расходятся с роутером', async () => {
  const state = await bridge.state() as State
  const router = Math.floor(Date.now() / 1000) - 3600
  setBridge({
    ...bridge,
    state: async () => ({ ...state, core: { ...state.core, version: '2.7.6' }, plugins: { ...state.plugins, xsteer: '2.7.6' } }),
    remote_pair: async () => ({ ok: true, id: 'p1', token: 'AAECAwQFBgcICQoLDA0ODw', now: router, expires: router + 600,
      url: 'https://remote.steerui.click/AAECAwQFBgcICQoLDA0ODw#x' }),
  })
  await load()
  render(<Remote />)
  fireEvent.click(await screen.findByRole('button', { name: 'Добавить удалённый доступ' }))
  expect(await screen.findByText(/действует ещё (10:00|9:5\d)/)).toBeTruthy()
  expect(screen.queryByText(/Код истёк/)).toBeNull()
})
