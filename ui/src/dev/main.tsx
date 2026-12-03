import { mount } from '../index'
import { bridge } from './mock'
mount(document.getElementById('view')!, bridge)
