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
// root:root на роутере; на стенде владелец — пользователь теста, его группу не трогаем.
const own=p=>(p.owner ?? 0)===0 ? '0:0' : sprintf('%d',p.owner);
function tree_perms_bad(p) { return base_issue(p)=='perms' || walk_bad(p,p.base); }

/* Официальный репозиторий плагинов — тот же файл, что кладёт пакет steer. Без него менеджер плагинов
   не видит каталог и ничего не ставит. */
const OFFICIAL_REPO='{"id":"splify2","url":"https://splify2.github.io/plugins/","mirrors":["https://cdn.jsdelivr.net/gh/splify2/plugins@gh-pages/"],"official":true,"priority":0,"keys":[],"last_generated":null,"auto_update":true}\n';
export function plugin_repo_missing(p) {
    return fs.lstat(p.base)?.type=='directory' && !fs.lstat(p.base+'/plugins/repos.d/splify2.json');
};
export function restore_plugin_repo(p) {
    for (let d in [p.base+'/plugins',p.base+'/plugins/repos.d']) {
        if (!fs.lstat(d) && !fs.mkdir(d,493)) return false;
        if (fs.lstat(d)?.type!='directory') return false;
    }
    const dst=p.base+'/plugins/repos.d/splify2.json', tmp=dst+'.steer-ui';
    fs.unlink(tmp);
    const fp=fs.open(tmp,'wx',384); if (!fp) return false;
    const ok=fp.write(OFFICIAL_REPO)===length(OFFICIAL_REPO); fp.close();
    if (!ok || !fs.rename(tmp,dst)) { fs.unlink(tmp); return false; }
    return true;
};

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
    if (bi!='link' && plugin_repo_missing(p)) push(items,{id:'plugins_repo',fix:true,text:'Нет списка репозиториев плагинов ('+p.base+'/plugins/repos.d) — плагины не ставятся и не обновляются. Официальный репозиторий будет восстановлен.'});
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

