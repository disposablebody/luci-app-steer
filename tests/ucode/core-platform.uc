'use strict';
import * as fs from 'fs';
import {adapter} from 'steer_ui.platform';
const f=getenv('FIX');
export const p=adapter({uiState:f+'/ui-state',base:f+'/etc-steer',coreLib:f+'/lib-steer',runtime:f+'/jobs',cli:f+'/steer',owner:fs.stat(f).uid,
    releaseFile:f+'/release',coreWorker:f+'/worker',apk:f+'/apk',opkg:f+'/opkg',init:f+'/init',fetch:f+'/fetch'});
p.packages=()=>({installed:false}); p.objects=()=>[]; p.residue=()=>false;
