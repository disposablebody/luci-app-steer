'use strict';
import * as fs from 'fs';
import {p} from './awg-platform.uc';
import {api} from 'steer_ui.api';
const m=api(p), base=p.base;
const put=(n,s)=>fs.writefile(base+'/'+n,s), rm=n=>fs.unlink(base+'/'+n), trace=()=>fs.readfile(base+'/trace') ?? '';
function board(version,target) { put('board',sprintf('%J',{version,target})); }
const repo='https://github.com/2Grey/awg-openwrt/releases/download/v', slava='https://github.com/Slava-Shchipunov/awg-openwrt/releases/download/v';
board('25.12.6','mediatek/filogic'); put('release',"OTHER=x\nDISTRIB_ARCH='aarch64_cortex-a53'\n");
put('spec.yaml','{"outputs":{}}'); put('http','200'); put('has-luci-base','1'); put('has-amneziawg-tools','1');
const suffix='_v25.12.6_aarch64_cortex-a53_mediatek_filogic.apk';
let s=m.awg_status(); assert(s.ok && !s.loaded && s.available && s.url_host=='github.com',s);
assert(!s.installed.kmod && s.installed.tools && !s.installed.luci && s.board.target=='mediatek/filogic',s);
assert(index(trace(),repo+'25.12.6/kmod-amneziawg'+suffix)>=0,trace());
rm('trace'); put('http','404'); assert(m.awg_status().available && index(trace(),'curl')<0 && index(trace(),'update')<0);
const cache=p.runtime+'/awg-availability'; let old=json(fs.readfile(cache)); old.at-=3601; fs.writefile(cache,sprintf('%J',old));
s=m.awg_status(); assert(s.available===false && s.reason,s);
const missing=m.awg_install().job; let absent;
for (let i=0;i<200;i++) { absent=m.plugin_job({job:missing}); if (absent.state!='running') break; sleep(25); }
assert(absent.code=='unavailable' && index(trace(),'apk update')<0,absent); fs.unlink(cache); put('offline','1');
s=m.awg_status(); assert(s.available===null && s.reason,s); rm('offline'); put('http','200'); fs.unlink(cache);
for (let t in ['bad/../target','x86/64?host=evil','a/b#f','a/'+chr(0)+'b']) {
    board('25.12.6',t); rm('trace'); assert(m.awg_status().available===false && m.awg_install().code=='unsupported' && index(trace(),'curl')<0);
}
board('SNAPSHOT','x86/64'); assert(index(m.awg_status().reason,'SNAPSHOT')>=0);
board('25.12.6','mediatek/filogic'); const pkg=p.packages; p.packages=()=>({installed:true});
assert(m.awg_install().code=='readonly'); p.packages=pkg;
function start() { const r=m.awg_install(); assert(r.ok && length(r.job)==36,r); return r.job; }
function poll(job) {
    for (let i=0;i<200;i++) { const r=m.plugin_job({job}); assert(index(sprintf('%J',r),'SECRET')<0,r); if (r.state!='running') return r; sleep(25); }
    die('AWG worker timed out');
}
put('hold','1'); const job=start(); assert(m.awg_status().job==job); assert(start()==job && m.apply({rev:p.rev(),patch:[]}).code=='busy'); rm('hold');
let r=poll(job); assert(r.ok && r.state=='done',r);
for (let pkg in ['kmod-amneziawg','amneziawg-tools','luci-proto-amneziawg','luci-i18n-amneziawg-ru']) {
    assert(index(trace(),repo+'25.12.6/'+pkg+suffix+'\n')>=0,trace()); assert(!fs.stat(p.runtime+'/'+job+'/'+pkg+'.apk'));
}
assert(index(trace(),'apk add --allow-untrusted ')>=0 && index(trace(),'init reload')>=0);
rm('trace'); assert(m.awg_install().unchanged && index(trace(),'update')<0); fs.rmdir(base+'/module');
rm('release'); board('25.12.6','x86/64'); assert(m.awg_status().board.arch=='x86_64'); board('24.10.8','x86/64');
rm('has-luci-base'); put('stopped','1'); rm('trace'); r=poll(start()); assert(r.ok,r);
assert(index(trace(),repo+'24.10.8/kmod-amneziawg_v24.10.8_x86_64_x86_64.ipk\n')>=0 && index(trace(),'opkg install ')>=0 && index(trace(),'luci-proto-amneziawg_v')<0 && index(trace(),'init reload')<0,trace());
fs.rmdir(base+'/module'); rm('stopped');
for (let flag,code in {'no-index':'index','no-download':'download',reject:'install','no-module':'modprobe','no-reload':'reload'}) {
    put(flag,'1'); r=poll(start()); assert(r.state=='failed' && r.code==code && r.message,r); rm(flag);
}
// Как в ZM: прошивка собрана не как официальная (kernel pin). Модуль под это же ядро — ставится с
// --force-depends; под другое — понятный отказ без попытки. Не хватает модулей ядра — доставляются.
fs.rmdir(base+'/module'); put('pin','1'); rm('trace'); r=poll(start()); assert(r.ok,[r,trace()]);
assert(match(trace(),/opkg install --noaction [^\n]*kmod-amneziawg\.ipk\n/) && match(trace(),/opkg install --force-depends [^\n]*kmod-amneziawg\.ipk\n/),trace());
fs.rmdir(base+'/module'); put('kmod-kernel','6.6.70'); rm('trace'); r=poll(start());
assert(r.state=='failed' && r.code=='kernel' && index(r.message,'6.6.70')>=0 && index(trace(),'--force-depends')<0,[r,trace()]);
rm('pin'); rm('kmod-kernel');
rm('has-kmod-udptunnel4'); put('needs-deps','1'); rm('trace'); r=poll(start()); assert(r.ok,[r,trace()]);
assert(index(trace(),'opkg install kmod-udptunnel4 kmod-udptunnel6 kmod-crypto-lib-chacha20poly1305 kmod-crypto-lib-curve25519\n')>=0,trace());
fs.rmdir(base+'/module'); rm('needs-deps'); rm('has-kmod-udptunnel4');
// Первого источника нет — берётся второй целиком; LuCI-пакета нет — установка всё равно проходит.
// До 24.10.3 LuCI-пакет называется luci-app-amneziawg.
fs.rmdir(base+'/module'); put('has-luci-base','1'); put('no-2grey','1'); put('no-luci','1'); board('24.10.2','x86/64'); rm('trace');
r=poll(start()); assert(r.ok,r);
assert(index(trace(),slava+'24.10.2/kmod-amneziawg_v24.10.2_x86_64_x86_64.ipk\n')>=0 && index(trace(),slava+'24.10.2/luci-app-amneziawg_v')>=0 && index(trace(),'luci-proto-amneziawg_v')<0,trace());
assert(match(trace(),/opkg install [^\n]*amneziawg-tools\.ipk\n/) && !match(trace(),/opkg install [^\n]*luci-/),trace());
fs.rmdir(base+'/module'); rm('trace'); board('23.05.6','x86/64'); rm('no-luci'); r=poll(start()); assert(r.ok && index(trace(),'luci-proto-amneziawg_v23.05.6')>=0,trace());
fs.unlink(p.runtime+'/awg-availability'); put('http','404'); assert(m.awg_status().available===false); rm('no-2grey');
put('http','200'); fs.unlink(p.runtime+'/awg-availability'); fs.rmdir(base+'/module'); board('25.12.6','mediatek/filogic');
// The first WARP draft may precede the very first apply (no spec on disk).
fs.rmdir(base+'/module'); rm('spec.yaml'); put('stopped','1'); rm('trace');
put('spec.json','{}'); assert(m.awg_install().code=='readonly'); rm('spec.json');
r=poll(start()); assert(r.ok && !fs.stat(base+'/spec.yaml') && index(trace(),'init reload')<0 && index(trace(),'init start')<0,r);
fs.rmdir(base+'/module'); rm('curl'); rm('trace');
s=m.awg_status(); assert(s.available===null && index(s.reason,'uclient-fetch')>=0,s);
r=poll(start()); assert(r.code=='download' && index(r.message,'uclient-fetch')>=0 && index(trace(),'update')<0,r);
print('AWG board assets, availability, private downloads, job contention, package managers and failure receipts: OK\n');
