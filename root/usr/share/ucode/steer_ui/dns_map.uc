'use strict';
import {decode,fail,core_version,since} from 'steer_ui.platform';

const invalid=()=>fail('invalid_args','Проверьте полное доменное имя, IP-адрес, канал и параметры страницы.');
const disabled=()=>fail('dnsmap.disabled','Выдача связок DNS отключена.');
const unavailable=()=>fail('dnsmap','Не удалось получить страницу связок DNS. Попробуйте обновить список.');
function word(s,max) {
    return type(s)=='string' && length(s)>0 && length(s)<=max && index(s,chr(0))<0 && !match(s,/[[:cntrl:]]/);
}
function cursor(s) { return word(s,64) && match(s,/^[a-zA-Z0-9_][a-zA-Z0-9._-]*$/); }
function address(s,family) {
    if (!word(s,45) || match(s,/[^0-9a-fA-F.:]/)) return false;
    const ip=iptoarr(s);
    return ip && (!family || length(ip)==(family==4 ? 4 : 16));
}
function domain(s) {
    return word(s,253) && !match(s,/[[:space:]]/) && !length(filter(split(s,'.'),part=>!length(part) || length(part)>63));
}
export function dns_map(p,s,a) {
    if (!since(core_version(p),7)) return fail('upgrade','Для связок DNS нужен Steer от 2.7.0.');
    if (!s.spec) return fail('no_source',s.spec_error);
    if (s.spec.dns?.export_map===false) return disabled();
    const limit=a?.limit ?? 64;
    if (type(limit)!='int' || limit<1 || limit>128) return invalid();
    const args=['dns-map','--limit',''+limit];
    for (let k in ['name','ip','channel','cursor']) {
        if (!(k in a)) continue;
        let v=a[k];
        if (!word(v,254) || index(v,'--')===0) return invalid();
        if (k=='name') {
            v=replace(v,/\.$/,'');
            if (match(v,/[^\x01-\x7f]/)) v=p.idn(v);
            if (!domain(v) || match(v,/[^a-zA-Z0-9_.*-]/)) return invalid();
        }
        if ((k=='ip' && !address(v)) || (k=='channel' && (!word(v,31) || match(v,/["\\]/))) ||
            (k=='cursor' && !cursor(v))) return invalid();
        push(args,'--'+k,v);
    }
    const r=p.exec(args);
    if (r.code!==0) {
        if (match(r.text ?? '',/dnsmap\.disabled|выдача отключена|dns\.export_map/)) return disabled();
        return r.code===2 ? invalid() : unavailable();
    }
    const v=decode(r.text);
    if (s.rev!==p.rev() || v?.schema!==1 || type(v.running)!='bool' || type(v.entries)!='array' ||
        length(v.entries)>limit || !('next' in v) || (v.next!==null && (!cursor(v.next) || v.next===a.cursor)) ||
        (!v.running && (length(v.entries) || v.next))) return unavailable();
    const entries=[];
    for (let row in v.entries) {
        if (type(row)!='object') return unavailable();
        const name=row.name, ip=row.ip, family=row.family, src=row.source, ttl=row.ttl,
            backend=row.backend, channel=row.channel, out=row.out;
        if (!domain(name) || (family!==4 && family!==6) || !address(ip,family) ||
            !('channel' in row && 'out' in row && 'ttl' in row && 'backend' in row) ||
            (channel!==null && !word(channel,31)) || (out!==null && !word(out,31)) ||
            (src==='real-ip' ? type(ttl)!='int' || ttl<0 || ttl>4294967295 || backend!==null :
                src!=='fake-ip' || ttl!==null || !address(backend,family))) return unavailable();
        push(entries,{name,ip,family,source:src,ttl,backend,channel,out});
    }
    return {ok:true,schema:1,running:v.running,entries,next:v.next};
};
