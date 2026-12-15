'use strict';
import * as fs from 'fs';
import {methods as m,p,save,spec} from './fixture.uc';
const exec=p.exec, args=[];
let version='2.7.0', code=0;
const real={name:'example.net',ip:'192.0.2.7',family:4,source:'real-ip',ttl:10,backend:null,channel:'Канал 1',out:'vpn',unknown:'NEVER'};
const fake={name:'fake.test',ip:'fdfe:dcba:9876::1',family:6,source:'fake-ip',ttl:null,backend:'2001:db8::1',channel:null,out:null};
let page={schema:1,running:true,entries:[real,fake],next:'f9',secret:'NEVER'};
p.exec=a=>{
    if (a[0]=='version') return {code:0,text:sprintf('%J',{core:version})};
    assert(a[0]=='dns-map'); push(args,a);
    return {code,text:code ? page : sprintf('%J',page)};
};
function query(a) {
    const r=m.dns_map(a);
    assert(index(sprintf('%J',r),'NEVER')<0); return r;
}
save(spec,'{"version":2}');
version='2.6.0'; assert(query({}).code=='upgrade');
version='2.7.0'; save(spec,'{"version":2,"dns":{"export_map":false}}'); assert(query({}).code=='dnsmap.disabled');
save(spec,'{"version":2}');
for (let a in [{limit:129},{limit:0},{limit:'12'},{ip:'fe80:::1'},{ip:'--help'},{channel:'a\nb'},{channel:'--spec'},{cursor:';id'},{name:'a..b'},{name:'A'+chr(0)+'b'}])
    assert(query(a).code=='invalid_args',a);
assert(!length(args));
let r=query({name:'Example.net.',ip:'2001:db8::1',channel:'Канал 1',limit:2});
assert(r.ok && length(r.entries)==2 && r.entries[1].backend=='2001:db8::1' && r.next=='f9',r);
assert(join('|',args[0])=='dns-map|--limit|2|--name|Example.net|--ip|2001:db8::1|--channel|Канал 1');
page.entries=[]; page.next='r10'; r=query({cursor:'f9'});
assert(r.ok && !length(r.entries) && r.next=='r10' && args[1][-1]=='f9');
page.next=null; page.running=false; assert(query({}).running===false);
page.running=true;
for (let invalid in [{family:6},{source:'unknown'},{ip:'1.2.3'},{ttl:null},{backend:'1.1.1.1'}]) {
    page.entries=[{...real,...invalid}]; assert(query({}).code=='dnsmap');
}
page.schema=2; page.entries=[]; assert(query({}).code=='dnsmap');
code=1; page='NEVER dnsmap.disabled'; assert(query({}).code=='dnsmap.disabled');
page='NEVER'; assert(query({}).code=='dnsmap');
print('DNS map: filters, version, opt-out, cursors and schema: OK\n');
