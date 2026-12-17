import { afterEach, describe, expect, it, vi } from 'vitest'
import { bridge, login, session } from '../src/mobile/ubus'

type Call = { params: [string, string, string, Record<string, unknown>] }
function serve(reply: (c: Call) => unknown) {
  const calls: Call[] = []
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    const c = JSON.parse(String(init.body)) as Call
    calls.push(c)
    return { json: async () => reply(c) } as Response
  }))
  return calls
}
afterEach(() => { vi.unstubAllGlobals(); session.set('') })

describe('мост /mobile/ к ubus', () => {
  it('вход сохраняет сессию и просит неделю', async () => {
    const calls = serve(() => ({ result: [0, { ubus_rpc_session: 'a'.repeat(32) }] }))
    await login('root', 'pw')
    expect(session.get()).toBe('a'.repeat(32))
    expect(calls[0].params.slice(0, 3)).toEqual(['0'.repeat(32), 'session', 'login'])
    expect(calls[0].params[3]).toMatchObject({ username: 'root', password: 'pw', timeout: 604800 })
  })

  it('метод панели идёт в steer-ui с сессией, без пустых аргументов', async () => {
    session.set('b'.repeat(32))
    const calls = serve(() => ({ result: [0, { ok: true }] }))
    await bridge(() => {}).nodes({ out: 'avb', extra: undefined })
    expect(calls[0].params).toEqual(['b'.repeat(32), 'steer-ui', 'nodes', { out: 'avb' }])
  })

  it('write_access: своё право у отдельных методов, apply у остальных', async () => {
    session.set('c'.repeat(32))
    const calls = serve(() => ({ result: [0, { access: true }] }))
    const b = bridge(() => {})
    await b.write_access({ method: 'xsteer_sub_import' })
    await b.write_access({ method: 'something_else' })
    expect(calls.map((c) => c.params[3].function)).toEqual(['xsteer_sub_import', 'apply'])
  })

  it('отказ сессии зовёт вход и отдаёт текст, который узнаёт rpc.ts', async () => {
    session.set('d'.repeat(32))
    serve(() => ({ error: { code: -32002, message: 'Access denied' } }))
    const denied = vi.fn()
    await expect(bridge(denied).state()).rejects.toThrow(/-32002.*Access denied/)
    expect(denied).toHaveBeenCalledOnce()
  })
})
