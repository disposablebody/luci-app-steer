'use strict';
import * as fs from 'fs';
import {MiB,decode,fail,safe_rel,https} from 'steer_ui.platform';
import {active_job} from 'steer_ui.plugin_jobs';
import {coexist,mode,source} from 'steer_ui.read';

// Preserve original numeric tokens, including uint64/decimals outside VM precision.
const token = /"([^"\\]|\\.)*"|-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?/g;
function source_tree(raw, ops) {
    const decoded = decode(raw);
    if (type(decoded)!='object') die('no_source');
    const existing = sprintf('%J', decoded) + sprintf('%J', ops);
    let tag = 'STEER_UI_NUM_';
    while (index(existing, tag) >= 0) tag += '_';
    const nums = [];
    const masked = replace(raw, token, value => {
        if (substr(value, 0, 1) == '"') return value;
        push(nums, value);
        return '"' + tag + (length(nums)-1) + '"';
    });
    return { data: decode(masked), encode: data => replace(sprintf('%J', data), token, value => {
        if (index(value, '"' + tag) !== 0) return value;
        return nums[int(substr(value, length(tag)+1, length(value)-length(tag)-2))];
    }) + '\n' };
};
function subscript(node,key,append) {
    if (type(node)=='object' && type(key)=='string') return;
    if (type(node)=='array' && type(key)=='int' && key>=0 && key<length(node)+(append ? 1 : 0)) return;
    die('patch');
};
export function patch_tree(raw,ops) {
    if (type(ops)!='array' || length(ops)>4096) die('patch');
    const tree=source_tree(raw,ops);
    for (let op in ops) {
        if (type(op)!='object' || type(op.path)!='array' || !length(op.path) || length(op.path)>64) die('patch');
        let parent=tree.data;
        for (let key in slice(op.path,0,-1)) { subscript(parent,key,false); parent=parent[key]; }
        const key=op.path[-1]; subscript(parent,key,op.op=='insert');
        switch (op.op) {
        case 'set': if (!('value' in op)) die('patch'); parent[key]=op.value; break;
        case 'del':
            if (type(parent)=='array') splice(parent,key,1);
            else { if (!(key in parent)) die('patch'); delete parent[key]; } break;
        case 'insert': if (type(parent)!='array' || !('value' in op)) die('patch'); splice(parent,key,0,op.value); break;
        case 'move': if (type(parent)!='array') die('patch'); subscript(parent,op.to,false);
            const item=parent[key]; splice(parent,key,1); splice(parent,op.to,0,item); break;
        default: die('patch');
        }
    }
    return tree;
};
const messages={busy:'Другая запись уже выполняется.',readonly:'Запись недоступна: проверьте режим панели и источник демона.',patch:'Неверная операция, путь или тип в патче.',file:'Недопустимый путь, размер или содержимое файла.',download:'Не удалось скачать файл по HTTPS в пределах лимита.',io:'Не удалось безопасно сохранить файлы.',check:'Ядро отклонило проверку. Файлы не изменены.',apply:'Ядро отказало в применении. Изменения файлов отменены.',unknown:'Исход записи неизвестен. Проверьте демон и журнал .steer-ui-pending перед следующей записью.',conflict:'Файл изменился. Обновите состояние.'};
export function error(code,detail) { return fail(code,messages[code] ?? messages.io,detail); };
export function locked(p,fn,pluginStart) {
    const lock=p.lock(); if (!lock) return error('busy');
    let r; try { const active=pluginStart ? null : active_job(p); r=active ? (active.error ?? error('busy')) : fn(); } catch(e) { r=error(e.message in messages ? e.message : 'io'); }
    lock.close(); return r;
};
export function permitted(p) {
    return fs.stat(p.cli)?.type=='file' && !coexist(p) && !fs.lstat(p.base+'/spec.json') && !fs.lstat(p.base+'/.steer-ui-pending') && p.rev()!=null;
};
function path_ok(rel) {
    return safe_rel(rel) && match(rel,/^(lists|awg|xsteer|sub)\//) && rel!='lists/lists.json';
};
export function put(path,data) {
    const fp=fs.open(path,'we',384); if (!fp) return false;
    const ok=fp.write(data)===length(data); return fp.close() && ok;
};
// All scratch files live on the destination filesystem. Hold a hard link to each
// old inode until a definitive apply reply. Missing old file means unlink on undo.
export function transaction(p) {
    const dirs=[], temps=[], rows=[];
    function scratch(dir) { const f=p.temp(dir); if (!f) die('io'); push(temps,f); return f; }
    function stage(rel) {
        const dst=p.target(rel,dirs); if (!dst) die('file');
        const dir=fs.dirname(dst), tmp=scratch(dir);
        let old=null;
        if (fs.lstat(dst)) { old=scratch(dir); if (!p.link(dst,old)) die('io'); }
        const row={dst,tmp,old,rel,installed:false}; push(rows,row); return row;
    }
    function undo() {
        let ok=true;
        for (let i=length(rows)-1;i>=0;i--) {
            const r=rows[i]; if (!r.installed) continue;
            if (!(r.old ? fs.rename(r.old,r.dst) : fs.unlink(r.dst))) ok=false;
        }
        return ok;
    }
    return {stage,scratch,rows,undo, install:r=>{
        if (p.target(r.rel)!=r.dst || !fs.rename(r.tmp,r.dst)) die('io'); r.installed=true;
    }, clean:()=>{
        for (let f in temps) fs.unlink(f);
        for (let i=length(dirs)-1;i>=0;i--) fs.rmdir(dirs[i]);
    }};
};
function staged_refs(x,paths) {
    if (type(x)=='string') return paths[x] ?? x;
    if (type(x)=='array') return map(x,v=>staged_refs(v,paths));
    if (type(x)=='object') { const out={}; for (let k in keys(x)) out[k]=staged_refs(x[k],paths); return out; }
    return x;
};
function reason(v) { return v?.stderr || v?.message || (type(v?.error)=='string' ? v.error : null) || v?.stdout; }
export function apply(p,a) {
    // Mode takes precedence even if no base directory exists to lock.
    if (!permitted(p)) return error('readonly');
    return locked(p,()=>{
        if (!permitted(p)) return error('readonly');
        const rev=p.rev(), conflict=()=>({...error('conflict'),rev:p.rev()});
        if (rev!==a.rev) return mode(p,source(p))[0]=='write' ? conflict() : error('readonly');
        const src=p.source();
        if (src.code!==0 || type(decode(src.text))!='object' || mode(p,{spec:true})[0]!='write' || p.ctl('version')?.spec_path!=p.base+'/spec.yaml') return error('readonly');
        if (p.rev()!==rev) return conflict();
        const tree=patch_tree(src.text,a.patch), body=tree.encode(tree.data), files=a.files ?? [];
        if (length(body)>MiB || type(files)!='array' || length(files)>32) return error('file');
        if (!length(a.patch) && !length(files)) return {ok:true,rev};
        const tx=transaction(p), paths={}, seen={}, deadline=time()+20, marker=p.base+'/.steer-ui-pending';
        let marked=false, uncertain=false, result;
        try {
            for (let f in files) {
                if (type(f)!='object' || !path_ok(f.path) || f.path in seen || ('text' in f)==('url' in f)) die('file');
                seen[f.path]=true;
                if ('url' in f && !https(f.url)) die('file');
                if ('text' in f && (type(f.text)!='string' || length(f.text)>MiB)) die('file');
                if ('url' in f && index(f.path,'lists/')===0 && fs.lstat(p.target(f.path) ?? '')?.type=='file') continue;
                const r=tx.stage(f.path);
                if ('text' in f) { if (!put(r.tmp,f.text)) die('io'); }
                else if (!p.download(f.url,r.tmp,deadline-time())) die('download');
                paths[f.path]=paths['./'+f.path]=paths[r.dst]=r.tmp;
            }
            const s=tx.stage('spec.yaml'); if (!s.old || !put(s.tmp,body)) die('io');
            let checkFile=s.tmp;
            if (length(keys(paths))) { checkFile=tx.scratch(p.base); if (!put(checkFile,tree.encode(staged_refs(tree.data,paths)))) die('io'); }
            const check=p.ctl('check',[],checkFile);
            if (check?.code!==0 || check.error) result=error('check',reason(check));
            else if (p.rev()!==rev) result=conflict();
            else if (!permitted(p) || p.ctl('version')?.spec_path!=s.dst) result=error('readonly');
            else {
                const candidate=tx.scratch(p.base);
                if (!p.link(s.tmp,candidate)) die('io');
                const candidateRev=p.sha(candidate); if (!candidateRev) die('io');
                const prev=tx.stage('spec.yaml.prev'); if (!p.link(s.old,prev.tmp)) die('io');
                const journal=tx.scratch(p.base);
                if (!put(journal,sprintf('%J',tx.rows)) || !fs.rename(journal,marker)) die('io');
                marked=true;
                tx.install(prev);
                for (let row in tx.rows) if (row!==prev) tx.install(row);
                uncertain=true; // Timeout/lost ACK is not proof of rejection.
                if (p.rev()!==candidateRev) die('unknown');
                const v=p.ctl('apply',[],candidate);
                if (p.rev()!==candidateRev && !(v?.saved===false && p.rev()===rev)) die('unknown');
                if (v?.code===0 && !v.error && v.saved===true && type(v.applied)=='bool') {
                    uncertain=false; result={ok:true,rev:p.rev(),...(v.stderr ? {warn:v.stderr} : {})};
                } else if (v && v.saved===false && v.applied===false) {
                    uncertain=false; result=error('apply',reason(v));
                }
            }
        } catch(e) { result=error(e.message in messages ? e.message : 'io'); }
        if (marked && !uncertain) {
            if (!result?.ok && !tx.undo()) uncertain=true;
            if (!uncertain && !fs.unlink(marker)) uncertain=true;
        }
        if (uncertain) return error('unknown');
        tx.clean();
        if (result?.ok) {
            const fw=p.firewall();
            if (fw.code!==0) result.warn=join('\n',filter([result.warn,'Спека сохранена, но зона steer не синхронизирована.',substr(fw.text || '',0,512)],s=>!!s));
        }
        return result;
    });
};
