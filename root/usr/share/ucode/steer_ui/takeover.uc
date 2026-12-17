'use strict';
// Принудительный перехват управления steer у других менеджеров (splify2, Zapret Manager,
// чужой spec.json, демон на чужой спеке, права каталога) и перевод панели в режим записи.
// Всё, что убирается или заменяется, сначала кладётся в /etc/steer-ui/takeover-<время>/.
import * as fs from 'fs';
import {fail,local_text,MiB} from 'steer_ui.platform';
import {mode,source} from 'steer_ui.read';
import {zm_source} from 'steer_ui.zm_source';
import {zm_preview,zm_apply} from 'steer_ui.zm_migrate';

const SPLIFY=/^(luci-app-|luci-i18n-)?splify2([-.].*)?$/;
const STATE_DEFAULT='/etc/steer-ui';

function installed_splify(p) {
    const apk=!!fs.stat(p.apk ?? '/usr/bin/apk');
    const r=apk ? p.command([p.apk ?? '/usr/bin/apk','info'],20) : p.command([p.opkg ?? '/bin/opkg','list-installed'],20);
    if (r.code!==0) return [];
    const out=[];
    for (let l in split(r.text ?? '','\n')) {
        const name=trim(split(trim(l),' ')[0] ?? '');
        if (match(name,SPLIFY) && index(out,name)<0) push(out,name);
    }
    return out;
}
function base_issue(p) {
    const st=fs.lstat(p.base);
    if (!st) return null;
    if (st.type!='directory' || fs.realpath(p.base)!=p.base) return 'link';
    return st.uid!==p.owner || (st.mode & 18) ? 'perms' : null;
}
function walk_bad(p,dir) {
    for (let n in fs.lsdir(dir) ?? []) {
        const path=dir+'/'+n, st=fs.lstat(path);
        // Только каталоги и обычные файлы: сокет steer.sock открыт всем по замыслу.
        if (!st || (st.type!='file' && st.type!='directory')) continue;
        if (st.uid!==p.owner || (st.mode & 18)) return true;
        if (st.type=='directory' && walk_bad(p,path)) return true;
    }
    return false;
}
function tree_perms_bad(p) { return base_issue(p)=='perms' || walk_bad(p,p.base); }

/* Что мешает записи и что перехват с этим сделает. Ничего не меняет. */
export function takeover_scan(p) {
    const items=[];
    const bi=base_issue(p);
    if (bi=='link') push(items,{id:'link',fix:false,text:p.base+' — символическая ссылка или не каталог. Это перехват не чинит: верните настоящий каталог.'});
    else if (tree_perms_bad(p)) push(items,{id:'perms',fix:true,text:'Каталог '+p.base+' или файлы в нём принадлежат не root или открыты на запись другим — права будут исправлены (root:root, без записи для группы и остальных).'});
    const pk=installed_splify(p);
    if (length(pk)) push(items,{id:'splify2',fix:true,text:'Установлен splify2 ('+join(', ',pk)+') — он будет остановлен и удалён, его настройки сохранятся в резервной копии.'});
    else if (p.residue && p.residue()) push(items,{id:'splify2_residue',fix:true,text:'Остался обработчик splify2 в rpcd без пакета — он будет убран в резервную копию.'});
    const json=!!fs.lstat(p.base+'/spec.json'), yaml=!!fs.lstat(p.base+'/spec.yaml');
    if (json && zm_source(p).source=='zm') push(items,{id:'zm',fix:true,text:'Steer настроен через Zapret Manager — настройки будут перенесены в панель (как «Перенос из Zapret Manager», с резервной копией и отменой).'});
    else if (json) push(items,{id:'spec_json',fix:true,text:yaml ? 'Рядом с spec.yaml лежит чужой spec.json — он уйдёт в резервную копию, steer будет работать от spec.yaml.' : 'Steer настроен чужим spec.json — он станет spec.yaml (тот же JSON, это допустимый YAML), оригинал уйдёт в резервную копию.'});
    if (fs.lstat(p.base+'/.steer-ui-pending')) push(items,{id:'pending',fix:false,text:'Предыдущая запись панели не завершена (.steer-ui-pending). Её перехват не трогает: откройте панель ещё раз — она доведёт или откатит запись сама.'});
    const v=p.ctl('version');
    // Без спеки демон отвечает путём по умолчанию spec.json — это свежая установка, её панель берёт сама.
    if (v && v.code===0 && v.spec_path && v.spec_path!=p.base+'/spec.yaml' && (json || yaml)) push(items,{id:'daemon',fix:true,text:'Демон steer работает от '+v.spec_path+' — он будет перезапущен от '+p.base+'/spec.yaml.'});
    const s=source(p), m=mode(p,s);
    const fixable=filter(items,i=>i.fix);
    return {ok:true,mode:m[0],reason:m[1] ?? null,items:items,can:length(fixable)>0};
};

