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
p.ctl=ctl; p.firewall=()=>({code:0});
function repair(value) { return m.apply({rev:p.rev(),patch:[{op:'set',path:['outputs','cf','repair'],value}]}); }
for (let value in [{mode:'legacy',delay_s:300},{mode:'scheduled',delay_s:1,max_attempts:4,rotate_from:null},
    {mode:'scheduled',delay_s:10800,rotate_from:3},{mode:'off'}]) assert(repair(value).ok,value);
for (let value in [{mode:'scheduled'},{mode:'off',delay_s:300},{mode:'legacy',max_attempts:1},{mode:'scheduled',delay_s:0},
    {mode:'scheduled',delay_s:10801},{mode:'scheduled',delay_s:300,rotate_from:1},{mode:'scheduled',delay_s:300,max_attempts:5}])
    assert(repair(value).code=='patch',value);
assert(m.state().spec.outputs.cf.unknown===123);
print('WARP 2.5: caps, status, repair, action, settings, rollback, live and DNS: OK\n');
