'use strict';
import * as fs from 'fs';
import {methods as m,p,base,save,spec} from './fixture.uc';
import {vless,hy2,update_field,check_stream,check_hy2} from 'steer_ui.node_options';
p.firewall=()=>({code:0});
const tunnel=(protocol,subscription)=>({kind:'tunnel',protocol,subscription});
const outputs={eu:tunnel('vless','sub/v'),hy:tunnel('hysteria2','sub/h'),other:tunnel('socks','sub/h'),
    sym:tunnel('hysteria2','sub/sym'),wrong:tunnel('vless','../private')};
save(spec,sprintf('%J',{version:2,outputs})); fs.mkdir(base+'/sub');
const vfile=base+'/sub/v', hfile=base+'/sub/h';
fs.symlink(spec,base+'/sub/sym');
const vl='[{"outbounds":[{"protocol":"freedom"},{"protocol":"vless","settings":{"address":"private","id":"secret","port":443},"streamSettings":{"network":"xhttp","security":"tls","xhttpSettings":{"mode":"packet-up","headers":{"Authorization":"secret","X-Test":"one"},"xmux":{"future":123456789012345678901.2300,"maxConcurrency":3}}}},{"protocol":"vless","settings":{"vnext":[{"address":"example.org","port":443,"users":[{"packetEncoding":"xudp","id":"secret"}]}]},"streamSettings":{"network":"grpc"}}]}]';
const h='other://line\r\nhy2://secret@example.org:443/?mport=400-500&hop-interval=1m&maxConnReceiveWindow=16MiB&vendor=abc%2Fdef+g#One\r\nhysteria2://secret@b.test/?lazy=true#Two\n';
save(vfile,vl); save(hfile,h);
const read=out=>m.node_settings({out});
assert(read('missing').code=='invalid_args');
for (let out in ['wrong','other','sym']) assert(read(out).editable===false);
let v=read('eu'), hy=read('hy');
assert(v.editable && v.profiles[1].packetEncoding=='xudp' && length(v.profiles)==2 && v.profiles[0].streamSettings.xhttpSettings.headers['X-Test']=='one',v);
assert(hy.editable && hy.profiles[0].ports=='400-500' && hy.profiles[0].hopInterval===60 && hy.profiles[0].maxConnReceiveWindow===16777216 && hy.profiles[1].lazy===true,hy);
for (let obj in [v,hy]) assert(!match(sprintf('%J',obj),/secret|private|future|vendor/));
const set=(path,value)=>({op:'set',path,value}), del=path=>({op:'del',path});
const file=(src,patch)=>({path:src.path,rev:src.rev,patch});
const apply=files=>m.apply({rev:p.rev(),patch:[],files});
const x=[0,'streamSettings','xhttpSettings'], mux=[...x,'xmux'];
const down={network:'xhttp',address:'example.org',port:443,security:'tls',xhttpSettings:{xmux:{maxConnections:2},path:'/down'}};
const ech=b64enc(chr(0,6,254,13,0,2,1,1));
const key=b64enc('0123456789abcdef0123456789abcdef');
const vp=[set([...mux,'maxConcurrency'],4),set([...x,'headers','X-Test'],'new'),set([...x,'downloadSettings'],down),
    set([...x,'xPaddingBytes'],'100-1000'),set([...x,'scMinPostsIntervalMs'],30),set([0,'packetEncoding'],'xudp'),
    set([0,'streamSettings','tlsSettings','echConfigList'],ech),del([1,'packetEncoding']),
    set([1,'streamSettings','grpcSettings'],{multiMode:true,authority:'example.org',user_agent:'ua',serviceName:'test'}),
    set([1,'streamSettings','security'],'reality'),set([1,'streamSettings','realitySettings'],{shortId:'abcd',publicKey:key})];
