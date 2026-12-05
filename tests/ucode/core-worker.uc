'use strict';
import {p} from './core-platform.uc';
import {install_worker} from 'steer_ui.core';
const r=install_worker(p,ARGV[0]); printf('%J\n',r); exit(r.ok ? 0 : 1);
