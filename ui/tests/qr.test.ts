// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { encodeQr, qrSvg } from '../src/ui/qr'

/* Эталон — python-qrcode 7.4.2 (байтовый режим, коррекция M, заданная маска, без рамки):
 * sha256 строк матрицы «1/0», первые 16 знаков. */
const REF: Record<string, [number, string[]]> = {
  hello: [1, ['99ccedcf0d82e92a', '3a65a05e6cf988d6', '338c689e0fc5d63d', 'dfe75c4cc7ff735b', '0fcaf6c571b275a0', 'c06481974a364e0a', 'a1e177ca570facb3', '1193a98e9acd91c1']],
  ['https://remote.steerui.click/r/#p=' + 'Zm9v_-'.repeat(18)]: [8, ['7a2a2ab0bd8b4474', 'c6c3e06cdac151bf', 'a8fbed21bcbc654d', '475e03a3337da37d', 'f30cf6148630e3f2', '599b98ab38239647', '97b6532552bf6744', '20f24c863dcea080']],
}
const rows = (q: ReturnType<typeof encodeQr>) => Array.from({ length: q.size }, (_, y) => Array.from({ length: q.size }, (_, x) => q.dark(x, y) ? '1' : '0').join('')).join('')

describe('QR привязки', () => {
  for (const [text, [version, hashes]] of Object.entries(REF)) it(`совпадает с python-qrcode: ${text.slice(0, 20)}`, async () => {
    for (const [mask, h] of hashes.entries()) {
      const q = encodeQr(new TextEncoder().encode(text), mask)
      expect(q.version).toBe(version)
      const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rows(q))))
      expect(Array.from(d.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('')).toBe(h)
    }
  })
  it('SVG без скриптов, слишком длинное отвергается', () => {
    const s = qrSvg('https://remote.steerui.click/r/#p=abc')
    expect(s.startsWith('<svg')).toBe(true)
    expect(s).not.toMatch(/script|href/)
    expect(() => encodeQr(new Uint8Array(2000))).toThrow()
  })
})
