/* «Куда» правила: режим → выход спеки.
 *
 * Напрямую и Блок — встроенные выходы. Авто, Самый быстрый и Балансир — группы (`kind: group`), которые панель
 * заводит сама и называет по содержимому: `auto_…`, `fast_…`, `bal_…` + 6 знаков хэша определения. Одинаковое
 * определение в двух правилах даёт одно и то же имя — значит, один выход и одни туннели, ничего не дублируется.
 * Стоит правилам разойтись (в одном сменили узлы), хэш другой — появится второй выход, а ненужный уберёт уборка.
 * Самый быстрый из одного варианта — это просто это подключение, без группы.
 */
import type { Obj, Spec } from './rpc'
import { arr, isGenerated, str } from './model'
export { isGenerated }

export type Mode = 'auto' | 'fast' | 'bal' | 'direct' | 'block'
export interface Route { mode: Mode; members: string[]; only: string[]; exclude: string[]; tags: string[]; by: string; weights: number[] }


/** Подключения, из которых собираются маршруты: всё, что несёт трафик, кроме служебных и сгенерированных. */
export function connections(spec: Spec | null): [string, Obj][] {
  return Object.entries(spec?.outputs ?? {}).filter(([n, o]) => !isGenerated(n) && !['direct', 'block'].includes(str(o.kind)))
}
/** Член для групп latency/order: группа-балансир внутрь них не кладётся (ядро это запрещает). */
const fitsLatency = (o: Obj) => !(str(o.kind) === 'group' && str(o.pick) === 'balance')

function hash(v: unknown): string {
  const t = JSON.stringify(v)
  let h = 5381
  for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0
  return h.toString(36).padStart(6, '0').slice(-6)
}

/** Все теги, что есть у подключений (ключ `tags` выхода; нужен ядру с тегами). */
export function allTags(spec: Spec | null): string[] {
  return [...new Set(connections(spec).flatMap(([, o]) => arr(o.tags)))].sort((a, b) => a.localeCompare(b))
}

/** Члены «Авто»: все подходящие подключения; с тегами — только с любым из тегов. */
function autoMembers(spec: Spec, tags: string[]): string[] {
  return connections(spec).filter(([, o]) => fitsLatency(o) && str(o.kind) !== 'tgws' && (!tags.length || arr(o.tags).some((t) => tags.includes(t)))).map(([n]) => n)
}

/** Что сейчас выбрано у правила. */
export function routeOf(spec: Spec | null, out: string): Route {
  const r: Route = { mode: 'fast', members: [], only: [], exclude: [], tags: [], by: 'connection', weights: [] }
  const o = spec?.outputs?.[out]
  if (!out || !o) return r
  const k = str(o.kind)
  if (k === 'direct') return { ...r, mode: 'direct' }
  if (k === 'block') return { ...r, mode: 'block' }
  if (isGenerated(out) && k === 'group') {
    const base = { ...r, members: arr(o.members), only: arr(o.only), exclude: arr(o.exclude), tags: arr(o.members_tags) }
    if (out.startsWith('auto_')) return { ...base, mode: 'auto' }
    if (out.startsWith('bal_')) return { ...base, mode: 'bal', by: str(o.by) || 'connection', weights: (o.weights as number[] | undefined) ?? [] }
    return base
  }
  return { ...r, members: [out] }
}

/** Определение группы для режима — от него и имя. */
function groupOf(spec: Spec, rt: Route, tagsInCore: boolean): { name: string; obj: Obj } | null {
  if (rt.mode === 'auto') {
    const def: Obj = { kind: 'group', pick: 'latency' }
    if (rt.only.length) def.only = rt.only
    if (rt.exclude.length) def.exclude = rt.exclude
    // Ядро с тегами: фильтр членов — members_tags (у самой группы tags — её собственные метки).
    if (rt.tags.length && tagsInCore) def.members_tags = rt.tags
    const name = 'auto_' + hash({ m: 'auto', only: rt.only, exclude: rt.exclude, tags: rt.tags })
    // Без тегов в ядре и с тегами в выборе — члены считаем сами; ядро с тегами добирает их динамически.
    const members = autoMembers(spec, rt.tags)
    return members.length ? { name, obj: { ...def, members } } : null
  }
  if (rt.mode === 'fast') {
    const m = rt.members.filter((n) => spec.outputs?.[n] && fitsLatency(spec.outputs[n]))
    if (m.length < 2) return null
    return { name: 'fast_' + hash({ m: 'fast', members: [...m].sort() }), obj: { kind: 'group', pick: 'latency', members: [...m].sort() } }
  }
  if (rt.mode === 'bal') {
    const m = rt.members.filter((n) => spec.outputs?.[n])
    if (m.length < 2) return null
    const obj: Obj = { kind: 'group', pick: 'balance', members: m }
    if (rt.by && rt.by !== 'connection') obj.by = rt.by
    const w = rt.weights.slice(0, m.length)
    if (w.length === m.length && w.some((x) => x !== 1)) obj.weights = w
    return { name: 'bal_' + hash({ m: 'bal', members: m, by: obj.by ?? null, weights: obj.weights ?? null }), obj }
  }
  return null
}

function builtin(d: Spec, kind: 'direct' | 'block'): string {
  const hit = Object.entries(d.outputs ?? {}).find(([, o]) => str(o.kind) === kind)
  if (hit) return hit[0]
  d.outputs ??= {}
  d.outputs[kind] = { kind }
  return kind
}

/** Поставить правилу маршрут. Возвращает имя выхода или '' (выбор неполный — правило не трогаем). */
export function setRoute(d: Spec, index: number, rt: Route, tagsInCore: boolean): string {
  let out = ''
  if (rt.mode === 'direct' || rt.mode === 'block') out = builtin(d, rt.mode)
  else if (rt.mode === 'fast' && rt.members.length === 1) out = rt.members[0]
  else {
    const g = groupOf(d, rt, tagsInCore)
    if (!g) return ''
    d.outputs ??= {}
    d.outputs[g.name] = g.obj
    out = g.name
  }
  d.rules![index].out = out
  return out
}

/** После любой правки: «Авто» следит за составом подключений, ненужные сгенерированные группы уходят. */
export function syncGenerated(d: Spec, tagsInCore = false) {
  const outs = d.outputs ?? {}
  for (const [n, o] of Object.entries(outs)) {
    if (!isGenerated(n) || str(o.kind) !== 'group') continue
    if (n.startsWith('auto_')) {
      const m = autoMembers(d, arr(o.members_tags))
      if (JSON.stringify(m) !== JSON.stringify(arr(o.members))) o.members = m
    } else {
      // Подключение удалили — убрать его из группы (не оставлять ссылку, которую ядро отвергнет).
      const m = arr(o.members).filter((x) => outs[x])
      if (m.length !== arr(o.members).length) {
        if (Array.isArray(o.weights)) o.weights = (o.weights as number[]).filter((_, i) => outs[arr(o.members)[i]])
        o.members = m
      }
    }
  }
  const used = new Set<string>()
  for (const r of d.rules ?? []) used.add(str(r.out))
  for (const [n, o] of Object.entries(outs)) if (!isGenerated(n)) { for (const m of arr(o.members)) used.add(m); if (o.over) used.add(str(o.over)) }
  if (typeof d.dns === 'object' && d.dns) for (const u of Object.values(((d.dns as Obj).upstreams as Record<string, Obj> | undefined) ?? {})) if (u?.out) used.add(str(u.out))
  for (const n of Object.keys(outs)) if (isGenerated(n) && !used.has(n)) delete outs[n]
  void tagsInCore
}
