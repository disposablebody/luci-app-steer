import { coreAtLeast, str } from './model'
import type { Obj, Spec, State } from './rpc'
import { clone } from './diff'

export const xsTrust = ['provider_root', 'certificate', 'tls_mode', 'tls_name', 'tls_ca_file']
export const xsKeys = ['conf', 'stream', 'stream_port', 'bootstrap_file', 'transport', 'node', 'fixed_endpoint', 'receive_kbps', ...xsTrust]

export function xsUpgrade(state: State | null) {
  if (!coreAtLeast(state?.core.version, '2.6.0')) return 'Для xsteer 2 обновите Steer до 2.6.0 или новее.'
  if (!coreAtLeast(state?.plugins.xsteer, '2.6.0')) return 'Установите плагин xsteer 2.6.0 или новее и net1 от 1.12.0.'
  return ''
}

export function xsError(o: Obj) {
  if (o.stream_port !== undefined && !o.stream) return 'Укажите порт только для потока поверх TCP.'
  if (o.node === 'auto' || (o.node !== undefined && !/^([A-Z]{2}|[a-z0-9][a-z0-9.-]{1,252})$/.test(str(o.node)))) return 'Нужно имя ноды или код страны из двух заглавных букв. Для автовыбора очистите поле.'
  if (xsTrust.some(k => k in o)) {
    if (o.provider_root !== '***' && !/^[A-Za-z0-9+/]{43}=$/.test(str(o.provider_root))) return 'Нужен корневой ключ в base64 (44 знака).'
    if (o.certificate !== '***' && !/^(?:[a-fA-F0-9]{2}){128,1143}$/.test(str(o.certificate))) return 'Нужен сертификат в hex (256–2286 знаков).'
    if (o.tls_mode === 'legacy' ? o.tls_name || o.tls_ca_file : !o.tls_name || /[\s/*@]/.test(str(o.tls_name))) return 'Задайте имя TLS или выберите legacy без имени и файла CA.'
  }
  return ''
}

// Also mask values entered since the last state request in the full-spec editor.
export function xsMasked(spec: Spec | null) {
  const copy = clone(spec)
  for (const o of Object.values(copy?.outputs ?? {})) {
    if (o.kind === 'xsteer') for (const key of ['provider_root', 'certificate']) if (key in o) o[key] = '***'
  }
  return copy
}
export function xsRestore(next: Spec, draft: Spec) {
  for (const [name, o] of Object.entries(next.outputs ?? {})) {
    const prev = draft.outputs?.[name]
    if (o.kind === 'xsteer' && prev?.kind === 'xsteer') {
      for (const key of ['provider_root', 'certificate']) if (o[key] === '***' && key in prev) o[key] = prev[key]
    }
  }
}
