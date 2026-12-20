/* Генератор масок первого пакета (I1) для AmneziaWG:
 * - QUIC Initial с TLS 1.3 ClientHello (SNI) на WebCrypto — перенесено из nellimonix/warp-config-generator-vercel
 *   (MIT, Copyright (c) 2025 nellimonix, lib/quic.ts).
 * - DNS, STUN и SIP — перенесено из vernette/warpscout (MIT, Copyright (c) 2026 Nikita S., i1gen.go).
 */

type Bytes = BufferSource

const QUIC_SALT = new Uint8Array([
  0x38, 0x76, 0x2c, 0xf7, 0xf5, 0x59, 0x34, 0xb3, 0x4d, 0x17,
  0x9a, 0xe6, 0xa4, 0xc8, 0x0c, 0xad, 0xcc, 0xbb, 0x7f, 0x0a,
])

export const I1_QUIC = '<b 0xce000000010897a297ecc34cd6dd000044d0ec2e2e1ea2991f467ace4222129b5a098823784694b4897b9986ae0b7280135fa85e196d9ad980b150122129ce2a9379531b0fd3e871ca5fdb883c369832f730e272d7b8b74f393f9f0fa43f11e510ecb2219a52984410c204cf875585340c62238e14ad04dff382f2c200e0ee22fe743b9c6b8b043121c5710ec289f471c91ee414fca8b8be8419ae8ce7ffc53837f6ade262891895f3f4cecd31bc93ac5599e18e4f01b472362b8056c3172b513051f8322d1062997ef4a383b01706598d08d48c221d30e74c7ce000cdad36b706b1bf9b0607c32ec4b3203a4ee21ab64df336212b9758280803fcab14933b0e7ee1e04a7becce3e2633f4852585c567894a5f9efe9706a151b615856647e8b7dba69ab357b3982f554549bef9256111b2d67afde0b496f16962d4957ff654232aa9e845b61463908309cfd9de0a6abf5f425f577d7e5f6440652aa8da5f73588e82e9470f3b21b27b28c649506ae1a7f5f15b876f56abc4615f49911549b9bb39dd804fde182bd2dcec0c33bad9b138ca07d4a4a1650a2c2686acea05727e2a78962a840ae428f55627516e73c83dd8893b02358e81b524b4d99fda6df52b3a8d7a5291326e7ac9d773c5b43b8444554ef5aea104a738ed650aa979674bbed38da58ac29d87c29d387d80b526065baeb073ce65f075ccb56e47533aef357dceaa8293a523c5f6f790be90e4731123d3c6152a70576e90b4ab5bc5ead01576c68ab633ff7d36dcde2a0b2c68897e1acfc4d6483aaaeb635dd63c96b2b6a7a2bfe042f6aed82e5363aa850aace12ee3b1a93f30d8ab9537df483152a5527faca21efc9981b304f11fc95336f5b9637b174c5a0659e2b22e159a9fed4b8e93047371175b1d6d9cc8ab745f3b2281537d1c75fb9451871864efa5d184c38c185fd203de206751b92620f7c369e031d2041e152040920ac2c5ab5340bfc9d0561176abf10a147287ea90758575ac6a9f5ac9f390d0d5b23ee12af583383d994e22c0cf42383834bcd3ada1b3825a0664d8f3fb678261d57601ddf94a8a68a7c273a18c08aa99c7ad8c6c42eab67718843597ec9930457359dfdfbce024afc2dcf9348579a57d8d3490b2fa99f278f1c37d87dad9b221acd575192ffae1784f8e60ec7cee4068b6b988f0433d96d6a1b1865f4e155e9fe020279f434f3bf1bd117b717b92f6cd1cc9bea7d45978bcc3f24bda631a36910110a6ec06da35f8966c9279d130347594f13e9e07514fa370754d1424c0a1545c5070ef9fb2acd14233e8a50bfc5978b5bdf8bc1714731f798d21e2004117c61f2989dd44f0cf027b27d4019e81ed4b5c31db347c4a3a4d85048d7093cf16753d7b0d15e078f5c7a5205dc2f87e330a1f716738dce1c6180e9d02869b5546f1c4d2748f8c90d9693cba4e0079297d22fd61402dea32ff0eb69ebd65a5d0b687d87e3a8b2c42b648aa723c7c7daf37abcc4bb85caea2ee8f55bec20e913b3324ab8f5c3304f820d42ad1b9f2ffc1a3af9927136b4419e1e579ab4c2ae3c776d293d397d575df181e6cae0a4ada5d67ecea171cca3288d57c7bbdaee3befe745fb7d634f70386d873b90c4d6c6596bb65af68f9e5121e67ebf0d89d3c909ceedfb32ce9575a7758ff080724e1ab5d5f43074ecb53a479af21ed03d7b6899c36631c0166f9d47e5e1d4528a5d3d3f744029c4b1c190cbfbad06f5f83f7ad0429fa9a2719c56ffe3783460e166de2d8>'

