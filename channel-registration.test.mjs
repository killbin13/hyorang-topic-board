import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import R from './channel-registration.js';

const id='a'.repeat(32), cid='UC'+'aB'.repeat(11), canonical=R.canonical(cid);
const p=R.request('register',['@여행'],id);
const c={id:'yt-test',youtubeChannelId:cid,name:'공개 채널',handle:'@여행'};
const z={schemaVersion:1,requestId:id,action:'register',status:'complete',channels:[{...c,collectionStatus:'success'}],candidates:[]};

test('request envelope has only approved fields, preserves UC case and Unicode',()=>{
  const inputs=['@여행','https://www.youtube.com/@%EC%97%AC%ED%96%89',cid,canonical];
  const u=new URL(R.issueUrl({...R.request('register',inputs,id),folderId:'secret',notes:'private',saved:['note']}));
  assert.equal(u.origin+u.pathname,'https://github.com/killbin13/hyorang-topic-board/issues/new');
  assert.equal(u.searchParams.get('body'),'HYORANG_CHANNEL_REQUEST_V1\n```json\n'+JSON.stringify({...p,channels:['@여행',canonical]},null,2)+'\n```');
  assert.throws(()=>R.request('register',Array(6).fill(cid),id));assert.throws(()=>R.request('search','a'.repeat(81),id));
});
test('does not accept credentials, host confusion, URL normalization, arbitrary paths or separators',()=>{
  for(const x of ['https://youtube.com:443/@abc','https://youtube.com@bad.invalid/@abc','https://a.youtube.com/@abc','https://youtube.com/@abc?q=1','https://youtube.com/@abc#','https://youtube.com/a/../@abc','https://youtube.com/@a%2Fb','https://youtu.be/a','https://youtube.com/@a%23x','http://youtube.com/@abc','@abc\u0000d','https://youtube.com/channel/uc'+'A'.repeat(22)])assert.throws(()=>R.ref(x),undefined,x);
});
test('lookup requires an existing exact channel with real records, never chooses a name match',()=>{
  assert.equal(R.findPublished(cid,{channels:[c],videos:[]}),null);assert.equal(R.findPublished(cid,{channels:[c],videos:[{channelId:c.id}]}),c);
  assert.equal(R.findPublished('UC'+'ab'.repeat(11),{channels:[c],videos:[{channelId:c.id}]}),null);
  assert.equal(R.findPublished('@여행',{channels:[c,{...c,id:'other'}],videos:[{channelId:c.id},{channelId:'other'}]}),null);
});
test('new public folder/channels merge once while local edits, deletions, notes and saves survive',()=>{
  const seed={folders:[{id:'vlog',name:'V',channelIds:['a','b']}]};const local={folders:[{id:'vlog',name:'Mine',channelIds:['b']},{id:'own',name:'Own',channelIds:[]}],saved:['v'],analyses:{v:'private'}};
  const next={folders:[...seed.folders,{id:'collected',name:'수집 채널',channelIds:['new']}]};R.mergePublic(local,next,seed);const f=local.folders[2];assert.deepEqual(f.channelIds,['new']);f.channelIds=[];f.name='custom';next.folders[1].channelIds.push('newer');R.mergePublic(local,next,seed);assert.deepEqual(f,{id:'collected',name:'custom',channelIds:['newer']});assert.deepEqual(local.folders[0],{id:'vlog',name:'Mine',channelIds:['b']});local.folders.pop();R.mergePublic(local,next,seed);assert.equal(local.folders.length,2);assert.deepEqual(local.saved,['v']);assert.deepEqual(local.analyses,{v:'private'});
});
test('validates matched receipt, candidates and safe links; cannot finish without published channel and videos',()=>{
  for(const bad of [{requestId:'0'.repeat(32)},{action:'search'},{status:'fake'},{channels:[]},{channels:[{...c,collectionStatus:'error'}]}])assert.throws(()=>R.resultFor(p,{...z,...bad}));
  assert.equal(R.resultFor(p,{...z,issueUrl:'javascript:alert(1)'}).issueUrl,'');
  const r=R.resultFor(p,z), f={channelIds:[]};assert.equal(R.reconcile(r,{channels:[c],videos:[]},f),false);assert.equal(R.reconcile(r,{channels:[{...c,youtubeChannelId:cid.toLowerCase()}],videos:[{channelId:c.id}]},f),false);assert.deepEqual(f.channelIds,[]);
  const partial=R.resultFor(p,{...z,status:'partial',channels:[...z.channels,{...c,id:'failed',collectionStatus:'error'}]});assert.equal(R.reconcile(partial,{channels:[c],videos:[{channelId:c.id}]},f),true);assert.deepEqual(f.channelIds,[c.id]);
});

