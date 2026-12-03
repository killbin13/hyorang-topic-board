import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Panel = require('./content-ai-panel.js');
const id1 = 'aBcDeFgHiJ1', id2 = 'bBcDeFgHiJ2';
const result = { schemaVersion: 1, videoId: id1, completedAt: '2026-01-02T03:04:05Z', provider: 'existing-openai-aside', model: 'test', summary: '<unsafe>', observations: [{ label: '말', detail: '내용', evidence: [{ start: 1, end: 2, quote: '<quote>' }] }], structure: [], motiveHypotheses: [{ hypothesis: '가설', testQuestion: '질문', evidence: [] }], limitations: ['자막만'], basis: { kind: 'youtube-auto-captions', language: 'ko', durationSeconds: 5, segmentCount: 1, visualReviewed: false, fetchedAt: '2026-01-02T03:04:05Z', firstStart: 0, lastEnd: 5 }, verification: 'caption-quotes-checked' };
class FakeRoot { constructor() { this.innerHTML = ''; this.hidden = true; this.handlers = {}; } addEventListener(n, fn) { this.handlers[n] = fn; } removeEventListener(n) { delete this.handlers[n]; } }
const wait = () => new Promise(resolve => setTimeout(resolve, 0));
test('render escapes content and only builds validated YouTube links', () => {
  const html = Panel.render({ scope: 'current', selected: [id1], results: [result], jobs: [], resultId: id1 }, { currentVideos: [{ format:'long',id:id1, title: '<video>' }] });
  assert.match(html, /&lt;unsafe&gt;/);
  assert.match(html, /https:\/\/www\.youtube\.com\/watch\?v=aBcDeFgHiJ1/);
  assert.match(html, /자동 자막 기반/);
  assert.match(html, /영상 화면은 읽지 않았습니다/);
  assert.match(html, /내용 분석 · Aside AI/);
  assert.match(html, /결과에 기록된 모델: [^<]*OpenAI/);
  assert.doesNotMatch(html, /ChatGPT/);
  assert.doesNotMatch(Panel.render({ results: [{ ...result, videoId: 'bad' }] }, {}), /youtube\.com/);
});
test('eligibility excludes analyzed, live, invalid and private videos', () => {
  const videos = [{ format:'long',id:id1 }, { format:'long',id:id2 }, { id: 'bad' }, { format:'long',id:'cBcDeFgHiJ3', isLiveContent: true }, { format:'long',id:'dBcDeFgHiJ4', privacyStatus: 'private' }];
  assert.deepEqual(Panel._test.eligible(videos, [result]).map(x => x.id), [id2]);
  assert.equal(Panel._test.youtube('../bad'), '');
});
test('content patterns aggregate only verified scoped caption results', () => {
  const other = { ...result, videoId: id2, verification: 'imported-unchecked', contentPatterns: [{ id: 'food-routine', label: '식사 흐름', detail: 'x' }] };
  const verified = { ...result, contentPatterns: [{ id: 'food-routine', label: '식사 흐름', detail: '자막에서 반복된 식사 흐름', evidence: [] }] };
  const rows = Panel._test.contentPatterns([verified, other], [{ format:'long',id:id1, channelId: 'channel-1' }, { format:'long',id:id2, channelId: 'channel-2' }]);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].sources, [id1]);
  assert.equal(rows[0].channels.size, 1);
});
test('controller opens a target result and defaults to next three only on open', async () => {
  const root = new FakeRoot(); let subscribed;
  const api = { list: async () => [result], jobs: async () => [], subscribe: fn => { subscribed = fn; return () => { subscribed = null; }; } };
  const controller = Panel.create({ root, api, getContext: () => ({ currentVideos: [{ format:'long',id:id1, title: 'one' }, { format:'long',id:id2, title: 'two' }, { format:'long',id:'cBcDeFgHiJ3', title: 'live', isLiveContent: true }], allVideos: [{ format:'long',id:id1 }] }) });
  await wait();
  controller.open(id1);
  assert.equal(root.hidden, false);
  assert.match(root.innerHTML, /aBcDeFgHiJ1/);
  controller.destroy();
  assert.equal(root.innerHTML, '');
  assert.equal(subscribed, null);
});

