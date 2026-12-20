import { describe, expect, it } from 'vitest'
import { coreAtLeast } from '../src/model'

describe('steer 2.5.0 в панели', () => {
  it('сравнивает версии ядра', () => {
    expect(coreAtLeast('2.5.0', '2.5.0')).toBe(true)
    expect(coreAtLeast('2.5.1-r2', '2.5.0')).toBe(true)
    expect(coreAtLeast('2.4.10', '2.5.0')).toBe(false)
    expect(coreAtLeast('3.0.0', '2.5.0')).toBe(true)
    expect(coreAtLeast(null, '2.5.0')).toBe(false)
  })
})

describe('пометки об откате', () => {
  it('обогнанная или установленная версия — не откат', () => {
    expect(coreAtLeast('2.5.0', '2.4.10')).toBe(true)
    expect(coreAtLeast('2.4.10', '2.4.10')).toBe(true)
    expect(coreAtLeast('2.4.9', '2.4.10')).toBe(false)
  })
})
