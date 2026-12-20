import { describe, expect, it } from 'vitest'
import { syncWarpGroup, zmOutputs, zmTakeover, LEGACY_ZM_GROUP, LEGACY_ZM_OWN, WARP_GEN_OUT, ZM_GROUP, ZM_OWN } from './WarpZm'

describe('Группа WARP', () => {
  it('объединяет свой конфиг, сгенерированный профиль и suwarp-туннели в группу WARP', () => {
    expect(ZM_GROUP).toBe('WARP')
    expect(ZM_OWN).toBe('suwarp-own')
    const d: any = {
      outputs: {
        [ZM_OWN]: { kind: 'awg', conf: 'awg/suwarp-own.conf' },
        [WARP_GEN_OUT]: { kind: 'awg', conf: 'awg/warp-gen.conf' },
      },
    }
    zmOutputs(d, ['suwarp1', 'suwarp2'])
    expect(d.outputs['suwarp1']).toEqual({ kind: 'interface', device: 'suwarp1' })
    expect(d.outputs['suwarp2']).toEqual({ kind: 'interface', device: 'suwarp2' })
    expect(d.outputs[ZM_GROUP]).toEqual({ kind: 'group', pick: 'order', members: [ZM_OWN, WARP_GEN_OUT, 'suwarp1', 'suwarp2'] })
  })
  it('переносит старые warp-zm, warp-zm1..2 и warp-zm-own в WARP, suwarp1..2 и suwarp-own', () => {
    const d: any = {
      outputs: {
        'warp-zm1': { kind: 'interface', device: 'suwarp1' },
        'warp-zm2': { kind: 'interface', device: 'suwarp2' },
        [LEGACY_ZM_OWN]: { kind: 'awg', conf: 'awg/warp-zm-own.conf' },
        [LEGACY_ZM_GROUP]: { kind: 'group', pick: 'latency', members: [LEGACY_ZM_OWN, 'warp-zm1', 'warp-zm2'] },
        parent: { kind: 'group', pick: 'order', members: [LEGACY_ZM_GROUP, 'nl'] },
      },
      rules: [{ out: LEGACY_ZM_GROUP }, { out: 'warp-zm1' }, { out: LEGACY_ZM_OWN }, { out: 'direct' }],
    }
    zmOutputs(d, ['suwarp1'])
    expect(d.outputs[LEGACY_ZM_GROUP]).toBeUndefined()
    expect(d.outputs[LEGACY_ZM_OWN]).toBeUndefined()
    expect(d.outputs['warp-zm1']).toBeUndefined()
    expect(d.outputs['warp-zm2']).toBeUndefined()
    expect(d.outputs[ZM_OWN]).toEqual({ kind: 'awg', conf: 'awg/warp-zm-own.conf' })
    expect(d.outputs['suwarp1']).toEqual({ kind: 'interface', device: 'suwarp1' })
    expect(d.outputs['suwarp2']).toBeUndefined()
    expect(d.outputs[ZM_GROUP]).toEqual({ kind: 'group', pick: 'latency', members: [ZM_OWN, 'suwarp1'] })
    expect(d.rules.map((r: any) => r.out)).toEqual([ZM_GROUP, 'suwarp1', ZM_OWN, 'direct'])
    expect(d.outputs.parent.members).toEqual([ZM_GROUP, 'nl'])
  })
  it('syncWarpGroup без списка devices сохраняет suwarp1..2 и мигрирует warp-zm1..2', () => {
    const d: any = {
      outputs: {
        'suwarp1': { kind: 'interface', device: 'suwarp1' },
        'warp-zm2': { kind: 'interface', device: 'suwarp2' },
        [WARP_GEN_OUT]: { kind: 'awg', conf: 'awg/warp-gen.conf' },
      },
    }
    syncWarpGroup(d)
    expect(d.outputs['warp-zm2']).toBeUndefined()
    expect(d.outputs['suwarp2']).toEqual({ kind: 'interface', device: 'suwarp2' })
    expect(d.outputs[ZM_GROUP]).toEqual({ kind: 'group', pick: 'order', members: [WARP_GEN_OUT, 'suwarp1', 'suwarp2'] })
  })
  it('переводит правила и группы с warp ядра и убирает его', () => {
    const d: any = {
      outputs: { warp: { kind: 'warp', count: 2 }, home: { kind: 'group', pick: 'order', members: ['warp', 'vpn'] }, vpn: { kind: 'awg' }, [ZM_GROUP]: { kind: 'group', pick: 'order', members: ['suwarp1'] }, 'suwarp1': { kind: 'interface', device: 'suwarp1' } },
      rules: [{ out: 'warp' }, { out: 'home' }, { out: 'direct' }],
    }
    expect(zmTakeover(d)).toBe(1)
    expect(d.outputs.warp).toBeUndefined()
    expect(d.rules.map((r: any) => r.out)).toEqual([ZM_GROUP, 'home', 'direct'])
    expect(d.outputs.home.members).toEqual([ZM_GROUP, 'vpn'])
  })
  it('без группы WARP ничего не трогает', () => {
    const d: any = { outputs: { warp: { kind: 'warp' } }, rules: [{ out: 'warp' }] }
    expect(zmTakeover(d)).toBe(0)
    expect(d.outputs.warp).toBeDefined()
  })
})
