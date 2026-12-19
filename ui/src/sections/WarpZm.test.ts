import { describe, expect, it } from 'vitest'
import { zmOutputs, zmTakeover, ZM_GROUP, ZM_OWN } from './WarpZm'

describe('WARP как в ZM', () => {
  it('собирает интерфейсы и группу, свой конфиг — первым', () => {
    const d: any = { outputs: { [ZM_OWN]: { kind: 'awg', conf: 'awg/warp-zm-own.conf' } } }
    zmOutputs(d, ['suwarp1', 'suwarp2'])
    expect(d.outputs['warp-zm1']).toEqual({ kind: 'interface', device: 'suwarp1' })
    expect(d.outputs[ZM_GROUP]).toEqual({ kind: 'group', pick: 'order', members: [ZM_OWN, 'warp-zm1', 'warp-zm2'] })
  })
  it('убирает туннель, которого больше нет, и сохраняет настройки группы', () => {
    const d: any = { outputs: { 'warp-zm1': { kind: 'interface', device: 'suwarp1' }, 'warp-zm2': { kind: 'interface', device: 'suwarp2' }, [ZM_GROUP]: { kind: 'group', pick: 'latency', members: ['warp-zm1', 'warp-zm2'] } } }
    zmOutputs(d, ['suwarp1'])
    expect(d.outputs['warp-zm2']).toBeUndefined()
    expect(d.outputs[ZM_GROUP]).toEqual({ kind: 'group', pick: 'latency', members: ['warp-zm1'] })
  })
  it('переводит правила и группы с warp ядра и убирает его', () => {
    const d: any = {
      outputs: { warp: { kind: 'warp', count: 2 }, home: { kind: 'group', pick: 'order', members: ['warp', 'vpn'] }, vpn: { kind: 'awg' }, [ZM_GROUP]: { kind: 'group', pick: 'order', members: ['warp-zm1'] }, 'warp-zm1': { kind: 'interface', device: 'suwarp1' } },
      rules: [{ out: 'warp' }, { out: 'home' }, { out: 'direct' }],
    }
    expect(zmTakeover(d)).toBe(1)
    expect(d.outputs.warp).toBeUndefined()
    expect(d.rules.map((r: any) => r.out)).toEqual([ZM_GROUP, 'home', 'direct'])
    expect(d.outputs.home.members).toEqual([ZM_GROUP, 'vpn'])
  })
  it('без группы warp-zm ничего не трогает', () => {
    const d: any = { outputs: { warp: { kind: 'warp' } }, rules: [{ out: 'warp' }] }
    expect(zmTakeover(d)).toBe(0)
    expect(d.outputs.warp).toBeDefined()
  })
})
