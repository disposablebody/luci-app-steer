import { useEffect, useState } from 'preact/hooks'
import { rpc, RpcError, type Catalog, type FileOp, type Live, type Spec, type State } from './rpc'
import { clone, diff } from './diff'
import { syncGenerated } from './route'
import { forgetNodes } from './nodes'
import { recheckDraftError } from './recheckConfig'
import { xsError } from './xsteer'
import { mixedRule } from './model'

/* Одно хранилище на экран: исходное дерево спеки с роутера (base), черновик (draft), который
 * правят разделы, файлы к применению и живое состояние. Изменения копятся в черновике и уходят
 * на роутер одной кнопкой «Сохранить и применить» — как в Zapret Manager. */

export interface Store {
  loading: boolean
  loadError: string | null
  state: State | null
  base: Spec | null
  draft: Spec | null
  files: Record<string, FileOp>
  live: Live | null
  catalog: Catalog | null
  applying: boolean
  applyError: { message: string; detail?: string } | null
  flash: string | null
}

let s: Store = { loading: true, loadError: null, state: null, base: null, draft: null, files: {}, live: null, catalog: null, applying: false, applyError: null, flash: null }
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())
const set = (p: Partial<Store>) => { s = { ...s, ...p }; emit() }

export function useStore(): Store {
  const [, tick] = useState(0)
  useEffect(() => { const f = () => tick((n) => n + 1); subs.add(f); return () => { subs.delete(f) } }, [])
  return s
}
export const getStore = () => s

const EMPTY: Spec = { version: 2, outputs: {}, lists: {}, rules: [] }

export async function load(keepDraft = false) {
  set({ loading: !s.state, loadError: null })
  try {
    const st = await rpc.state()
    const base = st.spec ? clone(st.spec) : (st.mode === 'write' ? clone(EMPTY) : null)
    set({ state: st, base, draft: keepDraft && s.draft ? s.draft : clone(base), loading: false, files: keepDraft ? s.files : {} })
  } catch (e) {
    set({ loading: false, loadError: e instanceof Error ? e.message : String(e) })
  }
  if (!s.catalog) rpc.catalog().then((c) => set({ catalog: c })).catch(() => {})
}

let timer: ReturnType<typeof setTimeout> | undefined
export function startLive() {
  let stop = false
  const tickLive = async () => {
    try { const l = await rpc.live(); if (!stop) set({ live: l }) } catch { /* следующий опрос */ }
    if (!stop) timer = setTimeout(tickLive, document.hidden ? 15000 : 3000)
  }
  void tickLive()
  return () => { stop = true; clearTimeout(timer) }
}

export const canWrite = () => s.state?.mode === 'write'

/** Правка черновика: функция получает изменяемую копию. */
export function edit(fn: (d: Spec) => void) {
  if (!s.draft) return
  const d = clone(s.draft)
  fn(d)
  syncGenerated(d)
  set({ draft: d, applyError: null })
}
export function addFile(f: FileOp) { set({ files: { ...s.files, [f.path]: f } }) }

export function changes(): number {
  if (!s.base || !s.draft) return 0
  const ops = diff(s.base, s.draft)
  const keys = new Set(ops.map((o) => o.path.slice(0, 2).join('/')))
  return keys.size + Object.keys(s.files).length
}

export function discard() { set({ draft: clone(s.base), files: {}, applyError: null }) }

export async function apply() {
  if (!s.state || !s.base || !s.draft) return
  const mixed = mixedRule(s.draft)
  const message = mixed ? `Правило «${mixed}»: списки с портами или протоколом нельзя смешивать с обычными — вынесите их в отдельное правило.` : recheckDraftError(s.draft)
  if (message) { set({ applyError: { message } }); return }
  for (const [name, o] of Object.entries(s.draft.outputs ?? {})) {
    if (o.kind !== 'xsteer' || !diff(s.base.outputs?.[name], o).length) continue
    const err = xsError(o)
    if (err) { set({ applyError: { message: 'xsteer · ' + name + '. ' + err } }); return }
  }
  const patch = diff(s.base, s.draft)
  const files = Object.values(s.files)
  if (!patch.length && !files.length) return
  set({ applying: true, applyError: null })
  try {
    const r = await rpc.apply(s.state.rev, patch, files)
    forgetNodes()
    set({ applying: false, files: {}, flash: r.warn || 'Применено' })
    await load()
    setTimeout(() => set({ flash: null }), 3500)
  } catch (e) {
    const err = e instanceof RpcError ? e : new RpcError('error', String(e))
    const message = err.code === 'conflict'
      ? 'Настройки на роутере изменились, пока вы редактировали. Обновите страницу — ваши правки не применены.'
      : err.code === 'check' ? 'Steer не принял настройки — ничего не изменено.' : err.message
    set({ applying: false, applyError: { message, detail: err.detail } })
  }
}

export function setFlash(t: string) { set({ flash: t }); setTimeout(() => set({ flash: null }), 3000) }
