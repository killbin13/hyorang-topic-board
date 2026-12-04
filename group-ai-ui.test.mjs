import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const require=createRequire(import.meta.url),UI=require('./group-ai-ui.js'),Groups=require('./group-ai-auto.js'),Title=require('./title-ai.js'),Content=require('./content-ai.js'),TitlePanel=require('./title-ai-panel.js'),ContentPanel=require('./content-ai-panel.js');
test('group UI escapes errors and distinguishes baseline from completion',()=>{const h=UI.render({enabled:true,titleStatus:'baseline',memberCount:4,error:'<img onerror=evil>'});assert.match(h,/기존 결과 유지/);assert.match(h,/자동 소급 분석하지 않습니다/);assert.ok(!h.includes('<img'));assert.match(h,/&lt;img/);assert.match(UI.render({enabled:true,titleStatus:'scope-too-large'}),/60편 초과/);});
test('enabled panels explain automatic execution and preserve manual fallback',()=>{globalThis.GroupAIUI=UI;const c=ContentPanel.render({results:[],jobs:[],groupAutomation:{enabled:true}},{});assert.match(c,/별도 처리 문구는 필요 없습니다/);assert.match(c,/그룹 자동분석 켜짐/);assert.ok(!c.includes('라고 말해 실행하세요'));assert.match(ContentPanel.render({results:[],jobs:[]},{}),/라고 말해 실행하세요/);assert.match(TitlePanel.render({groupAutomation:{enabled:true},jobs:[]},{}),/그룹 자동분석 켜짐/);});
test('real title and content cores enqueue only new public members',async()=>{const mem=new Map([['private-notes','PRIVATE_SENTINEL']]),storage={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,v)};const a={id:'aBcDeFgHiJ1',format:'long',title:'Synthetic public title one',channelId:'c'},b={id:'bBcDeFgHiJ2',format:'long',title:'Synthetic public title two',channelId:'c'};let rows=[a];const content=Content.create({storage,getVideos:()=>[a,b]}),t=Title.create({storage,getContext:()=>({folderVideos:rows,channels:[{id:'c',name:'Public creator'}],scoreMode:'research',threshold:1.5})});const g=Groups.create({storage,getGroups:()=>[{id:'group-1',name:'PRIVATE_FOLDER',videos:rows}],content,title:{jobs:t.jobs,cancel:t.cancel,enqueue:()=>t.enqueue('folder')}});g.configure({enabled:true,routineId:'existing-routine'});await g.sync();assert.equal(t.jobs().length,0);assert.equal(content.jobs().length,0);rows=[a,b];await g.sync();await g.sync();assert.equal(t.jobs().length,1);assert.equal(t.jobs()[0].snapshot.rows.length,2);assert.deepEqual(content.jobs()[0].entries.map(x=>x.videoId),[b.id]);assert.equal(mem.get('private-notes'),'PRIVATE_SENTINEL');assert.ok(!mem.get(Groups.KEY).includes('PRIVATE_FOLDER'));assert.ok(!mem.get(Title.KEY).includes('PRIVATE_FOLDER'));});
test('page and CI wire group modules and explicit public allowlist',()=>{const page=readFileSync(new URL('./index.html',import.meta.url),'utf8'),ci=readFileSync(new URL('./.github/workflows/refresh.yml',import.meta.url),'utf8');assert.match(page,/group-ai-auto\.js\?v=longform-1/);assert.match(page,/window\.HyorangGroupAI/);assert.match(page,/navigator\.locks\.request/);assert.match(ci,/node --test group-ai-auto\.test\.mjs/);assert.match(ci,/node --test group-ai-ui\.test\.mjs/);assert.match(ci,/group-ai-auto\.js [^\n]*group-ai-ui\.js [^\n]*research-host\.js/);});

