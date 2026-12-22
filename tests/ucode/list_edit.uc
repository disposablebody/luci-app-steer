'use strict';
import * as fs from 'fs';
import {methods as m,p,base,save,spec,manifest} from './fixture.uc';
import {parse_overlay,materialize} from 'steer_ui.list_edit';
// srs-read в фикстуре — подменяемый текст; остальные команды идут как есть.
let srs='a.example\nb.example\n192.0.2.0/24\n';
const run=p.command;
p.command=(argv,...args)=>argv[0]===p.cli && argv[1]==='srs-read' ? (srs==null ? {code:1,text:''} : {code:0,text:srs}) : run(argv,...args);
for (let d in ['lists','lists/core']) fs.mkdir(base+'/'+d,0o755);
save(base+'/lists/core/a.srs','SRSold');
const yt={srs:['lists/core/a.srs']};
save(spec,sprintf('%J',{version:2,lists:{yt},rules:[{name:'r',to:['yt'],out:'direct'}]}));

// Просмотр: домены и подсети исходника, поиск, отказ вне lists/.
let v=m.list_view({name:'yt',list:yt});
assert(v.ok && v.total.domains==2 && v.total.prefixes==1 && v.edit===null && v.domains[1]=='b.example' && v.prefixes[0]=='192.0.2.0/24',v);
v=m.list_view({name:'yt',list:yt,q:'B.EX'}); assert(v.found==1 && v.domains[0]=='b.example',v);
assert(m.list_view({name:'yt',list:{domains_file:['/etc/passwd']}}).code=='list_view');
assert(m.list_view({name:'../x',list:yt}).code=='invalid_args');
v=m.list_view({name:'n',list:{srs:['lists/none.srs']}}); assert(v.ok && v.missing[0]=='lists/none.srs',v);
srs=null; assert(m.list_view({name:'yt',list:yt}).code=='list_view'); srs='a.example\nb.example\n192.0.2.0/24\n';

// Правка: собранные файлы появляются при применении, исходник не меняется.
const edited={domains_file:['lists/ui-edit/yt.lst'],prefixes_file:['lists/ui-edit/yt.ip.lst']};
const ov={base:yt,add:['c.example','198.51.100.0/24'],remove:['a.example']};
let r=m.apply({rev:p.rev(),patch:[{op:'set',path:['lists','yt'],value:edited}],files:[{path:'lists/ui-edit/yt.json',text:sprintf('%J',ov)}]});
assert(r.ok,r);
assert(fs.readfile(base+'/lists/ui-edit/yt.lst')=='b.example\nc.example\n' && fs.readfile(base+'/lists/ui-edit/yt.ip.lst')=='192.0.2.0/24\n198.51.100.0/24\n');
assert(fs.readfile(base+'/lists/core/a.srs')=='SRSold');
v=m.list_view({name:'yt',list:edited});
assert(v.ok && v.edit.add[0]=='c.example' && v.edit.remove[0]=='a.example' && v.base.srs[0]=='lists/core/a.srs' && v.total.domains==2,v);
// Собранные файлы панель пишет сама; испорченные правки и файл вне lists/ — отказ.
r=m.apply({rev:p.rev(),patch:[],files:[{path:'lists/ui-edit/yt.json',text:sprintf('%J',ov)},{path:'lists/ui-edit/yt.lst',text:'x\n'}]});
assert(r.code=='file',r);
r=m.apply({rev:p.rev(),patch:[],files:[{path:'lists/ui-edit/yt.json',text:'{"base":{"srs":["/etc/passwd"]}}'}]});
assert(r.code=='file' && index(r.detail,'повреждены')>=0,r);

// Убирается строка исходника как есть: регистр, IPv6 и чужой формат не мешают.
save(base+'/lists/raw.lst','Example.COM\nfull:exact.net\n2001:DB8::/32\nplain.org\n');
{
    const o=parse_overlay(p,sprintf('%J',{base:{domains_file:['lists/raw.lst']},add:[],remove:['Example.COM','full:exact.net','2001:DB8::/32']}));
    const b=materialize(p,o,rel=>p.target(rel),5);
    assert(b.domains=='plain.org\n' && b.prefixes=='192.0.2.255/32\n',b);
}

// Обновление каталога: исходник новый, добавленное и удалённое сохраняются; пустая часть — заглушка.
save(base+'/manifest',sprintf('%J',manifest));
srs='a.example\nb.example\nd.example\n';
const f=m.fetch_lists();
assert(f.ok && !length(f.failed) && f.updated>=2,f);
assert(fs.readfile(base+'/lists/core/a.srs')=='SRSfixture');
assert(fs.readfile(base+'/lists/ui-edit/yt.lst')=='b.example\nd.example\nc.example\n',fs.readfile(base+'/lists/ui-edit/yt.lst'));
assert(fs.readfile(base+'/lists/ui-edit/yt.ip.lst')=='198.51.100.0/24\n');
save(base+'/lists/ui-edit/yt.json',sprintf('%J',{...ov,add:[]}));
assert(m.fetch_lists().ok && fs.readfile(base+'/lists/ui-edit/yt.ip.lst')=='192.0.2.255/32\n');

// Источник каталога: свой манифест https, сброс к исходному.
const def=m.catalog().default_source;
assert(m.catalog().source==def && index(def,'https://github.com/splify2/')===0);
assert(m.lists_source({url:'http://mirror.test/lists.json'}).code=='invalid_args');
r=m.lists_source({url:'https://github.com/me/lists/releases/latest/download/lists.json'});
assert(r.ok && r.source=='https://github.com/me/lists/releases/latest/download/lists.json' && m.catalog().source==r.source,r);
assert(m.fetch_lists().ok,'свой источник скачивается');
r=m.lists_source({reset:true}); assert(r.ok && r.source==def && !fs.lstat(base+'/ui-lists-source.json'),r);
print('Lists: view, edits kept across catalog updates, catalog source: OK\n');
