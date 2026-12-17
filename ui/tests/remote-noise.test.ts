// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { importPrivate, initiate, prologue, sas, generateKey } from '../src/remote/noise'

/* Вектор из tests/xsrnoise-vector.py steer: тот же проверяет tests/xsrnoisematch.c. */
const hex = (s: string) => Uint8Array.from(s.match(/../g)!.map(x => parseInt(x, 16)))
const toHex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
const range = (a: number, b: number) => Uint8Array.from({ length: b - a }, (_, i) => a + i)
const te = new TextEncoder(), td = new TextDecoder()
const RS = '64b101b1d0be5a8704bd078f9895001fc03e8e9f9522f188dd128d9846d48466'
const V = [
  { m1: '5869aff450549732cbaaed5e5df9b30a6da31cb0e5742bad5ad4a1a768f1a67bbeb0a72d563032cfea88c29124d800573170e017427ffe61bf11ab3ee7705d43f68f18655b8c6b2a8e499016c70156d5e7407e86fd81b8e5420ef2e77bca90194e9d574698f673f2f6fac320b77f',
    m2: '244fe3b963e899dd295baffce248d3530f3a9a7479ba063002680ebfe7adad49ce5ee14a9ef6dda1f8d9c7ce21d741243c01aa778e62f8',
    t1: '71ce2a427adf08d69d814e9def848a2f21df8cc1c184e2', t2: 'a708c73cbeebf452879d6aec4ef13895e7f3062e1103fb03', sas: '445866' },
  { m1: '5869aff450549732cbaaed5e5df9b30a6da31cb0e5742bad5ad4a1a768f1a67beb11f0c288520c9c44414bbf6eb0bd7b81e3d2a1935e83cac135b7eacb9c4fa36f6a6c9e666b47249cc4125664db29ab3323501d5b0fec032a51674af0186e994ff7f44faeb166568be0186501de',
    m2: '244fe3b963e899dd295baffce248d3530f3a9a7479ba063002680ebfe7adad494aa09dc0fd08b2186fa5c505235a65a2bab13853e2887e',
    t1: '0e2d1dc69b1e09ac391c9a99d7f7e47ebd9f0d624cc848', t2: '85264ad37a53076f2bc9d8f3eac76f78ec5ff7068d06b061', sas: '575903' },
]

describe('Noise удалённого доступа', () => {
  for (const [mode, v] of V.entries()) it(mode ? 'IKpsk1 совпадает с C и Python' : 'IK совпадает с C и Python', async () => {
    const s = await importPrivate(range(1, 33)), e = await importPrivate(range(33, 65))
    const r = await importPrivate(range(65, 97))
    expect(toHex(r.pub)).toBe(RS)
    const hs = await initiate({ s, e, rs: r.pub, prologue: prologue(range(200, 216)), payload: te.encode('{"v":1,"ts":1}'), psk: mode ? range(129, 161) : undefined })
    expect(toHex(hs.msg1)).toBe(v.m1)
    expect(await sas(hs.h1)).toBe(v.sas)
    const { payload, session } = await hs.read2(hex(v.m2))
    expect(td.decode(payload)).toBe('{"v":1}')
    expect(toHex(await session.seal(te.encode('request')))).toBe(v.t1)
    expect(td.decode(await session.unseal(hex(v.t2)))).toBe('response')
    // Повтор того же кадра: счётчик ушёл вперёд, расшифровка не проходит, сессия закрыта.
    await expect(session.unseal(hex(v.t2))).rejects.toThrow()
    expect(session.open).toBe(false)
  })

  it('подменённый ответ и чужой ключ не проходят', async () => {
    const s = await generateKey(), r = await importPrivate(range(65, 97))
    const hs = await initiate({ s, rs: r.pub, prologue: prologue(range(0, 16)), payload: te.encode('{}') })
    const m2 = hex(V[0].m2)
    m2[40] ^= 1
    await expect(hs.read2(m2)).rejects.toThrow()
    await expect(hs.read2(new Uint8Array(10))).rejects.toThrow()
    // Ключ устройства неизвлекаемый.
    await expect(crypto.subtle.exportKey('pkcs8', s.priv)).rejects.toThrow()
  })
})
