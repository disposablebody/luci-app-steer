import { mount } from '../index'
import { bridge } from './mock'
if (new URLSearchParams(location.search).has('recheck')) sessionStorage.setItem('steer-ui:section','recheck')
mount(document.getElementById('view')!, bridge)
