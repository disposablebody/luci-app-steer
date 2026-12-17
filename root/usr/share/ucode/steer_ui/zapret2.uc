'use strict';
// Zapret2: тест стратегий и автоподбор по расписанию.
// Порядок подбора, набор сайтов, проверка открываемости, правило «применять, только если открылось
// заметно больше» и подбор сборки под роутер перенесены из Zapret Manager (StressOzz/Zapret-Manager,
// Apache-2.0: _do_test_run_core, _test_check_url, _za_main, _za_youtube, _za_need, _z2_gh_pick).
// Там тест меняет NFQWS_OPT первого zapret; здесь кандидаты — секции strategy в /etc/config/zapret2.
import * as fs from 'fs';
import {decode,fail,local_text} from 'steer_ui.platform';
import {private_dir} from 'steer_ui.plugin_catalog';
import {arch,install_package,pm_tail} from 'steer_ui.core';

const REPO='alex0310/zapret2-openwrt';
const API='https://api.github.com/repos/'+REPO+'/releases/latest', DL='https://github.com/'+REPO+'/releases/download/';
const SUITE='https://raw.githubusercontent.com/hyperion-cs/dpi-checkers/refs/heads/main/ru/tcp-16-20/suite.v2.json';
// Список из _test_prepare_urls Zapret Manager.
const SITES=[
    ['gosuslugi.ru','https://www.gosuslugi.ru'],['esia.gosuslugi.ru','https://esia.gosuslugi.ru'],['nalog.ru','https://nalog.ru'],
    ['lkfl2.nalog.ru','https://lkfl2.nalog.ru'],['rutube.ru','https://rutube.ru'],['ntc.party','https://ntc.party/'],
    ['instagram.com','https://instagram.com'],['facebook.com','https://facebook.com'],['rutracker.org','https://rutracker.org'],
    ['nnmclub.to','https://nnmclub.to'],['rutor.info','https://rutor.info'],['openwrt.org','https://openwrt.org'],
    ['discord.com','https://discord.com'],['x.com','https://x.com'],['forum.ru-board.com','https://forum.ru-board.com'],
    ['play.google.com','https://play.google.com'],['downloads.openwrt.org','https://downloads.openwrt.org'],
    ['raw.githubusercontent.com','https://raw.githubusercontent.com/']];
// TEST_YT_DOMAINS Zapret Manager (список от romanvht).
const YT=['youtu.be','youtube.com','i.ytimg.com','i9.ytimg.com','yt3.ggpht.com','yt4.ggpht.com','googleapis.com','jnn-pa.googleapis.com',
    'googleusercontent.com','signaler-pa.youtube.com','youtubei.googleapis.com','manifest.googlevideo.com','yt3.googleusercontent.com',
    'rr4---sn-q4flrnsl.googlevideo.com','rr5---sn-n8v7knez.googlevideo.com','rr2---sn-q4fl6ndl.googlevideo.com','rr1---sn-q4fl6n6y.googlevideo.com',
    'rr1---sn-4axm-n8vs.googlevideo.com','rr2---sn-hgn7ynek.googlevideo.com','rr14---sn-n8v7kn7r.googlevideo.com','rr16---sn-axq7sn76.googlevideo.com',
    'rr4---sn-jvhnu5g-c35d.googlevideo.com','rr1---sn-8ph2xajvh-5xge.googlevideo.com','rr1---sn-xguxaxjvh-gufl.googlevideo.com',
    'rr1---sn-gvnuxaxjvh-5gie.googlevideo.com','rr1---sn-gvnuxaxjvh-o8ge.googlevideo.com','rr5---sn-gvnuxaxjvh-n8vk.googlevideo.com',
    'rr10---sn-gvnuxaxjvh-304z.googlevideo.com','rr12---sn-gvnuxaxjvh-bvwz.googlevideo.com','rr1---sn-ug5onuxaxjvh-p3ul.googlevideo.com',
    'rr1---sn-ug5onuxaxjvh-n8v6.googlevideo.com','rr1---sn-u5uuxaxjvhg0-ocje.googlevideo.com'];
export const KEYS=['current','main','youtube','domains','custom'];
const GROUPS=['main','youtube'];
const DEFAULTS={time:'',mode:'main',youtube:false,nochange:false,domains:[],custom:'',log:[]};

export function paths(p) {
    const o=p.zapret2 ?? {}, confdir=o.confdir ?? '/etc/config';
    return {confdir,conf:confdir+'/zapret2',init:o.init ?? '/etc/init.d/zapret2',zapret1:o.zapret1 ?? '/etc/init.d/zapret',
        run:o.run ?? '/tmp/steer-ui-zapret2',state:o.state ?? '/etc/steer-ui',worker:o.worker ?? '/usr/libexec/steer-ui-zapret2',
        check:o.check ?? '/usr/libexec/steer-ui-zapret2-check',cron:o.cron ?? '/usr/libexec/steer-ui-zapret2-cron',
        catalog:o.catalog ?? '/usr/share/steer-ui/zapret2-strategies.json',unzip:o.unzip ?? ['/usr/bin/unzip','/bin/unzip'],
        suite:o.suite ?? SUITE,api:o.api ?? API,dl:o.dl ?? DL,seconds:o.seconds ?? 7200,wait:o.wait ?? 15,settle:o.settle ?? 2000,
        ops:o.ops ?? {}};
};
function ops(p,z) {
    const o=z.ops;
    return {
        service:o.service ?? (act=>p.command([z.init,act],act=='status' ? 10 : 90,act!='status')),
        check:o.check ?? ((list,out,stop,n)=>p.command([z.check,list,out,stop],int((n+7)/8)*9+15,true)),
        sleep:o.sleep ?? (ms=>sleep(ms)),
        download:o.download ?? ((url,file,seconds)=>p.download(url,file,seconds)),
        spawn:o.spawn ?? (args=>system(['/bin/sh','-c','secs=$1; shift; ( umask 077; exec /usr/bin/timeout -k 5 "$secs" "$@" ) </dev/null >/dev/null 2>&1 &',
            'steer-ui-zapret2',''+z.seconds,z.worker,...args])===0),
    };
}
const bad=m=>fail('invalid_args',m ?? 'Проверьте параметры запроса.');
function write(path,data) {
    const tmp=fs.dirname(path)+'/.'+fs.basename(path)+'.steer-ui';
    if (!fs.writefile(tmp,data)) { fs.unlink(tmp); return false; }
    if (!fs.rename(tmp,path)) { fs.unlink(tmp); return false; }
    return true;
}
const json_file=(path,max)=>decode(local_text(path,max ?? 1048576));
function listify(v) { return type(v)=='array' ? v : v==null ? [] : [''+v]; }
function words(v) { return filter(split(join(' ',listify(v)),/[ ,]+/),w=>w!=''); }
// uci2config: у strategy enabled по умолчанию 1, у blob — 0.
const off=v=>index(['0','no','off','false','disabled'],v)>=0;
const on=v=>index(['1','yes','on','true','enabled'],v)>=0;

