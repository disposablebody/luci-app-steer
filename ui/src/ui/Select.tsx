import { toChildArray, type ComponentChildren, type JSX, type VNode } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { Icon } from '../icons'

/* Список в стиле Andromeda вместо нативного <select>: у нативного выпадашку рисует ОС (светлая в тёмной
 * теме, без токенов DS). API совпадает с <select>: дети — <option value>, onChange получает событие
 * с target.value — поэтому в разметке достаточно заменить тег. */
type Opt = { value: string; label: ComponentChildren; disabled?: boolean }

function collect(children: ComponentChildren, out: Opt[] = []): Opt[] {
  for (const c of toChildArray(children)) {
    if (typeof c !== 'object' || !c) continue
    const v = c as VNode<{ value?: unknown; children?: ComponentChildren; disabled?: boolean }>
    if (v.type === 'option') out.push({ value: String(v.props.value ?? ''), label: v.props.children, disabled: v.props.disabled })
    else if (v.props?.children) collect(v.props.children, out)
  }
  return out
}

type Props = {
  value?: string; disabled?: boolean; children: ComponentChildren; class?: string; style?: JSX.CSSProperties; title?: string
  /** Подпись для экранного диктора: читается вместе с выбранным значением. */
  'aria-label'?: string
  onChange?: (e: { target: { value: string }; currentTarget: { value: string } }) => void
}

let selSeq = 0
export function Select({ value = '', disabled, children, class: cls = '', style, title, onChange, 'aria-label': label }: Props) {
  const [sid] = useState(() => `sr-sel-${++selSeq}`)
  const opts = collect(children)
  const cur = opts.find((o) => o.value === value) ?? opts[0]
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean; max: number } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)

  const place = () => {
    const r = btn.current?.getBoundingClientRect(); if (!r) return
    const below = window.innerHeight - r.bottom - 8, above = r.top - 8
    const up = below < 220 && above > below
    setPos({ left: r.left, top: up ? r.top - 4 : r.bottom + 4, width: Math.max(r.width, 180), up, max: Math.min(320, up ? above : below) })
  }
  const show = () => { if (disabled) return; place(); setHi(Math.max(0, opts.indexOf(cur))); setOpen(true) }
  const pick = (o: Opt) => { if (o.disabled) return; setOpen(false); btn.current?.focus(); if (o.value !== value) onChange?.({ target: { value: o.value }, currentTarget: { value: o.value } }) }

  useEffect(() => {
    if (!open) return
    const close = (e: Event) => { if (!list.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false) }
    const repos = (e: Event) => { if (!list.current?.contains(e.target as Node)) place() }
    document.addEventListener('pointerdown', close, true)
    window.addEventListener('scroll', repos, true); window.addEventListener('resize', repos)
    return () => { document.removeEventListener('pointerdown', close, true); window.removeEventListener('scroll', repos, true); window.removeEventListener('resize', repos) }
  }, [open])
  useLayoutEffect(() => { if (open) (list.current?.querySelector('[data-hi="1"]') as HTMLElement | null)?.scrollIntoView({ block: 'nearest' }) }, [open, hi])

  const key = (e: KeyboardEvent) => {
    if (disabled) return
    const step = (d: number) => { let i = hi; for (let n = 0; n < opts.length; n++) { i = (i + d + opts.length) % opts.length; if (!opts[i].disabled) break } setHi(i) }
    if (!open && ['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); show(); return }
    if (!open) return
    if (e.key === 'ArrowDown') { e.preventDefault(); step(1) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (opts[hi]) pick(opts[hi]) }
    else if (e.key === 'Escape' || e.key === 'Tab') { e.stopPropagation(); setOpen(false) }
  }
  const root = (btn.current?.closest('.sr') as HTMLElement | null) ?? document.querySelector('.sr')
  const pop = open && pos && (
    <div ref={list} class="sr-select-pop" role="listbox"
      style={{ left: pos.left, width: pos.width, maxHeight: pos.max, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }) }}>
      {opts.map((o, i) => (
        <div key={o.value + i} role="option" aria-selected={o === cur} aria-disabled={o.disabled} data-hi={i === hi ? '1' : undefined}
          class={`sr-select-opt${o === cur ? ' sel' : ''}${i === hi ? ' hi' : ''}${o.disabled ? ' dis' : ''}`}
          onPointerEnter={() => setHi(i)} onClick={() => pick(o)}>
          <span class="sr-select-label">{o.label}</span>{o === cur && <Icon name="check" size={14} />}
        </div>
      ))}
    </div>
  )
  return (
    <>
      {label && <span id={`${sid}-l`} hidden>{label}</span>}
      <button ref={btn} type="button" class={`sr-select${open ? ' open' : ''} ${cls}`} style={style} title={title} disabled={disabled}
        aria-haspopup="listbox" aria-expanded={open} aria-labelledby={label ? `${sid}-l ${sid}-v` : undefined} onClick={() => (open ? setOpen(false) : show())} onKeyDown={key}>
        <span id={`${sid}-v`} class="sr-select-label">{cur?.label ?? ''}</span><Icon name="chevron" size={14} />
      </button>
      {pop && (root ? createPortal(pop, root) : pop)}
    </>
  )
}
