'use strict';
import {decode,fail,local_text,MiB,safe_rel} from 'steer_ui.platform';
import {sub_store} from 'steer_ui.subs';
import {source} from 'steer_ui.read';
import {vless,hy2,project,update_field,check_stream,check_hy2} from 'steer_ui.node_options';

// Each binding points at the original outbound. Only the settings actually used by
// Xray's flat or legacy user representation are exposed, never the ID or address.
function xray(data) {
    const rows=[];
    for (let cfg in (type(data)=='array' ? data : [data])) {
        if (type(cfg?.outbounds)!='array') continue;
        for (let out in cfg.outbounds) {
            if (out?.protocol!=='vless') continue;
            const user=out.settings?.vnext?.[0]?.users?.[0] ?? out.settings;
            const profile={};
            if (type(user)=='object' && 'packetEncoding' in user) profile.packetEncoding=user.packetEncoding;
            if ('streamSettings' in out) profile.streamSettings=out.streamSettings;
            push(rows,{out,user,profile});
        }
    }
    return rows;
}
function patch_json(raw,ops,treeOf) {
    // Use the spec's numeric-token preservation even for arrays of Xray configs.
    const tree=treeOf('{"root":'+raw+'}',ops), rows=xray(tree.data.root), changed={};
    if (!length(rows)) die('file');
    for (let op in ops) {
        const i=op.path[0], row=rows[i];
        if (!row) die('patch');
        update_field(row.profile,vless,op);
        if (op.path[1]=='packetEncoding') {
            if (type(row.user)!='object') die('patch');
            if (op.op=='del') delete row.user.packetEncoding;
            else row.user.packetEncoding=row.profile.packetEncoding;
        } else if ('streamSettings' in row.profile) row.out.streamSettings=row.profile.streamSettings;
        else delete row.out.streamSettings;
        changed[i]=row;
    }
    for (let row in values(changed)) check_stream(decode(tree.encode(row.profile)).streamSettings,false);
    return tree.encode(tree.data.root);
}

const aliases={mport:'ports','hop-interval':'hopInterval',hop_interval:'hopInterval',minhopinterval:'hopInterval',
    hop_interval_max:'maxHopInterval','fast-open':'fastOpen',obfs_password:'obfs-password',
    disable_path_mtu_discovery:'disablePathMTUDiscovery','disable-mtu-discovery':'disablePathMTUDiscovery',
    stream_receive_window:'maxStreamReceiveWindow',connection_receive_window:'maxConnReceiveWindow',
    initconnectionreceivewindow:'initConnReceiveWindow',maxconnectionreceivewindow:'maxConnReceiveWindow',
    idle_timeout:'maxIdleTimeout',keep_alive_period:'keepAlivePeriod'};
for (let key in keys(hy2)) aliases[lc(key)]=key;
function unescape_query(v,plus) {
    return replace(plus ? replace(v,/\+/g,' ') : v,/%[0-9a-fA-F]{2}/g,s=>chr(hex(substr(s,1))));
}
function escape_query(v) {
    return replace(v,/[^a-zA-Z0-9._~-]/g,s=>sprintf('%%%02X',ord(s)));
}
function parse_value(k,v) {
    if (k=='pinSHA256') return map(split(v,','),s=>trim(s));
    if (index(['ports','obfs','obfs-password','congestion'],k)>=0) return v;
    if (index(['fastOpen','lazy','disablePathMTUDiscovery','disableGSO'],k)>=0)
        return index(['1','true','yes'],lc(v))>=0;
    const m=match(v,/^([0-9]{1,10}) *(ms|s|m|h|KiB|MiB|KB|MB|B)?$/);
    if (!m) return v;
    const n=int(m[1],10), unit=m[2];
    if (unit=='ms') return n%1000 ? v : int(n/1000);
    return n*({m:60,h:3600,KiB:1024,MiB:1048576,KB:1000,MB:1000000}[unit] ?? 1);
}
function query_value(k,v) {
    if (k=='pinSHA256') return join(',',v);
    if (type(v)=='bool') return v ? '1' : '0';
    return ''+v;
}
// A VLESS URI uses the same profile paths as Xray, with XHTTP extensions in
// the percent-encoded JSON value of "extra". Other parameters stay byte-for-byte.
const vlKeys={serverName:'sni',fingerprint:'fp',publicKey:'pbk',shortId:'sid',mldsa65Verify:'pqv',
    echConfigList:'ech',serviceName:'serviceName',authority:'authority',multiMode:'mode',
    host:'host',path:'path',mode:'mode',network:'type',security:'security',packetEncoding:'packetEncoding'};
