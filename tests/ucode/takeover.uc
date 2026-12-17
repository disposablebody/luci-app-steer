'use strict';
import * as fs from 'fs';
import {p,base,save} from './fixture.uc';
import {takeover_scan,takeover_apply,takeover_reset,plugin_repo_missing,restore_plugin_repo} from 'steer_ui.takeover';
p.uiState=base+'/ui-state';
let restarts=0; p.engine=act=>{ if (act=='restart') restarts++; return 0; };
const has=(s,id)=>length(filter(s.items,i=>i.id==id))>0;
assert(takeover_apply(p,{}).code=='invalid_args');

// Права: каталог списков открыт всем на запись — перехват закрывает запись и делает копию.
save(base+'/spec.yaml','{"version":2}\n');
system(['python3','-c','import socket,os,sys;s=socket.socket(socket.AF_UNIX);s.bind(sys.argv[1]);os.chmod(sys.argv[1],0o666)',base+'/t.sock']); assert(fs.lstat(base+'/t.sock')?.type=='socket');
fs.mkdir(base+'/lists'); fs.chmod(base+'/lists',0o777);
let s=takeover_scan(p); assert(has(s,'perms') && s.can,s);
fs.chmod(base+'/lists',0o755); assert(!has(takeover_scan(p),'perms')); fs.chmod(base+'/lists',0o777);
let r=takeover_apply(p,{confirm:true});
assert(!(fs.stat(base+'/lists').mode & 18),r);
assert(type(r.backup)=='string' && fs.stat(r.backup+'/spec.yaml') && fs.stat(r.backup+'/permissions.txt'),r);
assert(!has(takeover_scan(p),'perms'));

// Чужой spec.json без spec.yaml становится spec.yaml, оригинал уходит в копию, steer перезапускается.
fs.unlink(base+'/spec.yaml'); save(base+'/spec.json','{"version":2,"rules":[]}\n');
s=takeover_scan(p); assert(has(s,'spec_json'),s);
restarts=0; r=takeover_apply(p,{confirm:true});
assert(fs.readfile(base+'/spec.yaml')=='{"version":2,"rules":[]}\n' && !fs.lstat(base+'/spec.json'),r);
assert(fs.readfile(r.backup+'/spec.json')=='{"version":2,"rules":[]}\n' && restarts==1,r);

// splify2: останавливается и удаляется через пакетный менеджер.
const log=base+'/pm.log';
save(base+'/fake-opkg',sprintf('#!/bin/sh\necho "$*" >> %s\ncase "$1" in list-installed) test -f %s/removed || printf "splify2 - 1.0\\nluci-app-splify2 - 1.0\\nluci-base - 1\\n";; remove) touch %s/removed;; esac\n',log,base,base));
fs.chmod(base+'/fake-opkg',0o755); p.opkg=base+'/fake-opkg'; p.apk=base+'/no-apk';
s=takeover_scan(p); assert(has(s,'splify2') && index(s.items[0].text,'luci-app-splify2')>=0,s);
r=takeover_apply(p,{confirm:true});
assert(index(fs.readfile(log),'remove --force-depends splify2 luci-app-splify2')>=0,fs.readfile(log));
assert(!has(takeover_scan(p),'splify2'));

