'use strict';
// DNS ноды (xdns) для выходов xsteer, подписка которых ограничена сервисами.
// Нода открывает доменные сервисы только для имён, разрешённых её DNS. Поэтому каждому правилу,
// которое ведёт в такой выход, панель ставит DNS 127.0.0.1:<порт>, где слушает
// steer xsteer-dns этого профиля. Пользователь не может заменить этот DNS: применение
// ставит его заново. Службу steer-ui-xdns запускает init.d по списку steer-ui-xdns.txt.
import * as fs from 'fs';
import {sub_services,sub_confs} from 'steer_ui.xssub';
import {put} from 'steer_ui.files';

export const BASE=53540;
const MAX=16;
const OURS=/^udp:\/\/127\.0\.0\.1:535[4-5][0-9]$/;
export const LIST='xsteer/steer-ui-xdns.txt';

// Профиль (conf) -> порт, только для выходов, в которые ведёт хотя бы одно правило с DNS ноды:
// обязательным (подписка по сервисам) или выбранным в правиле (любой выход xsteer).
// Один профиль — один xsteer-dns, даже если на нём несколько выходов.
function ours(r) { return type(r?.dns)=='object' && type(r.dns.url)=='string' && !!match(r.dns.url,OURS); }
export function plan(p,spec) {
    const forced=sub_services(p,spec), all=sub_confs(p,spec), ports={}, outs={}, used={};
    for (let o in keys(forced)) all[o]=forced[o];
    for (let r in (type(spec?.rules)=='array' ? spec.rules : []))
        if (type(r?.out)=='string' && (r.out in forced || (r.out in all && ours(r)))) used[all[r.out]]=true;
    let n=0;
    for (let c in sort(keys(used))) if (n<MAX) ports[c]=BASE+n++;
    for (let o in keys(all)) if (all[o] in ports) outs[o]=ports[all[o]];
    return {ports,outs,forced};
};

// Ставит DNS ноды правилам выхода с подпиской по сервисам и тем, где его выбрали, поправляя порт;
// убирает свой DNS у остальных. Правила с группой выходов не трогает: у группы в каждый момент свой выход.
export function force(p,spec) {
    const pl=plan(p,spec);
    let changed=false;
    for (let r in (type(spec?.rules)=='array' ? spec.rules : [])) {
        if (type(r)!='object') continue;
        const port=type(r.out)=='string' ? pl.outs[r.out] : null, mine=ours(r);
        if (port && (r.out in pl.forced || mine)) {
            const url='udp://127.0.0.1:'+port;
            if (r.dns?.url!==url || length(keys(r.dns))!=1) { r.dns={url}; changed=true; }
        } else if (mine) {
            delete r.dns;
            changed=true;
        }
    }
    return {changed,plan:pl};
};

// Строки «порт профиль метка»: метка меняется вместе с файлом профиля, и procd
// перезапускает xsteer-dns после перевыпуска сертификата.
function text(p,pl) {
    const lines=[];
    for (let c in sort(keys(pl.ports))) {
        const path=p.base+'/'+c, st=fs.stat(path);
        if (st?.type=='file') push(lines,sprintf('%d %s %d-%d',pl.ports[c],path,st.mtime,st.size));
    }
    return length(lines) ? join('\n',lines)+'\n' : '';
}
export function sync(p,pl) {
    const path=p.base+'/'+LIST, want=text(p,pl), have=fs.readfile(path);
    if (want===(have ?? '')) return true;
    if (want=='') fs.unlink(path);
    else {
        const tmp=path+'.new';
        if (!put(tmp,want) || !fs.rename(tmp,path)) return false;
    }
    return !p.xdnsService || p.xdnsService(want=='' ? 'stop' : 'reload')===0;
};
