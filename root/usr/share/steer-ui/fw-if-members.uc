// Resolve output devices and mesh source zones against one netifd snapshot.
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
if (ARGV[1] == 'spec') {
    const spec = json(read('spec'));
    if (type(spec) != 'object' || ('dns' in spec && type(spec.dns) != 'object') ||
        (spec.dns && 'mesh_clients' in spec.dns && type(spec.dns.mesh_clients) != 'bool'))
        die('Invalid dns.mesh_clients');
    print(spec.dns?.mesh_clients === true ? 'true' : 'false');
    exit(0);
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

if (ARGV[1] == 'true') {
    const mesh = dev => type(dev) == 'string' && match(dev, /^(tailscale|zt)[A-Za-z0-9_.-]*$/);
    const netdevs = {}, present = {}, zoned = {}, seen = {};
    const links = fs.lsdir(ARGV[2]);
    if (type(links) != 'array') die('Cannot list network devices');
    for (let dev in links) if (mesh(dev)) present[dev] = true;
    for (let iface in interfaces) {
        // fw4 matches the L3 device of a logical network when available.
        const dev = iface.l3_device ?? iface.device;
        if (mesh(dev)) present[dev] = netdevs[iface.interface] = dev;
    }
    const zones = split(read('zones'), chr(0));
    for (let i = 0; i + 2 < length(zones); i += 3) {
        const name = zones[i], networks = zones[i + 1], selectors = zones[i + 2];
        if (!match(name, /^[A-Za-z_.][A-Za-z0-9\/_.-]*$/) || seen[name]) continue;
        seen[name] = true; // fw4 ignores subsequent zones of the same name.
        let found = false;
        for (let net in split(trim(networks), /\s+/)) {
            const dev = netdevs[net];
            if (dev) zoned[dev] = found = true;
        }
        for (let selector in split(trim(selectors), /\s+/)) {
            // Only explicit mesh selectors qualify, not generic or inverted wildcards.
            const prefix = replace(selector, /[+*]$/, '');
            if (!mesh(prefix)) continue;
            found = true;
            for (let dev in present)
                if (dev == prefix || (selector != prefix && index(dev, prefix) == 0)) zoned[dev] = true;
        }
        if (found && name != 'lan') print(hexenc(name), ' ', name, '\n');
    }
    for (let dev in sort(keys(present))) {
        if (!zoned[dev]) warn(`steer-ui: mesh-интерфейс ${dev} не входит ни в одну исходную зону firewall.\n`);
    }
}
