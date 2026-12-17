import { mount } from '../index'
import { bridge } from './mock'
if (new URLSearchParams(location.search).has('recheck')) sessionStorage.setItem('steer-ui:section','recheck')
if (new URLSearchParams(location.search).has('z2')) sessionStorage.setItem('steer-ui:section','zapret2')
/* ?pwa — подача мобильного приложения (/mobile/): своя шапка и боковое меню. */
mount(document.getElementById('view')!, bridge, new URLSearchParams(location.search).has('pwa') ? { pwa: { logout: () => {} } } : undefined)
