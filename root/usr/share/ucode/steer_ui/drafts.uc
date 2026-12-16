'use strict';
import * as fs from 'fs';
import {decode,fail,local_text,MiB} from 'steer_ui.platform';

const io=()=>fail('file','Проверьте файл профиля и права доступа (0600).');
function directory(az) { return az ? 'awg' : 'xsteer'; }
export function private_file(p,path,max) {
    const st=fs.lstat(path);
    return st?.type=='file' && st.uid===p.owner && (st.mode & 511)==384 && st.nlink==1 &&
        st.size>0 && st.size<=max && fs.realpath(path)==path;
};
// Only an import can issue a receipt. A .conf name alone never authorizes
// removal. Keep receipts on the same filesystem across rpcd/router restarts.
const receiptPrefix='.steer-ui-draft-', maxAge=86400;
export function token(s) { return type(s)=='string' && length(s)==32 && index(s,chr(0))<0 && !match(s,/[^a-f0-9]/); };
function receipt(p,key,az) { return p.base+'/'+directory(az)+'/'+receiptPrefix+key; }
export function remember(p,key,conf,tmp,az) {
    const sha=p.sha(tmp); if (!sha) return false;
    const path=receipt(p,key,az), fp=fs.open(path,'wxe',384);
    if (!fp) return false;
    const text=sprintf('%J',{conf,sha,inode:fs.lstat(tmp).inode});
    const n=fp.write(text);
    if (fp.close() && n===length(text)) return true;
    fs.unlink(path); return false;
};
export function referenced(p,spec,except) {
    const refs={};
    for (let name in keys(spec.outputs ?? {})) {
        if (name===except) continue;
        const o=spec.outputs[name];
        for (let file in [o?.conf ?? (o?.kind=='xsteer' || o?.kind=='awg' ? o.kind+'/'+name+'.conf' : null),o?.subscription,o?.bootstrap_file,o?.tls_ca_file]) {
            if (type(file)!='string' || !length(file)) continue;
            const path=index(file,'/')===0 ? file : p.base+'/'+file;
            refs[fs.realpath(path) ?? replace(path,/\/\.\//g,'/')]=true;
        }
    }
    return refs;
};
function read_receipt(p,key,az) {
    const mark=receipt(p,key,az);
    if (!private_file(p,mark,512)) return null;
    const row=decode(local_text(mark,512));
    const pattern=az ? /^(awg\/az-[a-f0-9]{32}\.conf|sub\/az-[a-f0-9]{32}\.sub)$/ : /^xsteer\/[A-Za-z0-9_][A-Za-z0-9_.-]*\.conf$/;
    if (type(row?.conf)!='string' || length(row.conf)>128 || !match(row.conf,pattern)) return null;
    const path=p.target(row.conf);
    return path ? {...row,path,mark} : null;
}
function receipts(p,az) {
    if (!p.target(directory(az)+'/probe')) return [];
    const files=fs.lsdir(p.base+'/'+directory(az)) ?? [];
    return filter(map(files,f=>index(f,receiptPrefix)===0 ? substr(f,length(receiptPrefix)) : null),token);
}
// Called only after a confirmed save, while apply still owns the lock.
export function commit_drafts(p,spec,az) {
    const ids=receipts(p,az); if (!length(ids)) return;
    const refs=referenced(p,spec);
    for (let key in ids) {
        const row=read_receipt(p,key,az);
        if (row && refs[row.path]) fs.unlink(row.mark);
    }
};
export function cleanup(p,s,a,az) {
    const drafts=a?.drafts;
    if (type(drafts)!='array' || length(drafts)>128 || length(filter(drafts,k=>!token(k)))) return fail('invalid_args','Проверьте номера черновиков.');
    const dir=p.base+'/'+directory(az);
    if (!fs.lstat(dir)) return {ok:true};
    if (!p.target(directory(az)+'/probe')) return io();
    const sweep=!length(drafts), ids=sweep ? receipts(p,az) : drafts;
    if (!length(ids)) return {ok:true};
    const refs=referenced(p,s.spec ?? {});
    for (let key in ids) {
        const st=fs.lstat(receipt(p,key,az));
        if (!st || (sweep && st.mtime>time()-maxAge)) continue;
        const row=read_receipt(p,key,az);
        if (!row) { if (!sweep) return io(); continue; }
        const file=fs.lstat(row.path);
        if (file && !refs[row.path]) {
            if (!private_file(p,row.path,az ? MiB : 131067) || row.inode!==file.inode || row.sha!==p.sha(row.path)) {
                if (!sweep) return io();
                continue;
            }
            if (s.rev ? p.rev()!==s.rev : fs.lstat(p.base+'/spec.yaml')) return fail('conflict','Настройки изменились. Обновите страницу.');
            if (!private_file(p,row.path,az ? MiB : 131067) || fs.lstat(row.path)?.inode!==row.inode || !fs.unlink(row.path)) return io();
            // A subscription link saved next to a dropped xsteer draft is a secret too.
            if (!az && private_file(p,row.path+'.sub',16384)) fs.unlink(row.path+'.sub');
        }
        if (!fs.unlink(row.mark)) return io();
    }
    return {ok:true};
};
export function awg_draft(p,key) {
    if (!token(key) || !p.target('awg/probe')) return null;
    const r=read_receipt(p,key,true);
    return r && index(r.conf,'awg/')===0 && private_file(p,r.path,262144) &&
        r.inode===fs.lstat(r.path).inode && r.sha===p.sha(r.path) ? r.conf : null;
};
