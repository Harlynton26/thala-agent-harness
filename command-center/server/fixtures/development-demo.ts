import { fixture, request, dispose } from './development-fixture.js';
const f=await fixture({git:true});
const inspect=async()=>{const state=await f.repository.inspect();if(!state.available)throw new Error(`Fixture inspection unavailable: ${state.diagnostic??'unknown'}`);return state;};
try{
 const plan=await f.development.prepare(request);await f.development.start(plan.id,plan.digest,false);await f.development.settled();
 const candidate=f.development.status().current!;if(candidate.phase!=='awaiting_changes'||!candidate.proposal)throw new Error('Offline agents did not produce a reviewed proposal');
 await f.development.apply(plan.id,plan.digest,candidate.proposal.proposal.digest);
 const review=await f.development.prepareVerification(plan.id,plan.digest);await f.development.verify(plan.id,plan.digest,review.digest);await f.development.settled();if(f.development.status().current?.phase!=='verified'){console.error(JSON.stringify({stage:'functional',run:f.development.status().current},null,2));throw new Error('Functional verification did not establish acceptance');}
 let state=await inspect();if(!state.available)throw new Error('Fixture repository inspection unavailable');const stage=await f.repository.prepare('stage',{fingerprint:state.fingerprint,paths:['answer.mjs']});await f.repository.approve(stage.action.id,stage.action.digest);
 state=await inspect();const commit=await f.repository.prepare('commit',{fingerprint:state.fingerprint,message:'Reviewed offline development fixture'});await f.repository.approve(commit.action.id,commit.action.digest);
 state=await inspect();const push=await f.repository.prepare('push',{fingerprint:state.fingerprint,remote:'origin'});await f.repository.approve(push.action.id,push.action.digest);
 console.log(JSON.stringify({mode:'isolated-offline-fixture',approvals:'simulated humans in disposable project only',development:f.development.status().current,room:f.development.controller.snapshot().run?.room,git:await f.repository.actions(),preview:'Use development-browser fixture for loopback embedding smoke check; no user server was launched.'},null,2));
}finally{await f.development.close();await f.development.controller.close();dispose(f.base);}