export const I1_QUIC2 = '<b 0xc10000000114367096bb0fb3f58f3a3fb8aaacd61d63a1c8a40e14f7374b8a62dccba6431716c3abf6f5afbcfb39bd008000047c32e268567c652e6f4db58bff759bc8c5aaca183b87cb4d22938fe7d8dca22a679a79e4d9ee62e4bbb3a380dd78d4e8e48f26b38a1d42d76b371a5a9a0444827a69d1ab5872a85749f65a4104e931740b4dc1e2dd77733fc7fac4f93011cd622f2bb47e85f71992e2d585f8dc765a7a12ddeb879746a267393ad023d267c4bd79f258703e27345155268bd3cc0506ebd72e2e3c6b5b0f005299cd94b67ddabe30389c4f9b5c2d512dcc298c14f14e9b7f931e1dc397926c31fbb7cebfc668349c218672501031ecce151d4cb03c4c660b6c6fe7754e75446cd7de09a8c81030c5f6fb377203f551864f3d83e27de7b86499736cbbb549b2f37f436db1cae0a4ea39930f0534aacdd1e3534bc87877e2afabe959ced261f228d6362e6fd277c88c312d966c8b9f67e4a92e757773db0b0862fb8108d1d8fa262a40a1b4171961f0704c8ba314da2482ac8ed9bd28d4b50f7432d89fd800c25a50c5e2f5c0710544fef5273401116aa0572366d8e49ad758fcb29e6a92912e644dbe227c247cb3417eabfab2db16796b2fba420de3b1dc94e8361f1f324a331ddaf1e626553138860757fd0bf687566108b77b70fb9f8f8962eca599c4a70ed373666961a8cb506b96756d9e28b94122b20f16b54f118c0e603ce0b831efea614ad836df6cf9affbdd09596412547496967da758cec9080295d853b0861670b71d9abde0d562b1a6de82782a5b0c14d297f27283a895abc889a5f6703f0e6eb95f67b2da45f150d0d8ab805612d570c2d5cb6997ac3a7756226c2f5c8982ffbd480c5004b0660a3c9468945efde90864019a2b519458724b55d766e16b0da25c0557c01f3c11ddeb024b62e303640e17fdd57dedb3aeb4a2c1b7c93059f9c1d7118d77caac1cd0f6556e46cbc991c1bb16970273dea833d01e5090d061a0c6d25af2415cd2878af97f6d0e7f1f936247b394ecb9bd484da6be936dee9b0b92dc90101a1b4295e97a9772f2263eb09431995aa173df4ca2abd687d87706f0f93eaa5e13cbe3b574fa3cfe94502ace25265778da6960d561381769c24e0cbd7aac73c16f95ae74ff7ec38124f7c722b9cb151d4b6841343f29be8f35145e1b27021056820fed77003df8554b4155716c8cf6049ef5e318481460a8ce3be7c7bfac695255be84dc491c19e9dedc449dd3471728cd2a3ee51324ccb3eef121e3e08f8e18f0006ea8957371d9f2f739f0b89e4db11e5c6430ada61572e589519fbad4498b460ce6e4407fc2d8f2dd4293a50a0cb8fcaaf35cd9a8cc097e3603fbfa08d9036f52b3e7fcce11b83ad28a4ac12dba0395a0cc871cefd1a2856fffb3f28d82ce35cf80579974778bab13d9b3578d8c75a2d196087a2cd439aff2bb33f2db24ac175fff4ed91d36a4cdbfaf3f83074f03894ea40f17034629890da3efdbb41141b38368ab532209b69f057ddc559c19bc8ae62bf3fd564c9a35d9a83d14a95834a92bae6d9a29ae5e8ece07910d16433e4c6230c9bd7d68b47de0de9843988af6dc88b5301820443bd4d0537778bf6b4c1dd067fcf14b81015f2a67c7f2a28f9cb7e0684d3cb4b1c24d9b343122a086611b489532f1c3a26779da1706c6759d96d8ab>'

