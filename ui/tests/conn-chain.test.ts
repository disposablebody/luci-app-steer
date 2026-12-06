import { describe, expect, it } from 'vitest'
import { chain, viaBytes } from '../src/sections/ConnCard'

const live: any = {
  at: 1,
  status: {
    outputs: {
      fin: { kind: 'group', group: { selected: 'finka', members: ['finka', 'warp'] } },
      finka: { kind: 'interface' },
      warp: { kind: 'group', group: { selected: 'warp.2' } },
      'warp.2': { kind: 'awg' },
    },
    channels: [{ name: 'c', out: 'fin', bytes: 10, down_bytes: 100 }],
  },
}

describe('трафик группы на выбранном члене', () => {
  it('цепочка группы до устройства', () => {
    expect(chain('fin', live)).toEqual(['fin', 'finka'])
    live.status.outputs.fin.group.selected = 'warp'
    expect(chain('fin', live)).toEqual(['fin', 'warp', 'warp.2'])
    live.status.outputs.fin.group.selected = 'finka'
  })
  it('finka видит трафик правила, ведущего в группу', () => {
    expect(viaBytes('finka', live)).toEqual({ down: 100, up: 10 })
    expect(viaBytes('warp', live)).toEqual({ down: 0, up: 0 })
    expect(viaBytes('fin', live)).toEqual({ down: 100, up: 10 })
  })
})
