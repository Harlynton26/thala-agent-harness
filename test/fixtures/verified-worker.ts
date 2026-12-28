import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AgentRegistry, LocalExecutionHistory, MemoryLogger, SequentialOrchestrator, VerifiedOrchestrator, VerificationEngine } from '../../src/index.js';
import type { TaskSpec, VerifiedConfiguration } from '../../src/index.js';
const [root, historyDirectory, mode] = process.argv.slice(2);
if(!root||!historyDirectory||!['complete','hang','verify-hang'].includes(mode!))throw Error('Invalid offline worker mode');
if(mode!=='complete')setInterval(()=>{},1000);
const criterion={id:'answer',description:'Independent reference',verifierId:'text.equals',expected:'25',referenceId:'supported/total/25'};
const operation={logicalOperationId:'supported/effect',repeatability:'non-repeatable' as const};
const task:TaskSpec={id:'a',agentId:'worker',instruction:'Offline receipt fixture',input:'',acceptanceCriteria:[criterion]};
const registry=new AgentRegistry();registry.register({config:{id:'worker',description:'Offline worker',model:'fixture'},async execute(){appendFileSync(join(root,'dispatches.txt'),'effect\n');writeFileSync(join(root,'state.txt'),'RECORDED');if(mode==='hang'){process.send?.('dispatched');return new Promise<string>(()=>{});}return '25';}});
if(mode==='verify-hang'){
 const store=new LocalExecutionHistory(historyDirectory);const engine=new SequentialOrchestrator(registry,new MemoryLogger(),new VerificationEngine([{id:'text.equals',async verify(){process.send?.('verifying');return new Promise(()=>{});}}]),undefined,{history:store,operations:{a:operation}});await engine.run([task]);
}else{
 const config:VerifiedConfiguration={historyDirectory,sources:[{id:'artifact',approvedRoot:root,path:'state.txt',kind:'file-exists',freshness:'changed-after-dispatch',validity:'run',maxBytes:4096,maxAgeMs:30000}],tasks:[{taskId:'a',agentId:'worker',operation,acceptanceCriteria:[criterion,{id:'artifact',description:'Receipt existence independently observed',verifierId:'text.equals',expected:'true',referenceId:'supported/artifact/exists',observationId:'artifact'}]}]};
 const result=await new VerifiedOrchestrator(registry,new MemoryLogger(),config).run([task]);process.send?.({status:result.status});
}
