'use strict';
import * as fs from 'fs';
import {methods as m,p,base,save,spec} from './fixture.uc';
const marker=base+'/.steer-ui-pending', log=base+'/service-log', files=[{path:'lists/user.lst',text:'candidate'}];
const patch=[{op:'set',path:['lists'],value:{user:{domains_file:['lists/user.lst']}}}];
function apply(empty) { return m.apply({rev:'absent',patch:empty ? [] : patch,files:empty ? [] : files}); }
function blocked(mode) {
    const s=m.state(); assert(s.mode==mode && s.rev===null && !s.spec && length(s.reasons),s);
    assert(apply().code=='readonly' && !fs.lstat(spec));
}
// Observe the persistence barriers without flushing unrelated host filesystems.
p.sync=()=>!!fs.lstat(marker);
let r0;
function stopped() { return p.engine('running')===1 && p.engine('enabled')===1; }
save(base+'/stopped','yes'); save(base+'/disabled','yes');
const s=m.state(); assert(s.mode=='write' && s.rev=='absent' && s.spec.version===2 && length(keys(s.spec))===1,s);
// Чистый роутер: службой можно управлять и до первой спеки.
assert(m.engine({action:'start'}).ok && p.engine('running')===0 && m.engine({action:'stop'}).ok && p.engine('running')===1);
save(base+'/stopped','yes'); fs.unlink(base+'/service-log');
assert(m.apply({rev:'sha256:stale',patch:[]}).rev=='absent');
save(base+'/broken-ctl','yes'); blocked('no_source'); fs.unlink(base+'/broken-ctl');
const lock=p.lock(); assert(apply().code=='busy'); lock.close();
save(base+'/spec.json','{}'); blocked('no_source'); fs.unlink(base+'/spec.json');
p.packages=()=>({installed:true}); blocked('readonly_splify2'); p.packages=()=>({installed:false});
p.objects=()=>null; blocked('readonly_unverified'); p.objects=()=>[];
save(marker,'pending'); blocked('readonly_unverified'); fs.unlink(marker);
fs.chmod(base,511); blocked('readonly_unverified'); fs.chmod(base,448);
// Демон работает без спеки (свежая установка, удалённый /etc/steer): запись разрешена, служба перезапускается.
fs.unlink(base+'/stopped'); assert(m.state().mode=='write' && m.state().rev=='absent');
save(base+'/reject-check','yes'); r0=apply(); assert(r0.code=='check' && !fs.lstat(spec) && !fs.lstat(marker) && !fs.lstat(log) && p.engine('running')===0,r0); fs.unlink(base+'/reject-check');
r0=apply(true); assert(r0.ok && r0.rev==p.rev() && fs.readfile(log)=='enable\nrestart\n' && p.engine('running')===0 && m.state().mode=='write',r0);
fs.unlink(spec); fs.unlink(log);
// Демон не подтвердил новый путь — спека убирается, демон снова работает как был, служба не выключается.
const ctl0=p.ctl; p.ctl=(cmd,args,input,seconds)=>{ const v=ctl0(cmd,args,input,seconds); return cmd=='version' && v && fs.lstat(spec) ? {...v,spec_path:base+'/other'} : v; };
r0=apply(true); p.ctl=ctl0;
assert(r0.code=='apply' && !fs.lstat(spec) && !fs.lstat(marker) && p.engine('running')===0 && fs.readfile(log)=='enable\nrestart\nrestart\n',r0);
fs.unlink(log);
// Каталога настроек нет совсем — панель создаёт его сама.
save(base+'/stopped','yes'); save(base+'/disabled','yes');
assert(!fs.lstat(log));
// A package may already be enabled even though there was no spec at boot.
fs.unlink(base+'/disabled'); save(base+'/reject-check','yes'); let r=apply();
assert(r.code=='check' && trim(r.detail)=='refused' && !fs.lstat(spec) && !fs.lstat(marker) && stopped(),r);
const checked=json(fs.readfile(base+'/last-dry-run')); assert(index(checked.lists.user.domains_file[0],base+'/lists/.steer-ui.')===0);
fs.unlink(base+'/reject-check'); fs.unlink(log);
// Inject a competing creator at the last possible moment, AFTER the absence check.
const create=p.createLink; p.createLink=(src,dst)=>{ if (dst==spec) save(spec,'foreign'); return create(src,dst); };
r=apply(); assert(r.code=='conflict' && r.rev==p.rev() && fs.readfile(spec)=='foreign' && !fs.lstat(log) && !fs.lstat(marker) && !fs.lstat(base+'/lists/user.lst'),r);
p.createLink=create; assert(apply().code=='conflict'); fs.unlink(spec);
fs.mkdir(base+'/lists'); save(base+'/lists/user.lst','original');
for (let fault in ['reject-start','wrong-source']) {
    save(base+'/'+fault,'yes'); r=apply();
    assert(r.code=='apply' && r.detail && stopped() && !fs.lstat(spec) && !fs.lstat(marker) && fs.readfile(base+'/lists/user.lst')=='original',r);
    assert(fs.readfile(log)=='enable\nstart\nstop\ndisable\n'); fs.unlink(log); fs.unlink(base+'/'+fault);
}
let syncs=0; p.firewall=()=>{ syncs++; return {code:0}; };
// An empty first apply is a real creation; a normal empty apply remains a no-op.
r=apply(true); assert(r.ok && r.rev==p.rev() && syncs==1 && fs.stat(spec).mode==384 && fs.stat(spec).uid==p.owner,r);
assert(m.state().spec.version===2 && m.state().rev==r.rev && p.engine('enabled')===0 && p.engine('running')===0);
assert(fs.readfile(log)=='enable\nstart\n' && !fs.lstat(marker) && !fs.lstat(spec+'.prev'));
assert(m.apply({rev:r.rev,patch:[]}).rev==r.rev && syncs==1);
// With a delayed socket and real edits, first apply still returns the exact new revision.
p.engine('stop'); p.engine('disable'); fs.unlink(spec);
const ctl=p.ctl; let probes=0;
p.ctl=(cmd,args,input,seconds)=>{
    if (cmd=='version' && ++probes==1) return null;
    return ctl(cmd,args,input,seconds);
};
r=apply(); p.ctl=ctl;
assert(r.ok && probes==2 && r.rev==p.rev() && syncs==2 && !fs.lstat(marker),r);
assert(json(fs.readfile(spec)).lists.user.domains_file[0]=='lists/user.lst' && fs.readfile(base+'/lists/user.lst')=='candidate');
// If rollback cannot be confirmed, retain the first-create journal and its inode witness.
p.engine('stop'); fs.unlink(spec); save(base+'/reject-start','yes'); save(base+'/reject-disable','yes'); r=apply();
const rows=json(fs.readfile(marker)), row=filter(rows,r=>r.bootstrap)[0];
assert(r.code=='unknown' && row.dst==spec && row.old===null && fs.stat(row.tmp).inode==fs.stat(spec).inode && m.state().mode=='readonly_unverified',r);
assert(json(fs.readfile(spec)).lists.user.domains_file[0]=='lists/user.lst' && fs.readfile(base+'/lists/user.lst')=='candidate');
// Manual resolution of the fixture, then a different writer replaces the spec during stop.
fs.unlink(marker); fs.unlink(spec); fs.unlink(base+'/reject-disable');
const engine=p.engine;
p.engine=action=>{
    const rc=engine(action);
    if (action=='stop') { fs.unlink(spec); save(spec,'foreign'); }
    return rc;
};
r=apply(); assert(r.code=='unknown' && fs.readfile(spec)=='foreign' && fs.lstat(marker),r);
print('RPC bootstrap: clean state, gates, offline validation, no-clobber, start, rollback and pending journal: OK\n');
