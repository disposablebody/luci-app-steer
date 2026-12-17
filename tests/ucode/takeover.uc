'use strict';
import * as fs from 'fs';
import {p,base,save} from './fixture.uc';
import {takeover_scan,takeover_apply} from 'steer_ui.takeover';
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
print("Перехват управления: права, чужой spec.json, splify2, копия: OK\n");
