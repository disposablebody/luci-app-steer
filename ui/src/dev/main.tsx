import { mount } from '../index'
import { bridge } from './mock'
if (new URLSearchParams(location.search).has('recheck')) sessionStorage.setItem('steer-ui:section','recheck')
if (new URLSearchParams(location.search).has('z2')) sessionStorage.setItem('steer-ui:section','zapret2')
if (new URLSearchParams(location.search).has('remote')) sessionStorage.setItem('steer-ui:section','remote')
/* ?pwa — подача мобильного приложения (/mobile/): своя шапка и боковое меню. ?outside — то же снаружи (удалённый доступ). */
const q = new URLSearchParams(location.search)
mount(document.getElementById('view')!, bridge, q.has('pwa') || q.has('outside') ? { pwa: { logout: () => {} }, remote: q.has('outside') } : undefined)
