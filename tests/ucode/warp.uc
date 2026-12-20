'use strict';
import * as fs from 'fs';
import {methods as m,p,base} from './fixture.uc';

// Метода warp (плагин warpbox ядра) больше нет: в steer 2.8 его убрали.
assert(!('warp' in m) && !('plugin_get' in m) && !('plugin_set' in m));
// WARP как в ZM LuCI: туннели suwarpN. Аргументы — белый список, работа — задание с итогом JSON.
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
