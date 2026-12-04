import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Panel = require('./title-ai-panel.js');
const vid = 'aBcDeFgHiJ1';
const report = { threshold: 1.5, categories: { needs: [{ id:'need-safe', kind:'needs', label:'<욕구>', matchedCount:1, channelCount:1, scoredCount:1, aboveCount:1, belowCount:0, evidence:[{id:vid,title:'<실제 제목>',spans:[{start:0,end:2}],score:2}] }], topics: [], titles: [] } };
const ready = { analysis:{provider:'existing-openai-aside',model:'gpt-recorded',generatedAt:'2026-01-01T00:00:00Z',summary:'<요약>',limitations:['제목만 읽음']}, snapshot:{rows:[{id:vid,title:'공개 제목',format:'long'}],createdAt:'2026-01-01T00:00:00Z',scoreMode:'provider',threshold:1.5,scope:'current',key:'internal-only'}, report };
const wb = { renderReport: ({report,engine,state}) => '<div class="proof">'+report.categories[state.kind][0].label+' '+engine.segments('<실제 제목>',[{start:0,end:2}]).map(x=>x.matched?'['+x.text+']':x.text).join('')+'</div>' };
const text = h => h.replace(/<[^>]*>/g,'');
class Root { constructor(){this.innerHTML='';this.hidden=true;this.handlers={};} addEventListener(n,f){this.handlers[n]=f;} removeEventListener(n){delete this.handlers[n];} querySelector(){return null;} }
const wait = () => new Promise(r=>setTimeout(r,0));
function target(attrs) { return { target: { closest: () => ({ hasAttribute:n => Object.prototype.hasOwnProperty.call(attrs,n), getAttribute:n => attrs[n] || null }) } }; }

test('pure render escapes stored analysis and exposes actual title-report renderer only', () => {
  const h = Panel.render({scope:'current',data:ready,jobs:[],kind:'needs',patternId:'need-safe',evidenceFilter:'all',sort:'score',visible:6}, {currentVideos:[{id:vid,title:'공개 제목',format:'long'}]}, wb);
  assert.match(h, /&lt;요약&gt;/);
  assert.match(h, /결과에 기록된 모델: [^<]*OpenAI/);
  assert.match(h, /제목·썸네일 분석 · Aside AI/);
  assert.doesNotMatch(h, /ChatGPT/);
  assert.match(h, /\[<실\]/);
  assert.doesNotMatch(h, /internal-only/);
});
test('empty and ready states are distinct and do not invent a report', () => {
  const empty = Panel.render({scope:'current',jobs:[],kind:'needs'}, {currentVideos:[]}, wb);
  assert.match(empty, /이 범위에 맞는 저장된 제목 분석이 없습니다/);
  assert.doesNotMatch(empty, /proof/);
  const h = Panel.render({scope:'current',data:ready,jobs:[],kind:'needs'}, {currentVideos:ready.snapshot.rows}, wb);
  assert.match(h, /pattern-workbench/);
  assert.match(h, /proof/);
});
test('visible UI hides internal ids while keeping them in data attributes', () => {
  const h = Panel.render({scope:'current',data:ready,jobs:[{id:'secret-job-id',status:'paused',pauseReason:'quota'}],kind:'needs'}, {currentVideos:[{id:vid,title:'실제 공개 제목'}]}, wb);
  assert.ok(!text(h).includes('secret-job-id'));
  assert.ok(!text(h).includes(vid));
  assert.match(h, /data-job="secret-job-id"/);
  assert.match(h, /일시중지/);
});
test('scope selection, explicit combined enqueue, and distinct callbacks work', async () => {
  const root = new Root(), calls=[], seen=[];
  const api = {get:async scope => scope==='folder'?{...ready,snapshot:{...ready.snapshot,scope:'folder'}}:ready,jobs:async()=>[],snapshot:async scope=>calls.push('snapshot:'+scope),enqueue:async (scope,options)=>calls.push(['enqueue',scope,options])};
  const c = Panel.create({root,api,workbench:wb,getContext:()=>({currentVideos:[{id:vid,title:'공개 제목',format:'long'}],folderVideos:[{id:vid,title:'공개 제목',format:'long'},{id:'bBcDeFgHiJ2',title:'two',format:'long'}],folderName:'묶음'}),onRuleReference:()=>seen.push('rules'),onContentAI:()=>seen.push('content')});
  await wait();
  await root.handlers.click(target({'data-tai-scope':'folder'}));
  assert.match(root.innerHTML,/폴더 전체 2/);
  await root.handlers.click(target({'data-tai-enqueue':''}));
  assert.deepEqual(calls,[['enqueue','folder',{refreshSources:true}]]);
  await root.handlers.click(target({'data-tai-rules':''}));
  await root.handlers.click(target({'data-tai-content':''}));
  assert.deepEqual(seen,['rules','content']); c.destroy();
});
test('enqueue freeze failure does not claim enqueue success', async () => {
  const root = new Root();
  const c = Panel.create({root,api:{get:async()=>null,jobs:async()=>[],enqueue:async()=>{throw new Error('too-many-titles');}},getContext:()=>({currentVideos:[{id:vid,title:'공개 제목',format:'long'}]})});
  await wait(); await root.handlers.click(target({'data-tai-enqueue':''}));
  assert.match(root.innerHTML,/too-many-titles/);
  assert.doesNotMatch(root.innerHTML,/로컬 대기열에 등록했습니다/); c.destroy();
});
test('safe span segmentation rejects unsafe ranges', () => {
  assert.deepEqual(Panel._test.safeSegments('abc',[{start:0,end:2},{start:-1,end:3},{start:1,end:5}]),[{text:'ab',matched:true},{text:'c',matched:false}]);
});

