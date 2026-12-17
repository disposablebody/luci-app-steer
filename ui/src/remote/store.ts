import type { Device } from './client'
import { generateKey } from './noise'

/* Привязанные устройства — в IndexedDB этого origin (вход ноды). CryptoKey сохраняется как есть:
 * структурное клонирование переносит неизвлекаемый ключ, но не открывает его байты.
 *
 * Safari на iOS ключ X25519 сохранить не может: запись выходит пустой, и put падает с «key path
 * did not yield a value» уже ПОСЛЕ привязки — ключ, который роутер только что принял, терялся.
 * Поэтому перед заявкой keyMode() проверяет хранилище пробной записью. Где CryptoKey не хранится,
 * ключ создаётся извлекаемым, в базу идут его байты PKCS#8, а при чтении из них снова делается
 * неизвлекаемый CryptoKey. Байты лежат там же, где лежал бы ключ: в хранилище этого origin. */
const DB = 'steer-remote', STORE = 'devices'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'dev' }) }
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}
async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const r = f(db.transaction(STORE, mode).objectStore(STORE))
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
  } finally { db.close() }
}
const PROBE = '\u0000probe'
let mode: Promise<'key' | 'bytes'> | null = null
/** Как хранить ключ устройства в этом браузере: самим CryptoKey или байтами. */
export function keyMode(): Promise<'key' | 'bytes'> {
  return mode ??= (async () => {
    try {
      const k = await generateKey()
      await tx('readwrite', (s) => s.put({ dev: PROBE, key: k }))
      const back = await tx<{ key?: { priv?: unknown } } | undefined>('readonly', (s) => s.get(PROBE))
      await tx('readwrite', (s) => s.delete(PROBE)).catch(() => undefined)
      return back?.key?.priv instanceof CryptoKey ? 'key' : 'bytes'
    } catch { return 'bytes' }
  })()
}

type Stored = Omit<Device, 'key'> & { key: Device['key'] | { pub: Uint8Array; pkcs8: Uint8Array } }
async function revive(r: Stored): Promise<Device | null> {
  if (r.dev === PROBE) return null
  const k = r.key as { priv?: CryptoKey; pub: Uint8Array; pkcs8?: Uint8Array }
  if (k?.priv instanceof CryptoKey) return r as Device
  if (!(k?.pkcs8 instanceof Uint8Array)) return null
  const priv = await crypto.subtle.importKey('pkcs8', new Uint8Array(k.pkcs8), { name: 'X25519' }, false, ['deriveBits'])
  return { ...r, key: { priv, pub: new Uint8Array(k.pub) } }
}
async function pack(d: Device): Promise<Stored> {
  if (!d.key.priv.extractable) return d
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', d.key.priv))
  return { ...d, key: { pub: d.key.pub, pkcs8 } }
}

export const devices = {
  list: async () => {
    const rows = await tx<Stored[]>('readonly', (s) => s.getAll() as IDBRequest<Stored[]>)
    const out: Device[] = []
    for (const r of rows) { const d = await revive(r).catch(() => null); if (d) out.push(d) }
    return out
  },
  put: async (d: Device) => { const r = await pack(d); return tx('readwrite', (s) => s.put(r)) },
  remove: (dev: string) => tx('readwrite', (s) => s.delete(dev)),
}
