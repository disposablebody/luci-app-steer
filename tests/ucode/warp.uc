'use strict';
import * as fs from 'fs';
import {methods as m,p,base,save,spec} from './fixture.uc';

save(spec,'{"outputs":{"cf":{"kind":"warp","unknown":123}}}');
const props={min_interval_s:{type:'integer',minimum:120,maximum:86400},
    router_max_24h:{type:'integer',minimum:1,maximum:12},member_rotate_min_s:{type:'integer',enum:[86400]},
    fallback:{type:'string',enum:['local_key_only','allow_external_key']}};
const orig=p.exec, ctl=p.ctl;
p.exec=args=>args[0]=='plugin' ? {code:0,text:'{"ok":true,"plugins":[{"id":"warpbox"}]}'} : orig(args);
p.schema=()=>({properties:{registration_policy:{type:'object',properties:props}}});
const get=()=>m.plugin_get({id:'warpbox'}), set=registration_policy=>m.plugin_set({id:'warpbox',settings:{registration_policy}});
assert(get().ok && set({builtin_bootstrap:true}).code=='invalid_args');
props.builtin_bootstrap={type:'boolean'};
for (let invalid in [{},{min_interval_s:119},{min_interval_s:'120'},{router_max_24h:13},{member_rotate_min_s:90},
    {fallback:'bad'},{builtin_bootstrap:1},{other:true},false,[]]) assert(set(invalid).code=='invalid_args',invalid);
assert(set({builtin_bootstrap:false,min_interval_s:120,router_max_24h:12,member_rotate_min_s:86400,fallback:'local_key_only'}).ok);
const file=base+'/plugins/conf/warpbox/settings.json', settings=get().settings;
settings.registration_policy.future=1; save(file,sprintf('%J',settings));
assert(set({router_max_24h:3}).ok);
const result=get().settings.registration_policy;
assert(result.future===1 && result.builtin_bootstrap===false && result.router_max_24h===3 && result.min_interval_s===120);
save(base+'/reject-reload','1'); assert(set({builtin_bootstrap:true}).code=='apply' && !get().settings.registration_policy.builtin_bootstrap);
fs.unlink(base+'/reject-reload');
let builtin=false;
const reg={via:'bootstrap',verified:true}, status={ok:true,members:[{reason:'ru_colo_fallback',registration:reg}],
    repair:{max_attempts:4,members:[{state:'waiting',attempts:4,next_attempt_at:100,reason:'key_rejected'},
        {state:'running',attempts:1},{state:'waiting',attempts:2,next_attempt_at:null},{state:'idle',attempts:0}]}};
const reply=v=>({code:0,stdout:sprintf('%J',v)});
p.ctl=(cmd,args,input)=>{
    if (cmd=='warp-caps') return reply({ok:true,actions:['repair_reset'],registration_policy:{builtin_bootstrap:builtin}});
    if (cmd=='warp-status') return reply(status);
    if (cmd=='status') return reply({outputs:{eu:{latency_stale:true}},conntrack:{policy:'test'}});
    if (cmd=='dns-log') return reply({upstreams:[{name:'a',last_ms:18}],names:[{dns:'a',ago:1}]});
    return ctl(cmd,args,input);
};
assert(m.live().status.outputs.eu.latency_stale && m.live().status.conntrack.policy=='test' && m.dns_log().names[0].dns=='a');
const caps=()=>m.warp({cmd:'caps'}).reply, read=()=>m.warp({cmd:'status',args:{out:'cf'}}).reply;
assert(caps().bootstrap_profile=='disabled'); builtin=true; assert(caps().bootstrap_profile=='builtin');
fs.mkdir(base+'/warp'); save(base+'/warp/bootstrap.reg','private');
assert(caps().bootstrap_profile=='file' && index(sprintf('%J',caps()),'private')<0);
const w=read(), members=w.repair.members;
assert(w.members[0].reason=='ru_colo_fallback' && w.members[0].registration.verified && members[0].reason=='key_rejected');
assert(members[0].stage===4 && members[0].daily_retry_at===100 && members[1].stage===1 && members[2].stage===3 && !('stage' in members[3]));
assert(m.warp({cmd:'action',args:{out:'cf',action:'repair_reset',member:2,config_rev:'abc',request_id:'1234567890abcdef1234567890abcdef'}}).ok);
assert(json(fs.readfile(base+'/last-warp')).member===2);
delete props.builtin_bootstrap;
assert(!('daily_retry_at' in read().repair.members[0]));
// Журнал WARP: только строки warpbox и этого выхода, уровень, время, base64 спрятан; состояние процесса из status.
p.logTail=()=>null;
p.ctl=(cmd)=>cmd=='status' ? reply({outputs:{cf:{up:false,devices:['cf.1'],plugin:{state:{pid:0,why:'scan failed'}},group:{alive:[],why:'none'}}},
    plugins:[{id:'warpbox',state:'failed',why:'abi',version:'2.7.7'}]}) : ctl(cmd);
