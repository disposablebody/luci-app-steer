import { afterEach, expect, test, vi } from 'vitest'
import { HIDDEN_MS, IDLE_MS, idler, remember } from '../src/remote/Remote'
import type { Device } from '../src/remote/client'
import type { Bridge } from '../src/rpc'

afterEach(() => { vi.restoreAllMocks() })

test('Без касаний соединение уходит на паузу, вызовы ждут первого касания', async () => {
  let t = 0
  const seen: boolean[] = []
  const idle = idler((p) => seen.push(p), () => t)
  t = IDLE_MS - 1
  expect(idle.tick()).toBe(false)
  t = IDLE_MS + 1
  expect(idle.tick()).toBe(true)
  let resumed = false
  const w = idle.resumed().then(() => { resumed = true })
  await Promise.resolve()
  expect(resumed).toBe(false)
  window.dispatchEvent(new Event('pointerdown'))
  await w
  expect(resumed).toBe(true)
  expect(idle.paused).toBe(false)
  expect(seen).toEqual([true, false])
  idle.stop()
})

test('В фоне пауза быстрее, возврат на экран снимает её', () => {
  let t = 0
  const idle = idler(() => {}, () => t)
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  document.dispatchEvent(new Event('visibilitychange'))
  t = HIDDEN_MS + 1
  expect(idle.tick()).toBe(true)
  hidden.mockReturnValue(false)
  document.dispatchEvent(new Event('visibilitychange'))
  expect(idle.paused).toBe(false)
  idle.stop()
})

const dev = (): Device => ({ host: 'remote.steerui.click', chan: 'c', rpub: 'r', key: {} as Device['key'], dev: 'd', role: 'view', exp: 0, name: 'n', label: 'Home' })

test('Адрес панели дома запоминается только в виде http://<IPv4>/mobile/', async () => {
  const save = vi.fn(async () => undefined)
  const d = dev()
  await remember(d, { home_url: async () => ({ ok: true, url: 'http://192.168.1.1/mobile/' }) } as Bridge, save)
  expect(d.home).toBe('http://192.168.1.1/mobile/')
  expect(save).toHaveBeenCalledTimes(1)
  await remember(d, { home_url: async () => ({ ok: true, url: 'http://192.168.1.1/mobile/' }) } as Bridge, save)
  expect(save).toHaveBeenCalledTimes(1)
  await remember(d, { home_url: async () => ({ ok: true, url: 'javascript:alert(1)' }) } as Bridge, save)
  expect(d.home).toBeUndefined()
  // Старый роутер без метода: ничего не трогаем.
  const old = dev(); old.home = 'http://10.0.0.1/mobile/'
  await remember(old, { home_url: async () => { throw new Error('Method not found') } } as Bridge, save)
  expect(old.home).toBe('http://10.0.0.1/mobile/')
})
