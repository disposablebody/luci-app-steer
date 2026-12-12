'use strict';
// Editable fields of a subscription node, not of the tunnel that references it.
// Leaf predicates validate new values. The object shape also bounds reads and patch paths.
function integer(lo,hi) { return v=>type(v)=='int' && v>=lo && v<=hi; }
function string_value(maxlen) {
    return v=>type(v)=='string' && length(v)<=maxlen && index(v,chr(0))<0 && !match(v,/[[:cntrl:]]/);
}
function choice(list) { return v=>type(v)=='string' && index(list,v)>=0; }
const bool_value=v=>type(v)=='bool';
const host=v=>string_value(127)(v) && !match(v,/[[:space:]]/);
function range(lo,hi) {
    return v=>{
        if (type(v)=='int') return v>=lo && v<=hi;
        if (!string_value(31)(v) || !match(v,/^[0-9]{1,10}(-[0-9]{1,10})?$/)) return false;
        const ends=split(v,'-'), a=int(ends[0],10), b=int(ends[-1],10);
        return a>=lo && a<=b && b<=hi;
    };
}
function bytes(s) {
    if (!string_value(4095)(s) || !match(s,/^[a-zA-Z0-9_+\/-]+={0,2}$/) || length(s)%4==1) return null;
    s=replace(replace(s,/-/g,'+'),/_/g,'/');
    while (length(s)%4) s+='=';
    return b64dec(s);
}
function ech(s) {
    const raw=bytes(s), n=length(raw);
    function word(i) { return ord(raw,i)*256+ord(raw,i+1); }
    if (length(s)>1399 || n<8 || word(0)+2!=n) return false;
    let found=false, pos=2;
    while (pos+4<=n) {
        if (word(pos)==0xfe0d) found=true;
        pos+=4+word(pos+2);
    }
    return found && pos==n;
}
const limit=range(0,2147483647);
const xmux={maxConcurrency:limit,maxConnections:limit,cMaxReuseTimes:limit,hMaxRequestTimes:limit,
    hMaxReusableSecs:limit,hKeepAlivePeriod:integer(-2147483647,2147483647)};
const headers={}; // Dynamic field names, checked as a group after patching.
const common={serverName:host,fingerprint:string_value(15)};
const security={security:choice(['none','tls','reality']),tlsSettings:{...common,echConfigList:ech},
    realitySettings:{...common,publicKey:v=>length(bytes(v))==32,password:v=>length(bytes(v))==32,
        shortId:v=>string_value(16)(v) && length(v)%2==0 && !match(v,/[^a-fA-F0-9]/),
        mldsa65Verify:v=>length(bytes(v))==1952,pqv:v=>length(bytes(v))==1952}};
function xhttp(download) {
    const options={xmux,headers,scMinPostsIntervalMs:limit,xPaddingBytes:range(0,65535)};
    if (download) options.downloadSettings=download;
    return {path:string_value(127),host,mode:choice(['','auto','packet-up','stream-up','stream-one']),...options,extra:options};
}
const downNet=choice(['xhttp','splithttp']), downHttp=xhttp(null);
const download={address:v=>host(v) && !!length(v),port:integer(1,65535),network:downNet,method:downNet,
    ...security,xhttpSettings:downHttp,splithttpSettings:downHttp};
const http=xhttp(download), net=choice(['tcp','raw','grpc','xhttp','splithttp','ws','websocket','httpupgrade']);
export const vless={packetEncoding:choice(['xudp','']),streamSettings:{network:net,method:net,...security,
    xhttpSettings:http,splithttpSettings:http,grpcSettings:{serviceName:string_value(63),authority:host,
        multiMode:bool_value,user_agent:string_value(191)}}};

const window=integer(16384,67108864);
function ports(v) {
    if (!string_value(95)(v)) return false;
    const items=split(v,',');
    return length(items)<=8 && !length(filter(items,item=>!range(1,65535)(item)));
}
function pins(v) {
    if (type(v)!='array' || !length(v) || length(v)>4) return false;
    for (let s in v) if (!string_value(95)(s) || !match(s,/^[0-9A-Fa-f]{2}([:-]?[0-9A-Fa-f]{2}){31}$/)) return false;
    return true;
}
export const hy2={ports,hopInterval:range(5,3600),maxHopInterval:integer(5,3600),
    initStreamReceiveWindow:window,maxStreamReceiveWindow:window,initConnReceiveWindow:window,maxConnReceiveWindow:window,
    maxIdleTimeout:integer(4,120),keepAlivePeriod:integer(2,60),fastOpen:bool_value,lazy:bool_value,
    disablePathMTUDiscovery:bool_value,disableGSO:bool_value,congestion:choice(['bbr','reno']),
    obfs:choice(['plain','salamander','gecko']),'obfs-password':v=>string_value(128)(v) && length(v)>=4,
    minPacketSize:integer(1,2048),maxPacketSize:integer(1,2048),pinSHA256:pins};