const pin='abcdabcdabcdabcdabcdabcdabcdabcdabcdabcdabcdabcdabcdabcdabcdabcd';
const fields={ports:'443,600-800',hopInterval:300,initConnReceiveWindow:16384,maxConnReceiveWindow:20000,
    initStreamReceiveWindow:16384,maxStreamReceiveWindow:19999,maxIdleTimeout:30,keepAlivePeriod:10,fastOpen:true,
    lazy:false,disablePathMTUDiscovery:true,congestion:'reno',obfs:'gecko','obfs-password':'secret&+ x',pinSHA256:[pin,pin]};
const hp=map(keys(fields),k=>set([0,k],fields[k]));
const files=[file(v,vp),file(hy,hp)];
save(base+'/reject-apply','1'); let r=apply(files); assert(r.code=='apply',r); fs.unlink(base+'/reject-apply');
assert(fs.readfile(vfile)===vl && fs.readfile(hfile)===h);
r=apply(files); assert(r.ok,r);
assert(apply(files).code=='conflict');
const body=fs.readfile(vfile), result=json(body)[0].outbounds;
assert(index(body,'123456789012345678901.2300')>=0 && result[1].settings.id=='secret' && result[0].protocol=='freedom');
assert(result[1].settings.packetEncoding=='xudp' && result[1].streamSettings.xhttpSettings.headers.Authorization=='secret');
assert(!('packetEncoding' in result[2].settings.vnext[0].users[0]) && result[2].streamSettings.grpcSettings.multiMode);
const link=fs.readfile(hfile);
assert(index(link,'vendor=abc%2Fdef+g')>=0 && index(link,'mport=')<0 && index(link,'secret%26%2B%20x')>=0 &&
    index(link,'#One\r\nhysteria2://secret@b.test/?lazy=true#Two\n')>=0,link);
v=read('eu'); hy=read('hy');
assert(v.profiles[0].streamSettings.xhttpSettings.downloadSettings.port===443 && v.profiles[1].streamSettings.realitySettings.shortId=='abcd',v);
assert(hy.profiles[0].pinSHA256[1]==pin && hy.profiles[0].lazy===false && index(sprintf('%J',hy),'secret')<0,hy);
for (let op in [set([...mux,'maxConnections'],1),set([...x,'mode'],'stream-one'),set([0,'settings'],{}),del([0,'unknown']),set([-1,'packetEncoding'],'xudp')])
    assert(apply([file(v,[op])]).code=='patch',op);
for (let op in [set([0,'initConnReceiveWindow'],40000),del([0,'obfs-password']),set([0,'ports'],'10-1')])
    assert(apply([file(hy,[op])]).code=='patch',op);
assert(apply([{...file(hy,hp),text:'raw'}]).code=='file');
assert(apply([{path:'lists/f',rev:hy.rev,patch:hp}]).code=='file');
assert(fs.readfile(vfile)===body && fs.readfile(hfile)===link);
const uri='vless://secret@a.example:443?security=tls&type=xhttp&mode=packet-up&x_padding_bytes=20-30&extra=%7B%22future%22%3A123456789012345678901.2300%7D&vendor=%2B#Lab\n'+
    'vless://secret@b.example:443?type=grpc&security=reality&pbk='+key+'&authority=old#Second\n';
save(vfile,uri);
const u=read('eu');
assert(u.editable && u.profiles[0].streamSettings.xhttpSettings.xPaddingBytes=='20-30' && u.profiles[1].streamSettings.grpcSettings.authority=='old',u);
const uriPatch=[set([...mux,'maxConnections'],2),set([...x,'xPaddingBytes'],500),set([...x,'downloadSettings'],down),
    set([0,'packetEncoding'],'xudp'),set([1,'streamSettings','grpcSettings','multiMode'],true),
    set([1,'streamSettings','grpcSettings','authority'],'g.example'),set([1,'streamSettings','realitySettings','shortId'],'0012')];
