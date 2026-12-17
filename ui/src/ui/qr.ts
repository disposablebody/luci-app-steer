/* QR-код (ISO/IEC 18004) для привязки устройства: байтовый режим, уровень коррекции M,
 * версии 1–20, маска с наименьшим штрафом. Своё, без зависимостей: панель работает на роутере
 * без сети, а код привязки нельзя отдавать стороннему сервису. Алгоритм — как у Nayuki
 * (QR Code generator library, MIT), сверен с python-qrcode в тесте. */

// Коррекция M: число байтов коррекции на блок и число блоков для версий 1..20.
const ECC_PER_BLOCK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26]
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16]
const FORMAT_M = 0 // биты уровня M в формате

function rawModules(ver: number): number {
  let r = (16 * ver + 128) * ver + 64
  if (ver >= 2) {
    const n = Math.floor(ver / 7) + 2
    r -= (25 * n - 10) * n - 55
    if (ver >= 7) r -= 36
  }
  return r
}
const dataCodewords = (ver: number) => Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK[ver - 1] * BLOCKS[ver - 1]

function gfMul(x: number, y: number): number {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z & 0xff
}
function rsDivisor(degree: number): number[] {
  const r = new Array<number>(degree).fill(0)
  r[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < r.length; j++) {
      r[j] = gfMul(r[j], root)
      if (j + 1 < r.length) r[j] ^= r[j + 1]
    }
    root = gfMul(root, 0x02)
  }
  return r
}
function rsRemainder(data: number[], div: number[]): number[] {
  const r = new Array<number>(div.length).fill(0)
  for (const b of data) {
    const f = b ^ (r.shift() as number)
    r.push(0)
    div.forEach((c, i) => { r[i] ^= gfMul(c, f) })
  }
  return r
}

function alignment(ver: number): number[] {
  if (ver === 1) return []
  const n = Math.floor(ver / 7) + 2
  const step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2
  const r = [6]
  for (let pos = ver * 4 + 10; r.length < n; pos -= step) r.splice(1, 0, pos)
  return r
}

export interface Qr { size: number; dark: (x: number, y: number) => boolean; version: number; mask: number }

