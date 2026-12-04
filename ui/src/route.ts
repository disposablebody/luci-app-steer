/* «Куда» правила: режим → выход спеки.
 *
 * Напрямую и Блок — встроенные выходы. Авто, Самый быстрый, Балансир и Вручную — группы (`kind: group`), которые
 * панель заводит сама и называет по содержимому: `auto_…`, `fast_…`, `bal_…`, `man_…` + 6 знаков хэша определения. Одинаковое
 * определение в двух правилах даёт одно и то же имя — значит, один выход и одни туннели, ничего не дублируется.
 * Стоит правилам разойтись (в одном сменили узлы), хэш другой — появится второй выход, а ненужный уберёт уборка.
 * Самый быстрый или Вручную из одного варианта — это просто это подключение, без группы.
 *
 * Теги «Авто» — слова, которые человек вводит сам; подходит подключение, в имени, подписи или тегах которого
 * есть любое из слов. Члены считает панель (и пересчитывает при каждой правке спеки).
 */
import type { Obj, Spec } from './rpc'
import { arr, isGenerated, outTitle, str } from './model'
import { hasWord } from './ui/Words'
export { isGenerated }

export type Mode = 'auto' | 'fast' | 'bal' | 'manual' | 'direct' | 'block'
export interface Route { mode: Mode; recheck?: string; members: string[]; only: string[]; exclude: string[]; tags: string[]; by: string; weights: number[] }


/** Подключения, из которых собираются маршруты: всё, что несёт трафик, кроме служебных и сгенерированных. */
export function connections(spec: Spec | null): [string, Obj][] {
  return Object.entries(spec?.outputs ?? {}).filter(([n, o]) => !isGenerated(n) && !['direct', 'block', 'recheck'].includes(str(o.kind)))
}
/** Член для групп latency/order: группа-балансир внутрь них не кладётся (ядро это запрещает). */
const fitsOrder = (o: Obj) => !(str(o.kind) === 'group' && str(o.pick) === 'balance')

export const fitsLatency = (o: Obj) => o.kind !== 'recheck' && fitsOrder(o)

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

/** Подходит ли подключение под слова: имя, подпись или теги содержат любое из них. */
export const matchesWords = (name: string, o: Obj, words: string[]) => !words.length || hasWord([name, outTitle(name, o), ...arr(o.tags)].join(' '), words)
/** Члены «Авто»: все подходящие подключения; со словами — только те, что под них подходят. */
function autoMembers(spec: Spec, words: string[]): string[] {
  return connections(spec).filter(([n, o]) => fitsLatency(o) && str(o.kind) !== 'tgws' && matchesWords(n, o, words)).map(([n]) => n)
}

/** Что сейчас выбрано у правила. */
/** Выходы ReCheck спеки (вид плагина `recheck`). */
export const recheckOutputs = (spec: Spec | null) => Object.entries(spec?.outputs ?? {}).filter(([, o]) => str(o.kind) === 'recheck').map(([n]) => n)

export function routeOf(spec: Spec | null, out: string): Route {
  const r: Route = { mode: 'fast', members: [], only: [], exclude: [], tags: [], by: 'connection', weights: [] }
  const o = spec?.outputs?.[out]
  if (!out || !o) return r
  const k = str(o.kind)
  if (k === 'direct') return { ...r, mode: 'direct' }
  // ReCheck — не путь, а прямой трафик с подбором обхода DPI: в «Куда» это «Напрямую» с включённым ReCheck.
  if (k === 'recheck') return { ...r, mode: 'direct', recheck: out }
  if (k === 'block') return { ...r, mode: 'block' }
  if (isGenerated(out) && k === 'group') {
    const base = { ...r, members: arr(o.members), only: arr(o.only), exclude: arr(o.exclude), tags: arr(o.tags ?? o.members_tags) }
    if (out.startsWith('auto_')) return { ...base, mode: 'auto' }
    if (out.startsWith('man_')) return { ...base, mode: 'manual', members: [str(o.default), ...arr(o.members).filter((m) => m !== str(o.default))].filter(Boolean) }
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
    // Слова живут в собственных тегах группы (метаданные выхода, ядро с output_tags): по ним панель пересчитывает членов.
    if (rt.tags.length && tagsInCore) def.tags = rt.tags.map((t) => t.slice(0, 32))
    const name = 'auto_' + hash({ m: 'auto', only: rt.only, exclude: rt.exclude, tags: rt.tags })
    const members = autoMembers(spec, rt.tags)
    return members.length ? { name, obj: { ...def, members } } : null
  }
  if (rt.mode === 'fast') {
    const m = rt.members.filter((n) => spec.outputs?.[n] && fitsLatency(spec.outputs[n]))
    if (m.length < 2) return null
    return { name: 'fast_' + hash({ m: 'fast', members: [...m].sort() }), obj: { kind: 'group', pick: 'latency', members: [...m].sort() } }
  }
  if (rt.mode === 'manual') {
    // Первый отмеченный — с чего начать (default); дальше человек переключает на карточке «Сейчас».
    const m = rt.members.filter((n) => spec.outputs?.[n] && fitsOrder(spec.outputs[n]))
    if (m.length < 2) return null
    return { name: 'man_' + hash({ m: 'man', members: [...m].sort() }), obj: { kind: 'group', pick: 'manual', members: [...m].sort(), default: m[0] } }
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
  if (rt.mode === 'direct' && rt.recheck && str(d.outputs?.[rt.recheck]?.kind) === 'recheck') out = rt.recheck
  else if (rt.mode === 'direct' || rt.mode === 'block') out = builtin(d, rt.mode)
  else if ((rt.mode === 'fast' || rt.mode === 'manual') && rt.members.length === 1) {
    const member = d.outputs?.[rt.members[0]]
    if (!member || rt.mode === 'fast' && !fitsLatency(member)) return ''
    out = rt.members[0]
  } else {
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
      const m = autoMembers(d, arr(o.tags ?? o.members_tags))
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