test('verified current empty RSS is a successful registration, not missing data',()=>{
 const requestedAt='2026-10-02T08:00:00Z', fetchedAt='2026-10-02T08:01:00Z';const r=R.resultFor(p,{...z,requestedAt,channels:[{...c,collectionStatus:'success',videoCount:0}]});const f={channelIds:[]};const row={id:c.id,status:'success',entryCount:0,fetchedAt};const board={channels:[c],videos:[],autoRefresh:{lastAttemptAt:fetchedAt,channels:[row]}};assert.equal(R.reconcile(r,board,f),true);assert.deepEqual(f.channelIds,[c.id]);assert.equal(R.findPublished(cid,board),c);for(const changes of [{status:'error'},{entryCount:null},{entryCount:1},{fetchedAt:'2026-10-01T00:00:00Z'}])assert.equal(R.reconcile(r,{...board,autoRefresh:{lastAttemptAt:changes.fetchedAt||fetchedAt,channels:[{...row,...changes}]}},f),false);
});
// Execute the actual inline board and its event handlers offline, without opening GitHub or using a DOM dependency.
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const script=html.match(/<script>\(function\(\)\{([\s\S]*?)<\/script>/)[0].slice(8,-9);
const helpers=readFileSync(new URL('./channel-registration.js',import.meta.url),'utf8');
const seed={schemaVersion:1,datasetId:'hyorang-outlier-board',revision:'1',capturedAt:'2026-10-02T00:00:00Z',channels:[{id:'old',name:'Old',handle:'@old'}],videos:[{id:'bbbbbbbbbbb',title:'Old video',channelId:'old',format:'unknown',providerMultiplier:null,youtubeUrl:'https://www.youtube.com/watch?v=bbbbbbbbbbb'}],folders:[{id:'vlog',name:'Old',channelIds:['old']}],taxonomy:{needs:[],patterns:[]}};
const storageKey='hyorang-outlier-prototype-v1';
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function start(store,serve,{visibility='visible'}={}){
 const elements=new Map(),intervals=[],documentEvents={},windowEvents={};const el=k=>{if(!elements.has(k))elements.set(k,{dataset:{},classList:{toggle(){},remove(){}},handlers:{},value:'',addEventListener(n,fn){this.handlers[n]=fn;},setAttribute(){},focus(){},showModal(){this.open=true;},close(){this.open=false;}});return elements.get(k);};
 el('#seed-data').textContent=JSON.stringify(seed);const location=new URL('https://example.invalid/board/');
 const ctx=vm.createContext({crypto:webcrypto,URL,Uint8Array,AbortController,fetch:async(url,opts)=>{const val=serve(new URL(String(url)),opts);return {status:val==null?404:200,ok:val!=null,text:async()=>JSON.stringify(val)};},location,history:{replaceState(){}},setTimeout,clearTimeout,setInterval:f=>intervals.push(f),document:{visibilityState:visibility,querySelector:el,querySelectorAll:()=>[],getElementById:k=>el('#'+k),addEventListener(n,fn){(documentEvents[n]||=[]).push(fn);}},localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},addEventListener(n,fn){(windowEvents[n]||=[]).push(fn);}});
 ctx.window=ctx;vm.runInContext(helpers,ctx);vm.runInContext(script,ctx);return {el,ctx,poll:intervals[0],refresh:()=>intervals.at(-1)(),visibility:value=>{ctx.document.visibilityState=value;for(const fn of documentEvents.visibilitychange||[])fn();},online:()=>{for(const fn of windowEvents.online||[])fn();},click:(k,d={})=>el(k).handlers.click({target:{closest:()=>({dataset:d})}}),submit:(action,value)=>{el('#reg-action').value=action;el('#reg-input').value=value;el('#reg-form').handlers.submit({preventDefault(){}});}};
}
test('real UI handles local shortcut, explicit search choice, reload, missing result and delayed Pages publication',async()=>{
 const store=new Map([[storageKey,JSON.stringify({saved:['bbbbbbbbbbb'],analyses:{bbbbbbbbbbb:{script:'secret note'}},folders:[...seed.folders,{id:'own',name:'private folder',channelIds:[]}]})]]);let board=seed;const results=new Map(),network=[];
 const serve=(u,opts)=>{network.push({u,opts});return u.pathname.endsWith('board-data.json')?board:results.get(u.pathname.split('/').pop());};const read=()=>JSON.parse(store.get(storageKey));
 let ui=start(store,serve);await flush();ui.click('#folder-tabs',{folder:'own'});ui.click('#add-channel');ui.submit('register','@old');assert.deepEqual(read().folders[1].channelIds,['old']);assert.equal(read().channelRequests.length,0);
 ui.submit('search','여행');let s=read().channelRequests[0];assert.equal(s.folderId,'own');assert.equal(s.opened,false);assert.match(ui.el('#reg-history').innerHTML,/소유자 제출 필요/);assert.doesNotMatch(ui.el('#reg-history').innerHTML.match(/href="([^"]+)"/)[1],/private|secret/);
 ui.click('#reg-history',{check:s.payload.requestId});await flush();assert.match(ui.el('#reg-history').innerHTML,/미제출 또는 처리/);results.set(s.payload.requestId+'.json',{...s.payload,status:'needs-selection',channels:[],candidates:[{...c,name:'<img onerror=x>'}]});ui.poll();await flush();assert.match(ui.el('#reg-history').innerHTML,/&lt;img onerror=x&gt;/);assert.equal(read().channelRequests.length,1);
 ui.click('#reg-history',{select:s.payload.requestId,index:'0'});let r=read().channelRequests[0];assert.equal(r.folderId,'own');assert.deepEqual(r.payload.channels,[canonical]);ui.click('#reg-history',{check:r.payload.requestId});await flush();results.set(r.payload.requestId+'.json',{...z,requestId:r.payload.requestId});
 ui=start(store,serve);await flush();assert.equal(read().channelRequests[0].terminal,false);assert.deepEqual(read().folders[1].channelIds,['old']);board={...seed,revision:'2',channels:[...seed.channels,c],videos:[...seed.videos,{...seed.videos[0],id:'ccccccccccc',channelId:c.id}],folders:[...seed.folders,{id:'collected',name:'수집 채널',channelIds:[c.id]}]};ui.poll();await flush();r=read().channelRequests[0];assert.equal(r.terminal,true);assert.deepEqual(read().folders[1].channelIds,['old',c.id]);assert.deepEqual(read().folders[0].channelIds,['old']);assert.equal(ui.ctx.HyorangOutlierBoard.summary().videos,2);assert.deepEqual(read().saved,['bbbbbbbbbbb']);assert.equal(read().analyses.bbbbbbbbbbb.script,'secret note');assert.ok(network.filter(x=>x.u.pathname.includes('/requests/')).every(x=>x.opts.cache==='no-store' && x.u.searchParams.has('_')));
});

test('published registry loads once in background, on return and online, and survives reload',async()=>{
 const store=new Map([[storageKey,JSON.stringify({saved:['bbbbbbbbbbb'],analyses:{bbbbbbbbbbb:{script:'private fixture'}},folders:seed.folders})]]);
 const next={...seed,revision:'2',channels:[...seed.channels,c],videos:[...seed.videos,{...seed.videos[0],id:'ccccccccccc',channelId:c.id}],folders:[...seed.folders,{id:'collected',name:'수집 채널',channelIds:[c.id]}],autoRefresh:{enabled:true,status:'success',lastAttemptAt:'2026-10-03T00:00:00Z',lastSuccessfulAt:'2026-10-03T00:00:00Z',channels:[]}};
 const requests=[];const serve=(u,opts)=>{requests.push({u,opts});return u.pathname.endsWith('board-data.json')?next:null;};
 let ui=start(store,serve,{visibility:'hidden'});await flush();assert.equal(requests.length,1);assert.equal(ui.ctx.HyorangOutlierBoard.summary().videos,2);assert.equal(ui.ctx.HyorangOutlierBoard.summary().channels,2);assert.equal(ui.ctx.HyorangOutlierBoard.summary().scoreMode,'research');
 ui.refresh();await flush();assert.equal(requests.length,1,'periodic reads remain paused while hidden');ui.visibility('visible');await flush();assert.equal(requests.length,2);ui.visibility('hidden');await flush();assert.equal(requests.length,2);ui.online();await flush();assert.equal(requests.length,3);
 ui=start(store,serve,{visibility:'hidden'});await flush();assert.equal(requests.length,4);assert.equal(ui.ctx.HyorangOutlierBoard.summary().videos,2);const saved=JSON.parse(store.get(storageKey));assert.deepEqual(saved.saved,['bbbbbbbbbbb']);assert.equal(saved.analyses.bbbbbbbbbbb.script,'private fixture');assert.deepEqual(saved.folders[0],seed.folders[0]);assert.equal(saved.folders.filter(f=>f.id==='collected').length,1);assert.ok(requests.every(r=>r.opts.cache==='no-store'));
});

test('direct official lookup is immediate, bounded to YouTube and does not require a GitHub request',()=>{
 assert.equal(R.lookupUrl('register','@SAKHWI'),'https://www.youtube.com/@SAKHWI');assert.equal(R.lookupUrl('register',canonical),canonical);const u=new URL(R.lookupUrl('search','삭휘 SakHwi'));assert.equal(u.origin,'https://www.youtube.com');assert.equal(u.pathname,'/results');assert.equal(u.searchParams.get('search_query'),'삭휘 SakHwi');for(const x of ['https://user:private@youtube.com/@abc','https://youtube.com/a/../@abc','https://evil.invalid/@abc'])assert.throws(()=>R.lookupUrl('register',x));
});
test('same pending request is reused by folder and exact UC, but terminal retries remain possible',()=>{
 const first={payload:R.request('register',['@SAKHWI'],id),folderId:'own',opened:false,terminal:false};const opened={...first,opened:true};assert.equal(R.findPending([first,opened],R.request('register',['@sakhwi'],'b'.repeat(32)),'own'),opened);assert.equal(R.findPending([first],first.payload,'other'),null);assert.equal(R.findPending([{...first,terminal:true}],first.payload,'own'),null);const a=R.request('register',['UC'+'aB'.repeat(11)],id),b=R.request('register',['UC'+'ab'.repeat(11)],id);assert.equal(R.findPending([{payload:a,folderId:'own'}],b,'own'),null);
});
test('real UI reuses pending requests, keeps typed text on mode change, and creates no request for direct lookup',async()=>{
 const store=new Map();const ui=start(store,()=>seed);await flush();ui.click('#add-channel');ui.submit('register','@SAKHWI');const read=()=>JSON.parse(store.get(storageKey));const first=read().channelRequests[0].payload.requestId;ui.submit('register','@sakhwi');assert.equal(read().channelRequests.length,1);assert.equal(read().channelRequests[0].payload.requestId,first);assert.match(ui.el('#reg-feedback').textContent,/이미 준비/);ui.el('#reg-action').value='search';ui.el('#reg-input').value='삭휘';ui.el('#reg-action').handlers.change();assert.equal(ui.el('#reg-input').value,'삭휘');assert.equal(new URL(ui.el('#reg-direct').href).searchParams.get('search_query'),'삭휘');assert.equal(ui.el('#reg-direct').hidden,false);assert.equal(read().channelRequests.length,1);ui.el('#reg-action').value='register';ui.el('#reg-input').value='https://evil.invalid/@abc';ui.el('#reg-input').handlers.input();assert.equal(ui.el('#reg-direct').hidden,true);assert.equal(read().channelRequests.length,1);
});

test('pattern host uses current filters or full folder without sending local notes to the engine',async()=>{
 const store=new Map([[storageKey,JSON.stringify({saved:[],analyses:{bbbbbbbbbbb:{script:'private fixture'}},folders:[{id:'vlog',name:'Fixture folder',channelIds:['old']}]})]]);const ui=start(store,()=>seed);await flush();let config,opened=0;ui.ctx.PatternAnalysis={analyze(){}};ui.ctx.PatternWorkbench={create(c){config=c;return{open(){opened++;}};}};ui.ctx.HyorangTitleAI.openRules();assert.equal(opened,1);const before=config.getContext();assert.equal(before.folderName,'Fixture folder');assert.equal(before.folderVideos.length,1);assert.ok(!Object.hasOwn(before,'analyses'));assert.ok(!Object.hasOwn(before,'saved'));assert.equal(typeof config.onAnalyze,'function');assert.equal(typeof config.onToggleSave,'function');assert.equal(config.isSaved('bbbbbbbbbbb'),false);config.onToggleSave('missing');assert.deepEqual(JSON.parse(store.get(storageKey)).saved,[]);config.onToggleSave('bbbbbbbbbbb');assert.deepEqual(JSON.parse(store.get(storageKey)).saved,['bbbbbbbbbbb']);assert.equal(JSON.parse(store.get(storageKey)).analyses.bbbbbbbbbbb.script,'private fixture');config.onToggleSave('bbbbbbbbbbb');assert.deepEqual(JSON.parse(store.get(storageKey)).saved,[]);
 ui.el('#search').value='no matching fixture';ui.el('#search').handlers.input.call(ui.el('#search'));const after=config.getContext();assert.equal(after.currentVideos.length,0);assert.equal(after.folderVideos.length,1);ui.ctx.HyorangTitleAI.openRules();assert.equal(opened,2);
});

test('title AI primary host projects public fields and keeps rule reference separate',async()=>{const store=new Map([[storageKey,JSON.stringify({saved:[],analyses:{bbbbbbbbbbb:{script:'private fixture'}},folders:[{id:'vlog',name:'private folder',channelIds:['old']}]})]]);const ui=start(store,()=>seed);await flush();let factory,panel,opens=0;ui.ctx.TitleAI={create(c){factory=c;return{};}};ui.ctx.TitleAIPanel={create(c){panel=c;return{open(){opens++;}};}};ui.ctx.PatternWorkbench={};ui.click('#pattern-button');assert.equal(opens,1);const ctx=factory.getContext();assert.equal(ctx.currentVideos.length,1);assert.equal(ctx.folderVideos.length,1);assert.ok(!Object.hasOwn(ctx,'folderName'));assert.ok(!Object.hasOwn(ctx,'saved'));assert.ok(!Object.hasOwn(ctx,'analyses'));assert.equal(typeof panel.onRuleReference,'function');assert.equal(typeof panel.onContentAI,'function');assert.equal(typeof ui.ctx.HyorangTitleAI.snapshot,'function');assert.equal(ui.ctx.HyorangTitleAI.directProviderApi,false);assert.equal(JSON.parse(store.get(storageKey)).analyses.bbbbbbbbbbb.script,'private fixture');});
