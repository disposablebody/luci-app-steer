// Resolve kind: interface devices against one netifd snapshot and the foreign zones.
'use strict';
import * as fs from 'fs';
function read(name) {
    const text = fs.readfile(ARGV[0] + '/' + name);
    if (text == null) die('Cannot read ' + name);
    return text;
}
function words(name) {
    const result = {};
    for (let word in split(trim(read(name)), /\s+/)) if (word) result[word] = true;
    return result;
}
const interfaces = json(read('dump')).interface;
if (type(interfaces) != 'array') die('Invalid netifd dump');
const covered = words('covered-devices'), assigned = words('covered-networks');
covered.lo = assigned.loopback = true;
const names = {};
for (let iface in interfaces) {
    const name = iface.interface;
    if (type(name) != 'string' || !length(name)) die('Missing netifd interface name');
    for (let dev in [iface.l3_device, iface.device]) {
        if (!dev) continue;
        if (assigned[name]) covered[dev] = true;
        (names[dev] ??= {})[name] = iface.l3_device || dev;
    }
}
const networks = {}, devices = {};
for (let dev in words('netifd')) {
    if (covered[dev]) continue;
    let found = false;
    for (let name, l3 in names[dev]) {
        // A network entry must not pull a protected L3 device into our zone.
        if (covered[l3]) continue;
        if (!match(name, /^[A-Za-z0-9_.-]+$/)) die('Invalid netifd interface name');
        networks[name] = found = true;
    }
    if (!found) devices[dev] = true;
}
print(join(' ', sort(keys(networks))), '\n', join(' ', sort(keys(devices))), '\n');
