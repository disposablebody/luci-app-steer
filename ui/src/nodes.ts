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
