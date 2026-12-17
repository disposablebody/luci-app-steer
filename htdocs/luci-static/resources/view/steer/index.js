'use strict';
'require view';
'require rpc';

var bundle;
var methodArgs = {
	dns_map: ['name', 'ip', 'channel', 'limit', 'cursor'], awg_options: ['out', 'draft'],
	amnezia_preview: ['data'], amnezia_import: ['data', 'drafts'], amnezia_cleanup: ['drafts'],
	xsteer_pending: [], xsteer_status: ['out'], xsteer_nodes: ['out'], xsteer_import: ['out', 'data', 'pin', 'draft'], xsteer_enroll: ['out', 'draft'], xsteer_cleanup: ['drafts'], xsteer_rebuild: ['out', 'rev'], xsteer_select: ['out', 'choice', 'rev'], xsteer_probe: ['out'],
	xsteer_sub_import: ['out', 'url', 'draft'], xsteer_sub_status: ['out', 'refresh'], xsteer_sub_reenroll: ['out', 'rev'],
	zm_migrate_scan: [], zm_migrate_preview: [], zm_migrate_apply: ['plan', 'confirm'], zm_migrate_undo: ['backup', 'confirm'],
	recheck_status: [], recheck_catalog: ['scope', 'label'], recheck_forget: ['output'],
	recheck_set: ['enabled', 'wan', 'strict', 'persist', 'watch_active', 'cache_limit', 'family_limit', 'predict_limit', 'resources', 'catalog_priors', 'catalog_label'],

	core_status: [], core_install: [], update_status: ['force'], update_run: ['target'], awg_status: [], awg_install: [], state: [], live: [], diag: [], nodes: ['out'], explain: ['target'], dns_log: [], catalog: [],
	node_settings: ['out'], plugin_status: [], plugin_update: ['id'], plugin_migrate: [], plugin_install: ['id'], plugin_remove: ['id'], plugin_job: ['job'], plugin_get: ['id'], warp: ['cmd', 'args'], apply: ['rev', 'patch', 'files'],
	plugin_set: ['id', 'settings'], select: ['group', 'member', 'auto'], subs: [], sub_set: ['path', 'every'], sub_refresh: ['path'], fetch_lists: [], engine: ['action']
};

function loadBundle() {
	if (!bundle) {
		var script = E('script', { src: L.resource('steer-ui/app.js') + '?v=@STEER_ASSET_VERSION@', async: true });
		var style = E('link', { rel: 'stylesheet', href: L.resource('steer-ui/app.css') + '?v=@STEER_ASSET_VERSION@' });
		function load(node) {
			return new Promise(function(resolve, reject) {
				node.onload = resolve;
				node.onerror = reject;
				document.head.appendChild(node);
			});
		}
		bundle = Promise.all([load(script), load(style)]).then(function() {
			if (!window.SteerLuci || typeof window.SteerLuci.mount !== 'function')
				throw new Error('Steer bundle did not register');
			return window.SteerLuci.mount;
		}).catch(function(error) {
			script.remove(); style.remove(); bundle = null;
			throw error;
		});
	}
	return bundle;
}

// Splash: drawn by this small view file before the bundle arrives, so the page
// never sits on LuCI's grey spinner. The app removes it after the first state.
var splashCss = '.sr-splash{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;min-height:60vh;' +
	'font:500 15px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;color:#71717a;transition:opacity .2s ease}' +
	'.sr-splash.out{opacity:0;pointer-events:none}' +
	'.sr-splash svg{width:72px;height:72px}' +
	'.sr-splash rect{fill:#f4f4f5;stroke:rgba(23,23,23,.1);opacity:0;animation:sr-tile .25s ease-out forwards}' +
	'.sr-splash path{stroke:#5e72e4;stroke-dasharray:1;stroke-dashoffset:1;animation:sr-draw .6s cubic-bezier(.32,.72,0,1) .12s forwards}' +
	'.sr-splash .bar{width:96px;height:2px;border-radius:1px;background:rgba(113,113,122,.18);overflow:hidden;opacity:0;animation:sr-tile .2s ease-out .7s forwards}' +
	'.sr-splash .bar i{display:block;width:40%;height:100%;background:#5e72e4;animation:sr-run 1.1s ease-in-out .7s infinite}' +
	'.sr-splash.dark{color:#a1a1aa}.sr-splash.dark rect{fill:#232325;stroke:rgba(237,237,237,.08)}' +
	'@keyframes sr-tile{to{opacity:1}}@keyframes sr-draw{to{stroke-dashoffset:0}}' +
	'@keyframes sr-run{from{transform:translateX(-100%)}to{transform:translateX(250%)}}' +
	'@media (prefers-reduced-motion:reduce){.sr-splash rect,.sr-splash path,.sr-splash .bar,.sr-splash .bar i{animation:none;opacity:1;stroke-dashoffset:0}}';

