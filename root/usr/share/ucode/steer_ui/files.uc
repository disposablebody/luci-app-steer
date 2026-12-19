'use strict';
import * as fs from 'fs';

export function put(path,data) {
    const fp=fs.open(path,'we',384); if (!fp) return false;
    const ok=fp.write(data)===length(data); return fp.close() && ok;
};
// Запись через временный файл рядом: читатель видит старый или новый файл целиком. Неудача не оставляет tmp.
export function replace_file(tmp,path,data) {
    if (put(tmp,data) && fs.rename(tmp,path)) return true;
    fs.unlink(tmp); return false;
};
// All scratch files live on the destination filesystem. Hold a hard link to each
// old inode until a definitive apply reply. Missing old file means unlink on undo.
export function transaction(p) {
    const dirs=[], temps=[], rows=[];
    function scratch(dir) { const f=p.temp(dir); if (!f) die('io'); push(temps,f); return f; }
    function stage(rel,createOnly) {
        if (createOnly && fs.lstat(p.base+'/'+rel)) die('conflict');
        const dst=p.target(rel,dirs); if (!dst) { p.why=p.explain ? p.explain(rel) : null; die('file'); }
        const dir=fs.dirname(dst), tmp=scratch(dir);
        let old=null;
        if (!createOnly && fs.lstat(dst)) { old=scratch(dir); if (!p.link(dst,old)) die('io'); }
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