test('workbench more button extends title report evidence visibility', async () => {
  const root = new Root();
  const evidenceWb = { renderReport: ({state}) => '<button data-pw-more>더 보기</button><span class="visible">'+state.visible+'</span>' };
  const c = Panel.create({root,api:{get:async()=>ready,jobs:async()=>[]},workbench:evidenceWb,getContext:()=>({currentVideos:[{id:vid,title:'공개 제목',format:'long'}]})});
  await wait();
  assert.match(root.innerHTML,/visible">6/);
  await root.handlers.click(target({'data-pw-more':''}));
  assert.match(root.innerHTML,/visible">12/);
  c.destroy();
});

test('automatic registration is honest about delay and completed dedup does not ask for another run',()=>{assert.match(Panel._test.enqueueMessage({status:'queued'},{enabled:true}),/다음 Aside 확인/);assert.match(Panel._test.enqueueMessage({status:'completed'},{enabled:true}),/이미 완료/);assert.doesNotMatch(Panel._test.enqueueMessage({status:'completed'},{enabled:true}),/문구를 보내/);const h=Panel.render({scope:'current',jobs:[],kind:'needs',automation:{enabled:true,intervalMinutes:10,lastCheckedAt:new Date().toISOString(),lastState:'idle',fresh:true}},{currentVideos:[]},wb);assert.match(h,/10분 자동 확인 설정됨/);assert.match(h,/PC와 Aside/);assert.doesNotMatch(h,/수동 처리: 등록 후/);});
test('async worker completion replaces queued instruction with saved-result state',async()=>{const root=new Root();let done=false,listener;const api={get:async()=>done?ready:null,jobs:async()=>[{id:'job',status:done?'completed':'queued'}],snapshot:async()=>({}),enqueue:async()=>({id:'job',status:'queued'}),automation:()=>({enabled:true}),subscribe:f=>(listener=f,()=>{})};const panel=Panel.create({root,api,workbench:wb,getContext:()=>({currentVideos:ready.snapshot.rows})});await wait();await root.handlers.click(target({'data-tai-enqueue':''}));assert.match(root.innerHTML,/자동 처리 대기열에 등록/);done=true;listener();await wait();assert.match(root.innerHTML,/제목 분석이 완료되어 결과를 저장/);assert.doesNotMatch(root.innerHTML,/문구를 보내 실제 실행/);panel.destroy();});

test('read-only settings update independently of a saved title result', async () => {
  const root = new Root(); let id = 'claude-sonnet-4-5';
  const panel = Panel.create({root, api:{get:async()=>ready,jobs:async()=>[]}, getContext:()=>({currentVideos:ready.snapshot.rows}),getEngineStatus:()=>({version:1,route:'aside-agent',configuredModel:{connection:'anthropic',family:'anthropic',modelId:id,source:'routine-config'}})});
  await wait();
  assert.match(root.innerHTML,/루틴 설정 모델:<\/b> [^<]*Claude[^<]*claude-sonnet-4-5/);
  assert.match(root.innerHTML,/최근 실행에서 확인된 모델:<\/b> 미기록/);
  id = 'claude-opus-4-5'; await panel.refresh();
  assert.match(root.innerHTML,/claude-opus-4-5/);
  assert.match(root.innerHTML,/결과에 기록된 모델: [^<]*OpenAI/);
  panel.destroy();
});

test('preview isolates confirmed public long titles and does not recompute a historical mixed report',()=>{
  const rows=[{id:vid,title:'<공개>',format:'long',thumbnail:'https://untrusted.invalid/x'}, {id:'bBcDeFgHiJ2',title:'SHORT_ONLY',format:'short'}, {id:'cBcDeFgHiJ3',title:'UNKNOWN_ONLY',durationSeconds:90}];
  const old={...ready,snapshot:{...ready.snapshot,rows},analysis:{...ready.analysis,summary:'HISTORIC_MIXED_SUMMARY'}}; const serial=JSON.stringify(old);
  const raw=[...rows,{id:'dBcDeFgHiJ4',title:'PRIVATE_ONLY',format:'long',private:true},{id:'bad/id',title:'INVALID_ID',format:'long'}];
  const h=Panel.render({data:old,jobs:[],kind:'needs'},{currentVideos:raw},{renderReport(){throw Error('not a long-only report');}});
  assert.match(h,/확인된 롱폼 1편 · 쇼츠 1편 제외 · 형식 미확인 1편 제외/);assert.match(h,/이전 범위의 제목 보고서는 보존/);assert.ok(h.includes('https://i.ytimg.com/vi/aBcDeFgHiJ1/maxresdefault.jpg'));assert.match(h,/&lt;공개&gt;/);
  assert.doesNotMatch(h,/untrusted.invalid|HISTORIC_MIXED_SUMMARY|PRIVATE_ONLY|SHORT_ONLY|UNKNOWN_ONLY|INVALID_ID|표시할 수 없습니다/);assert.equal(JSON.stringify(old),serial);
  const missing=Panel.render({jobs:[{status:'completed',snapshot:old.snapshot}],kind:'needs'},{currentVideos:raw},wb);assert.match(missing,/이전 범위의 제목 보고서는 보존/);
});
test('opening, browsing, and enlarging thumbnails never enqueue or snapshot',async()=>{
  const root=new Root(),writes=[],videos=Array.from({length:6},(_,i)=>({id:'LongForm00'+i,title:'Only '+i,durationSeconds:181}));
  const panel=Panel.create({root,api:{get:()=>null,jobs:()=>[],snapshot:()=>writes.push('snapshot'),enqueue:()=>writes.push('enqueue')},getContext:()=>({currentVideos:videos})});panel.open();await wait();assert.match(root.innerHTML,/data-tai-preview-more/);
  await root.handlers.click(target({'data-tai-preview-more':''}));assert.match(root.innerHTML,/Only 5/);await root.handlers.click(target({'data-tai-zoom':videos[5].id}));assert.match(root.innerHTML,/tai-preview-full/);assert.match(root.innerHTML,/<figcaption>Only 5/);await root.handlers.click(target({'data-tai-preview-back':''}));assert.match(root.innerHTML,/tai-preview-grid/);assert.deepEqual(writes,[]);panel.destroy();
});

test('conflicting short or private duplicates never become title preview targets',()=>{
  const currentVideos=[{id:vid,format:'long',title:'Long candidate'},{id:'bBcDeFgHiJ2',format:'long',title:'Hidden duplicate'}];const folderVideos=[{...currentVideos[0],format:'short'},{...currentVideos[1],private:true}];const h=Panel.render({jobs:[]},{currentVideos,folderVideos});assert.match(h,/확인된 롱폼 0편 · 쇼츠 1편 제외/);assert.doesNotMatch(h,/i.ytimg.com|Hidden duplicate|Long candidate/);
});


test('enabled stale automation is not presented as off or scheduled', () => {
  const stale = {enabled:true,lastCheckedAt:'2026-01-01T00:00:00Z',lastState:'error',fresh:false};
  const h = Panel.render({scope:'current',jobs:[],kind:'needs',automation:stale}, {currentVideos:[]}, wb);
  assert.equal(Panel._test.automationStale({enabled:true,lastCheckedAt:'2026-01-01T00:00:00Z'}, Date.parse('2026-01-01T00:16:00Z')), true);
  assert.match(h,/자동 확인은 설정됨 · 지연 또는 중단됨/);
  assert.match(h,/마지막 실제 확인:/);
  assert.match(h,/꺼진 것은 아닙니다/);
  assert.doesNotMatch(h,/수동 처리: 등록 후/);
  assert.doesNotMatch(h,/다음 확인까지 약 10분/);
  assert.doesNotMatch(Panel._test.enqueueMessage({status:'queued'},stale),/다음 10분|다음 Aside 확인/);
});

test('matching queued and processing snapshots show waiting status without fake categories', () => {
  const rows = [{id:vid,title:'공개 제목',format:'long'}];
  const queued = Panel.render({scope:'current',jobs:[{status:'queued',snapshot:{scope:'current',rows}}],kind:'needs'}, {currentVideos:rows}, wb);
  assert.match(queued,/이 범위의 제목 분석 요청이 대기 중입니다/);
  assert.match(queued,/저장된 결과가 도착하면 실제 제목 근거와 분류를 표시합니다/);
  const processing = Panel.render({scope:'current',jobs:[{status:'processing',snapshot:{scope:'current',rows}}],kind:'needs'}, {currentVideos:rows}, wb);
  assert.match(processing,/이 범위의 제목 분석을 처리 중입니다/);
  const mismatched = Panel.render({scope:'current',jobs:[{status:'queued',snapshot:{scope:'current',rows:[{id:vid,title:'다른 제목',format:'long'}]}}],kind:'needs'}, {currentVideos:rows}, wb);
  assert.doesNotMatch(mismatched,/이 범위의 제목 분석 요청이 대기 중입니다/);
});


test('thumbnail CSS caps cards, uses three wide columns, and centers a smaller zoom', () => {
  const css = require('node:fs').readFileSync(require.resolve('./title-ai-panel.css'), 'utf8');
  assert.match(css,/@media\(min-width:1100px\).*tai-preview-grid\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)}/s);
  assert.match(css,/tai-preview-card\{display:block;min-width:0;max-width:380px/);
  assert.match(css,/tai-workbench \.pw-evidence\{display:block;min-width:0;max-width:360px/);
  assert.match(css,/tai-preview-full\{max-width:900px;margin-left:auto;margin-right:auto}/);
});


test('same-scope queued long-form subset stays visibly pending after the current range grows', () => {
  const extra = {id:'bBcDeFgHiJ2',title:'새 롱폼',format:'long'};
  const previous = [{id:vid,title:'공개 제목',format:'long'}];
  const current = [...previous,extra];
  const subset = Panel.render({scope:'current',jobs:[{status:'queued',snapshot:{scope:'current',rows:previous}}],kind:'needs'}, {currentVideos:current}, wb);
  assert.match(subset,/이전 범위 1편 분석 대기 중 · 현재 2편으로 범위 변경/);
  assert.match(subset,/현재 전체 범위의 결과로 표시하거나 재계산하지 않습니다/);
  const mixed = Panel.render({scope:'current',jobs:[{status:'queued',snapshot:{scope:'current',rows:[...previous,{...extra,format:'short'}]}}],kind:'needs'}, {currentVideos:current}, wb);
  assert.doesNotMatch(mixed,/이전 범위 2편 분석 대기 중/);
  const otherScope = Panel.render({scope:'current',jobs:[{status:'processing',snapshot:{scope:'folder',rows:previous}}],kind:'needs'}, {currentVideos:current}, wb);
  const completed = Panel.render({scope:'current',jobs:[{status:'completed',snapshot:{scope:'current',rows:previous}}],kind:'needs'}, {currentVideos:current}, wb);
  assert.match(completed,/이전 범위 1편 분석 완료 · 현재 2편으로 범위 변경/);
  assert.doesNotMatch(completed,/pattern-workbench/);
  assert.doesNotMatch(otherScope,/이전 범위 1편 분석 진행 중/);
});

// Synthetic public titles only. Generate completed jobs through the production storage API.
const TitleAI = require('./title-ai.js'), Workbench = require('./pattern-workbench.js');
const videos23 = Array.from({length:23},(_,i)=>({id:'LongForm'+String(i).padStart(3,'0'),title:'Public sample '+i,format:'long',channelId:'channel-'+i%3,researchMultiplier:1+i/10}));
const folderContext = {folderVideos:videos23,currentVideos:[],scoreMode:'research',threshold:1.5};
function fixture(size=22,day=2) {
  let stored=null;
  const createdAt='2026-01-'+String(day).padStart(2,'0')+'T00:00:00Z';
  const api=TitleAI.create({storage:{getItem:()=>stored,setItem:(k,v)=>{stored=v;}},getContext:()=>({...folderContext,folderVideos:videos23.slice(0,size)}),now:()=>new Date(createdAt)});
  const j=api.enqueue('folder');api.claim('synthetic-worker');
  const categories={};
  for(const [kind,count] of [['needs',6],['topics',7],['titles',9]]) categories[kind]=Array.from({length:count},(_,i)=>({id:kind+'-'+i,label:kind+' synthetic '+i,description:'Synthetic pattern.',hypothesis:'Title-only hypothesis.',testQuestion:'Does this recur?',evidence:[{videoId:videos23[i].id,quote:'sample',note:'Synthetic evidence.'}]}));
  return api.complete(j.id,{schemaVersion:1,sourceKind:'youtube-titles',provider:'existing-openai-aside',model:'test',generatedAt:createdAt,summary:'Saved subset '+size+' day '+day,limitations:['Synthetic titles only.'],categories});
}
const sample=fixture();
function showJobs(jobs,c=folderContext,data=null){return Panel.render({scope:'folder',jobs,data,kind:'needs'},c,Workbench);}
test('real-shaped 22/23 fallback renders 6/7/9 and immutable stored statistics alongside current queue progress',async()=>{
  const root=new Root(),writes=[],original=JSON.stringify(sample),rendered=[];
  const queue={id:'new',status:'queued',snapshot:{...sample.snapshot,rows:videos23}};
  const api={get:()=>null,jobs:()=>[queue,sample],snapshot:()=>writes.push('snapshot'),enqueue:()=>writes.push('enqueue'),claim:()=>writes.push('claim'),complete:()=>writes.push('complete'),model:()=>writes.push('model')};
  const panel=Panel.create({root,api,getGroupAutomation:()=>({enabled:true}),getContext:()=>folderContext,workbench:{renderReport(o){rendered.push(o.report);return Workbench.renderReport(o);}}});
  panel.open();const state=await panel.refresh();
  assert.equal(state.data.analysis,sample.analysis);assert.equal(state.data.report,sample.report);assert.equal(state.patternId,'needs-0');
  assert.match(root.innerHTML,/저장된 분석 22편 \/ 현재 롱폼 23편 \/ 추가 1편 미분석/);assert.match(root.innerHTML,/분석 대상 저장 시각:[^<]*KST/);
  assert.match(root.innerHTML,/이 범위의 제목 분석 요청이 대기 중입니다/);assert.match(root.innerHTML,/data-tai-enqueue/);
  for(const [kind,count] of [['needs',6],['topics',7],['titles',9]]) {
    assert.match(root.innerHTML,new RegExp('data-tai-kind="'+kind+'"[^>]*>[^<]*<small>'+count+'</small>'));
    await root.handlers.click(target({'data-tai-kind':kind}));assert.equal(state.patternId,kind+'-0');
    await root.handlers.click(target({'data-tai-pattern':kind+'-1'}));assert.equal(state.patternId,kind+'-1');
    assert.match(root.innerHTML,new RegExp('<h3>'+kind+' synthetic 1</h3>'));assert.match(root.innerHTML,/범위 대비 1 \/ 22/);assert.doesNotMatch(root.innerHTML,/범위 대비 1 \/ 23/);
  }
  assert.ok(rendered.length>0 && rendered.every(r=>r===sample.report));assert.equal(JSON.stringify(sample),original);assert.deepEqual(writes,[]);panel.destroy();
});
test('exact result wins; otherwise most coverage, then latest completed report wins',()=>{
  const later=fixture(22,3),smaller=fixture(21,4),exact=fixture(23,1);
  assert.match(showJobs([smaller,later,sample]),/Saved subset 22 day 3/);assert.match(showJobs([sample,later,smaller]),/Saved subset 22 day 3/);
  const h=showJobs([sample,later,smaller],folderContext,exact);assert.match(h,/Saved subset 23 day 1/);assert.doesNotMatch(h,/tai-coverage|Saved subset 22/);
});
test('partial report requires strict scope, score and row proof, complete bodies and unique long-form membership',()=>{
  const row=sample.snapshot.rows[0],rows=sample.snapshot.rows,alterRow=(patch)=>[{...row,...patch},...rows.slice(1)];
  const unfit=[{status:'processing'},{analysis:null},{report:null},{report:{...sample.report,videoCount:23}},
    ...[{scope:'current'},{folderId:'other'},{scoreMode:'provider'},{scoreMode:undefined},{threshold:1.6},{threshold:undefined},
      ...[alterRow({title:'Changed'}),alterRow({channelId:'other'}),alterRow({channelId:null}),alterRow({format:'short'}),alterRow({format:'unknown'}),alterRow({visibility:'unlisted'}),alterRow({private:true}),alterRow({id:'OtherChan00'}),[row,row,...rows.slice(2)],[...rows,...videos23.slice(-1),{...row,id:'AnotherId00'}]].map(rows=>({rows}))].map(delta=>({snapshot:{...sample.snapshot,...delta}}))];
  for(const patch of unfit) assert.doesNotMatch(showJobs([{...sample,...patch}]),/tai-workbench|tai-coverage|Saved subset 22 day 2/);
  for(const patch of [{scoreMode:'provider'},{threshold:3},{threshold:undefined},{scoreMode:undefined},{currentVideos:[{...row,private:true}]},{allVideos:[{...row,format:'short'}]},{folderVideos:videos23.map((r,i)=>i?r:{...r,title:'Changed now'})}]) assert.doesNotMatch(showJobs([sample],{...folderContext,...patch}),/tai-workbench|tai-coverage/);
});
test('live scope, score and membership changes invalidate fallback without retaining selected report',async()=>{
  const root=new Root();let c=folderContext;
  const panel=Panel.create({root,api:{get:()=>null,jobs:()=>[sample]},getContext:()=>c,getGroupAutomation:()=>({enabled:true}),workbench:Workbench});
  const state=await panel.refresh();assert.equal(state.data,sample);
  c={...folderContext,threshold:2};await root.handlers.click(target({'data-tai-kind':'titles'}));assert.equal(state.data,null);assert.equal(state.patternId,'');assert.doesNotMatch(root.innerHTML,/tai-coverage/);
  c=folderContext;await panel.refresh();assert.equal(state.data,sample);
  await root.handlers.click(target({'data-tai-scope':'current'}));assert.equal(state.data,null);
  await root.handlers.click(target({'data-tai-scope':'folder'}));assert.equal(state.data,sample);
  c={...folderContext,folderVideos:videos23.slice(1)};panel.open();assert.equal(state.data,null);await panel.refresh();assert.doesNotMatch(root.innerHTML,/tai-workbench/);panel.destroy();
});

test('current 21 requests stay current while reading original 22-of-23 folder evidence and all three tabs',async()=>{
  const root=new Root(),writes=[];
  // Current 21 omits two of the 22 analyzed videos but includes the 23rd, not yet analyzed.
  const currentVideos=[...videos23.slice(0,20),videos23[22]];let c={...folderContext,currentVideos};
  const scoped=(size)=>{const j=fixture(size);return {...j,snapshot:{...j.snapshot,scope:'current'}};};
  let exact=null,jobs=[sample];
  const panel=Panel.create({root,workbench:Workbench,getContext:()=>c,api:{get:()=>exact,jobs:()=>jobs,snapshot:s=>writes.push('snapshot:'+s),enqueue:(s,options)=>writes.push(['enqueue',s,options])}});
  panel.open();const state=await panel.refresh();
  assert.equal(state.scope,'current');assert.equal(state.data.report,sample.report);
  assert.match(root.innerHTML,/현재 조건 · 제목 21개/);assert.match(root.innerHTML,/표시 중: 저장된 폴더 분석 22편 · 현재 조건 21편과 다름 \/ 현재 폴더 23편 중 추가 1편 미분석/);
  for(const [kind,count] of [['needs',6],['topics',7],['titles',9]]){
    assert.match(root.innerHTML,new RegExp('data-tai-kind="'+kind+'"[^>]*>[^<]*<small>'+count+'</small>'));
    await root.handlers.click(target({'data-tai-kind':kind}));await root.handlers.click(target({'data-tai-pattern':kind+'-1'}));
    assert.match(root.innerHTML,new RegExp('<h3>'+kind+' synthetic 1</h3>'));assert.match(root.innerHTML,/범위 대비 1 \/ 22/);
  }
  assert.deepEqual(writes,[]);await root.handlers.click(target({'data-tai-enqueue':''}));assert.deepEqual(writes,[['enqueue','current',{refreshSources:true}]]);
  jobs=[sample,scoped(20)];await panel.refresh();assert.equal(state.data,jobs[1]);assert.doesNotMatch(root.innerHTML,/표시 중: 저장된 폴더/);
  c={...folderContext,currentVideos:videos23.slice(0,21)};exact=scoped(21);await panel.refresh();assert.equal(state.data,exact);assert.doesNotMatch(root.innerHTML,/tai-coverage/);
  exact=null;jobs=[sample];
  for(const patch of [{allVideos:[{...videos23[21],private:true}]},{folderVideos:videos23.map((r,i)=>i===21?{...r,format:'short'}:r)},{folderVideos:videos23.map((r,i)=>i===21?{...r,channelId:'other'}:r)},{folderVideos:videos23.map((r,i)=>i===21?{...r,title:'Other folder title'}:r)},{threshold:2},{scoreMode:'provider'}]){
    c={...folderContext,currentVideos,...patch};await panel.refresh();assert.equal(state.data,null);assert.doesNotMatch(root.innerHTML,/tai-workbench|tai-coverage/);
  }
  panel.destroy();
});


test('the actual combined report renders coverage and marks only the correct source; opening stays read-only', async () => {
  const title = '원본 <제목> & 설명';
  const videos = [vid,'bBcDeFgHiJ2','cBcDeFgHiJ3','dBcDeFgHiJ4','eBcDeFgHiJ5'].map((id,i)=>({id,title:i?'다른 제목 '+i:title,format:'long',channelId:'channel'}));
  const getContext=()=>({currentVideos:videos,scoreMode:'provider',threshold:1.5});
  const generatedAt='2026-01-01T00:00:00Z';
  let stored=null;
  const api=TitleAI.create({storage:{getItem:()=>stored,setItem:(_k,value)=>{stored=value;}},getContext,now:()=>new Date(generatedAt)});
  const j=api.enqueue('current',{refreshSources:true}); api.claim('synthetic-worker');
  api.complete(j.id,{schemaVersion:1,sourceKind:'youtube-title-thumbnails',provider:'existing-openai-aside',model:'test',generatedAt,summary:'저장된 결합 요약',limitations:['공개 자료만 사용'],
    thumbnailReadings:videos.map(({id},i)=>({videoId:id,status:['read','no-text','unreadable','unavailable','unchecked'][i],...(i===0?{text:'사진 <문구> & <script>'}:{})})),
    categories:{needs:[{id:'paired-proof',label:'결합 단서',description:'저장된 표현',hypothesis:'표현 가설',testQuestion:'반복되는가?',evidence:[{videoId:vid,source:'title',quote:'<제목>'},{videoId:vid,source:'thumbnail',quote:'<문구>'},{videoId:videos[1].id,source:'title',quote:'다른 제목'}]}],topics:[],titles:[]}});
  const root=new Root(), writes=[], saved=api.get('current'), serialized=stored;
  const panel = Panel.create({root,workbench:Workbench,getContext,api:{get:api.get,jobs:api.jobs,snapshot:()=>writes.push('snapshot'),enqueue:()=>writes.push('enqueue')}});
  panel.open(); await wait();
  const h = root.innerHTML;
  assert.match(h,/저장된 제목·썸네일 보고서/);
  assert.match(h,/저장된 제목·썸네일 분석/);
  assert.ok(h.indexOf('썸네일 문구 확인 범위') >= 0 && h.indexOf('썸네일 문구 확인 범위') < h.indexOf('저장된 결합 요약'));
  for (const label of ['문구 읽음','문구 없음','판독 불가','이미지 확보 불가','미확인']) assert.ok(h.includes('<dt>'+label+'</dt><dd>1편</dd>'));
  assert.match(h,/‘문구 없음’은 확인한 이미지에서 글자가 발견되지 않은 경우/);
  assert.match(h,/판독 불가·이미지 확보 불가·미확인은 문구 유무를 판단할 수 없는 경우/);
  assert.match(h,/<strong class="pw-source-label">원제목<\/strong>원본 <mark>&lt;제목&gt;<\/mark> &amp; 설명<\/p>/);
  assert.match(h,/<strong class="pw-source-label">썸네일 문구<\/strong>사진 <mark>&lt;문구&gt;<\/mark> &amp; &lt;script&gt;<\/p>/);
  assert.match(h,/<strong class="pw-source-label">썸네일 문구<\/strong><span class="pw-source-missing">저장된 문구 없음/);
  assert.doesNotMatch(h,/<script>|<mark>&lt;script&gt;/);
  assert.equal(stored,serialized); assert.deepEqual(writes,[]); panel.destroy();
  // The report shape alone is not proof that a title-only run assessed thumbnails.
  const legacy = Panel.render({data:{...saved,analysis:{...saved.analysis,sourceKind:'youtube-titles'}},jobs:[]},{currentVideos:videos},Workbench);
  assert.match(legacy,/저장된 제목 보고서/);
  assert.match(legacy,/공개 제목만 분석한 결과입니다. 썸네일 문구는 확인하지 않았습니다/);
  assert.doesNotMatch(legacy,/tai-thumbnail-coverage|pw-source-label|&lt;문구&gt;|저장된 제목·썸네일 분석/);
  assert.match(legacy,/원본 <mark>&lt;제목&gt;<\/mark>/);
});

test('combined coverage stays visible with no patterns and does not invent missing counts', () => {
  const saved={...ready,analysis:{...ready.analysis,sourceKind:'youtube-title-thumbnails'},report:{...report,categories:{needs:[],topics:[],titles:[]}}};
  const h=Panel.render({data:saved,jobs:[]},{currentVideos:ready.snapshot.rows},Workbench);
  assert.match(h,/썸네일 문구 확인 범위/);
  assert.match(h,/저장된 확인 범위 집계가 없어 문구 확인 여부를 판단할 수 없습니다/);
  assert.doesNotMatch(h,/<dt>문구 없음<\/dt>|<dd>0편/);
});
