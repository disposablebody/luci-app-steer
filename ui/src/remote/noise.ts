/* Сквозной канал «устройство ↔ роутер»: Noise IK и IKpsk1 (привязка) на WebCrypto.
 * X25519, AES-256-GCM, SHA-256 по спецификации Noise (ревизия 34); устройство всегда начинает.
 * Тот же вектор проверяют steer (tests/xsrnoisematch.c) и эталон на Python (tests/xsrnoise-vector.py).
 *
 * Статический ключ устройства — неизвлекаемый CryptoKey: скрипт страницы может им пользоваться,
 * но не может его прочитать. Ключи транспорта после рукопожатия тоже неизвлекаемые. */

export const PROLOGUE = 'steer-remote/1'
export const KEY = 32
export const TAG = 16
const te = new TextEncoder()

type Bytes = Uint8Array<ArrayBuffer>
const subtle = () => globalThis.crypto.subtle

export function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}
const buf = (b: Uint8Array): Bytes => (b.buffer instanceof ArrayBuffer && b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? b as Bytes : new Uint8Array(b))

async function sha256(...parts: Uint8Array[]): Promise<Bytes> {
  return new Uint8Array(await subtle().digest('SHA-256', concat(...parts)))
}
async function hmac(key: Uint8Array, data: Uint8Array): Promise<Bytes> {
  const k = await subtle().importKey('raw', buf(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await subtle().sign('HMAC', k, buf(data)))
}
async function hkdf(ck: Uint8Array, ikm: Uint8Array, n: 2 | 3): Promise<Bytes[]> {
  const prk = await hmac(ck, ikm), out: Bytes[] = []
  let prev: Bytes = new Uint8Array(0)
  for (let i = 1; i <= n; i++) { prev = await hmac(prk, concat(prev, Uint8Array.of(i))); out.push(prev) }
  return out
}
export function nonce(n: bigint): Bytes {
  const iv = new Uint8Array(12)
  new DataView(iv.buffer).setBigUint64(4, n)
  return iv
}
async function aesKey(raw: Uint8Array, usage: KeyUsage[]): Promise<CryptoKey> {
  return subtle().importKey('raw', buf(raw), { name: 'AES-GCM' }, false, usage)
}

export interface StaticKey { priv: CryptoKey; pub: Bytes }

/** Новый ключ X25519. Извлекаемый — только когда браузер не умеет хранить CryptoKey (см. store.ts). */
export async function generateKey(extractable = false): Promise<StaticKey> {
  const k = await subtle().generateKey({ name: 'X25519' }, extractable, ['deriveBits']) as CryptoKeyPair
  return { priv: k.privateKey, pub: new Uint8Array(await subtle().exportKey('raw', k.publicKey)) }
}
/** Ключ из сырых 32 байт — только для проверочных векторов. */
export async function importPrivate(raw: Uint8Array): Promise<StaticKey> {
  const pkcs8 = concat(Uint8Array.of(0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e, 0x04, 0x22, 0x04, 0x20), raw)
  const priv = await subtle().importKey('pkcs8', pkcs8, { name: 'X25519' }, true, ['deriveBits'])
  const jwk = await subtle().exportKey('jwk', priv)
  const pub = Uint8Array.from(atob(String(jwk.x).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
  return { priv: await subtle().importKey('pkcs8', pkcs8, { name: 'X25519' }, false, ['deriveBits']), pub }
}
async function dh(k: StaticKey, pub: Uint8Array): Promise<Bytes> {
  const p = await subtle().importKey('raw', buf(pub), { name: 'X25519' }, true, [])
  const out = new Uint8Array(await subtle().deriveBits({ name: 'X25519', public: p }, k.priv, 256))
  if (out.every(b => b === 0)) throw new Error('noise: слабый ключ')
  return out
}

class Sym {
  h!: Bytes
  ck!: Bytes
  k: Bytes | null = null
  n = 0n
  async init(name: string, prologue: Uint8Array) {
    const b = te.encode(name)
    this.h = b.length <= 32 ? concat(b, new Uint8Array(32 - b.length)) : await sha256(b)
    this.ck = this.h
    await this.mixHash(prologue)
  }
  async mixHash(d: Uint8Array) { this.h = await sha256(this.h, d) }
  async mixKey(ikm: Uint8Array) { [this.ck, this.k] = await hkdf(this.ck, ikm, 2); this.n = 0n }
  async mixKeyAndHash(ikm: Uint8Array) {
    const [ck, th, k] = await hkdf(this.ck, ikm, 3)
    this.ck = ck; await this.mixHash(th); this.k = k; this.n = 0n
  }
  async enc(p: Uint8Array): Promise<Bytes> {
    const k = await aesKey(this.k!, ['encrypt'])
    const c = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv: nonce(this.n++), additionalData: this.h }, k, buf(p)))
    await this.mixHash(c)
    return c
  }
  async dec(c: Uint8Array): Promise<Bytes> {
    const k = await aesKey(this.k!, ['decrypt'])
    const p = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: nonce(this.n++), additionalData: this.h }, k, buf(c)))
    await this.mixHash(c)
    return p
  }
}

