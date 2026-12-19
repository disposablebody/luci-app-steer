import { ResetClean, Takeover } from './sections/Takeover'
import type { ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { Icon } from './icons'
import { apply, canWrite, changes, discard, load, openPanel, setFlash, setNavigator, startLive, useStore } from './store'
import { isRemote, rpc } from './rpc'
import { Beta, Btn, Spin, useLeave } from './ui/kit'
import { TaskDock } from './ui/tasks'
import { Updates } from './ui/Updates'
import { Logo } from './ui/Logo'
import pkg from '../package.json'
import { str } from './model'
import { getPwa, type Pwa } from './shell'
import Rules, { type RulesView } from './sections/Rules'
import Dns from './sections/Dns'
import Devices from './sections/Devices'
import Recheck, { useRecheck } from './sections/Recheck'
import Telegram from './sections/Telegram'
import { CoreInstall } from './ui/CoreInstall'
import Warp from './sections/Warp'
import Settings from './sections/Settings'
import Remote from './sections/Remote'
import ZmMigrate from './sections/ZmMigrate'
import Zapret2 from './sections/Zapret2'

export type SectionId = 'rules' | 'devices' | 'dns' | 'zapret2' | 'recheck' | 'telegram' | 'warp' | 'remote' | 'settings'
const SECTIONS: { id: SectionId; label: string; short: string; icon: string }[] = [
  { id: 'rules', label: 'Правила и VPN', short: 'Правила', icon: 'rules' },
  { id: 'devices', label: 'Устройства', short: 'Устройства', icon: 'devices' },
  { id: 'dns', label: 'DNS', short: 'DNS', icon: 'dns' },
  { id: 'zapret2', label: 'Zapret2', short: 'Zapret2', icon: 'zapret' },
  { id: 'recheck', label: 'ReCheck', short: 'ReCheck', icon: 'recheck' },
  { id: 'telegram', label: 'Telegram', short: 'Telegram', icon: 'telegram' },
  { id: 'warp', label: 'WARP', short: 'WARP', icon: 'warp' },
  { id: 'remote', label: 'Удалённый доступ', short: 'Снаружи', icon: 'remote' },
  { id: 'settings', label: 'Настройки', short: 'Настройки', icon: 'settings' },
]

const READONLY: Record<string, string> = {
  readonly_splify2: 'Установлен splify2 — он управляет steer. Здесь только просмотр, чтобы две панели не переписывали настройки друг друга.',
  readonly_unverified: 'Не удалось точно проверить, что splify2 не установлен. Пока только просмотр.',
  no_core: 'Ядро steer не найдено или слишком старое: нужен steer 2.3.1 или новее.',
  no_source: 'Настройки лежат не в /etc/steer/spec.yaml — панель их не правит.',
}

export default function App() {
  // Версия установленного пакета с номером сборки (0.1.0-r30): package.json знает только 0.1.0.
  const [checking, setChecking] = useState(false)
  const [uiVer, setUiVer] = useState<string | undefined>()
  useEffect(() => { rpc.updateStatus().then((u) => setUiVer(u.ui?.version ?? undefined), () => {}) }, [])
  const st = useStore()
  const [section, setSection] = useState<SectionId>(() => (sessionStorage.getItem('steer-ui:section') as SectionId) || 'rules')
  const [again, setAgain] = useState(0)
  useEffect(() => { void openPanel(); return startLive() }, [])
  useEffect(() => { sessionStorage.setItem('steer-ui:section', section) }, [section])
  const [view, setView] = useState<RulesView>({ page: 'board' })
  const open = (v: RulesView) => { setView(v); setSection('rules') }
  const pwa = getPwa()
  const [drawer, setDrawer] = useState(false)
  useEffect(() => {
    if (!drawer) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setDrawer(false) }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [drawer])
  const go = (id: SectionId) => { setDrawer(false); setView({ page: 'board' }); if (id === section) setAgain((n) => n + 1); else setSection(id) }
  useEffect(() => { setNavigator((id) => { setDrawer(false); setView({ page: 'board' }); setSection(id as SectionId) }); return () => setNavigator(null) }, [])

  const rc = useRecheck(section === 'recheck')
  const outs = st.draft?.outputs ?? {}
  const rulesN = st.draft?.rules?.length ?? 0
  const warpN = Object.values(outs).filter((o) => str(o.kind) === 'warp').length
  const fail = st.live?.diag.fail ?? 0
  const counts: Partial<Record<SectionId, { text: string; alarm?: boolean; title?: string }>> = {
    recheck: !rc.error && (rc.status?.mode === 'plugin' ? Object.values(rc.status.outputs).some(o => o.up === false) : rc.status?.enabled && !rc.status.running) ? { text: '', alarm: true, title: 'ReCheck не работает' } : undefined,
    rules: rulesN ? { text: String(rulesN) } : undefined,
    warp: warpN ? { text: String(warpN) } : undefined,
    settings: fail ? { text: String(fail), alarm: true, title: `Диагностика: проблем — ${fail}. Подробности в «Настройках»` } : undefined,
  }
  const n = changes()
  const core = st.state?.core
  const noCore = st.state?.mode === 'no_core' && !core?.version

  return (
    <div class={`sr-root an-backdrop${pwa ? ' sr-pwa' : ''}`}>
      {pwa && (
        <header class="sr-appbar">
          <button type="button" class="sr-icon-btn sr-appbar-menu" aria-label="Разделы" aria-expanded={drawer} onClick={() => setDrawer(true)}><Icon name="list" size={20} /></button>
          <div class="sr-appbar-title"><Logo size={28} />SteerUI</div>
          <span class={`sr-dot ${noCore || (core && !core.running) ? 'bad' : core ? 'ok' : ''}`} title={noCore ? 'steer не установлен' : core ? (core.running ? 'ядро работает' : 'ядро остановлено') : 'ядро: проверяю'} />
        </header>
      )}
      {pwa && drawer && <Scrim onClose={() => setDrawer(false)} />}
      <aside class={`sr-rail an-glass-chrome${pwa && drawer ? ' is-open' : ''}`} aria-hidden={pwa && !drawer ? true : undefined} inert={pwa && !drawer ? true : undefined}>
        <div class="sr-brand">
          <span class={`sr-logo-hit${checking ? ' is-checking' : ''}`} onClick={(e) => {
            if (e.detail !== 3) return
            setChecking(true); window.setTimeout(() => setChecking(false), 900)
            window.dispatchEvent(new Event('steer:check-updates'))
          }}><Logo size={34} /></span>
          <div><div class="sr-brand-name">SteerUI</div><div class="sr-brand-ver">{uiVer ?? pkg.version}{core?.version ? ` · steer ${core.version}` : ''}</div></div>
        </div>
        <nav class="sr-nav" aria-label="Разделы">
          {SECTIONS.filter((s) => s.id !== 'remote' || !isRemote()).map((s) => (
            <button type="button" key={s.id} class="sr-nav-item" aria-current={section === s.id ? 'page' : undefined} onClick={() => go(s.id)}>
              <Icon name={s.icon} />{s.label}{s.id === 'recheck' && <Beta />}
              {counts[s.id] && (counts[s.id]!.alarm
                ? <span class="sr-nav-alarm" title={counts[s.id]!.title} aria-label={counts[s.id]!.title} />
                : <span class="sr-nav-count">{counts[s.id]!.text}</span>)}
            </button>
          ))}
        </nav>
        <div class="sr-rail-foot">
          {!pwa && <Updates />}
          <div class="sr-links">
            <a class="sr-nav-item" href="https://t.me/ssplify" target="_blank" rel="noopener noreferrer"><Icon name="chat" size={18} />Чат в Telegram</a>
            <a class="sr-nav-item" href="https://pay.cloudtips.ru/p/fb925110" target="_blank" rel="noopener noreferrer"><Icon name="heart" size={18} />Поддержать проект</a>
            {pwa && <button type="button" class="sr-nav-item" onClick={() => { setDrawer(false); window.dispatchEvent(new Event('steer:check-updates')) }}><Icon name="refresh" size={18} />Проверить обновления</button>}
            {pwa?.push && <PushToggle push={pwa.push} />}
            {pwa?.home && <a class="sr-nav-item" href={pwa.home}><Icon name="arrow" size={18} />Я дома — открыть панель роутера</a>}
            {pwa && <button type="button" class="sr-nav-item" onClick={pwa.logout}><Icon name="power" size={18} />Выйти</button>}
          </div>
          {/* Версия ядра уже в шапке рядом с логотипом. Здесь только лампа состояния. */}
          <div class="sr-core">
            <span class={`sr-dot ${noCore || (core && !core.running) ? 'bad' : core ? 'ok' : ''}`} />
            <span>{noCore ? 'steer не установлен' : core ? (core.running ? 'ядро работает' : 'ядро остановлено') : 'ядро: проверяю'}</span>
          </div>
        </div>
      </aside>

      <main class="sr-main">
        {!pwa && <MobileHint />}
        {pwa && <div class="sr-pwa-updates"><Updates /></div>}
        {st.state && st.state.mode !== 'write' && st.state.mode !== 'migrate_zm' && !noCore && (
          <div class="sr-callout" style={{ marginBottom: 16 }}>
            <b>Только просмотр.</b> {READONLY[st.state.mode] ?? ''} {st.state.reasons.join(' ')}
            <Takeover />
            <details class="sr-details"><summary>Не получается? Начать с чистой конфигурации</summary><ResetClean /></details>
          </div>
        )}
        {st.loading ? <div class="sr-empty"><Spin /></div>
          : st.loadError ? (
            <div class="sr-callout bad">Не удалось прочитать состояние steer: {st.loadError} <Btn sm onClick={() => void load()}>Повторить</Btn>
              <details class="sr-details"><summary>Не получается? Начать с чистой конфигурации</summary><ResetClean /></details></div>
          ) : noCore ? <CoreInstall /> : st.state?.mode === 'migrate_zm' ? <ZmMigrate /> : (
            <div class="sr-view" key={`${section}:${again}`}>
              {section === 'rules' && <Rules view={view} setView={setView} />}
              {section === 'devices' && <Devices />}
              {section === 'dns' && <Dns />}
              {section === 'zapret2' && <Zapret2 />}
              {section === 'recheck' && <Recheck data={rc} open={open} />}
              {section === 'telegram' && <Telegram />}
              {section === 'warp' && <Warp />}
              {section === 'remote' && <Remote />}
              {section === 'settings' && <Settings version={uiVer} onRemote={isRemote() ? undefined : () => go('remote')} />}
            </div>
          )}
      </main>

      {!pwa && <nav class="sr-tabbar" aria-label="Разделы">
        {/* Удалённый доступ — раздел для настройки раз в жизни, в нижнюю панель не помещается. */}
        {SECTIONS.filter((s) => s.id !== 'remote').map((s) => (
          <button type="button" key={s.id} aria-label={s.label} aria-current={section === s.id ? 'page' : undefined} onClick={() => go(s.id)}>
            <Icon name={s.icon} size={s.id === 'recheck' ? 18 : 20} /><span>{s.short}</span>
          </button>
        ))}
      </nav>}

      <TaskDock />
      {(((n > 0 || st.applying || st.applyError) && canWrite()) || (st.flash && !n)) && (
        <ChangesBar>
          {st.flash && !n ? <span class="sr-changes-text" role={st.flashTone === 'bad' ? 'alert' : 'status'}><Icon name={st.flashTone === 'ok' || !st.flashTone ? 'check' : 'info'} size={16} style={{ verticalAlign: '-3px', color: st.flashTone === 'bad' ? 'var(--an-danger)' : st.flashTone === 'warn' ? 'var(--an-warn)' : 'var(--an-success)' }} /> {st.flash}</span> : (
            <>
              <div>
                <div class="sr-changes-text">{st.applying ? 'Применяю…' : `Изменено: ${n}`}</div>
                {st.applyError && <div class="sr-changes-err">{st.applyError.message}{st.applyError.detail ? `\n${st.applyError.detail}` : ''}</div>}
              </div>
              <Btn kind="ghost" disabled={st.applying} onClick={discard}>Отменить</Btn>
              <Btn kind="primary" disabled={st.applying || !n} onClick={() => void apply()}>{st.applying ? <Spin /> : null}Сохранить и применить</Btn>
            </>
          )}
        </ChangesBar>
      )}
    </div>
  )
}

/** Плашка изменений: выезжает из-под нижнего края и уезжает туда же (useLeave). */
function ChangesBar({ children }: { children: ComponentChildren }) {
  const ref = useLeave<HTMLDivElement>()
  return <div class="sr-changes" role="status" ref={ref}>{children}</div>
}

/** На телефоне в LuCI: предложение поставить панель приложением (steerui.lan/mobile). Скрывается навсегда. */
function MobileHint() {
  const KEY = 'steer-ui:mobile-hint'
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(KEY) === '1' } catch { return true } })
  const [narrow, setNarrow] = useState(() => window.matchMedia?.('(max-width: 900px) and (pointer: coarse)').matches ?? false)
  useEffect(() => {
    const m = window.matchMedia?.('(max-width: 900px) and (pointer: coarse)')
    if (!m) return
    const f = () => setNarrow(m.matches); m.addEventListener?.('change', f); return () => m.removeEventListener?.('change', f)
  }, [])
  if (hidden || !narrow) return null
  const hide = () => { setHidden(true); try { localStorage.setItem(KEY, '1') } catch { /* приватный режим */ } }
  const here = `${location.protocol}//${location.host}/mobile/`
  return (
    <div class="sr-callout info sr-mobile-hint">
      <div>
        <b>SteerUI на телефоне</b>
        <div>Добавьте панель на экран «Домой»: откроется отдельным приложением с боковым меню. Инструкция — по ссылке <a href="http://steerui.lan/mobile/">steerui.lan/mobile</a>{location.host !== 'steerui.lan' && <> или <a href={here}>{location.host}/mobile</a></>}.</div>
      </div>
      <div class="sr-mobile-hint-actions">
        <a class="sr-btn sm" href={here}>Открыть</a>
        <button type="button" class="sr-icon-btn" aria-label="Скрыть" onClick={hide}><Icon name="x" size={16} /></button>
      </div>
    </div>
  )
}

function Scrim({ onClose }: { onClose: () => void }) {
  const ref = useLeave<HTMLDivElement>()
  return <div class="sr-drawer-scrim" ref={ref} onClick={onClose} />
}

/** Уведомления о сбоях и обновлениях на этот телефон: включатель в меню приложения удалённого доступа. */
function PushToggle({ push }: { push: NonNullable<Pwa['push']> }) {
  const [on, setOn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { push.on().then(setOn, () => setOn(false)) }, [])
  if (on === null) return null
  const flip = async () => {
    setBusy(true)
    try { setOn(await push.toggle(!on)) } catch (e) { setFlash(e instanceof Error ? e.message : String(e), 'bad') }
    setBusy(false)
  }
  return <button type="button" class="sr-nav-item" disabled={busy} aria-pressed={on} onClick={() => void flip()}>
    <Icon name="info" size={18} />{on ? 'Уведомления включены' : 'Включить уведомления'}
  </button>
}
