import { byCatalogId } from './catalog'
import { refs } from './presentation'
import type { Draft } from './components/Editor'
import type { Device, Dns, DraftOp, Rule, Snapshot } from './rpc'

const fields = ['name','enabled','for','to','out','scope','resolve','family','on_family_unavailable','quic','torrent','dns'] as const
const dnsFields = ['url','out','ips','bootstrap','fragment','servers','mode'] as const
const equal = (a: unknown,b: unknown) => JSON.stringify(a) === JSON.stringify(b)
function objectDns(x: unknown): x is Dns { return x != null && typeof x === 'object' }
export function draftOps(snapshot: Snapshot, rows: Draft[], removed: number[], order: number[], devices: Device[]): DraftOp[] {
  const ops: DraftOp[] = [], lists = new Set(snapshot.lists.map(x=>x.id)), addedDevices = new Set<string>()
  const allocate = (stem:string) => {
    const base=stem.toLowerCase().replace(/[^a-z0-9_]/g,'_').slice(0,24)
    let candidate=base
    for(let i=2;lists.has(candidate);i++) candidate=`${base}_${i}`
    lists.add(candidate); return candidate
  }
  for(const d of rows) {
    if(d.urls.some(x=>x.enabled&&x.url.trim())) throw Error('Списки по URL пока нужно загрузить на роутер отдельно. Уберите URL из черновика и выберите установленный список.')
    const rule={...d.rule}, before=snapshot.rules.find(x=>x.index===rule.index)
    const options:Record<string,unknown>={}
    if(d.listFields.proto) options.proto=d.listFields.proto
    if(d.listFields.ports.trim()) options.ports=d.listFields.ports.trim().split(/[\s,]+/).map(x=>/^\d+$/.test(x)?Number(x):x)
    if(d.listFields.override_port) options.override_port=Number(d.listFields.override_port)
    const extra:string[]=[]
    for(const id of d.services) {
      const service=byCatalogId.get(id)
      if(!service) continue
      const key=allocate('ui_cat_'+service.file.split('/').at(-1)?.replace(/\.(srs|lst)(\.lst)?$/,''))
      ops.push({op:'add_list',id:key,kind:'catalog',catalog:id,options}); extra.push(key)
    }
    if(d.manual.trim()) {
      const key=allocate('ui_list_custom')
      ops.push({op:'add_list',id:key,kind:'manual',text:d.manual,options}); extra.push(key)
    }
    if(extra.length) rule.to=[...refs(rule.to).filter(x=>x!=='all'),...extra]
    if(!refs(rule.to).length || !rule.out) throw Error('Укажите, какой трафик обрабатывает правило и куда его направлять.')
    if(Array.isArray(rule.for) && !rule.for.length) rule.for=undefined
    for(const id of refs(rule.for)) {
      if(devices.some(d=>d.id===id&&d.selectable)&&!snapshot.clients.some(c=>c.id===id)&&!addedDevices.has(id)) {
        addedDevices.add(id); ops.push({op:'add_client',id,device:id})
      }
    }
    const set:Record<string,unknown>={}, unset:string[]=[]
    let dnsPatch:{set:Record<string,unknown>;unset:string[]} | undefined
    for(const k of fields) {
      const value=rule[k], old=before?.[k]
      if(equal(value,old)) continue
      if(k==='dns' && objectDns(value)) {
        const wasObject=objectDns(old)
        const changes:Record<string,unknown>={}, gone:string[]=[]
        for(const f of dnsFields) {
          const removeHiddenUrl = wasObject && f==='url' && old.urlRedacted && 'servers' in value && !('servers' in old)
          if(wasObject&&equal(value[f],old[f])&&!removeHiddenUrl)continue
          if(value[f]!==undefined&&value[f]!=='')changes[f]=value[f]
          else if(wasObject&&(old[f]!==undefined||(f==='url'&&old.urlRedacted)))gone.push(f)
        }
        if(wasObject) { if(Object.keys(changes).length||gone.length) dnsPatch={set:changes,unset:gone} }
        else set.dns=changes
      } else if(value===undefined||value===null||value==='') unset.push(k)
      else set[k]=value
    }
    if(before && Object.keys(set).length===1 && typeof set.enabled==='boolean' && !unset.length && !dnsPatch)
      ops.push({op:'enable',id:rule.index,enabled:set.enabled})
    else if(!before || Object.keys(set).length || unset.length || dnsPatch) ops.push({op:before?'set':'add',id:rule.index,set,unset,dnsPatch})
  }
  for(const id of removed) ops.push({op:'remove',id})
  const original=[...snapshot.rules.filter(r=>!removed.includes(r.index)).map(r=>r.index),...rows.filter(x=>x.rule.index<0).map(x=>x.rule.index)]
  if(!equal(original,order)) ops.push({op:'reorder',order})
  return ops
}