function darkPage() {
	var m = (getComputedStyle(document.body).backgroundColor || '').match(/\d+(\.\d+)?/g);
	if (m && m.length >= 3 && !(m.length >= 4 && +m[3] === 0)) return (m[0] * 299 + m[1] * 587 + m[2] * 114) / 1000 < 128;
	return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

function splash() {
	if (!document.getElementById('sr-splash-css')) document.head.appendChild(E('style', { id: 'sr-splash-css' }, splashCss));
	var ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
	svg.setAttribute('viewBox', '0 0 160 160'); svg.setAttribute('aria-hidden', 'true');
	var rect = document.createElementNS(ns, 'rect');
	[['x', 4], ['y', 4], ['width', 152], ['height', 152], ['rx', 36], ['stroke-width', 2]].forEach(function(a) { rect.setAttribute(a[0], a[1]); });
	var path = document.createElementNS(ns, 'path');
	[['d', 'M112 34 H78 a22 22 0 0 0 0 44 h4 a22 22 0 0 1 0 44 H44'], ['pathLength', 1], ['fill', 'none'], ['stroke-width', 16], ['stroke-linecap', 'round']]
		.forEach(function(a) { path.setAttribute(a[0], a[1]); });
	svg.appendChild(rect); svg.appendChild(path);
	return E('div', { 'class': 'sr-splash' + (darkPage() ? ' dark' : ''), role: 'status', 'aria-label': 'SteerUI загружается' },
		[svg, E('div', { 'class': 'bar' }, E('i'))]);
}

return view.extend({
	handleSave: null,
	handleSaveApply: null,
	handleReset: null,
	// Do not make LuCI wait for the bundle: render the splash at once and mount later.
	load: function() { return { bundle: loadBundle() }; },
	render: function(data) {
		var node = E('div'), cover = splash(), mount = null;
		node.appendChild(cover);
		data.bundle.then(function(m) {
			mount = m;
			if (node.isConnected && !dispose) dispose = mount(node, bridge);
		}, function() {
			cover.replaceWith(E('p', { 'class': 'alert-message error' }, _('Unable to load Steer UI assets.')));
		});
		var bridge = {};
		Object.keys(methodArgs).forEach(function(method) {
			var keys = methodArgs[method];
			var migration = method === 'zm_migrate_apply' || method === 'zm_migrate_undo';
			var longCall = migration || method.indexOf('amnezia_') === 0 || method.indexOf('xsteer_') === 0 || ['zm_migrate_preview', 'sub_refresh', 'core_status', 'core_install', 'update_status', 'awg_status', 'awg_install'].indexOf(method) >= 0;
			var call = rpc.declare({ object: 'steer-ui', method: method, params: keys, reject: true, nobatch: longCall });
			bridge[method] = function(args) {
				var values = keys.map(function(key) { return args && args[key]; });
				if (!longCall || !L.env) return call.apply(null, values);
				// LuCI reads rpctimeout synchronously when starting an unbatched request.
				// Leave the rest of the panel (including polling) at its own timeout.
				var timeout = L.env.rpctimeout;
				L.env.rpctimeout = Math.max(timeout || 0, migration ? 180 : 65);
				try { return call.apply(null, values); }
				finally { if (timeout === undefined) delete L.env.rpctimeout; else L.env.rpctimeout = timeout; }
			};
		});
		var access = rpc.declare({ object: 'session', method: 'access', params: ['scope', 'object', 'function'], reject: true });
		bridge.write_access = function(args) {
			var method = args && args.method;
			return L.env ? access('ubus', 'steer-ui', ['engine', 'amnezia_preview', 'amnezia_import', 'amnezia_cleanup', 'xsteer_import', 'xsteer_enroll', 'xsteer_select', 'xsteer_probe', 'xsteer_rebuild', 'xsteer_cleanup', 'xsteer_sub_import', 'xsteer_sub_reenroll', 'zm_migrate_apply', 'zm_migrate_undo', 'core_install', 'plugin_update', 'plugin_migrate', 'update_run', 'awg_install', 'sub_set', 'sub_refresh', 'recheck_set', 'recheck_forget'].indexOf(method) >= 0 ? method : 'apply') : undefined;
		};
		var dispose;
		var observer = new MutationObserver(function() {
			if (node.isConnected && !dispose && mount) dispose = mount(node, bridge);
			else if (!node.isConnected && dispose) cleanup();
		});
		function cleanup() {
			observer.disconnect();
			window.removeEventListener('pagehide', onHide);
			if (dispose) dispose();
		}
		function onHide(event) { if (!event.persisted) cleanup(); }
		observer.observe(document.body, { childList: true, subtree: true });
		window.addEventListener('pagehide', onHide);
		return node;
	}
});