const extensions=['xmux','xPaddingBytes','scMinPostsIntervalMs','headers','downloadSettings'];
function vl_profile(row,treeOf,ops) {
    const q=row.query, network=q.type ?? 'tcp', security=q.security ?? 'none', stream={network,security};
    row.profile={streamSettings:stream};
    if ('packetEncoding' in q) row.profile.packetEncoding=q.packetEncoding;
    function section(name,fields) {
        const obj=stream[name]={};
        for (let k in fields) if (vlKeys[k] in q) obj[k]=q[vlKeys[k]];
        return obj;
    }
    if (security=='tls') section('tlsSettings',['serverName','fingerprint','echConfigList']);
    if (security=='reality') section('realitySettings',['serverName','fingerprint','publicKey','shortId','mldsa65Verify']);
    if (network=='grpc') {
        const grpc=section('grpcSettings',['serviceName','authority']);
        if ('mode' in q) grpc.multiMode=q.mode=='multi';
    }
    if (network=='xhttp' || network=='splithttp') {
        const x=section('xhttpSettings',['path','host','mode']);
        if ('x_padding_bytes' in q) x.xPaddingBytes=q.x_padding_bytes;
        const raw=q.extra || '{}', extra=decode(raw);
        if (type(extra)!='object') { row.invalid=true; return; }
        row.extra=treeOf ? treeOf(raw,ops) : {data:extra};
        for (let k in extensions) if (k in row.extra.data) x[k]=row.extra.data[k];
    }
}
function vl_change(row,op) {
    const path=op.path, stream=row.profile.streamSettings, group=path[2], k=path[3];
    if (row.invalid) die('patch');
    let field;
    if (path[1]=='packetEncoding') field='packetEncoding';
    else if (path[1]=='streamSettings' && type(stream[group])=='object' && k) {
        if (group=='xhttpSettings' && index(extensions,k)>=0) field='extra';
        else field=vlKeys[k];
    }
    // Transport, security and gRPC user_agent cannot be changed through this URI projection.
    if (!field) die('patch');
    update_field(row.profile,vless,op);
    row.changed[field]=true;
    if (field=='extra') {
        const x=stream.xhttpSettings;
        if (k in x) row.extra.data[k]=x[k]; else delete row.extra.data[k];
        if (k=='xPaddingBytes') { row.changed.x_padding_bytes=true; delete row.query.x_padding_bytes; }
    } else {
        const value=k ? stream[group][k] : row.profile.packetEncoding;
        if (value==null) delete row.query[field];
        else row.query[field]=k=='multiMode' ? (value ? 'multi' : 'gun') : value;
    }
}
function finish_vless(row) {
    const s=row.profile.streamSettings;
    if (row.changed.extra) {
        if (length(keys(row.extra.data))) row.query.extra=trim(row.extra.encode(row.extra.data));
        else delete row.query.extra;
    }
    check_stream(row.extra ? decode(row.extra.encode(s)) : s,false);
}
// Preserve raw userinfo, fragment, other protocols and all unedited query tokens.
function links(lines,vl,treeOf,ops) {
    const rows=[], edits={};
    for (let op in (ops ?? [])) {
        const i=op.path[0];
        edits[i] ??= []; push(edits[i],op);
    }
    for (let i=0;i<length(lines);i++) {
        const m=match(lines[i],/^([ \t]*(hy2|hysteria2|vless):\/\/[^?#\r\n]+)(\?([^#\r\n]*))?((#.*)?\r?)$/i);
        if (!m || (lc(m[2])=='vless')!==vl) continue;
        const changes=edits[length(rows)];
        if (ops && !changes) { push(rows,null); continue; }
        const row={line:i,base:m[1],suffix:m[5] ?? '',tokens:[],profile:{},query:{},changed:{}};
        if (!vl) {
            const ports=match(m[1],/:([0-9]+[-,][0-9,-]+)\/?$/);
            if (ports) row.profile.ports=row.authorityPorts=ports[1];
        }
        if (m[4]) for (let token in split(m[4],'&')) {
            const eq=index(token,'='), key=eq<0 ? token : substr(token,0,eq), k=vl ? key : aliases[lc(unescape_query(key,true))];
            push(row.tokens,{token,k});
            if (!k || eq<0) continue;
            const value=unescape_query(substr(token,eq+1),!vl || k=='extra');
            if (vl) row.query[k]=value;
            else row.profile[k]=parse_value(k,value);
        }
        if (vl) vl_profile(row,treeOf,changes);
        push(rows,row);
    }
    return rows;
}
function patch_links(lines,rows,ops,vl) {
    if (!length(rows)) die('file');
    for (let op in ops) {
        const row=rows[op.path[0]];
        if (!row) die('patch');
        if (vl) { vl_change(row,op); continue; }
        update_field(row.profile,hy2,op);
        row.changed[op.path[1]]=true;
    }
    for (let row in rows) {
        if (!row || !length(keys(row.changed))) continue;
        if (vl) finish_vless(row);
        else {
            check_hy2(row.profile);
            if (row.changed.ports && row.authorityPorts)
                row.base=replace(row.base,/[,-][0-9,-]+(\/?)$/,'$1');
        }
        const data=vl ? row.query : row.profile;
        const tokens=[];
        for (let t in row.tokens) if (!t.k || !(t.k in row.changed)) push(tokens,t.token);
        for (let k in keys(row.changed)) if (k in data)
            push(tokens,k+'='+escape_query(query_value(k,data[k])));
        lines[row.line]=row.base+(length(tokens) ? '?'+join('&',tokens) : '')+row.suffix;
    }
    return join('\n',lines);
}

function supported(out) {
    return out?.kind=='tunnel' && index(['vless','hysteria2'],out.protocol)>=0 &&
        safe_rel(out.subscription) && index(out.subscription,'sub/')===0;
}
export function node_settings(p,a) {
    const s=source(p);
    if (!s.spec) return fail('no_source',s.spec_error);
    const out=s.spec.outputs?.[a?.out], no={ok:true,editable:false};
    if (type(a?.out)!='string' || out?.kind!='tunnel') return fail('invalid_args','Нужно имя туннельного выхода.');
    if (!supported(out)) return no;
    const path=out.subscription, dst=p.target(path);
    try {
        if (!dst || path in sub_store(p)) return no;
        const rev=p.sha(dst), raw=local_text(dst);
        if (!rev || !raw || index(raw,chr(0))>=0) return no;
        const vl=out.protocol=='vless', jsonFile=vl && match(raw,/^[[:space:]]*[\[{]/);
        const rows=jsonFile ? xray(decode(raw)) : links(split(raw,'\n'),vl);
        if (!length(rows)) return no;
        if (p.rev()!==s.rev || p.sha(dst)!==rev) return fail('conflict','Подписка или спека изменилась.');
        return {ok:true,editable:true,path,rev,format:jsonFile ? 'xray' : 'uri',profiles:map(rows,r=>project(r.profile,vl ? vless : hy2))};
    } catch (_) { return fail('file','Не удалось прочитать параметры узлов.'); }
};
export function patch_nodes(p,spec,refs,db,f,treeOf) {
    const ops=f.patch, path=f.path;
    if (!(path in refs) || path in db) die('file');
    if (type(ops)!='array' || !length(ops) || length(ops)>4096) die('patch');
    for (let op in ops) if (type(op?.path)!='array' || type(op.path[0])!='int' || op.path[0]<0 ||
        type(op.path[1])!='string' || (!(op.path[1] in vless) && !(op.path[1] in hy2))) die('patch');
    const dst=p.target(path), raw=dst ? local_text(dst) : null;
    if (!raw || index(raw,chr(0))>=0) die('file');
    if (type(f.rev)!='string' || f.rev!==p.sha(dst)) die('conflict');
    const outputs=map(refs[path],name=>spec.outputs[name]);
    const jsonFile=match(raw,/^[[:space:]]*[\[{]/), vl=!!jsonFile || ops[0].path[1] in vless;
    if (!length(filter(outputs,o=>supported(o) && o.protocol==(vl ? 'vless' : 'hysteria2')))) die('file');
    let body;
    if (jsonFile) {
        if (!decode(raw)) die('file');
        body=patch_json(raw,ops,treeOf);
    } else {
        const lines=split(raw,'\n');
        body=patch_links(lines,links(lines,vl,treeOf,ops),ops,vl);
    }
    if (length(body)>MiB) die('file');
    return body;
};
