'use strict';
import * as fs from 'fs';
import {decode,fail,MiB,core_version,since} from 'steer_ui.platform';
import {cleanup,private_file,referenced,remember,token} from 'steer_ui.drafts';

const bad=()=>fail('invalid_args','Нужна одна ссылка vpn:// до 1 МиБ или один файл .conf до 256 КиБ.');
const io=()=>fail('file','Не удалось сохранить импорт. Проверьте свободное место и права каталогов awg и sub.');
function random_id() { return replace(trim(fs.readfile('/proc/sys/kernel/random/uuid',40) ?? ''),/-/g,''); }
function refused(r) {
    // Match known reasons only. Never return stdout, stderr or a field from the profile.
    const msg=r.text ?? '';
    if (match(msg,/ключ подписки Amnezia/))
        return fail('subscription','Это ключ подписки Amnezia. Экспортируйте конфигурацию подключения AmneziaWG в приложении Amnezia и импортируйте её.');
    if (match(msg,/повреждена ссылка/)) return fail('link','Ссылка AmneziaVPN повреждена. Скопируйте её целиком.');
    if (match(msg,/нет контейнеров|нет клиентского профиля/))
        return fail('profile','Нет клиентского профиля. Экспортируйте конфигурацию подключения в приложении Amnezia.');
    const proto=match(msg,/протокол (OpenVPN|Cloak|IKEv2|SOCKS5?|MTProxy|SFTP|Telemt|TProxy|Tor|DNS|Trojan|VMess|HTTP|Hysteria|WireGuard)( в Xray)? не поддерживается/);
    if (proto || match(msg,/не поддерживается/))
        return fail('unsupported',(proto ? proto[1] : 'Один из протоколов')+' не поддерживается. Экспортируйте отдельно AWG, WireGuard, VLESS или Shadowsocks.');
    if (match(msg,/неполный профиль/)) return fail('profile','Проверьте данные Xray. Нужен полный профиль VLESS или Shadowsocks.');
    if (r.code===124 || r.code===137) return fail('timeout','Истекло время проверки профиля.');
    return r.code===2 ? fail('import','Steer отклонил профиль. Проверьте ключи, настройки AmneziaWG или WireGuard и состав экспорта.') : io();
}
function parse(p,data,dir) {
    const r=p.amnezia(data,dir);
    if (r.code!==0) return refused(r);
    const raw=decode(r.text)?.outputs, outputs=[];
    if (type(raw)!='object' || !length(keys(raw)) || length(keys(raw))>32) return io();
    for (let i=1;i<=length(keys(raw));i++) {
        const name='amnezia-'+i, o=raw[name], awg=o?.kind==='awg';
        if (type(o)!='object' || (awg ? 'protocol' in o :
            o.kind!=='tunnel' || index(['vless','shadowsocks'],o.protocol)<0)) return io();
        const field=awg ? 'conf' : 'subscription';
        if (dir) {
            const path=dir+'/'+name+(awg ? '.conf' : '.sub');
            if (o[field]!==path || !private_file(p,path,awg ? 262144 : MiB)) return io();
        }
        push(outputs,awg ? {kind:'awg'} : {kind:'tunnel',protocol:o.protocol});
    }
    return {ok:true,outputs};
}
export function amnezia(p,s,a,preview) {
    if (!since(core_version(p),7)) return fail('upgrade','Для импорта AmneziaVPN нужен Steer от 2.7.0.');
    const data=a?.data, drafts=a?.drafts;
    if (type(data)!='string' || !length(data) || length(data)>MiB || index(data,chr(0))>=0 ||
        (index(trim(data),'vpn://')!==0 && (length(data)>262144 || !match(data,/\[Interface\]/i)))) return bad();
    if (preview) return parse(p,data,null);
    if (type(drafts)!='array' || !length(drafts) || length(drafts)>32) return bad();
    const seen={};
    for (let id in drafts) {
        if (!token(id) || seen[id]) return bad();
        seen[id]=true;
    }
    const key=random_id(), dir=p.base+'/.steer-ui-az-'+key;
    if (!token(key) || !p.target('awg/probe',[]) || !fs.mkdir(dir,448)) return io();
    const marked=[];
    let result;
    try {
        result=parse(p,data,dir);
        if (result.ok) {
            if (length(result.outputs)!=length(drafts)) die('count');
            const refs=referenced(p,s.spec ?? {});
            for (let i=0;i<length(drafts);i++) {
                const o=result.outputs[i], awg=o.kind=='awg', ext=awg ? '.conf' : '.sub';
                const src=dir+'/amnezia-'+(i+1)+ext, id=random_id();
                const rel=(awg ? 'awg/' : 'sub/')+'az-'+id+ext, dst=p.target(rel,[]);
                if (!token(id) || !dst || refs[dst] || fs.lstat(dst) || !remember(p,drafts[i],rel,src,true)) die('file');
                push(marked,drafts[i]);
                if (!p.createLink(src,dst)) die('file');
                o[awg ? 'conf' : 'subscription']=rel;
            }
        }
    } catch (_) { result=io(); }
    for (let f in (fs.lsdir(dir) ?? [])) fs.unlink(dir+'/'+f);
    fs.rmdir(dir);
    if (!result.ok && length(marked)) cleanup(p,s,{drafts:marked},true);
    return result;
};