const t=m.warp({cmd:'trace',args:{out:'cf'}});
assert(t.ok && t.reply.helper.why=='scan failed' && t.reply.helper.up===false && t.reply.plugin.state=='failed' && t.reply.plugin.why=='abi');
p.logTail=()=>"Sat Dec 19 09:19:20 2026 daemon.err steerd[29221]: steer-warpbox: разведка по одной, точка 188.114.97.192:2408 — молчит\nSat Dec 19 09:19:21 2026 daemon.err steerd[29221]: steer-warpbox: круг 1, колония/страна колонии/seen: HEL/FI/RU=2 DME/RU/RU=17; фильтр стран: 17\nSat Dec 19 09:23:17 2026 daemon.err steerd[29221]: steer[warn] latency: группа warp, член warp.1: замер не удался — ответ 403\nSat Dec 19 09:23:18 2026 daemon.err steerd[29221]: steer[warn] latency: группа other, член x: чужое\nSat Dec 19 09:43:17 2026 daemon.err steerd[29221]: steer[info] supervise: warp warp запущен (pid 21549)\nSat Dec 19 09:43:18 2026 daemon.err steerd[29221]: steer-warpbox: warp.1: ключ AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA= работает\nSat Dec 19 09:43:19 2026 kern.info kernel: something warp\n";
const lg=m.warp({cmd:'trace',args:{out:'warp'}}).reply.log;
assert(length(lg)==5,lg);
assert(lg[0].at=='19.12 09:19:20' && lg[0].level=='warn' && index(lg[0].text,'разведка')==0);
assert(lg[2].level=='warn' && index(lg[2].text,'latency: группа warp')==0 && lg[3].level=='info');
assert(index(lg[4].text,'AAAAAAAA')<0 && index(lg[4].text,'…')>0, lg[4]);
assert(m.warp({cmd:'trace',args:{out:'../x'}}).code=='invalid_args');
p.ctl=ctl; p.firewall=()=>({code:0});
function repair(value) { return m.apply({rev:p.rev(),patch:[{op:'set',path:['outputs','cf','repair'],value}]}); }
for (let value in [{mode:'legacy',delay_s:300},{mode:'scheduled',delay_s:1,max_attempts:4,rotate_from:null},
    {mode:'scheduled',delay_s:10800,rotate_from:3},{mode:'off'}]) assert(repair(value).ok,value);
for (let value in [{mode:'scheduled'},{mode:'off',delay_s:300},{mode:'legacy',max_attempts:1},{mode:'scheduled',delay_s:0},
    {mode:'scheduled',delay_s:10801},{mode:'scheduled',delay_s:300,rotate_from:1},{mode:'scheduled',delay_s:300,max_attempts:5}])
    assert(repair(value).code=='patch',value);
assert(m.state().spec.outputs.cf.unknown===123);
print('WARP 2.5: caps, status, repair, action, settings, rollback, live and DNS: OK\n');
// «Ключи как в ZM»: один туннель за вызов, ключи из вывода не уходят, ошибка — ok:false.
let keyArgs=null, keyOut='Туннель 2: беру ключ у santa-atmo.ru...\nТуннель 2: ключ записан (santa-atmo.ru, адрес 172.16.0.2) QUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUE=\n';
p.warpKey=(out,member)=>{ keyArgs=[out,member]; return {code:0,text:keyOut}; };
let k=m.warp({cmd:'key',args:{out:'cf',member:2}});
assert(k.ok && k.reply.api=='santa-atmo.ru' && k.reply.v4=='172.16.0.2' && index(k.reply.text,'QUFB')<0 && keyArgs[0]=='cf' && keyArgs[1]===2,k);
keyOut='Туннель 2: ключ не получен ни одним способом\n';
k=m.warp({cmd:'key',args:{out:'cf',member:2}}); assert(!k.ok && k.reply.api===null,k);
for (let a in [{out:'cf'},{out:'cf',member:0},{out:'cf',member:17},{out:'cf',member:'1'},{out:'../x',member:1}])
    assert(m.warp({cmd:'key',args:a}).code=='invalid_args',a);
