import type { Bridge } from '../rpc'
import { concat, initiate, prologue, sas, unb64u, b64u, type Session, type StaticKey } from './noise'

/* Удалённый доступ снаружи: WebSocket к ноде, внутри — сквозной Noise до роутера.
 * Нода видит только номер канала (16 случайных байт) и шифр. Кадры браузер↔нода (первый байт):
 *   0x01 hello [версия, канал]; 0x02 данные; 0x03 «жив»;
 *   0x81 готово; 0x82 данные роутера; 0x83 закрыто [причина].
 * Открытый текст внутри шифра: [флаги (бит 0 — продолжение)][данные]. */

export const MSG = { hello: 1, data: 2, alive: 3, ready: 0x81, down: 0x82, closed: 0x83 } as const
export const REASON: Record<number, string> = {
  1: 'Роутер не на связи с нодой или доступ отозван.', 2: 'Слишком много подключений. Попробуйте через минуту.',
  3: 'Роутер закрыл соединение.', 4: 'Ошибка протокола.', 5: 'Нода перезапускается.',
}
const PLAIN = 8151
const ALIVE_MS = 45000

export class RemoteError extends Error {
  constructor(readonly code: number, message: string) { super(message) }
}

export interface Pairing { host: string; chan: Uint8Array; rpub: Uint8Array; psk: Uint8Array }
/** Ссылка привязки из QR: https://<вход>/<токен>#<секрет>. Токен — номер канала привязки
 * (его видит нода), секрет — версия 1, ключ роутера и psk (только во фрагменте). */
export function parseCode(text: string): Pairing | null {
  const m = /^(?:https:\/\/([a-z0-9.-]+)\/)?([A-Za-z0-9_-]{22})#([A-Za-z0-9_-]{87})$/.exec(text.trim())
  if (!m) return null
  const chan = unb64u(m[2]), raw = unb64u(m[3])
  if (!chan || chan.length !== 16 || !raw || raw.length !== 65 || raw[0] !== 1) return null
  return { host: m[1] ?? '', chan, rpub: raw.slice(1, 33), psk: raw.slice(33, 65) }
}

/** Привязанное устройство: всё, что нужно для подключения. priv — неизвлекаемый CryptoKey. */
export interface Device {
  host: string; chan: string; rpub: string; key: StaticKey
  dev: string; role: string; exp: number; name: string; label: string
  /** Панель роутера в домашней сети (http://<адрес>/mobile/): переход по кнопке «Я дома». */
  home?: string
}

type Ws = { binaryType: string; send(b: Uint8Array): void; close(): void; onopen: unknown; onmessage: unknown; onclose: unknown; onerror: unknown }
export type WsFactory = (url: string) => Ws

interface Pending { resolve(v: unknown): void; reject(e: unknown): void; timer: ReturnType<typeof setTimeout> }

/** Одно соединение до роутера. events — события роутера ({ev:...}). */
export class Link {
  private ws!: Ws
  private s!: Session
  private part: Uint8Array[] = []
  private pending = new Map<number, Pending>()
  private seq = 0
  private alive?: ReturnType<typeof setInterval>
  private queue: Promise<void> = Promise.resolve()
  closed = false
  reason = ''
  hello: Record<string, unknown> = {}
  onEvent: (e: Record<string, unknown>) => void = () => {}
  onClose: (reason: string) => void = () => {}

