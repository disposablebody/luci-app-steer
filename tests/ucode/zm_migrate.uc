'use strict';
import * as fs from 'fs';
import {methods as m,p,base,save,spec} from './fixture.uc';
const jsonpath=base+'/spec.json', marker=base+'/.steer-ui-pending', z=base+'/zm', share=base+'/share', repo=getenv('ZM_FIXTURES');
const url='https://private.invalid/a?token=hide-me', uuid='be972418-8ccf-4120-adfd-748c6c51a125';
const nodes='vless://'+uuid+'@node.invalid:443#private-node-label\ntrojan://secret-pass@node.invalid:443#two\n';
const f=(root,rel,text)=>save(root+'/'+rel,text);
function secret_free(r) {
    const data=sprintf('%J',r);
    for (let secret in [url,uuid,'secret-pass','https://','private-node-label','secret-warp-key','aa:bb:cc:dd:ee:ff','192.0.2.41']) assert(index(data,secret)<0,data);
    return r;
}
function src(name) {
    const bytes=replace(replace(fs.readfile(repo+'/'+name+'.json'),/@STATE@/g,z),/@SHARE@/g,share);
    save(jsonpath,bytes); return bytes;
}
function preview() { return secret_free(m.zm_migrate_preview()); }
function apply(t) { return secret_free(m.zm_migrate_apply({plan:t,confirm:true})); }
function undo(b) { return secret_free(m.zm_migrate_undo({backup:b,confirm:true})); }
function scan() { return secret_free(m.zm_migrate_scan()); }
for (let d in [z,share,z+'/lists',z+'/user',z+'/sec',z+'/sec/s2',z+'/sec/s3',base+'/lists']) assert(fs.mkdir(d,448));
p.zm={state:z,share,lists:base+'/zm-cache',backend:base+'/backend.sh',autoOff:base+'/auto-off',cron:base+'/cron',hook:base+'/hook',jobs:base+'/jobs'};
p.sync=()=>true;
p.download=p.subDownload=p.cron=()=>die('unexpected network or cron action');
const ctl=p.ctl, engine=p.engine;
p.ctl=(cmd,args,input,seconds)=>{
    const r=ctl(cmd,args,input,seconds);
    if (r && cmd=='version' && !fs.lstat(spec)) r.spec_path=jsonpath;
    return r;
};
const signal_url='https://lists.invalid/signal.srs';
p.packaged=()=>({version:'1',base_url:'https://lists.invalid',entries:[{id:'itdoginfo:youtube',file:'yt.lst',format:'domains_file'},
    {id:'svc_itdoginfo_signal',file:'itdoginfo/signal.srs',format:'srs',url:signal_url}]});
