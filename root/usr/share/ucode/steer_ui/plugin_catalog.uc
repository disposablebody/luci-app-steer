'use strict';
import * as fs from 'fs';
import {decode,local_text,safe_rel} from 'steer_ui.platform';

// The manager checks the index signatures, target, conflicts and version ranges.
// A read-only view of its state lets `search` query the seed (without URLs), or
// preview the official extension feed, without enrolling a router in a feed.
const extended='splify2-extended-plugins';
const feeds={seed:{id:'splify2',official:true}, extended:{id:extended,official:true,priority:20,url:'https://splify2.github.io/splify2-extended-plugins/'}};
export function plugin_id(id) {
    return type(id)=='string' && length(id)>0 && length(id)<=64 && index(id,chr(0))<0 && !match(id,/^[\-]|[^a-z0-9-]/);
};
export function trusted_dir(p,path) {
    const st=fs.lstat(path);
    return st?.type=='directory' && st.uid===p.owner && !(st.mode & 63) && fs.realpath(path)==path;
};
export function private_dir(p,path) { fs.mkdir(path,448); return trusted_dir(p,path); };
function rows(result,field) {
    const obj=decode(result?.text);
    return result?.code===0 && obj?.ok===true && type(obj[field])=='array' ? obj[field] : null;
}
export function installed(p) { return rows(p.exec(['plugin','list','--json']),'plugins'); };
function search_view(p,which) {
    const dir=p.runtime+'/'+which;
    if (!private_dir(p,p.runtime) || !private_dir(p,dir) || !private_dir(p,dir+'/repos.d')) return [];
    const state=dir+'/state.json', link=p.base+'/plugins/state.json';
    if (!fs.lstat(state)) fs.symlink(link,state);
    if (fs.readlink(state)!=link) return [];
    const desc=dir+'/repos.d/feed.json';
    if (!fs.lstat(desc) && !fs.writefile(desc,sprintf('%J',feeds[which]))) return [];
    return rows(p.searchView(dir),'plugins') ?? [];
}
function seed_asset(p,index,row) {
    const versions=index?.plugins?.[row.id]?.versions;
    if (type(versions)!='array') return false;
    // Release seeds contain only the full assets for this router arch (and all).
    // The CLI reports size for the selected asset. If ambiguous, don't promise offline installation.
    for (let v in versions) if (v.version===row.version && type(v.assets)=='object') {
        const assets=filter(values(v.assets),a=>a?.size===row.size);
        if (length(assets)!=1 || !safe_rel(assets[0].path)) return false;
        for (let rel in [assets[0].path,split(assets[0].path,'/')[-1]]) {
            const f=p.seed+'/'+rel, st=fs.lstat(f);
            if (st?.type=='file' && st.size>0 && st.size===row.size && fs.realpath(f)==f) return true;
        }
    }
    return false;
}
export function inventory(p,wanted) {
    const list=installed(p), own={}, candidates={}, meta={}, available=[];
    if (!list) return null;
    for (let row in list) if (plugin_id(row?.id)) own[row.id]=row;
    function add(row,src,preview) {
        if (!plugin_id(row?.id) || row.compatible!==true || type(row.version)!='string' || row.id in candidates) return;
        candidates[row.id]={id:row.id,name:row.name || row.id,version:row.version,source:src,needs_network:src!='seed' || !!length(row.requires?.system) || row.id=='awg',installed:row.id in own};
        meta[row.id]={deps:row.requires?.plugins,preview};
    }
    const idx=decode(local_text(p.seed+'/index.json'));
    if (idx) for (let row in search_view(p,'seed')) if (seed_asset(p,idx,row)) add(row,'seed',false);
    // A click on a local seed/installed row must not wait for remote catalog discovery.
    if (!wanted || (!(wanted in own) && !(wanted in candidates))) {
        for (let row in (rows(p.exec(['plugin','search','--json']),'plugins') ?? [])) add(row,'repo',false);
        if ((!wanted || wanted=='tgws') && !('tgws' in candidates)) {
            const repos=rows(p.exec(['plugin','repo','list','--json']),'repos');
            if (repos && !length(filter(repos,r=>r.id==extended)))
                for (let row in search_view(p,'extended')) if (row.id=='tgws' && row.repo==extended) add(row,'repo',true);
        }
    }
    // An installed-only plugin must remain removable even after disconnecting its feed.
    for (let id in keys(own)) if (!(id in candidates)) {
        const r=own[id]; candidates[id]={id,name:r.name || id,version:r.version ?? '',source:r.from=='seed' ? 'seed' : 'repo',needs_network:true,installed:true};
    }
    // A seed plugin may need a missing system package through another plugin (warpbox -> awg).
    const memo={}, visiting={};
    function network(id,depth) {
        if (id in memo) return memo[id];
        if (depth>=64 || visiting[id] || !candidates[id] || candidates[id].needs_network) return true;
        visiting[id]=true;
        const deps=meta[id]?.deps;
        let need=false;
        for (let dep in keys(type(deps)=='object' ? deps : {})) {
            if (own[dep] && own[dep].state!='failed') continue;
            if (network(dep,depth+1)) { need=true; break; }
        }
        delete visiting[id]; memo[id]=need; return need;
    }
    for (let id in sort(keys(candidates))) { candidates[id].needs_network=network(id,0); push(available,candidates[id]); }
    return {own,candidates,available,meta};
};
// Only the two official roles shipped by steer-core are used (index vs archive).
// Never accept a URL/key over RPC, replace an administrator's file or enroll on read.
export function enable_extended(p) {
    const repos=rows(p.exec(['plugin','repo','list','--json']),'repos');
    if (!repos) return false;
    if (length(filter(repos,r=>r.id==extended))) return true;
    const dst=p.target('plugins/repos.d/'+extended+'.json',[]);
    if (!dst || fs.lstat(dst)) return false;
    const tmp=p.temp(fs.dirname(dst)); if (!tmp) return false;
    const ok=fs.writefile(tmp,sprintf('%J\n',feeds.extended)) && system(['/bin/ln',tmp,dst])===0;
    fs.unlink(tmp); return ok;
};