  /** Подключение: hello ноде, ответ «готово», рукопожатие Noise. sasOut — код сверки при привязке. */
  static async connect(o: { url: string; chan: Uint8Array; rpub: Uint8Array; key: StaticKey; psk?: Uint8Array; name?: string; ws?: WsFactory; timeoutMs?: number; now?: () => number }): Promise<Link & { sas: string }> {
    const link = new Link()
    const make = o.ws ?? ((u: string) => new WebSocket(u) as unknown as Ws)
    const ws = link.ws = make(o.url)
    ws.binaryType = 'arraybuffer'
    const inbox: Uint8Array[] = []
    let wake: (() => void) | null = null
    let fail: string | null = null
    ws.onmessage = (ev: { data: ArrayBuffer }) => {
      inbox.push(new Uint8Array(ev.data)); wake?.()
    }
    ws.onclose = () => { fail ??= 'Соединение с нодой закрыто.'; wake?.() }
    ws.onerror = () => { fail ??= 'Нода недоступна.'; wake?.() }
    const timeout = o.timeoutMs ?? 20000, until = Date.now() + timeout
    const next = async (): Promise<Uint8Array> => {
      while (!inbox.length) {
        if (fail) throw new RemoteError(-1, fail)
        const left = until - Date.now()
        if (left <= 0) throw new RemoteError(-1, 'Роутер не ответил.')
        await new Promise<void>(r => { wake = r; setTimeout(r, left) })
        wake = null
      }
      const m = inbox.shift()!
      if (m[0] === MSG.closed) throw new RemoteError(m[1] ?? 0, REASON[m[1]] ?? 'Соединение закрыто.')
      return m
    }
    try {
      await new Promise<void>((resolve, reject) => {
        ws.onopen = () => resolve()
        ws.onerror = () => reject(new RemoteError(-1, 'Нода недоступна.'))
        ws.onclose = () => reject(new RemoteError(-1, 'Нода закрыла соединение.'))
        setTimeout(() => reject(new RemoteError(-1, 'Нода не ответила.')), timeout)
      })
      ws.onclose = () => { fail ??= 'Соединение с нодой закрыто.'; wake?.() }
      ws.onerror = () => { fail ??= 'Нода недоступна.'; wake?.() }
      ws.send(concat(Uint8Array.of(MSG.hello, 1), o.chan))
      if ((await next())[0] !== MSG.ready) throw new RemoteError(4, REASON[4])
      const ts = Math.floor((o.now?.() ?? Date.now()) / 1000)
      const hs = await initiate({ s: o.key, rs: o.rpub, psk: o.psk, prologue: prologue(o.chan), payload: new TextEncoder().encode(JSON.stringify(o.name ? { v: 1, ts, name: o.name.slice(0, 64) } : { v: 1, ts })) })
      ws.send(concat(Uint8Array.of(MSG.data), hs.msg1))
      const m2 = await next()
      if (m2[0] !== MSG.down) throw new RemoteError(4, REASON[4])
      const { payload, session } = await hs.read2(m2.subarray(1)).catch(() => { throw new RemoteError(-2, 'Роутер не узнал устройство.') })
      link.s = session
      link.hello = JSON.parse(new TextDecoder().decode(payload))
      const sasCode = o.psk ? await sas(hs.h1) : ''
      // Дальше кадры разбирает обработчик соединения, по порядку.
      ws.onmessage = (ev: { data: ArrayBuffer }) => { const b = new Uint8Array(ev.data); link.queue = link.queue.then(() => link.onFrame(b)) }
      // Закрытие — после разбора уже пришедших кадров: последним может быть событие роутера.
      ws.onclose = () => { link.queue = link.queue.then(() => link.finish('Соединение с нодой закрыто.')) }
      ws.onerror = () => { link.queue = link.queue.then(() => link.finish('Нода недоступна.')) }
      for (const b of inbox.splice(0)) link.queue = link.queue.then(() => link.onFrame(b))
      link.alive = setInterval(() => { try { ws.send(Uint8Array.of(MSG.alive)) } catch { /* закрыто */ } }, ALIVE_MS)
      return Object.assign(link, { sas: sasCode })
    } catch (e) {
      try { ws.close() } catch { /* уже закрыто */ }
      throw e
    }
  }

  private async onFrame(b: Uint8Array) {
    if (this.closed) return
    if (b[0] === MSG.closed) { this.finish(REASON[b[1]] ?? 'Соединение закрыто.'); return }
    if (b[0] !== MSG.down) return
    let p: Uint8Array
    try { p = await this.s.unseal(b.subarray(1)) } catch { this.finish('Повтор или подмена кадра: соединение закрыто.'); return }
    this.part.push(p.subarray(1))
    if (p[0] & 1) return
    const text = new TextDecoder().decode(concat(...this.part.splice(0)))
    let m: Record<string, unknown>
    try { m = JSON.parse(text) } catch { return }
    if (typeof m.ev === 'string') { this.onEvent(m); if (m.ev === 'revoked') this.finish('Доступ этого устройства отозван.'); return }
    const id = typeof m.id === 'number' ? m.id : -1, w = this.pending.get(id)
    if (!w) return
    this.pending.delete(id); clearTimeout(w.timer)
    const err = m.error as { code?: number; message?: string } | undefined
    if (err) { w.reject(new RemoteError(Number(err.code ?? -1), String(err.message ?? 'Ошибка'))); return }
    w.resolve(m.result)
  }

  /** Есть вызовы без ответа: соединение рано закрывать на паузу. */
  get busy(): boolean { return this.pending.size > 0 }

  finish(reason: string) {
    if (this.closed) return
    this.closed = true; this.reason = reason
    clearInterval(this.alive)
    for (const w of this.pending.values()) { clearTimeout(w.timer); w.reject(new RemoteError(-1, reason)) }
    this.pending.clear()
    try { this.ws.close() } catch { /* уже закрыто */ }
    this.onClose(reason)
  }

  /** Отправка открытого текста кусками не больше одного кадра. */
  async send(text: string) {
    const b = new TextEncoder().encode(text)
    for (let off = 0; off < b.length || off === 0; off += PLAIN) {
      const k = Math.min(PLAIN, b.length - off), more = off + k < b.length
      const ct = await this.s.seal(concat(Uint8Array.of(more ? 1 : 0), b.subarray(off, off + k)))
      this.ws.send(concat(Uint8Array.of(MSG.data), ct))
      if (!more) break
    }
  }

  /** Вызов ubus у роутера в формате JSON-RPC /ubus; ответ — [код, данные]. */
  call(object: string, method: string, args: Record<string, unknown>, ms = 30000): Promise<unknown> {
    if (this.closed) return Promise.reject(new RemoteError(-1, this.reason))
    const id = ++this.seq
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new RemoteError(7, 'Timeout')) }, ms)
      this.pending.set(id, { resolve, reject, timer })
      this.queue = this.queue.then(() => this.send(JSON.stringify({ jsonrpc: '2.0', id, method: 'call', params: ['', object, method, args] })))
        .catch(e => { this.pending.delete(id); clearTimeout(timer); reject(e) })
    })
  }
}