// Synthetic domain/CIDR+L4 SRS (same byte fixture as core tests/srs/uniform.srs).
const srs=b64dec('U1JTA3jaY2JgZGQuTSngYuQ2NQACKzNTU2NTNkYGCGBkOWacwgAi/v9nIKT0AAMTA4gAKgUAfK8Pkw==');
const y='youtube.com\nyoutu.be\n';
f(share,'services.conf','youtube|YouTube|yt.lst|||||youtube|\n'); f(share,'yt.lst',y); f(base,'lists/yt.lst',y);
f(z,'lists/youtube.base.dom','music.youtube.com\n'); f(z,'services','youtube\nc_itdoginfo_signal\nmissing\n');
f(z,'lists/c_itdoginfo_signal.srs',srs); f(z,'catalog.idx','c_itdoginfo_signal|srs|'+signal_url+'|d\n'); f(z,'lan.extra','br-guest\n');
f(z,'warp.conf','PrivateKey = secret-warp-key\n'); f(base,'backend.sh','#!/bin/sh\nZM_VERSION="2.9.4"\n');
f(base,'cron','0 4 * * * /opt/zapret-manager-luci/backend.sh steer_action cron_restart x # zm-steer\n# 0 2 * * * example # zm-subping\n0 0 * * * example # zm-subupd\n');
f(base,'hook','#!/bin/sh\n');
assert(scan().source=='none');
f(base,'spec.json','{"version":2,"outputs":{"vpn":{"kind":"direct"}},"rules":[{"out":"vpn","to":"all"}]}');
assert(scan().source=='foreign_json' && m.state().mode=='no_source' && preview().code=='no_zm');
const warp=src('warp');
assert(m.state().mode=='migrate_zm');
let r=scan();
assert(r.ok && r.detected && r.zm_version=='2.9.4' && r.core_version=='2.3.0' && r.policies.ttl_min==300 && r.outputs[0].warp && r.outputs[0].device=='zmwarp' && r.sections[0].inventory_only==1 && r.jobs.autorestart && r.jobs.subscriptions && !r.jobs.ping && r.jobs.hotplug,r);
assert(m.apply({rev:'absent',patch:[]}).code=='readonly');
p.packages=()=>({installed:true}); assert(m.state().mode=='readonly_splify2' && preview().code=='readonly'); p.packages=()=>({installed:false});
f(base,'spec.json.zm.123','in flight'); assert(preview().code=='zm_busy'); fs.unlink(base+'/spec.json.zm.123');
if (getenv('REAL_STEER')) {
    const check=p.checkOffline, real=getenv('REAL_STEER');
    p.checkOffline=path=>p.command([real,'apply','--dry-run','--spec',path],15,true);
    r=preview(); p.checkOffline=check;
    assert(r.check=='passed',r);
}
r=preview(); assert(r.check=='passed' && length(r.plan)==32 && filter(r.items,i=>i.code=='catalog')[0],r);
assert(m.zm_migrate_apply({plan:r.plan,confirm:false}).code=='invalid_args');
const stale=r.plan; f(z,'lists/youtube.base.dom','changed.example\n');
assert(apply(stale).code=='stale_preview' && !fs.lstat(spec) && fs.readfile(jsonpath)==warp);
f(z,'lists/youtube.base.dom','music.youtube.com\n');
const originalCheck=p.checkOffline;
p.checkOffline=path=>({code:2,text:url+' '+uuid});
assert(preview().check=='failed');
p.checkOffline=originalCheck; r=preview(); assert(r.check=='passed',r);
p.checkOffline=path=>({code:2,text:url+' '+uuid});
assert(apply(r.plan).code=='check' && !fs.lstat(spec) && !fs.lstat(marker) && !fs.lstat(base+'/backup') && fs.readfile(jsonpath)==warp);
p.checkOffline=originalCheck;
// Reject only the YAML activation; restart of the original source works.
p.engine=action=>action=='restart' && fs.lstat(spec) ? 1 : engine(action);
assert(apply(r.plan).code=='apply' && !fs.lstat(spec) && !fs.lstat(marker) && fs.readfile(jsonpath)==warp && m.state().mode=='migrate_zm');
p.engine=engine;
r=apply(r.plan); assert(r.ok && r.rev==p.rev() && !fs.lstat(jsonpath) && m.state().mode=='write',r);
let dir=base+'/backup/'+r.backup, d=json(fs.readfile(spec));
assert(fs.stat(dir).mode==448 && fs.stat(dir+'/spec.json').mode==384 && fs.stat(dir+'/zm-steer/warp.conf').mode==384);
assert(d.outputs.zmwarp.device=='zmwarp' && d.rules[0].out=='zmwarp' && d.rules[0].to=='cat_youtube' && d.lists.cat_youtube.domains_file[0]=='lists/yt.lst');
assert(d.lists.cat_svc_itdoginfo_signal.srs[0]=='lists/itdoginfo/signal.srs' && fs.readfile(base+'/lists/itdoginfo/signal.srs')==srs);
assert(fs.readfile(base+'/'+d.lists.cat_youtube.domains_file[1])=='music.youtube.com\n' && scan().undo==r.backup);
const saved=fs.readfile(spec); save(spec,saved+'\n'); assert(undo(r.backup).code=='undo_conflict'); save(spec,saved);
f(z,'lists/youtube.base.dom','changed.example\n'); assert(undo(r.backup).code=='undo_conflict'); f(z,'lists/youtube.base.dom','music.youtube.com\n');
assert(undo(r.backup).ok && !fs.lstat(spec) && fs.readfile(jsonpath)==warp && fs.readfile(base+'/lists/yt.lst')==y && !scan().undo);
assert(!fs.lstat(base+'/lists/user/zm_1.lst') && !fs.lstat(base+'/lists/itdoginfo/signal.srs'));

