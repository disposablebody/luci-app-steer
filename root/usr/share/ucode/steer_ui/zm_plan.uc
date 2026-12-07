'use strict';
import * as fs from 'fs';
import {catalog} from 'steer_ui.catalog';
import {decode,https,MiB,safe_rel} from 'steer_ui.platform';
import {zm_paths,zm_file,below} from 'steer_ui.zm_source';

const kinds=['interface','tunnel','group','direct'];
const protocols=['vless','hysteria2','trojan','shadowsocks','socks','http','vmess'];
const fields={srs:'srs',domains_file:'domains',prefixes_file:'prefixes'};
const flags={autorestart:'zm-steer',warp_repair:'zm-wfix',subscriptions:'zm-subupd',ping:'zm-subping',lists:'zm-stlists'};
const names=/^[a-zA-Z0-9_.-]{1,15}$/;
const version=/^[vV]?[0-9]{1,4}(\.[0-9]{1,4}){1,4}$/;
function array(v) { return type(v)=='array' ? v : v==null ? [] : [v]; }
function nlines(v) { return length(filter(split(v ?? '',/\r?\n/),line=>trim(line) && !match(line,/^\s*#/))); }
function vpn_id(id) { return match(id,/^(zm_vpn|zmv)([0-9]*)(_|$)/)?.[2]; }
function sec_id(n) { return n ? 's'+n : 'main'; }
function safe_id(id,prefix) { return (match(id,/^[a-z]/) ? '' : prefix+'_')+substr(replace(lc(id),/[^a-z0-9]+/g,'_'),0,24); }
function unique(used,id) { let key=id,n=1; while (key in used) key=id+(++n); used[key]=true; return key; }
function label(id) {
    // Never echo raw labels, service IDs from user catalogs, node names, or client identifiers.
    return match(id,/^(zm_(warp[0-9]*|vpn[0-9]*|if[0-9]*|direct|fo[0-9]+)|zmv[0-9]*_(vless|hy2|trojan|ss|socks|http|vmess)|zmwarp[0-9]*)$/) ? id : null;
}
function only(v,allowed) { return type(v)=='object' && !length(filter(keys(v),k=>index(allowed,k)<0)); }
function pick(v,valid) { return index(valid,v)>=0 ? v : null; }
function service(id) { return replace(id,/^s[2-9]_/,''); }
function list_type(id) {
    const s=service(id);
    return s=='zm_excl' ? 'exclude' : s=='custom' || match(s,/^own_/) ? 'custom' : match(s,/^t_/) ? 'tachyon' : 'service';
}
function vpn_dir(z,n) { return n ? z.state+'/sec/s'+n : z.state; }

export function inventory(p,s) {
    const z=zm_paths(p), a=s.spec, outputs=[], sections={}, lists={}, emit={};
    const file=(path,max)=>zm_file(p,path,max);
    function section(id) {
        if (!(id in sections)) {
            const dir=id=='main' ? z.state : z.state+'/sec/'+id;
            const requested=trim(file(dir+'/exit',32) ?? file(dir+'/kind',32) ?? '');
            sections[id]={id,kind:pick(requested,['warp','vpn','iface','none']),
                selected:nlines(file(dir+'/services')), devices:nlines(file(dir+'/devices')), effective_rules:0,
                scoped_rules:0, all_rules:0, inventory_only:0};
        }
        return sections[id];
    }
    if (a) section('main');
    for (let id in sort(fs.lsdir(z.state+'/sec') ?? [])) if (match(id,/^s[2-9]$/)) section(id);
    const out_ids=keys(a?.outputs ?? {});
    for (let id in out_ids) {
        const o=a.outputs[id], vpn=vpn_id(id), name=label(id) ?? 'output_'+(length(outputs)+1);
        const warp=!!match(id,/^zm_?warp[0-9]*$/);
        const src=o?.kind=='tunnel' && vpn!==null ? file(vpn_dir(z,vpn)+'/sub.url',8192) : null;
        const device=o?.kind=='interface' && type(o.device)=='string' && match(o.device,names) ? o.device : null;
        const sfx=match(id,/^zm_if([2-9])$/)?.[1];
        if (vpn!==null || sfx) section(sec_id(sfx ?? vpn)).kind ??= vpn!==null ? 'vpn' : 'iface';
        push(outputs,{id:name,kind:pick(o?.kind,kinds) ?? 'other',device,warp,protocol:pick(o?.protocol,protocols),
            subscription:o?.kind!='tunnel' ? null : src ? 'url' : 'manual',members:length(array(o?.members)),
            on_fail:pick(o?.on_fail,['direct','drop'])});
    }
    for (let id in keys(a?.lists ?? {})) {
        const k=list_type(id); lists[k]=(lists[k] ?? 0)+1;
        const sec=sec_id(match(id,/^s([2-9])_/)?.[1]);
        emit[sec] ??= {}; emit[sec][service(id)]=true;
    }
    let scoped=0,all=0,direct=0,realip=0,dns=0;
    const torrent={},quic={};
    for (let r in array(a?.rules)) {
        if (length(array(r?.for))) scoped++;
        if (index(array(r?.to),'all')>=0) all++;
        if (a?.outputs?.[r?.out]?.kind=='direct' || r?.out=='direct') direct++;
        if (r?.resolve=='realip') realip++;
        if (r?.dns) dns++;
        for (let field in ['torrent','quic']) {
            const counts=field=='torrent' ? torrent : quic;
            if (pick(r?.[field],['allow','direct','block'])) counts[r[field]]=(counts[r[field]] ?? 0)+1;
        }
        const t=array(r?.to)[0];
        const n=(type(t)=='string' ? match(t,/^s([2-9])_/)?.[1] : null) ??
            (type(r?.name)=='string' ? match(r.name,/^s([2-9])_all_/)?.[1] : null);
        if (t!='zm_excl') {
            const row=section(sec_id(n));
            row.effective_rules++;
            if (length(array(r?.for))) row.scoped_rules++;
            if (t=='all') row.all_rules++;
        }
    }
    for (let id in keys(sections)) {
        const dir=id=='main' ? z.state : z.state+'/sec/'+id;
        for (let l in split(file(dir+'/services') ?? '',/\r?\n/)) {
            l=trim(l); if (l && !match(l,/^#/) && !(l in (emit[id] ?? {}))) sections[id].inventory_only++;
        }
    }
    if (sections.main && !sections.main.kind) {
        sections.main.kind='zm_vpn' in (a.outputs ?? {}) ? 'vpn' : 'zm_if' in (a.outputs ?? {}) ? 'iface' : 'zm_warp' in (a.outputs ?? {}) ? 'warp' : null;
    }
    const cron=file(z.cron) ?? '', jobs={};
    const cron_lines=filter(map(split(cron,'\n'),line=>trim(line)),line=>line && substr(line,0,1)!='#');
    for (let k in keys(flags)) jobs[k]=!!length(filter(cron_lines,line=>match(line,regexp('# '+flags[k]+'$'))));
    jobs.hotplug=!!fs.lstat(z.hook);
    const backend=file(z.backend), zmv=match(backend ?? '',/(^|\n)ZM_VERSION="([0-9.]+)"(\r?\n|$)/)?.[2];
    const core=decode(p.exec(['version','--json']).text)?.core;
    const ttl=a?.dns?.cache_ttl?.min;
    return {source:s.source,detected:s.source=='zm',spec_version:type(a?.version)=='int' ? a.version : null,
        zm_version:match(zmv ?? '',version) ? zmv : null,core_version:type(core)=='string' && match(core,version) ? core : null,
        outputs,sections:values(sections),rules:{total:length(array(a?.rules)),scoped,all,direct},lists,clients:length(keys(a?.clients ?? {})),
        lan:{devices:length(array(a?.lan?.devices)),extra:nlines(file(z.state+'/lan.extra'))},
        policies:{dns_rules:dns,realip_rules:realip,ttl_min:type(ttl)=='int' ? ttl : null,torrent,quic},jobs};
};

function rule_name(r,original,list_names) {
    const list=array(r.to)[0];
    if (list=='zm_excl') return 'exclude';
    if (list=='all') return original.outputs?.[r.out]?.kind=='direct' ? 'bypass' : 'all_traffic';
    const mapped=list_names[list];
    return mapped && index(mapped,'cat_')===0 ? substr(mapped,4) || 'rule' : 'rule';
}

// Paths in the effective JSON, not the current selection files, define what
// actually works on the router (including fallback groups and narrowed SRS).
export function plan(p,s) {
    const z=zm_paths(p), original=s.spec, data=decode(s.raw), items=[], files={}, inputs={}, urls={}, checks={},
        out_names={}, list_names={}, client_names={}, out_used={all:true,lan:true}, list_used={all:true,lan:true}, rule_used={};
    let bytes=0, count=0, blocked=false;
    const note=(kind,id,status,code)=>push(items,{kind,id,status,code});
    function stop(kind,id,code) { blocked=true; note(kind,id,'skipped',code); }
    function capture(path,max) {
        if (path in inputs) return inputs[path];
        const text=zm_file(p,path,max);
        if (text!==null && ((bytes+=length(text))>32*MiB || ++count>2048)) die('limit');
        inputs[path]=text; return text;
    }
    function add(path,text) {
        if (path in files) { if (text!==files[path]) die('conflict'); return; }
        files[path]=text;
    }
    function refs(obj,field,dict) {
        const v=obj?.[field];
        if (type(v)=='array') obj[field]=map(v,k=>dict[k] ?? k);
        else if (type(v)=='string' && v in dict) obj[field]=dict[v];
    }
    if (!only(data,['version','lan','clients','outputs','lists','rules','dns']) || data.version!==2 || type(data.outputs)!='object' || type(data.rules)!='array' ||
        (data.lists!=null && type(data.lists)!='object') || (data.clients!=null && type(data.clients)!='object')) {
        stop('configuration','spec','unsupported_spec'); return {blocked,items};
    }
    for (let k in keys(data.outputs)) {
        const o=data.outputs[k], n=vpn_id(k), warp=!!match(k,/^zm_?warp[0-9]*$/);
        if (!only(o,['kind','ipv6','on_fail','device','protocol','subscription','over','insecure','nodes','exclude_name','pick','members','tolerance','interval']) || !pick(o.kind,kinds)) { stop('output','output_'+(length(keys(out_names))+1),'unsupported_output'); continue; }
        const id=o.kind=='direct' ? 'direct' : o.kind=='interface' && type(o.device)=='string' && match(o.device,names) ? safe_id(o.device,'out') :
            warp ? 'warp' : o.kind=='tunnel' && pick(o.protocol,protocols) ? (n ? 'vpn_'+n+'_' : '')+o.protocol :
            o.kind=='group' && n!==null ? (n ? 'vpn_'+n : 'vpn') : o.kind=='group' ? 'reserve' : 'output';
        out_names[k]=unique(out_used,id);
    }
    if (blocked) return {blocked,items};
    const outputs={}, sub_paths={};
    for (let k in keys(data.outputs)) {
        const o=data.outputs[k], id=out_names[k];
        refs(o,'over',out_names); refs(o,'members',out_names); refs(o,'default',out_names);
        let code=o.kind=='interface' ? 'netifd_unchanged' : 'name_changed';
        if (o.kind=='tunnel') {
            const n=vpn_id(k), dir=n!==null && match(n,/^([2-9])?$/) ? vpn_dir(z,n) : null;
            if (!dir || o.subscription!==dir+'/sub.txt' || !pick(o.protocol,protocols)) { stop('output',id,'unsupported_subscription'); continue; }
            const content=capture(o.subscription,16*MiB), url_path=dir+'/sub.url';
            if (!content || (fs.lstat(url_path) && capture(url_path,8192)===null)) { stop('output',id,'missing_subscription'); continue; }
            const url=trim(split(capture(url_path,8192) ?? '',/\r?\n/)[0]);
            const group=out_names['zm_vpn'+n];
            const path=sub_paths[dir] ??= 'sub/'+(group ?? id);
            add(path,content); o.subscription=path;
            if (https(url)) { urls[path]=url; code='subscription_cache'; }
            else code=url ? 'subscription_cache_only' : 'manual_nodes';
        }
        outputs[id]=o; note('output',id,'changed',code);
    }
    data.outputs=outputs;
    const cat=catalog(p), entries=cat.ok ? cat.entries : [], sets={}, builtin={};
    for (let line in split(capture(z.state+'/catalog.idx') ?? '','\n')) {
        const f=split(trim(line),'|'); if (f[0] && f[2]) sets[f[0]]=f[2];
    }
    for (let line in split(capture(z.share+'/services.conf') ?? '','\n')) {
        const f=split(trim(line),'|'); if (f[0] && !match(f[0],/^#/)) builtin[f[0]]=true;
    }
    const lists={}, owned_paths={};
    for (let key in keys(data.lists ?? {})) {
        const l=data.lists[key], kind=list_type(key), no=length(keys(list_names))+1;
        let id='user_'+no, hits={}, bundle=[];
        if (!only(l,['srs','domains_file','prefixes_file'])) { stop('list',id,'unsupported_list'); continue; }
        for (let f in keys(fields)) for (let path in array(l[f])) {
            if (!below(z.state,path) && !below(z.share,path) && !below(z.lists,path)) { stop('list',id,'outside_zm'); continue; }
            const text=capture(path,8*MiB);
            if (!text) { stop('list',id,'missing_list'); continue; }
            const set=replace(substr(path,length(z.state+'/lists/')), /\.(srs|dom|pfx)$/,'');
            const zm_list=index(path,z.state+'/lists/')===0;
            const same_source=zm_list ? sets[set] : null;
            const matches=kind=='service' ? filter(entries,e=>{
                if (e.format!==fields[f]) return false;
                const slug=replace(lc(split(e.id,':')[-1]),/^svc_/,'');
                const svc=service(key);
                if (same_source!==e.url && !(svc in builtin && (slug==svc || slug=='itdoginfo_'+svc))) return false;
                const rel='lists/'+e.file, dst=p.target(rel), present=dst && fs.lstat(dst);
                if (present && capture(dst,8*MiB)===text) return true;
                // ZM copies binary SRS unchanged. For normalized .lst only
                // reuse a byte-identical local cache, never seed altered bytes.
                const upstream=e.url && match(e.url,/^https:\/\/github\.com\/itdoginfo\/allow-domains\/releases\/(latest|download)\//);
                const built_in_srs=zm_list && svc in builtin && set==svc && upstream && substr(e.url,-length('/'+svc+'.srs'))=='/'+svc+'.srs';
                return !fs.lstat(p.base+'/'+rel) && f=='srs' && substr(text,0,3)=='SRS' && (same_source===e.url || built_in_srs);
            }) : [];
            if (length(matches)==1) hits[matches[0].id]=matches[0];
            push(bundle,{f,path,text,entry:length(matches)==1 ? matches[0] : null});
        }
        const match_ids=keys(hits), service_id=service(key);
        const primary=hits[match_ids[0]];
        if (primary) {
            const slug=replace(lc(split(primary.id,':')[-1]),/[^a-z0-9_]+/g,'_');
            id='cat_'+substr(replace(replace(slug,/^_+/,''),/_+$/,''),0,24);
        } else if (service_id in builtin) id='user_'+no;
        id=unique(list_used,id); list_names[key]=id;
        for (let f in keys(fields)) if (f in l) l[f]=[];
        for (let b in bundle) {
            let rel;
            if (b.entry) {
                rel='lists/'+b.entry.file;
                if (!fs.lstat(p.base+'/'+rel)) add(rel,b.text); else checks[rel]=b.text;
            } else {
                const k=b.f+'|'+b.path;
                rel=owned_paths[k];
                if (!rel) {
                    const seq=length(keys(owned_paths))+1;
                    rel=owned_paths[k]='lists/user/zm_'+seq+(b.f=='srs' ? '.srs' : b.f=='prefixes_file' ? '.ip.lst' : '.lst');
                    add(rel,b.text);
                }
            }
            push(l[b.f],rel);
        }
        for (let f in keys(fields)) if (type(l[f])=='array' && !length(l[f])) delete l[f];
        lists[id]=l; note('list',id,'changed',primary ? 'catalog' : kind=='service' ? 'local_copy' : kind+'_copy');
    }
    data.lists=lists;
    if (data.clients) {
        const clients={};
        for (let k in keys(data.clients)) { const id='device_'+(length(keys(clients))+1); client_names[k]=id; clients[id]=data.clients[k]; }
        data.clients=clients;
    }
    for (let r in data.rules) {
        if (!only(r,['name','to','out','for','scope','resolve','dns','torrent','quic'])) { stop('rule','rules','unsupported_rule'); break; }
        const id=rule_name(r,original,list_names);
        refs(r,'to',list_names); refs(r,'for',client_names); refs(r,'out',out_names);
        // Device rule names in ZM embed the MAC/IP. Keep them out of even
        // subsequent state calls; use stable SteerUI-safe identifiers.
        r.name=unique(rule_used,id);
    }
    for (let k in keys(data.dns?.upstreams ?? {})) refs(data.dns.upstreams[k],'out',out_names);
    note('rule','rules','changed','ordered_rules');
    if (data.lan) note('configuration','lan','kept','lan_devices');
    if (data.dns || length(data.rules)) note('configuration','policies','kept','effective_policies');
    note('configuration','zm','skipped','zm_automation');
    note('configuration','selections','skipped','zm_selection_state');
    if (length(keys(urls))) note('configuration','subscriptions','changed','refresh_manual');
    if (length(keys(urls)) && length(filter(values(outputs),o=>o.nodes && o.subscription in urls)))
        note('configuration','subscription_filters','changed','verify_node_indices_before_refresh');
    for (let f in keys(files)) if (!safe_rel(f) || fs.lstat(p.base+'/'+f)) stop('configuration','files','file_conflict');
    return {data,files,urls,items,inputs,checks,blocked};
};
