import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { compile } from 'svelte/compiler';
import {compileComponent} from './compile-component.ts';
import { assertComponentProps } from './assert-component-props.ts';
import { Window } from 'happy-dom';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { editGraph } from '../src/lib/editor.ts';

test('p3 mounted inspector picker inserts only predecessor final response at the caret', async()=>{
 const window=new Window();
 Object.defineProperty(globalThis,'MutationObserver',{configurable:true,value:window.MutationObserver});
 for(const key of ['document','Node','Element','HTMLElement','Text','Comment','Event','MouseEvent','HTMLMediaElement'])Object.defineProperty(globalThis,key,{configurable:true,value:(window as any)[key]});
 Object.defineProperty(globalThis,'window',{configurable:true,value:window});Object.defineProperty(globalThis,'navigator',{configurable:true,value:window.navigator});
 const {mount,unmount,flushSync}=await import(new URL('../node_modules/svelte/src/index-client.js',import.meta.url).href);
 const filename=new URL('../src/lib/OutputReferencePicker.svelte',import.meta.url);
 const code=await compileComponent(filename);
 const directory=await mkdtemp(join(tmpdir(),'output-picker-'));let component:any;
 try{
  const modulePath=join(directory,'picker.mjs');await writeFile(modulePath,code);const Component=(await import(pathToFileURL(modulePath).href)).default;
  for(const invalid of [false,true]){
   const definition:any={schemaVersion:1, isolation: 'perRun' as const,id:'prepared',name:'Prepared',inputs:[],blocks:['c','b','a'].map(id=>({id,name:id.toUpperCase(),prompt:id==='b'?'Own replace tail':'Other',position:{x:0,y:0},configurationId:null})),connections:invalid?[]:[{source:'a',target:'b'},{source:'b',target:'c'}]};
   let editor:any={working:definition,revision:1,dirty:false,error:''};const target=window.document.createElement('main');window.document.body.append(target);const field=window.document.createElement('textarea');field.value='Own replace tail';field.setSelectionRange(4,11);target.append(field);let changes=0;
   flushSync(()=>{component=mount(Component,{target,props:{definition,blockId:'b',field,onprompt:(prompt:string)=>{changes++;editor=editGraph(editor,{type:'update',id:'b',patch:{prompt}});}}});});
   const select=target.querySelector('select')!;assert.deepEqual(Array.from(select.options).map(o=>o.value),invalid?['']:['','a']);
   const button=target.querySelector('button')!;
   if(!invalid){select.value='a';select.dispatchEvent(new window.Event('change',{bubbles:true}));flushSync();button.click();flushSync();assert.equal(changes,1);assert.equal(editor.working.blocks.find((b:any)=>b.id==='b').prompt,'Own {{output.a.finalResponse}} tail');assert.equal(editor.dirty,true);assert.equal(definition.blocks.find((b:any)=>b.id==='b').prompt,'Own replace tail');}
   else{assert.equal(button.disabled,true);assert.equal(changes,0);assert.equal(editor.dirty,false);}
   await unmount(component);component=null;target.remove();
  }
 }finally{if(component)await unmount(component);await rm(directory,{recursive:true,force:true});window.happyDOM.abort();}
});

test('ambiguous admission preserves the exact pending payload across every dirty choice', async()=>{
 const source=await readFile(new URL('../src/App.svelte',import.meta.url),'utf8');
 const {transpileModule}=await import('typescript');
 const body=transpileModule(source.slice(source.indexOf("  async function begin("),source.indexOf('\n  async function openRunWorkspace()')).replaceAll('$state.snapshot','snapshot'),{}).outputText;
 const original={requestId:'prepared-ambiguous-uuid',definitionId:'prepared',expectedRevision:3,expectedConfigurationRevision:2,supplied:{topic:'original'}};
 const calls:any[]=[];
 const make=new Function('commands','pending','snapshot',`let activeInspectionWorkflow=null;let pendingStart=pending;let busy=false,runReady=true,runError='',run=null,runSelection=0,preparation=true;const locked=()=>busy;const errorMessage=String;const openRunWorkspace=async()=>{};${body};return {begin,pending:()=>pendingStart};`);
 const harness=make({startRun:async(request:any)=>{calls.push(request);throw Error('reply lost');},load:()=>{throw Error('new work forbidden');}},original,(x:any)=>structuredClone(x));
 for(const mode of ['save','saved']){await harness.begin({definition:{id:mode}}, {topic:'changed'});assert.deepEqual(harness.pending(),original);assert.equal(calls.length,0);}
 await harness.begin();assert.deepEqual(calls,[original]);assert.deepEqual(harness.pending(),original);
 const preparation=await readFile(new URL('../src/lib/RunPreparation.svelte',import.meta.url),'utf8');
 assert.match(preparation,/if \(working \|\| locked \|\| pending\) return/);
 const pendingView=preparation.slice(preparation.indexOf('{#if pending}'),preparation.indexOf('{:else if !saved}'));
 assert.match(pendingView,/Retry same request/);
 assert.ok(!/Save and run|Run last saved revision/.test(pendingView));
});

