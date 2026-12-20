'use strict';
import * as fs from 'fs';
import {decode,fail,local_text,release_field,version_cmp} from 'steer_ui.platform';
import {private_dir,trusted_dir} from 'steer_ui.plugin_catalog';
import {last_job,start_awg_job} from 'steer_ui.plugin_jobs';

// Источники сборок по порядку, как в Zapret Manager: 2Grey свежее, Slava-Shchipunov — запасной.
const repos=['https://github.com/2Grey/awg-openwrt/releases/download/v','https://github.com/Slava-Shchipunov/awg-openwrt/releases/download/v'];
const kmod='kmod-amneziawg', tools='amneziawg-tools';
// Модули ядра, без которых amneziawg.ko не грузится (как _awg_kmod_load в ZM).
const kdeps=['kmod-udptunnel4','kmod-udptunnel6','kmod-crypto-lib-chacha20poly1305','kmod-crypto-lib-curve25519'];
// LuCI-пакет переименован в 24.10.3 и 23.05.6: раньше он назывался luci-app-amneziawg.
function luci_name(version) {
    const proto=version_cmp(version,'24.10.3')>=0 || (version_cmp(version,'23.05.6')>=0 && version_cmp(version,'24')<0);
    return proto ? 'luci-proto-amneziawg' : 'luci-app-amneziawg';
}
const noDownloader='Не найден HTTPS-загрузчик: установите uclient-fetch, wget или curl.';
function component(v) {
    return type(v)=='string' && length(v)>0 && length(v)<=96 && index(v,chr(0))<0 && !match(v,/[^A-Za-z0-9_-]/);
}
function architecture(p,apk,manager) {
    const a=release_field(p,'DISTRIB_ARCH');
    if (a) return a;
    if (!manager) return null;
    const r=p.command([manager,apk ? '--print-arch' : 'print-architecture']);
    if (r.code!==0) return null;
    if (apk) return trim(r.text ?? '');
    let best=-1, arch=null;
    for (let line in split(r.text ?? '','\n')) {
        const row=match(trim(line),/^arch[[:space:]]+([A-Za-z0-9_-]+)[[:space:]]+([0-9]+)$/);
        if (row && int(row[2])>best) { best=int(row[2]); arch=row[1]; }
    }
    return arch;
}
function plan(p) {
    const r=p.board(), version=type(r?.version)=='string' ? r.version : null, target=type(r?.target)=='string' ? r.target : null;
    const stable=version && length(version)<=32 && index(version,chr(0))<0 && !match(version,/[^0-9.]/) && match(version,/^[0-9]+\.[0-9]+\.[0-9]+$/);
    // Do not guess a different asset format just because a second manager exists.
    const apk=stable ? int(split(version,'.')[0])>=25 : !!fs.stat(p.apk);
    const bin=apk ? p.apk : p.opkg, manager=fs.stat(bin)?.type=='file' ? bin : null;
    const arch=architecture(p,apk,manager), parts=split(target ?? '','/');
    const board={version,arch,target};
    let reason;
    if (type(version)=='string' && index(uc(version),'SNAPSHOT')>=0) reason='Для прошивок SNAPSHOT пакеты AmneziaWG не поддерживаются.';
    else if (!stable) reason='Не удалось определить стабильную версию OpenWrt.';
    else if (!manager) reason='Не найден пакетный менеджер '+(apk ? 'apk' : 'opkg')+' для этой версии OpenWrt.';
    else if (length(parts)!=2 || !component(parts[0]) || !component(parts[1]) || !component(arch)) reason='Не удалось определить архитектуру и платформу платы.';
    const ext=apk ? 'apk' : 'ipk';
    return {board,apk,manager,ext,reason,suffix:reason ? null : '_v'+version+'_'+arch+'_'+join('_',parts)+'.'+ext};
}
function url(c,pkg,repo) { return (repo ?? repos[0])+c.board.version+'/'+pkg+c.suffix; }
function installed(p,c,pkg) {
    if (!c.manager) return false;
    const r=p.command(c.apk ? [c.manager,'--no-network','--repositories-file','/dev/null','info','--installed',pkg] : [c.manager,'status',pkg]);
    return r.code===0 && (c.apk || !!match(r.text ?? '',/(^|\n)Status: [^\n]+ installed(\n|$)/));
}
function availability(p,c) {
    if (c.reason) return {available:false,reason:c.reason};
    if (!p.hasDownloader()) return {available:null,reason:noDownloader};
    const asset=url(c,kmod), dir=private_dir(p,p.runtime) ? p.runtime : null;
    const file=dir+'/awg-availability', cached=dir ? decode(local_text(file,2048)) : null, now=time();
    // Неизвестный исход (сеть моргнула) держим минуту, а не час: иначе кнопка установки молчит весь час.
    if (cached?.asset===asset && now>=cached.at && now-cached.at<(cached.result?.available==null ? 60 : 3600)) return cached.result;
    // Пакет есть хотя бы в одном источнике — можно ставить; нет ни в одном — нельзя; иначе неизвестно.
    let result={available:false,reason:'Ни в одном релизе AmneziaWG нет пакета для этой версии OpenWrt и платы.'};
    for (let repo in repos) {
        const r=p.head(url(c,kmod,repo)), code=r.code===0 ? int(r.text) : 0;
        if (code>=200 && code<300) { result={available:true,repo}; break; }
        if (code!=404 && code!=410) result={available:null,reason:'Не удалось проверить релиз GitHub. Проверьте доступ роутера к сети.'};
    }
    const tmp=dir ? p.temp(dir) : null;
    if (tmp && !(fs.writefile(tmp,sprintf('%J',{asset,at:now,result})) && fs.rename(tmp,file))) fs.unlink(tmp);
    return result;
}
export function awg_status(p) {
    const c=plan(p);
    return {ok:true,loaded:p.awgLoaded(),installed:{kmod:installed(p,c,kmod),tools:installed(p,c,tools),luci:installed(p,c,luci_name(c.board.version))},board:c.board,url_host:'github.com',job:last_job(p,'awg_install'),...availability(p,c),repo:null};
};
export function awg_install(p) {
    if (p.awgLoaded()) return {ok:true,unchanged:true};
    const c=plan(p); if (c.reason) return fail('unsupported',c.reason);
    return start_awg_job(p);
};
// Only invoked by the detached supervisor. No RPC-supplied path, URL or package name.
export function install_worker(p,dir) {
    const c=plan(p);
    if (c.reason) return fail('unsupported',c.reason);
    if (!trusted_dir(p,dir)) return fail('jobs_io','Недоступен закрытый каталог задания.');
    if (!p.hasDownloader()) return fail('download',noDownloader);
    const step=text=>fs.writefile(dir+'/step',text);
    // Пакет уже стоит, но модуль не загружен (обычно после перезагрузки): сначала просто грузим его.
    // Не вышло — ставим пакеты заново: прошивку могли обновить, и старый модуль не подходит к ядру.
    let loaded=false;
    if (installed(p,c,kmod)) {
        step('Загрузка установленного модуля…');
        loaded=p.command([p.modprobe,'amneziawg'],10,true).code===0 && p.awgLoaded();
    }
    if (!loaded) {
        step('Проверка релиза AmneziaWG…');
        const check=availability(p,c);
        if (check.available===false) return fail('unavailable',check.reason);
        // An inconclusive HEAD is not proof of absence. Try the bounded GET below.
        step('Обновление индекса пакетов…');
        if (p.command([c.manager,'update'],90,true).code!==0) return fail('index','Не удалось обновить индекс пакетов OpenWrt. Проверьте сеть и репозитории.');
        // Обязательные пакеты берутся из одного источника целиком: сборки разных авторов не смешиваем.
        // LuCI и перевод необязательны — без них туннели работают, только не видны в «Сети».
        const extra=installed(p,c,'luci-base') ? [luci_name(c.board.version),'luci-i18n-amneziawg-ru'] : [];
        let files=null;
        // Сначала источник, где пакет точно нашёлся: иначе 404 первого обходит все зеркала GitHub.
        const order=check.repo ? [check.repo,...filter(repos,r=>r!=check.repo)] : repos;
        for (let repo in order) {
            const got=[];
            for (let pkg in [kmod,tools]) {
                step('Скачивание '+pkg+'…');
                const file=dir+'/'+pkg+'.'+c.ext;
                if (!p.download(url(c,pkg,repo),file,45,false,true)) break;
                push(got,file);
            }
            if (length(got)<2) { for (let f in got) fs.unlink(f); continue; }
            for (let pkg in extra) {
                const file=dir+'/'+pkg+'.'+c.ext;
                if (p.download(url(c,pkg,repo),file,45,false,true)) push(got,file); else fs.unlink(file);
            }
            files=got; break;
        }
        if (!files) return fail('download','Не удалось скачать '+kmod+' и '+tools+' напрямую с GitHub (для модулей ядра зеркала не используются). Проверьте доступ к GitHub и наличие пакета в релизе для платы.');
        step('Установка пакетов…');
        const add=list=>p.command([c.manager,...(c.apk ? ['add','--allow-untrusted'] : ['install']),...list],180,true).code===0;
        const rejected='Пакетный менеджер отклонил установку. Проверьте совместимость ядра, свободное место и зависимости.';
        if (!add(files)) {
            // Как _awg_kmod_pin_bad / _awg_kmod_manual ZM: прошивка собрана не так, как официальная, и opkg
            // не пускает модуль из-за «kernel (= хеш)». Если модуль собран ровно под это ядро — ставим
            // его в обход проверки; иначе модуль всё равно не загрузится, и об этом говорим прямо.
            if (c.apk) return fail('install',rejected);
            const sim=p.packageInstall([c.manager,'install','--noaction',files[0]]);
            const pin=match(sim?.text ?? '',/kernel \(= *([^) ]+) *\)/)?.[1];
            if (!pin) return fail('install',rejected);
            const kv=p.kernelRelease(), kd=p.kmodKernel(files[0]);
            if (!kv || kd!==kv) return fail('kernel','Модуль AmneziaWG собран под ядро '+(kd ?? 'другой сборки')+', а у роутера '+(kv || 'другое')+': прошивка отличается от официальной OpenWrt '+c.board.version+'. Поставьте официальную прошивку этой версии.');
            step('Ядро прошивки собрано не как в официальной OpenWrt — ставим модуль в обход проверки версии ядра…');
            if (p.command([c.manager,'install','--force-depends',files[0]],180,true).code!==0 || !add(slice(files,1))) return fail('install',rejected);
        }
        step('Загрузка модуля ядра…');
        // Вывод modprobe не показываем: в журнал задания попадает только наш текст.
        let up=p.command([p.modprobe,'amneziawg'],10,true).code===0 && p.awgLoaded();
        const missing=up ? [] : filter(kdeps,d=>!installed(p,c,d));
        if (length(missing)) {
            step('Не хватает модулей ядра: '+join(', ',missing)+' — ставим…');
            if (add(missing)) up=p.command([p.modprobe,'amneziawg'],10,true).code===0 && p.awgLoaded();
        }
        if (!up)
            return fail('modprobe','Не удалось загрузить модуль AmneziaWG: модуль не подходит к ядру прошивки или сборка для платы неверная. Подробности: dmesg | grep -i amnezia');
    }
    const running=p.engine('running');
    if (running!==0 && running!==1 && running!==3) return fail('service','Модуль загружен, но не удалось проверить состояние службы Steer.');
    if (running===0) {
        step('Перезагрузка настроек Steer…');
        if (p.engine('reload')!==0) return fail('reload','Модуль загружен, но служба Steer не смогла перечитать настройки.');
    }
    return {ok:true};
};
