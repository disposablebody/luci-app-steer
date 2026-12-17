import type { Device } from './client'

/* Привязанные устройства — в IndexedDB этого origin (вход ноды). CryptoKey сохраняется как есть:
 * структурное клонирование переносит неизвлекаемый ключ, но не открывает его байты. */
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
export const devices = {
  list: () => tx<Device[]>('readonly', (s) => s.getAll() as IDBRequest<Device[]>),
  put: (d: Device) => tx('readwrite', (s) => s.put(d)),
  remove: (dev: string) => tx('readwrite', (s) => s.delete(dev)),
}