test('held and long-running panels remain refreshable and reject stale or unmounted reads', async()=>{
 const window=new Window();
 for(const key of ['document','Node','Element','HTMLElement','Text','Comment','Event','MouseEvent','HTMLMediaElement'])Object.defineProperty(globalThis,key,{configurable:true,value:(window as any)[key]});
 Object.defineProperty(globalThis,'window',{configurable:true,value:window});Object.defineProperty(globalThis,'navigator',{configurable:true,value:window.navigator});
 const {mount,unmount,flushSync}=await import(new URL('../node_modules/svelte/src/index-client.js',import.meta.url).href);
 const filename=new URL('../src/lib/RunPanel.svelte',import.meta.url);
 const code=await compileComponent(filename);
 const directory=await mkdtemp(join(tmpdir(),'run-panel-review-'));let component:any;
 const realSet=globalThis.setTimeout,realClear=globalThis.clearTimeout;let tick:(()=>Promise<void>)|undefined;
 try{
  const modulePath=join(directory,'component.mjs');await writeFile(modulePath,code);const Component=(await import(pathToFileURL(modulePath).href)).default;
  const target=window.document.createElement('main');window.document.body.append(target);let reads=0;const statuses:any[]=[];let resolveRead:((x:any)=>void)|undefined;
  const held={id:'prepared-held',state:'held',cleanupPending:true,finalResponse:null,diagnostic:'',blocks:[{blockId:'a',state:'succeeded',resolvedPrompt:'Own A <script>A</script>',finalResponse:'A <img src=x onerror=bad>'},{blockId:'b',state:'failed',resolvedPrompt:'Own B',finalResponse:null}]};
  const effects:string[]=[];
  const {createCommands}=await import('../src/lib/commands.ts');
  const commands=createCommands((async(command:string,args:any)=>{effects.push(command);assert.equal(args.id,held.id);if(command==='run_status'){reads++;return held;}if(command==='retry_run_output')return {...held,finalResponse:'Durable selected output'};throw Error('unrelated dispatch forbidden');}) as any);
  globalThis.setTimeout=((fn:any)=>{tick=fn;return 1;}) as any;globalThis.clearTimeout=(()=>{}) as any;
  flushSync(()=>{component=mount(Component,{target,props:{commands,run:held,onstatus:(s:any)=>statuses.push(s)}});});
  assert.equal(target.querySelectorAll('script,img').length,0);assert.ok(target.textContent.includes('A <img src=x onerror=bad>'));assert.ok(target.textContent.indexOf('a · succeeded')<target.textContent.indexOf('b · failed'));assert.ok(target.textContent.includes('Own B'));
  for(let i=0;i<125;i++){assert.ok(tick);await tick!();}assert.equal(reads,125);
  assert.deepEqual(effects,['inspect_workflow',...Array(125).fill('run_status')]);
  const retry=Array.from(target.querySelectorAll('button')).find(b=>b.textContent.includes('Retry retained output storage'));assert.ok(retry);
  retry.click();await Promise.resolve();await Promise.resolve();flushSync();assert.equal(effects.at(-1),'retry_run_output');assert.equal(statuses.at(-1).finalResponse,'Durable selected output');
  const recheck=Array.from(target.querySelectorAll('button')).find(b=>b.textContent.includes('Recheck'))!;assert.ok(recheck);
  const app=await readFile(new URL('../src/App.svelte',import.meta.url),'utf8');
  const {transpileModule}=await import('typescript');
  const selectBody=transpileModule(app.slice(app.indexOf('  async function selectQueued('),app.indexOf('\n  async function selectHistory(')),{}).outputText;
  const select=new Function('commands',`let runSelection=0,run=null,activeInspectionWorkflow=null,runError='',snapshot=null;const errorMessage=String;const openRunWorkspace=async()=>{};${selectBody};return selectQueued;`)(commands);
  await select({id:held.id,definitionId:'captured-workflow'});assert.equal(effects.at(-1),'run_status');
  const pending:((x:any)=>void)[]=[];
  commands.runStatus=()=>new Promise(resolve=>{pending.push(resolve);});
  recheck.click();flushSync();assert.ok(recheck.disabled);recheck.click();await Promise.resolve();assert.equal(pending.length,1);
  assert.ok(Array.from(target.querySelectorAll('button')).filter(b=>/Stop|Retry/.test(b.textContent)).every(b=>b.disabled));
  const prior=statuses.length;pending[0](held);await Promise.resolve();await Promise.resolve();flushSync();assert.equal(statuses.length,prior+1);
  commands.runStatus=()=>new Promise(resolve=>{resolveRead=resolve;});recheck.click();await Promise.resolve();
  await unmount(component);component=null;const before=statuses.length;resolveRead!(held);await Promise.resolve();assert.equal(statuses.length,before);
  const queued={...held,id:'prepared-queued',state:'queued',cleanupPending:false,blocks:[]};const queuedCalls:string[]=[];
  const queuedCommands=createCommands((async(command:string,args:any)=>{if(command==='inspect_workflow')throw Error('prepared unavailable capture');assert.equal(args.id,queued.id);queuedCalls.push(command);if(command==='run_status')return queued;if(command==='retry_run_output')return {...queued,finalResponse:'Queued selected durable output'};throw Error('unrelated dispatch forbidden');}) as any);
  flushSync(()=>{component=mount(Component,{target,props:{commands:queuedCommands,run:queued,onstatus:(s:any)=>statuses.push(s)}});});
  await tick!();assert.deepEqual(queuedCalls,['run_status']);
  Array.from(target.querySelectorAll('button')).find(b=>b.textContent.includes('Retry retained output storage'))!.click();await Promise.resolve();await Promise.resolve();flushSync();
  assert.deepEqual(queuedCalls,['run_status','retry_run_output']);assert.equal(statuses.at(-1).id,queued.id);assert.equal(statuses.at(-1).finalResponse,'Queued selected durable output');
  await unmount(component);component=null;
 }finally{globalThis.setTimeout=realSet;globalThis.clearTimeout=realClear;if(component)await unmount(component);await rm(directory,{recursive:true,force:true});window.happyDOM.abort();}
});

