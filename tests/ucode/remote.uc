'use strict';
// Удалённый доступ: включатель, привязка с кодом сверки, отзыв, журнал и помощник с ролями rpcd.
import * as fs from 'fs';
import {methods as m,p,base,save} from './fixture.uc';
import {dispatcher,view_state,view_filter} from 'steer_ui.remote_exec';
import {b64u} from 'steer_ui.remote';
import * as n from 'steer_ui.notify';
const run=base+'/rrun', svc=[];
p.remoteRun=base+'/vrun'; p.remoteService=act=>{ push(svc,act); return 0; };
fs.mkdir(run,448);
// Как на OpenWrt: /var/run — ссылка на /tmp/run. Состояние службы должно читаться и так.
fs.symlink(run,base+'/vrun');
const devices=()=>json(fs.readfile(base+'/remote/devices.json'));
function unb64u(s) { s=replace(replace(s,/-/g,'+'),/_/g,'/'); while (length(s)%4) s+='='; return b64dec(s); }

// Без профиля xsteer включить нельзя; с одним профилем он выбирается сам.
assert(m.remote_status().enabled===false && m.remote_status().link.state=='disabled' && m.remote_status().host=='steerui-remote.vercel.app');
assert(m.remote_set({enabled:true}).code=='no_profile');
assert(m.remote_pair().code=='disabled');
fs.mkdir(base+'/xsteer',448); save(base+'/xsteer/home.conf','PrivateKey=NEVER\n');
for (let a in [{enabled:'yes'},{label:'a\nb'},{host:'1.2.3.4'},{host:'Steer.Click'},{profile:'/etc/passwd'}])
    assert(m.remote_set(a).code in {invalid_args:1,no_profile:1});
let s=m.remote_set({enabled:true,host:'r.steerui.click',label:'Дом'});
assert(s.ok && s.enabled && s.profile==base+'/xsteer/home.conf' && s.fingerprint=='ZGV2aWNl' && svc[-1]=='restart');
assert((fs.stat(base+'/remote/devices.json').mode & 511)==384);

// «Добавить удалённый доступ»: одноразовая ссылка https://<вход>/<токен>#<секрет>.
const pr=m.remote_pair();
assert(pr.ok && index(pr.url,'https://r.steerui.click/'+pr.token+'#')==0 && length(pr.token)==22);
assert(type(pr.now)=='int' && pr.expires-pr.now>=60, 'remote_pair отдаёт часы роутера');
const raw=unb64u(substr(pr.url,index(pr.url,'#')+1));
assert(length(raw)==65 && ord(raw,0)==1 && substr(raw,1,32)=='device-router-public-key-32bytes');
const row=devices().pairings[0];
assert(row.psk && substr(raw,33)==unb64u(row.psk) && unb64u(pr.token)==unb64u(row.chan));
assert(index(sprintf('%J',m.remote_status()),row.psk)<0);
assert(m.remote_pair('x').code=='invalid_args');

// Заявка: пока устройство не прислало её — ждём; роль и срок задаются при подтверждении.
const ok={id:pr.id,sas:'445866',role:'view',days:30};
assert(m.remote_confirm(ok).code=='waiting');
for (let a in [{...ok,role:'root'},{...ok,days:0},{...ok,days:'1'},{...ok,name:'a\nb'},{id:pr.id}])
    assert(m.remote_confirm(a).code=='invalid_args');
const pub='AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8';
save(run+'/state.json',sprintf('%J',{pid:1,link:'up',since:5,sessions:[],pairing:[{id:pr.id,pub,sas:'445866',at:7,name:'Pixel 8'}]}));
s=m.remote_status();
assert(s.pairings[0].pending.sas=='445866' && s.pairings[0].pending.name=='Pixel 8' && s.link.state=='up');
assert(m.remote_confirm({...ok,sas:'000000'}).code=='sas');
const c=m.remote_confirm(ok);
assert(c.ok && c.device.role=='view' && c.device.name=='Pixel 8' && c.device.expires>time()+29*86400);
let d=devices();
assert(length(d.devices)==1 && d.devices[0].pub==pub && d.pairings[0].device==c.device.id && d.devices[0].chan!=row.chan);
assert(m.remote_confirm(ok).code=='not_found' && !length(m.remote_status().pairings));

