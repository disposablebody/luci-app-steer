import { brand, byCatalogId, serviceFor } from './catalog'
import type { Device, Item, Rule, RuntimeOutput, Snapshot } from './rpc'

export const refs = (x?: string | string[]) => Array.isArray(x) ? x : x ? [x] : []
const names = new Map(Object.entries({ masha:'Маша', tv:'Телевизор', 'br-lan':'Домашняя сеть', ads:'Реклама', direct:'Напрямую', block:'Блокировка', warp:'WARP', vpn_nl:'VPN · Нидерланды', vpn_de:'VPN · Германия', ui_cat_instagram:'Instagram', ui_cat_facebook:'Facebook', ui_cat_openai:'ChatGPT', ui_cat_whatsapp:'WhatsApp' }))
export function label(id: string | undefined, info?: {name?:string; label?:string}) {
  if (!id) return 'Не выбран'
  const printed = id.replace(/^ui_(cat|list)_/, '').replace(/[_.-]+/g, ' ')
  const custom = id.match(/^ui_list_custom(?:_(\d+))?$/)
  return info?.label || info?.name || (custom ? `Свой список${custom[1] ? ` ${custom[1]}` : ''}` : names.get(id)) || printed.charAt(0).toUpperCase()+printed.slice(1)
}
export function outputKind(kind?: string) {
  if (kind === 'direct') return 'Напрямую'
  if (kind === 'block') return 'Блок'
  if (kind === 'warp' || kind === 'warpbox') return 'WARP'
  if (kind === 'group') return 'Группа выходов'
  return kind ? 'Туннель' : 'Выход'
}
export function outputState(output?: RuntimeOutput) {
  if (!output) return { text:'Нет данных', tone:'idle' } as const
  if (output.unavailable || output.failed || output.up === false) return { text:'Недоступен', tone:'bad' } as const
  if (output.kind === 'block') return { text:'Блокирует', tone:'warn' } as const
  if (output.kind === 'direct') return { text:'Напрямую', tone:'good' } as const
  if (output.up === true) return { text:'Работает', tone:'good' } as const
  return { text:'Без оценки', tone:'idle' } as const
}
export function who(rule: Rule, clients: Item[], devices: Device[] = []) {
  const people = refs(rule.for).filter(x=>x!=='lan')
  return people.length ? people.map(x=>label(x, clients.find(y=>y.id===x) ?? devices.find(y=>y.id===x))).join(', ') : 'Все устройства'
}
export type Destination = { key:string; name:string; mark?:string; color?:string; service?:string }
export function destination(id: string, snapshot: Snapshot): Destination {
  if (id === 'all') return { key:id, name:'Весь трафик' }
  const item = snapshot.lists.find(x=>x.id===id)
  const s = serviceFor(id,snapshot.lists)
  if (id === 'ui_cat_instagram') return { key:id, name:'Instagram', mark:'IG', color:'#b82c7a', service:s?.id }
  if (id === 'ui_cat_openai' && !s) return { key:id, name:'ChatGPT', mark:'AI', color:'#14856f' }
  return { key:id, name:item?.label || item?.name || names.get(id) || s?.name || label(id), ...(s ? { ...brand(s), service:s.id } : {}) }
}
export function selectedDestinations(rule: Rule, services: string[], snapshot: Snapshot): Destination[] {
  return [...refs(rule.to).map(ref=>destination(ref,snapshot)), ...services.flatMap(id=>{
    const s = byCatalogId.get(id)
    return s ? [{ key:id, name:s.name, ...brand(s), service:id }] : []
  })]
}