test('superseded automatic cancellation can be recreated but explicit cancellation stays stopped',async()=>{const mem=new Map(),storage={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,v)};const a={id:'aBcDeFgHiJ1',format:'long',title:'Synthetic title one',channelId:'c'},b={id:'bBcDeFgHiJ2',format:'long',title:'Synthetic title two',channelId:'c'},c={id:'cBcDeFgHiJ3',format:'long',title:'Synthetic title three',channelId:'c'};let rows=[a];const content=Content.create({storage,getVideos:()=>[a,b,c]}),t=Title.create({storage,getContext:()=>({folderVideos:rows,channels:[],scoreMode:'research',threshold:1.5})});const adapter={jobs:t.jobs,cancel:id=>t.cancel(id,'group-superseded'),enqueue:()=>{const snap=t.snapshot('folder');return t.jobs().find(j=>j.snapshot.key===snap.key&&!(j.status==='cancelled'&&j.cancelReason==='group-superseded'))||t.enqueue('folder');}};const g=Groups.create({storage,getGroups:()=>[{id:'group-1',videos:rows}],title:adapter,content});g.configure({enabled:true,routineId:'existing-routine'});rows=[a,b];await g.sync();rows=[a,b,c];await g.sync();assert.equal(t.jobs()[0].cancelReason,'group-superseded');rows=[a,b];await g.sync();assert.equal(t.jobs().length,3);assert.equal(t.jobs()[2].status,'queued');t.cancel(t.jobs()[2].id);rows=[a];await g.sync();rows=[a,b];await g.sync();assert.equal(t.jobs().length,4);assert.equal(g.view('group-1').titleStatus,'cancelled');});
test('private rows never enter either public analysis queue',async()=>{const mem=new Map(),storage={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,v)};let rows=[];const content=Content.create({storage,getVideos:()=>rows}),t=Title.create({storage,getContext:()=>({folderVideos:rows,channels:[],scoreMode:'research',threshold:1.5})});let payload=null;const g=Groups.create({storage,getGroups:()=>[{id:'g',videos:rows}],title:{jobs:t.jobs,cancel:t.cancel,enqueue:p=>{payload=p;return t.enqueue('folder');}},content});g.configure({enabled:true,routineId:'existing'});rows=[{id:'aBcDeFgHiJ1',format:'long',title:'Private example',privacyStatus:'private'}];await g.sync();assert.equal(payload,null);assert.equal(content.jobs().length,0);assert.equal(g.view('g').memberCount,0);});

test('routine configuration never becomes runtime proof and status exposes only model fields', () => {
  const model = {connection:'openai-codex',family:'openai',modelId:'gpt-6.1-sol',source:'routine-config'};
  const s = {version:1,route:'aside-agent',routineId:'private-id',configuredModel:model,lastObservedExecution:model,error:'private error detail'};
  const html = UI.engineStatusView(s);
  assert.match(html,/루틴 설정 모델:<\/b> [^<]*OpenAI[^<]*gpt-6\.1-sol/);
  assert.doesNotMatch(UI.engineStatusView({...s,configuredModel:{...model,modelId:'<img src=x>'}}),/<img src=x>/);
  assert.match(html,/최근 실행에서 확인된 모델:<\/b> 미기록/);
  assert.match(html,/효랑 그룹 AI 자동분석 · 10분[^<]*<b>MODEL/);
  assert.doesNotMatch(html,/private-id|private error detail|<unsafe>|<select|<button/);
  assert.match(UI.engineStatusView({...s,lastObservedExecution:{...model,modelId:'gpt-runtime',source:'runtime'}}),/최근 실행에서 확인된 모델:<\/b> [^<]*OpenAI[^<]*gpt-runtime/);
  assert.doesNotMatch(UI.engineStatusView(null),/OpenAI|Claude|Gemini/);
  assert.match(UI.engineStatusView(UI.getEngineStatus({getEngineStatus(){throw Error('private detail');}})),/상태를 확인할 수 없습니다/);
});

test('historical model labels use only recorded fields, retaining the unknown and legacy cases', () => {
  assert.equal(UI.resultModelView({}), '공급자 미기록 · 모델 ID 미기록');
  assert.equal(UI.resultModelView({model:'unclassified<id>'}), '공급자 미기록 · unclassified&lt;id&gt;');
  assert.match(UI.resultModelView({provider:'existing-openai-aside',model:'existing-agent'}), /OpenAI.*모델 ID 미기록/);
  assert.match(UI.resultModelView({provider:'aside-agent',model:'gemini-2.5-pro',execution:{connection:'google',family:'google',modelId:'gemini-2.5-pro',source:'runtime'}}), /Gemini.*gemini-2\.5-pro.*실행 기록/);
});


test('enabled status distinguishes stale or failed execution from disabled settings',()=>{
 const stale=UI.render({enabled:true,automation:{enabled:true,lastCheckedAt:'2026-12-03T17:24:00Z',lastState:'idle',fresh:false}});assert.match(stale,/그룹 자동분석 켜짐/);assert.match(stale,/자동 확인 지연/);assert.doesNotMatch(stale,/그룹 자동분석 꺼짐/);
 const failed=UI.render({enabled:true,automation:{enabled:true,lastCheckedAt:'2026-12-03T23:53:00Z',lastState:'error',fresh:true}});assert.match(failed,/자동 실행 연결 오류/);assert.match(failed,/요청과 기존 결과는 보존/);
 assert.match(UI.render({enabled:true,automation:{enabled:true,lastCheckedAt:'2026-12-03T23:53:00Z',lastState:'idle',fresh:true}}),/최근 자동 확인 정상/);
 assert.match(UI.render({enabled:true,automation:{enabled:false}}),/자동 확인 꺼짐/);
});
