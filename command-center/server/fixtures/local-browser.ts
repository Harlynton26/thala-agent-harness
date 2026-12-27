/** Manual browser-test fixture only. Never imported by the application launcher. */
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { LocalExecutionHistory } from '../../../dist/src/history.js';
import { LocalAccess } from '../local-access.js';
import { CommandController } from '../controller.js';
import { startCommandServer } from '../server.js';
const temporary = mkdtempSync(join(tmpdir(), 'thala-browser-local-'));
let parent = '';
const preview = createServer((req,res) => {
  if (req.url !== '/' || !['HEAD','GET'].includes(req.method ?? '')) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type':'text/html; charset=utf-8', 'content-security-policy':`default-src 'none'; style-src 'unsafe-inline'; frame-ancestors ${parent}`, 'cache-control':'no-store' });
  res.end(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>THALA Preview Fixture</title><style>body{margin:0;padding:32px;font:16px/1.6 system-ui;background:#edf3f7;color:#16324b}main{max-width:850px;margin:auto}small{color:#345b76}h1{font-size:32px;line-height:1.2}section{padding:24px;background:white;border:1px solid #c4d4df;border-radius:12px;margin-top:24px}.tag{display:inline-block;background:#d6b37a;color:#071427;padding:6px 10px;border-radius:5px;font-size:12px}.cards{display:grid;grid-template-columns:1fr 1fr;gap:14px}.mobile{display:none}@media(max-width:500px){body{padding:20px}h1{font-size:25px}.cards{grid-template-columns:1fr}.desktop{display:none}.mobile{display:block}}</style></head><body><main><span class="tag">ISOLATED BROWSER TEST FIXTURE</span><h1>Preview fixture</h1><p>This application is served separately from THALA. No provider calls or project data are sent here.</p><section><strong class="desktop">Desktop layout</strong><strong class="mobile">Mobile layout</strong><p>The layout responds to the actual iframe viewport.</p></section><div class="cards"><section><h2>Read-only review</h2><p>Workspace files remain in THALA's separate text viewer.</p></section><section><h2>Approved origin</h2><p>Embedding follows browser security policy. No content proxy is used.</p></section></div><p><small>Ephemeral loopback HTTP fixture · no automatic development-server launcher</small></p></main></body></html>`);
});
await new Promise<void>(done=>preview.listen(0,'127.0.0.1',done)); const address=preview.address(); if(!address || typeof address==='string') throw new Error('Fixture bind failed');
const previewOrigin=`http://127.0.0.1:${address.port}`;
const history=new LocalExecutionHistory(join(temporary,'history'));
const access=new LocalAccess({workspaces:[{id:'thala',name:'THALA repository',path:fileURLToPath(new URL('../../../',import.meta.url))}],previews:[{id:'fixture',name:'Isolated browser fixture',workspaceId:'thala',origin:previewOrigin}]},history);
const app=await startCommandServer({port:0,staticRoot:fileURLToPath(new URL('../../dist/',import.meta.url)),controller:new CommandController({agentMs:1,verifierMs:1},{history}),localAccess:access}); parent=app.origin;
console.log(JSON.stringify({fixture:true,thala:app.origin,preview:previewOrigin}));
let closing=false; const close=()=>{if(closing)return;closing=true;void(async()=>{await app.close();preview.closeAllConnections();await new Promise<void>(done=>preview.close(()=>done()));if(dirname(resolve(temporary))!==resolve(tmpdir())||!basename(temporary).startsWith('thala-browser-local-'))throw new Error('Unexpected cleanup target');rmSync(temporary,{recursive:true,force:true});})().catch(()=>{process.exitCode=1;});};
process.once('SIGINT',close);process.once('SIGTERM',close);
