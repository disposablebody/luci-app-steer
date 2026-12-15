'use strict';
import {fail,local_text,core_version,since} from 'steer_ui.platform';
import {awg_draft} from 'steer_ui.drafts';

const fields={
    Jc:'num',Jmin:'num',Jmax:'num',S1:'num',S2:'num',S3:'num',S4:'num',
    H1:'header',H2:'header',H3:'header',H4:'header',
    I1:'cps',I2:'cps',I3:'cps',I4:'cps',I5:'cps',
    HeaderProtectionKey:'key',RandomTrailers:'bool',DisableCookies:'bool',
    ContentPaddingAddition:'range',RekeyAfterTime:'range',RekeyTimeout:'range',
    RejectAfterTime:'range',KeepaliveTimeout:'range',MaxHandshakeAttempts:'range'
};
const peer={PersistentKeepalive:'range',AdvancedSecurity:'bool',RelayKey:'key',RelayPath:'hex'};
const canonical={};
for (let key in keys({...fields,...peer})) canonical[lc(key)]=key;
const upgrade=()=>fail('upgrade','Для этих настроек нужен Steer от 2.7.0.');
export function check_awg(p,before,after) {
    let changed=false;
    for (let name in keys(after.outputs ?? {})) {
        const o=after.outputs[name], prev=before.outputs?.[name];
        if (o?.kind!='awg' || !('userspace' in o) ||
            (prev?.kind=='awg' && 'userspace' in prev && prev.userspace===o.userspace)) continue;
        if (index(['auto','required','off'],o.userspace)<0) return fail('invalid_args','Выберите auto, required или off для AWG.');
        changed=true;
    }
    return changed && !since(core_version(p),7) ? upgrade() : null;
};
function relative(p,name,o) {
    if (o?.kind!=='awg') return null;
    let path=o.conf ?? 'awg/'+name+'.conf';
    if (type(path)!='string') return null;
    if (index(path,p.base+'/')===0) path=substr(path,length(p.base)+1);
    path=replace(path,/^\.\//,'');
    return index(path,'awg/')===0 && p.target(path) ? path : null;
}
function valid(key,v,kind) {
    if (!kind || type(v)!='string' || index(v,chr(0))>=0 || match(v,/[[:cntrl:]#]/)) return false;
    if (!length(v)) return true;
    if (kind=='key') return !!match(v,/^[a-zA-Z0-9+\/]{43}=$/);
    if (kind=='hex') return !!match(v,/^([0-9a-fA-F]{2}){1,64}$/);
    if (kind=='cps') return length(v)<16384 && !!match(v,/<[^<>]+>/);
    if (kind=='bool') return index(['true','false'],v)>=0;
    if (key=='PersistentKeepalive' && v=='off') return true;
    const m=match(v,/^([0-9]{1,10})(-([0-9]{1,10}))?$/);
    if (!m || (m[3] && kind=='num')) return false;
    const low=int(m[1],10), high=int(m[3] ?? m[1],10);
    return low<=high && high<=(kind=='header' ? 4294967295 : 65535);
}
// Section zero holds Interface, 1..8 are peers in file order. Re-emit untouched
// lines verbatim. PrivateKey, PresharedKey and PublicKey never enter the view.
function profile(text,changes) {
    if (!text || index(text,chr(0))>=0) return null;
    const sections=[], lines=[];
    let i=-1;
    for (let line in split(text,'\n')) {
        const field=trim(split(line,'#')[0]);
        if (index(field,'[')===0) {
            i++;
            if (i>8 || lc(field)!=(i ? '[peer]' : '[interface]')) return null;
            push(sections,{}); push(lines,line);
            const patch=changes?.[i], schema=i ? peer : fields;
            if (changes && type(patch)!='object') return null;
            for (let key in keys(patch ?? {})) {
                if (!valid(key,patch[key],schema[key])) return null;
                if (length(patch[key])) push(lines,key+' = '+patch[key]);
            }
            continue;
        }
        const eq=index(field,'='), key=eq>0 ? canonical[lc(trim(substr(field,0,eq)))] : null;
        const kind=key && (i ? peer : fields)[key];
        if (i>=0 && kind) {
            let v=trim(substr(field,eq+1));
            if (kind=='bool') v=index(['true','on','yes','1'],lc(v))>=0 ? 'true' : 'false';
            if (kind=='key' || kind=='hex') v='***';
            else if (!valid(key,v,kind)) v='***';
            sections[i][key]=v;
            if (changes && key in changes[i]) continue;
        }
        push(lines,line);
    }
    if (i<1 || (changes && length(changes)!=length(sections))) return null;
    return {sections,text:join('\n',lines)};
}
export function awg_options(p,s,a) {
    if (!since(core_version(p),7)) return upgrade();
    if (type(a?.out)!='string' || !match(a.out,/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,62}$/) ||
        index(a.out,chr(0))>=0 || ('draft' in a && type(a.draft)!='string'))
        return fail('invalid_args','Проверьте имя выхода.');
    const path=a.draft ? awg_draft(p,a.draft) : relative(p,a.out,s.spec?.outputs?.[a.out]);
    if (!path) return {ok:true,editable:false};
    const file=p.target(path), rev=p.sha(file), v=profile(local_text(file,262144));
    if (!v || !rev || p.sha(file)!==rev || p.rev()!==s.rev) return {ok:true,editable:false};
    return {ok:true,editable:true,path,rev,sections:v.sections};
};
export function patch_awg(p,spec,f) {
    if (!since(core_version(p),7) || type(f.awg)!='array' || !length(f.awg) || length(f.awg)>9 ||
        !length(filter(keys(spec.outputs ?? {}),name=>relative(p,name,spec.outputs[name])===f.path))) die('file');
    const file=p.target(f.path);
    if (!file || !f.rev || p.sha(file)!==f.rev) die('conflict');
    const v=profile(local_text(file,262144),f.awg);
    if (!v || length(v.text)>262144) die('patch');
    return v.text;
};
