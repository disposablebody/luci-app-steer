import { useEffect, useState } from 'preact/hooks'
import { addFile, canWrite, edit, useStore } from '../store'
import { ago, arr, bytes, str } from '../model'
import { rpc, type Obj, errText } from '../rpc'
import { Block, Btn, Dot, Field, Group, Seg, askConfirm } from '../ui/kit'
import { rulesUsing } from '../route'
import { useJobPoll } from '../ui/tasks'

/* WARP как в Zapret Manager (LuCI): туннели AmneziaWG через netifd (suwarpN).
   Роутер сам получает ключи и разведывает точки входа; панель собирает из туннелей группу «warp-zm»,
   куда можно добавить и свой конфиг AmneziaWG. */
export const ZM_GROUP = 'warp-zm'
export const ZM_OWN = 'warp-zm-own'
const zmOut = (n: number) => `warp-zm${n}`
const ownConf = `awg/${ZM_OWN}.conf`

type Tunnel = { n: number; device: string; endpoint?: string; colo?: string; up?: boolean; handshake_age_s?: number | null; rx_bytes?: number; tx_bytes?: number }
export type ZmStatus = { keys?: number; tunnels?: Tunnel[]; job?: string | null; autofix?: { minutes: number; log: { at: number; text: string }[] } }

/* Выходы kind: interface на туннели и группа «warp-zm»: свой конфиг первым (pick order — он главнее), затем туннели WARP. */
export function zmOutputs(d: { outputs?: Record<string, Obj> }, devices: string[]) {
  d.outputs ??= {}
  for (const [n, o] of Object.entries(d.outputs)) if (/^warp-zm[1-3]$/.test(n) && str(o.kind) === 'interface' && !devices.includes(str(o.device))) delete d.outputs[n]
  for (const dev of devices) {
    const n = Number(dev.replace('suwarp', ''))
    d.outputs[zmOut(n)] = { kind: 'interface', device: dev }
  }
  const own = d.outputs[ZM_OWN] ? [ZM_OWN] : []
  const members = [...own, ...devices.map((dev) => zmOut(Number(dev.replace('suwarp', ''))))]
  if (!members.length) return
  const g = d.outputs[ZM_GROUP]
  d.outputs[ZM_GROUP] = g && str(g.kind) === 'group' ? { ...g, members } : { kind: 'group', pick: 'order', members }
}
/* Правила с выходов kind: warp (в steer 2.8 их нет) — на группу «warp-zm»; сами выходы warp убираются. */
export function zmTakeover(d: { outputs?: Record<string, Obj>; rules?: Obj[] }): number {
  const outs = d.outputs ?? {}
  const warps = Object.entries(outs).filter(([, o]) => str(o.kind) === 'warp').map(([n]) => n)
  if (!warps.length || !outs[ZM_GROUP]) return 0
  let moved = 0
  for (const r of d.rules ?? []) if (warps.includes(str(r.out))) { r.out = ZM_GROUP; moved++ }
  for (const [n, o] of Object.entries(outs)) {
    if (str(o.kind) !== 'group' || n === ZM_GROUP) continue
    const m = arr(o.members)
    if (m.some((x) => warps.includes(x))) o.members = [...new Set(m.map((x) => warps.includes(x) ? ZM_GROUP : x))]
  }
  for (const n of warps) delete outs[n]
  return moved
}

const shake = (s?: number | null) => s == null ? 'рукопожатия не было' : `рукопожатие ${ago(s)}`

