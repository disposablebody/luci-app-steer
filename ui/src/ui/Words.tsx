import { useState } from 'preact/hooks'
import { Icon } from '../icons'

/** Слова, которые человек вводит сам: Enter, запятая или «Добавить». Сравнение — без учёта регистра. */
export function Words({ label, hint, value, disabled, placeholder, onChange }: { label: string; hint?: string; value: string[]; disabled: boolean; placeholder?: string; onChange: (v: string[]) => void }) {
  const [text, setText] = useState('')
  const add = () => {
    const fresh = text.split(',').map((s) => s.trim()).filter(Boolean)
    const lower = value.map((v) => v.toLowerCase())
    const next = [...value]
    for (const f of fresh) if (!lower.includes(f.toLowerCase())) { next.push(f); lower.push(f.toLowerCase()) }
    if (next.length !== value.length) onChange(next)
    setText('')
  }
  return (
    <div class="sr-field"><span>{label}</span>
      <div class="sr-chips sr-words">
        {value.map((t) => <span class="sr-chip" key={t}>{t}{!disabled && <button type="button" aria-label={`Убрать ${t}`} onClick={() => onChange(value.filter((x) => x !== t))}><Icon name="x" size={12} /></button>}</span>)}
        {!disabled && <input class="sr-words-input" value={text} placeholder={placeholder ?? 'слово и Enter'} onInput={(e) => setText((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add() } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1)) }}
          onBlur={() => { if (text.trim()) add() }} />}
      </div>
      {hint && <small>{hint}</small>}
    </div>
  )
}

/** Есть ли в строке любое из слов (без учёта регистра). */
export const hasWord = (s: string, words: string[]) => { const l = s.toLowerCase(); return words.some((w) => l.includes(w.toLowerCase())) }
