import { describe, expect, it } from 'vitest'
import { orphanLists } from './RuleEditor'

describe('orphanLists', () => {
  it('находит списки вне правил, но не те, что нужны DNS или другому правилу', () => {
    const spec = {
      version: 2,
      lists: { user_vpn: { domains_file: ['lists/user/user_vpn.lst'] }, tg: { srs: ['a.srs'] }, dnsl: { srs: ['b.srs'] }, url_x: { srs: ['c.srs'] } },
      rules: [{ name: 'VPN', to: ['tg'], out: 'x' }, { name: 'Всё', to: ['all'], out: 'y' }],
      dns: { rules: [{ lists: ['dnsl'], upstream: 'g' }] },
    }
    expect(orphanLists(spec as never)).toEqual(['user_vpn', 'url_x'])
  })
})