export const I1_ICLOUD = '<r 2><b 0x858000010001000000000669636c6f756403636f6d0000010001c00c000100010000105a00044d583737>'

/* Маска SIP-звонка из Zapret Manager (Apache-2.0, Copyright 2026 StressOzz). */
export const I1_SIP_CALL = '<b 0x494e56495445207369703a626f624062696c6f78692e636f6d205349502f322e300d0a5669613a205349502f322e302f55445020706333332e61746c616e74612e636f6d3b6272616e63683d7a39684734624b3737366173646864730d0a4d61782d466f7277617264733a2037300d0a546f3a20426f62203c7369703a626f624062696c6f78692e636f6d3e0d0a46726f6d3a20416c696365203c7369703a616c6963654061746c616e74612e636f6d3e3b7461673d313932383330313737340d0a43616c6c2d49443a20613834623463373665363637313040706333332e61746c616e74612e636f6d0d0a435365713a2033313431353920494e564954450d0a436f6e746163743a203c7369703a616c69636540706333332e61746c616e74612e636f6d3e0d0a436f6e74656e742d547970653a206170706c69636174696f6e2f7364700d0a436f6e74656e742d4c656e6774683a20300d0a0d0a>'
export const I2_SIP_CALL = '<b 0x5349502f322e302031303020547279696e670d0a5669613a205349502f322e302f55445020706333332e61746c616e74612e636f6d3b6272616e63683d7a39684734624b3737366173646864730d0a546f3a20426f62203c7369703a626f624062696c6f78692e636f6d3e0d0a46726f6d3a20416c696365203c7369703a616c6963654061746c616e74612e636f6d3e3b7461673d313932383330313737340d0a43616c6c2d49443a20613834623463373665363637313040706333332e61746c616e74612e636f6d0d0a435365713a2033313431353920494e564954450d0a436f6e74656e742d4c656e6774683a20300d0a0d0a>'

export const MASK_DOMAINS = [
  'www.apple.com',
  'www.google.com',
  'www.microsoft.com',
  'cdn.jsdelivr.net',
  'yandex.ru',
  'vk.com',
  'gosuslugi.ru',
] as const

const te = new TextEncoder()

function toU8(b: Bytes): Uint8Array {
  return b instanceof Uint8Array ? b : new Uint8Array(b as ArrayBuffer)
}

function toHex(b: Bytes): string {
  return Array.from(toU8(b), (x) => x.toString(16).padStart(2, '0')).join('')
}

function concatBuf(parts: Bytes[], before = 0, after = 0): ArrayBuffer {
  const arr = parts.map(toU8)
  const total = arr.reduce((n, p) => n + p.byteLength, before + after)
  const out = new Uint8Array(total)
  let off = before
  for (const p of arr) { out.set(p, off); off += p.byteLength }
  return out.buffer
}

function str8(data: string | Bytes | null): ArrayBuffer {
  if (!data) return new ArrayBuffer(1)
  const input = typeof data === 'string' ? te.encode(data) : toU8(data)
  const out = new Uint8Array(input.byteLength + 1)
  out[0] = input.byteLength
  out.set(input, 1)
  return out.buffer
}

function str16(data: string | Bytes | null): ArrayBuffer {
  if (!data) return new ArrayBuffer(2)
  const input = typeof data === 'string' ? te.encode(data) : toU8(data)
  const out = new Uint8Array(input.byteLength + 2)
  new DataView(out.buffer).setUint16(0, input.byteLength, false)
  out.set(input, 2)
  return out.buffer
}

function varint(x: number): ArrayBuffer {
  if (x < 0x40) return new Uint8Array([x]).buffer
  if (x < 0x4000) {
    const out = new Uint8Array(2)
    new DataView(out.buffer).setUint16(0, x, false)
    out[0] |= 0x40
    return out.buffer
  }
  if (x < 0x40000000) {
    const out = new Uint8Array(4)
    new DataView(out.buffer).setUint32(0, x, false)
    out[0] |= 0x80
    return out.buffer
  }
  const out = new Uint8Array(8)
  new DataView(out.buffer).setBigUint64(0, BigInt(x), false)
  out[0] |= 0xc0
  return out.buffer
}