const multi=src('multi');
f(z,'exit','iface\n'); f(z,'sec/s2/kind','vpn\n'); f(z,'sec/s2/services','custom\nt_messengers\n'); f(z,'sec/s2/devices','all aa:bb:cc:dd:ee:ff\n'); f(z,'sec/s3/kind','vpn\n');
f(z,'sec/s2/sub.url',url+'\n'); f(z,'sec/s2/sub.txt',nodes); f(z,'sec/s3/sub.txt',split(nodes,'\n')[0]+'\n');
f(z,'user/exclude.lst','exclude.example\n'); f(z,'user/exclude.pfx','192.0.2.0/28\n'); f(z,'lists/t_skip.pfx','198.51.100.0/24\n');
f(z,'sec/s2/custom.lst','custom.example\n'); f(z,'sec/s2/custom.pfx','203.0.113.0/24\n'); f(z,'lists/t_messengers.srs',srs);
const store=base+'/ui-subs.json', oldmeta='{"sub/old":{"url":"https://old.invalid/secret","at":0,"every":0,"ok":true,"code":"updated","nodes":null}}\n';
assert(fs.open(store,'we',384).close()); save(store,oldmeta);
r=scan(); assert(r.rules.total==7 && r.rules.scoped==4 && r.rules.all==2 && r.rules.direct==3 && r.lists.custom==1 && r.lists.tachyon==1 && r.sections[1].effective_rules==3 && r.policies.dns_rules==2,r);
const tmp=z+'/sec/s2/custom.lst'; fs.unlink(tmp); r=preview(); assert(r.check=='blocked' && filter(r.items,i=>i.code=='missing_list')[0],r);
f(z,'sec/s2/custom.lst','custom.example\n');
// A previously stopped/disabled installation is started for apply, but its
// boot setting is untouched; undo restores the stopped service.
p.engine('stop'); p.engine('disable');
r=preview(); assert(r.check=='passed' && filter(r.items,i=>i.code=='subscription_cache')[0] && filter(r.items,i=>i.code=='manual_nodes')[0],r);
r=apply(r.plan); assert(r.ok,r); d=json(fs.readfile(spec));
assert(d.outputs.vpn_2.members[0]=='vpn_2_vless' && d.outputs.vpn_2_vless.over=='wg0' && d.outputs.vpn_2_vless.nodes[0]==0);
assert(d.outputs.vpn_2_vless.subscription=='sub/vpn_2' && d.outputs.vpn_2_trojan.subscription=='sub/vpn_2' && fs.readfile(base+'/sub/vpn_2')==nodes);
assert(d.outputs.vpn_3_vless.subscription=='sub/vpn_3_vless' && index(fs.readfile(base+'/sub/vpn_3_vless'),uuid)>=0);
assert(d.dns.upstreams.zm_tun2_cf.out=='vpn_2' && d.dns.upstreams.zm_tunf1_cf.out=='reserve' && d.rules[0].out=='direct' && d.rules[2].scope=='device');
assert(d.rules[2].for[0]=='device_1' && d.rules[6].quic==null && d.rules[6].out=='vpn_2');
const db=json(fs.readfile(store)); assert(db['sub/vpn_2'].url==url && db['sub/vpn_2'].every==0 && !db['sub/vpn_3_vless'] && db['sub/old']);
assert(fs.stat(base+'/sub/vpn_2').mode==384 && fs.stat(store).mode==384 && p.engine('enabled')==1);
const tach=d.lists[d.rules[6].to].srs[0]; assert(fs.readfile(base+'/'+tach)==srs);
f(base,'sub/vpn_2',nodes+'changed'); assert(undo(r.backup).code=='undo_conflict'); f(base,'sub/vpn_2',nodes);
p.engine=action=>action=='stop' && fs.lstat(jsonpath) ? 1 : engine(action);
assert(undo(r.backup).code=='apply' && fs.lstat(spec) && !fs.lstat(jsonpath) && fs.lstat(base+'/'+tach) && !fs.lstat(marker));
p.engine=engine;
assert(undo(r.backup).ok && p.engine('running')==1 && p.engine('enabled')==1 && fs.readfile(jsonpath)==multi && fs.readfile(store)==oldmeta && !fs.lstat(spec) && !fs.lstat(base+'/'+tach));
// A failed rollback is not reported as success. The private journal blocks
// every later writer until the root operator reconciles files and daemon.
p.engine=engine;
p.engine('start');
r=preview(); assert(r.check=='passed',r);
p.engine=action=>action=='restart' ? 1 : engine(action);
assert(apply(r.plan).code=='unknown' && fs.lstat(marker)?.mode===384 && !fs.lstat(spec) && fs.readfile(jsonpath)==multi);
assert(m.state().mode=='readonly_unverified' && preview().code=='readonly');
print('ZM migration: scan, preview, offline check, conflicts, private backup, rollback and undo: OK\n');
