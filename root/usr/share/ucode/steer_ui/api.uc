'use strict';
import * as fs from 'fs';
import {reads,plugins,source,mode,panel_mode,core_error} from 'steer_ui.read';
import {fail,decode,local_text,core_version,since} from 'steer_ui.platform';
import {apply,locked,error} from 'steer_ui.apply';
import {transaction,put} from 'steer_ui.files';
import {subs,sub_set,refresh} from 'steer_ui.subs';
import {catalog,fetch_lists} from 'steer_ui.catalog';
import {start_job,plugin_job,manage_plugins,start_warp_zm_job,last_job} from 'steer_ui.plugin_jobs';
import {plugin_status} from 'steer_ui.plugin_catalog';
import {node_settings} from 'steer_ui.node_settings';
import {core_status,core_install} from 'steer_ui.core';
import {update_status,update_run} from 'steer_ui.update';
import {zm_scan,zm_preview,zm_apply,zm_undo} from 'steer_ui.zm_migrate';
import {takeover_scan,takeover_apply,takeover_reset,plugin_repo_missing,restore_plugin_repo} from 'steer_ui.takeover';
import {awg_status,awg_install} from 'steer_ui.awg';
import {xs_pending,xs_import,xs_query,xs_path} from 'steer_ui.xsteer';
import {sub_import,sub_status,sub_reenroll,sub_titles} from 'steer_ui.xssub';
import {cleanup} from 'steer_ui.drafts';
import {awg_options} from 'steer_ui.awg_options';
import {amnezia} from 'steer_ui.amnezia';
import {status as remote_status,set as remote_set,pair as remote_pair,confirm as remote_confirm,cancel as remote_cancel,revoke as remote_revoke,journal as remote_journal,home_url,push_set} from 'steer_ui.remote';
import {z2_status,z2_results,z2_test,z2_stop,z2_apply,z2_auto,z2_install,z2_clear,z2_game,z2_discord} from 'steer_ui.zapret2';
import {history_list,history_get} from 'steer_ui.history';
function bad() { return fail('invalid_args','Проверьте параметры запроса.'); }
function id(s) { return type(s)=='string' && length(s)<=63 && index(s,chr(0))<0 && !!match(s,/^[a-zA-Z0-9_]/) && !match(s,/[^a-zA-Z0-9_.-]/); }
function settings(p,name) {
    if (!id(name)) return bad();
    if (!(name in (plugins(p) ?? {}))) return fail('not_installed','Плагин не установлен.');
    const schema=p.schema(name); if (type(schema?.properties)!='object') return fail('no_settings','У плагина нет поддерживаемой схемы настроек.');
    const path=p.base+'/plugins/conf/'+name+'/settings.json';
    const values=fs.lstat(path) ? decode(local_text(path,262144)) : {};
    return type(values)=='object' ? {ok:true,settings:values,schema} : fail('settings','Файл настроек не читается.');
}
// Subset used by tgws/settings.schema.json. Reject unknown keys/types, never coerce.
// Returns null when valid, otherwise the offending key (or '' for the object itself).
function invalid_key(values,schema) {
    if (type(values)!='object' || length(sprintf('%J',values))>262144) return '';
    for (let k in keys(values)) {
        const s=schema.properties[k], v=values[k]; if (!s) return k;
        if (s.type=='boolean' && type(v)=='bool') continue;
        if (s.type!='array' || type(v)!='array' || s.items?.type!='string') return k;
        const seen={};
        for (let x in v) {
            if (type(x)!='string' || index(x,chr(0))>=0 || match(x,/[[:cntrl:]]/) || length(x)>(s.items.maxLength ?? 1024) || (s.items.pattern && !match(x,regexp(s.items.pattern))) || (s.uniqueItems && x in seen)) return k;
            seen[x]=true;
        }
    }
    return null;
}
function warp_settings(cur,values) {
    const policy=values?.registration_policy, props=cur.schema.properties.registration_policy?.properties;
    if (type(values)!='object' || length(keys(values))!=1 || type(policy)!='object' || !length(keys(policy)) ||
        type(props)!='object' || ('registration_policy' in cur.settings && type(cur.settings.registration_policy)!='object')) return null;
    for (let k in keys(policy)) {
        const s=props[k], v=policy[k];
        if (!s || index(['builtin_bootstrap','min_interval_s','router_max_24h','member_rotate_min_s','fallback'],k)<0) return null;
        if (s.type=='integer') {
            if (type(v)!='int' || ('minimum' in s && v<s.minimum) || ('maximum' in s && v>s.maximum)) return null;
        } else if (s.type=='boolean' ? type(v)!='bool' : s.type!='string' || type(v)!='string') return null;
        if (s.enum && index(s.enum,v)<0) return null;
    }
    return {...cur.settings,registration_policy:{...(cur.settings.registration_policy ?? {}),...policy}};
}
function set_plugin(p,a) {
    if (a.id!=='tgws' && a.id!=='warpbox') return bad();
    const cur=settings(p,a.id); if (!cur.ok) return cur;
    const values=a.id=='warpbox' ? warp_settings(cur,a.settings) : a.settings;
    if (!values || length(sprintf('%J',values))>(a.id=='warpbox' ? 8191 : 262143)) return bad();
    const badKey=a.id=='tgws' ? invalid_key(values,cur.schema) : null;
    if (badKey!==null) return fail('invalid_args',badKey ? sprintf('Настройка плагина «%s» не подходит под его схему — ничего не сохранено.',substr(badKey,0,63)) : 'Проверьте параметры запроса.');
    const tx=transaction(p), marker=p.base+'/.steer-ui-pending';
    let result,marked=false,unknown=false;
    try {
        const r=tx.stage('plugins/conf/'+a.id+'/settings.json');
        if (!put(r.tmp,sprintf('%J\n',values))) die('io');
        const journal=tx.scratch(p.base);
        if (!put(journal,sprintf('%J',tx.rows)) || !fs.rename(journal,marker)) die('io');
        marked=true; tx.install(r); unknown=true;
        const reply=p.ctl('reload');
        if (reply && type(reply.code)=='int') {
            unknown=false;
            if (reply.code===0 && !reply.error) result={ok:true};
            else result=fail('apply','Ядро отклонило настройки плагина.',reply.stderr);
        }
    } catch (_) { result=error('io'); }
    if (marked && !unknown) {
        if (!result?.ok && !tx.undo()) unknown=true;
        if (!unknown && !fs.unlink(marker)) unknown=true;
    }
    if (unknown) return error('unknown');
    tx.clean(); return result;
}
function select_member(p,spec,a) {
    if (!id(a.group)) return bad();
    const group=spec.outputs?.[a.group], pick=group?.pick ?? 'order';
    if (group?.kind!='group' || type(group.members)!='array' || index(['manual','order','latency'],pick)<0) return bad();
    if ('auto' in a) {
        if (a.auto!==true || 'member' in a || pick=='manual') return bad();
    } else if (!id(a.member) || index(group.members,a.member)<0) return bad();
    const v=p.ctl('select',[a.group,a.auto ? '--auto' : a.member]);
    return v?.code===0 && !v.error ? {ok:true} : core_error('select',v);
}
/* Журнал WARP: что warpbox и супервизор писали про этот выход. По нему видно, на каком шаге всё встало:
   разведка, регистрация, рукопожатие, фильтр стран. Плюс состояние процесса из status ядра. */