function varintLen(x: number): number {
  return x < 0x40 ? 1 : x < 0x4000 ? 2 : x < 0x40000000 ? 4 : 8
}

function xorBuf(dst: Bytes, src: Bytes, dstOff: number, srcOff: number, len: number) {
  const d = toU8(dst), s = toU8(src)
  for (let i = 0; i < len; i++) d[dstOff + i] ^= s[srcOff + i]
}

async function hmac(key: CryptoKey | ArrayBuffer, data: BufferSource): Promise<ArrayBuffer> {
  const k = key instanceof CryptoKey
    ? key
    : await globalThis.crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return globalThis.crypto.subtle.sign('HMAC', k, data)
}

let cachedSaltKey: CryptoKey | null = null
async function deriveSecret(key: CryptoKey | ArrayBuffer, length: number, label: string, context = ''): Promise<ArrayBuffer> {
  const data = concatBuf([str8('tls13 ' + label), str8(context), new Uint8Array([0x01])], 2)
  new DataView(data).setUint16(0, length, false)
  return (await hmac(key, data)).slice(0, length)
}

async function quicInitial(dcid: Uint8Array<ArrayBuffer>, pkn: Uint8Array<ArrayBuffer>, payload: ArrayBuffer): Promise<ArrayBuffer> {
  const baseHeaderLen = 8 + dcid.byteLength + pkn.byteLength
  const lenSize = varintLen(pkn.byteLength + payload.byteLength + 16)
  const pad = pkn.byteLength + payload.byteLength + 16 < 20 ? 20 - pkn.byteLength - payload.byteLength - 16 : 0
  void (baseHeaderLen + lenSize)
  const header = concatBuf([
    new Uint8Array([0xc0 | (pkn.byteLength - 1), 0, 0, 0, 1]),
    str8(dcid),
    str8(null),
    str8(null),
    varint(pkn.byteLength + payload.byteLength + pad + 16),
    pkn,
  ])
  if (!cachedSaltKey) cachedSaltKey = await globalThis.crypto.subtle.importKey('raw', QUIC_SALT, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const initSecret = await hmac(cachedSaltKey, dcid)
  const clientSecret = await deriveSecret(initSecret, 32, 'client in')
  const quicKey = await deriveSecret(clientSecret, 16, 'quic key')
  const quicIv = await deriveSecret(clientSecret, 12, 'quic iv')
  const quicHp = await deriveSecret(clientSecret, 16, 'quic hp')
  xorBuf(quicIv, pkn, 12 - pkn.byteLength, 0, pkn.byteLength)
  const aesGcm = await globalThis.crypto.subtle.importKey('raw', quicKey, { name: 'AES-GCM', length: 128 }, false, ['encrypt'])
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: quicIv, additionalData: header, tagLength: 128 },
    aesGcm,
    concatBuf([payload], 0, pad),
  )
  const aesCbc = await globalThis.crypto.subtle.importKey('raw', quicHp, { name: 'AES-CBC', length: 128 }, false, ['encrypt'])
  const sample = encrypted.slice(4 - pkn.byteLength, 20 - pkn.byteLength)
  const mask = new Uint8Array(await globalThis.crypto.subtle.encrypt({ name: 'AES-CBC', iv: new ArrayBuffer(16) }, aesCbc, sample))
  mask[0] &= 0x0f
  xorBuf(header, mask, 0, 0, 1)
  xorBuf(header, mask, header.byteLength - pkn.byteLength, 1, pkn.byteLength)
  return concatBuf([header, encrypted])
}

function cryptoFrame(data: ArrayBuffer, offset = 0): ArrayBuffer {
  return concatBuf([new Uint8Array([0x06]), varint(offset), varint(data.byteLength), data])
}

function clientHelloSni(sni: string): ArrayBuffer {
  const random = new Uint8Array(32)
  globalThis.crypto.getRandomValues(random)
  const sniBuf = str16(sni)
  const extContent = concatBuf([sniBuf], 3)
  const ev = new DataView(extContent)
  ev.setUint16(0, sniBuf.byteLength + 1, false)
  ev.setUint8(2, 0)
  const ext = concatBuf([extContent], 4)
  const xv = new DataView(ext)
  xv.setUint16(0, 0, false)
  xv.setUint16(2, extContent.byteLength, false)
  const payload = concatBuf([new Uint8Array([0x03, 0x03]), random, new Uint8Array([0, 0, 0, 0]), str16(ext)], 4)
  const pv = new DataView(payload)
  pv.setUint32(0, payload.byteLength - 4, false)
  pv.setUint8(0, 0x01)
  return payload
}

