'use strict';
// Помощник удалённого доступа: исполняет вызовы привязанных устройств под сессией rpcd их роли.
//
// steer xsteer-remote (демон на роутере) расшифровывает сквозной канал и передаёт сюда строки
// {"seq":N,"dev":"…","role":"view|full","req":{JSON-RPC как у /ubus}}, ответ — строка «N JSON».
// Права проверяет rpcd: сессия создаётся через session.create и получает только группы ACL
// роли (steer-remote-view, steer-remote-full). LuCI, /ubus и пароль root снаружи недоступны:
// разрешён только объект steer-ui и проверка прав session.access своей же сессии.
import * as fs from 'fs';

const GROUPS={view:['steer-remote-view'],full:['steer-remote-full']};
const IDLE=900, LIMIT=8388608;
// Ключи, которые роли «только смотреть» не показываются нигде в ответе.
const SECRET=/^(password|passwd|pass|psk|private_?key|privatekey|secret|token|uuid|id_token|auth|authorization|key|keys|pbk|public_?key|short_?id|sid|sni|server|servers|address|addresses|endpoint|endpoints|host|hosts|url|urls|link|links|sub|subs|subscription|subscriptions|conf|profile|path|file|files|dns_log|upstream|upstreams)$/i;
const OUTPUT_KEYS=['kind','label','name','title','country','comment','enabled','members','group','mode'];

function denied(id) { return {jsonrpc:'2.0',id,result:[6]}; }
function error(id,code,message) { return {jsonrpc:'2.0',id,error:{code,message}}; }

function strip(v) {
    if (type(v)=='array') return map(v,strip);
    if (type(v)!='object') return v;
    const out={};
    for (let k in keys(v)) if (!match(k,SECRET)) out[k]=strip(v[k]);
    return out;
}

// Состояние для роли «только смотреть»: у выходов — только вид и подписи, у DNS — режим.
export function view_state(r) {
    if (type(r)!='object') return r;
    const out=strip(r), spec=type(r.spec)=='object' ? r.spec : null;
    if (spec) {
        const s=strip(spec);
        if (type(spec.outputs)=='object') {
            s.outputs={};
            for (let name in keys(spec.outputs)) {
                const o=spec.outputs[name], row={};
                if (type(o)=='object') for (let k in OUTPUT_KEYS) if (k in o && type(o[k])!='object') row[k]=o[k];
                s.outputs[name]=row;
            }
        }
        if (type(spec.dns)=='object') s.dns={mode:spec.dns.mode};
        out.spec=s;
    }
    delete out.source;
    return out;
};

// Фильтрация ответов для роли «только смотреть»: скрываем адреса/эндпоинты в live и warp_zm_status.
const VIEW_HIDE_OUT=['endpoint','exit_ip','geo_ip','exits','geo'];
export function view_filter(fn,r) {
    if (type(r)!='object') return r;
    if (fn==='state') return view_state(r);
    if (fn==='live' && type(r.status?.outputs)=='object') {
        const outputs={};
        for (let name in keys(r.status.outputs)) {
            const o=r.status.outputs[name];
            if (type(o)!='object') { outputs[name]=o; continue; }
            const row={...o};
            for (let k in VIEW_HIDE_OUT) delete row[k];
            if (type(o.awg)=='object') { const awg={...o.awg}; delete awg.endpoint; row.awg=awg; }
            outputs[name]=row;
        }
        return {...r,status:{...r.status,outputs}};
    }
    if (fn==='warp_zm_status') {
        const out={...r};
        if (type(r.tunnels)=='array') out.tunnels=map(r.tunnels,t=>{
            if (type(t)!='object') return t;
            const row={...t}; delete row.endpoint; return row;
        });
        if (type(r.scan)=='object' && type(r.scan.items)=='array') {
            out.scan={...r.scan,items:map(r.scan.items,t=>{
                if (type(t)!='object') return t;
                const row={...t}; delete row.endpoint; return row;
            })};
        }
        if (type(r.config)=='object') { const c={...r.config}; delete c.targets; delete c.ping_target; out.config=c; }
        return out;
    }
    return r;
};

function acl(dir,group) {
    const v=json(fs.readfile(dir+'/'+group+'.json') ?? 'null');
    return type(v?.[group])=='object' ? v[group] : null;
}

