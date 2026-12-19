'use strict';
import * as fs from 'fs';
import {methods as m,p,base,save,spec} from './fixture.uc';
const exec=p.exec;
let version='2.7.2';
p.exec=args=>args[0]=='version' ? {code:0,text:sprintf('%J',{core:version})} :
    args[0]=='plugin' ? {code:0,text:sprintf('%J',{ok:true,plugins:[{id:'xsteer',version:'2.7.2'}]})} : exec(args);
p.firewall=()=>({code:0});
const url='https://panel.test:8443/sub/3b58fb4aa28b/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWXYZ';
let calls=[], reply, boots=0;
const body=o=>sprintf('%J',{version:1,title:'Стенд',status:'active',reason:'',expire:1767225600,
    traffic:{used:5,limit:50,reset:'month',reset_at:0},speed:{down_mbps:30,up_mbps:30},devices:{used:0,limit:3},
    install:{enrolled:false},nodes:[{name:'NL 1',country:'NL',city:'Амстердам',role:'exit',address:'192.0.2.1'}],
    min_client:{steer:'2.7.0'},update_hours:12,support:'https://t.me/ssplify',enroll:'xs2://2/NEVERinvite',...o});
p.subGet=(u,h)=>{ push(calls,{u,h}); return reply(u,h); };
p.xsInput=(cmd,data,pin,path)=>{
    assert(cmd=='bootstrap' && data=='xs2://2/NEVERinvite' && pin=='');
    boots++;
    const fp=fs.open(path,'wx',384); fp.write('PrivateKey=NEVER'+boots+'\n'); fp.close(); return 0;
};
function safe(v) { const t=sprintf('%J',v); assert(index(t,'NEVER')<0 && index(t,'AAAAAAAA')<0 && index(t,'192.0.2.1')<0,t); return v; }
save(spec,'{"version":2,"outputs":{"wg":{"kind":"awg"}}}');
reply=()=>({status:200,body:body({})});

for (let u in ['http://panel.test/sub/a/AAAAAAAAAAAAAAAAAAAA','https://panel.test/sub/a','https://panel.test/sub/a/b c',url+'\n',url+'?x=1','https://a@panel.test/sub/a/AAAAAAAAAAAAAAAAAAAA',true])
    assert(m.xsteer_sub_import({out:'s',url:u}).code=='invalid_args');
assert(m.xsteer_sub_import({out:'../x',url}).code=='invalid_args');
assert(!length(calls));

