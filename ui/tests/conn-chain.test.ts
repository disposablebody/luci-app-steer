import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/preact'
import { chain, ConnCard, smoothPath, viaBytes } from '../src/sections/ConnCard'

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
  it('viaBytes предпочитает накопленный live.traffic.outputs (до перезагрузки)', () => {
    const persisted: any = {
      ...live,
      traffic: {
        since: 1,
        outputs: { finka: { d: 5000, u: 700 } },
        channels: { c: { d: 5000, u: 700 } },
        series: { finka: [[10, 1200, 100], [13, 1800, 150], [16, 1500, 120]] },
      },
    }
    expect(viaBytes('finka', persisted)).toEqual({ down: 5000, up: 700 })
    const { container } = render(
      ConnCard({
        name: 'finka',
        o: { kind: 'interface', device: 'awg0' },
        live: persisted,
        used: 1,
        names: ['finka'],
        ping: { ok: true, rtt_ms: 42, method: 'icmp' },
        onOpen: () => {},
      }),
    )
    expect(container.querySelector('.sr-spark path')).toBeTruthy()
    expect(container.textContent).toContain('42 мс')
  })
  it('smoothPath строит плавные кубические кривые без NaN', () => {
    const d = smoothPath([{ x: 0, y: 20 }, { x: 10, y: 8 }, { x: 20, y: 15 }, { x: 30, y: 4 }], 30)
    expect(d).toMatch(/^M0\.0,20\.0 C/)
    expect(d).not.toContain('NaN')
  })
})