const MONTHS={Jan:1,Feb:2,Mar:3,Apr:4,May:5,Jun:6,Jul:7,Aug:8,Sep:9,Oct:10,Nov:11,Dec:12};
function warp_trace(p,out) {
    const lines=[], text=p.logTail?.(600) ?? '';
    const mine=sprintf('warp %s ',out), grp=sprintf('группа %s',out);
    for (let l in split(text,'\n')) {
        const m=match(l,/^[A-Z][a-z]{2} ([A-Z][a-z]{2}) +([0-9]{1,2}) ([0-9:]{8}) [0-9]{4} [a-z]+\.([a-z]+) [^:]*: (.*)$/);
        if (!m) continue;
        let msg=m[5], level=m[4]=='err' ? 'info' : m[4];
        const tag=match(msg,/^steer\[(info|warn|error|err)\] (.*)$/);
        if (index(msg,'steer-warpbox: ')===0) msg=substr(msg,15);
        else if (tag && (index(tag[2],mine)>=0 || index(tag[2],grp)>=0 || index(tag[2],'плагин warpbox')>=0)) { level=tag[1]=='err' ? 'error' : tag[1]; msg=tag[2]; }
        else continue;
        if (match(msg,/не удал|ошибк|отказ|молчит|нет рукопожат|не ответ|не принял|403|timeout|таймаут|упал|exit|завершил/)) level=level=='info' ? 'warn' : level;
        // Ключи в журнал не пишутся, но длинные base64-строки всё равно прячем.
        msg=replace(msg,/[A-Za-z0-9+\/]{40,}={0,2}/g,'…');
        push(lines,{at:sprintf('%02d.%02d %s',int(m[2]),MONTHS[m[1]] ?? 0,m[3]),level,text:substr(msg,0,400)});
    }
    const st=decode(p.ctl('status')?.stdout), o=st?.outputs?.[out];
    const plug=filter(st?.plugins ?? [],x=>x?.id=='warpbox')[0];
    return {ok:true,reply:{log:slice(lines,-40),logread:text!=='',
        helper:o ? {up:o.up ?? null,pid:o.plugin?.state?.pid ?? null,why:o.plugin?.state?.why ?? null,devices:o.devices ?? [],alive:o.group?.alive ?? null,
            selected:o.group?.selected ?? null,group_why:o.group?.why ?? null} : null,
        plugin:plug ? {state:plug.state,why:plug.why ?? null,version:plug.version ?? null} : null}};
}
// WARP как в ZM LuCI: туннели AmneziaWG через netifd (suwarpN), без плагина warpbox.
function warp_zm_status(p) {
    const r=p.warpZmStatus?.(), v=r?.code===0 ? decode(r.text) : null;
    if (!v?.ok) return fail('warp_zm','Не удалось прочитать состояние туннелей WARP (ZM).');
    const af=type(v.autofix)=='object' ? {minutes:type(v.autofix.minutes)=='int' ? v.autofix.minutes : 0,log:filter(v.autofix.log ?? [],x=>type(x?.at)=='int' && type(x?.text)=='string')} : {minutes:0,log:[]};
    return {ok:true,keys:v.keys ?? 0,tunnels:v.tunnels ?? [],autofix:af,job:last_job(p,'warp_zm')};
}
function warp_zm_args(a) {
    if (type(a)!='object') return null;
    if (a.cmd=='down' || a.cmd=='forget') return [a.cmd];
    if (a.cmd!='up' || type(a.count)!='int' || a.count<1 || a.count>3) return null;
    return a.repick===true ? ['up',''+a.count,'repick'] : ['up',''+a.count];
}
function warp(p,cmd,args) {
    if (cmd=='trace') return type(args)=='object' && id(args.out) ? warp_trace(p,args.out) : bad();
    if (cmd=='key') {
        if (type(args)!='object' || !id(args.out) || type(args.member)!='int' || args.member<1 || args.member>16) return bad();
        const r=p.warpKey?.(args.out,args.member);
        if (!r) return bad();
        const text=replace(trim(r.text ?? ''),/[A-Za-z0-9+\/]{40,}={0,2}/g,'…');
        const m=match(text,/ключ записан \(([a-z.-]+), адрес ([0-9.]+)\)/);
        return {ok:r.code===0 && !!m,reply:{text:substr(text,0,2000),api:m?.[1] ?? null,v4:m?.[2] ?? null}};
    }
    if (index(['caps','status','action','job'],cmd)<0 || type(args)!='object') return bad();
    let words=[],input=null;
    if (cmd!='caps') { if (!id(args.out)) return bad(); push(words,args.out); }
    if (cmd=='job') {
        if (type(args.request_id)!='string' || length(args.request_id)!=32 || match(args.request_id,/[^a-f0-9]/)) return bad();
        push(words,args.request_id);
    }
    if (cmd=='action') {
        const caps=warp(p,'caps',{}); if (!caps.ok) return caps;
        const body={...args}; delete body.out;
        if (type(caps.reply?.actions)!='array' || index(caps.reply.actions,body.action)<0 || length(sprintf('%J',body))>8192) return bad();
        input=p.temp(p.base); if (!input) return error('io');
        if (!put(input,sprintf('%J',body))) { fs.unlink(input); return error('io'); }
    }
    const v=p.ctl('warp-'+cmd,words,input); if (input) fs.unlink(input);
    const reply=decode(v?.stdout);
    if (type(reply)!='object' || v.error) return core_error('warp',v);
    if (v.code!==0 || !reply.ok) {
        // Причина плагина (код и его текст) нужна человеку: «отклонил» без неё не объясняет, что делать.
        const why=type(reply.error?.message)=='string' ? substr(reply.error.message,0,300) : '', code=type(reply.error?.code)=='string' ? reply.error.code : '';
        return {...fail(code || 'warp','Плагин WARP отклонил запрос'+(why ? ': '+why : code ? ': '+code : '.'),why),reply};
    }
    const builtin=reply.registration_policy?.builtin_bootstrap;
    if (cmd=='caps' && type(builtin)=='bool' && !('bootstrap_profile' in reply))
        reply.bootstrap_profile=fs.lstat(p.base+'/warp/bootstrap.reg') ? 'file' : builtin ? 'builtin' : 'disabled';
    const repair=reply.repair, limit=repair?.max_attempts;
    // Older scheduled policies stop at the limit. Only the new policy schedules a daily retry.
    if (cmd=='status' && type(repair?.members)=='array' && type(limit)=='int' && limit>=1 && limit<=4 &&
        p.schema('warpbox')?.properties?.registration_policy?.properties?.builtin_bootstrap) {
        for (let r in repair.members) {
            if (type(r?.attempts)!='int' || r.attempts<0 || index(['running','waiting','paused'],r.state)<0) continue;
            if (!('stage' in r)) r.stage=min(limit,max(1,r.attempts+(r.state=='running' ? 0 : 1)));
            if (r.state=='waiting' && r.attempts>=limit && type(r.next_attempt_at)=='int' && !('daily_retry_at' in r))
                r.daily_retry_at=r.next_attempt_at;
        }
    }
    return {ok:true,reply};
}
// The cron worker shares apply's nonblocking flock, plugin-job and mode checks.
// Списки каталога обновляются сами раз в сутки (после неудачи — через 3 ч), если каталог хоть раз
// скачивался: раньше их обновляла только кнопка, и списки на роутере старели без предела.
const LISTS_AUTO='/ui-lists-auto.json';
function lists_due(p) {
    if (!fs.lstat(p.base+'/lists/lists.json')) return false;
    const last=decode(local_text(p.base+LISTS_AUTO,4096));
    if (type(last?.at)!='int') return true;
    return time()-last.at>=(last.ok ? 86400 : 3*3600) || last.at>time();
}
export function scheduled(p) {
    const subs=!!fs.lstat(p.base+'/ui-subs.json'), lists=lists_due(p);
    if (!subs && !lists) return {ok:true,changed:0};
    return locked(p,()=>{
        const s=source(p);
        if (mode(p,s)[0]!='write') return error('readonly');
        const r=subs ? refresh(p,s.spec,null,s.rev) : {ok:true,changed:0};
        if (lists) {
            const l=fetch_lists(p,subs ? (source(p).spec ?? s.spec) : s.spec,300);
            put(p.base+LISTS_AUTO,sprintf('%J\n',{at:time(),ok:!!l.ok && !length(l.failed ?? [])}));
        }
        return r;
    });
};
export function api(p) {
    const r=reads(p);
    function write(fn,pluginStart) { return locked(p,()=>{
        const s=source(p); return mode(p,s)[0]=='write' ? fn(s.spec,s.rev) : error('readonly');
    },pluginStart); }
    function profile_write(fn) { return locked(p,()=>{
        const s=source(p);
        return panel_mode(p,s)[0]=='write' ? fn(s) : error('readonly');
    }); }
    return {...r,state:()=>{
        // Панель сама знает, откуда брать плагины: пропавший официальный репозиторий (тот же файл, что
        // кладёт пакет steer) возвращается при открытии, без кнопок. Чужие репозитории не трогаются.
        if (p.trustedBase() && plugin_repo_missing(p)) restore_plugin_repo(p);
        const x=r.state(); if (x?.ok && x.spec) x.xs_titles=sub_titles(p,x.spec); return x; },takeover_scan:()=>takeover_scan(p),takeover_apply:a=>takeover_apply(p,a),takeover_reset:a=>takeover_reset(p,a),zm_migrate_scan:()=>zm_scan(p),zm_migrate_preview:()=>zm_preview(p),
        zm_migrate_apply:a=>zm_apply(p,a),zm_migrate_undo:a=>zm_undo(p,a),core_status:()=>core_status(p),core_install:()=>core_install(p),
        update_status:a=>update_status(p,a),update_run:a=>update_run(p,a),awg_status:()=>awg_status(p),
        awg_install:()=>!p.trustedBase() ? error('readonly') : locked(p,()=>panel_mode(p,source(p))[0]=='write' ? awg_install(p) : error('readonly'),true),
        select:a=>write(spec=>select_member(p,spec,a)),plugin_job:a=>plugin_job(p,a),
        plugin_install:a=>write(spec=>start_job(p,spec,'install',a.id),true),
        plugin_remove:a=>write(spec=>start_job(p,spec,'remove',a.id),true),
        plugin_status:()=>plugin_status(p),
        node_settings:a=>node_settings(p,a),
        awg_options:a=>awg_options(p,source(p),a),
        amnezia_preview:a=>profile_write(s=>amnezia(p,s,a,true)),
        amnezia_import:a=>profile_write(s=>amnezia(p,s,a,false)),
        amnezia_cleanup:a=>profile_write(s=>since(core_version(p),7) ? cleanup(p,s,a,true) :
            fail('upgrade','Для импорта AmneziaVPN нужен Steer от 2.7.0.')),
        xsteer_pending:()=>xs_pending(p),
        xsteer_import:a=>profile_write(s=>xs_import(p,s,a,false)),
        xsteer_enroll:a=>profile_write(s=>xs_import(p,s,a,true)),
        xsteer_cleanup:a=>profile_write(s=>cleanup(p,s,a)),
        xsteer_sub_import:a=>profile_write(s=>sub_import(p,s,a)),
        xsteer_sub_status:a=>sub_status(p,source(p),a),
        xsteer_sub_reenroll:a=>apply(p,{rev:a.rev},spec=>sub_reenroll(p,spec,a)),
        xsteer_status:a=>xs_query(p,source(p),a,'status'),
        xsteer_nodes:a=>xs_query(p,source(p),a,'nodes'),
        xsteer_probe:a=>write((spec,rev)=>xs_query(p,{spec,rev},a,'probe')),
        xsteer_select:a=>apply(p,{rev:a.rev},spec=>xs_path(p,spec,a,true)),
        xsteer_rebuild:a=>apply(p,{rev:a.rev},spec=>xs_path(p,spec,a,false)),
        plugin_update:a=>write(()=>manage_plugins(p,'update',a ?? {}),true),
        plugin_migrate:a=>write(()=>manage_plugins(p,'migrate',a ?? {}),true),
        zapret2_status:()=>z2_status(p),zapret2_results:a=>z2_results(p,a),zapret2_test:a=>z2_test(p,a),
        zapret2_stop:()=>z2_stop(p),zapret2_apply:a=>z2_apply(p,a),zapret2_auto:a=>z2_auto(p,a),
        zapret2_install:()=>z2_install(p),zapret2_clear:a=>z2_clear(p,a),zapret2_game:a=>z2_game(p,a),zapret2_discord:a=>z2_discord(p,a),
        remote_status:()=>remote_status(p),remote_journal:a=>remote_journal(p,a),remote_set:a=>remote_set(p,a),
        remote_pair:a=>remote_pair(p,a),remote_confirm:a=>remote_confirm(p,a),remote_cancel:a=>remote_cancel(p,a),remote_revoke:a=>remote_revoke(p,a),home_url:()=>home_url(p),push_set:a=>push_set(p,a),
        catalog:()=>catalog(p),plugin_get:a=>settings(p,a.id),apply:a=>apply(p,a),
        warp_zm_status:()=>warp_zm_status(p),
        spec_history:()=>history_list(p),spec_history_get:a=>history_get(p,a),
        warp_zm:a=>{
            // Автопочинка: только интервал и строка cron, без задания — отвечает сразу.
            if (a?.cmd=='autofix') {
                if (index([0,5,15,30],a.minutes)<0) return bad();
                if (!p.trustedBase()) return error('readonly');
                return locked(p,()=>{
                    if (panel_mode(p,source(p))[0]!='write') return error('readonly');
                    const r=p.command([p.warpZmWorker,'autofix',a.minutes ? ''+a.minutes : 'off'],15), v=decode(r?.text);
                    return v?.ok===true ? {ok:true} : fail(v?.code ?? 'warp_zm',v?.error ?? 'Не удалось изменить автопочинку WARP.');
                },true);
            }
            const w=warp_zm_args(a); return !w ? bad() : !p.trustedBase() ? error('readonly') : locked(p,()=>panel_mode(p,source(p))[0]=='write' ? start_warp_zm_job(p,w) : error('readonly'),true); },
        warp:a=>a.cmd=='action' || a.cmd=='key' ? write(()=>warp(p,a.cmd,a.args ?? {})) : warp(p,a.cmd,a.args ?? {}),
        subs:()=>{ const s=source(p); return s.spec ? subs(p,s.spec) : fail('no_source',s.spec_error); },
        sub_set:a=>write(spec=>sub_set(p,spec,a)), sub_refresh:a=>write((spec,rev)=>refresh(p,spec,a ?? {},rev)),
        fetch_lists:()=>write(spec=>fetch_lists(p,spec)),plugin_set:a=>write(()=>set_plugin(p,a)),
        // Служба управляется и на чистом роутере до первой спеки: демон без спеки ничего не меняет,
        // а первая запись теперь работает и при запущенной службе.
        engine:a=>index(['start','stop','restart'],a.action)<0 ? bad() : profile_write(()=>{
            const running=p.engine('running')===0;
            if ((a.action=='start' && running) || (a.action=='stop' && !running)) return {ok:true,running};
            return p.engine(a.action)===0 ? {ok:true,running:p.engine('running')===0} : fail('engine','Служба Steer отклонила команду.');
        })};
};