// Нечего перехватывать — ничего не меняется и копия не создаётся.
r=takeover_apply(p,{confirm:true}); assert(r.ok!==false || r.code=='mode',r); assert(!r.backup || !has(takeover_scan(p),'perms'));
// Чистая конфигурация: каталог steer удаляется и создаётся заново, профили — в копию вне него.
assert(takeover_reset(p,{}).code=='invalid_args');
p.uiState=base+'.state';
save(base+'/spec.json','{"version":2,"rules":[1]}\n');
fs.mkdir(base+'/xsteer'); save(base+'/xsteer/a.conf','PrivateKey=x\n'); fs.chmod(base+'/xsteer',0o777);
save(base+'/lists/big.lst','x\n'); save(base+'/.steer-ui-pending','{}');
fs.mkdir(base+'/plugins'); fs.mkdir(base+'/plugins/repos.d'); fs.mkdir(base+'/plugins/conf');
save(base+'/plugins/state.json','{"plugins":["xsteer"]}'); save(base+'/plugins/repos.d/splify2-extended-plugins.json','{"id":"ext"}');
save(base+'/plugins/conf/x.json','{"a":1}'); save(base+'/warp-registration','reg');
let acts=[]; p.engine=a=>{ push(acts,a); return a=='running' ? 0 : 0; };
const ctl0=p.ctl; p.ctl=(c,...x)=>c=='version' ? {code:0,spec_path:base+'/spec.yaml'} : ctl0(c,...x);
r=takeover_reset(p,{confirm:true});
assert(fs.readfile(base+'/spec.yaml')=='{"version": 2}\n' && !fs.lstat(base+'/spec.json') && !fs.lstat(base+'/.steer-ui-pending'),r);
assert(!fs.lstat(base+'/xsteer') && !fs.lstat(base+'/lists/big.lst') && fs.lstat(base+'/lists').type=='directory',r);
assert((fs.stat(base).mode & 511)==0o755 && (fs.stat(base+'/lists').mode & 511)==0o755 && (fs.stat(base+'/spec.yaml').mode & 511)==0o644,r);
assert(index(r.backup,base+'.state/reset-')==0 && fs.readfile(r.backup+'/spec.json')=='{"version":2,"rules":[1]}\n' &&
    fs.readfile(r.backup+'/xsteer/a.conf')=='PrivateKey=x\n' && !fs.lstat(r.backup+'/lists') && fs.stat(r.backup+'/permissions.txt'),r);
assert(index(acts,'stop')>=0 && index(acts,'enable')>index(acts,'stop') && index(acts,'restart')>index(acts,'enable'),acts);
assert(r.ok && r.mode=='write',r);
// Плагины — не конфигурация: реестр, чужой репозиторий и настройки на месте, официальный репозиторий восстановлен.
assert(fs.readfile(base+'/plugins/state.json')=='{"plugins":["xsteer"]}' && fs.readfile(base+'/plugins/conf/x.json')=='{"a":1}' &&
    fs.lstat(base+'/plugins/repos.d/splify2-extended-plugins.json') && !fs.lstat(base+'.state/.reset-plugins'),r);
assert(match(fs.readfile(base+'/plugins/repos.d/splify2.json'),/"url":"https:\/\/splify2\.github\.io\/plugins\/"/) &&
    (fs.stat(base+'/plugins/repos.d/splify2.json').mode & 511)==0o600,r);
assert(fs.readfile(r.backup+'/warp-registration')=='reg' && !fs.lstat(base+'/warp-registration'),r);
// Репозиторий пропал (как после сброса r65): перехват его видит и возвращает.
fs.unlink(base+'/plugins/repos.d/splify2.json');
assert(plugin_repo_missing(p) && has(takeover_scan(p),'plugins_repo'));
r=takeover_apply(p,{confirm:true}); assert(!plugin_repo_missing(p) && !has(takeover_scan(p),'plugins_repo'),r);
fs.unlink(base+'/plugins/repos.d/splify2.json'); system(['rm','-rf',base+'/plugins']);
assert(restore_plugin_repo(p) && !plugin_repo_missing(p) && fs.lstat(base+'/plugins/repos.d').type=='directory');
// Каталог steer оказался ссылкой: убирается сама ссылка, её цель не трогается.
fs.rename(base,base+'.real'); fs.symlink(base+'.real',base);
r=takeover_reset(p,{confirm:true});
assert(fs.lstat(base).type=='directory' && fs.readfile(base+'/spec.yaml')=='{"version": 2}\n' && fs.lstat(base+'.real/spec.yaml'),r);
system(['rm','-rf',base+'.real',base+'.state']);
p.ctl=ctl0;
print("Перехват управления: права, чужой spec.json, splify2, копия, чистая конфигурация: OK\n");
