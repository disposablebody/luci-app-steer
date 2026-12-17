'use strict';
// Вкладка Zapret2: разбор конфига, выбор победителя, тест с откатом, автоподбор, расписание и установка.
// zapret2, curl и GitHub подменены: служба и проверка сайтов — функции, считающие по включённым секциям.
import * as fs from 'fs';
import * as uci from 'uci';
import {adapter} from 'steer_ui.platform';
import {api} from 'steer_ui.api';
import * as z2 from 'steer_ui.zapret2';
const f=getenv('FIX'), repo=getenv('REPO');
const conf=f+'/config/zapret2';
for (let d in ['config','state','run','bin']) fs.mkdir(f+'/'+d,448);

const CONF=`config zapret2 'main'
	option enabled '1'

config list 'list_hosts_user_exclude'
	option path '/opt/zapret2/ipset/zapret_hosts_user_exclude.txt'

config list 'list_hosts_youtube'
	option path '/opt/zapret2/ipset/zapret_hosts_youtube.txt'

config blob 'blob_stun'
	option path '/opt/zapret2/files/fake/stun.bin'
	option enabled '0'

config strategy 'Discord_fixed'
	option enabled '1'
	option port '443'
	list protocol 'tcp'
	list hostlist 'list_hosts_discord'
	option script '--payload=tls_client_hello'

config strategy 'V_circular'
	option port '443'
	list protocol 'tcp'
	list hostlist_exclude 'list_hosts_youtube'
	option script '--payload=tls_client_hello
--lua-desync=circular:fails=2'

config strategy 'v1'
	option enabled '0'
	option port '443'
	list protocol 'tcp'
	list hostlist_exclude 'list_hosts_youtube'
	option script '--payload=tls_client_hello
--lua-desync=multisplit:pos=2:seqovl=681:seqovl_pattern=blob_stun'

config strategy 'v2'
	option enabled '0'
	option port '443'
	list protocol 'tcp'
	option script '--lua-desync=fake:blob=blob_missing'

config strategy 'broken'
	option enabled '0'
	option port '80,443'
	list protocol 'tcp'
	option script '--lua-desync=multisplit:pos=1'

config strategy 'youtube'
	option enabled '1'
	option port '443'
	list protocol 'tcp'
	list hostlist 'list_hosts_youtube'
	option script '--payload=tls_client_hello'

config strategy 'Yv02'
	option enabled '0'
	option port '443'
	list protocol 'tcp'
	list hostlist 'list_hosts_youtube'
	option script '--payload=tls_client_hello
--lua-desync=fake:blob=fake_default_tls'

config strategy 'quic'
	option enabled '1'
	option port '443'
	list protocol 'udp'
	option script '--payload=quic_initial'
`;
const CAT={strategies:[
    {name:'v1',group:'main',port:'443',protocol:['tcp'],script:'--lua-desync=dup'},
    {name:'v9',group:'main',port:'443',protocol:['tcp'],filter_l7:['tls'],hostlist_exclude:['list_hosts_user_exclude','list_hosts_youtube','list_gone'],script:'--payload=tls_client_hello\n--lua-desync=hostfakesplit:host=ozon.ru'},
    {name:'Yv05',group:'youtube',port:'443',protocol:['tcp'],hostlist:['list_hosts_youtube'],script:'--lua-desync=multisplit:pos=1'},
    {name:'bad name',group:'main',script:'x'},{name:'q',group:'other',script:'x'}]};
fs.writefile(f+'/catalog.json',sprintf('%J',CAT));
fs.writefile(f+'/release',"DISTRIB_ARCH='aarch64_cortex-a55'\nDISTRIB_RELEASE='24.10.4'\n");

