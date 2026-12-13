import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import {compileComponent} from './compile-component.ts';
import {createCommands} from '../src/lib/commands.ts';
const window=new Window();
for(const key of ['document','Node','Element','HTMLElement','Text','Comment','Event','MouseEvent','HTMLMediaElement','MutationObserver'])Object.defineProperty(globalThis,key,{configurable:true,value:(window as any)[key]});
Object.defineProperty(globalThis,'window',{configurable:true,value:window});Object.defineProperty(globalThis,'navigator',{configurable:true,value:window.navigator});
const {mount,unmount,flushSync}=await import(new URL('../node_modules/svelte/src/index-client.js',import.meta.url).href);
const descriptors=[{id:'openaiResponses',label:'OpenAI Responses',auth:'apiKey',credentialVariable:'OPENAI_API_KEY',settings:['maxOutputTokens']},{id:'anthropicMessages',label:'Anthropic Messages',auth:'apiKey',credentialVariable:'ANTHROPIC_API_KEY',settings:['maxOutputTokens']}];
async function mounted(name:string,props:any){const code=await compileComponent(new URL(`../src/lib/${name}.svelte`,import.meta.url));const Component=(await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))).default;const target=window.document.createElement('main');window.document.body.append(target);let component:any;flushSync(()=>{component=mount(Component,{target,props});});await settle();return {target,component,close:async()=>{await unmount(component);target.remove();}};}
async function settle(){await new Promise(resolve=>setImmediate(resolve));flushSync();}
function button(target:any,text:string){const b=Array.from(target.querySelectorAll('button')).find((b:any)=>b.textContent.includes(text)) as any;assert.ok(b,`Missing button ${text}`);return b;}
function input(target:any,id:string,value:string){const field=target.querySelector('#'+id);assert.ok(field,`Missing field ${id}`);field.value=value;field.dispatchEvent(new window.Event('input',{bubbles:true}));flushSync();}
function select(target:any,id:string,value:string){const field=target.querySelector('#'+id);assert.ok(field);field.value=value;const query=field.querySelector.bind(field);field.querySelector=(s:string)=>s===':checked'?field.selectedOptions[0]:query(s);field.dispatchEvent(new window.Event('change',{bubbles:true}));flushSync();assert.equal(field.value,value);}
test('mounted direct editor saves explicit versioned settings through native adapter',async()=>{
 const calls:any[]=[];const commands=createCommands((async(command:string,args:any)=>{calls.push({command,args});if(command==='provider_descriptors')return descriptors;if(command==='save_configuration')return {config:args.request.config,revision:1};throw Error('Unexpected native command '+command);}) as any);
 const view=await mounted('ConfigurationManager',{configurations:[],commands,onchanged:async()=>{}});
 try{assert.deepEqual([...calls],[{command:'provider_descriptors',args:undefined}]);button(view.target,'New direct model configuration').click();flushSync();input(view.target,'config-name','Direct');input(view.target,'config-model','explicit-model');input(view.target,'config-tokens','2048');assert.ok(!view.target.querySelector('#config-reasoning'));button(view.target,'Save configuration').click();await settle();const request=calls.at(-1)!.args!.request;assert.deepEqual(request,{config:{schemaVersion:2,kind:'directModel',id:request.config.id,name:'Direct',provider:'openaiResponses',model:'explicit-model',maxOutputTokens:2048,credential:{kind:'environment',variable:'OPENAI_API_KEY'}},expectedRevision:null});assert.equal(view.component.shutdownState().dirty,false);assert.ok(view.target.textContent.includes('separately billed'));}finally{await view.close();}
});

