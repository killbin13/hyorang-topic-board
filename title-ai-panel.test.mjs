import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Panel = require('./title-ai-panel.js');
const vid = 'aBcDeFgHiJ1';
const report = { threshold: 1.5, categories: { needs: [{ id:'need-safe', kind:'needs', label:'<욕구>', matchedCount:1, channelCount:1, scoredCount:1, aboveCount:1, belowCount:0, evidence:[{id:vid,title:'<실제 제목>',spans:[{start:0,end:2}],score:2}] }], topics: [], titles: [] } };
const ready = { analysis:{provider:'existing-openai-aside',model:'gpt-recorded',generatedAt:'2026-01-01T00:00:00Z',summary:'<요약>',limitations:['제목만 읽음']}, snapshot:{rows:1,createdAt:'2026-01-01T00:00:00Z',scoreMode:'provider',threshold:1.5,scope:'current',key:'internal-only'}, report };
const wb = { renderReport: ({report,engine,state}) => '<div class="proof">'+report.categories[state.kind][0].label+' '+engine.segments('<실제 제목>',[{start:0,end:2}]).map(x=>x.matched?'['+x.text+']':x.text).join('')+'</div>' };
const text = h => h.replace(/<[^>]*>/g,'');
class Root { constructor(){this.innerHTML='';this.hidden=true;this.handlers={};} addEventListener(n,f){this.handlers[n]=f;} removeEventListener(n){delete this.handlers[n];} querySelector(){return null;} }
const wait = () => new Promise(r=>setTimeout(r,0));
function target(attrs) { return { target: { closest: () => ({ hasAttribute:n => Object.prototype.hasOwnProperty.call(attrs,n), getAttribute:n => attrs[n] || null }) } }; }

test('pure render escapes stored analysis and exposes actual title-report renderer only', () => {
  const h = Panel.render({scope:'current',data:ready,jobs:[],kind:'needs',patternId:'need-safe',evidenceFilter:'all',sort:'score',visible:6}, {currentVideos:[{id:vid,title:'공개 제목'}]}, wb);
  assert.match(h, /&lt;요약&gt;/);
  assert.match(h, /결과에 기록된 모델: [^<]*OpenAI/);
  assert.match(h, /제목 분석 · Aside AI/);
  assert.doesNotMatch(h, /ChatGPT/);
  assert.match(h, /\[<실\]/);
  assert.doesNotMatch(h, /internal-only/);
});
test('empty and ready states are distinct and do not invent a report', () => {
  const empty = Panel.render({scope:'current',jobs:[],kind:'needs'}, {currentVideos:[]}, wb);
  assert.match(empty, /이 범위에 맞는 저장된 제목 분석이 없습니다/);
  assert.doesNotMatch(empty, /proof/);
  const h = Panel.render({scope:'current',data:ready,jobs:[],kind:'needs'}, {currentVideos:[]}, wb);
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
test('scope selection, queue snapshot/enqueue, and distinct callbacks work', async () => {
  const root = new Root(), calls=[], seen=[];
  const api = {get:async scope => scope==='folder'?{...ready,snapshot:{...ready.snapshot,scope:'folder'}}:ready,jobs:async()=>[],snapshot:async scope=>calls.push('snapshot:'+scope),enqueue:async scope=>calls.push('enqueue:'+scope)};
  const c = Panel.create({root,api,workbench:wb,getContext:()=>({currentVideos:[{id:vid,title:'one'}],folderVideos:[{id:vid,title:'one'},{id:'bBcDeFgHiJ2',title:'two'}],folderName:'묶음'}),onRuleReference:()=>seen.push('rules'),onContentAI:()=>seen.push('content')});
  await wait();
  await root.handlers.click(target({'data-tai-scope':'folder'}));
  assert.match(root.innerHTML,/폴더 전체 2/);
  await root.handlers.click(target({'data-tai-enqueue':''}));
  assert.deepEqual(calls,['snapshot:folder','enqueue:folder']);
  await root.handlers.click(target({'data-tai-rules':''}));
  await root.handlers.click(target({'data-tai-content':''}));
  assert.deepEqual(seen,['rules','content']); c.destroy();
});
test('snapshot failure does not claim enqueue success', async () => {
  const root = new Root();
  const c = Panel.create({root,api:{get:async()=>null,jobs:async()=>[],snapshot:async()=>{throw new Error('too-many-titles');},enqueue:async()=>true},getContext:()=>({currentVideos:Array(61).fill({title:'x'})})});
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
  const c = Panel.create({root,api:{get:async()=>ready,jobs:async()=>[]},workbench:evidenceWb,getContext:()=>({currentVideos:[{id:vid,title:'one'}]})});
  await wait();
  assert.match(root.innerHTML,/visible">6/);
  await root.handlers.click(target({'data-pw-more':''}));
  assert.match(root.innerHTML,/visible">12/);
  c.destroy();
});

test('automatic registration is honest about delay and completed dedup does not ask for another run',()=>{assert.match(Panel._test.enqueueMessage({status:'queued'},{enabled:true}),/다음 10분 자동 확인/);assert.match(Panel._test.enqueueMessage({status:'completed'},{enabled:true}),/이미 완료/);assert.doesNotMatch(Panel._test.enqueueMessage({status:'completed'},{enabled:true}),/문구를 보내/);const h=Panel.render({scope:'current',jobs:[],kind:'needs',automation:{enabled:true,intervalMinutes:10,lastCheckedAt:'2026-01-01T00:00:00Z',lastState:'idle',fresh:true}},{currentVideos:[]},wb);assert.match(h,/10분 자동 확인 설정됨/);assert.match(h,/PC와 Aside/);assert.doesNotMatch(h,/수동 처리: 등록 후/);});
test('async worker completion replaces queued instruction with saved-result state',async()=>{const root=new Root();let done=false,listener;const api={get:async()=>done?ready:null,jobs:async()=>[{id:'job',status:done?'completed':'queued'}],snapshot:async()=>({}),enqueue:async()=>({id:'job',status:'queued'}),automation:()=>({enabled:true}),subscribe:f=>(listener=f,()=>{})};const panel=Panel.create({root,api,workbench:wb,getContext:()=>({currentVideos:[{title:'x'}]})});await wait();await root.handlers.click(target({'data-tai-enqueue':''}));assert.match(root.innerHTML,/자동 처리 대기열에 등록/);done=true;listener();await wait();assert.match(root.innerHTML,/제목 분석이 완료되어 결과를 저장/);assert.doesNotMatch(root.innerHTML,/문구를 보내 실제 실행/);panel.destroy();});

test('read-only settings update independently of a saved title result', async () => {
  const root = new Root(); let id = 'claude-sonnet-4-5';
  const panel = Panel.create({root, api:{get:async()=>ready,jobs:async()=>[]}, getEngineStatus:()=>({version:1,route:'aside-agent',configuredModel:{connection:'anthropic',family:'anthropic',modelId:id,source:'routine-config'}})});
  await wait();
  assert.match(root.innerHTML,/루틴 설정 모델:<\/b> [^<]*Claude[^<]*claude-sonnet-4-5/);
  assert.match(root.innerHTML,/최근 실행에서 확인된 모델:<\/b> 미기록/);
  id = 'claude-opus-4-5'; await panel.refresh();
  assert.match(root.innerHTML,/claude-opus-4-5/);
  assert.match(root.innerHTML,/결과에 기록된 모델: [^<]*OpenAI/);
  panel.destroy();
});
