'use strict';
import * as fs from 'fs';
import {decode,fail} from 'steer_ui.platform';
import {installed,inventory} from 'steer_ui.plugin_catalog';
const limit=1048576, names=['splify2','luci-app-splify2'];
export function opkg_state(raw) {
    if (!raw || length(raw) > limit || substr(raw, -1) != '\n') return null;
    let uncertain = false, seen = false;
    for (let block in split(replace(raw, /\r\n/g, '\n'), /\n[ \t]*\n/)) {
        block = trim(block);
        if (!block) continue;
        const pkg = match(block, /(^|\n)Package: ([^[:space:]]+)(\n|$)/)?.[2];
        const status = match(block, /(^|\n)Status: ([^[:space:]]+) ([^[:space:]]+) ([^[:space:]]+)(\n|$)/);
        if (!pkg || !status) { uncertain = true; continue; }
        seen = true;
        const provides = match(block, /(^|\n)Provides: ([^\n]+)(\n|$)/)?.[2] || '';
        const aliases = map(split(provides, ','), v => split(trim(v), /[[:space:](=]/)[0]);
        if (index(names, pkg) < 0 && !filter(aliases, v => index(names, v) >= 0)[0]) continue;
        if (status[4] == 'installed') return true;
        if (status[4] != 'not-installed' && status[4] != 'config-files') uncertain = true;
    }
    return uncertain || !seen ? null : false;
};
export function coexist(p) {
    const db=p.packages(), installed='opkg' in db ? opkg_state(db.opkg) : db.installed, objects=p.objects();
    if (installed===true || (type(objects)=='array' && index(objects,'splify2')>=0))
        return ['readonly_splify2','Установлен splify2: правилами управляет другая панель.'];
    if (installed!==false || type(objects)!='array' || length(filter(objects,v=>match(v,/^splify2\.p\./))) || p.residue()!==false)
        return ['readonly_unverified','Не удалось подтвердить отсутствие splify2.'];
    return null;
};
export function source(p) {
    const before=p.rev(), result=before ? p.source() : null, spec=result?.code===0 ? decode(result.text) : null;
    if (!before || type(spec)!='object' || before!==p.rev()) return {rev:before===p.rev() ? before : null,spec:null,spec_error:'Не удалось прочитать стабильное исходное дерево spec.yaml.'};
    return {rev:before,spec};
};
export function mode(p,s) {
    if (fs.stat(p.cli)?.type!='file') return ['no_core','Клиент Steer не установлен.'];
    if (!s.spec) return ['no_source',fs.lstat(p.base+'/spec.json') ? 'Для записи нужен spec.yaml; миграция spec.json не выполняется.' : s.spec_error];
    const shared=coexist(p); if (shared) return shared;
    const v=p.ctl('version');
    if (fs.lstat(p.base+'/spec.json') || (!v && p.engine('running')===0) || (v && (v.code!==0 || v.spec_path!=p.base+'/spec.yaml')) || fs.lstat(p.base+'/.steer-ui-pending'))
        return ['readonly_unverified','Источник демона неоднозначен либо предыдущая запись не завершена.'];
    return ['write'];
};
export function plugins(p) {
    const rows=installed(p), result={}; if (!rows) return null;
    for (let row in rows) if (type(row.id)=='string') result[row.id]=row.version;
    return result;
};
export function hosts(leases,ethers) {
    const seen={}, rows=[];
    function add(mac,ip,name) {
        if (!mac || !match(mac,/^[a-fA-F0-9]{2}(:[a-fA-F0-9]{2}){5}$/)) return;
        mac=lc(mac); name=name && name!='*' ? substr(name,0,253) : '';
        if (!(mac in seen)) { seen[mac]={mac,ip:'',name:''}; push(rows,seen[mac]); }
        if (ip && !seen[mac].ip) seen[mac].ip=ip;
        if (name && !seen[mac].name) seen[mac].name=name;
    }
    for (let line in split(leases ?? '','\n')) {
        const f=split(trim(line),/[ \t]+/);
        if (match(f[0],/^[0-9]+$/) && (!int(f[0]) || int(f[0])>=time()) && f[2] && iptoarr(f[2])) add(f[1],f[2],f[3]);
    }
    for (let line in split(ethers ?? '','\n')) {
        const f=split(trim(split(line,'#')[0]),/[ \t]+/);
        if (f[1]) add(f[0],iptoarr(f[1]) ? f[1] : '',iptoarr(f[1]) ? '' : f[1]);
    }
    return rows;
};
export function core_error(code,v) {
    const msg={diag:'Не удалось получить диагностику.',status:'Не удалось получить состояние ядра.',explain:'Ядро не смогло объяснить маршрут.','dns-log':'Не удалось прочитать журнал DNS.',warp:'Команда WARP недоступна.'};
    return fail(code,msg[code] ?? 'Ядро отклонило команду.',v?.stderr || v?.message || (type(v?.error)=='string' ? v.error : null));
};
export function reads(p) {
    let last=null;
    function snapshot(cmd) {
        const v=p.ctl(cmd), data=decode(v?.stdout);
        return type(data)=='object' && !v.error && (v.code===0 || (cmd=='diag' && v.code===1 && type(data.checks)=='array')) ? {...data,ok:true} : core_error(cmd,v);
    }
    function diag() {
        const d=snapshot('diag');
        if (d.ok) last={at:time(), counts:{warn:d.warn,fail:d.fail}};
        return d;
    }
    return {
        state:()=>{
            const s=source(p), m=mode(p,s), ver=p.exec(['version','--json']), schema=decode(p.exec(['spec-schema','--json']).text);
            const variants=schema?.properties?.outputs?.additionalProperties?.['x-variants'] ?? {}, kinds=[];
            for (let key in keys(variants)) {
                const k=split(key,':')[0]; if (!variants[key]['x-absent'] && index(kinds,k)<0) push(kinds,k);
            }
            const inv=inventory(p), versions={};
            for (let id in keys(inv?.own ?? {})) versions[id]=inv.own[id].version;
            return {ok:true,...s,mode:m[0],reasons:slice(m,1),core:{version:decode(ver.text)?.core,running:p.engine('running')===0,enabled:p.engine('enabled')===0},plugins:versions,plugins_available:inv?.available ?? [],kinds};
        }, diag,
        live:()=>{
            const v=p.ctl('status'), status=decode(v?.stdout);
            if (v?.code!==0 || v.error || type(status)!='object') return core_error('status',v);
            if (!last || time()<last.at || time()-last.at>=60) { const d=diag(); if (!d.ok) return d; }
            const devices=p.devices(); if (type(devices)!='object') return fail('netifd','Нет ответа netifd.');
            return {ok:true,at:time(),status,diag:last.counts,hosts:hosts(p.leases(),p.ethers()),ifaces:map(keys(devices),name=>({name,up:devices[name].up===true,kind:devices[name].devtype ?? devices[name].type ?? 'unknown'}))};
        },
        dns_log:()=>snapshot('dns-log'),
        explain:a=>{
            let t=a?.target;
            if (type(t)!='string' || !length(t) || length(t)>1024 || index(t,chr(0))>=0) t=null;
            if (t && !iptoarr(t)) {
                if (match(t,/[^\x01-\x7f]/)) t=p.idn(t);
                if (t && substr(t,-1)=='.') t=substr(t,0,-1);
                if (!t || length(t)>253 || match(t,/^[0-9.]+$/) || length(filter(split(t,'.'),x=>!match(x,/^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/) || match(x,/[^a-zA-Z0-9-]/)))) t=null;
            }
            if (!t) return fail('invalid_args','Нужен корректный домен или IP-адрес.');
            const v=p.ctl('explain',[t]);
            return v?.code===0 && !v.error ? {ok:true,text:v.stdout} : core_error('explain',v);
        }
    };
};
