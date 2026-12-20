'use strict';
import * as fs from 'fs';
import {adapter} from 'steer_ui.platform';
const base=getenv('FIX');
export const p=adapter({uiState:base+'/ui-state',base,runtime:base+'/jobs',cli:getenv('FAKE_STEER'),sha:'/usr/bin/sha256sum',owner:fs.stat(base).uid,
    releaseFile:base+'/release',awgModule:base+'/module',awgWorker:base+'/worker',
    apk:base+'/apk',opkg:base+'/opkg',init:base+'/init',curl:base+'/curl',fetch:base+'/fetch',wget:base+'/wget',modprobe:base+'/modprobe'});
p.board=()=>json(fs.readfile(base+'/board')); // system.board reply's release object
p.packages=()=>({installed:false}); p.objects=()=>[]; p.residue=()=>false;
