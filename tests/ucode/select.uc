'use strict';
import * as fs from 'fs';
import {methods as m,p,base,save,spec} from './fixture.uc';
const last=base+'/last-select', outputs={plain:{kind:'interface'}};
for (let pick in ['manual','order','latency','balance','default'])
    outputs[pick]={kind:'group',members:['plain'],...(pick=='default' ? {} : {pick})};
save(spec,sprintf('%J',{version:2,outputs}));
for (let group in ['order','latency','default','manual']) {
    assert(m.select({group,member:'plain'}).ok && fs.readfile(last)==group+'\nplain\n');
    if (group!='manual') assert(m.select({group,auto:true}).ok && fs.readfile(last)==group+'\n--auto\n');
}
fs.unlink(last);
for (let a in [{group:'plain',auto:true},{group:'manual',auto:true},{group:'balance',member:'plain'},
    {group:'absent',auto:true},{group:'latency',member:'order'},{group:'order',member:'--auto'},
    {group:'order',auto:true,member:'plain'},{group:'order',auto:'true'},{group:'order',auto:false},{group:'order'}])
    assert(m.select(a).code=='invalid_args',a);
const lock=p.lock(); assert(m.select({group:'order',auto:true}).code=='busy'); lock.close();
p.packages=()=>({installed:true}); assert(m.select({group:'order',auto:true}).code=='readonly');
p.packages=()=>({installed:false}); assert(!fs.stat(last)); save(base+'/reject-select','1');
const r=m.select({group:'order',auto:true}); assert(!r.ok && r.code=='select' && r.detail=='refused');
print('RPC select: membership, pin/auto, lock, readonly and ctl refusal: OK\n');