function drop_splify(p,dir,step,log) {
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
    return null;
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
        if (p.command(['/bin/chown','-R','-h',own(p),p.base],30,true).code!==0 ||
            p.command(['/bin/chmod','-R','go-w',p.base],30,true).code!==0) return fail('perms','Не удалось исправить права '+p.base+'.',join('\n',log));
    }
    if (has('splify2') || has('splify2_residue')) {
        const e=drop_splify(p,dir,step,log);
        if (e) return e;
    }
    if (has('plugins_repo')) {
        step('Восстанавливаю официальный репозиторий плагинов…');
        if (!restore_plugin_repo(p)) return fail('io','Не удалось восстановить '+p.base+'/plugins/repos.d/splify2.json.',join('\n',log));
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

/* Сброс к чистой конфигурации («Настройки → Начать заново»). Когда перехват не помогает:
   каталог steer удаляется целиком и создаётся заново (root:root, 0755), в нём — пустая спека,
   steer запускается от неё, панель переходит в режим записи. Перед удалением в
   /etc/steer-ui/reset-<время>/ сохраняются спеки, профили xsteer, AWG и подписок; списки сайтов
   не сохраняются — они скачиваются заново. splify2 удаляется, как при перехвате. */
const CLEAN='{"version": 2}\n';
export function takeover_reset(p,a) {
    if (a?.confirm!==true) return fail('invalid_args','Сброс нужно подтвердить.');
    const log=[], step=t=>push(log,t), base=p.base;
    if (!match(base,/^\/[A-Za-z0-9._\/-]+$/) || match(base,/(^|\/)\.\.?(\/|$)/) || length(split(base,'/'))<3)
        return fail('invalid_args','Недопустимый каталог steer.');
    const STATE=p.uiState ?? STATE_DEFAULT;
    if (fs.lstat(STATE) && fs.lstat(STATE).type!='directory') fs.unlink(STATE);
    if (!fs.lstat(STATE) && !fs.mkdir(STATE,448)) return fail('io','Не удалось создать '+STATE+'.');
    p.command(['/bin/chown',own(p),STATE],10,true); fs.chmod(STATE,448);
    let dir=null;
    for (let i=0;i<20 && !dir;i++) { const d=STATE+'/reset-'+time()+(i ? '-'+i : ''); if (fs.mkdir(d,448)) dir=d; }
    if (!dir) return fail('io','Не удалось создать резервную копию в '+STATE+'.');
    step('Резервная копия: '+dir);
    const st=fs.lstat(base);
    if (st?.type=='directory') {
        // warp и warp-registration — остатки плагина warpbox steer 2.7: их тоже сохраняем и убираем.
        for (let f in ['spec.json','spec.yaml','ui-subs.json','.steer-ui-pending','xsteer','awg','sub','warp','warp-registration','select'])
            if (!keep(p,dir,base+'/'+f)) return fail('io','Не удалось сохранить '+base+'/'+f+' в резервную копию.',join('\n',log));
        p.command(['/bin/sh','-c','ls -lnR "$1" > "$2/permissions.txt" 2>&1','sh',base,dir],20,true);
    } else if (st) p.command(['/bin/sh','-c','ls -ln "$1" > "$2/permissions.txt" 2>&1','sh',base,dir],10,true);
    const e=drop_splify(p,dir,step,log);
    if (e) return e;
    step('Останавливаю steer…');
    p.engine('stop');
    // Плагины — не конфигурация: их реестр, репозитории и настройки (plugins/) переживают сброс.
    // Переносятся рядом и возвращаются в новый каталог, сами программы лежат в /usr/lib/steer.
    const plug=base+'/plugins', parked=STATE+'/.reset-plugins';
    let kept=false;
    if (st?.type=='directory' && fs.lstat(plug)?.type=='directory') {
        p.command(['/bin/rm','-rf',parked],30,true);
        kept=fs.rename(plug,parked) || p.command(['/bin/cp','-a',plug,parked],60,true).code===0;
        if (!kept) return fail('io','Не удалось сохранить плагины перед сбросом.',join('\n',log));
    }
    step('Удаляю '+base+' и создаю заново…');
    // Ссылка удаляется сама, без цели: rm -rf не идёт по ссылке верхнего уровня.
    if (st && p.command(['/bin/rm','-rf',base],60,true).code!==0) return fail('io','Не удалось удалить '+base+'.',join('\n',log));
    if (!fs.mkdir(base,493) || !fs.mkdir(base+'/lists',493)) return fail('io','Не удалось создать '+base+'.',join('\n',log));
    if (kept && !fs.rename(parked,plug) && p.command(['/bin/cp','-a',parked,plug],60,true).code!==0)
        return fail('io','Не удалось вернуть плагины в '+plug+'. Они лежат в '+parked+'.',join('\n',log));
    if (kept) { p.command(['/bin/rm','-rf',parked],30,true); step('Плагины сохранены.'); }
    if (plugin_repo_missing(p)) { step('Восстанавливаю официальный репозиторий плагинов…'); restore_plugin_repo(p); }
    p.command(['/bin/chown','-R',own(p),base],10,true);
    fs.chmod(base,493); fs.chmod(base+'/lists',493);
    const fp=fs.open(base+'/spec.yaml','wx',420);
    if (!fp) return fail('io','Не удалось записать '+base+'/spec.yaml.',join('\n',log));
    const ok=fp.write(CLEAN)===length(CLEAN); fp.close();
    if (!ok) return fail('io','Не удалось записать '+base+'/spec.yaml.',join('\n',log));
    fs.chmod(base+'/spec.yaml',420);
    step('Запускаю steer с чистой конфигурацией…');
    p.engine('enable');
    if (p.engine('restart')!==0 && p.engine('start')!==0) step('Служба steer не запустилась — запустите её на вкладке «Настройки».');
    else {
        const until=time()+15;
        let seen=false;
        while (time()<until && !seen) {
            const v=p.ctl('version',[],null,1);
            if (v && v.code===0 && !v.error && v.spec_path===base+'/spec.yaml') seen=true; else sleep(250);
        }
        step(seen ? 'steer работает от '+base+'/spec.yaml.' : 'steer не подтвердил новую спеку за 15 секунд.');
    }
    p.command(['/bin/sh','-c','rm -f /tmp/luci-indexcache* /tmp/luci-modulecache/* 2>/dev/null; true'],10,true);
    const s=source(p), m=mode(p,s);
    step(m[0]=='write' ? 'Готово: чистая конфигурация, панель управляет steer.' : 'Режим после сброса: '+(m[1] ?? m[0]));
    return {ok:m[0]=='write',mode:m[0],backup:dir,log,...(m[0]=='write' ? {} : {code:'mode',message:m[1] ?? 'Панель всё ещё не может писать.',detail:join('\n',log)})};
};
