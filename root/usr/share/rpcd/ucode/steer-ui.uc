'use strict';
import {api} from 'steer_ui.api';
import {adapter,bus,fail} from 'steer_ui.platform';
const methods=api(adapter());
const signatures={state:{},live:{},diag:{},explain:{target:''},dns_log:{},catalog:{},plugin_get:{id:''},warp:{cmd:'',args:{}},apply:{rev:'',patch:[],files:[]},plugin_set:{id:'',settings:{}},fetch_lists:{},engine:{action:''}};
const object={};
function handler(name) {
    return req=>{
        try {
            const a=req.args, mutation=index(['apply','plugin_set','fetch_lists','engine'],name)>=0 || (name=='warp' && a.cmd=='action');
            if (mutation) {
                const sid=a.ubus_rpc_session;
                const allowed=sid!=null ? bus('session','access',{ubus_rpc_session:sid,scope:'ubus',object:'steer-ui',function:name=='warp' ? 'apply' : name})?.access===true : req.info?.acl?.user==='root';
                if (!allowed) return fail('auth','Нет права на запись.');
            }
            return methods[name](a);
        } catch (_) { return fail('internal','Не удалось обработать запрос.'); }
    };
}
for (let name in keys(signatures)) object[name]={args:signatures[name],call:handler(name)};
return {'steer-ui':object};