test('d12_selected_cancel_control', async()=>{
 const window=new Window();
 for(const key of ['document','Node','Element','HTMLElement','Text','Comment','Event','MouseEvent','HTMLMediaElement'])Object.defineProperty(globalThis,key,{configurable:true,value:(window as any)[key]});
 Object.defineProperty(globalThis,'window',{configurable:true,value:window});Object.defineProperty(globalThis,'navigator',{configurable:true,value:window.navigator});
 const {mount,unmount,flushSync}=await import(new URL('../node_modules/svelte/src/index-client.js',import.meta.url).href);
 const panel='data:text/javascript;base64,'+Buffer.from(await compileComponent(new URL('../src/lib/RunPanel.svelte',import.meta.url))).toString('base64');
 const harness=compile(`<script>import Panel from 'selected-panel';let {commands,initial,onstatus}=$props();let run=$state(initial);export function select(value){run=value;}</script><Panel {commands} {run} {onstatus}/>`,{filename:'selected-cancel-harness.svelte',generate:'client'}).js.code;
 const harnessCode=harness.replace(/(from |import )(['"])([^'"]+)\2/g,(_a,p,_q,s)=>p+JSON.stringify(s==='selected-panel'?panel:s==='svelte'?new URL('../node_modules/svelte/src/index-client.js',import.meta.url).href:import.meta.resolve(s)));
 const Component=(await import('data:text/javascript;base64,'+Buffer.from(harnessCode).toString('base64'))).default;
 const target=window.document.createElement('main');window.document.body.append(target);
 const realSet=globalThis.setTimeout,realClear=globalThis.clearTimeout;let tick:any;let component:any;
 const selected:any={id:'selected',requestId:'request',state:'running',cleanupPending:true,finalResponse:'Completed A',diagnostic:'',blocks:[]};
 const sibling={...selected,id:'sibling'};const statuses:any[]=[];const calls:string[]=[];
 let finish:any,reject:any;
 const commands:any={inspectWorkflow:async()=>{throw Error('not captured');},stopRun:(id:string)=>{calls.push(id);return new Promise((resolve,no)=>{finish=resolve;reject=no;});},runStatus:async(id:string)=>{calls.push('read:'+id);return {...selected,id};},retryRunCleanup:(id:string)=>{calls.push('cleanup:'+id);return new Promise((resolve,no)=>{finish=resolve;reject=no;});},retryRunOutput:async()=>{throw Error('storage not selected');}};
 try {
  globalThis.setTimeout=((fn:any)=>{tick=fn;return 1;}) as any;globalThis.clearTimeout=(()=>{}) as any;
  const props:any={commands,initial:selected,onstatus:(s:any)=>statuses.push(s)};
  flushSync(()=>{component=mount(Component,{target,props});});
  const button=(text:string)=>Array.from(target.querySelectorAll('button')).find(b=>b.textContent.includes(text))!;
  button('Stop this run').click();flushSync();assert.deepEqual(calls,['selected']);assert.ok(button('Recheck').disabled);
  await tick();assert.deepEqual(calls,['selected']);
  reject(Error('Selected stop storage failed; ownership held'));await Promise.resolve();await Promise.resolve();flushSync();assert.ok(target.textContent.includes('Selected stop storage failed'));assert.ok(!button('Stop this run').disabled);
  await tick();flushSync();assert.ok(target.textContent.includes('Selected stop storage failed'),'read-only poll must not erase Stop error');
  button('Stop this run').click();flushSync();finish({...selected,state:'cancelling',cleanupPending:true});await Promise.resolve();await Promise.resolve();flushSync();assert.equal(statuses.at(-1).state,'cancelling');assert.equal(statuses.at(-1).id,'selected');
  button('Stop this run').click();flushSync();flushSync(()=>component.select(sibling));
  let before=statuses.length;finish({...selected,state:'stopped'});await Promise.resolve();await Promise.resolve();flushSync();assert.equal(statuses.length,before);assert.ok(target.textContent.includes('sibling'));
  button('Stop this run').click();flushSync();assert.equal(calls.at(-1),'sibling');finish({...selected,state:'stopped'});await Promise.resolve();await Promise.resolve();flushSync();assert.equal(statuses.length,before);assert.ok(target.textContent.includes('response identity changed'));
  button('Retry owned cleanup').click();flushSync();assert.equal(calls.at(-1),'cleanup:sibling');assert.ok(button('Stop this run').disabled);assert.ok(button('Recheck').disabled);assert.ok(button('Retry retained').disabled);const n=calls.length;await tick();assert.equal(calls.length,n);
  reject(Error('Cleanup failed; keeper retained'));await Promise.resolve();await Promise.resolve();flushSync();await tick();flushSync();assert.ok(target.textContent.includes('Cleanup failed; keeper retained'));before=statuses.length;
  button('Retry owned cleanup').click();flushSync();flushSync(()=>component.select(selected));const old=finish;button('Retry owned cleanup').click();flushSync();old({...sibling,cleanupPending:false});await Promise.resolve();await Promise.resolve();flushSync();assert.equal(statuses.length,before);assert.ok(button('Stop this run').disabled);
  reject(Error('Current cleanup failure'));await Promise.resolve();await Promise.resolve();flushSync();assert.ok(target.textContent.includes('Current cleanup failure'));
  button('Retry owned cleanup').click();flushSync();finish({...selected,id:'wrong'});await Promise.resolve();await Promise.resolve();flushSync();assert.ok(target.textContent.includes('response identity changed'));
  const persistenceHold={...selected,state:'held',cleanupPending:false,diagnostic:'Final persistence failed; chosen result retained in volatile app memory only. Keep the app open and use Retry retained output storage; no execution retry.'};
  flushSync(()=>component.select(persistenceHold));commands.runStatus=async()=>persistenceHold;
  await tick();flushSync();assert.ok(target.textContent.includes('volatile app memory'));assert.ok(target.textContent.includes('Keep the app open'));assert.equal(button('Retry owned cleanup'),undefined);
  commands.retryRunOutput=async(id:string)=>{assert.equal(id,selected.id);return {...selected,state:'succeeded',cleanupPending:false,diagnostic:'Prepared completed outcome'};};
  await tick();flushSync();assert.ok(target.textContent.includes('Final persistence failed'),'successful observation preserves pending disclosure');
  button('Retry retained output storage').click();await Promise.resolve();await Promise.resolve();flushSync();assert.equal(statuses.at(-1).state,'succeeded');assert.equal(statuses.at(-1).diagnostic,'Prepared completed outcome');
  flushSync(()=>component.select(selected));before=statuses.length;
  button('Retry owned cleanup').click();flushSync();await unmount(component);component=null;finish({...selected,state:'stopped'});await Promise.resolve();await Promise.resolve();assert.equal(statuses.length,before);
 } finally {globalThis.setTimeout=realSet;globalThis.clearTimeout=realClear;if(component)await unmount(component);target.remove();window.happyDOM.abort();}
});

test('d14_selected_interrupted_recovery_uses_capture_without_current_definition_or_runtime', async()=>{
 const window=new Window();
 for(const key of ['document','Node','Element','HTMLElement','Text','Comment','Event','MouseEvent','HTMLMediaElement'])Object.defineProperty(globalThis,key,{configurable:true,value:(window as any)[key]});
 Object.defineProperty(globalThis,'window',{configurable:true,value:window});Object.defineProperty(globalThis,'navigator',{configurable:true,value:window.navigator});
 const {mount,unmount,flushSync}=await import(new URL('../node_modules/svelte/src/index-client.js',import.meta.url).href);
 const {createCommands}=await import('../src/lib/commands.ts');
 const panel='data:text/javascript;base64,'+Buffer.from(await compileComponent(new URL('../src/lib/RunPanel.svelte',import.meta.url))).toString('base64');
 const harness=compile(`<script>import Panel from 'selected-panel';let {commands,initial,onstatus}=$props();let run=$state(initial);export function select(value){run=value;}</script><Panel {commands} {run} {onstatus}/>`,{filename:'selected-interrupted-harness.svelte',generate:'client'}).js.code;
 const code=harness.replace(/(from |import )(['"])([^'"]+)\2/g,(_a,p,_q,s)=>p+JSON.stringify(s==='selected-panel'?panel:s==='svelte'?new URL('../node_modules/svelte/src/index-client.js',import.meta.url).href:import.meta.resolve(s)));
 const Component=(await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))).default;
 const target=window.document.createElement('main');window.document.body.append(target);
 const realSet=globalThis.setTimeout,realClear=globalThis.clearTimeout;let tick:any,component:any;
 const retained='Completed captured block <img src=x>';const diagnostic='Interrupted; exact owned recovery required. Unknown provenance remains held; lost volatile output is unavailable.';
 const selected:any={id:'interrupted-captured',requestId:'captured-request',state:'held',cleanupPending:true,finalResponse:null,diagnostic,blocks:[{blockId:'captured-a',state:'succeeded',resolvedPrompt:'Captured revision 4 prompt',finalResponse:retained}]};
 const sibling:any={id:'independent-interrupted',requestId:'independent-request',state:'held',cleanupPending:true,finalResponse:null,diagnostic:'Independent hold',blocks:[]};
 const current:any={definition:{id:'current-edited',revision:99,blocks:[]},configurations:[{id:'replacement-config',revision:77}]};
 const calls:any[]=[],pending:any[]=[],statuses:any[]=[];const observations=new Map([[selected.id,selected],[sibling.id,sibling]]);
 const commands=createCommands(((command:string,args:any)=>{
  calls.push({command,args:structuredClone(args)});
  if(command==='inspect_workflow'){assert.deepEqual(args,{run:selected.id});return Promise.reject(Error('Captured definition deleted; inspection unavailable'));}
  assert.ok(['run_status','retry_run_cleanup','retry_run_output'].includes(command),'unrelated dispatch forbidden: '+command);
  assert.deepEqual(Object.keys(args),['id']);assert.ok(observations.has(args.id));
  if(command==='run_status')return Promise.resolve(observations.get(args.id));
  return new Promise((resolve,reject)=>pending.push({command,id:args.id,resolve,reject}));
 }) as any);
 const settle=async()=>{await Promise.resolve();await Promise.resolve();flushSync();};
 const button=(text:string)=>Array.from(target.querySelectorAll('button')).find(b=>b.textContent.includes(text))!;
 const recover=()=>{button('Retry owned cleanup').click();flushSync();return pending.at(-1);};
 try{
  globalThis.setTimeout=((fn:any)=>{tick=fn;return 1;}) as any;globalThis.clearTimeout=(()=>{}) as any;
  flushSync(()=>{component=mount(Component,{target,props:{commands,initial:selected,onstatus:(s:any)=>statuses.push(s)}});});await settle();
  assert.deepEqual(calls,[{command:'inspect_workflow',args:{run:selected.id}}]);assert.ok(target.textContent.includes(diagnostic));assert.ok(target.textContent.includes(retained));assert.equal(target.querySelectorAll('img').length,0);
  assert.ok(!button('Retry owned cleanup').disabled);assert.ok(!button('Retry retained output storage').disabled);
  const positive=recover();assert.equal(positive.id,selected.id);assert.equal(positive.command,'retry_run_cleanup');
  const count=calls.length;button('Retry owned cleanup').click();button('Retry retained output storage').click();await tick();assert.equal(calls.length,count);assert.ok(button('Recheck').disabled);
  const cleaned={...selected,cleanupPending:false,diagnostic:'Owned cleanup confirmed; completed output retained'};
  positive.resolve(cleaned);await settle();assert.deepEqual(statuses,[cleaned]);assert.ok(target.textContent.includes(retained));
  // Delete the mutable records after a successful selected action; no reload/save or configuration lookup is permitted.
  current.definition=null;current.configurations=[];
  const failed=recover();assert.equal(failed.id,selected.id);failed.reject({message:'Selected recovery unavailable; ownership remains held.'});await settle();
  assert.ok(target.textContent.includes('Selected recovery unavailable'));await tick();await settle();assert.ok(target.textContent.includes('Selected recovery unavailable'));assert.ok(target.textContent.includes(retained));
  const wrong=recover();const beforeWrong=statuses.length;wrong.resolve({...sibling,cleanupPending:false});await settle();assert.equal(statuses.length,beforeWrong);assert.ok(target.textContent.includes('response identity changed'));
  const obsolete=recover();flushSync(()=>component.select(sibling));const newer=recover();const before=statuses.length;
  obsolete.resolve(cleaned);await settle();assert.equal(statuses.length,before);assert.ok(button('Retry owned cleanup').disabled,'old success/finalizer cannot unlock new selection');
  newer.reject({message:'Independent selected hold'});await settle();assert.ok(target.textContent.includes('Independent selected hold'));
  const obsoleteError=recover();flushSync(()=>component.select(selected));const newest=recover();obsoleteError.reject({message:'Obsolete recovery error'});await settle();
  assert.ok(!target.textContent.includes('Obsolete recovery error'));assert.ok(button('Retry owned cleanup').disabled,'old error/finalizer cannot unlock current action');
  await unmount(component);component=null;newest.resolve(cleaned);await settle();assert.equal(statuses.length,before);assert.equal(target.textContent,'');
  // Separate prepared storage-only record and transport: a missing runtime is not a prerequisite for storage replay.
  const storage:any={id:'storage-only-interrupted',requestId:'stored-request',state:'held',cleanupPending:false,finalResponse:null,diagnostic:'Final persistence held; durable completed blocks retained.',blocks:[{blockId:'stored-a',state:'succeeded',resolvedPrompt:'Stored prompt',finalResponse:'Retained completed text'}]};
  const runtime={available:false};const storageCalls:any[]=[],storagePending:any[]=[];
  const storageCommands=createCommands(((command:string,args:any)=>{
   storageCalls.push({command,args:structuredClone(args)});
   if(command==='inspect_workflow'){assert.deepEqual(args,{run:storage.id});return Promise.reject(Error('Definition and configuration deleted'));}
   assert.equal(command,'retry_run_output','storage replay must not request runtime, credentials, status cleanup or execution');assert.deepEqual(args,{id:storage.id});
   return new Promise((resolve,reject)=>storagePending.push({resolve,reject}));
  }) as any);
  flushSync(()=>{component=mount(Component,{target,props:{commands:storageCommands,initial:storage,onstatus:(s:any)=>statuses.push(s)}});});await settle();
  assert.equal(runtime.available,false);assert.equal(button('Retry owned cleanup'),undefined);assert.ok(target.textContent.includes('Retained completed text'));
  button('Retry retained output storage').click();flushSync();const stored={...storage,state:'failed',diagnostic:'Interrupted outcome stored; no execution retry'};storagePending[0].resolve(stored);await settle();assert.deepEqual(statuses.at(-1),stored);assert.ok(target.textContent.includes('Retained completed text'));
  assert.deepEqual(storageCalls,[{command:'inspect_workflow',args:{run:storage.id}},{command:'retry_run_output',args:{id:storage.id}}]);assert.deepEqual(current,{definition:null,configurations:[]});
  button('Retry retained output storage').click();flushSync();const last=statuses.length;await unmount(component);component=null;storagePending[1].reject({message:'Unmounted storage failure'});await settle();assert.equal(statuses.length,last);assert.equal(target.textContent,'');
  assert.ok(calls.every(c=>['inspect_workflow','run_status','retry_run_cleanup'].includes(c.command)));
 }finally{globalThis.setTimeout=realSet;globalThis.clearTimeout=realClear;if(component)await unmount(component);target.remove();window.happyDOM.abort();}
});

test('f2 mounted workflow isolation selection changes only the working copy', async()=>{
 const window=new Window();
 for(const key of ['document','Node','Element','HTMLElement','Text','Comment','Event','MouseEvent','HTMLMediaElement','MutationObserver'])Object.defineProperty(globalThis,key,{configurable:true,value:(window as any)[key]});
 Object.defineProperty(globalThis,'window',{configurable:true,value:window});Object.defineProperty(globalThis,'navigator',{configurable:true,value:window.navigator});
 const {mount,unmount,flushSync}=await import(new URL('../node_modules/svelte/src/index-client.js',import.meta.url).href);
 const filename=new URL('../src/lib/IsolationSelect.svelte',import.meta.url);
 const compiled=compile(await readFile(filename,'utf8'),{filename:filename.pathname,generate:'client'}).js.code;
 const code=compiled.replace(/import (['"])([^'"]+)\1/g,(_a,_q,s)=>`import ${JSON.stringify(import.meta.resolve(s))}`).replace(/from (['"])([^'"]+)\1/g,(_a,_q,s)=>`from ${JSON.stringify(s==='svelte'?new URL('../node_modules/svelte/src/index-client.js',import.meta.url).href:import.meta.resolve(s))}`);
 const directory=await mkdtemp(join(tmpdir(),'isolation-select-'));let component:any;
 try{
  const modulePath=join(directory,'component.mjs');await writeFile(modulePath,code);const Component=(await import(pathToFileURL(modulePath).href)).default;
  const saved={isolation:'perRun'};let editor={working:saved,dirty:false,error:'old'};
  const target=window.document.createElement('main');window.document.body.append(target);
  flushSync(()=>{component=mount(Component,{target,props:{value:editor.working.isolation,onchange:(isolation:string)=>{editor={...editor,working:{...editor.working,isolation},dirty:true,error:''};}}});});
  const select=target.querySelector('select')!;assert.equal(target.querySelector('label')!.htmlFor,select.id);assert.equal(select.value,'perRun');assert.deepEqual(Array.from(select.options).map(o=>o.value),['perRun','perBlock']);
  select.value='perBlock';select.dispatchEvent(new window.Event('change',{bubbles:true}));flushSync();
  assert.deepEqual(editor,{working:{isolation:'perBlock'},dirty:true,error:''});assert.equal(saved.isolation,'perRun');
  const app = await readFile(new URL('../src/App.svelte', import.meta.url), 'utf8');
  assertComponentProps(app, 'DefinitionProperties', { definition: 'editor.working', onchange: 'changeDefinition' });
  assert.match(app, /working: definition, dirty: true/);
  const properties = await readFile(new URL('../src/lib/DefinitionProperties.svelte', import.meta.url), 'utf8');
  assertComponentProps(properties, 'IsolationSelect', { value: 'definition.isolation' });
  assert.match(properties, /onchange\(\{ \.\.\.definition, isolation \}\)/);
 }finally{if(component)await unmount(component);await rm(directory,{recursive:true,force:true});window.happyDOM.abort();}
});




test('queued and active runs project scoped capacity and admission errors', async()=>{
 const window=new Window();
 for(const key of ['document','Node','Element','HTMLElement','Text','Comment','Event','MouseEvent','HTMLMediaElement'])Object.defineProperty(globalThis,key,{configurable:true,value:(window as any)[key]});
 Object.defineProperty(globalThis,'window',{configurable:true,value:window});Object.defineProperty(globalThis,'navigator',{configurable:true,value:window.navigator});
 const {mount,unmount,flushSync}=await import(new URL('../node_modules/svelte/src/index-client.js',import.meta.url).href);
 const code=await compileComponent(new URL('../src/lib/QueuePanel.svelte',import.meta.url));
 const directory=await mkdtemp(join(tmpdir(),'queue-projection-'));let component:any;
 const realSet=globalThis.setTimeout,realClear=globalThis.clearTimeout;let tick:any;
 try{
  const modulePath=join(directory,'queue.mjs');await writeFile(modulePath,code);const Component=(await import(pathToFileURL(modulePath).href)).default;
  const target=window.document.createElement('main');window.document.body.append(target);
  const entries=[{id:'oldest',definitionId:'workflow-a',state:'queued',diagnostic:'Credential wait <img>',cleanupPending:false},{id:'other',definitionId:'workflow-b',state:'running',diagnostic:'',cleanupPending:false},{id:'held',definitionId:'workflow-c',state:'held',diagnostic:'Persistence hold',cleanupPending:true},{id:'approval',definitionId:'workflow-d',state:'authorizationRequired',diagnostic:'Native confirmation required',cleanupPending:false}];
  const projection={settings:{active:4,waiting:16},occupied:3,waiting:1,entries};let reads=0;const writes:any[]=[];const selected:any[]=[];
  const commands={queueStatus:async()=>{reads++;return projection;},saveQueueSettings:async(value:any)=>{writes.push(value);throw {message:'Capacity cannot be reduced below occupied or waiting counts.'};}};
  globalThis.setTimeout=((fn:any,delay:number,...args:any[])=>{if(delay===1000){tick=fn;return 1;}return realSet(fn,delay,...args);}) as any;globalThis.clearTimeout=(()=>{}) as any;
  flushSync(()=>{component=mount(Component,{target,props:{commands,onselect:(entry:any)=>selected.push(entry),admissionError:"Waiting queue is full. No run was accepted."}});});
  const settle=async()=>{await Promise.resolve();await Promise.resolve();flushSync();};await settle();
  assert.ok(target.textContent.includes('Waiting queue is full. No run was accepted.'));assert.ok(target.textContent.includes('Occupied 3 / 4'));assert.ok(target.textContent.includes('Waiting 1 / 16'));assert.ok(target.textContent.includes('Credential wait <img>'));assert.ok(target.textContent.includes('authorizationRequired'));assert.ok(target.textContent.includes('Ownership hold'));assert.equal(target.querySelectorAll('img,script').length,0);
  const choose=Array.from(target.querySelectorAll('button')).find(b=>b.textContent.includes('Run oldest'))!;choose.click();flushSync();assert.deepEqual(selected,[entries[0]]);
  assert.equal(target.querySelector('#queue-active'),null,'capacity editing belongs to Settings');
  assert.ok(!Array.from(target.querySelectorAll('button')).some(b=>b.textContent==='Save capacities'));
  await new Promise(resolve=>setImmediate(resolve));
  await tick();await settle();assert.equal(reads,2);assert.deepEqual(writes,[],'queue polling is read-only');
  await unmount(component);component=null;assert.equal(target.textContent,'');
  const app = await readFile(new URL('../src/App.svelte', import.meta.url), 'utf8');
  assertComponentProps(app, 'QueuePanel', { commands: 'commands', onselect: 'selectQueued', admissionError: 'runError' });
  assert.match(app, /value.id !== entry.id/);
  assert.match(app, /activeInspectionWorkflow = entry.definitionId/);
 }finally{globalThis.setTimeout=realSet;globalThis.clearTimeout=realClear;if(component)await unmount(component);await rm(directory,{recursive:true,force:true});window.happyDOM.abort();}
});

test('fhistory mounted selected capture rejects stale identities and renders only escaped text', async()=>{
 const window=new Window();
 for(const key of ['document','Node','Element','HTMLElement','Text','Comment','Event','MouseEvent','HTMLMediaElement'])Object.defineProperty(globalThis,key,{configurable:true,value:(window as any)[key]});
 Object.defineProperty(globalThis,'window',{configurable:true,value:window});Object.defineProperty(globalThis,'navigator',{configurable:true,value:window.navigator});
 const {mount,unmount,flushSync}=await import(new URL('../node_modules/svelte/src/index-client.js',import.meta.url).href);
 const {createCommands}=await import('../src/lib/commands.ts');
 const filename=new URL('../src/lib/RunHistory.svelte',import.meta.url);
 const code=await compileComponent(filename);
 const directory=await mkdtemp(join(tmpdir(),'run-history-'));let component:any;
 try{
  const modulePath=join(directory,'component.mjs');await writeFile(modulePath,code);const Component=(await import(pathToFileURL(modulePath).href)).default;
  const target=window.document.createElement('main');window.document.body.append(target);
  const pending:any[]=[];
  const commands=createCommands(((command:string,args:any)=>command.startsWith('inspect_')?Promise.reject(Error('prepared unavailable inspection')):new Promise((resolve,reject)=>pending.push({command,args,resolve,reject}))) as any);
  commands.inspectSubscribe=async()=>{throw Error('prepared unavailable inspection');};
  const settle=async()=>{await Promise.resolve();await Promise.resolve();flushSync();};
  const page=(cursor:string|null=null)=>({definitionId:'workflow',cursor,entries:['a','b'].map(id=>({id,state:'held',inputSummary:'雪 <img src=x>',unavailable:false})),nextCursor:cursor?null:'b',unavailableRecords:true,unknownScopeRecords:true});
  const capture=(id:string)=>({id,definitionId:'workflow',definition:{revision:8,definition:{id:'workflow',name:'Captured <img src=x>',isolation:'perBlock',blocks:[{id:'first',name:'Captured first',prompt:'Own <script>bad</script>'}],connections:[],inputs:[]}},inputs:{values:{topic:'Captured input'},prompts:{first:'Prepared <img>'}},imageId:'retained-image',state:'held',cleanupPending:true,diagnostic:'held <script>',finalResponse:'Durable <img onerror=bad>',legacy:false,legacyConfiguration:null,blocks:[{blockId:'first',configuration:{revision:4,config:{name:'Settings <img>',model:'captured-model',reasoning:'high'}},result:{state:'succeeded',resolvedPrompt:'Actual <script>',finalResponse:'Predecessor durable'}},{blockId:'successor',configuration:null,result:null}]});
  const click=(text:string)=>{const button=Array.from(target.querySelectorAll('button')).find(b=>b.textContent.includes(text));assert.ok(button,text);button.click();flushSync();};
  flushSync(()=>{component=mount(Component,{target,props:{commands,definitionId:'workflow'}});});
  assert.deepEqual(pending[0].args,{definitionId:'workflow',cursor:null,limit:20});assert.equal(pending[0].command,'list_run_history');pending[0].resolve(page());await settle();
  assert.ok(target.textContent.includes('unsafe identities'));assert.ok(target.textContent.includes('may belong to other workflows'));
  click('Run a');assert.equal(pending[1].command,'run_detail');assert.deepEqual(pending[1].args,{definitionId:'workflow',id:'a'});
  click('Run b');pending[1].resolve(capture('a'));await settle();assert.ok(target.textContent.includes('Loading captured details'));assert.ok(!target.textContent.includes('captured-model'));
  pending[2].resolve(capture('b'));await settle();
  assert.ok(target.textContent.includes('captured-model / high'));assert.ok(target.textContent.includes('revision 8'));assert.ok(target.textContent.includes('Actual <script>'));assert.ok(target.textContent.includes('Predecessor durable'));assert.ok(target.textContent.includes('Not executed'));assert.equal(target.querySelectorAll('script,img').length,0);assert.ok(target.textContent.includes('Durable <img onerror=bad>'));
  assert.ok(!Array.from(target.querySelectorAll('button')).some(b=>/Stop|Start|execute/i.test(b.textContent)));
  click('Run a');const obsolete=pending.at(-1);click('Run b');const current=pending.at(-1);obsolete.reject(Error('obsolete secret'));await settle();assert.ok(target.textContent.includes('Loading captured details'));assert.ok(!target.textContent.includes('unavailable. Retry'));
  current.resolve(capture('a'));await settle();assert.ok(target.textContent.includes('Captured run unavailable'));assert.ok(!target.textContent.includes('captured-model'));
  click('Retry captured');pending.at(-1).reject(Error('current private failure'));await settle();assert.ok(target.textContent.includes('Captured run unavailable'));assert.ok(!target.textContent.includes('private failure'));
  click('Run a');const oldDetail=pending.at(-1);click('Older runs');const older=pending.at(-1);assert.deepEqual(older.args,{definitionId:'workflow',cursor:'b',limit:20});oldDetail.resolve(capture('a'));await settle();assert.ok(!target.textContent.includes('Captured run a'));
  older.resolve(page('b'));await settle();click('Newest page');const newest=pending.at(-1);newest.resolve(page());await settle();
  click('Refresh history');const oldPage=pending.at(-1); // Stale list finalizers must not hide a newer busy state.
  // The accessible control is disabled while loading; a workflow remount invalidates all requests.
  await unmount(component);component=null;oldPage.resolve(page());await settle();assert.equal(target.textContent,'');
  flushSync(()=>{component=mount(Component,{target,props:{commands,definitionId:'workflow'}});});pending.at(-1).resolve({...page(),definitionId:'other'});await settle();assert.ok(target.textContent.includes('Retained run list unavailable'));
  click('Refresh history');pending.at(-1).resolve(page());await settle();click('Run a');const unmounted=pending.at(-1);await unmount(component);component=null;unmounted.resolve(capture('a'));await settle();assert.equal(target.textContent,'');
  const app = await readFile(new URL('../src/App.svelte', import.meta.url), 'utf8');
  assertComponentProps(app, 'RunHistory', { commands: 'commands', definitionId: 'editor.working.id', onselect: 'selectHistory' });
 }finally{if(component)await unmount(component);await rm(directory,{recursive:true,force:true});window.happyDOM.abort();}
});
