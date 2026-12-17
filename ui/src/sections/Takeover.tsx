import { useEffect, useState } from 'preact/hooks'
import { rpc, RpcError, type TakeoverScan } from '../rpc'
import { load } from '../store'
import { Block, Btn } from '../ui/kit'
import { startTask } from '../ui/tasks'

/* Панель в режиме просмотра: что мешает записи и перехват управления у другого менеджера. */
export function Takeover({ block }: { block?: boolean }) {
  const [scan, setScan] = useState<TakeoverScan | null>(null)
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => { rpc.takeoverScan().then(setScan).catch(() => setScan(null)) }, [])
  if (!scan || !scan.items.length) return null
  const foreign = scan.items.some((i) => i.fix && i.id !== 'perms')
  const go = async () => {
    setBusy(true)
    const t = startTask('Перехват управления steer', 'Сохраняю резервную копию…')
    try {
      const r = await rpc.takeoverApply()
      for (const line of r.log) t.step(line)
      t.done('Панель управляет steer')
      await load()
    } catch (e) {
      const err = e instanceof RpcError ? e : null
      t.fail(e instanceof Error ? e.message : String(e), err?.detail)
      rpc.takeoverScan().then(setScan).catch(() => {})
    }
    setBusy(false); setSure(false)
  }
  const body = (
    <div class="sr-takeover">
      <ul>{scan.items.map((i) => <li key={i.id} class={i.fix ? '' : 'sr-muted'}>{i.text}</li>)}</ul>
      {scan.can && (!sure
        ? <Btn kind="primary" sm disabled={busy} onClick={() => setSure(true)}>Перехватить управление</Btn>
        : <div class="sr-takeover-confirm">
            <span>{foreign ? 'Другой менеджер перестанет управлять steer. Его настройки сохранятся в /etc/steer-ui.' : 'Перед изменением панель сохранит копию в /etc/steer-ui.'}</span>
            <Btn kind="danger" sm disabled={busy} onClick={() => void go()}>{busy ? 'Перехватываю…' : 'Да, перехватить'}</Btn>
            <Btn sm disabled={busy} onClick={() => setSure(false)}>Отмена</Btn>
          </div>)}
    </div>
  )
  return block ? <Block title="Управление steer">{body}</Block> : body
}
