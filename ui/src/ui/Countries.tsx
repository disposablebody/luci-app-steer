import { useState } from 'preact/hooks'
import { Icon } from '../icons'
import { Select } from './Select'

export const COUNTRIES = ['NL', 'DE', 'FI', 'SE', 'PL', 'FR', 'GB', 'US', 'TR', 'KZ', 'AM', 'GE', 'LV', 'LT', 'EE', 'CH', 'AT', 'JP', 'SG']

/** Выбор стран чипами (ISO 3166-1): value — выбранные, other — уже занятые соседним списком. */
export function Countries({ label, hint, value, other, disabled, onChange }: { label: string; hint?: string; value: string[]; other: string[]; disabled: boolean; onChange: (v: string[]) => void }) {
  const [add, setAdd] = useState('')
  const opts = [...new Set([...COUNTRIES, 'RU', ...value])].filter((c) => !value.includes(c) && !other.includes(c))
  return (
    <div class="sr-field"><span>{label}</span>
      <div class="sr-chips">
        {value.map((c) => <span class="sr-chip" key={c}>{c}{!disabled && <button type="button" aria-label={`Убрать ${c}`} onClick={() => onChange(value.filter((x) => x !== c))}><Icon name="x" size={12} /></button>}</span>)}
        {!disabled && (
          <Select class="sr-chip-select" value={add} onChange={(e) => { const v = (e.target as HTMLSelectElement).value; if (v) onChange([...value, v]); setAdd('') }}>
            <option value="">+ страна</option>{opts.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        )}
      </div>
      {hint && <small>{hint}</small>}
    </div>
  )
}