test('mounted block inspector selects direct configuration with kind-specific summary',async()=>{
 const patches:any[]=[];
 const view=await mounted('BlockInspector',{definition,block:definition.blocks[0],configurations:[{config:direct,revision:6}],disabled:false,onpatch:(p:any)=>patches.push(p),onremove:()=>{}});
 try{assert.ok(view.target.textContent.includes('Model configuration'));assert.ok(view.target.textContent.includes('anthropicMessages'));assert.ok(view.target.textContent.includes('321'));select(view.target,'block-config','');select(view.target,'block-config','direct');assert.deepEqual(patches,[{configurationId:null},{configurationId:'direct'}]);assert.ok(!view.target.textContent.includes('undefined'));}finally{await view.close();}
});
test('readiness is manual and selected-provider-only with stale results rejected',async()=>{
 const calls:any[]=[];let finish:any;
 const commands=createCommands((async(command:string,args:any)=>{calls.push({command,args});if(command==='provider_descriptors')return descriptors;if(command==='provider_readiness')return new Promise(resolve=>{finish=resolve;});throw Error('Unexpected command');}) as any);
 const view=await mounted('ProviderReadiness',{commands});
 try{assert.deepEqual([...calls],[]);button(view.target,'Load provider descriptions').click();await settle();assert.deepEqual([...calls],[{command:'provider_descriptors',args:undefined}]);select(view.target,'readiness-provider','anthropicMessages');button(view.target,'Check selected provider binding').click();await settle();assert.equal(calls.at(-1)?.command,'provider_readiness');assert.deepEqual(calls.at(-1)?.args,{provider:'anthropicMessages'});finish({provider:'anthropicMessages',credential:'missing',message:'Launch with ANTHROPIC_API_KEY'});await settle();assert.ok(view.target.textContent.includes('missing'));assert.ok(view.target.textContent.includes('Launch with ANTHROPIC_API_KEY'));select(view.target,'readiness-provider','openaiResponses');assert.ok(!view.target.textContent.includes('Launch with ANTHROPIC_API_KEY'));button(view.target,'Check selected provider binding').click();await settle();finish({provider:'openaiResponses',credential:'configured',message:'Configured locally; no entitlement claim'});await settle();assert.ok(view.target.textContent.includes('Configured locally'));button(view.target,'Check selected provider binding').click();await settle();finish({provider:'anthropicMessages',credential:'configured',message:'Wrong provider result'});await settle();assert.ok(view.target.textContent.includes('response identity changed'));assert.ok(!view.target.textContent.includes('Wrong provider result'));button(view.target,'Check selected provider binding').click();await settle();await view.close();finish({provider:'openaiResponses',credential:'configured',message:'Configured'});await settle();assert.equal(view.target.textContent,'');}catch(e){await view.close();throw e;}
});
test('locked readiness disables discovery and binding checks without invoking native commands', async () => {
  const calls: string[] = [];
  const commands = createCommands(async (command) => {
    calls.push(command);
    assert.fail(`Unexpected native command: ${command}`);
  });
  const view = await mounted('ProviderReadiness', { commands, locked: true });
  try {
    const load = button(view.target, 'Load provider descriptions');
    const check = button(view.target, 'Check selected provider binding');
    assert.equal(load.disabled, true);
    assert.equal(check.disabled, true);
    assert.equal(view.target.querySelector('select')?.disabled, true);
    load.click();
    check.click();
    await settle();
    assert.deepEqual(calls, []);
  } finally {
    await view.close();
  }
});

test('descriptor refusal allows manual retry without probing any provider binding', async () => {
  const calls: unknown[] = [];
  const commands = createCommands(async <T>(command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args });
    assert.equal(command, 'provider_descriptors');
    if (calls.length === 1) throw { message: 'Descriptions unavailable' };
    return descriptors as T;
  });
  const view = await mounted('ProviderReadiness', { commands });
  try {
    const load = button(view.target, 'Load provider descriptions');
    load.click();
    await settle();
    assert.equal(view.target.querySelector('[role=alert]')?.textContent, 'Descriptions unavailable');
    assert.equal(load.disabled, false);
    assert.equal(button(view.target, 'Check selected provider binding').disabled, true);
    load.click();
    await settle();
    assert.equal(view.target.querySelector('[role=alert]'), null);
    const picker = view.target.querySelector('select');
    assert.ok(picker);
    assert.deepEqual([...picker.options].map((option) => option.value), [
      '', 'openaiResponses', 'anthropicMessages',
    ]);
    assert.equal(button(view.target, 'Check selected provider binding').disabled, true);
    assert.deepEqual(calls, [
      { command: 'provider_descriptors', args: undefined },
      { command: 'provider_descriptors', args: undefined },
    ]);
  } finally {
    await view.close();
  }
});