export function WarpZm() {
  const st = useStore()
  const w = canWrite()
  const [s, setS] = useState<ZmStatus | null>(null)
  const [err, setErr] = useState('')
  const [count, setCount] = useState<'1' | '2' | '3'>('2')
  const [job, setJob] = useState<string | null>(null)
  const [log, setLog] = useState('')
  const [note, setNote] = useState('')
  const [own, setOwn] = useState('')
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    let stop = false
    rpc.warpZmStatus().then((r) => { if (stop) return; setS(r); setErr(''); if (r.job && !job) setJob(r.job) }, (e) => { if (!stop) setErr(errText(e)) })
    return () => { stop = true }
  }, [nonce])
  useJobPoll(job, 2000, (r) => {
    if (r.state === 'running') { setLog(r.log_tail ?? ''); return }
    setJob(null); setLog(''); setNonce((x) => x + 1)
    if (r.state === 'failed') setErr([r.message, r.detail].filter(Boolean).join(': ') || 'Не удалось поднять WARP.')
    else setNote('Туннели WARP готовы. Нажмите «Добавить в подключения», если группы ещё нет.')
  }, (e) => { setJob(null); setLog(''); setErr(errText(e)); setNonce((x) => x + 1) })

  const [sending, setSending] = useState(false)
  const run = async (cmd: 'up' | 'down' | 'forget', repick?: boolean) => {
    if (sending || job) return
    setErr(''); setNote('')
    if (cmd !== 'up' && !(await askConfirm(
      cmd === 'forget' ? 'Убрать туннели WARP и удалить их ключи с роутера?' : 'Убрать интерфейсы WARP? Ключи останутся, поднять можно снова.',
      { title: cmd === 'forget' ? 'Удалить ключи WARP?' : 'Убрать туннели WARP?', ok: cmd === 'forget' ? 'Удалить' : 'Убрать', danger: true },
    ))) return
    setSending(true)
    try { const r = await rpc.warpZm(cmd, Number(count), repick); if ('job' in r && r.job) setJob(r.job) } catch (e) { setErr(errText(e)) }
    setSending(false)
  }
  const setAutofix = async (v: string) => {
    if (sending) return
    setErr(''); setSending(true)
    try { await rpc.warpZmAutofix(Number(v) as 0 | 5 | 15 | 30); setNonce((x) => x + 1) } catch (e) { setErr(errText(e)) }
    setSending(false)
  }
  const tunnels = s?.tunnels ?? []
  const af = s?.autofix
  const outs = st.draft?.outputs ?? {}
  const devices = tunnels.filter((t) => t.up).map((t) => t.device)
  const inGroup = !!outs[ZM_GROUP]
  const groupOk = inGroup && devices.every((dev) => arr(outs[ZM_GROUP].members).includes(zmOut(Number(dev.replace('suwarp', '')))))
  const coreWarps = Object.entries(outs).filter(([, o]) => str(o.kind) === 'warp').map(([n]) => n)
  const coreRules = coreWarps.reduce((k, n) => k + rulesUsing(st.draft, n).length, 0)
  const ownOk = /\[Interface\]/i.test(own) && /\[Peer\]/i.test(own) && /PrivateKey/i.test(own)

  return (
    <Block title="WARP как в Zapret Manager" note="Без плагина ядра: туннели AmneziaWG с параметрами ZM, точки входа роутер подбирает сам">
      <p class="sr-small sr-sec" style={{ marginBottom: 12 }}>
        Роутер получает ключи WARP, поднимает интерфейсы <span class="sr-mono">suwarp1…3</span> (Jc 16, Jmin 40, Jmax 70, маска QUIC) и перебирает точки входа Cloudflare:
        рукопожатие, потери, HTTPS через туннель. Российские узлы не берёт, туннели разводит по разным городам. Логика — из Zapret Manager (StressOzz, Apache 2.0).
        Если API Cloudflare недоступен напрямую, роутер может получить ключи через внешний генератор (<span class="sr-mono">santa-atmo.ru</span>).
      </p>
      {tunnels.length > 0 && (
        <div class="sr-list" style={{ marginBottom: 12 }}>
          {tunnels.map((t) => (
            <div class="sr-row sr-warp-row" key={t.device}>
              <div class="sr-row-label">
                <div class="sr-warp-title">
                  <Dot tone={t.up && t.handshake_age_s != null && t.handshake_age_s < 180 ? 'ok' : 'bad'} label={t.up && t.handshake_age_s != null && t.handshake_age_s < 180 ? 'работает' : 'нет рукопожатия'} />
                  <b>WARP {t.n}</b>
                  <span class="sr-mono sr-small sr-muted">{t.device}</span>
                </div>
                <small>{t.endpoint || '—'}{t.colo ? ` · ${t.colo}` : ''}</small>
              </div>
              <div class="sr-warp-meta sr-small sr-muted">{shake(t.handshake_age_s)} · ↓{bytes(t.rx_bytes ?? 0)} ↑{bytes(t.tx_bytes ?? 0)}</div>
            </div>
          ))}
        </div>
      )}
      {job && <div class="sr-callout" style={{ marginBottom: 12 }}><b>Идёт подбор…</b> Разведка точек может занять несколько минут.<pre class="sr-mono sr-small" style={{ whiteSpace: 'pre-wrap', margin: '8px 0 0' }}>{log || 'Запуск'}</pre></div>}
      {err && <div class="sr-callout bad" style={{ marginBottom: 12 }}>{err}</div>}
      {note && <div class="sr-callout" style={{ marginBottom: 12 }}>{note}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <span class="sr-small sr-sec">Туннелей</span>
        <Seg value={count} disabled={!w || !!job || sending} options={[{ v: '1', label: '1' }, { v: '2', label: '2' }, { v: '3', label: '3' }]} onChange={setCount} />
        <Btn kind="primary" disabled={!w || !!job || sending} onClick={() => run('up')}>{tunnels.length ? 'Проверить и поднять' : 'Поднять WARP'}</Btn>
        {tunnels.length > 0 && <Btn disabled={!w || !!job || sending} onClick={() => run('up', true)}>Подобрать точки заново</Btn>}
        {tunnels.length > 0 && <Btn kind="ghost" disabled={!w || !!job || sending} onClick={() => run('down')}>Убрать</Btn>}
        {!tunnels.length && (s?.keys ?? 0) > 0 && <Btn kind="ghost" disabled={!w || !!job || sending} onClick={() => run('forget')}>Удалить ключи</Btn>}
      </div>
      {tunnels.length > 0 && af && (
        <div style={{ marginTop: 16, display: 'grid', gap: 8 }}>
          <Group label="Автопочинка" hint="Туннель молчит дольше интервала — роутер сам подбирает точки заново, до трёх попыток подряд. Как в Zapret Manager.">
            <Seg value={String(af.minutes)} disabled={!w || sending} onChange={(v) => void setAutofix(v)}
              options={[{ v: '0', label: 'Выкл' }, { v: '5', label: '5 мин' }, { v: '15', label: '15 мин' }, { v: '30', label: '30 мин' }]} />
          </Group>
          {af.log.length > 0 && <ul class="sr-small sr-muted" style={{ margin: 0, paddingLeft: 18 }}>
            {af.log.slice(-5).reverse().map((x) => <li key={x.at + x.text}>{ago(Date.now() / 1000 - x.at)}: {x.text}</li>)}
          </ul>}
        </div>
      )}
      {devices.length > 0 && (
        <div style={{ marginTop: 16, display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <Btn disabled={!w || groupOk} onClick={() => edit((d) => zmOutputs(d, devices))}>{groupOk ? 'Группа «warp-zm» в подключениях' : inGroup ? 'Обновить группу «warp-zm»' : 'Добавить в подключения'}</Btn>
            {inGroup && coreWarps.length > 0 && (
              <Btn disabled={!w} onClick={() => { void askConfirm(`Правила с «${coreWarps.join('», «')}» (${coreRules}) перейдут на «warp-zm», а прежний WARP ядра (в steer 2.8 его нет) будет убран из подключений. Продолжить?`, { title: 'Перевести правила на warp-zm?', ok: 'Перевести' }).then((ok) => { if (ok) edit((d) => { zmTakeover(d) }) }) }}>
                Перевести правила с WARP ядра
              </Btn>
            )}
          </div>
          {inGroup && <p class="sr-small sr-muted">Выберите «warp-zm» в правилах на вкладке «Правила и VPN» и нажмите «Сохранить и применить».</p>}
        </div>
      )}
      <div style={{ marginTop: 16 }}>
        <Field label={outs[ZM_OWN] ? 'Свой конфиг в группе «warp-zm» — заменить' : 'Свой конфиг AmneziaWG или WireGuard в группу «warp-zm»'} hint="Встанет первым в группе: пока он работает, трафик идёт через него, иначе — через WARP">
          <textarea rows={6} class="sr-mono" disabled={!w} value={own} placeholder={'[Interface]\nPrivateKey = …\nAddress = …\nJc = …\n\n[Peer]\nPublicKey = …\nEndpoint = …'} onInput={(e) => setOwn((e.target as HTMLTextAreaElement).value)} />
        </Field>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <Btn disabled={!w || !ownOk} onClick={() => {
            addFile({ path: ownConf, text: own.trim() + '\n' })
            edit((d) => { d.outputs ??= {}; d.outputs[ZM_OWN] = { kind: 'awg', conf: ownConf }; zmOutputs(d, devices) })
            setOwn(''); setNote('Свой конфиг добавлен в группу «warp-zm». Нажмите «Сохранить и применить».')
          }}>{outs[ZM_OWN] ? 'Заменить конфиг' : 'Добавить в группу'}</Btn>
        </div>
      </div>
    </Block>
  )
}