/** Транспорт после рукопожатия: неявный счётчик, любой отказ расшифровки закрывает сессию. */
export class Session {
  private sn = 0n
  private rn = 0n
  private dead = false
  constructor(private readonly tx: CryptoKey, private readonly rx: CryptoKey) {}
  get open() { return !this.dead }
  async seal(p: Uint8Array): Promise<Bytes> {
    if (this.dead) throw new Error('noise: сессия закрыта')
    return new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv: nonce(this.sn++) }, this.tx, buf(p)))
  }
  async unseal(c: Uint8Array): Promise<Bytes> {
    if (this.dead) throw new Error('noise: сессия закрыта')
    try { return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: nonce(this.rn++) }, this.rx, buf(c))) }
    catch (e) { this.dead = true; throw e }
  }
}

export interface Initiator {
  /** Первое сообщение: e, es, s, ss [, psk], нагрузка. */
  msg1: Bytes
  /** Хэш рукопожатия после первого сообщения — для кода сверки. */
  h1: Bytes
  /** Разбор ответа: e, ee, se, нагрузка; возвращает нагрузку и транспорт. */
  read2(m: Uint8Array): Promise<{ payload: Bytes; session: Session }>
}

/** Рукопожатие устройства. psk — только для привязки (IKpsk1). e — эфемерный ключ (для векторов). */
export async function initiate(o: { s: StaticKey; rs: Uint8Array; prologue: Uint8Array; payload: Uint8Array; psk?: Uint8Array; e?: StaticKey }): Promise<Initiator> {
  const psk = o.psk
  const sym = new Sym()
  await sym.init(psk ? 'Noise_IKpsk1_25519_AESGCM_SHA256' : 'Noise_IK_25519_AESGCM_SHA256', o.prologue)
  await sym.mixHash(o.rs)
  const e: StaticKey = o.e ?? await generateKey()
  await sym.mixHash(e.pub)
  if (psk) await sym.mixKey(e.pub)
  await sym.mixKey(await dh(e, o.rs))
  const cs = await sym.enc(o.s.pub)
  await sym.mixKey(await dh(o.s, o.rs))
  if (psk) await sym.mixKeyAndHash(psk)
  const cp = await sym.enc(o.payload)
  const h1 = sym.h
  return {
    msg1: concat(e.pub, cs, cp), h1,
    async read2(m) {
      if (m.length < KEY + TAG) throw new Error('noise: короткий ответ')
      const re = m.subarray(0, KEY)
      await sym.mixHash(re)
      if (psk) await sym.mixKey(re)
      await sym.mixKey(await dh(e, re))
      await sym.mixKey(await dh(o.s, re))
      const payload = await sym.dec(m.subarray(KEY))
      const [k1, k2] = await hkdf(sym.ck, new Uint8Array(0), 2)
      return { payload, session: new Session(await aesKey(k1, ['encrypt']), await aesKey(k2, ['decrypt'])) }
    },
  }
}

/** Код сверки: шесть цифр из хэша рукопожатия, одинаковые на устройстве и в панели роутера. */
export async function sas(h1: Uint8Array): Promise<string> {
  const d = await sha256(te.encode('steer-remote sas'), h1)
  return String(new DataView(d.buffer).getUint32(0) % 1000000).padStart(6, '0')
}

export function prologue(chan: Uint8Array): Bytes { return concat(te.encode(PROLOGUE), chan) }

export function b64u(b: Uint8Array): string {
  let s = ''
  for (const c of b) s += String.fromCharCode(c)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export function unb64u(s: string): Bytes | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null
  try { return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)) } catch { return null }
}