export function wsUrl(host: string, path = '/r/ws'): string {
  return host.startsWith('ws://') || host.startsWith('wss://') ? host : `wss://${host}${path}`
}

/** Заявка: подключение по ссылке привязки, код сверки, ожидание «Разрешить» в панели роутера.
 * До подтверждения роутер отвечает на любой вызов «Not paired». */
export async function pair(o: { host: string; code: Pairing; key: StaticKey; name: string; ws?: WsFactory; onSas: (sas: string, link: Link) => void; timeoutMs?: number; now?: () => number }): Promise<Device> {
  const link = await Link.connect({ url: wsUrl(o.host), chan: o.code.chan, rpub: o.code.rpub, key: o.key, psk: o.code.psk, name: o.name, ws: o.ws, now: o.now })
  const done = (m: Record<string, unknown>): Device => ({
    host: o.host, chan: String(m.chan), rpub: b64u(o.code.rpub), key: o.key,
    dev: String(m.dev), role: String(m.role), exp: Number(m.exp), name: String(m.name ?? ''), label: String(m.label ?? ''),
  })
  if (link.hello.pair === 'done') { link.finish('Привязка завершена.'); return done(link.hello) }
  if (link.hello.pair !== 'wait') { link.finish('Ошибка протокола.'); throw new RemoteError(4, 'Роутер ответил не по протоколу.') }
  o.onSas(link.sas, link)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { link.finish('Время привязки вышло.'); reject(new RemoteError(7, 'Владелец не подтвердил привязку вовремя.')) }, o.timeoutMs ?? 600000)
    link.onEvent = m => { if (m.ev === 'done') { clearTimeout(timer); resolve(done(m)); link.finish('Привязка завершена.') } }
    // После resolve отказ уже ничего не меняет.
    link.onClose = reason => { clearTimeout(timer); reject(new RemoteError(-1, reason)) }
  })
}

/** Подключение привязанного устройства. */
export function connect(d: Device, ws?: WsFactory) {
  const chan = unb64u(d.chan), rpub = unb64u(d.rpub)
  if (!chan || chan.length !== 16 || !rpub || rpub.length !== 32) return Promise.reject(new RemoteError(4, 'Испорчена запись устройства.'))
  return Link.connect({ url: wsUrl(d.host), chan, rpub, key: d.key, ws })
}

const STATUS: Record<number, string> = { 2: 'Invalid argument', 3: 'Method not found', 4: 'Not found', 5: 'No data', 6: 'Permission denied', 7: 'Timeout', 8: 'Not supported' }
const OWN_ACCESS = ['engine', 'amnezia_preview', 'amnezia_import', 'amnezia_cleanup', 'xsteer_import', 'xsteer_enroll', 'xsteer_select',
  'xsteer_probe', 'xsteer_rebuild', 'xsteer_cleanup', 'xsteer_sub_import', 'xsteer_sub_reenroll', 'zm_migrate_apply', 'zm_migrate_undo',
  'core_install', 'plugin_update', 'plugin_migrate', 'update_run', 'awg_install', 'sub_set', 'sub_refresh', 'recheck_set', 'recheck_forget']

/* Текст ошибки — как у /ubus, чтобы rpc.ts узнавал отказ так же, как дома. */
async function ubus(link: () => Link | Promise<Link>, object: string, method: string, args: Record<string, unknown>, ms: number) {
  const r = await (await link()).call(object, method, args, ms) as [number, Record<string, unknown>?]
  const [code, data] = Array.isArray(r) ? r : [-1]
  if (code !== 0) throw new RemoteError(code, `ubus ${code}: ${STATUS[code] ?? 'Error'}`)
  return data ?? {}
}

/** Мост панели поверх удалённого соединения — тот же интерфейс, что у /mobile/. */
export function bridge(link: () => Link | Promise<Link>, onDenied: () => void): Bridge {
  const deny = (e: unknown) => { if (e instanceof RemoteError && e.code === -32002) onDenied(); throw e }
  return new Proxy({} as Bridge, {
    get: (_t, method) => {
      if (typeof method !== 'string') return undefined
      if (method === 'write_access') return (a?: Record<string, unknown>) => {
        const m = String(a?.method ?? '')
        return ubus(link, 'session', 'access', { scope: 'ubus', object: 'steer-ui', function: OWN_ACCESS.includes(m) ? m : 'apply' }, 15000).catch(deny)
      }
      const ms = method.startsWith('zm_migrate_') ? 190000 : 70000
      return (a?: Record<string, unknown>) => {
        const args: Record<string, unknown> = {}
        for (const [k, v] of Object.entries(a ?? {})) if (v !== undefined) args[k] = v
        return ubus(link, 'steer-ui', method, args, ms).catch(deny)
      }
    },
  })
}