function field(shape,k) {
    if (type(k)!='string' || type(shape)!='object') return null;
    if (shape===headers) return string_value(191);
    return shape[k];
}
export function project(data,shape) {
    const result={};
    if (type(data)!='object') return result;
    for (let k in keys(data)) {
        const rule=field(shape,k), v=data[k];
        if (!rule || k=='obfs-password') continue;
        if (shape===headers && match(k,/^(authorization|proxy-authorization|cookie|set-cookie|x-api-key)$/i)) continue;
        if (type(rule)=='object') result[k]=project(v,rule);
        else if (rule(v)) result[k]=v;
    }
    return result;
};
// Merge objects so setting one known field cannot erase an unrecognized sibling.
function merge(data,k,rule,v) {
    if (type(rule)=='function') {
        if (!rule(v)) die('patch');
        data[k]=v;
    } else {
        if (type(rule)!='object' || type(v)!='object') die('patch');
        if (!(k in data)) data[k]={};
        if (type(data[k])!='object') die('patch');
        for (let name in keys(v)) merge(data[k],name,field(rule,name),v[name]);
    }
}
export function update_field(data,shape,op) {
    const path=op.path;
    if (length(path)<2 || length(path)>16 || index(['set','del'],op.op)<0) die('patch');
    for (let k in slice(path,1,-1)) {
        shape=field(shape,k);
        if (type(shape)!='object') die('patch');
        if (!(k in data) && op.op=='set') data[k]={};
        data=data[k];
        if (type(data)!='object') die('patch');
    }
    const k=path[-1], rule=field(shape,k);
    if (!rule) die('patch');
    if (op.op=='del') {
        if (!(k in data)) die('patch');
        delete data[k];
    } else merge(data,k,rule,op.value);
};
function check_headers(h,noGRPCHeader) {
    const seen={}, forbidden=['connection','content-length','host','keep-alive','proxy-connection','te','transfer-encoding','upgrade'];
    let total=noGRPCHeader===true ? length('#xhttp-no-grpc1\n') : 0;
    if (type(h)!='object') die('patch');
    for (let k in keys(h)) {
        const key=lc(k);
        if (!length(k) || index(k,chr(0))>=0 || match(k,/[^A-Za-z0-9!#$%&'*+.^_`|~-]/) ||
            key in seen || index(forbidden,key)>=0 || !string_value(191)(h[k])) die('patch');
        seen[key]=true;
        total+=length(k)+length(h[k])+2;
    }
    if (total>191) die('patch');
}
function positive(v) { return v!=null && int(split(''+v,'-')[-1],10)>0; }
export function check_stream(s,nested) {
    if (!s) return;
    if (s.security=='reality' && !s.realitySettings?.password && !s.realitySettings?.publicKey) die('patch');
    for (let k in ['xhttpSettings','splithttpSettings']) {
        const x=s[k]; if (!x) continue;
        const opts=x.extra ?? x, m=opts.xmux, d=opts.downloadSettings;
        if (m && positive(m.maxConcurrency) && positive(m.maxConnections)) die('patch');
        if ('headers' in opts) check_headers(opts.headers,opts.noGRPCHeader);
        if (d) {
            if (nested || x.mode=='stream-one' || !download.address(d.address) || !download.port(d.port) ||
                !downNet(d.method ?? d.network)) die('patch');
            check_stream(d,true);
        }
    }
};
export function check_hy2(h) {
    for (let pair in [['initConnReceiveWindow','maxConnReceiveWindow'],['initStreamReceiveWindow','maxStreamReceiveWindow']])
        if (h[pair[1]] && h[pair[0]]>h[pair[1]]) die('patch');
    if (h.maxHopInterval && (index(''+h.hopInterval,'-')>=0 || int(h.hopInterval ?? 30)>h.maxHopInterval)) die('patch');
    if (h.obfs=='gecko' && (h.minPacketSize ?? 512)>(h.maxPacketSize ?? 1200)) die('patch');
    if (h.obfs && h.obfs!='plain' && !hy2['obfs-password'](h['obfs-password'])) die('patch');
};
