import type { Obj, Spec } from './rpc'

export const limits = [['cache-limit', 'Предел сайтов'], ['family-limit', 'Предел семейств'], ['predict-limit', 'Предел предсказаний'], ['queue-len', 'Длина очереди']] as const
export function configError(o: Obj) {
  for (const [k, label] of limits) {
    const n = o[k]; if (n === undefined) continue
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || (k === 'queue-len' ? n < 1 || n > 1048576 : n !== 0 && n < 16))
      return `${label}: ${k === 'queue-len' ? 'целое число от 1 до 1048576' : '0 или целое число от 16'}.`
  }
  const urls = o['probe-resource'] ?? []
  if (!Array.isArray(urls) || urls.length > 4 || (o['watch-active'] && !urls.length)) return 'Для проверки укажите от одного до четырёх HTTPS-адресов.'
  const seen = new Set<string>()
  for (const s of urls) {
    try {
      if (typeof s !== 'string' || !/^https:\/\/[^/\s?#]+\/[^\s]*$/.test(s)) throw Error()
      const u = new URL(s); if (seen.has(u.host)) return 'Для одной пары хост/порт допустим только один ресурс.'
      seen.add(u.host)
    } catch { return 'Нужен HTTPS-адрес с путём, например https://example.org/health.' }
  }
  return ''
}
export function recheckDraftError(d: Spec) {
  for (const [name, o] of Object.entries(d.outputs ?? {})) {
    if (o.kind !== 'recheck') continue
    const err = configError(o); if (err) return `${name}: ${err}`
    const empty = d.rules?.find(r => r.out === name && Array.isArray(r.to) && !r.to.length)
    if (empty) return `Выберите сервисы в правиле «${empty.name ?? name}» или явно укажите «Весь трафик».`
  }
  return ''
}
