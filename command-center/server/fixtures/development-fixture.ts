import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { LocalExecutionHistory } from '../../../dist/src/history.js';
import { LocalAccess } from '../local-access.js';
import { ChangeService } from '../changes.js';
import { DevelopmentService } from '../development.js';
import { GitService } from '../git-service.js';
import type { DevelopmentHost, DevelopmentRequest } from '../development-contracts.js';
export const request: DevelopmentRequest={workflowId:'offline-development',proposalTaskId:'develop',reviewTaskId:'review',sourcePaths:['answer.mjs'],checkId:'answer',limits:{maxRequests:4,maxOutputTokens:1024,runTimeoutMs:10000,taskTimeoutMs:3000}};
export function dispose(base:string){if(dirname(resolve(base))!==resolve(tmpdir())||!basename(base).startsWith('thala-development-'))throw new Error('Unexpected fixture cleanup target');rmSync(base,{recursive:true,force:true});}
export async function fixture(options:{base?:string;host?:DevelopmentHost;git?:boolean;pacing?:{agentMs:number;verifierMs:number}}={}){
  const base=options.base??mkdtempSync(join(tmpdir(),'thala-development-')),root=join(base,'project'),remote=join(base,'remote.git'),hooks=join(base,'hooks');
  if(!options.base){mkdirSync(root);mkdirSync(hooks);writeFileSync(join(root,'answer.mjs'),'export const answer = 41;\n');writeFileSync(join(root,'check.cjs'),'import("./answer.mjs").then(({answer})=>{if(answer!==42)process.exit(1);process.stdout.write("FUNCTIONAL_OK\\n");});\n');writeFileSync(join(root,'index.html'),'<!doctype html><html lang="en"><title>Disposable THALA fixture</title><body><h1>Offline development fixture</h1><output id="answer">Loading…</output><script type="module">import {answer} from "./answer.mjs";document.querySelector("#answer").textContent=`Answer: ${answer}`;</script></body></html>');}
  const history=new LocalExecutionHistory(join(base,'history'));const access=new LocalAccess({workspaces:[{id:'project',name:'Disposable development fixture',path:root}],previews:[]},history);await access.connectWorkspace('project');
  const host=options.host??{connections:[],checks:[{id:'answer',name:'Answer equals independent reference 42',executable:process.execPath,args:['check.cjs'],timeoutMs:2000,expectedStdout:'FUNCTIONAL_OK\n',reviewPaths:['check.cjs'],acceptance:[{id:'answer-source',path:'answer.mjs',expected:'export const answer = 42;\n',referenceId:'host/answer-source-42/v1'}]}]};
  const changes=new ChangeService(access,history);const development=new DevelopmentService(access,history,changes,host,options.pacing??{agentMs:1,verifierMs:1});
  const executable=process.env.THALA_TEST_GIT;
  const git=(...args:string[])=>{if(!executable)throw new Error('Choose installed THALA_TEST_GIT for isolated Git fixtures');const result=spawnSync(executable,['-c',`core.hooksPath=${hooks}`,'-c','commit.gpgSign=false',...args],{cwd:root,env:{...Object.fromEntries(Object.entries(process.env).filter(([name])=>['PATH','SYSTEMROOT','WINDIR','TEMP','TMP'].includes(name.toUpperCase()))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',GIT_TERMINAL_PROMPT:'0'},shell:false,windowsHide:true,encoding:'utf8',timeout:10000});if(result.status!==0)throw new Error('Isolated Git fixture failed');return result.stdout.trim();};
  if(options.git&&!options.base){git('init','--quiet','-b','main');git('add','answer.mjs','check.cjs','index.html');git('-c','user.name=Offline fixture','-c','user.email=fixture@example.invalid','commit','--quiet','-m','Isolated development baseline');git('init','--quiet','--bare',remote);git('remote','add','origin',remote);}
  const repository=new GitService(access,history,executable,{localWorkspaces:options.git?['project']:[],author:{name:'Offline fixture',email:'fixture@example.invalid'},credentialHelper:null,destinations:[]},options.git?[{workspaceId:'project',remote:'origin',path:remote,branch:'main'}]:[]);
  return {base,root,remote,history,access,changes,development,host,repository,git};
}
