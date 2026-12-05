import type { ComponentChildren, JSX } from 'preact'
import { useEffect } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { Icon } from '../icons'
import { LOGOS } from '../logos'
import type { Tone } from '../model'

export function Page({ title, sub, actions, children }: { title: ComponentChildren; sub?: ComponentChildren; actions?: ComponentChildren; children: ComponentChildren }) {
  return (
    <>
      <div class="sr-page-head">
        <div><h1 class="sr-page-title">{title}</h1>{sub && <p class="sr-page-sub">{sub}</p>}</div>
        {actions && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{actions}</div>}
      </div>
      {children}
    </>
  )
}

export function Block({ title, count, note, actions, children, class: cls = '' }: { title?: ComponentChildren; count?: number; note?: ComponentChildren; actions?: ComponentChildren; children: ComponentChildren; class?: string }) {
  return (
    <section class={`sr-block an-glass ${cls}`}>
      {(title || actions) && (
        <div class="sr-block-head">
          <div>
            {title && <h2 class="sr-block-title">{title}{count !== undefined && <span class="sr-count">{count}</span>}</h2>}
            {note && <p class="sr-block-note" style={{ marginTop: 3 }}>{note}</p>}
          </div>
          {actions && <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>{actions}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" class="sr-switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={(e) => { e.stopPropagation(); onChange(!on) }} />
}

export function Seg<T extends string>({ value, options, onChange, full, disabled }: { value: T; options: { v: T; label: ComponentChildren }[]; onChange: (v: T) => void; full?: boolean; disabled?: boolean }) {
  return (
    <div class={`sr-seg${full ? ' full' : ''}`} role="group">
      {options.map((o) => <button type="button" key={o.v} aria-pressed={o.v === value} disabled={disabled} onClick={() => onChange(o.v)}>{o.label}</button>)}
    </div>
  )
}

export const Dot = ({ tone }: { tone: Tone }) => <span class={`sr-dot ${tone === 'idle' ? '' : tone}`} />
export const State = ({ tone, text }: { tone: Tone; text: string }) => <span class={`sr-state ${tone === 'idle' ? 'sr-muted' : tone}`}><Dot tone={tone} />{text}</span>

export function SvcIco({ color, mark, sm }: { color: string; mark: string; sm?: boolean }) {
  const d = LOGOS[mark]
  // Цвет только у настоящего логотипа сервиса; буквенная заглушка нейтральная, чтобы цвет что-то значил.
  return <span class={`sr-ico${sm ? ' sm' : ''}${d ? ' logo' : ' mono'}`} style={d ? { background: color } : undefined} aria-hidden="true">
    {d ? <svg viewBox="0 0 24 24"><path d={d} fill="currentColor" /></svg> : mark}
  </span>
}

export function Btn({ children, kind, sm, icon, ...rest }: { kind?: 'primary' | 'danger' | 'ghost'; sm?: boolean; icon?: string } & JSX.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" class={`sr-btn${kind ? ' ' + kind : ''}${sm ? ' sm' : ''}`} {...rest}>{icon && <Icon name={icon} size={16} />}{children}</button>
}
export function IconBtn({ icon, label, ...rest }: { icon: string; label: string } & JSX.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" class="sr-icon-btn" aria-label={label} title={label} {...rest}><Icon name={icon} size={16} /></button>
}

export function Field({ label, hint, children }: { label: ComponentChildren; hint?: ComponentChildren; children: ComponentChildren }) {
  return <label class="sr-field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
}
/** Подпись к группе элементов (сегменты, несколько кнопок): не <label>, у неё нет одного поля. */
export function Group({ label, hint, children }: { label: ComponentChildren; hint?: ComponentChildren; children: ComponentChildren }) {
  return <div class="sr-field" role="group" aria-label={typeof label === 'string' ? label : undefined}><span>{label}</span>{children}{hint && <small>{hint}</small>}</div>
}
/** Пометка «beta» у ещё обкатываемого (ReCheck). */
export const Beta = () => <span class="sr-beta">beta</span>

export function Row({ label, hint, children }: { label: ComponentChildren; hint?: ComponentChildren; children: ComponentChildren }) {
  return <div class="sr-row"><div class="sr-row-label">{label}{hint && <small>{hint}</small>}</div><div>{children}</div></div>
}

export function Modal({ title, onClose, children, wide }: { title: ComponentChildren; onClose: () => void; children: ComponentChildren; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [onClose])
  const root = document.querySelector('.sr') as HTMLElement | null
  const node = (
    <div class="sr-modal-wrap" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div class="sr-modal" role="dialog" aria-modal="true" style={wide ? { width: 'min(860px, 100%)' } : undefined}>
        <div class="sr-modal-head"><span>{title}</span><button type="button" class="sr-icon-btn" aria-label="Закрыть" onClick={onClose}><Icon name="x" size={16} /></button></div>
        {children}
      </div>
    </div>
  )
  /* Портал в корень панели (а не в body): там живут токены темы и изоляция стилей. position: fixed
   * у окна — от окна браузера, потому что у предков нет transform/backdrop-filter. */
  return root ? createPortal(node, root) : node
}

export const Spin = () => <span class="sr-spin" aria-label="Загрузка" />
export const Empty = ({ children }: { children: ComponentChildren }) => <div class="sr-empty">{children}</div>
