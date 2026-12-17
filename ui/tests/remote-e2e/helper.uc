'use strict';
// Помощник сквозного теста: настоящий steer_ui.remote_exec с подставным ubus. Сессии и права —
// как у rpcd: группы из acl.d пакета, session.access на каждый вызов. steer-ui отвечает
// состоянием с секретами (SECRET) и длинным полем, чтобы ответ шёл несколькими кадрами.
import * as fs from 'fs';
import {serve} from 'steer_ui.remote_exec';
const granted={};
let next=0;
const conn={error:()=>null, call:(obj,fn,a)=>{
    if (obj=='session' && fn=='create') { const sid=sprintf('%032x',++next); granted[sid]={}; return {ubus_rpc_session:sid}; }
    if (obj=='session' && fn=='grant') { if (a.scope=='ubus') for (let o in a.objects) granted[a.ubus_rpc_session][o[0]+'.'+o[1]]=true; return {}; }
    if (obj=='session' && fn=='destroy') { delete granted[a.ubus_rpc_session]; return {}; }
    if (obj=='session' && fn=='access') return granted[a.ubus_rpc_session] ? {access:!!granted[a.ubus_rpc_session][a.object+'.'+a.function]} : null;
    if (obj!='steer-ui' || !granted[a.ubus_rpc_session]?.['steer-ui.'+fn]) return null;
    if (fn=='state') return {ok:true,mode:'write',filler:join('',map(split(sprintf('%20000s',''),''),()=>'x')),
        spec:{outputs:{home:{kind:'xsteer',label:'Дом',password:'SECRET',server:'SECRET.example'}},dns:{mode:'realip',upstreams:['SECRET']}}};
    return {ok:true};
}};
serve(conn,{acl:getenv('REMOTE_ACL'),journal:getenv('REMOTE_JOURNAL')});
