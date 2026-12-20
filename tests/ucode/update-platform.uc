'use strict';
import * as fs from 'fs';
import {adapter} from 'steer_ui.platform';
const f=getenv('FIX');
export const p=adapter({uiState:f+'/ui-state',base:f+'/etc-steer',runtime:f+'/jobs',cli:f+'/steer',owner:fs.stat(f).uid,
    releaseFile:f+'/release',updateWorker:f+'/worker',coreWorker:f+'/core-install',
    apk:f+'/apk',opkg:f+'/opkg',fetch:f+'/fetch',rpcdInit:f+'/rpcd',init:f+'/init',engineSettleMs:10,jobSeconds:20,sha:'/usr/bin/sha256sum',ghMirrors:['https://mirror.test/']});
p.packages=()=>({installed:false}); p.objects=()=>[]; p.residue=()=>false;
