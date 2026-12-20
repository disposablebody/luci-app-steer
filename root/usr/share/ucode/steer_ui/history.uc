'use strict';
// История настроек: перед каждым успешным «Применить» прежняя спека кладётся
// в /etc/steer-ui/history (0600, не больше KEEP копий). Восстановление ничего не пишет на роутер:
// копия уходит в черновик панели и применяется обычным путём — с проверкой steer и откатом.
import * as fs from 'fs';
import {decode,fail,local_text,MiB} from 'steer_ui.platform';
import {put} from 'steer_ui.files';
import {mask_xsteer} from 'steer_ui.xsteer';

const KEEP=5, NAME=/^([0-9]{10})-([0-9]{1,6})\.json$/;
function dir(p) { return (p.uiState ?? '/etc/steer-ui')+'/history'; }
function entries(p) {
    const out=[];
    for (let f in fs.lsdir(dir(p)) ?? []) { const m=match(f,NAME); if (m) push(out,{file:f,at:int(m[1],10),n:int(m[2],10)}); }
    return sort(out,(a,b)=>b.at-a.at || b.n-a.n);
}
// raw — исходное дерево до применения (JSON, как его отдаёт steer source). Сбой истории не мешает apply.
export function history_push(p,raw) {
    try {
        const d=dir(p), parent=p.uiState ?? '/etc/steer-ui';
        if (type(raw)!='string' || !length(raw) || length(raw)>MiB || type(decode(raw))!='object') return false;
        if (!fs.stat(parent) && !fs.mkdir(parent,448)) return false;
        if (!fs.stat(d) && !fs.mkdir(d,448)) return false;
        const old=entries(p);
        // Повторное применение того же дерева новой копии не даёт.
        if (length(old) && local_text(d+'/'+old[0].file,MiB+1)===raw) return true;
        const now=time(), n=length(filter(old,e=>e.at==now)), path=sprintf('%s/%d-%d.json',d,now,n);
        if (!put(path,raw)) return false;
        fs.chmod(path,384);
        for (let e in slice(entries(p),KEEP)) fs.unlink(d+'/'+e.file);
        return true;
    } catch (_) { return false; }
};
function summary(spec) {
    return {outputs:length(keys(spec?.outputs ?? {})),rules:length(spec?.rules ?? [])};
}
export function history_list(p) {
    const items=[];
    for (let e in entries(p)) {
        const spec=decode(local_text(dir(p)+'/'+e.file,MiB+1));
        if (type(spec)=='object') push(items,{id:replace(e.file,/\.json$/,''),at:e.at,...summary(spec)});
    }
    return {ok:true,items};
};
export function history_get(p,a) {
    const id=a?.id;
    if (type(id)!='string' || !match(id+'.json',NAME)) return fail('invalid_args','Нет такой записи истории.');
    const spec=decode(local_text(dir(p)+'/'+id+'.json',MiB+1));
    if (type(spec)!='object') return fail('not_found','Запись истории не найдена — возможно, её уже вытеснили новые.');
    mask_xsteer(spec);
    return {ok:true,id,spec};
};
