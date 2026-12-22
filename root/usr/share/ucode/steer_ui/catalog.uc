'use strict';
import * as fs from 'fs';
import {decode,fail,local_text,safe_rel,https,MiB} from 'steer_ui.platform';
import {put,transaction} from 'steer_ui.files';
import {edit_paths,edited_lists,materialize} from 'steer_ui.list_edit';
// Источник каталога можно сменить на свой манифест того же формата (lists.json splify2-lists).
const default_source='https://github.com/splify2/splify2-lists/releases/latest/download/lists.json', SOURCE='/ui-lists-source.json';
export function lists_source(p) {
    const v=decode(local_text(p.base+SOURCE,4096));
    return https(v?.url) ? v.url : default_source;
};
export function set_lists_source(p,a) {
    const url=type(a?.url)=='string' ? trim(a.url) : null;
    if (a?.reset===true || url==default_source) { if (fs.lstat(p.base+SOURCE) && !fs.unlink(p.base+SOURCE)) return fail('io','Не удалось сохранить источник списков.'); }
    else if (url) {
        if (!https(url)) return fail('invalid_args','Нужна ссылка https:// на манифест lists.json.');
        if (!put(p.base+SOURCE,sprintf('%J\n',{url}))) return fail('io','Не удалось сохранить источник списков.');
    }
    return {ok:true,source:lists_source(p),default_source};
};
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
        if (!https(url) || r.id in ids || file in files || file=='lists.json' || index(file,'ui-catalog/')===0) return invalid();
        ids[r.id]=files[file]=true;
        const path=p.target('lists/'+file), present=path && fs.lstat(path)?.type=='file';
        push(entries,{id:r.id,name:r.name_ru ?? r.name ?? r.id,category:category(r),file,format,url,present:!!present,count:type(r.count)=='int' ? r.count : null});
    }
    return {ok:true,version:m.version,base_url:m.base_url,entries};
}
export function catalog(p) {
    const path=p.base+'/lists/lists.json';
    const r=fs.lstat(path) ? parse(p,decode(local_text(path,8*MiB)),false) : parse(p,p.packaged(),true);
    return r.ok ? {...r,source:lists_source(p),default_source} : r;
};
export function catalog_domains_path(e) {
    return 'lists/ui-catalog/'+e.file+'.domains.lst';
};
export function catalog_domains(p,path,seconds) {
    // No --meta-out: steer refuses a narrowed set rather than broadening its
    // matches. Only project domains; ZM's domain list contributes no CIDRs.
    const r=p.command([p.cli,'srs-read',path],seconds);
    if (r.code!==0 || !r.text) return null;
    const domains=filter(split(r.text,/\r?\n/),line=>{
        const k=trim(line);
        return k && substr(k,0,1)!='#' && !match(k,/^[0-9a-fA-F:.]+\/[0-9]+$/);
    });
    return length(domains) ? join('\n',domains)+'\n' : null;
};
// budget — секунды на всё; из панели — 55 (вызов ждёт до 65 с), из расписания — больше.
export function fetch_lists(p,spec,budget) {
    const tx=transaction(p), failed=[], used={}, deadline=time()+(budget ?? 55);
    for (let key in keys(spec.lists ?? {})) {
        const l=spec.lists[key];
        for (let field in ['srs','domains_file','prefixes_file','url'])
            for (let val in (type(l?.[field])=='array' ? l[field] : [l?.[field]])) if (type(val)=='string') used[val]=true;
    }
    // Исходники правленых списков обновляются как используемые, собранные файлы — пересобираются ниже.
    const edits=edited_lists(p,spec);
    for (let e in edits) for (let field in ['srs','domains_file','prefixes_file']) for (let val in (e.ov.base[field] ?? [])) used[val]=true;
    const referenced=rel=>rel in used || './'+rel in used || p.base+'/'+rel in used;
    let updated=0,result;
    try {
        const row=tx.stage('lists/lists.json');
        if (!p.download(lists_source(p),row.tmp,deadline-time())) result=fail('download','Не удалось обновить каталог по HTTPS.');
        else {
            const m=parse(p,decode(local_text(row.tmp,8*MiB)),false);
            if (!m.ok) result=m;
            else {
                tx.install(row);
                for (let e in m.entries) {
                    const rel='lists/'+e.file, domains=catalog_domains_path(e);
                    const project=e.format=='srs' && referenced(domains);
                    if (!(project || referenced(rel) || e.url in used)) continue;
                    const t=transaction(p);
                    try {
                        if (time()>=deadline) die('download');
                        const r=t.stage(rel); if (!p.download(e.url,r.tmp,deadline-time())) die('download');
                        const prefix=fs.readfile(r.tmp,128);
                        if (!prefix || (e.format=='srs' ? substr(prefix,0,3)!='SRS' : match(prefix,/^[[:space:]]*</))) die('download');
                        const rows=[r];
                        if (project) {
                            if (time()>=deadline) die('download');
                            const text=catalog_domains(p,r.tmp,min(2,deadline-time()));
                            if (!text) die('download');
                            const d=t.stage(domains);
                            if (!put(d.tmp,text)) die('io');
                            push(rows,d);
                        }
                        let changed=false;
                        for (let file in rows) {
                            const previous=file.old ? p.sha(file.old) : null;
                            if (!previous || previous!==p.sha(file.tmp)) { t.install(file); changed=true; }
                        }
                        if (changed) updated++;
                    } catch (_) { t.undo(); push(failed,e.id); }
                    t.clean();
                }
                for (let e in edits) {
                    const t=transaction(p), out=edit_paths(e.name);
                    try {
                        const built=materialize(p,e.ov,rel=>p.target(rel),max(1,min(10,deadline-time())));
                        if (built.error) die('edit');
                        let changed=false;
                        for (let part in [[out.domains,built.domains],[out.prefixes,built.prefixes]]) {
                            const r=t.stage(part[0]);
                            if (!put(r.tmp,part[1])) die('io');
                            if (!r.old || p.sha(r.old)!==p.sha(r.tmp)) { t.install(r); changed=true; }
                        }
                        if (changed) updated++;
                    } catch (_) { t.undo(); push(failed,e.name); }
                    t.clean();
                }
                result={ok:true,updated,failed};
            }
        }
    } catch (_) { result=fail('io','Не удалось сохранить каталог.'); }
    tx.clean();
    if (!result.ok) return {...result,updated,failed:['lists.json']};
    // Ядро перечитывает файлы списков только при reload: без него обновлённые списки лежали на диске,
    // а правила работали по старым до следующего сохранения.
    if (updated) {
        const v=p.ctl('reload');
        if (type(v?.code)!='int' || v.code!==0 || v.error) result.warn='Списки обновлены, но Steer не перечитал их — нажмите «Сохранить» или перезапустите Steer.';
    }
    return result;
};