/** Кодирует байты; mask — для проверки против эталона, по умолчанию лучшая. */
export function encodeQr(data: Uint8Array, forceMask?: number): Qr {
  let ver = 1
  const bitsFor = (v: number) => 4 + (v < 10 ? 8 : 16) + data.length * 8
  while (ver <= 20 && bitsFor(ver) > dataCodewords(ver) * 8) ver++
  if (ver > 20) throw new Error('qr: слишком длинные данные')
  const cap = dataCodewords(ver) * 8
  const bits: number[] = []
  const put = (v: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1) }
  put(4, 4)
  put(data.length, ver < 10 ? 8 : 16)
  for (const b of data) put(b, 8)
  put(0, Math.min(4, cap - bits.length))
  put(0, (8 - bits.length % 8) % 8)
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8)
  const words: number[] = []
  for (let i = 0; i < bits.length; i += 8) words.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0))

  // Блоки с коррекцией и чередование.
  const nb = BLOCKS[ver - 1], ecl = ECC_PER_BLOCK[ver - 1], raw = Math.floor(rawModules(ver) / 8)
  const short = nb - raw % nb, shortLen = Math.floor(raw / nb)
  const div = rsDivisor(ecl), blocks: number[][] = []
  for (let i = 0, k = 0; i < nb; i++) {
    const d = words.slice(k, k + shortLen - ecl + (i < short ? 0 : 1))
    k += d.length
    const e = rsRemainder(d, div)
    if (i < short) d.push(0)
    blocks.push(d.concat(e))
  }
  const all: number[] = []
  for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b, j) => { if (i !== shortLen - ecl || j >= short) all.push(b[i]) })

  const size = ver * 4 + 17
  const mod: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))
  const fn: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))
  const set = (x: number, y: number, d: boolean) => { mod[y][x] = d; fn[y][x] = true }
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0) }
  const finder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy))
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4)
    }
  }
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4)
  const al = alignment(ver)
  for (let i = 0; i < al.length; i++) for (let j = 0; j < al.length; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) continue
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(al[i] + dx, al[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
  }
  const format = (mask: number) => {
    const d = (FORMAT_M << 3) | mask
    let rem = d
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
    const b = ((d << 10) | rem) ^ 0x5412
    const bit = (i: number) => ((b >>> i) & 1) !== 0
    for (let i = 0; i <= 5; i++) set(8, i, bit(i))
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8))
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i))
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i))
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i))
    set(8, size - 8, true)
  }
  format(0)
  if (ver >= 7) {
    let rem = ver
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25)
    const b = (ver << 12) | rem
    for (let i = 0; i < 18; i++) {
      const d = ((b >>> i) & 1) !== 0, a = size - 11 + i % 3, c = Math.floor(i / 3)
      set(a, c, d); set(c, a, d)
    }
  }
  // Данные змейкой снизу вверх по парам столбцов.
  let i = 0
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - vert : vert
      if (!fn[y][x] && i < all.length * 8) { mod[y][x] = ((all[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0; i++ }
    }
  }
  const flip = (mask: number) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (fn[y][x]) continue
      const inv = [(x + y) % 2 === 0, y % 2 === 0, x % 3 === 0, (x + y) % 3 === 0, (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
        x * y % 2 + x * y % 3 === 0, (x * y % 2 + x * y % 3) % 2 === 0, ((x + y) % 2 + x * y % 3) % 2 === 0][mask]
      if (inv) mod[y][x] = !mod[y][x]
    }
  }
  let mask = forceMask ?? -1
  if (mask < 0) {
    let best = Infinity
    for (let m = 0; m < 8; m++) {
      flip(m); format(m)
      const p = penalty(mod)
      if (p < best) { best = p; mask = m }
      flip(m)
    }
  }
  flip(mask); format(mask)
  return { size, version: ver, mask, dark: (x, y) => mod[y][x] }
}

function penalty(m: boolean[][]): number {
  const n = m.length
  let r = 0, dark = 0
  const lines = (get: (a: number, b: number) => boolean) => {
    for (let a = 0; a < n; a++) {
      let run = 0, color = false
      const hist = [0, 0, 0, 0, 0, 0, 0]
      const add = (len: number) => { if (hist[0] === 0) len += n; hist.pop(); hist.unshift(len) }
      const count = () => {
        const k = hist[1], core = k > 0 && hist[2] === k && hist[3] === k * 3 && hist[4] === k && hist[5] === k
        return (core && hist[0] >= k * 4 && hist[6] >= k ? 1 : 0) + (core && hist[6] >= k * 4 && hist[0] >= k ? 1 : 0)
      }
      for (let b = 0; b < n; b++) {
        if (get(a, b) === color) {
          run++
          if (run === 5) r += 3; else if (run > 5) r++
        } else {
          add(run)
          if (!color) r += count() * 40
          color = get(a, b); run = 1
        }
      }
      // Завершение строки как у Nayuki: светлое поле за краем.
      if (color) { add(run); run = 0 }
      run += n
      add(run)
      r += count() * 40
    }
  }
  lines((a, b) => m[a][b])
  lines((a, b) => m[b][a])
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) {
    const c = m[y][x]
    if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) r += 3
  }
  for (const row of m) for (const c of row) if (c) dark++
  const total = n * n
  r += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10
  return r
}

/** SVG без скриптов: путь по тёмным модулям и тихая зона в 4 модуля. */
export function qrSvg(text: string): string {
  const q = encodeQr(new TextEncoder().encode(text))
  const s = q.size + 8
  let d = ''
  for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.dark(x, y)) d += `M${x + 4} ${y + 4}h1v1h-1z`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" shape-rendering="crispEdges"><rect width="${s}" height="${s}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`
}
