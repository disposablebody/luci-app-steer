import { afterEach, expect, test, vi } from 'vitest'
import { bridge } from '../src/dev/mock'
import { rpc, setBridge } from '../src/rpc'

vi.hoisted(() => history.replaceState(null, '', '?core=absent'))

afterEach(() => { vi.useRealTimers() })

test('Установка через pluginJob переводит чистый роутер из no_core в режим первого применения', async () => {
  vi.useFakeTimers()
  setBridge(bridge)
  expect(await rpc.state()).toMatchObject({mode:'no_core', spec:null})
  expect(await rpc.coreStatus()).toMatchObject({installed:false})
  const {job} = await rpc.coreInstall()
  expect(await rpc.coreInstall()).toEqual({ok:true, job})
  expect((await rpc.coreStatus()).job).toMatchObject({id:job, state:'running', phase:'download'})
  expect((await rpc.pluginJob(job)).phase).toBe('download')
  for (const phase of ['install','start','done']) {
    await vi.advanceTimersByTimeAsync(800)
    expect((await rpc.pluginJob(job)).phase).toBe(phase)
  }
  expect(await rpc.coreStatus()).toMatchObject({installed:true, job:{id:job, state:'done'}})
  expect(await rpc.state()).toMatchObject({mode:'write', rev:'absent', spec:{version:2}, core:{running:false,enabled:true}})
  await expect(rpc.coreInstall()).rejects.toMatchObject({code:'installed'})
})