test('scope hides other-folder results and citation links use actual seconds',()=>{ const outside={...result,videoId:id2,summary:'outside-only-sentinel'};const h=Panel.render({results:[result,outside],resultId:id1,jobs:[]},{currentVideos:[{format:'long',id:id1,title:'verified title'}]});assert.doesNotMatch(h,/outside-only-sentinel/);assert.match(h,/verified title/);assert.match(h,/&amp;t=1/);assert.match(h,/00:01–00:02/);});
test('paused jobs show reason and correct completed versus unknown counts',()=>{const h=Panel.render({results:[],jobs:[{id:'job',status:'paused',entries:[{videoId:id1,status:'done'},{videoId:id2,status:'paused',error:{kind:'limit',message:'quota-test'}}]}]},{currentVideos:[]});assert.match(h,/일시중지 1/);assert.match(h,/quota-test/);assert.doesNotMatch(h,/object Object/);});
test('failed enqueue never claims registration success',async()=>{const root=new FakeRoot();const api={list:()=>[],jobs:()=>[],enqueue(){throw new Error('storage-full');}};const c=Panel.create({root,api,getContext:()=>({currentVideos:[{format:'long',id:id1,title:'known'}]})});await wait();c.open();await root.handlers.click({target:{closest:()=>({getAttribute:n=>n==='data-cai'?'enqueue':null})}});assert.match(root.innerHTML,/storage-full/);assert.doesNotMatch(root.innerHTML,/요청을 로컬 대기열에 등록했습니다/);c.destroy();});

const visibleText = html => html.replace(/<[^>]*>/g,'');
test('result and evidence buttons show video titles, keeping IDs only as internal keys',()=>{const r={...result,contentPatterns:[{id:'food',label:'식사',detail:'관찰',evidence:[]}]};const h=Panel.render({results:[r],resultId:id1,jobs:[]},{currentVideos:[{format:'long',id:id1,title:'혼자 외식하는 브이로그',channelId:'one'}],allVideos:[{format:'long',id:id1,title:'혼자 외식하는 브이로그'}]});const t=visibleText(h);assert.match(t,/근거 영상: 혼자 외식하는 브이로그/);assert.ok(!t.includes(id1));assert.ok(h.includes('data-id="'+id1+'"'));assert.ok(h.includes('aria-pressed="true"'));});
test('picker and queue hide technical IDs while showing public titles and Korean request labels',()=>{const h=Panel.render({results:[],jobs:[{id:'cai-internal-code',status:'done',entries:[{videoId:id1,status:'done',title:'저장된 영상 제목'}]}]},{currentVideos:[{format:'long',id:id1,title:'실제 영상 제목'}]});const t=visibleText(h);assert.match(t,/분석 요청 1/);assert.match(t,/실제 영상 제목/);assert.ok(!t.includes(id1));assert.ok(!t.includes('cai-internal-code'));});
test('unknown titles use a Korean fallback and supplied titles are escaped',()=>{const h=Panel.render({results:[result],jobs:[]},{currentVideos:[{format:'long',id:id1}]});assert.match(visibleText(h),/영상 제목 미확인/);assert.ok(!visibleText(h).includes(id1));const x=Panel.render({results:[result],jobs:[]},{currentVideos:[{format:'long',id:id1,title:'<img src=x onerror=bad()>한글'}]});assert.ok(x.includes('&lt;img src=x onerror=bad()&gt;한글'));assert.doesNotMatch(x,/<img src=x/);});
test('real English-language video titles are retained rather than guessed or translated',()=>{const h=Panel.render({results:[result],jobs:[]},{currentVideos:[{format:'long',id:id1,title:'Solo travel in Tokyo'}]});assert.match(visibleText(h),/Solo travel in Tokyo/);assert.ok(!visibleText(h).includes(id1));});