test('direct edit refusal retains exact draft revision and shutdown save retries without cloning proxies',async()=>{
 const calls:any[]=[];let refuse=true;
 const commands=createCommands((async(command:string,args:any)=>{if(command==='provider_descriptors')return descriptors;calls.push({command,args:structuredClone(args)});if(command==='save_configuration'){if(refuse)throw {message:'Revision conflict; draft retained'};return {config:args.request.config,revision:8};}if(command==='delete_configuration')throw {message:'Referenced configuration cannot be deleted'};throw Error('Unexpected command');}) as any);
 const saved={config:structuredClone(direct),revision:7};const view=await mounted('ConfigurationManager',{configurations:[saved],commands,onchanged:async()=>{}});
 try{button(view.target,'Captured direct · revision 7').click();flushSync();input(view.target,'config-model','edited-model');const identity=view.component.shutdownState().identity;button(view.target,'Save configuration').click();await settle();assert.ok(view.target.textContent.includes('Revision conflict'));assert.equal(view.component.shutdownState().identity,identity);assert.equal(saved.config.model,'captured-model');assert.equal(calls[0].args.request.expectedRevision,7);refuse=false;assert.equal(await view.component.saveDraft(),true);flushSync();assert.equal(calls[1].args.request.config.id,direct.id);assert.equal(calls[1].args.request.config.model,'edited-model');button(view.target,'Delete configuration…').click();flushSync();button(view.target,'Confirm delete configuration').click();await settle();assert.ok(view.target.textContent.includes('Referenced configuration'));assert.equal((view.target.querySelector('#config-model') as any).value,'edited-model');}finally{await view.close();}
});
test('provider changes reset binding model and cap while invalid caps refuse save',async()=>{
 const writes:any[]=[];const commands=createCommands((async(command:string,args:any)=>{if(command==='provider_descriptors')return descriptors;writes.push(args);return {config:args.request.config,revision:1};}) as any);
 const view=await mounted('ConfigurationManager',{configurations:[],commands,onchanged:async()=>{}});
 try{button(view.target,'New direct model configuration').click();flushSync();input(view.target,'config-model','old-model');input(view.target,'config-tokens','9000');select(view.target,'config-provider','anthropicMessages');assert.equal((view.target.querySelector('#config-model') as any).value,'');assert.equal((view.target.querySelector('#config-tokens') as any).value,'1024');assert.ok(view.target.textContent.includes('ANTHROPIC_API_KEY'));input(view.target,'config-model','explicit-new-model');input(view.target,'config-tokens','65537');assert.ok(button(view.target,'Save configuration').disabled);assert.equal(await view.component.saveDraft(),false);assert.deepEqual([...writes],[]);input(view.target,'config-tokens','65536');button(view.target,'Save configuration').click();await settle();assert.equal(writes.length,1);assert.equal(writes[0].request.config.credential.variable,'ANTHROPIC_API_KEY');}finally{await view.close();}
});
test('legacy editor stays unversioned and unknown version-only rows refuse editing',async()=>{
 const legacy={id:'legacy',name:'Legacy',model:'old-model',reasoning:'high'};const calls:any[]=[];
 const commands=createCommands((async(command:string,args:any)=>{if(command==='provider_descriptors')return descriptors;calls.push(args);return {config:args.request.config,revision:3};}) as any);
 const view=await mounted('ConfigurationManager',{configurations:[{config:legacy,revision:2},{config:{...legacy,id:'unknown',name:'Unknown',schemaVersion:99},revision:1}],commands,onchanged:async()=>{}});
 try{button(view.target,'Unknown · revision 1').click();flushSync();assert.ok(view.target.textContent.includes('Unsupported configuration'));assert.equal(view.target.querySelector('#config-model'),null);button(view.target,'Legacy · revision 2').click();flushSync();assert.ok(view.target.textContent.includes('Legacy Codex agent'));input(view.target,'config-model','legacy-edited');button(view.target,'Save configuration').click();await settle();assert.deepEqual([...calls],[{request:{config:{...legacy,model:'legacy-edited'},expectedRevision:2}}]);assert.equal(view.target.querySelector('#config-provider'),null);}finally{await view.close();}
});
test('direct retained history uses captured settings not Docker evidence or inspection calls',async()=>{
 const calls:string[]=[];const detail={id:'capture',definitionId:'workflow',state:'succeeded',cleanupPending:false,imageId:'',definition:{definition,revision:4},inputs:{values:{},prompts:{a:'Prepared'}},blocks:[{blockId:'a',configuration:{config:direct,revision:2},result:{state:'succeeded',resolvedPrompt:'Executed',finalResponse:'Text'}}],legacy:false,finalResponse:'Text',diagnostic:''};
 const commands=createCommands((async(command:string)=>{calls.push(command);if(command==='list_run_history')return {definitionId:'workflow',cursor:null,nextCursor:null,entries:[{id:'capture',state:'succeeded',inputSummary:'Prepared'}]};if(command==='run_detail')return detail;throw Error('Unrelated history dispatch '+command);}) as any);
 const view=await mounted('RunHistory',{commands,definitionId:'workflow'});
 try{button(view.target,'Run capture').click();await settle();assert.ok(view.target.textContent.includes('anthropicMessages'));assert.ok(view.target.textContent.includes('321'));assert.ok(!view.target.textContent.includes('Captured image:'));assert.ok(!view.target.textContent.includes('isolation perRun'));assert.ok(view.target.textContent.includes('No workspace artifacts'));assert.deepEqual([...calls],['list_run_history','run_detail']);}finally{await view.close();}
});
test('run preparation describes both execution kinds without automatic readiness or consent',async()=>{
 let settings=0;const calls:string[]=[];const commands=createCommands((async(command:string)=>{calls.push(command);throw Error('No native reads on preparation mount');}) as any);
 const view=await mounted('RunPreparation',{commands,definition,revision:1,dirty:false,locked:false,pending:false,admissionError:'',onsave:async()=>null,onstart:async()=>{},onretry:async()=>{},onclose:()=>{},onsettings:()=>{settings++;}});
 try{assert.ok(view.target.textContent.includes('Direct models use the selected API key'));assert.ok(view.target.textContent.includes('native per-run charge confirmation'));assert.ok(view.target.textContent.includes('cannot mix'));assert.deepEqual([...calls],[]);button(view.target,'Open Settings / readiness').click();assert.equal(settings,1);}finally{await view.close();}
});
const direct={schemaVersion:2,kind:'directModel',id:'direct',name:'Captured direct',provider:'anthropicMessages',model:'captured-model',maxOutputTokens:321,credential:{kind:'environment',variable:'ANTHROPIC_API_KEY'}};
const definition={schemaVersion:1,id:'workflow',name:'Prepared',isolation:'perRun',inputs:[],connections:[],blocks:[{id:'a',name:'A',prompt:'Template',configurationId:'direct',position:{x:0,y:0}}]};
test('captured direct block displays immutable provider and cap without agent isolation claims',async()=>{
 const detail={id:'capture',definition:{definition,revision:4},inputs:{values:{},prompts:{a:'Prepared'}},blocks:[{blockId:'a',configuration:{config:direct,revision:2},result:{state:'succeeded',resolvedPrompt:'Executed',finalResponse:'Text'}}],legacy:false};
 const view=await mounted('CapturedRunBlock',{detail,blockId:'a'});
 try{assert.ok(view.target.textContent.includes('anthropicMessages'));assert.ok(view.target.textContent.includes('captured-model'));assert.ok(view.target.textContent.includes('321'));assert.ok(view.target.textContent.includes('no tools'));assert.ok(!view.target.textContent.includes('undefined'));assert.ok(!view.target.textContent.includes('Docker'));}finally{await view.close();}
});
