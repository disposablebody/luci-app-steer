import { describe, expect, it } from 'vitest'
import { remoteUpgrade } from '../src/sections/Remote'

describe('удалённый доступ на старом ядре', () => {
  it('просит steer 2.7.5 и не ломается без версии', () => {
    expect(remoteUpgrade('2.7.4', '2.7.4')).toContain('steer 2.7.5 или новее, сейчас стоит 2.7.4')
    expect(remoteUpgrade(null, undefined)).toContain('steer 2.7.5 или новее.')
  })
  it('просит обновить плагин xsteer, если ядро уже новое', () => {
    expect(remoteUpgrade('2.7.5', '2.7.4')).toContain('плагин xsteer 2.7.5')
  })
  it('пускает на 2.7.5 и новее, без плагина xsteer тоже', () => {
    expect(remoteUpgrade('2.7.5', '2.7.5')).toBe('')
    expect(remoteUpgrade('2.8.0-r1', undefined)).toBe('')
  })
})