/** Собирает полноценный QUIC Initial пакет под заданный SNI-домен в формате `<b 0x...>`. */
export async function generateQuicI1(domain: string): Promise<string> {
  const sni = domain.trim().toLowerCase()
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(sni) || sni.length > 253)
    throw new Error('Укажите корректный домен для QUIC SNI, например www.apple.com.')
  const dcid = new Uint8Array(1)
  globalThis.crypto.getRandomValues(dcid)
  const ch = clientHelloSni(sni)
  const h8 = new Uint8Array(ch)
  let p2s = 38
  while (p2s < h8.length && h8[p2s] === 0) p2s++
  const payload = concatBuf([cryptoFrame(ch.slice(0, 1), 0), cryptoFrame(ch.slice(p2s), p2s)])
  const packet = await quicInitial(dcid, new Uint8Array([0]), payload)
  return `<b 0x${toHex(packet)}>`
}

function randInt(min: number, max: number): number {
  const buf = new Uint32Array(1)
  globalThis.crypto.getRandomValues(buf)
  return min + (buf[0] % (max - min + 1))
}

function randChars(alphabet: string, len: number): string {
  const buf = new Uint8Array(len)
  globalThis.crypto.getRandomValues(buf)
  return Array.from(buf, (b) => alphabet[b % alphabet.length]).join('')
}

/** DNS-запрос типа A с EDNS0 padding (RFC 7830). */
export function generateDnsI1(domain: string): string {
  const host = (domain.trim().toLowerCase() || MASK_DOMAINS[randInt(0, MASK_DOMAINS.length - 1)]).replace(/^\.+|\.+$/g, '')
  const qname: number[] = []
  for (const label of host.split('.')) {
    if (!label || label.length > 63) throw new Error('Некорректный домен для DNS-маски.')
    qname.push(label.length, ...Array.from(te.encode(label)))
  }
  qname.push(0, 0, 1, 0, 1)
  const pad = randInt(60, 180)
  const opt = [0, 0, 41, 16, 0, 0, 0, 0, 0, (pad + 4) >> 8, (pad + 4) & 255, 0, 12, pad >> 8, pad & 255]
  return `<r 2><b 0x01000001000000000001${qname.concat(opt).map((x) => x.toString(16).padStart(2, '0')).join('')}><r ${pad}>`
}

/** STUN Binding Request с атрибутом SOFTWARE (RFC 5389). */
export function generateStunI1(): string {
  const len = randInt(4, 8) * 4
  const sw = randChars('abcdefghijklmnopqrstuvwxyz0123456789', len)
  const swHex = Array.from(te.encode(sw), (x) => x.toString(16).padStart(2, '0')).join('')
  return `<b 0x0001${(len + 4).toString(16).padStart(4, '0')}2112a442><r 12><b 0x8022${len.toString(16).padStart(4, '0')}${swHex}>`
}

/** SIP OPTIONS запрос. */
export function generateSipI1(domain: string): string {
  const host = domain.trim().toLowerCase() || MASK_DOMAINS[randInt(0, MASK_DOMAINS.length - 1)]
  const msg = [
    `OPTIONS sip:${host} SIP/2.0`,
    `Via: SIP/2.0/UDP 192.168.${randInt(0, 255)}.${randInt(2, 254)}:5060;branch=z9hG4bK${randChars('abcdefghijklmnopqrstuvwxyz0123456789', 10)}`,
    `From: <sip:${randChars('abcdefghijklmnopqrstuvwxyz0123456789', 8)}@${host}>;tag=${randInt(100000, 999999)}`,
    `To: <sip:${host}>`,
    `Call-ID: ${randChars('abcdefghijklmnopqrstuvwxyz0123456789', 16)}@${host}`,
    `CSeq: ${randInt(1000, 9999)} OPTIONS`,
    'Max-Forwards: 70',
    'User-Agent: PJSIP/2.13',
    'Content-Length: 0',
    '',
    '',
  ].join('\r\n')
  return `<b 0x${toHex(te.encode(msg))}>`
}
