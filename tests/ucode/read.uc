'use strict';
import * as fs from 'fs';
import {methods as m,p,base,save,spec,manifest} from './fixture.uc';
import {opkg_state,bootstrap_mode} from 'steer_ui.read';
import {scheduled} from 'steer_ui.api';
const db='Package: libc\nStatus: install ok installed\n';
assert(opkg_state(db)===false && opkg_state(db+'\nPackage: x\nProvides: splify2\nStatus: install ok installed\n')===true && opkg_state('')===null);
// Демон работает, а спеки нет: свежая установка — панель сразу пишет первую спеку.
assert(m.state().mode=='write' && m.state().rev=='absent'); save(base+'/spec.json','{}'); assert(m.state().mode=='no_source'); fs.unlink(base+'/spec.json');
save(spec,'{"version":2,"lists":{"one":{"srs":["lists/core/a.srs"]}}}');
let s=m.state(); assert(s.mode=='write' && s.spec.version==2 && length(s.rev)==71 && s.plugins.tgws=='1.0' && join(',',s.kinds)=='direct,warp',s);
p.packages=()=>({installed:true}); assert(m.state().mode=='readonly_splify2'); p.packages=()=>({installed:null}); assert(m.state().mode=='readonly_unverified'); p.packages=()=>({installed:false});
const l=m.live(); assert(l.ok && l.status.channels[0].bytes==72 && l.diag.warn==1 && l.diag.fail==1 && l.ifaces[0].kind=='wireguard',l);
assert(length(l.hosts)==2 && l.hosts[0].name=='Pixel-7' && l.hosts[0].ip=='192.0.2.1' && l.hosts[1].ip=='192.0.2.8',l.hosts);
assert(m.live().ok && fs.readfile(base+'/diags')=='hit\n'); assert(m.diag().ok && fs.readfile(base+'/diags')=='hit\nhit\n');
// Подмена DNS у провайдера: 127.0.0.1 на известные имена — предупреждение в диагностике, а живое состояние (live) её не зовёт.
let resolved=0;
p.resolve=n=>{ resolved++; return {code:0,text:'Server:\t\t127.0.0.1\nAddress:\t127.0.0.1:53\n\nNon-authoritative answer:\nName:\t'+n+'\nAddress: '+(n=='instagram.com' ? '127.0.0.1' : n=='x.com' ? '198.18.0.7' : '157.240.0.35')+'\n'}; };
let dg=m.diag(), pz=filter(dg.checks,c=>c.id=='dns_poison');
assert(length(pz)==1 && index(pz[0].what,'instagram.com')>=0 && index(pz[0].what,'x.com')<0 && pz[0].verdict=='warn',dg);
p.resolve=n=>({code:0,text:'Server: 127.0.0.1\nAddress: 127.0.0.1:53\n\nName: '+n+'\nAddress: 157.240.0.35\n'});
assert(!length(filter(m.diag().checks,c=>c.id=='dns_poison')));
resolved=0; p.resolve=n=>{ resolved++; return {code:1}; }; m.live(); assert(resolved==0);
for (let t in ['example.org','xn--e1afmkfd.xn--p1ai','2001:db8::1','192.0.2.3']) assert(m.explain({target:t}).text=='route '+t,t);
p.idn=t=>'xn--e1afmkfd.xn--p1ai'; assert(m.explain({target:'пример.рф'}).text=='route xn--e1afmkfd.xn--p1ai');
for (let t in ['-evil','bad..name','999.0.0.0','bad;sh','ok\n', 'bad::h']) assert(!m.explain({target:t}).ok,t);
assert(m.dns_log().names[0]=='host.test'); assert(m.catalog().version=='v1'); save(base+'/manifest',sprintf('%J',manifest));
const reloads=()=>length(match(fs.readfile(base+'/reloads') ?? '',/hit/g) ?? []), r0=reloads();
const f=m.fetch_lists(); assert(f.ok && f.updated==1 && !length(f.failed),f); assert(reloads()==r0+1,'обновлённые списки — reload ядра'); const e=m.catalog().entries[0]; assert(e.present && e.file=='core/a.srs' && e.category=='video' && e.format=='srs');
assert(m.fetch_lists().updated===0 && reloads()==r0+1); save(base+'/manifest','{}'); assert(!m.fetch_lists().ok && m.catalog().version=='v2');
// Каталог скачан — списки обновляются сами раз в сутки; после неудачи (манифест испорчен) — через 3 ч.
{
    const stamp=base+'/ui-lists-auto.json', at=()=>json(fs.readfile(stamp));
    assert(!fs.lstat(stamp) && scheduled(p).ok && at().ok===false && at().at>0,fs.readfile(stamp));
    const t=at().at; assert(scheduled(p).ok && at().at==t);
    save(stamp,sprintf('%J',{at:t-4*3600,ok:false})); assert(scheduled(p).ok && at().at>=t);
    save(stamp,sprintf('%J',{at:t-4*3600,ok:true})); assert(scheduled(p).ok && at().at==t-4*3600);
    fs.unlink(stamp);
}
for (let q in [{cmd:'caps'}, {cmd:'status',args:{out:'cf'}},{cmd:'job',args:{out:'cf',request_id:'1234567890abcdef1234567890abcdef'}}]) assert(m.warp(q).reply.ok,q);
assert(!m.warp({cmd:'action',args:{out:'cf',action:'unsupported'}}).ok); assert(m.warp({cmd:'action',args:{out:'cf',action:'repair_reset'}}).reply.phase=='queued'); assert(json(fs.readfile(base+'/last-warp')).action=='repair_reset');
assert(!m.plugin_get({id:'../tgws'}).ok && !m.plugin_get({id:'absent'}).ok);
fs.mkdir(base+'/manifests'); fs.mkdir(base+'/manifests/tgws'); save(base+'/manifests/tgws/plugin.json','{"splify2":{"settings":{"schema":"settings.schema.json"}}}'); save(base+'/manifests/tgws/settings.schema.json','{"type":"object","properties":{"pick":{"type":"boolean"}}}');
assert(m.plugin_get({id:'tgws'}).ok && !m.plugin_set({id:'tgws',settings:{pick:'yes'}}).ok);
assert(m.plugin_set({id:'tgws',settings:{pick:true}}).ok && m.plugin_get({id:'tgws'}).settings.pick===true);
for (let action in ['stop','start','restart']) assert(m.engine({action}).ok && trim(fs.readfile(base+'/engine'))==action);
assert(!m.engine({action:'disable'}).ok);
save(base+'/reject-reload','on'); assert(m.plugin_set({id:'tgws',settings:{pick:false}}).code=='apply' && m.plugin_get({id:'tgws'}).settings.pick===true);
fs.unlink(base+'/reject-reload'); save(base+'/lost-reload','on'); assert(m.plugin_set({id:'tgws',settings:{pick:false}}).code=='unknown' && m.state().mode=='readonly_unverified');
// Каталога настроек нет (rm -rf /etc/steer): панель создаёт его сама, а не просит команд в терминале.
const gone=base+'/gone-etc/steer'; fs.mkdir(base+'/gone-etc');
const bm=bootstrap_mode({...p,base:gone,trustedBase:()=>fs.lstat(gone)?.type=='directory',ctl:()=>({code:0,spec_path:gone+'/spec.json'}),
    engine:()=>0,offline:()=>false,packages:()=>({installed:false}),objects:()=>[],residue:()=>false});
assert(fs.lstat(gone)?.type=='directory' && (fs.lstat(gone).mode & 511)==493 && bm[0]=='write',bm);
print('RPC read, catalog refresh, WARP, plugins, engine: OK\n');
