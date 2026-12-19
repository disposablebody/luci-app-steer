import { useEffect, useState } from 'preact/hooks'
import { rpc, type AwgStatus } from '../rpc'
import { canWrite, load } from '../store'
import { Btn } from './kit'
import { jobTick, startTask, taskFor } from './tasks'

// Core kind awg covers WG configuration files; warp is supplied by warpbox → awg.
export const needsAwg = (kind: unknown) => ['awg', 'wg', 'warp', 'warpbox'].some(k => k === kind)
const project = 'https://github.com/Slava-Shchipunov/awg-openwrt'
const message = (e: unknown) => e instanceof Error ? e.message : String(e)

export function useAwg() {
  const [status, setStatus] = useState<AwgStatus | null>(null)
  const [access, setAccess] = useState(false)
  const [job, setJob] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let live = true
    rpc.awgStatus().then(s => { if (live) { setStatus(s); setJob(s.job ?? null) } }, e => { if (live) setError(message(e)) })
    rpc.awgAccess().then(r => { if (live) setAccess(r.access === true) }, () => {})
    return () => { live = false }
  }, [retry])
  useEffect(() => {
    if (!job) return
    let live = true, timer = 0
    const poll = async () => {
      try {
        const r = await rpc.pluginJob(job)
        if (!live) return
        jobTick(taskFor(job, 'Установка AmneziaWG'), r, 'Модуль AmneziaWG загружен')
        if (r.state === 'running') {
          setProgress(r.log_tail || 'Установка…'); timer = window.setTimeout(poll, 1200); return
        }
        if (r.state === 'failed') { setError(r.message || 'Не удалось установить AmneziaWG.'); setProgress('') }
        else setProgress(r.log_tail || 'Модуль AmneziaWG загружен.')
        const s = await rpc.awgStatus()
        if (live) { setStatus(s); if (s.loaded && !status?.loaded) void load(true) }
      } catch (e) { if (live) { taskFor(job, 'Установка AmneziaWG').fail(message(e)); setError(message(e)); setProgress('') } }
      if (live) setJob(null)
    }
    void poll()
    return () => { live = false; clearTimeout(timer) }
  }, [job])
  const canInstall = !!status && status.available !== false && canWrite() && access && !starting && !job
  async function ensure() {
    if (status?.loaded) return true
    if (!canInstall) return false
    setStarting(true); setError(''); setProgress('Подготовка установки…')
    try {
      const r = await rpc.awgInstall()
      if ('job' in r) { taskFor(r.job, 'Установка AmneziaWG', 'Подготовка установки…'); setJob(r.job) }
      else { setStatus(await rpc.awgStatus()); setProgress('Модуль AmneziaWG уже загружен.') }
      return true
    } catch (e) { startTask('Установка AmneziaWG').fail(message(e)); setError(message(e)); setProgress(''); return false }
    finally { setStarting(false) }
  }
  return { status, error, progress, canInstall, ensure, refresh: () => { setError(''); setRetry(n => n + 1) } }
}

export function AwgNotice({ awg, kernelOnly }: { awg: ReturnType<typeof useAwg>; kernelOnly?: boolean }) {
  const { status, error, progress } = awg
  if ((!status || status.loaded) && !error && !progress) return null
  return <div class={`sr-callout${error ? ' bad' : ''}`} role="status" style={{ marginBottom: 12 }}>
    {status && !status.loaded && <>
      <p><b>{status.installed?.kmod ? 'Пакет AmneziaWG установлен, но модуль ядра не загружен — так бывает после перезагрузки роутера.'
        : kernelOnly ? 'Для режима off нужен модуль AmneziaWG. Для обычного профиля подходит и WireGuard.'
        : 'Модуль AmneziaWG не загружен. Он нужен только WARP с транспортом AWG: подключения AmneziaWG на Steer 2.7 работают без него.'}</b></p>
      {status.available !== false && <Btn disabled={!awg.canInstall} onClick={() => void awg.ensure()}>{status.installed?.kmod ? 'Загрузить модуль' : 'Установить AmneziaWG'}</Btn>}
      <p class="sr-small">Пакеты сборки <a href={project} target="_blank" rel="noopener noreferrer">Slava-Shchipunov/awg-openwrt</a> с GitHub под вашу прошивку ({status.board.version ?? 'версия неизвестна'}, {status.board.target ?? 'плата неизвестна'}). Они не подписаны OpenWrt.</p>
      {status.reason && <p>{status.reason}</p>}
    </>}
    {progress && <p>{progress}</p>}{error && <p>{error} <Btn sm onClick={awg.refresh}>Обновить статус</Btn></p>}
  </div>
}
export function AwgNeed({ kernelOnly }: { kernelOnly?: boolean }) { return <AwgNotice awg={useAwg()} kernelOnly={kernelOnly} /> }
