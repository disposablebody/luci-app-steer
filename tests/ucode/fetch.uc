'use strict';
import * as fs from 'fs';
import {adapter} from 'steer_ui.platform';
const dir=getenv('FIX'), file=dir+'/package', root='https://private.example/SECRET/';
const opts={curl:dir+'/curl',fetch:dir+'/uclient-fetch',wget:dir+'/wget'};
const p=adapter(opts);
function probe(path,expected) {
    const r=p.head(root+path);
    assert((r.code===0 ? int(r.text) : 0)==expected && index(sprintf('%J',r),'SECRET')<0,r);
}
assert(p.download(root+'ok',file,3) && fs.readfile(file)=='uclient-fetch');
for (let name in ['partial','empty','oversize']) assert(!p.download(root+name,file,3) && !fs.stat(file));
assert(!p.download('http://private.example/plain',file,3) && !p.download(root+'ok',file,0));
assert(p.head('http://private.example/plain').code!==0);
probe('ok',200); probe('missing',404); probe('not-found',404); probe('offline?code=404',0);
fs.writefile(opts.curl,'not executable'); fs.unlink(opts.fetch);
assert(p.download(root+'ok',file,3) && fs.readfile(file)=='wget');
probe('missing',404);
fs.unlink(opts.wget);
assert(!p.hasDownloader() && !p.download(root+'ok',file,3)); probe('ok',0);
print('HTTPS downloads and private spider probes without curl: OK\n');
