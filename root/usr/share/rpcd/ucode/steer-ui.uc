'use strict';
import {api} from 'steer_ui.api';
import {adapter,fail} from 'steer_ui.platform';
import * as ubus from 'ubus';
const methods=api(adapter());
const signatures={state:{},live:{},diag:{},nodes:{out:''},explain:{target:''},dns_log:{},catalog:{},plugin_job:{job:''},plugin_install:{id:''},plugin_remove:{id:''},plugin_get:{id:''},warp:{cmd:'',args:{}},apply:{rev:'',patch:[],files:[]},plugin_set:{id:'',settings:{}},fetch_lists:{},select:{group:'',member:'',auto:false},engine:{action:''}};
const object={};
function handler(name) {
    return req=>{
        try {
            const a=req.args, mutation=index(['apply','select','plugin_install','plugin_remove','plugin_set','fetch_lists','engine'],name)>=0 || (name=='warp' && a.cmd=='action');
            if (mutation) {
                const sid=a.ubus_rpc_session;
                const denied=()=>fail('auth','Нет права на запись.');
                // session.access lives inside this same rpcd process. A synchronous
                // call would block the event loop that must service the request.
                if (sid!=null) {
                    const conn=ubus.connect(); if (!conn) return denied();
                    return conn.defer('session','access',{ubus_rpc_session:sid,scope:'ubus',object:'steer-ui',function:name=='warp' ? 'apply' : name},(code,v)=>{
                        let result=denied();
                        try { if (code===0 && v?.access===true) result=methods[name](a); }
                        catch (_) { result=fail('internal','Не удалось обработать запрос.'); }
                        req.reply(result);
                    }) ?? denied();
                }
                if (req.info?.acl?.user!=='root') return denied();
            }
            return methods[name](a);
        } catch (_) { return fail('internal','Не удалось обработать запрос.'); }
    };
}
for (let name in keys(signatures)) object[name]={args:signatures[name],call:handler(name)};
return {'steer-ui':object};