// Сейчас подключены и журнал.
save(run+'/state.json',sprintf('%J',{pid:1,link:'up',since:5,sessions:[{dev:c.device.id,since:10,last:11}],pairing:[]}));
s=m.remote_status();
assert(s.devices[0].online.since==10 && s.devices[0].name=='Pixel 8');
save(run+'/journal.jsonl',sprintf('%J\n%J\nbroken\n',{t:1,ev:'open',dev:c.device.id},{t:2,ev:'call',dev:c.device.id,m:'steer-ui.state',ok:true}));
const j=m.remote_journal({limit:1});
assert(j.ok && length(j.rows)==1 && j.rows[0].m=='steer-ui.state' && j.rows[0].name=='Pixel 8');

// Push-уведомления: подписка своего устройства, проверка службы push, cron, события и отправка.
const cron=[]; p.notifyCron=on=>{ push(cron,on); return true; };
const k65=b64u(chr(4)+join('',map(split(sprintf('%64s',''),''),_=>'k'))), a16=b64u('auth-secret-1234');
const sub={dev:c.device.id,endpoint:'https://fcm.googleapis.com/fcm/send/abc:DEF_123',p256dh:k65,auth:a16};
assert(m.push_set({...sub,dev:'nope'}).code=='device');
assert(m.push_set({...sub,endpoint:'https://evil.example/fcm'}).code=='invalid_args');
assert(m.push_set({...sub,endpoint:'http://fcm.googleapis.com/x'}).code=='invalid_args');
assert(m.push_set({...sub,p256dh:'short'}).code=='invalid_args');
assert(m.push_set({dev:c.device.id}).on===false);
assert(m.push_set(sub).on===true && cron[-1]===true);
assert(m.push_set({dev:c.device.id}).on===true);
assert(json(fs.readfile(base+'/remote/push.json'))[c.device.id].endpoint==sub.endpoint);
assert(index(fs.readfile(base+'/remote/devices.json'),'fcm.googleapis')<0, 'devices.json не трогаем');
{
    // Переходы: ядро, выходы (только после двух проверок подряд), обновление один раз.
    let ev=n.events({core:true},{core:false,down:null});
    assert(length(ev)==1 && ev[0].k=='core');
    assert(!length(n.events({},{core:true,down:['a'],down_ticks:1})));
    ev=n.events({down_sent:0},{core:true,down:['a','b'],down_ticks:2});
    assert(length(ev)==1 && ev[0].k=='down' && ev[0].n==2);
    assert(!length(n.events({down_sent:2},{core:true,down:['a','b'],down_ticks:3})));
    ev=n.events({down_sent:2},{core:true,down:[],down_ticks:0});
    assert(length(ev)==1 && ev[0].k=='up');
    ev=n.events({update_sent:''},{core:true,down:null,update:'core:2.7.7'});
    assert(length(ev)==1 && ev[0].k=='update');
    assert(!length(n.events({update_sent:'core:2.7.7'},{core:true,down:null,update:'core:2.7.7'})));
    // Целиком: ядро работает, выход лёг; через две проверки — одно событие, без имён выходов.
    const sent=[]; let gone=false; const keep={engine:p.engine,ctl:p.ctl,post:p.post};
    p.engine=act=>0;
    p.ctl=(cmd)=>({code:0,stdout:sprintf('%J',{outputs:{nl:{up:false},home:{up:true}}})});
    p.post=(url,body)=>{ push(sent,{url,body:json(body)}); return {status:200,body:sprintf('%J',{ok:true,gone})}; };
    const upd=()=>({core:{available:false},ui:{available:false}});
    assert(n.tick(p,{now:1000,update:upd}) && !length(sent));
    assert(n.tick(p,{now:1300,update:upd}) && length(sent)==1);
    assert(sent[0].url=='https://r.steerui.click/api/push' && sent[0].body.msg.k=='down' && sent[0].body.msg.n==1 && sent[0].body.msg.d==c.device.id);
    assert(sent[0].body.sub.endpoint==sub.endpoint && sent[0].body.sub.keys.auth==a16 && index(sprintf('%J',sent[0].body),'nl')<0);
    assert(n.tick(p,{now:1600,update:upd}) && length(sent)==1);
    // Служба push сказала «подписки нет» — подписка уходит.
    gone=true; p.ctl=()=>({code:0,stdout:sprintf('%J',{outputs:{nl:{up:true}}})});
    assert(n.tick(p,{now:1900,update:upd}) && sent[-1].body.msg.k=='up');
    assert(m.push_set({dev:c.device.id}).on===false);
    p.engine=keep.engine; p.ctl=keep.ctl; p.post=keep.post;
}
assert(m.push_set({...sub,off:true}).on===false && cron[-1]===false);

