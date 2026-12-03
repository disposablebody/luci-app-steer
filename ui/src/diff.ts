import type { Json, PatchOp } from './rpc'

const isObj = (v: unknown): v is Record<string, Json> => !!v && typeof v === 'object' && !Array.isArray(v)

export function equal(a: Json | undefined, b: Json | undefined): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => equal(x, b[i]))
  if (isObj(a) && isObj(b)) {
    const ka = Object.keys(a), kb = Object.keys(b)
    return ka.length === kb.length && ka.every((k) => k in b && equal(a[k], b[k]))
  }
  return false
}

/** Точечный патч от исходного дерева к черновику. Объекты — по ключам (неизвестные ключи не
 *  трогаются, раз панель их не меняла), массивы одной длины — по элементам, иначе целиком.
 *  Массив правил, где изменился только порядок, — `move`, чтобы чужие правки правил на роутере
 *  не перетирались целыми объектами. */
export function diff(a: Json | undefined, b: Json | undefined, path: (string | number)[] = [], out: PatchOp[] = []): PatchOp[] {
  if (equal(a, b)) return out
  if (b === undefined) { out.push({ op: 'del', path }); return out }
  if (isObj(a) && isObj(b)) {
    for (const k of Object.keys(a)) if (!(k in b)) out.push({ op: 'del', path: [...path, k] })
    for (const k of Object.keys(b)) diff(a[k], b[k], [...path, k], out)
    return out
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const moves = reorder(a, b)
    if (moves) { for (const m of moves) out.push({ op: 'move', path: [...path, m.from], to: m.to }); return out }
    if (a.length === b.length) { a.forEach((x, i) => diff(x, b[i], [...path, i], out)); return out }
  }
  out.push({ op: 'set', path, value: b })
  return out
}

/** Если b — перестановка элементов a (поэлементно равных), последовательность move, приводящая a к b. */
function reorder(a: Json[], b: Json[]): { from: number; to: number }[] | null {
  if (a.length !== b.length || a.length < 2) return null
  const work = a.slice(), moves: { from: number; to: number }[] = []
  for (let i = 0; i < b.length; i++) {
    if (equal(work[i], b[i])) continue
    const j = work.findIndex((x, k) => k > i && equal(x, b[i]))
    if (j < 0) return null
    const [x] = work.splice(j, 1); work.splice(i, 0, x)
    moves.push({ from: j, to: i })
  }
  return moves.length ? moves : null
}

export const clone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)))
