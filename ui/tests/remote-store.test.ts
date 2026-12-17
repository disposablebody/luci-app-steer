import { beforeEach, describe, expect, it, vi } from 'vitest'
import { generateKey, initiate, prologue } from '../src/remote/noise'
import type { Device } from '../src/remote/client'

/* IndexedDB в памяти. safari=true — как Safari на iOS: запись с CryptoKey X25519 не сохраняется,
 * и put падает с той же ошибкой ключевого пути. */
function fakeIDB(safari: boolean) {
  const rows = new Map<string, unknown>()
  const req = <T>(f: () => T) => {
    const r: { result?: T; error?: unknown; onsuccess?: () => void; onerror?: () => void } = {}
    queueMicrotask(() => { try { r.result = f(); r.onsuccess?.() } catch (e) { r.error = e; r.onerror?.() } })
    return r
  }
  const hasKey = (v: unknown): boolean => v instanceof CryptoKey || (!!v && typeof v === 'object' && Object.values(v).some(hasKey))
  const store = {
    put: (v: { dev: string }) => req(() => {
      if (safari && hasKey(v)) throw new Error("Failed to store record in an IDBObjectStore: Evaluating the object store's key path did not yield a value.")
      rows.set(v.dev, v); return v.dev
    }),
    get: (k: string) => req(() => rows.get(k)),
    getAll: () => req(() => [...rows.values()]),
    delete: (k: string) => req(() => { rows.delete(k) }),
  }
  const db = { transaction: () => ({ objectStore: () => store }), close: () => {}, createObjectStore: () => store }
  return {
    rows,
    open: () => { const r = req(() => db) as Record<string, unknown>; return r },
  }
}

const dev = async (extractable: boolean): Promise<Device> => ({
  host: 'remote.example', chan: 'c', rpub: 'r', key: await generateKey(extractable),
  dev: 'd1', role: 'full', exp: 1, name: 'iPhone', label: 'Дом',
})

describe('хранение ключа устройства', () => {
  beforeEach(() => { vi.resetModules() })

  it('Safari: ключ уходит байтами и возвращается рабочим неизвлекаемым CryptoKey', async () => {
    const idb = fakeIDB(true)
    vi.stubGlobal('indexedDB', idb)
    const { keyMode, devices } = await import('../src/remote/store')
    expect(await keyMode()).toBe('bytes')
    const d = await dev(true)
    await devices.put(d)
    const stored = idb.rows.get('d1') as { key: Record<string, unknown> }
    expect(stored.key.priv).toBeUndefined()
    expect(stored.key.pkcs8).toBeInstanceOf(Uint8Array)
    const [back] = await devices.list()
    expect(back.key.priv).toBeInstanceOf(CryptoKey)
    expect(back.key.priv.extractable).toBe(false)
    expect(back.key.pub).toEqual(d.key.pub)
    // Восстановленный ключ работает в рукопожатии.
    const r = await generateKey()
    await initiate({ s: back.key, rs: r.pub, prologue: prologue(new Uint8Array(16)), payload: new Uint8Array(0) })
    expect(idb.rows.has('\u0000probe')).toBe(false)
  })

  it('где CryptoKey хранится, ключ остаётся неизвлекаемым', async () => {
    const idb = fakeIDB(false)
    vi.stubGlobal('indexedDB', idb)
    const { keyMode, devices } = await import('../src/remote/store')
    expect(await keyMode()).toBe('key')
    const d = await dev(false)
    await devices.put(d)
    expect((idb.rows.get('d1') as Device).key.priv).toBe(d.key.priv)
    expect((await devices.list())[0].key.priv.extractable).toBe(false)
  })
})