// Отмена и отзыв.
const p2=m.remote_pair();
assert(m.remote_cancel({id:p2.id}).ok && m.remote_cancel({id:p2.id}).code=='not_found');
assert(m.remote_revoke({id:c.device.id}).ok);
d=devices(); assert(!length(d.devices) && !length(d.pairings));
assert(m.remote_revoke({id:c.device.id}).code=='not_found');
assert(m.remote_set({enabled:false}).ok && svc[-1]=='stop');

// Помощник: сессия rpcd роли с группами из acl.d, проверка прав на каждый вызов.
const acl=getenv('REPO')+'/root/usr/share/rpcd/acl.d', granted={}, calls=[];
let next=0, expireAll=false;
const conn={error:()=>null, call:(obj,fn,a)=>{
    push(calls,obj+'.'+fn);
    if (obj=='session' && fn=='create') { const sid='s'+(++next); granted[sid]={}; return {ubus_rpc_session:sid}; }
    if (obj=='session' && fn=='grant') { if (a.scope=='ubus') for (let o in a.objects) granted[a.ubus_rpc_session][o[0]+'.'+o[1]]=true; return {}; }
    if (obj=='session' && fn=='destroy') { delete granted[a.ubus_rpc_session]; return {}; }
    if (obj=='session' && fn=='access') {
        if (expireAll || !granted[a.ubus_rpc_session]) return null;
        return {access:!!granted[a.ubus_rpc_session][a.object+'.'+a.function]};
    }
    if (obj=='steer-ui' && fn=='state') return {ok:true,spec:{outputs:{x:{kind:'xsteer',label:'NL',password:'NEVER',server:'NEVER'}},dns:{mode:'realip',upstreams:['NEVER']}},source:'NEVER'};
    if (obj=='steer-ui') return {ok:true,sid:a.ubus_rpc_session,...(a.dev ? {dev:a.dev} : {})};
    return null;
}};
const jf=run+'/journal-exec.jsonl', x=dispatcher(conn,{acl,journal:jf});
const req=(o,f,a)=>({jsonrpc:'2.0',id:1,method:'call',params:['',o,f,a ?? {}]});
let r=x.call('d1','view',req('steer-ui','state'));
assert(r.result[0]===0 && index(sprintf('%J',r),'NEVER')<0 && r.result[1].spec.outputs.x.label=='NL' && r.result[1].spec.dns.mode=='realip');
assert(x.call('d1','view',req('steer-ui','dns_log')).result[0]===6);
// Подписку на уведомления устройство меняет только свою: dev подставляет помощник.
assert(x.call('d1','view',req('steer-ui','push_set',{dev:'other'})).result[1].dev=='d1');
assert(x.call('d1','view',req('steer-ui','apply')).result[0]===6);
assert(x.call('d1','view',req('steer-ui','node_settings')).result[0]===6);
assert(x.call('d1','full',req('steer-ui','remote_status')).result[0]===6);
assert(x.call('d1','full',req('file','read',{path:'/etc/shadow'})).result[0]===6);
assert(x.call('d1','full',req('session','login',{username:'root'})).result[0]===6);
assert(x.call('d1','root',req('steer-ui','state')).result[0]===6);
// Чужой sid в аргументах не принимается: вызов идёт под сессией роли.
r=x.call('d1','full',req('steer-ui','apply',{ubus_rpc_session:'stolen'}));
assert(r.result[0]===0 && r.result[1].sid==x.sessions.d1.sid && x.sessions.d1.role=='full');
assert(x.call('d1','full',req('steer-ui','state')).result[1].spec.outputs.x.password=='NEVER');
assert(x.call('d1','view',req('session','access',{scope:'ubus',object:'steer-ui',function:'apply'})).result[1].access===false);
assert(x.call('d1','full',req('session','access',{scope:'ubus',object:'steer-ui',function:'apply'})).result[1].access===true);
assert(x.call('d1','full',req('session','access',{scope:'ubus',object:'file',function:'read'})).result[0]===6);
// Истёкшая в rpcd сессия создаётся заново.
const old=x.sessions.d1.sid; delete granted[old];
assert(x.call('d1','full',req('steer-ui','live')).result[0]===0 && x.sessions.d1.sid!=old);
assert(x.call('d1','full',{method:'list'}).error.code==-32600);
// Сессия, созданная до обновления ACL, не знает новых методов: отказ проверяется на новой.
const stale=x.sessions.d1.sid; delete granted[stale]['steer-ui.push_set']; granted[stale]['steer-ui.state']=true;
assert(x.call('d1','full',req('steer-ui','push_set',{})).result[0]===0 && x.sessions.d1.sid!=stale);
// Построчный протокол демона.
assert(x.line('{"seq":7,"dev":"d2","role":"view","req":'+sprintf('%J',req('steer-ui','live'))+'}')=='7 '+sprintf('%J',{jsonrpc:'2.0',id:1,result:[0,{ok:true,sid:x.sessions.d2.sid}]})+'\n');
assert(x.line('nonsense')===null && x.line('{"op":"drop","dev":"d2"}')===null && !x.sessions.d2);
const rows=map(filter(split(fs.readfile(jf),'\n'),length),json);
assert(length(filter(rows,r=>r.m=='steer-ui.dns_log' && r.ok===false && r.dev=='d1'))==1 && index(fs.readfile(jf),'NEVER')<0);
assert(view_state({ok:true,spec:{subs:{a:'NEVER'}},token:'NEVER'}).spec.subs===null);
{
    const lv=view_filter('live',{ok:true,status:{outputs:{nl:{up:true,endpoint:'NEVER',exit_ip:'NEVER',geo_ip:'NEVER',exits:['NEVER'],geo:{ip:'NEVER'},awg:{live:true,endpoint:'NEVER'}}}}});
    assert(index(sprintf('%J',lv),'NEVER')<0 && lv.status.outputs.nl.up===true && lv.status.outputs.nl.awg.live===true);
    const wz=view_filter('warp_zm_status',{ok:true,config:{mtu:1280,targets:'NEVER'},scan:{at:1,items:[{endpoint:'NEVER',colo:'AMS'}]},tunnels:[{n:1,device:'suwarp1',endpoint:'NEVER',up:true}]});
    assert(index(sprintf('%J',wz),'NEVER')<0 && wz.tunnels[0].device=='suwarp1' && wz.tunnels[0].up===true && wz.scan.items[0].colo=='AMS' && wz.config.mtu==1280);
}
print('remote: ok\n');

// Кнопка «Я дома»: ссылка на мобильную панель по адресу роутера в LAN, мусор не проходит.
p.lanAddr=()=>'192.168.1.1';
assert(m.home_url().url==='http://192.168.1.1/mobile/');
for (let bad in [null,'','fe80::1','1.2.3','300.1.1.1','1.2.3.4/24','a.b.c.d'])
    { p.lanAddr=()=>bad; assert(m.home_url().ok && m.home_url().url===null, 'home_url: '+bad); }
// Метод доступен обеим ролям удалённого устройства, но управление удалённым доступом — нет.
for (let f in ['steer-remote-view','steer-remote-full','luci-app-steer']) {
    const acl=json(fs.readfile('root/usr/share/rpcd/acl.d/'+f+'.json'));
    assert(index(acl[f].read.ubus['steer-ui'],'home_url')>=0, f+': home_url');
}