print('WARP key like ZM: one member per call, keys hidden, failures reported: OK\n');
// WARP как в ZM LuCI: туннели suwarpN без warpbox. Аргументы — белый список, работа — задание с итогом JSON.
p.warpZmStatus=()=>({code:0,text:'{"ok":true,"keys":2,"tunnels":[{"n":1,"device":"suwarp1","endpoint":"188.114.97.1:4500","colo":"AMS","up":true}]}\n'});
let zs=m.warp_zm_status(); assert(zs.ok && zs.keys==2 && zs.tunnels[0].device=='suwarp1' && zs.job===null,zs);
p.warpZmStatus=()=>({code:1,text:''}); assert(m.warp_zm_status().code=='warp_zm');
for (let a in [{cmd:'up'},{cmd:'up',count:0},{cmd:'up',count:4},{cmd:'up',count:'2'},{cmd:'rm'},{cmd:'up;reboot',count:1},null])
    assert(m.warp_zm(a).code=='invalid_args',a);
const zw=base+'/warp-zm-worker';
fs.writefile(zw,'#!/bin/sh\necho "$*" > "$0.args"\necho "WARP 1: разведка точек входа" >&2\necho \'{"ok":true,"tunnels":[]}\'\n'); fs.chmod(zw,0755);
p.warpZmWorker=zw;
function zpoll(job) { for (let i=0;i<200;i++) { const s=m.plugin_job({job}); if (s.state!='running') return s; sleep(25); } die('warp_zm job timed out'); }
let zj=m.warp_zm({cmd:'up',count:2,repick:true}); assert(zj.ok && length(zj.job)==36,zj);
let zr=zpoll(zj.job); assert(zr.ok && zr.state=='done',zr); assert(trim(fs.readfile(zw+'.args'))=='up 2 repick');
fs.writefile(zw,'#!/bin/sh\necho \'{"ok":false,"code":"none_up","error":"Туннель WARP не поднялся"}\'\nexit 1\n');
zj=m.warp_zm({cmd:'down'}); zr=zpoll(zj.job); assert(zr.state=='failed' && index(sprintf('%J',zr),'не поднялся')>=0,zr);
// Автопочинка: только 0/5/15/30, сразу и без задания; в статусе — интервал и журнал без мусора.
fs.writefile(zw,'#!/bin/sh\necho "$*" > "$0.args"\necho \'{"ok":true}\'\n');
for (let x in [1,60,'5',null]) assert(m.warp_zm({cmd:'autofix',minutes:x}).code=='invalid_args',x);
assert(m.warp_zm({cmd:'autofix',minutes:15}).ok && trim(fs.readfile(zw+'.args'))=='autofix 15');
assert(m.warp_zm({cmd:'autofix',minutes:0}).ok && trim(fs.readfile(zw+'.args'))=='autofix off');
fs.writefile(zw,'#!/bin/sh\necho \'{"ok":false,"code":"cron","error":"Не удалось записать расписание в cron."}\'\nexit 1\n');
assert(m.warp_zm({cmd:'autofix',minutes:5}).code=='cron');
p.warpZmStatus=()=>({code:0,text:'{"ok":true,"keys":1,"autofix":{"minutes":5,"log":[{"at":100,"text":"починено"},{"at":"x"}]},"tunnels":[]}\n'});
zs=m.warp_zm_status(); assert(zs.autofix.minutes==5 && length(zs.autofix.log)==1 && zs.autofix.log[0].text=='починено',zs);
print('WARP like ZM LuCI: status, argument whitelist, job with JSON result: OK\n');