const saved=apply([file(u,uriPatch)]); assert(saved.ok,saved);
const parsed=read('eu'), updated=fs.readfile(vfile);
assert(parsed.profiles[0].streamSettings.xhttpSettings.xmux.maxConnections===2 && parsed.profiles[0].streamSettings.xhttpSettings.xPaddingBytes===500,parsed);
assert(parsed.profiles[1].streamSettings.grpcSettings.multiMode && parsed.profiles[1].streamSettings.realitySettings.shortId==='0012');
assert(index(updated,'vendor=%2B')>=0 && index(updated,'123456789012345678901.2300')>=0 && index(updated,'x_padding_bytes=')<0 && index(updated,'#Second\n')>=0);
assert(apply([file(parsed,[set([1,'streamSettings','grpcSettings','user_agent'],'not-in-uri')])]).code=='patch');
save(hfile,'hy2://secret@[::1]:4000-5000/?obfs=salamander&obfs-password=pass#One\n');
const hopped=read('hy');
assert(hopped.profiles[0].ports=='4000-5000' && apply([file(hopped,[set([0,'ports'],'5000,6000')])]).ok);
assert(index(fs.readfile(hfile),'@[::1]:4000/?')>=0 && read('hy').profiles[0].ports=='5000,6000');
save(hfile,link);
const ctl=p.ctl; p.ctl=(cmd,args,input)=>{
    if (cmd=='check') save(hfile,'externally changed');
    return ctl(cmd,args,input);
};
assert(apply([file(hy,hp)]).code=='conflict' && fs.readfile(hfile)=='externally changed'); p.ctl=ctl;
save(hfile,h); save(base+'/has-sub-fetch','1'); save(base+'/body',h);
assert(apply([{path:'sub/h',url:'https://example.org/token'}]).ok && read('hy').editable===false);
assert(apply([file({path:'sub/h',rev:p.sha(hfile)},hp)]).code=='file');
save(vfile,'proxies:\n - {type: vless, name: EU}'); assert(!read('eu').editable);
// Bounds and combinations are checked in ucode, independent of ctl check.
function reject(shape,op) {
    const data={}; let refused=false;
    try {
        update_field(data,shape,op);
        if (shape===hy2) check_hy2(data); else check_stream(data.streamSettings,false);
    } catch (e) { refused=e.message=='patch'; }
    assert(refused,op);
}
for (let bad in [{maxConnections:1,maxConcurrency:'0-2'},{maxConcurrency:-1},{maxConnections:'20-10'},
    {cMaxReuseTimes:'1-2147483648'},{hKeepAlivePeriod:'10-30'},{hMaxRequestTimes:true},{hMaxReusableSecs:1.5}])
    reject(vless,set(mux,bad));
for (let bad in [{xPaddingBytes:65536},{scMinPostsIntervalMs:'3s'},{headers:{Host:'example.org'}},{headers:{A:'x\r\ny'}},
    {headers:{A:'1',a:'2'}},{headers:{'Bad Name':'1'}},{downloadSettings:{...down,port:65536}},
    {downloadSettings:{...down,xhttpSettings:{downloadSettings:down}}}]) reject(vless,set(x,bad));
for (let bad in [{grpcSettings:{multiMode:0}},{grpcSettings:{user_agent:'\n'}},{grpcSettings:{authority:'x y'}},
    {tlsSettings:{echConfigList:'bad'}},{realitySettings:{shortId:'123'}},{realitySettings:{password:'bad'}}])
    reject(vless,set([0,'streamSettings'],bad));
const invalid={ports:'1,2,3,4,5,6,7,8,9',hopInterval:4,maxHopInterval:3601,maxStreamReceiveWindow:16383,
    initConnReceiveWindow:67108865,maxIdleTimeout:121,keepAlivePeriod:1,lazy:1,disablePathMTUDiscovery:'yes',
    fastOpen:'true',obfs:'bad','obfs-password':'123',congestion:'fast',pinSHA256:[pin,pin,pin,pin,pin]};
for (let k in keys(invalid)) reject(hy2,set([0,k],invalid[k]));
reject(hy2,set([0,'pinSHA256'],['not a fingerprint']));
print('RPC node_settings and apply: VLESS Xray JSON, HY2 URI, bounds, redaction, conflicts and rollback: OK\n');
