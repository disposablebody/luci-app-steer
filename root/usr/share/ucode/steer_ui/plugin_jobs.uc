'use strict';
import * as fs from 'fs';
import {decode,fail,local_text} from 'steer_ui.platform';
import {enable_extended,inventory,plugin_id,private_dir,trusted_dir} from 'steer_ui.plugin_catalog';

// Only the kernel-generated token selects a directory. No argv fragment is shell source.
function token(s) { return type(s)=='string' && length(s)==36 && index(s,chr(0))<0 && !!match(s,/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/); }
function err(code,message) { return {ok:false,state:'failed',code,message,log_tail:message}; }
// A byte-capped tail can start in the middle of a UTF-8 character.
function tail(s,n) {
    if (type(s)!='string') return '';
    s=substr(s,-n); let start=0;
    while (start<length(s) && (ord(s,start) & 192)==128) start++;
    return substr(s,start);
}
function clean(s) {
    return trim(join('\n',map(split(tail(s,4096),'\n'),line=>replace(line,/[[:cntrl:]]/g,' '))));
}
function refusal(v,rc) {
    const code=type(v?.code)=='string' ? v.code : 'plugin_failed', msg=clean(v?.error);
    if (rc==124 || rc==137) return err('timeout','Истекло время операции. Перед повтором обновите состояние плагинов.');
    if (code=='plugin.busy') return err(code,'Менеджер плагинов занят другим запросом.');
    if (code=='plugin.no_space_root' || code=='plugin.no_space_tmp') return err(code,'Нет места для установки плагина.');
    if (code=='plugin.archive_download' || code=='plugin.index_download') return err(code,'Не удалось скачать данные: проверьте сеть и доступность репозитория.');
    if ((code=='plugin.package_failed' || code=='plugin.packages_failed' || code=='plugin.net_and_seed') && match(lc(msg),/could not lock|unable to lock|failed to lock|resource temporarily unavailable/)) return err(code,'Пакетный менеджер занят. Повторите позже.');
    if (code=='plugin.needed_by_outputs') return {...err('in_use','Плагин нужен выходам текущей спеки.'),detail:clean(v.args?.outputs)};
    return err(code,substr(msg,0,2048) || 'Менеджер не подтвердил выполнение операции. Обновите состояние плагинов.');
}
function receipt(p,job) {
    if (!token(job)) return fail('invalid_args','Некорректный номер задания.');
    const dir=p.runtime+'/'+job, meta=trusted_dir(p,p.runtime) && trusted_dir(p,dir) ? decode(local_text(dir+'/request',256)) : null;
    if (!meta || !plugin_id(meta.id)) return fail('job_not_found','Задание не найдено или срок его хранения истёк.');
    const readrc=()=>local_text(dir+'/rc',8);
    let rc=readrc();
    if (rc==null) {
        const fp=fs.open(dir+'/lease','re'); if (!fp) return err('job_lost','Не удалось прочитать замок задания.');
        const ended=fp.lock('xn'); fp.close();
        if (!ended) return {ok:true,state:'running',log_tail:clean(local_text(dir+'/log',4096)) || (meta.op=='install' ? 'Установка: ' : 'Удаление: ')+meta.id};
        rc=readrc(); if (rc==null) return err('job_lost','Задание прервано. Проверьте состояние плагинов.');
    }
    const v=decode(local_text(dir+'/out',32768)), log=clean(local_text(dir+'/log',4096));
    let res;
    if (rc=='0\n' && v?.ok===true) {
        let version=v.id===meta.id ? v.version : null;
        for (let r in (v.installed ?? [])) if (r.id===meta.id) version=r.version;
        res={ok:true,state:'done',...(type(version)=='string' ? {version} : {}),log_tail:log || 'Готово.'};
    } else res=refusal(v,int(rc));
    if (!res.ok && log) res.log_tail=tail(log,4095-length(res.message))+'\n'+res.message;
    return res;
}
export function plugin_job(p,a) { return receipt(p,a?.job); };
// Called under the panel write lock. Invalid active metadata never authorizes another write.
export function active_job(p) {
    const path=p.runtime+'/active'; if (!trusted_dir(p,p.runtime) || !fs.lstat(path)) return null;
    const job=local_text(path,36), r=receipt(p,job);
    if (!r.state) return {error:fail('jobs_io','Повреждена запись активного задания.')};
    if (r.state!='running') return null;
    return {job,...decode(local_text(p.runtime+'/'+job+'/request',256))};
};
function blocked(spec,row) {
    const outputs='outputs' in spec ? spec.outputs : {}, names=[];
    if (type(row.kinds)!='array' || row.state=='failed' || (type(outputs)!='array' && type(outputs)!='object'))
        return fail('unverified','Не удалось проверить виды плагина и выходы спеки.');
    for (let key in (type(outputs)=='array' ? map(outputs,(v,i)=>i) : keys(outputs))) {
        const o=outputs[key], name=type(outputs)=='array' ? o?.name : key, k=o?.kind;
        if (type(name)!='string' || type(k)!='string') return fail('unverified','Не удалось определить имя или вид выхода.');
        if (index(row.kinds,k)>=0 || index(row.kinds,k=='tunnel' ? 'tunnel:'+(o.protocol ?? 'vless') : 'tunnel:'+k)>=0) push(names,name);
    }
    return length(names) ? fail('in_use','Плагин нужен выходам текущей спеки.',join(', ',names)) : null;
}
function prune(p) {
    const prev=local_text(p.runtime+'/active',36);
    const dirs=filter(fs.lsdir(p.runtime) ?? [],s=>token(s) && s!=prev);
    if (length(dirs)<15) return;
    sort(dirs,(a,b)=>fs.stat(p.runtime+'/'+a).mtime-fs.stat(p.runtime+'/'+b).mtime);
    for (let id in slice(dirs,0,length(dirs)-14)) {
        const dir=p.runtime+'/'+id;
        for (let f in ['rc','pending','out','log','lease','request','part','nextlog']) fs.unlink(dir+'/'+f);
        fs.rmdir(dir);
    }
}
// ucode has no fork/exec primitive. The constant shell only detaches, drains two
// bounded streams and publishes exit status last. `timeout` owns the command's
// process group; ulimit -f on a package manager would truncate installed files.
const supervise=`(
    umask 077
    : >"$1/log"
    { { /usr/bin/timeout -k 2 "$2" "$3" plugin "$4" "$5" --json; echo "$?" >"$1/pending"; } | tail -c 32768 >"$1/out"; } 2>&1 |
    while dd bs=4096 count=1 of="$1/part" 2>/dev/null && [ -s "$1/part" ]; do
        cat "$1/log" "$1/part" | tail -c 4096 >"$1/nextlog" && mv "$1/nextlog" "$1/log" || exit 1
    done
    mv "$1/pending" "$1/rc"
) </dev/null >/dev/null 2>&1 &`;
export function start_job(p,spec,op,id) {
    if (!plugin_id(id)) return fail('invalid_args','Недопустимый идентификатор плагина.');
    if (!private_dir(p,p.runtime)) return fail('jobs_io','Недоступен закрытый каталог заданий.');
    const active=active_job(p);
    if (active) return active.error ?? (active.id===id && active.op===op ? {ok:true,job:active.job} : fail('busy','Другая операция с плагином ещё выполняется.'));
    const inv=inventory(p,id); if (!inv) return fail('unverified','Менеджер не вернул список установленных плагинов.');
    const row=inv.candidates[id]; if (!row) return fail('unavailable','Этого плагина нет в каталоге роутера.');
    if (op=='remove') {
        if (!row.installed) return fail('not_installed','Плагин не установлен.');
        const r=blocked(spec,inv.own[id]); if (r) return r;
    } else if (row.installed) return fail('already_installed','Плагин уже установлен.');
    if (inv.meta[id]?.preview && !enable_extended(p)) return fail('repo','Не удалось подключить официальный репозиторий плагина.');
    prune(p);
    const job=trim(fs.readfile('/proc/sys/kernel/random/uuid') ?? ''), dir=p.runtime+'/'+job;
    if (!token(job) || !fs.mkdir(dir,448)) return fail('jobs_io','Не удалось создать задание.');
    // Not CLOEXEC: the detached supervisor owns this flock from before publication
    // through rc/rename, even across a restart of rpcd. No PID reuse or clock leases.
    const lease=fs.open(dir+'/lease','a',384); let ok=false;
    try {
        if (lease?.lock('xn') && fs.writefile(dir+'/request',sprintf('%J',{op,id})) && fs.writefile(p.runtime+'/next',job)==36 && fs.rename(p.runtime+'/next',p.runtime+'/active')) {
            const cmd=op=='remove' ? 'remove' : row.source=='seed' ? 'ensure' : 'install';
            ok=system(['/bin/sh','-c',supervise,'steer-ui',dir,''+p.jobSeconds,p.cli,cmd,id])===0;
        }
    } catch (_) { ok=false; }
    lease?.close();
    return ok ? {ok:true,job} : fail('jobs_io','Не удалось запустить задание.');
};
