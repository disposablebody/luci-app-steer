'use strict';
import {p} from './update-platform.uc';
import {update_worker} from 'steer_ui.update';
const r=update_worker(p,ARGV[0],ARGV[1]); printf('%J\n',r); exit(r.ok ? 0 : 1);
