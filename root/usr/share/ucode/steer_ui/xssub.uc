'use strict';
// Steer subscription (contract v1, rev. 2): https://<panel>/sub/<id>/<secret>.
// The link is a secret: it never leaves this file except as "…" plus 4 chars.
import * as fs from 'fs';
import {decode,fail,local_text,core_version} from 'steer_ui.platform';
import {private_file} from 'steer_ui.drafts';
import {put,replace_file} from 'steer_ui.files';
import {xs_import} from 'steer_ui.xsteer';

const linkRe=/^https:\/\/([a-zA-Z0-9][a-zA-Z0-9.-]{0,252}|\[[a-fA-F0-9:]{2,39}\])(:[0-9]{1,5})?\/sub\/[A-Za-z0-9_-]{1,64}\/[A-Za-z0-9_-]{16,128}$/;
const statuses=['active','expired','blocked','revoked','quota','throttled'];
const bad=()=>fail('invalid_args','Проверьте ссылку подписки.');
const io=()=>fail('file','Проверьте файлы подписки на роутере.');
const pollGap=60, reenrollGap=600;

export function sub_link(s) { return type(s)=='string' && length(s)<=512 && !!match(s,linkRe); };
function id(s) { return type(s)=='string' && length(s)<=63 && match(s,/^[A-Za-z0-9_]/) && !match(s,/[^A-Za-z0-9_.-]/); }
function text(s,n) { return type(s)=='string' && length(s)<=n && !match(s,/[[:cntrl:]]/) ? s : ''; }
function num(v) { return type(v)=='int' && v>=0 ? v : 0; }
function cmp(a,b) {
    const x=split(a ?? '','.'), y=split(b ?? '','.');
    for (let i=0; i<3; i++) {
        const d=int(match(x[i] ?? '0',/^[0-9]+/)?.[0] ?? '0',10)-int(match(y[i] ?? '0',/^[0-9]+/)?.[0] ?? '0',10);
        if (d) return d;
    }
    return 0;
}
// One install id per router, kept until a factory reset (contract: "до сброса настроек").
function install(p) {
    const path=p.target('xsteer/steer-ui-install.id',[]);
    if (!path) return null;
    if (fs.lstat(path)) {
        if (!private_file(p,path,64)) return null;
        const v=trim(local_text(path,64) ?? '');
        return match(v,/^[0-9a-f]{32}$/) ? v : null;
    }
    const v=replace(trim(fs.readfile('/proc/sys/kernel/random/uuid',40) ?? ''),/-/g,'');
    if (!match(v,/^[0-9a-f]{32}$/) || !put(path,v+'\n')) return null;
    return v;
}
function client(p) {
    const rel=match(local_text('/etc/openwrt_release',4096) ?? '',/DISTRIB_RELEASE='([0-9A-Za-z.+-]{1,32})'/)?.[1] ?? 'unknown';
    const core=core_version(p);
    return 'steer/'+(type(core)=='string' && match(core,/^[0-9A-Za-z.+-]{1,32}$/) ? core : '0')+' openwrt/'+rel;
}
function nodes(list) {
    const r=[];
    for (let n in (type(list)=='array' ? list : [])) {
        if (length(r)>=64 || type(n)!='object') break;
        push(r,{name:text(n.name,80),country:match(n.country ?? '',/^[A-Z]{2}$/) ? n.country : '',city:text(n.city,60),
            role:index(['exit','relay'],n.role)>=0 ? n.role : ''});
    }
    return r;
}
// Services the node lets this subscription reach (empty: the whole internet). Only catalog ids are
// kept: the panel routes with its own copy of the splify2-lists catalog, the node checks addresses itself.
function services(list) {
    const r=[];
    for (let s in (type(list)=='array' ? list : [])) {
        if (length(r)>=64) break;
        if (type(s)!='object' || type(s.id)!='string' || !match(s.id,/^[a-z0-9][a-z0-9_-]{0,31}$/)) continue;
        const lists=[];
        for (let l in (type(s.lists)=='array' ? s.lists : []))
            if (length(lists)<16 && type(l?.id)=='string' && length(l.id)<=96 && match(l.id,/^[A-Za-z0-9_.:-]+$/)) push(lists,l.id);
        push(r,{id:s.id,name:text(s.name,64) || s.id,lists});
    }
    return r;
}
// Only the fields the panel UI shows. Never the enroll invitation.
function clean(v,p) {
    const t=v.traffic ?? {}, sp=v.speed ?? {}, d=v.devices ?? {};
    const support=type(v.support)=='string' && match(v.support,/^https:\/\/t\.me\/[A-Za-z0-9_+\/-]{1,64}$/) ? v.support : '';
    const need=type(v.min_client?.steer)=='string' ? text(v.min_client.steer,32) : '';
    const core=core_version(p);
    return {title:text(v.title,80),status:index(statuses,v.status)>=0 ? v.status : 'unknown',reason:text(v.reason,200),
        expire:num(v.expire),traffic:{used:num(t.used),limit:num(t.limit),reset:text(t.reset,16),reset_at:num(t.reset_at)},
        speed:{down_mbps:num(sp.down_mbps),up_mbps:num(sp.up_mbps)},devices:{used:num(d.used),limit:num(d.limit)},
        enrolled:v.install?.enrolled===true,nodes:nodes(v.nodes),services:services(v.services),support,
        update_hours:num(v.update_hours) || 12,min_steer:need,outdated:!!(need && core && cmp(core,need)<0)};
}
function query(p,url,reenroll) {
    const key=install(p);
    if (!key) return {err:io()};
    const r=p.subGet(url+'?format=json'+(reenroll ? '&reenroll=1' : ''),
        ['Accept: application/json','X-Steer-Install: '+key,'X-Steer-Client: '+client(p)]);
    if (r.missing) return {err:fail('downloader','Не найден HTTPS-загрузчик: установите curl или uclient-fetch.')};
    if (r.unsupported) return {err:fail('downloader','uclient-fetch на роутере не умеет передавать заголовки. Установите curl.')};
    if (r.status==404) return {err:fail('not_found','Панель не знает такую подписку. Проверьте ссылку.')};
    if (r.status==429) return {err:fail('rate','Слишком частые запросы. Повторите через минуту.'),retry:r.retry || pollGap};
    if (r.status==503) return {err:fail('unavailable','Панель временно не выдаёт приглашения. Повторите позже.')};
    if (r.status==400) return {err:fail('rejected','Панель отклонила запрос.')};
    if (r.status!=200) return {err:fail('network','Панель подписки недоступна. Проверьте связь роутера с интернетом.')};
    const v=decode(r.body);
    if (type(v)!='object' || v.version!==1) return {err:fail('format','Панель ответила в незнакомом формате.')};
    return {v,enroll:type(v.enroll)=='string' && length(v.enroll)<=174856 && match(v.enroll,/^xs2:\/\/2\/[A-Za-z0-9_-]+$/) ? v.enroll : null};
}
function conf_of(p,out,o) {
    const c=o?.conf ?? 'xsteer/'+out+'.conf';
    if (type(c)!='string') return null;
    return replace(index(c,p.base+'/')===0 ? substr(c,length(p.base)+1) : c,/^\.\//,'');
}
function load(p,rel) {
    const path=p.target(rel+'.sub');
    if (!path || !fs.lstat(path)) return {path};
    if (!private_file(p,path,16384)) return {path,err:io()};
    const row=decode(local_text(path,16384));
    return type(row)=='object' && sub_link(row.url) ? {path,row} : {path,err:io()};
}
function save(path,row) {
    fs.unlink(path+'.new');
    return replace_file(path+'.new',path,sprintf('%J',row));
}
function view(row,profile) {
    return {ok:true,tail:substr(row.url,-4),checked:row.checked ?? 0,retry_at:row.retry_at ?? 0,
        reenroll_at:row.reenroll_at ?? 0,profile,...(row.info ?? {})};
}

// Import: fetch JSON, take the one-time invitation, run the usual xs2 bootstrap,
// then keep the link next to the new profile as <conf>.sub (0600).
export function sub_import(p,s,a) {
    const out=a?.out, url=a?.url;
    if (!id(out) || !sub_link(url)) return bad();
    const q=query(p,url,false);
    if (q.err) return q.err;
    const info=clean(q.v,p);
    if (info.outdated) return fail('outdated','Подписке нужен Steer '+info.min_steer+' или новее. Обновите ядро.');
    let enroll=q.enroll;
    if (!enroll && info.enrolled && index(['active','throttled'],info.status)>=0) {
        // This router already had a device here (reinstall, lost profile).
        const again=query(p,url,true);
        if (again.err) return again.err;
        enroll=again.enroll;
    }
    if (!enroll) return info.status!='active' && info.status!='throttled' ?
        fail('status','Подписка не активна: '+(info.reason || info.status)+'.') :
        fail('devices','Все устройства подписки заняты. Удалите старое устройство в панели или боте.');
    const r=xs_import(p,s,{out,data:enroll,pin:'',draft:a?.draft},false);
    if (!r.ok || r.pending) return r.pending ? fail('pending','Панель выдала приглашение с ручным одобрением. Обратитесь к администратору.') : r;
    const path=p.target(r.conf+'.sub');
    info.enrolled=true;
    if (!path || !save(path,{url,checked:time(),info})) return io();
    return {...r,title:info.title,tail:substr(url,-4)};
};

// Названия подписок для доски и правил: только локальные файлы <conf>.sub, без запросов к панели.
export function sub_titles(p,spec) {
    const r={};
    for (let out in keys(spec?.outputs ?? {})) {
        const o=spec.outputs[out];
        if (o?.kind!='xsteer' || !id(out)) continue;
        const rel=conf_of(p,out,o), f=rel ? load(p,rel) : null;
        const t=f?.row?.info?.title;
        if (type(t)=='string' && length(t)) r[out]=t;
    }
    return r;
};
// Выходы, подписка которых ограничена сервисами: выход -> профиль (относительный путь).
export function sub_services(p,spec) {
    const r={};
    for (let out in keys(spec?.outputs ?? {})) {
        const o=spec.outputs[out];
        if (o?.kind!='xsteer' || !id(out)) continue;
        const rel=conf_of(p,out,o), f=rel ? load(p,rel) : null, s=f?.row?.info?.services;
        if (type(s)=='array' && length(s)) r[out]=rel;
    }
    return r;
};
// Все выходы xsteer со своим профилем: out -> conf (DNS ноды можно выбрать и без ограничения сервисами).
export function sub_confs(p,spec) {
    const r={};
    for (let out in keys(spec?.outputs ?? {})) {
        const o=spec.outputs[out];
        if (o?.kind!='xsteer' || !id(out)) continue;
        const rel=conf_of(p,out,o);
        if (rel) r[out]=rel;
    }
    return r;
};
export function sub_status(p,s,a) {
    const out=a?.out, o=s.spec?.outputs?.[out];
    if (!id(out) || o?.kind!='xsteer') return bad();
    const rel=conf_of(p,out,o);
    if (!rel) return bad();
    const f=load(p,rel);
    if (f.err) return f.err;
    if (!f.row) return {ok:true,none:true};
    const row=f.row, cpath=p.target(rel), profile=!!(cpath && private_file(p,cpath,131067));
    const now=time(), due=now-(row.checked ?? 0)>=(row.info?.update_hours ?? 12)*3600;
    if ((a?.refresh===true || due) && now>=(row.retry_at ?? 0) && now-(row.checked ?? 0)>=pollGap) {
        // Опрос панели — без замка (он идёт секунды), запись — под замком apply и поверх свежей строки:
        // параллельная перерегистрация не должна потерять свой reenroll_at и сертификат.
        const q=query(p,row.url,false);
        const lk=p.lock(0);
        if (!lk) return q.err ? {...view(row,profile),error:q.err.message} : view(row,profile);
        let r, saved=true;
        try {
            const g=load(p,rel), cur=g.row;
            r=cur?.url===row.url ? cur : null;
            if (r && q.err && q.retry) { r.retry_at=now+q.retry; save(g.path,r); }
            else if (r && !q.err) { r.info=clean(q.v,p); r.checked=now; delete r.retry_at; saved=!!save(g.path,r); }
        } catch (_) { r=null; }
        lk.close();
        if (!r) return q.err ? {...view(row,profile),error:q.err.message} : view(row,profile);
        if (q.err) return {...view(r,profile),error:q.err.message};
        if (!saved) return io();
        return view(r,profile);
    }
    return view(row,profile);
};

// Re-enroll the same install (rev. 2): new key and certificate, the old device
// is revoked by the panel. Replaces the profile under apply's transaction.
export function sub_reenroll(p,spec,a) {
    const out=a?.out, o=spec.outputs?.[out];
    if (!id(out) || o?.kind!='xsteer') return bad();
    const rel=conf_of(p,out,o);
    if (!rel || index(rel,'xsteer/')!==0) return bad();
    const f=load(p,rel);
    if (f.err) return f.err;
    if (!f.row) return fail('no_sub','У этого подключения нет подписки.');
    const row=f.row, now=time();
    if (now<(row.reenroll_at ?? 0)) return fail('rate','Повторная регистрация доступна раз в 10 минут.');
    const q=query(p,row.url,true);
    row.reenroll_at=now+(q.retry ?? reenrollGap);
    save(f.path,row);
    if (q.err) return q.err;
    row.info=clean(q.v,p); row.checked=now;
    if (!q.enroll) return fail('devices','Панель не выдала приглашение: '+(row.info.reason || row.info.status)+'.');
    const dir=p.base+'/xsteer', tmp=p.temp(dir);
    if (!tmp || !fs.unlink(tmp)) return io();
    let text=null, code=-1;
    try {
        code=p.xsInput('bootstrap',q.enroll,'',tmp);
        if (code===0 && private_file(p,tmp,131067)) text=local_text(tmp,131067);
    } catch (_) {}
    fs.unlink(tmp);
    if (code!==0) return fail('import','Не удалось зарегистрировать устройство по подписке.');
    if (!text) return io();
    row.info.enrolled=true;
    if (!save(f.path,row)) return io();
    const cpath=p.target(rel), rev=cpath && fs.lstat(cpath) ? p.sha(cpath) : null;
    return {patch:[],files:[{path:rel,text,...(rev ? {rev} : {})}]};
};
