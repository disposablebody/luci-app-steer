import { expect, test } from 'vitest'
import type { Spec } from '../src/rpc'
import { ensureLoc, locName, routeOf, rulesUsing, setRoute, syncGenerated } from '../src/route'
import { outTitle } from '../src/model'

const spec = (): Spec => ({
  version: 2,
  outputs: {
    vl: { kind: 'tunnel', protocol: 'vless', subscription: 'sub/vl', over: 'wg', active: 2, insecure: true, only_name: ['NL'] },
    wg: { kind: 'awg', conf: 'awg/wg.conf' },
  },
  rules: [{ name: 'r', to: 'all', out: 'wg' }],
} as unknown as Spec)

test('Вариант подписки: копия подписки с одним узлом, без сужений и пула', () => {
  const d = spec()
  const n = ensureLoc(d, 'vl', '🇳🇱 Амстердам')
  expect(n).toMatch(/^loc_[0-9a-z]{6}$/)
  expect(d.outputs![n]).toEqual({ kind: 'tunnel', protocol: 'vless', subscription: 'sub/vl', over: 'wg', insecure: true, nodes: ['🇳🇱 Амстердам'] })
  expect(ensureLoc(d, 'vl', '🇳🇱 Амстердам')).toBe(n)
  expect(locName(d.outputs!.vl, 'x')).not.toBe(n)
  expect(outTitle(n, d.outputs![n])).toBe('vl · 🇳🇱 Амстердам')
  expect(outTitle(ensureLoc(d, 'vl', 3), d.outputs![locName(d.outputs!.vl, 3)])).toBe('vl · узел 4')
})

test('Правило через один вариант и через группу вариантов; уборка их не трогает', () => {
  const d = spec()
  const a = ensureLoc(d, 'vl', 'A'), b = ensureLoc(d, 'vl', 'B')
  setRoute(d, 0, { mode: 'fast', members: [a, b], only: [], exclude: [], tags: [], by: 'connection', weights: [] }, false)
  syncGenerated(d)
  const g = String(d.rules![0].out)
  expect(g).toMatch(/^fast_/)
  expect(d.outputs![a]).toBeTruthy(); expect(d.outputs![b]).toBeTruthy()
  expect(routeOf(d, g).members.sort()).toEqual([a, b].sort())
  expect(rulesUsing(d, 'vl')).toHaveLength(1)
  expect(rulesUsing(d, 'wg')).toHaveLength(0)
  // Один вариант — правило ведёт прямо в него; второй вариант и группа уходят уборкой.
  setRoute(d, 0, { mode: 'fast', members: [a], only: [], exclude: [], tags: [], by: 'connection', weights: [] }, false)
  syncGenerated(d)
  expect(d.rules![0].out).toBe(a)
  expect(d.outputs![b]).toBeUndefined(); expect(d.outputs![g]).toBeUndefined()
})

test('Варианты следуют за подпиской; подписки нет — вариантов нет', () => {
  const d = spec()
  const a = ensureLoc(d, 'vl', 'A')
  d.rules![0].out = a
  d.outputs!.vl.on_fail = 'direct'
  d.outputs!.vl.insecure = false
  delete d.outputs!.vl.insecure
  syncGenerated(d)
  expect(d.outputs![a]).toEqual({ kind: 'tunnel', protocol: 'vless', subscription: 'sub/vl', over: 'wg', on_fail: 'direct', nodes: ['A'] })
  delete d.outputs!.vl
  syncGenerated(d)
  expect(d.outputs![a]).toBeUndefined()
})

test('Вариант, отмеченный в неполном балансире, возвращается при следующей отметке', () => {
  const d = spec()
  const a = ensureLoc(d, 'vl', 'A')
  expect(setRoute(d, 0, { mode: 'bal', members: [a], only: [], exclude: [], tags: [], by: 'connection', weights: [] }, false)).toBe('')
  syncGenerated(d)
  expect(d.outputs![a]).toBeUndefined()
  const out = setRoute(d, 0, { mode: 'bal', members: [a, 'wg'], only: [], exclude: [], tags: [], by: 'connection', weights: [] }, false)
  syncGenerated(d)
  expect(out).toMatch(/^bal_/)
  expect(d.outputs![a]?.nodes).toEqual(['A'])
})

import { splitFlag } from '../src/nodes'
test('Флаг в имени узла: страна кодом, имя без флага', () => {
  expect(splitFlag('🇵🇱 📱 ⭐️ ✨ Мобильный #1')).toEqual({ name: '📱 ⭐️ ✨ Мобильный #1', cc: 'PL' })
  expect(splitFlag('🇪🇺 ⬇️ Остальные ⬇️', '')).toEqual({ name: '⬇️ Остальные ⬇️', cc: 'EU' })
  expect(splitFlag('Россия, Москва', 'ru')).toEqual({ name: 'Россия, Москва', cc: 'RU' })
  expect(splitFlag('Без страны')).toEqual({ name: 'Без страны', cc: '' })
})

import { flagOf } from '../src/nodes'
test('Флаг по коду страны', () => {
  expect(flagOf('PL')).toBe('🇵🇱'); expect(flagOf('EU')).toBe('🇪🇺'); expect(flagOf('')).toBe(''); expect(flagOf('pl')).toBe('')
})

import { removeConnection } from '../src/route'
test('Удаление подключения: правила — напрямую, пустые группы панели уходят, цепочки снимаются', () => {
  const d: any = { version: 2, outputs: { warp: { kind: 'warp' }, wg: { kind: 'awg' }, fast_abcdef: { kind: 'group', pick: 'fastest', members: ['warp'] }, x: { kind: 'tunnel', over: 'warp' } },
    rules: [{ name: 'A', out: 'warp' }, { name: 'B', out: 'fast_abcdef' }, { name: 'C', out: 'wg' }] }
  const moved = removeConnection(d, 'warp')
  expect(moved).toEqual(['A', 'B'])
  expect(d.outputs.warp).toBeUndefined(); expect(d.outputs.fast_abcdef).toBeUndefined()
  expect(d.outputs.x.over).toBeUndefined()
  expect(d.rules.map((r: any) => d.outputs[r.out].kind)).toEqual(['direct', 'direct', 'awg'])
})

import { removalNote } from '../src/route'
test('Подтверждение удаления: группа остаётся на других, активное — предупреждение, единственное — напрямую', () => {
  const d: any = { version: 2, outputs: { warp: { kind: 'warp' }, wg: { kind: 'awg' }, fast_abcdef: { kind: 'group', pick: 'fastest', members: ['warp', 'wg'] } },
    rules: [{ name: 'A', out: 'warp' }, { name: 'B', out: 'fast_abcdef' }] }
  const live = { status: { outputs: { fast_abcdef: { group: { selected: 'warp' } } } } }
  const n = removalNote(d, live, 'warp')
  expect(n).toContain('Сейчас трафик правила «B»')
  expect(n).toContain('Правило «B» продолжит')
  expect(n).toContain('Правило «A» пойдёт напрямую')
  expect(removalNote(d, null, 'warp')).not.toContain('Сейчас')
})
