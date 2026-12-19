import { describe, expect, it } from 'vitest'
import { coreAtLeast } from '../src/model'
import { regReason, repairStep } from '../src/sections/Warp'

describe('steer 2.5.0 в панели', () => {
  it('сравнивает версии ядра', () => {
    expect(coreAtLeast('2.5.0', '2.5.0')).toBe(true)
    expect(coreAtLeast('2.5.1-r2', '2.5.0')).toBe(true)
    expect(coreAtLeast('2.4.10', '2.5.0')).toBe(false)
    expect(coreAtLeast('3.0.0', '2.5.0')).toBe(true)
    expect(coreAtLeast(null, '2.5.0')).toBe(false)
  })
  it('описывает шаги ремонта WARP', () => {
    expect(repairStep(undefined, 4)).toBeNull()
    expect(repairStep({ member: 1, state: 'running', stage: 1, attempts: 0 }, 4)?.why).toBe('другая точка, ключ прежний')
    expect(repairStep({ member: 1, state: 'running', stage: 3, attempts: 2 }, 4)?.why).toBe('новые ключи и другая точка')
    const daily = repairStep({ member: 2, state: 'waiting', attempts: 4, stage: 4, next_attempt_at: 1796389500, daily_retry_at: 1796389500 }, 4)
    expect(daily?.tone).toBe('bad')
    expect(daily?.what).toBe('4 попытки не помогли')
  })
})

describe('причина неудачной регистрации WARP', () => {
  it('переводит код и оставляет, что пробовалось', () => {
    expect(regReason('registration_failed: api.cloudflareclient.com: нет связи; edge-client-api.vercel.app: 503'))
      .toBe('регистрация не удалась (api.cloudflareclient.com: нет связи; edge-client-api.vercel.app: 503)')
    expect(regReason('rate_limited')).toBe('лимит регистраций исчерпан (роутер делает не больше 12 в сутки и не чаще раза в 2 минуты, или Cloudflare ответил 429), попробует позже')
    expect(regReason('register_outcome_unknown: api.cloudflareclient.com: нет ответа')).toContain('следующая попытка — с новым ключом')
    expect(regReason('что-то новое: x')).toBe('что-то новое: x')
  })
})

describe('пометки об откате', () => {
  it('обогнанная или установленная версия — не откат', () => {
    expect(coreAtLeast('2.5.0', '2.4.10')).toBe(true)
    expect(coreAtLeast('2.4.10', '2.4.10')).toBe(true)
    expect(coreAtLeast('2.4.9', '2.4.10')).toBe(false)
  })
})

import { sinceStart } from '../src/sections/Warp'
describe('журнал warpbox после перезапуска', () => {
  it('берёт строки только с последнего запуска', () => {
    const l = (text: string) => ({ at: '', level: 'info' as const, text })
    const log = [l('warp.1: verification_unavailable: старое'), l('supervise: warp warp запущен (pid 1)'), l('warp.1: старое 2'), l('supervise: warp warp запущен (pid 2)')]
    expect(sinceStart(log).map((x) => x.text)).toEqual(['supervise: warp warp запущен (pid 2)'])
    expect(sinceStart([l('a')]).length).toBe(1)
  })
})
