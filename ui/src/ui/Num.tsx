import { useEffect, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { Field } from './kit'

/** Числовой ключ спеки: пусто — ключа нет (умолчание ядра), вне пределов — подсказка и ничего не пишется. */
export function Num({ label, hint, value, min, max, placeholder, disabled, onChange }: {
  label: ComponentChildren; hint?: ComponentChildren; value: unknown; min: number; max: number; placeholder?: string; disabled?: boolean
  onChange: (v: number | undefined) => void
}) {
  const cur = typeof value === 'number' ? String(value) : ''
  const [text, setText] = useState(cur)
  useEffect(() => setText(cur), [cur])
  const n = Number(text)
  const bad = text !== '' && (!/^\d+$/.test(text) || n < min || n > max)
  return (
    <Field label={label} hint={bad ? <span class="sr-state bad">Целое от {min} до {max}</span> : hint}>
      <input type="number" step={1} min={min} max={max} disabled={disabled} value={text} placeholder={placeholder}
        aria-invalid={bad || undefined}
        onInput={(e) => {
          const t = e.currentTarget.value.trim(); setText(t)
          if (t === '') onChange(undefined)
          else if (/^\d+$/.test(t) && Number(t) >= min && Number(t) <= max) onChange(Number(t))
        }} />
    </Field>
  )
}
