/* Варианты (узлы) подписки: список от бэкенда (`nodes`), общий для карточки, редактора и правил.
 * Запрос дорогой (ядро разбирает файл подписки), поэтому ответ кэшируется на минуту по имени выхода. */
import { useEffect, useState } from 'preact/hooks'
import { hasMethod, rpc, type NodeList } from './rpc'

const cache = new Map<string, { at: number; p: Promise<NodeList> }>()

export function loadNodes(out: string, maxAge = 60_000): Promise<NodeList> {
  const hit = cache.get(out)
  if (hit && Date.now() - hit.at < maxAge) return hit.p
  const p = rpc.nodes(out).catch((e): NodeList => ({ ok: false, message: e instanceof Error ? e.message : String(e) }))
  cache.set(out, { at: Date.now(), p })
  return p
}
/** Сбросить кэш: после применения подписка могла скачаться заново. */
export const forgetNodes = (out?: string) => { if (out) cache.delete(out); else cache.clear() }

/** Список вариантов подписки; null — ещё грузится или запрашивать нечего (on=false, нет метода). */
export function useNodes(out: string, on = true): NodeList | null {
  const [list, setList] = useState<NodeList | null>(null)
  useEffect(() => {
    setList(null)
    if (!on || !out || !hasMethod('nodes')) return
    let live = true
    loadNodes(out).then((r) => { if (live) setList(r) })
    return () => { live = false }
  }, [out, on])
  return list
}

/** Сколько вариантов у подписки: число пригодных узлов или null, если неизвестно. */
export const variantCount = (l: NodeList | null) => (l && l.ok !== false && typeof l.usable === 'number' ? l.usable : null)

/** «12 вариантов» по-русски. */
export function variantsText(n: number): string {
  const d = n % 10, h = n % 100
  const w = d === 1 && h !== 11 ? 'вариант' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'варианта' : 'вариантов'
  return `${n} ${w}`
}

/* Флаг в начале имени узла: пара региональных символов. Windows рисует её буквами или не рисует вовсе,
 * поэтому панель показывает страну кодом в своей колонке, а флаг из имени убирает. */
const FLAG = /^\s*([\u{1F1E6}-\u{1F1FF}]{2})\s*/u
/** Имя узла без флага в начале и страна: из ответа ядра или из самого флага. */
export function splitFlag(name: string, cc?: string): { name: string; cc: string } {
  const m = FLAG.exec(name)
  const fromFlag = m ? [...m[1]].map((c) => String.fromCharCode((c.codePointAt(0) ?? 0) - 0x1F1E6 + 65)).join('') : ''
  return { name: m ? name.slice(m[0].length) : name, cc: (cc || fromFlag).toUpperCase() }
}

/** Флаг-эмодзи страны по коду (PL → 🇵🇱); не код из двух латинских букв — пусто. */
export const flagOf = (cc: string) => /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1F1E6 + c.charCodeAt(0) - 65)) : ''
