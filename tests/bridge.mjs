// The LuCI view, the rpcd object and the ACL list the same methods. Check that they agree
// and that the view passes arguments in the order rpcd declares them.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const src=read('htdocs/luci-static/resources/view/steer/index.js');

// rpcd signatures: ucode object literals here are plain JS literals.
const literal=(text,start)=>{ let i=text.indexOf('{',start), d=0; for (let j=i;;j++) { if (text[j]=='{') d++; else if (text[j]=='}' && !--d) return new Function('recheck_signatures','return '+text.slice(i,j+1))({}); } };
const entry=read('root/usr/share/rpcd/ucode/steer-ui.uc'), recheck=read('root/usr/share/ucode/steer_ui/recheck.uc');
const signatures={...literal(recheck,recheck.indexOf('export const signatures=')),...literal(entry,entry.indexOf('...recheck_signatures,')-1)};
const mutations=new Function('return '+entry.match(/mutation=index\((\[[^\]]+\])/)[1])();
// warp: commands that api.uc runs through write() must also need the write right in rpcd.
const apiSrc=read('root/usr/share/ucode/steer_ui/api.uc');
const writeCmds=[...apiSrc.match(/warp:a=>([^?]+)\?/)[1].matchAll(/a\.cmd=='(\w+)'/g)].map(m=>m[1]);
const aclCmds=[...entry.match(/name=='warp' && \(([^)]*)\)/)[1].matchAll(/a\.cmd=='(\w+)'/g)].map(m=>m[1]);
assert(writeCmds.length && writeCmds.every(c=>aclCmds.includes(c)),`warp write commands ${writeCmds} vs rpcd ${aclCmds}`);
const acl=JSON.parse(read('root/usr/share/rpcd/acl.d/luci-app-steer.json'))['luci-app-steer'];
const aclRead=new Set(acl.read.ubus['steer-ui']), aclWrite=new Set(acl.write.ubus['steer-ui']);

// Remote-only methods: the PWA calls them through steer-ui-remote-exec, the LuCI page does not.
const remoteOnly=['home_url','push_set'];
// push_set takes dev from the remote helper; in LuCI anyone with read rights could rewrite another device's push target.
for (const m of Object.keys(signatures)) assert(aclRead.has(m)||aclWrite.has(m)||m==='push_set',`ACL misses ${m}`);
assert(!aclRead.has('push_set') && !aclWrite.has('push_set'),'push_set must stay remote-only');
for (const m of [...aclRead,...aclWrite]) assert(m in signatures,`ACL lists unknown method ${m}`);
assert.deepEqual([...mutations].sort(),[...aclWrite].filter(m=>m!=='warp').sort(),'write ACL and rpcd mutation list differ');
for (const m of mutations) assert(!aclRead.has(m) || m==='warp',`${m} is a mutation but readable`);

const calls=[], env={rpctimeout:20};
const node=()=>({style:{},appendChild(){},querySelector:()=>null,replaceWith(){},setAttribute(){},isConnected:true});
globalThis.document={body:{},head:{appendChild(){}},getElementById:()=>null,createElementNS:node};
globalThis.window={addEventListener(){},removeEventListener(){}};
globalThis.requestAnimationFrame=()=>{}; globalThis.getComputedStyle=()=>({});
let callback,bridge;
globalThis.MutationObserver=class {constructor(fn){callback=fn;} observe(){} disconnect(){} };
const view=new Function('view','rpc','L','E','_',src)({extend:v=>v},{declare:d=>(...args)=>{calls.push({...d,args,timeout:env.rpctimeout});}},{env},node,s=>s);
view.render({bundle:Promise.resolve((n,b)=>{bridge=b;return ()=>{};})});
await new Promise(r=>setTimeout(r)); callback();

const luci=Object.keys(signatures).filter(m=>!remoteOnly.includes(m));
assert.deepEqual(Object.keys(bridge).sort(),[...luci,'write_access'].sort());
const slow=new Set(['zm_migrate_preview','sub_refresh','core_status','core_install','update_status','awg_status','awg_install','zapret2_apply','zapret2_game','zapret2_discord','apply','fetch_lists']);
for (const method of luci) {
    const params=Object.keys(signatures[method]);
    const args=Object.fromEntries(params.map((key,i)=>[key,'value'+i]));
    const migration=['zm_migrate_apply','zm_migrate_undo','takeover_apply','takeover_reset'].includes(method);
    const longCall=migration || method.startsWith('amnezia_') || method.startsWith('xsteer_') || slow.has(method);
    bridge[method](args);
    assert.deepEqual(calls.pop(),{object:'steer-ui',method,params,reject:true,nobatch:longCall,timeout:migration?180:longCall?65:20,args:Object.values(args)},method);
}
assert.equal(env.rpctimeout,20);
bridge.update_status({force:true}); assert.deepEqual(calls.pop().args,[true]);
bridge.update_status(); assert.deepEqual(calls.pop().args,[undefined]);
bridge.write_access(); assert.deepEqual(calls.pop().args,['ubus','steer-ui','apply']);
bridge.write_access({method:'no_such'}); assert.deepEqual(calls.pop().args,['ubus','steer-ui','apply']);
for (const method of mutations) { bridge.write_access({method}); assert.deepEqual(calls.pop().args,['ubus','steer-ui',method]); }
bridge.recheck_set({enabled:false}); assert.deepEqual(calls.pop().args,[false,...Array(10).fill(undefined)]);
console.log('LuCI bridge: methods agree with rpcd and ACL, arguments in order OK');