// conn — соединение ubus (или подставное в тестах): call(obj, method, args) и error().
export function dispatcher(conn,opts) {
    const dir=opts?.acl ?? '/usr/share/rpcd/acl.d', journal=opts?.journal ?? '/var/run/steer-remote/journal.jsonl';
    const sessions={};
    function note(dev,m,ok) {
        const f=fs.open(journal,'a',384);
        if (f) { f.write(sprintf('%J\n',{t:time(),ev:'call',dev,m,ok})); f.close(); }
    }
    function create(dev,role) {
        const s=conn.call('session','create',{timeout:IDLE});
        const sid=s?.ubus_rpc_session;
        if (type(sid)!='string') return null;
        for (let g in GROUPS[role]) {
            const a=acl(dir,g);
            if (!a) { conn.call('session','destroy',{ubus_rpc_session:sid}); return null; }
            const objects=[];
            for (let mode in ['read','write']) for (let obj in keys(a[mode]?.ubus ?? {}))
                for (let fn in a[mode].ubus[obj]) push(objects,[obj,fn]);
            conn.call('session','grant',{ubus_rpc_session:sid,scope:'ubus',objects});
            conn.call('session','grant',{ubus_rpc_session:sid,scope:'access-group',objects:[[g,'read'],[g,'write']]});
        }
        sessions[dev]={sid,role};
        return sessions[dev];
    }
    function drop(dev) {
        const s=sessions[dev];
        if (s) conn.call('session','destroy',{ubus_rpc_session:s.sid});
        delete sessions[dev];
    }
    function access(dev,role,obj,fn) {
        for (let attempt=0; attempt<2; attempt++) {
            let s=sessions[dev];
            if (s && s.role!==role) { drop(dev); s=null; }
            s ??= create(dev,role);
            if (!s) return null;
            const r=conn.call('session','access',{ubus_rpc_session:s.sid,scope:'ubus',object:obj,function:fn});
            if (r?.access===true) return s;
            // Отказ старой сессии проверяем на новой: после обновления пакета в ACL бывают новые
            // методы, а сессия, созданная до него, о них не знает.
            if (r?.access===false && attempt>0) return false;
            // Сессия истекла в rpcd или устарела: создаём заново один раз.
            drop(dev);
        }
        return null;
    }
    function call(dev,role,req) {
        const id=req?.id ?? null, params=req?.params;
        if (type(req)!='object' || req.method!=='call' || type(params)!='array' || length(params)<3 ||
            type(params[1])!='string' || type(params[2])!='string' || (length(params)>3 && type(params[3])!='object'))
            return error(id,-32600,'Invalid request');
        if (!(role in GROUPS) || type(dev)!='string') return denied(id);
        const obj=params[1], fn=params[2], args={...(params[3] ?? {})};
        delete args.ubus_rpc_session;
        // Уведомления: устройство меняет только свою подписку.
        if (fn==='push_set') args.dev=dev;
        // Проверка прав своей сессии — так PWA узнаёт, показывать ли кнопки записи.
        if (obj==='session' && fn==='access') {
            if (args.scope!=='ubus' || args.object!=='steer-ui' || type(args.function)!='string') return denied(id);
            const s=access(dev,role,'steer-ui',args.function);
            return s===null ? error(id,-32002,'Access denied') : {jsonrpc:'2.0',id,result:[0,{access:!!s}]};
        }
        if (obj!=='steer-ui' || match(fn,/^remote_/)) { note(dev,obj+'.'+fn,false); return denied(id); }
        const s=access(dev,role,obj,fn);
        if (!s) { note(dev,obj+'.'+fn,false); return s===null ? error(id,-32002,'Access denied') : denied(id); }
        let data=conn.call(obj,fn,{...args,ubus_rpc_session:s.sid});
        const code=data==null ? (conn.error(true) ?? 4) : 0;
        if (role==='view' && data) data=view_filter(fn,data);
        note(dev,obj+'.'+fn,code===0 && data?.ok!==false);
        return code===0 ? {jsonrpc:'2.0',id,result:[0,data]} : {jsonrpc:'2.0',id,result:[code]};
    }
    function line(text) {
        if (length(text)>LIMIT) return null;
        let m;
        try { m=json(text); } catch (_) { return null; }
        if (type(m)!='object') return null;
        if (m.op==='drop') { if (type(m.dev)=='string') drop(m.dev); return null; }
        if (type(m.seq)!='int') return null;
        let r;
        try { r=call(m.dev,m.role,m.req); } catch (_) { r=error(m.req?.id ?? null,-32000,'Internal error'); }
        let out=sprintf('%J',r);
        if (length(out)>LIMIT) out=sprintf('%J',error(m.req?.id ?? null,-32000,'Response too large'));
        return m.seq+' '+out+'\n';
    }
    return {line,call,drop,sessions};
};

export function serve(conn,opts) {
    const d=dispatcher(conn,opts), input=opts?.stdin ?? fs.stdin, output=opts?.stdout ?? fs.stdout;
    for (let text=input.read('line'); text!=null && length(text); text=input.read('line')) {
        const r=d.line(rtrim(text,'\n'));
        if (r) { output.write(r); output.flush(); }
    }
    for (let dev in keys(d.sessions)) d.drop(dev);
};