test('caption panel separates current configuration from a result’s settings-based attribution', async () => {
  const root = new FakeRoot();
  const r = {...result, provider:'aside-agent',model:'claude-sonnet-4-5',execution:{connection:'anthropic',family:'anthropic',modelId:'claude-sonnet-4-5',source:'routine-config'}};
  const panel = Panel.create({root,api:{list:async()=>[r],jobs:async()=>[]},getContext:()=>({currentVideos:[{format:'long',id:id1,title:'test'}]}),getEngineStatus:()=>({version:1,route:'aside-agent',configuredModel:{connection:'google',family:'google',modelId:'gemini-2.5-pro',source:'routine-config'}})});
  await wait();
  assert.match(root.innerHTML,/루틴 설정 모델:<\/b> [^<]*Gemini[^<]*gemini-2\.5-pro/);
  assert.match(root.innerHTML,/결과에 기록된 모델: [^<]*Claude[^<]*claude-sonnet-4-5[^<]*실제 실행 모델 미확인/);
  assert.match(root.innerHTML,/인용 자막은 확인됨/);
  panel.destroy();
});

test('historical short and unknown caption results remain untouched and absent from picker, patterns, and active detail',()=>{
  const short={...result,summary:'SHORT_RESULT',contentPatterns:[{id:'social-short',label:'SHORT_PATTERN'}]},unknown={...result,videoId:id2,summary:'UNKNOWN_RESULT'};const results=[short,unknown],before=JSON.stringify(results);
  const h=Panel.render({results,selected:[id1,id2],resultId:id1},{currentVideos:[{id:id1,title:'SHORT_NAME',format:'short'},{id:id2,title:'UNKNOWN_NAME',durationSeconds:120},{id:'cBcDeFgHiJ3',title:'LONG_CANDIDATE',durationSeconds:181}]});
  assert.match(h,/확인된 롱폼 1편 · 쇼츠 1편 제외 · 형식 미확인 1편 제외/);assert.match(h,/이전 범위의 저장 결과 2편은 보존/);assert.match(h,/LONG_CANDIDATE/);assert.doesNotMatch(h,/SHORT_RESULT|UNKNOWN_RESULT|SHORT_PATTERN|SHORT_NAME|UNKNOWN_NAME/);assert.match(h,/data-cai="enqueue" disabled/);assert.equal(JSON.stringify(results),before);
});
test('focused or stale selections cannot send excluded IDs; opening performs no enqueue',async()=>{
  const root=new FakeRoot(),calls=[];let rows=[{id:id1,title:'Long',format:'long'},{id:id2,title:'Unknown',durationSeconds:60}];const p=Panel.create({root,api:{list:()=>[],jobs:()=>[],enqueue:ids=>{calls.push(ids);return true;}},getContext:()=>({currentVideos:rows,allVideos:rows})});await wait();p.open(id2);assert.match(root.innerHTML,/data-cai="enqueue" disabled/);p.open(id1);rows=[{...rows[0],format:'short'},rows[1]];await root.handlers.click({target:{closest:()=>({getAttribute:n=>n==='data-cai'?'enqueue':null})}});assert.deepEqual(calls,[]);p.destroy();
});

test('content candidates respect conflicting Short/private flags from another view of the same ID',()=>{
  const rows=[{id:id1,format:'long',title:'Long candidate'},{id:id2,format:'long',title:'Hidden duplicate'}];const h=Panel.render({}, {currentVideos:rows,allVideos:[{...rows[0],isShort:true},{...rows[1],private:true}]});assert.match(h,/확인된 롱폼 0편 · 쇼츠 1편 제외/);assert.doesNotMatch(h,/data-cai="pick"|Hidden duplicate|Long candidate/);
});
