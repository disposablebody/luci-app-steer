'use strict';
import * as fs from 'fs';
import {decode,fail,local_text,safe_rel,MiB} from 'steer_ui.platform';
// Правка списка: исходные файлы (каталог, ссылка, свой) не трогаются, рядом лежат правки
// lists/ui-edit/<имя>.json {base,add,remove}, а спека ссылается на собранные из них
// <имя>.lst (домены) и <имя>.ip.lst (подсети). Обновление каталога пересобирает их заново:
// добавленное остаётся, удалённое не возвращается.
export const EDIT_DIR='lists/ui-edit/';
const fields=['srs','domains_file','prefixes_file'], NAME=/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,62}$/;
const MAX=50000, SHOW=5000;
// Ядро отвергает пустой список, а после обновления исходник может опустеть: тогда в файле заглушка,
// которая ничего не совпадает (зарезервированный домен .invalid и адрес из TEST-NET-1).
const EMPTY={domains:'empty.steer-ui.invalid\n',prefixes:'192.0.2.255/32\n'};
function bad() { return fail('invalid_args','Проверьте параметры запроса.'); }
export function is_ip(s) {
    return !!match(s,/^[0-9]{1,3}(\.[0-9]{1,3}){3}(\/[0-9]{1,2})?$/) || (index(s,':')>=0 && !!match(s,/^[0-9a-fA-F:.]+(\/[0-9]{1,3})?$/));
};
function entry(s) {
    if (type(s)!='string') return null;
    s=lc(trim(s));
    return length(s) && length(s)<=253 && (is_ip(s) || match(s,/^[a-z0-9*_.-]+$/)) ? s : null;
}
// Строка исходника как есть: панель не сужает чужой формат, лишь раскладывает адреса и домены.
function raw(s) { return type(s)=='string' && length(s=trim(s)) && length(s)<=1024 && substr(s,0,1)!='#' ? s : null; }
export function edit_paths(name) {
    const b=EDIT_DIR+name;
    return {json:b+'.json',domains:b+'.lst',prefixes:b+'.ip.lst'};
};
function rel_of(p,path) {
    if (type(path)!='string') return null;
    if (index(path,p.base+'/')===0) path=substr(path,length(p.base)+1);
    path=replace(path,/^\.\//,'');
    return safe_rel(path) && index(path,'lists/')===0 && index(path,EDIT_DIR)!==0 ? path : null;
}
// Список спеки уже собран из правок: ссылается на файлы lists/ui-edit/<имя>.
export function edited(p,name,l) {
    const e=edit_paths(name), norm=v=>replace(index(v,p.base+'/')===0 ? substr(v,length(p.base)+1) : v,/^\.\//,'');
    for (let f in ['domains_file','prefixes_file'])
        for (let v in (type(l?.[f])=='array' ? l[f] : [])) if (type(v)=='string' && (norm(v)==e.domains || norm(v)==e.prefixes)) return true;
    return false;
};
export function parse_overlay(p,text) {
    const v=decode(text), out={base:{},add:[],remove:[]};
    if (type(v)!='object' || type(v.base)!='object') return null;
    for (let f in fields) {
        if (!(f in v.base)) continue;
        if (type(v.base[f])!='array' || length(v.base[f])>64) return null;
        out.base[f]=[];
        for (let path in v.base[f]) { if (!rel_of(p,path)) return null; push(out.base[f],path); }
    }
    for (let f in ['domains','prefixes']) {
        if (!(f in v.base)) continue;
        if (type(v.base[f])!='array' || length(v.base[f])>MAX) return null;
        out.base[f]=[];
        for (let s in v.base[f]) { const x=raw(s); if (!x) return null; push(out.base[f],x); }
    }
    for (let k in ['add','remove']) {
        if (type(v[k] ?? [])!='array' || length(v[k] ?? [])>MAX) return null;
        for (let s in (v[k] ?? [])) {
            // Убранное — строка исходника как есть: регистр и чужой формат (full:…) менять нельзя, иначе она не найдётся.
            const x=k=='remove' ? raw(s) : entry(s);
            if (!x) return null;
            push(out[k],x);
        }
    }
    return out;
};
export function read_overlay(p,name) {
    return match(name,NAME) ? parse_overlay(p,local_text(p.base+'/'+edit_paths(name).json,MiB)) : null;
};
// Содержимое исходника по строкам. resolve(rel) — путь к файлу: при применении это может быть только что скачанный.
export function base_entries(p,base,resolve,seconds) {
    const out={domains:[],prefixes:[],missing:[]};
    const add=s=>{ const x=raw(s); if (x) push(is_ip(x) ? out.prefixes : out.domains,x); };
    for (let f in ['domains','prefixes']) for (let s in (type(base?.[f])=='array' ? base[f] : [])) add(s);
    for (let f in fields) for (let path in (type(base?.[f])=='array' ? base[f] : [])) {
        const rel=rel_of(p,path);
        if (!rel) return {error:'path'};
        const file=resolve(rel);
        if (!file || fs.lstat(file)?.type!='file') { push(out.missing,rel); continue; }
        let text;
        if (f=='srs') {
            const r=p.command([p.cli,'srs-read',file],seconds);
            if (r.code!==0 || r.text==null) return {error:'srs'};
            text=r.text;
        } else if ((text=local_text(file,8*MiB))==null) return {error:'size'};
        for (let line in split(text,/\r?\n/)) {
            if (f!='prefixes_file') add(line);
            else if ((line=raw(line))) push(out.prefixes,line);
        }
        if (length(out.domains)+length(out.prefixes)>16*MAX) return {error:'size'};
    }
    return out;
};
function uniq(list) { const seen={}; return filter(list,v=>!(v in seen) && (seen[v]=true)); }
export function materialize(p,ov,resolve,seconds) {
    const b=base_entries(p,ov.base,resolve,seconds);
    if (b.error) return b;
    if (length(b.missing)) return {error:'missing',missing:b.missing};
    const drop={}; for (let s in ov.remove) drop[s]=true;
    const keep=list=>filter(list,s=>!(s in drop));
    const domains=uniq([...keep(b.domains),...filter(ov.add,s=>!is_ip(s))]), prefixes=uniq([...keep(b.prefixes),...filter(ov.add,is_ip)]);
    return {domains:length(domains) ? join('\n',domains)+'\n' : EMPTY.domains,prefixes:length(prefixes) ? join('\n',prefixes)+'\n' : EMPTY.prefixes};
};
export function why(r) {
    return r.error=='srs' ? 'Набор .srs не раскрывается в список (в нём ключевые слова или регулярные выражения) — его можно только включать целиком.'
        : r.error=='missing' ? sprintf('Нет файла %s: сначала примените или обновите списки.',join(', ',r.missing))
        : r.error=='size' ? 'Список слишком большой для просмотра и правки в панели.'
        : 'Список ссылается на файл вне /etc/steer/lists.';
};
// Списки спеки, собранные из правок, с самими правками: их исходники обновляет fetch_lists.
export function edited_lists(p,spec) {
    const out=[];
    for (let name in keys(spec?.lists ?? {})) {
        if (!match(name,NAME) || !edited(p,name,spec.lists[name])) continue;
        const ov=read_overlay(p,name);
        if (ov) push(out,{name,ov});
    }
    return out;
};
// Просмотр: { name, list } — объект списка из черновика (у неприменённого его ещё нет на роутере).
export function list_view(p,a) {
    if (type(a?.name)!='string' || !match(a.name,NAME) || type(a.list)!='object') return bad();
    let base=a.list, edit=null;
    if (edited(p,a.name,a.list)) {
        edit=read_overlay(p,a.name);
        if (!edit) return fail('list_edit','Файл правок списка не найден или повреждён.');
        base=edit.base;
    }
    const r=base_entries(p,base,rel=>p.target(rel),8);
    if (r.error) return fail('list_view',why(r));
    const q=type(a.q)=='string' ? lc(trim(a.q)) : '', limit=type(a.limit)=='int' && a.limit>0 && a.limit<SHOW ? a.limit : SHOW;
    const pick=list=>q ? filter(list,s=>index(lc(s),q)>=0) : list;
    const domains=pick(uniq(r.domains)), prefixes=pick(uniq(r.prefixes));
    const truncated=length(domains)+length(prefixes)>limit;
    return {ok:true,base,edit,missing:r.missing,total:{domains:length(uniq(r.domains)),prefixes:length(uniq(r.prefixes))},
        found:length(domains)+length(prefixes),truncated,domains:slice(domains,0,limit),prefixes:slice(prefixes,0,max(0,limit-length(domains)))};
};