// ---------- Разбор конфига ----------
export function covers443(port) {
    for (let part in split(port ?? '443',',')) {
        const m=match(trim(part),/^([0-9]{1,5})(-([0-9]{1,5}))?$/); if (!m) continue;
        const a=int(m[1]), b=m[3] ? int(m[3]) : a;
        if (a<=443 && 443<=b) return true;
    }
    return false;
};
// main — общая TLS-стратегия без списка сайтов (v1…v10 у ZM), youtube — со списком list_hosts_youtube.
// Discord, игры, DoH, QUIC и стратегии по спискам не трогаются.
export function classify(name,s) {
    const proto=words(s.protocol), hl=words(s.hostlist);
    if (match(name,/discord|game|doh|dns/i)) return null;
    if (length(proto) && index(proto,'tcp')<0) return null;
    if (!covers443(s.port ?? '443')) return null;
    if (index(hl,'list_hosts_youtube')>=0) return 'youtube';
    return length(hl) ? null : 'main';
};
export function blobs(script) {
    const out=[];
    for (let m in match(script ?? '',/(blob|pattern)=(blob_[A-Za-z0-9_.]+)/g) ?? []) if (index(out,m[2])<0) push(out,m[2]);
    return out;
};
export function model(all) {
    const m={format:'unknown',legacy:false,strategies:[],blobs:{},lists:{}};
    if (type(all)!='object') return m;
    const secs=sort(values(all),(a,b)=>(a['.index'] ?? 0)-(b['.index'] ?? 0));
    for (let s in secs) {
        const t=s['.type'], n=s['.name'];
        if (t=='strategy') push(m.strategies,{name:n,group:classify(n,s),on:!off(s.enabled),blobs:blobs(s.script)});
        else if (t=='blob') m.blobs[n]={on:on(s.enabled),path:s.path};
        else if (t=='list') m.lists[n]=true;
        else if ('NFQWS2_OPT' in s || 'NFQWS_OPT' in s) m.legacy=true;
    }
    m.format=length(m.strategies) ? 'sections' : m.legacy ? 'legacy' : 'unknown';
    return m;
};
export function current(m,group) { return map(filter(m.strategies,s=>s.group==group && s.on),s=>s.name); };
function cursor(p,z) {
    let mod; try { mod=require('uci'); } catch (_) { return null; }
    if (!private_dir(p,z.run) || !private_dir(p,z.run+'/uci')) return null;
    // Свой каталог изменений: несохранённые правки LuCI в /tmp/.uci не попадут в наш commit.
    return mod.cursor(z.confdir,z.run+'/uci');
}
function load(p,z) {
    if (fs.stat(z.conf)?.type!='file') return null;
    const c=cursor(p,z); if (!c) return null;
    return {c,m:model(c.get_all('zapret2'))};
}
export function catalog(z) {
    const out=[];
    for (let e in json_file(z.catalog,262144)?.strategies ?? [])
        if (type(e?.name)=='string' && match(e.name,/^[A-Za-z0-9_]{1,40}$/) && index(GROUPS,e.group)>=0 && type(e.script)=='string') push(out,e);
    return out;
};
export function candidates(m,cat,group) {
    const out=[], seen={};
    for (let s in m.strategies) if (s.group==group) { push(out,{name:s.name,sec:s.name,group,source:'config',blobs:s.blobs}); seen[s.name]=true; }
    for (let e in cat) if (e.group==group && !seen[e.name]) push(out,{name:e.name,sec:e.name,group,source:'catalog',blobs:blobs(e.script)});
    return out;
};

