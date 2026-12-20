import { useEffect, useRef, useState } from 'preact/hooks'
import { rpc } from '../rpc'
import { Icon } from '../icons'
import { Spin } from './kit'

/* Окно хода задания: любое действие из нескольких шагов (установка, обновление, тест, перенос)
 * показывает шаги и вывод в плавающем окне. При успехе окно закрывается само, при ошибке
 * остаётся открытым с текстом ошибки и выводом — человек видит, что происходит и где сломалось. */

type StepState = 'run' | 'ok' | 'fail'
export type TaskStep = { text: string; state: StepState }
export type Task = { id: number; title: string; steps: TaskStep[]; output: string; state: StepState; error?: string; leaving?: boolean }
export type TaskHandle = {
  /** Новый шаг; предыдущий отмечается выполненным. Тот же текст подряд не дублируется. */
  step: (text: string) => void
  /** Вывод команды целиком (последние строки журнала задания). */
  output: (text: string) => void
  done: (text?: string) => void
  fail: (text: string, output?: string) => void
}

const OK_HIDE_MS = 1600
const LEAVE_MS = 120
const MAX_OUTPUT = 4000
let tasks: Task[] = []
let nextId = 1
const subs = new Set<() => void>()
const emit = () => { for (const f of subs) f() }
const patch = (id: number, f: (t: Task) => Task) => { tasks = tasks.map((t) => t.id === id ? f(t) : t); emit() }
const close = (id: number) => {
  patch(id, (t) => ({ ...t, leaving: true }))
  window.setTimeout(() => { tasks = tasks.filter((t) => t.id !== id); emit() }, LEAVE_MS)
}
const settle = (steps: TaskStep[], state: StepState) => steps.map((s, i) => i === steps.length - 1 && s.state === 'run' ? { ...s, state } : s)

export function startTask(title: string, first?: string): TaskHandle {
  const id = nextId++
  tasks = [...tasks, { id, title, steps: first ? [{ text: first, state: 'run' }] : [], output: '', state: 'run' }]
  emit()
  let finished = false
  return {
    step: (text) => {
      const t = text.trim()
      if (finished || !t) return
      patch(id, (k) => k.steps[k.steps.length - 1]?.text === t ? k : { ...k, steps: [...settle(k.steps, 'ok'), { text: t, state: 'run' }] })
    },
    output: (text) => { if (!finished) patch(id, (k) => ({ ...k, output: text.slice(-MAX_OUTPUT) })) },
    done: (text) => {
      if (finished) return
      finished = true
      patch(id, (k) => ({ ...k, state: 'ok', steps: text ? [...settle(k.steps, 'ok'), { text, state: 'ok' }] : settle(k.steps, 'ok') }))
      window.setTimeout(() => close(id), OK_HIDE_MS)
    },
    fail: (text, output) => {
      if (finished) return
      finished = true
      patch(id, (k) => ({ ...k, state: 'fail', error: text, output: output ? output.slice(-MAX_OUTPUT) : k.output, steps: settle(k.steps, 'fail') }))
    },
  }
}

/** Задание с опросом: шаг — последняя непустая строка журнала, вывод — журнал целиком. */
export function feed(h: TaskHandle, log?: string, message?: string) {
  const lines = (log ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
  if (lines.length) h.output(lines.join('\n'))
  const last = message?.trim() || lines[lines.length - 1]
  if (last) h.step(last.replace(/^(==>|!!)\s*/, ''))
}

export function tasksForTest() { return tasks }

function Mark({ state }: { state: StepState }) {
  if (state === 'run') return <Spin size={12} decorative />
  return <Icon name={state === 'ok' ? 'check' : 'x'} size={14} />
}

function TaskCard({ t }: { t: Task }) {
  const [open, setOpen] = useState(false)
  const showOut = !!t.output && (open || t.state === 'fail')
  return (
    <section class={`sr-task is-${t.state}${t.leaving ? ' is-leaving' : ''}`} role={t.state === 'fail' ? 'alert' : 'status'} aria-live="polite">
      <div class="sr-task-head">
        <span class={`sr-task-mark is-${t.state}`}><Mark state={t.state} /></span>
        <b>{t.title}</b>
        {t.state !== 'run' && <button type="button" class="sr-task-x" aria-label="Закрыть" onClick={() => close(t.id)}><Icon name="x" size={16} /></button>}
      </div>
      {t.steps.length > 0 && <ol class="sr-task-steps">
        {t.steps.map((s, i) => <li key={i} class={`is-${s.state}`}><span class="sr-task-dot"><Mark state={s.state} /></span><span>{s.text}</span></li>)}
      </ol>}
      {t.error && <p class="sr-task-err">{t.error}</p>}
      {t.output && t.state !== 'fail' && <button type="button" class="sr-task-more" onClick={() => setOpen(!open)}>{open ? 'Скрыть вывод' : 'Показать вывод'}</button>}
      {showOut && <pre class="sr-task-out sr-mono">{t.output}</pre>}
    </section>
  )
}

export function TaskDock() {
  const [, tick] = useState(0)
  useEffect(() => { const f = () => tick((n) => n + 1); subs.add(f); return () => { subs.delete(f) } }, [])
  if (!tasks.length) return null
  return <div class="sr-tasks">{tasks.map((t) => <TaskCard key={t.id} t={t} />)}</div>
}

/** Одно окно на одно задание бэкенда: опрос после перезагрузки компонента находит то же окно. */
const byJob = new Map<string, TaskHandle>()
export function taskFor(job: string, title: string, first?: string): TaskHandle {
  let h = byJob.get(job)
  if (!h) {
    const inner = startTask(title, first)
    const drop = () => { byJob.delete(job) }
    h = { ...inner, done: (t) => { drop(); inner.done(t) }, fail: (t, o) => { drop(); inner.fail(t, o) } }
    byJob.set(job, h)
  }
  return h
}
/** Ответ pluginJob → окно: идёт — шаг и вывод, провал — ошибка с выводом, готово — закрыть. */
export function jobTick(h: TaskHandle, r: { state: string; message?: string; detail?: string; log_tail?: string }, okText?: string) {
  if (r.state === 'running') { feed(h, r.log_tail, r.message); return }
  if (r.state === 'failed') { h.fail([r.message, r.detail].filter(Boolean).join(': ') || 'Не получилось.', r.log_tail); return }
  feed(h, r.log_tail); h.done(okText)
}
export const taskOpen = (job: string) => byJob.has(job)

type JobReply = Awaited<ReturnType<typeof rpc.pluginJob>>
/** Опрос задания роутера, пока оно идёт. on(r) получает каждый ответ; следующий запрос — через ms после
 *  ответа со state 'running'. fail(e) — обрыв связи. Уход со страницы останавливает опрос. */
export function useJobPoll(job: string | null | undefined, ms: number, on: (r: JobReply) => void | Promise<void>, fail: (e: unknown) => void) {
  const cb = useRef({ on, fail })
  cb.current = { on, fail }
  useEffect(() => {
    if (!job) return
    let live = true, timer = 0
    const poll = async () => {
      try {
        const r = await rpc.pluginJob(job)
        if (!live) return
        await cb.current.on(r)
        if (live && r.state === 'running') timer = window.setTimeout(poll, ms)
      } catch (e) { if (live) cb.current.fail(e) }
    }
    void poll()
    return () => { live = false; clearTimeout(timer) }
  }, [job])
}