// Import: JSON with install id and client, bootstrap, link kept as <conf>.sub (0600).
const r=safe(m.xsteer_sub_import({out:'s',url}));
assert(r.ok && r.conf=='xsteer/s.conf' && r.title=='Стенд' && r.tail=='WXYZ' && boots==1, sprintf('%J',r));
const c=calls[0], inst=trim(fs.readfile(base+'/xsteer/steer-ui-install.id'));
assert(c.u==url+'?format=json' && match(inst,/^[0-9a-f]{32}$/));
assert(index(c.h,'X-Steer-Install: '+inst)>=0 && index(c.h,'Accept: application/json')>=0);
assert(length(filter(c.h,h=>match(h,/^X-Steer-Client: steer\/2\.7\.2 openwrt\//)))==1);
const sub=base+'/xsteer/s.conf.sub';
assert((fs.stat(sub).mode & 511)==384 && (fs.stat(base+'/xsteer/steer-ui-install.id').mode & 511)==384);
assert(json(fs.readfile(sub)).url==url && !json(fs.readfile(sub)).info.enroll);

// The import is a draft until applied: dropping it removes the link too.
assert(m.xsteer_cleanup({drafts:[r.draft]}).ok && !fs.stat(base+'/xsteer/s.conf') && !fs.stat(sub));

// Errors map to plain messages and never leak the link.
for (let pair in [[404,'not_found'],[429,'rate'],[503,'unavailable'],[0,'network'],[500,'network']]) {
    reply=()=>({status:pair[0],retry:30}); assert(safe(m.xsteer_sub_import({out:'s',url})).code==pair[1]);
}
reply=()=>({status:200,body:'<html>'}); assert(m.xsteer_sub_import({out:'s',url}).code=='format');
reply=()=>({status:0,unsupported:true}); assert(m.xsteer_sub_import({out:'s',url}).code=='downloader');
reply=()=>({status:200,body:body({status:'blocked',reason:'неоплата',enroll:null})});
const blocked=safe(m.xsteer_sub_import({out:'s',url})); assert(blocked.code=='status' && index(blocked.message,'неоплата')>0);
reply=()=>({status:200,body:body({enroll:null})}); assert(m.xsteer_sub_import({out:'s',url}).code=='devices');
reply=()=>({status:200,body:body({min_client:{steer:'2.8.0'}})}); assert(m.xsteer_sub_import({out:'s',url}).code=='outdated');
// Already enrolled from this router: ask for a re-enroll invitation once.
calls=[];
reply=u=>({status:200,body:body(index(u,'reenroll=1')>0 ? {install:{enrolled:true}} : {install:{enrolled:true},enroll:null})});
const again=safe(m.xsteer_sub_import({out:'s',url}));
assert(again.ok && length(calls)==2 && index(calls[1].u,'&reenroll=1')>0);

// Apply the imported output, then read status: cached, refreshed at most once a minute.
const apply=m.apply({rev:p.rev(),patch:[{op:'set',path:['outputs','s'],value:{kind:'xsteer',conf:again.conf,transport:'auto'}}]});
assert(apply.ok, sprintf('%J',apply));
calls=[];
reply=()=>({status:200,body:body({devices:{used:1,limit:3},install:{enrolled:true},enroll:null,services:[
    {id:'discord',name:'Discord',lists:[{id:'svc_itdoginfo_discord',kind:'domains',format:'srs',url:'https://x.test/NEVER.srs',sha256:'ab'},{id:'itdoginfo:discord'},{id:'bad id'}]},
    {id:'Bad',name:'x',lists:[]},{id:'tg',name:'',lists:'x'}]})});
let st=safe(m.xsteer_sub_status({out:'s'}));
assert(st.ok && st.profile && st.title=='Стенд' && st.tail=='WXYZ' && !length(calls) && st.nodes[0].country=='NL' && !('address' in st.nodes[0]));
st=safe(m.xsteer_sub_status({out:'s',refresh:true})); assert(!length(calls)); // < 60 s since import
const row=json(fs.readfile(base+'/xsteer/'+split(again.conf,'/')[1]+'.sub')); row.checked=1;
save(base+'/xsteer/'+split(again.conf,'/')[1]+'.sub',sprintf('%J',row));
// Замок apply занят: панель спрошена, но строка не переписывается — её может менять перерегистрация.
const held=p.lock(); st=safe(m.xsteer_sub_status({out:'s'})); held.close();
assert(length(calls)==1 && st.ok && json(fs.readfile(base+'/xsteer/'+split(again.conf,'/')[1]+'.sub')).checked==1); calls=[];
st=safe(m.xsteer_sub_status({out:'s'}));
assert(length(calls)==1 && st.devices.used==1 && st.support=='https://t.me/ssplify' && st.checked>1);
// Сервисы подписки: только id каталога, без адресов и сумм; неверные id отброшены.
assert(length(st.services)==2 && st.services[0].name=='Discord' && join(',',st.services[0].lists)=='svc_itdoginfo_discord,itdoginfo:discord' &&
    st.services[1].id=='tg' && st.services[1].name=='tg' && !length(st.services[1].lists), sprintf('%J',st.services));
// Название подписки в состоянии — из локального файла .sub, без запроса к панели.
calls=[]; const state=m.state(); assert(state.ok && state.xs_titles.s=='Стенд' && !length(calls) && !('wg' in state.xs_titles), sprintf('%J',state.xs_titles));
assert(m.xsteer_sub_status({out:'wg'}).code=='invalid_args' && m.xsteer_sub_status({out:'none'}).code=='invalid_args');

// Подписка с сервисами: правила её выхода спрашивают имена у xsteer-dns (DNS ноды), и заменить это нельзя.
let svc=[]; p.xdnsService=act=>{ push(svc,act); return 0; };
const list=base+'/xsteer/steer-ui-xdns.txt', rules=()=>json(fs.readfile(spec)).rules;
let ap=m.apply({rev:p.rev(),patch:[{op:'set',path:['outputs','wg2'],value:{kind:'awg'}},{op:'set',path:['rules'],value:[
    {name:'a',to:['l'],out:'s'},{name:'b',to:['l'],out:'wg',dns:{url:'udp://127.0.0.1:53541'}},{name:'c',to:['l'],out:'s',dns:{url:'https://dns.google/dns-query'}}]},
    {op:'set',path:['lists'],value:{l:{domains:['discord.com']}}}]});
assert(ap.ok, sprintf('%J',ap));
let rr=rules();
assert(rr[0].dns.url=='udp://127.0.0.1:53540' && rr[2].dns.url=='udp://127.0.0.1:53540' && length(keys(rr[2].dns))==1 && !('dns' in rr[1]), sprintf('%J',rr));
assert(match(fs.readfile(list),/^53540 \S+\/xsteer\/s[^ ]*\.conf [0-9]+-[0-9]+\n$/) && join(',',svc)=='reload', fs.readfile(list));
// Повторное применение без изменений не дёргает службу; правило ушло на другой выход — свой DNS снят.
svc=[]; ap=m.apply({rev:p.rev(),patch:[{op:'set',path:['rules',0,'name'],value:'a2'}]}); assert(ap.ok && !length(svc));
ap=m.apply({rev:p.rev(),patch:[{op:'set',path:['rules',0,'out'],value:'wg'},{op:'set',path:['rules',2,'out'],value:'wg'}]});
rr=rules(); assert(ap.ok && !('dns' in rr[0]) && !('dns' in rr[2]) && !fs.stat(list) && join(',',svc)=='stop', sprintf('%J',[ap,svc,fs.stat(list)]));

// Подписка без сервисов: DNS ноды не навязывается, но его можно выбрать в правиле — порт панель поправит.
{
    const sub=base+'/'+again.conf+'.sub', keep=fs.readfile(sub), row=json(keep); row.info.services=[];
    fs.writefile(sub,sprintf('%J',row)); svc=[];
    ap=m.apply({rev:p.rev(),patch:[{op:'set',path:['rules'],value:[
        {name:'a',to:['l'],out:'s'},{name:'b',to:['l'],out:'s',dns:{url:'udp://127.0.0.1:53549'}}]}]});
    rr=rules();
    assert(ap.ok && !('dns' in rr[0]) && rr[1].dns.url=='udp://127.0.0.1:53540' && match(fs.readfile(list),/^53540 /) && join(',',svc)=='reload', sprintf('%J',[ap,rr,svc]));
    ap=m.apply({rev:p.rev(),patch:[{op:'del',path:['rules',1,'dns']}]});
    assert(ap.ok && !('dns' in rules()[1]) && !fs.stat(list), sprintf('%J',ap));
    fs.writefile(sub,keep);
}
// Re-enroll replaces the profile under apply and is limited to once per 10 minutes.
reply=u=>({status:200,body:body({install:{enrolled:true}})});
const before=fs.readfile(base+'/'+again.conf);
const re=m.xsteer_sub_reenroll({out:'s',rev:p.rev()});
assert(re.ok, sprintf('%J',re));
assert(fs.readfile(base+'/'+again.conf)!=before && index(fs.readfile(base+'/'+again.conf),'PrivateKey=NEVER')==0);
assert(m.xsteer_sub_reenroll({out:'s',rev:p.rev()}).code=='rate');
print('RPC xsteer subscription: link check, install id, import/cleanup, errors, re-enroll on import, status cache, forced xdns, re-enroll: OK\n');