// ---------- Ввод человека ----------
// Формат как у /root/custom_test.txt Zapret Manager: строка «#имя», под ней аргументы nfqws2.
// В тексте нет кавычек, $, ` и \: uci2config склеивает скрипт в одну строку для оболочки.
export function parse_custom(text) {
    if (type(text)!='string' || length(text)>16384) return {list:null,error:'Список своих стратегий длиннее 16 КБ.'};
    const out=[]; let cur=null;
    for (let raw in split(replace(text,/\r/g,''),'\n')) {
        const line=trim(raw); if (line=='') continue;
        if (substr(line,0,1)=='#') {
            const name=trim(substr(line,1));
            if (name=='' || length(name)>80 || match(name,/[[:cntrl:]'"\\$`|]/)) return {list:null,error:'Имя стратегии после # — до 40 знаков, без кавычек, $, ` и |.'};
            for (let c in out) if (c.name==name) return {list:null,error:'Имя «'+name+'» повторяется.'};
            cur={name,lines:[]}; push(out,cur); continue;
        }
        if (!cur) return {list:null,error:'Каждая стратегия начинается со строки «#имя».'};
        if (length(line)>1024 || !match(line,/^--[A-Za-z0-9_=:,.+\/<>@%~# -]+$/)) return {list:null,error:'В «'+cur.name+'» строка должна начинаться с -- и не содержать кавычек, $, ` и \\.'};
        push(cur.lines,line);
    }
    if (!length(out)) return {list:null,error:'Добавьте хотя бы одну стратегию: строка «#имя», под ней аргументы.'};
    if (length(out)>30) return {list:null,error:'Не больше 30 своих стратегий за раз.'};
    for (let c in out) if (!length(c.lines)) return {list:null,error:'У «'+c.name+'» нет аргументов.'};
    return {list:map(out,c=>({name:c.name,script:join('\n',c.lines)})),error:null};
};
export function parse_domains(list) {
    if (type(list)!='array' || length(list)>100) return {list:null,error:'Укажите до 30 доменов.'};
    const out=[];
    for (let d in list) {
        if (type(d)!='string' || length(d)>300) return {list:null,error:'Укажите до 30 доменов.'};
        let h=lc(trim(d)); h=replace(h,/^[a-z]+:\/\//,''); h=replace(h,/[\/?#:].*$/,'');
        if (h=='') continue;
        if (length(h)>253 || !match(h,/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/)) return {list:null,error:'Не похоже на домен: '+substr(d,0,80)};
        if (index(out,h)<0) push(out,h);
    }
    if (!length(out)) return {list:null,error:'Введите хотя бы один домен.'};
    return {list:slice(out,0,30),error:null};
};

// ---------- Выбор победителя (_za_main / _za_youtube) ----------
// Разница меньше 5 % (но не меньше 2 сайтов) — шум одной пробы.
export function need(total) { const n=int((total ?? 0)*5/100); return n<2 ? 2 : n; };
export function ctrl_high(ctrl) { return !!ctrl && ctrl.total>0 && ctrl.ok*100>=ctrl.total*80; };
export function ranked(items) {
    const rows=map(items,(it,i)=>({it,i}));
    return map(sort(rows,(a,b)=>{
        const ea=!!a.it.error, eb=!!b.it.error;
        if (ea!=eb) return ea ? 1 : -1;
        return (b.it.ok-a.it.ok) || (a.i-b.i);
    }),r=>r.it);
};
export function best_of(items) { for (let it in ranked(items)) if (!it.error && !it.probe) return it; return null; };
// cur — текущая настройка группы на тех же сайтах сразу после теста.
export function decide(r) {
    if (r.nochange) return 'nochange';
    if (r.stopped || !r.best) return 'none';
    if (ctrl_high(r.ctrl)) return 'ctrl';
    if (r.ctrl && r.best.ok<=r.ctrl.ok) return 'useless';
    if (r.cur?.name!=null && r.cur.name===r.best.name) return 'kept';
    const cok=r.cur?.ok ?? 0;
    if (r.best.ok<=cok) return 'kept';
    return r.best.ok-cok<need(r.best.total) ? 'close' : 'apply';
};
// После применения: открылось меньше, чем было, — ещё одна проба; снова меньше — откат.
export function verified(before,first,second) { return first>=before || (second!=null && second>=before); };

// ---------- Подбор сборки (_z2_gh_arch_cands, _z2_gh_pick) ----------
export function arch_candidates(a) {
    const out=[a];
    if (index(['aarch64_cortex-a73','aarch64_cortex-a57','aarch64_cortex-a55','aarch64_cortex-a35','aarch64_cortex-a65'],a)>=0) push(out,'aarch64_cortex-a53');
    if (a=='mipsel_24kc') push(out,'@none');
    if (match(a,/^aarch64_/)) push(out,'aarch64_generic');
    if (a=='arm_cortex-a9_neon' || a=='arm_cortex-a9_vfpv3-d16') push(out,'arm_cortex-a9');
    if (a=='arm_cortex-a7_vfpv4') push(out,'arm_cortex-a7_neon-vfpv4','arm_cortex-a7');
    return uniq(out);
};
function vcmp(a,b) {
    const x=split(a,'.'), y=split(b,'.');
    for (let i=0;i<max(length(x),length(y));i++) { const d=int(x[i] ?? 0)-int(y[i] ?? 0); if (d) return d; }
    return 0;
}
export function pick_asset(names,tag,a,release,apk) {
    const ver=replace(tag ?? '',/^v/,''), snapshot=!match(release ?? '',/^[0-9]+\.[0-9]+/);
    const branch=match(release ?? '',/^([0-9]+\.[0-9]+)/)?.[1], major=snapshot ? (apk ? '25' : '24') : split(release,'.')[0];
    if (!match(ver,/^[0-9][0-9A-Za-z.+-]*$/)) return null;
    for (let cand in arch_candidates(a)) {
        const pre='zapret2-openwrt-'+ver+'-'+(cand=='@none' ? '' : cand+'-');
        let best=null;
        for (let f in names) {
            if (type(f)!='string' || index(f,pre)!=0 || substr(f,-4)!='.zip') continue;
            const suf=substr(f,length(pre),length(f)-length(pre)-4);
            if (cand=='@none' && match(suf,/^[A-Za-z]/)) continue;
            const isapk=substr(suf,-4)=='-apk';
            if (isapk!=!!apk) continue;
            const bv=isapk ? substr(suf,0,length(suf)-4) : suf;
            if (!match(bv,/^[0-9]+(\.[0-9]+)*$/)) continue;
            let pri=0;
            if (snapshot) pri=index(bv,major+'.')==0 ? 0 : 1;
            else if (bv!=branch && index(bv,branch+'.')!=0) continue;
            if (!best || pri<best.pri || (pri==best.pri && vcmp(bv,best.bv)>0)) best={file:f,bv,pri};
        }
        if (best) return {file:best.file,arch:cand=='@none' ? a : cand,build:best.bv};
    }
    return null;
};

// ---------- Состояние ----------
function settings(z) {
    const v=json_file(z.state+'/zapret2.json',262144), s={...DEFAULTS,...(type(v)=='object' ? v : {})};
    s.log=type(v?.log)=='array' ? v.log : [];
    s.domains=type(v?.domains)=='array' ? v.domains : [];
    return s;
}
function update_settings(p,z,fn) {
    if (!private_dir(p,z.state)) return false;
    const lk=fs.open(z.state+'/zapret2.lock','a',384); if (!lk?.lock('x')) { lk?.close(); return false; }
    let ok=false;
    try { const s=settings(z); fn(s); ok=write(z.state+'/zapret2.json',sprintf('%J\n',s)); } catch (_) { ok=false; }
    lk.close(); return ok;
}
export function busy(p,z) {
    if (!fs.lstat(z.run)) return false;
    const st=fs.stat(z.run+'/starting');
    if (st && time()-st.mtime<30) return true;
    if (!private_dir(p,z.run)) return true;
    const fp=fs.open(z.run+'/lock','a',384); if (!fp) return true;
    const free=fp.lock('xn'); fp.close();
    return !free;
};
const results_path=(z,key)=>z.run+'/results-'+key+'.json';
function svc_running(o) { return !!match(o.service('status')?.text ?? '',/(^|\n)running/); }
function restart(z,o) {
    o.service('restart');
    for (let i=0;i<z.wait;i++) {
        if (svc_running(o)) { o.sleep(z.settle); return true; }
        o.sleep(1000);
    }
    return false;
}
function put_conf(z,data) {
    const mode=fs.stat(z.conf)?.mode, ok=write(z.conf,data);
    if (ok && mode!=null && fs.chmod) fs.chmod(z.conf,mode & 511);
    return ok;
}
// Восстановление после сбоя посреди теста (_test_recover): копия лежит на флеше.
function restore(p,z,o) {
    const path=z.state+'/zapret2.backup', data=fs.readfile(path);
    if (data==null) return false;
    const meta=json_file(path+'.json',4096);
    if (!put_conf(z,data)) return false;
    if (meta?.running===false) o.service('stop'); else restart(z,o);
    fs.unlink(path); fs.unlink(path+'.json');
    return true;
}
export function recover(p) {
    const z=paths(p);
    if (!fs.stat(z.state+'/zapret2.backup') || busy(p,z)) return false;
    return restore(p,z,ops(p,z));
};

// ---------- Работа с конфигом ----------
function section_for(m,cand,cat,custom) {
    if (cand.source=='catalog') {
        for (let e in cat) if (e.name==cand.name && e.group==cand.group) {
            const s={...e}; delete s.name; delete s.group;
            if (s.hostlist_exclude) s.hostlist_exclude=filter(listify(s.hostlist_exclude),l=>m.lists[l]);
            if (!length(s.hostlist_exclude ?? [])) delete s.hostlist_exclude;
            return s;
        }
        return null;
    }
    if (cand.source!='custom') return null;
    const ex=filter(['list_hosts_user_exclude',...(cand.group=='main' ? ['list_hosts_youtube'] : [])],l=>m.lists[l]);
    return {port:'443',protocol:['tcp'],filter_l3:['ipv4'],filter_l7:['tls'],
        ...(cand.group=='youtube' ? {hostlist:['list_hosts_youtube']} : {}),...(length(ex) ? {hostlist_exclude:ex} : {}),script:custom};
}
function missing_blobs(m,cand) { return filter(cand.blobs,b=>!m.blobs[b]); }
// Включить кандидата и выключить остальных в его группе; блобы, на которые он ссылается, включить.
function put_candidate(c,m,cand,cat) {
    const body=cand.source=='config' ? null : section_for(m,cand,cat,cand.script);
    if (cand.source!='config' && !body) return false;
    for (let s in m.strategies) if (s.group==cand.group && s.name!=cand.sec) c.set('zapret2',s.name,'enabled','0');
    if (body) {
        c.delete('zapret2',cand.sec);
        c.set('zapret2',cand.sec,'strategy');
        c.set('zapret2',cand.sec,'enabled','1');
        for (let k in ['port','protocol','filter_l3','filter_l7','hostlist','hostlist_exclude','script'])
            if (k in body) c.set('zapret2',cand.sec,k,body[k]);
    } else c.set('zapret2',cand.sec,'enabled','1');
    for (let b in cand.blobs) c.set('zapret2',b,'enabled','1');
    return !!c.commit('zapret2');
}
function custom_candidates(s,group) {
    const list=parse_custom(s.custom).list;
    return map(list ?? [],(e,i)=>({name:e.name,sec:group=='youtube' ? 'steerui_custom_yt' : 'steerui_custom',group,source:'custom',script:e.script,blobs:blobs(e.script)}));
}
function find_candidate(p,z,m,key,name,group) {
    if (key) {
        const r=json_file(results_path(z,key));
        for (let it in r?.items ?? []) if (it.name===name && it.cand) return it.cand;
        return null;
    }
    for (let c in candidates(m,catalog(z),group)) if (c.name===name) return c;
    return null;
}
// Применить насовсем: кнопка «Применить» и автоподбор. При отказе службы — прежний конфиг.
function apply_candidate(p,z,o,cand) {
    const l=load(p,z); if (!l) return fail('not_installed','Zapret2 не установлен.');
    if (l.m.format!='sections') return fail('format','В этой сборке zapret2 нет секций strategy.');
    const miss=missing_blobs(l.m,cand);
    if (length(miss)) return fail('blob','Для стратегии нужен блоб '+miss[0]+', а в конфиге zapret2 его нет.');
    const before=fs.readfile(z.conf);
    if (!put_candidate(l.c,l.m,cand,catalog(z))) return fail('uci','Не удалось записать конфиг zapret2.');
    if (!restart(z,o)) {
        if (before!=null) { put_conf(z,before); restart(z,o); }
        return fail('start','zapret2 не запустился с этой стратегией, вернули прежнюю настройку.');
    }
    return {ok:true};
}

// ---------- Задание: прогресс и журнал ----------
function job_state(p,z) {
    let st={log:[]};
    return {
        get:()=>st,
        set:(fields,line)=>{
            st={...st,...fields};
            if (line) { push(st.log,line); if (length(st.log)>40) st.log=slice(st.log,-40); }
            write(z.run+'/progress.json',sprintf('%J',st));
        },
    };
}
function urls_for(p,z,o,target,s) {
    if (target=='youtube') return map(YT,h=>({name:h,url:'https://'+h+'/'}));
    if (target=='domains') return map(s.domains,h=>({name:h,url:'https://'+h+'/'}));
    const out=map(SITES,e=>({name:e[0],url:e[1]})), tmp=z.run+'/suite.json';
    // Набор dpi-checkers (hyperion-cs): обрыв TLS после 16–20 КБ. В ZM адрес без схемы уходит по HTTP,
    // здесь — по HTTPS: стратегии zapret2 в этом тесте работают на 443.
    if (o.download(z.suite,tmp,15)) {
        for (let e in json_file(tmp,262144) ?? []) {
            const h=type(e?.host)=='string' ? lc(e.host) : '';
            if (length(out)<80 && match(h,/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/) && !length(filter(out,x=>x.name==h)))
                push(out,{name:h,url:'https://'+h+'/'});
        }
    }
    fs.unlink(tmp);
    return out;
}
function stopped(z) { return !!fs.stat(z.run+'/stop'); }
export function measure(z,o,urls) {
    const lf=z.run+'/urls.txt', of=z.run+'/check.out', names={};
    for (let u in urls) names[u.name]=true;
    fs.writefile(lf,join('',map(urls,u=>u.name+'|'+u.url+'\n'))); fs.unlink(of);
    o.check(lf,of,z.run+'/stop',length(urls));
    const r={ok:0,total:length(urls),fail:[],why:{}}, seen={};
    for (let line in split(fs.readfile(of,1048576) ?? '','\n')) {
        const w=split(trim(line),' ');
        if (!names[w[1]] || seen[w[1]]) continue;
        seen[w[1]]=true;
        if (w[0]=='ok') r.ok++;
        else { push(r.fail,w[1]); if (w[2]=='dns' || w[2]=='ip') r.why[w[1]]=w[2]; }
    }
    for (let u in urls) if (!seen[u.name]) push(r.fail,u.name);
    fs.unlink(lf); fs.unlink(of);
    return r;
};
const LABEL={main:'Основная стратегия',youtube:'YouTube',domains:'Ваши сайты',custom:'Свои стратегии',current:'Текущая настройка'};
// Перебор (_do_test_run_core): замер без zapret2, затем каждый кандидат; в конце — исходный конфиг.
function run_test(p,z,o,job,js) {
    const s=settings(z), mode=job.mode, target=mode=='custom' ? job.target : mode=='youtube' ? 'youtube' : mode=='domains' ? 'domains' : 'sites';
    const group=mode=='youtube' || (mode=='custom' && target=='youtube') ? 'youtube' : 'main';
    const res={key:mode,mode,target,group,at:time(),urls:0,control:null,items:[],current:[],done:false,stopped:false};
    const save=()=>{ res.items=ranked(res.items); write(results_path(z,mode),sprintf('%J',res)); };
    js.set({phase:'urls',key:mode,n:0,total:0,name:''},'==> '+LABEL[mode]+': собираем список сайтов');
    if (mode=='current') {
        const sets=[['Заблокированные сайты',urls_for(p,z,o,'sites',s)],['YouTube',urls_for(p,z,o,'youtube',s)]];
        res.urls=length(sets[0][1])+length(sets[1][1]);
        restart(z,o);
        for (let i,set in sets) {
            if (stopped(z)) { res.stopped=true; break; }
            js.set({phase:'check',n:i+1,total:2,name:set[0]},'==> '+set[0]+': '+length(set[1])+' адресов');
            push(res.items,{name:set[0],probe:true,...measure(z,o,set[1])}); save();
        }
        res.done=true; save();
        return {ok:true,res};
    }
    const urls=urls_for(p,z,o,target,s);
    if (!length(urls)) return fail('no_urls','Нет сайтов для проверки.');
    res.urls=length(urls);
    const l=load(p,z); if (!l) return fail('not_installed','Zapret2 не установлен.');
    if (l.m.format!='sections') return fail('format','В этой сборке zapret2 нет секций strategy — подбирать нечего.');
    const cands=mode=='custom' ? custom_candidates(s,group) : candidates(l.m,catalog(z),group);
    if (!length(cands)) return fail('no_candidates','Нет стратегий для перебора.');
    res.current=current(l.m,group);
    const was=svc_running(o);
    if (!private_dir(p,z.state) || !write(z.state+'/zapret2.backup',fs.readfile(z.conf) ?? '') ||
        !write(z.state+'/zapret2.backup.json',sprintf('%J',{running:was,at:time()})))
        return fail('backup','Не удалось сохранить копию конфига zapret2.');
    js.set({phase:'control',total:length(cands)},'==> Стратегий: '+length(cands)+', адресов: '+length(urls));
    js.set({},'==> Контрольный тест: zapret2 выключен');
    o.service('stop');
    res.control=measure(z,o,urls); save();
    js.set({},'   результат: '+res.control.ok+' из '+res.control.total);
    for (let i,cand in cands) {
        if (stopped(z)) { res.stopped=true; break; }
        js.set({phase:'strategy',n:i+1,name:cand.name},'==> ['+(i+1)+'/'+length(cands)+'] '+cand.name);
        const item={name:cand.name,source:cand.source,cand,total:length(urls),ok:0,fail:[],why:{}};
        const cur=load(p,z), miss=cur ? missing_blobs(cur.m,cand) : [];
        if (!cur) item.error='uci';
        else if (length(miss)) { item.error='blob'; item.detail=miss[0]; }
        else if (!put_candidate(cur.c,cur.m,cand,catalog(z))) item.error='uci';
        else if (!restart(z,o)) item.error='start';
        else { const r=measure(z,o,urls); item.ok=r.ok; item.fail=r.fail; item.why=r.why; }
        if (!item.error) item.fail=item.fail ?? [];
        else item.fail=map(urls,u=>u.name);
        js.set({},item.error ? '   пропущена: '+({blob:'нет блоба '+item.detail,start:'zapret2 не запустился',uci:'не записался конфиг'})[item.error]
            : '   результат: '+item.ok+' из '+item.total);
        push(res.items,item); save();
    }
    js.set({phase:'restore',name:''},res.stopped ? '==> Тест остановлен, возвращаем настройки' : '==> Тест завершён, возвращаем настройки');
    restore(p,z,o);
    res.done=true; save();
    const b=best_of(res.items);
    if (b) js.set({},'==> Лучшая: '+b.name+' — '+b.ok+' из '+b.total);
    return {ok:true,res,urls};
}
function log_entry(p,z,e) {
    update_settings(p,z,s=>{
        e.at=time(); push(s.log,e); if (length(s.log)>10) s.log=slice(s.log,-10);
        s['last_'+e.kind]=e;
    });
}
const SAY={nochange:'Включено «Не менять стратегию» — ничего не меняем',none:'Лучшую стратегию определить не удалось — оставляем текущую',
    ctrl:'Сайты открываются и без zapret2 — стратегию не меняем',useless:'Ни одна стратегия не открыла больше, чем без zapret2 — не меняем',
    kept:'Текущая настройка не хуже — оставляем её',close:'Разница в пределах погрешности — оставляем текущую',
    applied:'Новая стратегия применена',rollback:'После применения открылось меньше — вернули прежнюю',error:'Подбор не удался'};
// Автоподбор (_za_main, _za_youtube): тест, замер текущей настройки, решение, проверка после применения.
function run_auto(p,z,o,js) {
    const s=settings(z), groups=s.mode=='youtube' ? ['youtube'] : ['main',...(s.youtube ? ['youtube'] : [])];
    js.set({auto:true},'==> Автоподбор: '+join(', затем ',map(groups,g=>LABEL[g])));
    for (let g in groups) {
        const e={kind:g,best:null,best_ok:0,total:0,cur:'',cur_ok:0,ctrl_ok:0,result:'none'};
        if (settings(z).nochange) { e.result='nochange'; js.set({},'==> '+SAY.nochange); log_entry(p,z,e); continue; }
        const t=run_test(p,z,o,{mode:g},js);
        if (!t.ok) { e.result='error'; e.message=t.message; js.set({},'!! '+t.message); log_entry(p,z,e); continue; }
        const res=t.res, best=best_of(res.items);
        e.cur=join(' + ',res.current); e.total=res.urls; e.ctrl_ok=res.control?.ok ?? 0;
        if (best) { e.best=best.name; e.best_ok=best.ok; }
        let cur=null;
        if (best && !res.stopped && !ctrl_high(res.control) && best.ok>(res.control?.ok ?? 0)) {
            js.set({phase:'current',name:e.cur},'==> Проверяем текущую настройку ('+(e.cur || 'нет')+') на тех же сайтах');
            const r=measure(z,o,t.urls);
            cur={name:length(res.current)==1 ? res.current[0] : null,ok:r.ok}; e.cur_ok=r.ok;
            js.set({},'   текущая: '+r.ok+' из '+r.total+', лучшая из теста: '+best.name+' — '+best.ok);
        }
        let d=decide({best,ctrl:res.control,cur,stopped:res.stopped,nochange:settings(z).nochange});
        if (d=='apply') {
            const before=fs.readfile(z.conf);
            js.set({phase:'apply',name:best.name},'==> Применяем '+best.name);
            const a=apply_candidate(p,z,o,best.cand);
            if (!a.ok) { d='error'; e.message=a.message; }
            else {
                js.set({phase:'verify'},'==> Проверяем после применения');
                const v1=measure(z,o,t.urls).ok, v2=v1<cur.ok ? measure(z,o,t.urls).ok : null;
                if (verified(cur.ok,v1,v2)) d='applied';
                else { d='rollback'; if (before!=null) { put_conf(z,before); restart(z,o); } }
            }
        }
        e.result=d;
        js.set({},'==> '+SAY[d]+(d=='close' ? ' (нужно не меньше '+need(best.total)+')' : ''));
        log_entry(p,z,e);
    }
    return true;
}

// ---------- Установка (_z2_core_install) ----------
function release(p) { return match(fs.readfile(p.releaseFile,8192) ?? '',/(^|\n)DISTRIB_RELEASE=['"]?([A-Za-z0-9._-]{1,64})['"]?(\r?\n|$)/)?.[2]; }
function unzip_bin(z) { for (let b in z.unzip) if (fs.access(b,'x')) return b; return null; }
function run_install(p,z,o,js) {
    const step=(phase,message)=>js.set({phase},message);
    const dir=z.run+'/install';
    js.set({kind:'install'});
    if (fs.stat(z.zapret1)) return fail('zapret1','Установлен zapret (первая версия). Он несовместим с zapret2 — сначала удалите его.');
    if (fs.stat(z.init)) return fail('installed','zapret2 уже установлен.');
    const a=arch(p), rel=release(p), apk=!!fs.stat(p.apk), mgr=apk ? p.apk : p.opkg;
    if (!a) return fail('arch','Не удалось определить архитектуру роутера.');
    if (!fs.access(mgr,'x')) return fail('manager','Не найден пакетный менеджер OpenWrt.');
    if (rel && !match(rel,/^(24|25)\./) && !match(rel,/SNAPSHOT/i)) return fail('openwrt','Сборки zapret2 есть для OpenWrt 24 и 25, а здесь '+rel+'.');
    if (!private_dir(p,dir)) return fail('io','Недоступен каталог задания.');
    for (let f in fs.lsdir(dir) ?? []) fs.unlink(dir+'/'+f);
    step('release','Ищем последний выпуск zapret2 на GitHub ('+REPO+')…');
    if (!o.download(z.api,dir+'/release.json',30)) return fail('download','GitHub не ответил. Проверьте интернет на роутере.');
    const info=json_file(dir+'/release.json',4194304), tag=info?.tag_name;
    if (type(tag)!='string' || !match(tag,/^v[0-9][0-9A-Za-z.+-]{0,40}$/)) return fail('release','Не удалось прочитать номер выпуска zapret2.');
    const pick=pick_asset(map(info.assets ?? [],x=>x?.name),tag,a,rel,apk);
    if (!pick) return fail('unavailable','В выпуске '+tag+' нет сборки для '+a+(rel ? ' под OpenWrt '+rel : '')+'.');
    step('download','Скачиваем '+pick.file+'…');
    if (!o.download(z.dl+tag+'/'+pick.file,dir+'/pkg.zip',120)) return fail('download','Архив zapret2 не скачался.');
    let uz=unzip_bin(z);
    if (!uz) {
        // unzip ставится сам. Первая попытка — по готовому индексу (opkg без него не может), при неудаче
        // индекс обновляется и попытка повторяется; вывод менеджера уходит в журнал и в текст ошибки.
        const add=[mgr,...(apk ? ['add'] : ['install']),'unzip'];
        step('unzip','Ставим unzip…');
        if (!apk) p.command([mgr,'update'],120,true);
        let r=p.packageInstall(add); uz=unzip_bin(z);
        if (!uz) {
            const t=pm_tail(r?.text); if (t) js.set({},t);
            step('unzip','Обновляем список пакетов и ставим unzip ещё раз…');
            const u=p.packageInstall([mgr,'update']);
            if (u?.code!==0 && pm_tail(u?.text)) js.set({},pm_tail(u.text));
            r=p.packageInstall(add); uz=unzip_bin(z);
        }
        if (!uz) { const t=pm_tail(r?.text); return fail('unzip','Не удалось поставить unzip для распаковки архива.'+(t ? '\n'+t : '')); }
    }
    step('unzip','Распаковываем…');
    if (!private_dir(p,dir+'/x') || p.command([uz,'-o','-q',dir+'/pkg.zip','-d',dir+'/x'],60,true).code!==0) return fail('unzip','Архив zapret2 не распаковался.');
    let file=null;
    for (let f in fs.lsdir(dir+'/x') ?? [])
        if (match(f,apk ? /^zapret2-[0-9].*\.apk$/ : /^zapret2_[0-9].*\.ipk$/)) file=dir+'/x/'+f;
    if (!file) return fail('package','В архиве нет пакета zapret2.');
    const failed=install_package(p,mgr,apk,file,'zapret2',step);
    if (failed) return failed;
    if (!fs.stat(z.init)) return fail('verify','Пакет поставился, но службы /etc/init.d/zapret2 нет.');
    step('start','Включаем и запускаем zapret2…');
    o.service('enable'); o.service('start');
    for (let f in fs.lsdir(dir+'/x') ?? []) fs.unlink(dir+'/x/'+f);
    return {ok:true,message:'zapret2 '+tag+' установлен'+(pick.arch!=a ? ' (сборка '+pick.arch+')' : '')+'.'};
}

// ---------- Точка входа фонового процесса ----------
function recover_locked(p,z,o) { if (fs.stat(z.state+'/zapret2.backup')) restore(p,z,o); }
function busy_starting(z) { const st=fs.stat(z.run+'/starting'); return !!st && time()-st.mtime<30; }
let lease=null;
export function worker(p,argv) {
    const z=paths(p), o=ops(p,z), cmd=argv[0];
    if (index(['test','auto','tick','install'],cmd)<0 || !private_dir(p,z.run)) return false;
    lease=fs.open(z.run+'/lock','a',384);
    if (!lease?.lock('xn')) { fs.unlink(z.run+'/starting'); return false; }
    fs.unlink(z.run+'/starting');
    if (cmd=='tick') {
        // Как test_auto_tick: подбирать только при работающем zapret2 и правильных часах.
        if (!fs.stat(z.init) || !svc_running(o) || localtime().year<2024) { lease.close(); return true; }
    }
    if (cmd!='install') recover_locked(p,z,o);
    fs.unlink(z.run+'/stop');
    const js=job_state(p,z);
    js.set({running:true,kind:cmd=='install' ? 'install' : cmd=='test' ? 'test' : 'auto',started:time(),state:'running'});
    let r;
    try {
        if (cmd=='install') r=run_install(p,z,o,js);
        else if (cmd=='test') {
            const job=json_file(z.run+'/job.json',4096);
            r=type(job?.mode)=='string' && index(KEYS,job.mode)>=0 ? run_test(p,z,o,job,js) : fail('invalid_args','Нет задания.');
        } else r={ok:run_auto(p,z,o,js)};
    } catch (e) {
        r=fail('internal','Задание прервалось: '+substr(''+e,0,200));
        if (cmd!='install') restore(p,z,o);
    }
    js.set({running:false,state:r?.ok ? 'done' : 'failed',finished:time(),...(r?.ok ? {message:r.message ?? ''} : {code:r?.code,message:r?.message})},
        r?.ok ? (cmd=='install' ? '==> '+r.message : '==> Готово') : '!! '+(r?.message ?? 'Ошибка'));
    fs.unlink(z.run+'/stop');
    lease.close();
    return !!r?.ok;
};

// ---------- RPC ----------
function pkg_version(p) {
    if (fs.stat(p.apk)) {
        const r=p.command([p.apk,'--no-network','--repositories-file','/dev/null','list','-I','zapret2'],10);
        return match(r.text ?? '',/(^|\n)zapret2-([0-9][0-9A-Za-z.+_-]*)[ \t]/)?.[2];
    }
    const r=p.command([p.opkg,'status','zapret2'],10);
    return match(r.text ?? '',/(^|\n)Version: *([0-9][0-9A-Za-z.+_-]*)/)?.[2];
}
function summary(z,key) {
    const r=json_file(results_path(z,key)); if (type(r)!='object') return null;
    const b=best_of(r.items ?? []);
    return {at:r.at,done:!!r.done,stopped:!!r.stopped,count:length(r.items ?? []),control:r.control ? {ok:r.control.ok,total:r.control.total} : null,
        best:b ? {name:b.name,ok:b.ok,total:b.total} : null};
}
export function z2_status(p) {
    const z=paths(p), o=ops(p,z);
    recover(p);
    const running=busy(p,z), s=settings(z), installed=fs.stat(z.init)?.type=='file' && fs.stat(z.conf)?.type=='file';
    const out={ok:true,installed,zapret1:!!fs.stat(z.zapret1),busy:running,format:'none',groups:{main:[],youtube:[]},catalog:0,
        progress:json_file(z.run+'/progress.json',65536),results:{},
        auto:{time:s.time,mode:s.mode,youtube:!!s.youtube,nochange:!!s.nochange,log:s.log,last_main:s.last_main ?? null,last_youtube:s.last_youtube ?? null},
        domains:s.domains,custom:s.custom};
    if (out.progress && out.progress.running && !running) out.progress.running=false;
    for (let k in KEYS) { const r=summary(z,k); if (r) out.results[k]=r; }
    if (installed) {
        out.version=pkg_version(p) ?? null;
        out.service=svc_running(o);
        const l=load(p,z);
        if (l) {
            out.format=l.m.format;
            const cat=catalog(z);
            for (let g in GROUPS) out.groups[g]=map(candidates(l.m,cat,g),c=>({name:c.name,source:c.source,
                on:c.source=='config' && !!length(filter(l.m.strategies,x=>x.name==c.name && x.on)),
                ...(length(missing_blobs(l.m,c)) ? {missing:missing_blobs(l.m,c)[0]} : {})}));
            out.catalog=length(cat);
        }
    }
    return out;
};
export function z2_results(p,a) {
    if (index(KEYS,a?.key)<0) return bad();
    const z=paths(p), r=json_file(results_path(z,a.key));
    return type(r)=='object' ? {ok:true,results:r} : {ok:true,results:null};
};
function spawn(p,z,o,args) {
    if (!private_dir(p,z.run)) return fail('io','Недоступен каталог задания.');
    if (busy(p,z)) return fail('busy','Тест или установка zapret2 уже идёт.');
    if (!fs.writefile(z.run+'/starting','1')) return fail('io','Не удалось начать задание.');
    if (!o.spawn(args)) { fs.unlink(z.run+'/starting'); return fail('spawn','Не удалось запустить фоновый процесс.'); }
    return {ok:true};
}
function need_sections(p,z) {
    if (!fs.stat(z.init) || !fs.stat(z.conf)) return fail('not_installed','Zapret2 не установлен.');
    const l=load(p,z);
    if (!l) return fail('uci','Не удалось прочитать конфиг zapret2.');
    if (l.m.format!='sections') return fail('format','В этой сборке zapret2 нет секций strategy — подбирать нечего.');
    return null;
}
export function z2_test(p,a) {
    const z=paths(p), o=ops(p,z), mode=a?.mode;
    if (index(KEYS,mode)<0) return bad('Неизвестный режим теста.');
    const target=mode=='custom' ? a.target : null;
    if (mode=='custom' && index(['sites','youtube','domains'],target)<0) return bad('Выберите, на каких сайтах проверять свои стратегии.');
    const n=mode=='current' ? (fs.stat(z.init) ? null : fail('not_installed','Zapret2 не установлен.')) : need_sections(p,z); if (n) return n;
    let doms=null, custom=null;
    if (mode=='domains' || target=='domains') { const d=parse_domains(a.domains); if (d.error) return bad(d.error); doms=d.list; }
    if (mode=='custom') { const c=parse_custom(a.custom); if (c.error) return bad(c.error); custom=a.custom; }
    if (busy(p,z)) return fail('busy','Тест или установка zapret2 уже идёт.');
    if ((doms || custom!=null) && !update_settings(p,z,s=>{ if (doms) s.domains=doms; if (custom!=null) s.custom=custom; }))
        return fail('io','Не удалось сохранить список.');
    if (!private_dir(p,z.run) || !write(z.run+'/job.json',sprintf('%J',{mode,target}))) return fail('io','Не удалось начать задание.');
    return spawn(p,z,o,['test']);
};
export function z2_stop(p) {
    const z=paths(p);
    if (!busy(p,z)) return fail('idle','Тест не запущен.');
    return fs.writefile(z.run+'/stop','1') ? {ok:true} : fail('io','Не удалось остановить тест.');
};
export function z2_apply(p,a) {
    const z=paths(p), o=ops(p,z);
    if (type(a?.name)!='string' || !length(a.name) || length(a.name)>64) return bad();
    if (a.key && index(KEYS,a.key)<0) return bad();
    if (!a.key && index(GROUPS,a.group)<0) return bad();
    const n=need_sections(p,z); if (n) return n;
    if (!private_dir(p,z.run)) return fail('io','Недоступен каталог задания.');
    const lk=fs.open(z.run+'/lock','a',384);
    if (!lk?.lock('xn') || busy_starting(z)) { lk?.close(); return fail('busy','Сначала дождитесь конца теста.'); }
    let r;
    try {
        const l=load(p,z), cand=l ? find_candidate(p,z,l.m,a.key,a.name,a.group) : null;
        r=!cand ? fail('not_found','Такой стратегии нет в результатах — запустите тест заново.') : apply_candidate(p,z,o,cand);
    } catch (_) { r=fail('internal','Не удалось применить стратегию.'); }
    lk.close(); return r;
};
export function cron_line(time_) {
    const m=match(time_ ?? '',/^([01]?[0-9]|2[0-3]):([0-5][0-9])$/);
    return m ? [int(m[1]),int(m[2])] : null;
};
export function z2_auto(p,a) {
    const z=paths(p), o=ops(p,z);
    if (a?.run===true) {
        const n=need_sections(p,z); if (n) return n;
        return spawn(p,z,o,['auto']);
    }
    const t=a?.time ?? '', hm=t=='' ? null : cron_line(t);
    if (t!='' && !hm) return bad('Укажите время в виде ЧЧ:ММ.');
    if (index(['main','youtube'],a?.mode)<0 || type(a?.youtube)!='bool' || type(a?.nochange)!='bool') return bad();
    if (t!='' && !fs.stat(z.init)) return fail('not_installed','Zapret2 не установлен.');
    const r=p.command(hm ? [z.cron,'set',''+hm[0],''+hm[1]] : [z.cron,'remove'],15,true);
    if (r.code!==0) return fail('cron','Не удалось записать расписание в cron.');
    if (!update_settings(p,z,s=>{ s.time=hm ? sprintf('%02d:%02d',hm[0],hm[1]) : ''; s.mode=a.mode; s.youtube=a.youtube; s.nochange=a.nochange; }))
        return fail('io','Не удалось сохранить настройки автоподбора.');
    return {ok:true};
};
export function z2_install(p) {
    const z=paths(p), o=ops(p,z);
    if (fs.stat(z.init)) return fail('installed','zapret2 уже установлен.');
    if (fs.stat(z.zapret1)) return fail('zapret1','Установлен zapret (первая версия). Он несовместим с zapret2 — сначала удалите его.');
    return spawn(p,z,o,['install']);
};
export function z2_clear(p,a) {
    const z=paths(p);
    if (a?.key && index(KEYS,a.key)<0) return bad();
    if (busy(p,z)) return fail('busy','Сначала дождитесь конца теста.');
    for (let k in a?.key ? [a.key] : KEYS) fs.unlink(results_path(z,k));
    if (!a?.key) update_settings(p,z,s=>{ s.log=[]; delete s.last_main; delete s.last_youtube; });
    return {ok:true};
};