// ---------- Подставная служба и проверка ----------
let running=true, calls=[], score={}, stopAfter=-1, checks=0, onCheck=null;
function enabled() {
    const c=uci.cursor(f+'/config',f+'/run/test-uci'), out=[];
    c.foreach('zapret2','strategy',s=>{ if (s.enabled!='0') push(out,s['.name']); });
    return out;
}
const SVC=act=>{
    push(calls,act);
    if (act=='status') return {code:0,text:running ? 'running\n' : 'inactive\n'};
    if (act=='stop') running=false;
    if (act=='restart' || act=='start') running=index(enabled(),'broken')<0;
    return {code:0,text:''};
};
const CHECK=(list,out,stop,n)=>{
    checks++;
    const names=map(filter(split(fs.readfile(list),'\n'),l=>l!=''),l=>split(l,'|')[0]);
    assert(length(names)==n);
    let k=0;
    if (!running) k=score.control ?? 0;
    else for (let s in enabled()) k=max(k,score[s] ?? 0);
    if (index(names,'youtu.be')>=0 && running) { k=0; for (let s in enabled()) k=max(k,score['yt:'+s] ?? 0); }
    let text='';
    for (let i,nm in names) text+=(i<k ? 'ok '+nm : 'fail '+nm+(i==k ? ' dns' : ' dpi'))+'\n';
    fs.writefile(out,text+'ok not-in-list\nok '+names[0]+'\n');
    if (onCheck) onCheck(checks);
    if (stopAfter>=0 && checks>=stopAfter) fs.writefile(stop,'1');
};
let spawned=[], downloads={};
const p=adapter({owner:fs.stat(f).uid,releaseFile:f+'/release',apk:f+'/bin/apk',opkg:f+'/bin/opkg'});
p.zapret2={confdir:f+'/config',init:f+'/bin/zapret2',zapret1:f+'/bin/zapret',run:f+'/run',state:f+'/state',
    catalog:f+'/catalog.json',cron:f+'/cron-helper',unzip:[f+'/bin/unzip'],wait:3,settle:0,
    ops:{service:SVC,check:CHECK,sleep:()=>null,spawn:a=>{ push(spawned,a); return true; },
        download:(url,file)=>{ const d=downloads[url]; if (d==null) return false; return fs.writefile(file,d)!=null; }}};
const m=api(p);
const put=(path,s)=>assert(fs.writefile(path,s)!=null,path);
function worker(cmd) { const r=z2.worker(p,[cmd]); return r; }
function start(a) { const r=m.zapret2_test(a); assert(r.ok,r); assert(length(spawned)>0 && spawned[length(spawned)-1][0]=='test'); return worker('test'); }
const res=key=>m.zapret2_results({key}).results;