function backup_dir(p) {
    const STATE=p.uiState ?? STATE_DEFAULT;
    if (!fs.lstat(STATE) && !fs.mkdir(STATE,448)) return null;
    for (let i=0;i<20;i++) {
        const dir=STATE+'/takeover-'+time()+(i ? '-'+i : '');
        if (fs.mkdir(dir,448)) return dir;
    }
    return null;
}
function keep(p,dir,path) {
    if (!fs.lstat(path)) return true;
    return p.command(['/bin/cp','-a',path,dir+'/'],30,true).code===0;
}

/* Перехват: выполняет то, что нашёл takeover_scan, и возвращает журнал шагов. */
export function takeover_apply(p,a) {
    if (a?.confirm!==true) return fail('invalid_args','Перехват нужно подтвердить.');
    const scan=takeover_scan(p), log=[], step=t=>push(log,t);
    if (!scan.can) return {ok:true,mode:scan.mode,log:['Перехватывать нечего: '+(scan.reason ?? 'панель уже управляет steer.')],items:scan.items};
    const dir=backup_dir(p); if (!dir) return fail('io','Не удалось создать резервную копию в '+(p.uiState ?? STATE_DEFAULT)+'.');
    step('Резервная копия: '+dir);
    // Только спеки и состояние панели: списки сайтов большие, а флеш роутера маленький.
    for (let f in ['spec.json','spec.yaml','ui-subs.json'])
        if (!keep(p,dir,p.base+'/'+f)) return fail('io','Не удалось сохранить '+p.base+'/'+f+' в резервную копию.',join('\n',log));
    p.command(['/bin/sh','-c','ls -lnR "$1" > "$2/permissions.txt" 2>&1','sh',p.base,dir],20,true);
    const has=id=>length(filter(scan.items,i=>i.id==id))>0;
    if (has('perms')) {
        step('Исправляю права '+p.base+'…');
        // -h и без -L: ссылки внутри не разыменовываются, права меняются только у самих файлов.
        if (p.command(['/bin/chown','-R','-h','root:root',p.base],30,true).code!==0 ||
            p.command(['/bin/chmod','-R','go-w',p.base],30,true).code!==0) return fail('perms','Не удалось исправить права '+p.base+'.',join('\n',log));
    }
    if (has('splify2') || has('splify2_residue')) {
        for (let init in ['/etc/init.d/splify2','/etc/init.d/splify2d']) if (fs.stat(init)) {
            step('Останавливаю '+init+'…');
            p.command([init,'stop'],30,true); p.command([init,'disable'],10,true);
        }
        for (let f in ['/etc/config/splify2']) keep(p,dir,f);
        const pk=installed_splify(p);
        if (length(pk)) {
            step('Удаляю '+join(', ',pk)+'…');
            const apk=!!fs.stat(p.apk ?? '/usr/bin/apk');
            const r=p.packageInstall(apk ? [p.apk ?? '/usr/bin/apk','del',...pk] : [p.opkg ?? '/bin/opkg','remove','--force-depends',...pk]);
            if (r.code!==0) return fail('splify2','Не удалось удалить splify2.',join('\n',[...log,r.text ?? '']));
        }
        const residue='/usr/libexec/rpcd/splify2';
        if (fs.lstat(residue)) { step('Убираю обработчик splify2 из rpcd…'); keep(p,dir,residue); fs.unlink(residue); }
        p.command(['/etc/init.d/rpcd','reload'],20,true);
    }
    if (has('spec_json')) {
        const json=p.base+'/spec.json', yaml=p.base+'/spec.yaml';
        if (!fs.lstat(yaml)) {
            step('Перевожу spec.json в spec.yaml…');
            const text=local_text(json,8*MiB); if (text===null) return fail('io','Не удалось прочитать '+json+'.',join('\n',log));
            const tmp=yaml+'.steer-ui-takeover', fp=fs.open(tmp,'wx',384);
            if (!fp) return fail('io','Не удалось записать '+yaml+'.',join('\n',log));
            const ok=fp.write(text)===length(text); fp.close();
            if (!ok || !fs.rename(tmp,yaml)) { fs.unlink(tmp); return fail('io','Не удалось записать '+yaml+'.',join('\n',log)); }
        }
        step('Убираю чужой spec.json в резервную копию…');
        fs.unlink(json);
    }
    if (has('spec_json') || has('daemon') || has('splify2')) {
        step('Перезапускаю steer от '+p.base+'/spec.yaml…');
        p.engine('restart');
    }
    if (has('zm')) {
        step('Переношу настройки Zapret Manager…');
        const pv=zm_preview(p);
        if (!pv?.ok || !pv.plan) return fail('zm',pv?.message ?? 'Перенос из Zapret Manager сейчас невозможен — откройте «Перенос» и посмотрите причину.',join('\n',log));
        const r=zm_apply(p,{plan:pv.plan,confirm:true});
        if (!r?.ok) return fail('zm',r?.message ?? 'Перенос из Zapret Manager не удался.',join('\n',log));
    }
    const s=source(p), m=mode(p,s);
    step(m[0]=='write' ? 'Готово: панель управляет steer.' : 'Режим после перехвата: '+(m[1] ?? m[0]));
    return {ok:m[0]=='write',mode:m[0],backup:dir,log,...(m[0]=='write' ? {} : {code:'mode',message:m[1] ?? 'Панель всё ещё не может писать.',detail:join('\n',log)})};
};
