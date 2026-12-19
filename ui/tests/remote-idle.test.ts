import { afterEach, expect, test, vi } from 'vitest'
import { HIDDEN_MS, IDLE_MS, idler, pushControl, remember } from '../src/remote/Remote'
import type { Device } from '../src/remote/client'
import type { Bridge } from '../src/rpc'

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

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

test('Уведомления: подписка браузера уходит роутеру, выключение — без браузера', async () => {
  const key = 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U'
  const subscribe = vi.fn(async () => ({ options: {}, toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'P', auth: 'A' } }) }))
  vi.stubGlobal('Notification', { requestPermission: vi.fn(async () => 'granted') })
  vi.stubGlobal('PushManager', function PushManager() {})
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve({ pushManager: { getSubscription: async () => null, subscribe } }) } })
  vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ ok: true, key }) })))
  const calls: Record<string, unknown>[] = []
  const br = { push_set: async (a: Record<string, unknown> = {}) => { calls.push(a); return { ok: true, on: !a.off && (calls.length > 1) } } } as Bridge
  const p = pushControl(br)!
  expect(await p.on()).toBe(false)
  expect(await p.toggle(true)).toBe(true)
  expect(subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }))
  expect(calls[1]).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/x', p256dh: 'P', auth: 'A' })
  expect(await p.toggle(false)).toBe(false)
  expect(calls[2]).toEqual({ off: true })
  delete (navigator as { serviceWorker?: unknown }).serviceWorker
})

test('Уведомления запрещены — понятная ошибка, роутер не трогаем', async () => {
  vi.stubGlobal('Notification', { requestPermission: vi.fn(async () => 'denied') })
  vi.stubGlobal('PushManager', function PushManager() {})
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: new Promise(() => {}) } })
  vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ key: 'AAAA' }) })))
  const set = vi.fn(async () => ({ ok: true, on: false }))
  const p = pushControl({ push_set: set } as unknown as Bridge)!
  await expect(p.toggle(true)).rejects.toThrow(/запрещены/)
  expect(set).not.toHaveBeenCalled()
  delete (navigator as { serviceWorker?: unknown }).serviceWorker
})