// ---------- Чистые функции ----------
assert(z2.need(0)==2 && z2.need(40)==2 && z2.need(54)==2 && z2.need(60)==3 && z2.need(200)==10);
assert(z2.covers443('443') && z2.covers443('80,443') && z2.covers443('400-500') && !z2.covers443('2053,8443') && !z2.covers443('1024-65535') && z2.covers443(null));
assert(z2.classify('v1',{protocol:['tcp'],port:'443',hostlist_exclude:['list_hosts_youtube']})=='main');
assert(z2.classify('Yv01',{protocol:'tcp',hostlist:['list_hosts_youtube','list_hosts_auto']})=='youtube');
assert(z2.classify('Default_tls',{protocol:['tcp'],hostlist:['list_hosts_auto','list_hosts_user']})===null);
assert(z2.classify('Discord_MAIN_v1',{protocol:['tcp'],port:'443'})===null && z2.classify('DoH_TLS',{port:'853'})===null);
assert(z2.classify('Youtube_UDP',{protocol:['udp'],hostlist:['list_hosts_youtube']})===null && z2.classify('x',{protocol:'tcp udp'})=='main');
assert(join(',',z2.blobs('--lua-desync=fake:blob=blob_stun:x\n--lua-desync=multisplit:seqovl_pattern=blob_tls_a.bin:pattern=blob_stun:blob=fake_default_tls'))=='blob_stun,blob_tls_a.bin');
// Поставляемый набор: каждая стратегия попадает в свою группу по тем же правилам, блобы — из стандартного конфига zapret2.
const shipped=json(fs.readfile(repo+'/root/usr/share/steer-ui/zapret2-strategies.json')).strategies;
assert(length(shipped)>=25);
for (let e in shipped) {
    assert(z2.classify(e.name,e)==e.group,e.name);
    for (let b in z2.blobs(e.script)) assert(match(b,/^blob_(stun|tls_clienthello_(gosuslugi_ru|t2_ru|vk_com|www_4pda_to|www_google_com))$/),b);
    assert(!match(e.script,/['"$`\\]/),e.name);
}
let c=z2.parse_custom('#Мой первый\n--payload=tls_client_hello\n --lua-desync=fake:blob=blob_stun:repeats=6 \n\n#v2\r\n--lua-desync=multisplit:pos=1,midsld\n');
assert(!c.error && length(c.list)==2 && c.list[0].name=='Мой первый' && c.list[0].script=='--payload=tls_client_hello\n--lua-desync=fake:blob=blob_stun:repeats=6',c);
for (let t in ['','--x','#a\n#b\n--x','#a\n--x\n#a\n--y','#a\n--x=$(reboot)','#a\n--x=\'q\'','#a\nnot-dash','#a`\n--x','#a\n--x\\','#a\n--x;reboot',null,1,sprintf('#a\n--%016384d',1)])
    assert(z2.parse_custom(t).error,t);
let d=z2.parse_domains(['https://Example.COM/path?q=1','example.com','sub.example.org:8443','  ','http://xn--80ak6aa92e.com']);
assert(!d.error && join(',',d.list)=='example.com,sub.example.org,xn--80ak6aa92e.com',d);
const many=[]; for (let i=0;i<101;i++) push(many,'a.com');
for (let bad in [[],['localhost'],['a b.com'],['-x.com'],'x.com',[1],many]) assert(z2.parse_domains(bad).error,bad);
assert(length(z2.parse_domains(map(split(sprintf('%040d',0),''),(_,i)=>'s'+i+'.ru')).list)==30);
const B=(name,ok)=>({name,ok,total:50});
assert(z2.decide({best:B('v3',40),ctrl:{ok:10,total:50},cur:{name:'v1',ok:20},nochange:true})=='nochange');
assert(z2.decide({best:null,ctrl:{ok:10,total:50}})=='none' && z2.decide({best:B('v3',40),stopped:true})=='none');
assert(z2.decide({best:B('v3',50),ctrl:{ok:40,total:50},cur:{name:'v1',ok:20}})=='ctrl');
assert(z2.decide({best:B('v3',10),ctrl:{ok:10,total:50},cur:{name:'v1',ok:5}})=='useless');
assert(z2.decide({best:B('v3',40),ctrl:{ok:10,total:50},cur:{name:'v3',ok:20}})=='kept');
assert(z2.decide({best:B('v3',21),ctrl:{ok:10,total:50},cur:{name:'v1',ok:20}})=='close');
assert(z2.decide({best:B('v3',22),ctrl:{ok:10,total:50},cur:{name:'v1',ok:20}})=='apply');
assert(z2.decide({best:B('v3',22),ctrl:{ok:10,total:50},cur:{name:null,ok:25}})=='kept');
assert(z2.decide({best:B('v3',22),ctrl:{ok:10,total:50},cur:null})=='apply');
assert(z2.verified(20,20,null) && !z2.verified(20,19,19) && z2.verified(20,19,21));
const rk=z2.ranked([{name:'a',ok:3},{name:'e',ok:9,error:'start'},{name:'b',ok:5},{name:'c',ok:5},{name:'d',ok:1,probe:true}]);
assert(join(',',map(rk,x=>x.name))=='b,c,a,d,e' && z2.best_of(rk).name=='b');
// Сборки — имена из выпуска alex0310/zapret2-openwrt v1.0.9-r1.
const assets=['zapret2-apk-key.pem','zapret2-openwrt-1.0.9-r1-24.10.5.zip','zapret2-openwrt-1.0.9-r1-25.12.6-apk.zip',
    'zapret2-openwrt-1.0.9-r1-aarch64_cortex-a53-24.10.5.zip','zapret2-openwrt-1.0.9-r1-aarch64_cortex-a53-24.10.3.zip','zapret2-openwrt-1.0.9-r1-aarch64_cortex-a53-25.12.6-apk.zip',
    'zapret2-openwrt-1.0.9-r1-aarch64_generic-24.10.5.zip','zapret2-openwrt-1.0.9-r1-x86_64-24.10.5.zip','zapret2-openwrt-1.0.9-r1-x86_64-25.12.6-apk.zip',
    'zapret2-openwrt-1.0.9-r1-arm_cortex-a7-24.10.5.zip','zapret2-openwrt-1.0.9-r1-riscv64_generic-25.12.6-apk.zip'];
let pk=z2.pick_asset(assets,'v1.0.9-r1','x86_64','24.10.4',false); assert(pk.file=='zapret2-openwrt-1.0.9-r1-x86_64-24.10.5.zip' && pk.arch=='x86_64',pk);
pk=z2.pick_asset(assets,'v1.0.9-r1','x86_64','25.12.2',true); assert(pk.file=='zapret2-openwrt-1.0.9-r1-x86_64-25.12.6-apk.zip',pk);
pk=z2.pick_asset(assets,'v1.0.9-r1','aarch64_cortex-a55','24.10.1',false); assert(pk.file=='zapret2-openwrt-1.0.9-r1-aarch64_cortex-a53-24.10.5.zip' && pk.arch=='aarch64_cortex-a53',pk);
pk=z2.pick_asset(assets,'v1.0.9-r1','aarch64_cortex-a76','24.10.0',false); assert(pk.arch=='aarch64_generic',pk);
pk=z2.pick_asset(assets,'v1.0.9-r1','mipsel_24kc','24.10.5',false); assert(pk.file=='zapret2-openwrt-1.0.9-r1-24.10.5.zip' && pk.arch=='mipsel_24kc',pk);
pk=z2.pick_asset(assets,'v1.0.9-r1','arm_cortex-a7_vfpv4','24.10.5',false); assert(pk.arch=='arm_cortex-a7',pk);
pk=z2.pick_asset(assets,'v1.0.9-r1','riscv64_generic','SNAPSHOT',true); assert(pk.file=='zapret2-openwrt-1.0.9-r1-riscv64_generic-25.12.6-apk.zip',pk);
assert(!z2.pick_asset(assets,'v1.0.9-r1','x86_64','23.05.5',false) && !z2.pick_asset(assets,'v1.0.9-r1','mips_24kc','24.10.5',false));
assert(!z2.pick_asset(assets,'v1.0.9-r1','riscv64_generic','24.10.5',false) && !z2.pick_asset(assets,'../x','x86_64','24.10.5',false));
assert(z2.cron_line('4:05')[0]==4 && z2.cron_line('23:59')[1]==59 && !z2.cron_line('24:00') && !z2.cron_line('4:5') && !z2.cron_line('4:05\n'));

// Проверка сайтов настоящим скриптом с подставным curl: коды 6/7/28 — причины dns/ip/dpi, как в ZM.
fs.mkdir(f+'/curlbin',448);
put(f+'/curlbin/curl',"#!/bin/sh\nfor a; do u=$a; done\ncase $u in *ok.*) printf 0.05; exit 0;; *dns.*) exit 6;; *ip.*) exit 7;; *slow.*) printf 0.000000; exit 28;; *) printf 0.120000; exit 28;; esac\n");
fs.chmod(f+'/curlbin/curl',448);
const real={check:(list,out,stop)=>system(['/bin/sh','-c','PATH="$1:$PATH"; shift; exec /bin/sh "$@"','x',f+'/curlbin',repo+'/root/usr/libexec/steer-ui-zapret2-check',list,out,stop])};
const hosts=['ok.a','dns.b','ip.c','slow.d','dpi.e','ok.f','ok.g','ok.h','ok.i','dpi.j'];
let mr=z2.measure(z2.paths(p),real,map(hosts,h=>({name:h,url:'https://'+h+'/'})));
assert(mr.ok==5 && mr.total==10 && join(',',sort(mr.fail))=='dns.b,dpi.e,dpi.j,ip.c,slow.d' && mr.why['dns.b']=='dns' && mr.why['ip.c']=='ip' && mr.why['slow.d']=='ip' && !mr.why['dpi.e'],mr);
// Стоп-файл прерывает проверку после первой пачки из восьми.
put(f+'/run/stop','1');
mr=z2.measure(z2.paths(p),real,map(hosts,h=>({name:h,url:'https://'+h+'/'})));
assert(mr.ok==4 && length(mr.fail)==6,mr);
fs.unlink(f+'/run/stop');

// ---------- Не установлен: предложить установку ----------
let s=m.zapret2_status();
assert(s.ok && !s.installed && s.format=='none' && !s.busy && !length(s.groups.main) && s.auto.time=='',s);
assert(m.zapret2_test({mode:'main'}).code=='not_installed' && m.zapret2_test({mode:'current'}).code=='not_installed');
assert(m.zapret2_apply({group:'main',name:'v1'}).code=='not_installed' && m.zapret2_auto({run:true}).code=='not_installed');
assert(m.zapret2_auto({time:'04:00',mode:'main',youtube:false,nochange:false}).code=='not_installed');
put(f+'/bin/zapret','#!/bin/sh\n');
assert(m.zapret2_install().code=='zapret1'); fs.unlink(f+'/bin/zapret');
assert(m.zapret2_install().ok && spawned[0][0]=='install');
assert(m.zapret2_status().busy && m.zapret2_install().code=='busy');
// Установка: выпуск → сборка под a55 (берётся a53) → unzip → opkg → включение службы.
downloads[z2.paths(p).api]=sprintf('%J',{tag_name:'v1.0.9-r1',assets:map(assets,name=>({name}))});
downloads[z2.paths(p).dl+'v1.0.9-r1/zapret2-openwrt-1.0.9-r1-aarch64_cortex-a53-24.10.5.zip']='ZIP';
put(f+'/bin/opkg',`#!/bin/sh\necho "$*" >> ${f}/opkg.log\ncase "$1" in install) printf '#!/bin/sh\\n' > ${f}/bin/zapret2; chmod +x ${f}/bin/zapret2; cp ${f}/conf.orig ${f}/config/zapret2;; esac\n`);
const UZ=`#!/bin/sh\necho "$*" >> ${f}/unzip.log\nwhile [ "$1" != -d ]; do shift; done\n: > "$2/luci-app-zapret2_1.0.9-r1_all.ipk"; : > "$2/zapret2_1.0.9-r1_aarch64_cortex-a53.ipk"\n`;
put(f+'/bin/unzip',UZ);
fs.chmod(f+'/bin/opkg',448); fs.chmod(f+'/bin/unzip',448);
put(f+'/conf.orig',CONF);
calls=[];
assert(worker('install'));
s=m.zapret2_status();
assert(s.installed && !s.busy && s.progress.state=='done' && index(s.progress.message,'v1.0.9-r1')>=0 && index(s.progress.message,'aarch64_cortex-a53')>=0,s.progress);
assert(match(fs.readfile(f+'/opkg.log'),/install .*\/zapret2_1\.0\.9-r1_aarch64_cortex-a53\.ipk/) && index(fs.readfile(f+'/opkg.log'),'luci-app')<0);
assert(index(calls,'enable')>=0 && index(calls,'start')>=0);
assert(m.zapret2_install().code=='installed');
// unzip нет: первая попытка отказана, после update unzip ставится сам; вывод opkg — в журнале задания.
fs.unlink(f+'/bin/zapret2'); fs.unlink(f+'/bin/unzip'); fs.writefile(f+'/uz.src',UZ);
put(f+'/bin/opkg',`#!/bin/sh\necho "$*" >> ${f}/opkg.log\ncase "$1 $2" in "install unzip") if [ -f ${f}/updated2 ]; then cp ${f}/uz.src ${f}/bin/unzip; chmod +x ${f}/bin/unzip; else echo "Collected errors: unzip download failed"; exit 255; fi;; "update "*) [ -f ${f}/updated1 ] && : > ${f}/updated2; : > ${f}/updated1;; install*) printf '#!/bin/sh\\n' > ${f}/bin/zapret2; chmod +x ${f}/bin/zapret2;; esac\n`);
fs.chmod(f+'/bin/opkg',448);
assert(worker('install'));
s=m.zapret2_status();
assert(s.installed && s.progress.state=='done' && fs.access(f+'/bin/unzip','x'),s.progress);
assert(index(join('\n',s.progress.log),'unzip download failed')>=0 && index(join('\n',s.progress.log),'ещё раз')>=0,s.progress.log);
// unzip не ставится и после update: ошибка с выводом менеджера.
fs.unlink(f+'/bin/zapret2'); fs.unlink(f+'/bin/unzip'); fs.unlink(f+'/updated1'); fs.unlink(f+'/updated2');
put(f+'/bin/opkg',`#!/bin/sh\ncase "$1 $2" in "install unzip") echo "Collected errors: no space left"; exit 255;; esac\n`); fs.chmod(f+'/bin/opkg',448);
assert(!worker('install'));
s=m.zapret2_status();
assert(s.progress.code=='unzip' && index(s.progress.message,'no space left')>=0,s.progress);
put(f+'/bin/unzip',UZ); fs.chmod(f+'/bin/unzip',448);
put(f+'/bin/opkg',`#!/bin/sh\necho "$*" >> ${f}/opkg.log\ncase "$1" in install) printf '#!/bin/sh\\n' > ${f}/bin/zapret2; chmod +x ${f}/bin/zapret2; cp ${f}/conf.orig ${f}/config/zapret2;; esac\n`); fs.chmod(f+'/bin/opkg',448);
assert(worker('install') && m.zapret2_status().installed);
// Выпуск без подходящей сборки: понятный отказ, ничего не ставится.
fs.unlink(f+'/bin/zapret2'); fs.writefile(f+'/release',"DISTRIB_ARCH='mips_24kc'\nDISTRIB_RELEASE='24.10.4'\n");
assert(!worker('install') && m.zapret2_status().progress.code=='unavailable');
fs.writefile(f+'/release',"DISTRIB_ARCH='x86_64'\nDISTRIB_RELEASE='23.05.5'\n");
assert(!worker('install') && m.zapret2_status().progress.code=='openwrt');
put(f+'/bin/zapret2','#!/bin/sh\n'); fs.chmod(f+'/bin/zapret2',448);

// ---------- Установлен: группы ----------
s=m.zapret2_status();
assert(s.installed && s.format=='sections' && s.service===true && s.catalog==3,s);
assert(join(',',map(s.groups.main,x=>x.name+':'+x.source+':'+(x.on ? 1 : 0)))=='V_circular:config:1,v1:config:0,v2:config:0,broken:config:0,v9:catalog:0',s.groups.main);
assert(s.groups.main[2].missing=='blob_missing' && !s.groups.main[1].missing);
assert(join(',',map(s.groups.youtube,x=>x.name+':'+(x.on ? 1 : 0)))=='youtube:1,Yv02:0,Yv05:0');
// Сборка remittor: одна опция NFQWS2_OPT, секций strategy нет — подбирать нечего.
put(conf,"config main 'config'\n\toption NFQWS2_OPT '--filter-tcp=443'\n");
assert(m.zapret2_status().format=='legacy' && m.zapret2_test({mode:'main'}).code=='format');
put(conf,CONF);

// ---------- Проверка аргументов ----------
for (let a in [{mode:'x'},{mode:'custom',target:'nope',custom:'#a\n--x'},{mode:'domains',domains:['bad host']},{mode:'domains'},
    {mode:'custom',target:'sites',custom:'#a\n--x=$(id)'},{mode:'custom',target:'domains',custom:'#a\n--x',domains:[]}]) assert(m.zapret2_test(a).code=='invalid_args',a);
for (let a in [{name:''},{group:'main'},{group:'other',name:'v1'},{key:'nope',name:'v1'}]) assert(m.zapret2_apply(a).code=='invalid_args',a);
for (let a in [{time:'25:00',mode:'main',youtube:false,nochange:false},{time:'04:00',mode:'v',youtube:false,nochange:false},{time:'',mode:'main',youtube:1,nochange:false}])
    assert(m.zapret2_auto(a).code=='invalid_args',a);
assert(m.zapret2_results({key:'../x'}).code=='invalid_args' && m.zapret2_results({key:'main'}).results===null);
assert(m.zapret2_stop().code=='idle');

// ---------- Тест «основная»: контроль, перебор, пропуски, откат ----------
score={control:5,V_circular:8,v1:12,v9:12};
put(conf,CONF); const orig=fs.readfile(conf); calls=[];
assert(start({mode:'main'}));
let r=res('main');
assert(r.done && !r.stopped && r.control.ok==5 && r.urls==18 && join(',',r.current)=='V_circular',r);
assert(join(',',map(r.items,x=>x.name+'='+x.ok+(x.error ? '!'+x.error : '')))=='v1=12,v9=12,V_circular=8,v2=0!blob,broken=0!start',r.items);
assert(r.items[0].why[r.items[0].fail[0]]=='dns' && length(r.items[0].fail)==6 && r.items[3].detail=='blob_missing');
assert(fs.readfile(conf)===orig && running && !fs.stat(f+'/state/zapret2.backup'));
assert(calls[1]=='stop' || index(calls,'stop')>=0);
s=m.zapret2_status(); assert(s.results.main.best.name=='v1' && s.results.main.control.ok==5 && s.progress.state=='done' && !s.progress.running,s);
assert(index(s.progress.log[length(s.progress.log)-2],'Лучшая: v1 — 12 из 18')>=0,s.progress.log);
// Применить кандидата из каталога: секция добавляется, прежняя выключается, блобы включаются.
r=m.zapret2_apply({key:'main',name:'v9'}); assert(r.ok,r);
let cur=uci.cursor(f+'/config',f+'/run/t2');
assert(cur.get('zapret2','v9','enabled')=='1' && cur.get('zapret2','V_circular','enabled')=='0' && cur.get('zapret2','v1','enabled')=='0');
assert(cur.get('zapret2','youtube','enabled')=='1' && cur.get('zapret2','Discord_fixed','enabled')=='1' && cur.get('zapret2','quic','enabled')=='1');
assert(join(',',cur.get('zapret2','v9','hostlist_exclude'))=='list_hosts_user_exclude,list_hosts_youtube' && index(cur.get('zapret2','v9','script'),'ozon.ru')>0);
r=m.zapret2_apply({group:'main',name:'v1'}); assert(r.ok,r);
cur=uci.cursor(f+'/config',f+'/run/t3');
assert(cur.get('zapret2','v1','enabled')=='1' && cur.get('zapret2','v9','enabled')=='0' && cur.get('zapret2','blob_stun','enabled')=='1');
assert(m.zapret2_apply({group:'main',name:'v2'}).code=='blob' && m.zapret2_apply({key:'main',name:'nope'}).code=='not_found');
const before=fs.readfile(conf);
r=m.zapret2_apply({group:'main',name:'broken'}); assert(r.code=='start' && fs.readfile(conf)===before && running,r);

// Остановка посреди теста: незаконченный перебор, исходный конфиг на месте.
put(conf,CONF); stopAfter=3; checks=0;
assert(start({mode:'main'}));
r=res('main'); assert(r.stopped && r.done && length(r.items)==2 && fs.readfile(conf)===orig && running,r);
stopAfter=-1;
assert(!fs.stat(f+'/run/stop'));

// Сбой посреди теста (нет процесса, осталась копия): статус возвращает конфиг.
put(f+'/state/zapret2.backup',orig); put(f+'/state/zapret2.backup.json','{"running":true}'); put(conf,'broken file'); calls=[];
m.zapret2_status(); assert(fs.readfile(conf)===orig && !fs.stat(f+'/state/zapret2.backup') && index(calls,'restart')>=0);
// Служба была выключена до теста — после него снова выключена.
running=false; calls=[];
assert(start({mode:'youtube'}));
assert(!running && calls[length(calls)-1]=='stop' && fs.readfile(conf)===orig);
running=true;

// ---------- YouTube, свои сайты, свои стратегии, текущая ----------
score={control:3,'yt:youtube':20,'yt:Yv02':28,'yt:Yv05':10};
assert(start({mode:'youtube'}));
r=res('youtube'); assert(r.urls==32 && r.items[0].name=='Yv02' && r.items[0].ok==28 && r.group=='youtube',r.items);
score={control:0,V_circular:1,v1:2,v9:2};
assert(start({mode:'domains',domains:['https://my.example.com/x','other.example.net']}));
r=res('domains'); assert(r.urls==2 && r.items[0].name=='v1' && r.items[0].ok==2 && join(',',m.zapret2_status().domains)=='my.example.com,other.example.net',r);
const custom='#мой split\n--payload=tls_client_hello\n--lua-desync=multisplit:pos=1:seqovl=681:seqovl_pattern=blob_stun\n#мой fake\n--lua-desync=fake:blob=blob_nope\n';
score={control:1,steerui_custom:9};
assert(start({mode:'custom',target:'sites',custom}));
r=res('custom'); assert(r.target=='sites' && join(',',map(r.items,x=>x.name+(x.error ? '!'+x.error : '')))=='мой split,мой fake!blob' && r.items[0].ok==9 && r.items[0].source=='custom',r.items);
assert(m.zapret2_status().custom==custom && fs.readfile(conf)===orig);
r=m.zapret2_apply({key:'custom',name:'мой split'}); assert(r.ok,r);
cur=uci.cursor(f+'/config',f+'/run/t4');
assert(cur.get('zapret2','steerui_custom','enabled')=='1' && cur.get('zapret2','V_circular','enabled')=='0' && cur.get('zapret2','blob_stun','enabled')=='1');
assert(index(cur.get('zapret2','steerui_custom','script'),'seqovl=681')>0 && join(',',cur.get('zapret2','steerui_custom','hostlist_exclude'))=='list_hosts_user_exclude,list_hosts_youtube');
assert(m.zapret2_status().groups.main[length(m.zapret2_status().groups.main)-2].name=='steerui_custom');
put(conf,CONF);
score={control:2,V_circular:14,'yt:youtube':30};
assert(start({mode:'current'}));
r=res('current'); assert(join(',',map(r.items,x=>x.name+'='+x.ok+'/'+x.total))=='YouTube=30/32,Заблокированные сайты=14/18' && r.items[0].probe,r.items);
assert(fs.readfile(conf)===orig);
// Набор dpi-checkers добавляется к сайтам; мусор в нём пропускается.
downloads[z2.paths(p).suite]=sprintf('%J',[{host:'cdn.example.org'},{host:'bad host'},{host:'gosuslugi.ru'},{id:1},{host:'Up.Example.NET'}]);
score={control:0,V_circular:1,v1:1,v9:1};
assert(start({mode:'main'})); assert(res('main').urls==20);
delete downloads[z2.paths(p).suite];

// ---------- Автоподбор ----------
put(conf,CONF);
put(f+'/cron-helper',`#!/bin/sh\necho "$*" >> ${f}/cron.log\n`); fs.chmod(f+'/cron-helper',448);
assert(m.zapret2_auto({time:'4:05',mode:'main',youtube:true,nochange:false}).ok);
assert(fs.readfile(f+'/cron.log')=='set 4 5\n');
s=m.zapret2_status(); assert(s.auto.time=='04:05' && s.auto.mode=='main' && s.auto.youtube && !s.auto.nochange);
// Основная: v1 заметно лучше текущей — применить. YouTube: Yv02 лучше всего на 1 — в пределах погрешности.
score={control:4,V_circular:8,v1:15,v9:9,'yt:youtube':20,'yt:Yv02':21};
assert(m.zapret2_auto({run:true}).ok && spawned[length(spawned)-1][0]=='auto');
assert(worker('auto'));
s=m.zapret2_status();
assert(s.auto.last_main.result=='applied' && s.auto.last_main.best=='v1' && s.auto.last_main.cur=='V_circular' && s.auto.last_main.cur_ok==8 && s.auto.last_main.best_ok==15,s.auto.last_main);
assert(s.auto.last_youtube.result=='close' && s.auto.last_youtube.best=='Yv02' && s.auto.last_youtube.cur_ok==20,s.auto.last_youtube);
cur=uci.cursor(f+'/config',f+'/run/t5'); assert(cur.get('zapret2','v1','enabled')=='1' && cur.get('zapret2','V_circular','enabled')=='0' && cur.get('zapret2','youtube','enabled')!='0');
// Текущая уже лучшая.
assert(worker('auto')); s=m.zapret2_status(); assert(s.auto.last_main.result=='kept',s.auto.last_main);
// Сайты открываются и без zapret2 — не трогать.
put(conf,CONF); score={control:17,V_circular:8,v1:18};
assert(worker('auto')); assert(m.zapret2_status().auto.last_main.result=='ctrl');
// Ни одна не лучше контроля.
score={control:9,V_circular:2,v1:9,v9:9};
assert(worker('auto')); assert(m.zapret2_status().auto.last_main.result=='useless');
// После применения открылось меньше дважды — откат к прежнему конфигу.
put(conf,CONF); score={control:1,V_circular:5,v1:15,v9:2,'yt:youtube':20};
onCheck=n=>{ if (n==5) score.v1=3; };
checks=0; assert(worker('auto'));
s=m.zapret2_status(); assert(s.auto.last_main.result=='rollback',s.auto.last_main);
assert(fs.readfile(conf)===orig);
onCheck=null;
// «Не менять стратегию» — тест не запускается.
assert(m.zapret2_auto({time:'4:05',mode:'youtube',youtube:false,nochange:true}).ok);
checks=0; assert(worker('auto')); assert(checks==0 && m.zapret2_status().auto.last_youtube.result=='nochange');
s=m.zapret2_status(); assert(length(s.auto.log)<=10 && s.auto.log[length(s.auto.log)-1].kind=='youtube');
// cron-тик: при остановленной службе ничего не делает.
running=false; checks=0; assert(worker('tick') && checks==0); running=true;
assert(m.zapret2_auto({time:'',mode:'main',youtube:false,nochange:false}).ok && index(fs.readfile(f+'/cron.log'),'remove')>=0);
assert(m.zapret2_status().auto.time=='');
put(f+'/cron-helper','#!/bin/sh\nexit 1\n');
assert(m.zapret2_auto({time:'01:00',mode:'main',youtube:false,nochange:false}).code=='cron' && m.zapret2_status().auto.time=='');

// ---------- Занятость и очистка ----------
const lk=fs.open(f+'/run/lock','a',384); assert(lk.lock('xn'));
assert(m.zapret2_status().busy && m.zapret2_test({mode:'main'}).code=='busy' && m.zapret2_apply({group:'main',name:'v1'}).code=='busy');
assert(m.zapret2_clear({}).code=='busy' && m.zapret2_stop().ok && fs.stat(f+'/run/stop'));
assert(!worker('test'));
lk.close(); fs.unlink(f+'/run/stop');
assert(m.zapret2_clear({key:'custom'}).ok && m.zapret2_results({key:'custom'}).results===null && m.zapret2_results({key:'main'}).results);
assert(m.zapret2_clear({}).ok && !length(keys(m.zapret2_status().results)) && !length(m.zapret2_status().auto.log));
print('Zapret2: разбор конфига, выбор победителя, тест с откатом, свои стратегии, автоподбор, cron и установка: OK\n');
