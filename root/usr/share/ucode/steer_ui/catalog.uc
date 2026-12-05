'use strict';
import * as fs from 'fs';
import {decode,fail,local_text,safe_rel,https,MiB} from 'steer_ui.platform';
import {transaction} from 'steer_ui.files';
const manifest='https://github.com/splify2/splify2-lists/releases/latest/download/lists.json';
const groups={video:/youtube|netflix|twitch|tiktok|vimeo/,social:/facebook|instagram|twitter|reddit/,messengers:/telegram|whatsapp|discord|signal|viber/,ai:/openai|chatgpt|anthropic|gemini|claude/,games:/steam|xbox|playstation|blizzard|roblox|riot|games/,cloud:/cloud|amazon|azure|digitalocean/};
function category(r) {
    if (r.category=='other' || r.category in groups) return r.category;
    for (let k in keys(groups)) if (match(lc(r.id),groups[k])) return k;
    return 'other';
}
function invalid() { return fail('catalog','Каталог отсутствует или повреждён.'); }
function parse(p,m,packaged) {
    if (type(m?.version)!='string' || !https(m.base_url)) return invalid();
    const rows=packaged ? m.entries : (type(m.domain_lists)=='array' && type(m.categories)=='array' ? [...m.domain_lists,...m.categories] : null);
    if (type(rows)!='array' || !length(rows) || length(rows)>4096) return invalid();
    const entries=[], ids={}, files={};
    for (let r in rows) {
        if (type(r)!='object' || type(r.id)!='string' || !safe_rel(r.file)) return invalid();
        const format=r.format=='srs' ? 'srs' : r.kind=='domains' || r.format=='domains_file' ? 'domains' : 'prefixes';
        const file=format=='srs' ? replace(r.file,/\.srs\.lst$/,'.srs') : r.file;
        const url=r.url ?? replace(m.base_url,/\/$/,'')+'/'+r.file;
        if (!https(url) || r.id in ids || file in files || file=='lists.json') return invalid();
        ids[r.id]=files[file]=true;
        const path=p.target('lists/'+file), present=path && fs.lstat(path)?.type=='file';
        push(entries,{id:r.id,name:r.name_ru ?? r.name ?? r.id,category:category(r),file,format,url,present:!!present,count:type(r.count)=='int' ? r.count : null});
    }
    return {ok:true,version:m.version,base_url:m.base_url,entries};
}
export function catalog(p) {
    const path=p.base+'/lists/lists.json';
    return fs.lstat(path) ? parse(p,decode(local_text(path,8*MiB)),false) : parse(p,p.packaged(),true);
};
export function fetch_lists(p,spec) {
    const tx=transaction(p), failed=[], used={}, deadline=time()+25;
    for (let key in keys(spec.lists ?? {})) {
        const l=spec.lists[key];
        for (let field in ['srs','domains_file','prefixes_file','url'])
            for (let val in (type(l?.[field])=='array' ? l[field] : [l?.[field]])) if (type(val)=='string') used[val]=true;
    }
    let updated=0,result;
    try {
        const row=tx.stage('lists/lists.json');
        if (!p.download(manifest,row.tmp,deadline-time())) result=fail('download','Не удалось обновить каталог по HTTPS.');
        else {
            const m=parse(p,decode(local_text(row.tmp,8*MiB)),false);
            if (!m.ok) result=m;
            else {
                tx.install(row);
                for (let e in m.entries) {
                    const rel='lists/'+e.file;
                    if (!(rel in used || './'+rel in used || p.base+'/'+rel in used || e.url in used)) continue;
                    const t=transaction(p);
                    try {
                        if (time()>=deadline) die('download');
                        const r=t.stage(rel); if (!p.download(e.url,r.tmp,deadline-time())) die('download');
                        const prefix=fs.readfile(r.tmp,128);
                        if (!prefix || (e.format=='srs' ? substr(prefix,0,3)!='SRS' : match(prefix,/^[[:space:]]*</))) die('download');
                        const previous=r.old ? p.sha(r.old) : null;
                        if (!previous || previous!==p.sha(r.tmp)) { t.install(r); updated++; }
                    } catch (_) { push(failed,e.id); }
                    t.clean();
                }
                result={ok:true,updated,failed};
            }
        }
    } catch (_) { result=fail('io','Не удалось сохранить каталог.'); }
    tx.clean(); return result.ok ? result : {...result,updated,failed:['lists.json']};
};
