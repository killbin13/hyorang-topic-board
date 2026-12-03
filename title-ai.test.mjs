import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const TitleAI = require('./title-ai.js');
function memoryStorage() { let data = Object.create(null); return {getItem:k => Object.hasOwn(data,k) ? data[k] : null,setItem:(k,v)=>{data[k]=String(v);}, raw:()=>data}; }
function context(extra={}) { return {scoreMode:'research',threshold:2,channels:[{id:'channel-a',name:'Alpha'}],currentVideos:[{id:'AAAaaaaaa11',title:'Build a better workflow today',channelId:'channel-a',researchMultiplier:3,providerMultiplier:4,scoreAsOf:'2026-01-01T00:00:00.000Z',views:0,publishedAt:'2025-01-01',format:'long',notes:'private'},{id:'BBBbbbbbb22',title:'A small workflow experiment',channelId:'channel-a',researchMultiplier:0,views:12,format:'long'},{id:'AAAaaaaaa11',format:'long',title:'duplicate should not win',researchMultiplier:9}],folderVideos:[],...extra}; }
function result(id='AAAaaaaaa11',quote='better workflow') { return {schemaVersion:1,sourceKind:'youtube-titles',provider:'existing-openai-aside',model:'test',generatedAt:'2026-01-02T00:00:00.000Z',summary:'Title-only exploratory grouping.',limitations:['Titles are limited evidence.'],categories:{needs:[{id:'workflow-need',label:'Workflow improvement',description:'Titles frame improvement.',hypothesis:'Improvement language may be useful to test.',testQuestion:'Does it recur across channels?',evidence:[{videoId:id,quote,note:'Exact title phrase.'}]}],topics:[],titles:[]}}; }
test('snapshot is canonical, immutable, deduplicated, and has no private context', () => { const api=TitleAI.create({storage:memoryStorage(),getContext:()=>context()}); const s=api.snapshot('current'); assert.equal(s.rows.length,2); assert.equal(s.rows[0].youtubeUrl,'https://www.youtube.com/watch?v=AAAaaaaaa11'); assert.equal(s.rows[0].notes,undefined); assert.equal(s.rows[0].score,3); assert.equal(s.rows[1].score,0); assert.throws(()=>{s.rows.push({});},TypeError); assert.match(s.key,/workflow/); assert.throws(()=>api.snapshot('wat'));
});
test('validation rejects non-title evidence, unknown IDs, wrong schema, URLs, and transcript claims', () => { const s=TitleAI.create({storage:memoryStorage(),getContext:()=>context()}).snapshot('current'); assert.equal(TitleAI.validateResult(result(),s).categories.needs[0].evidence[0].quote,'better workflow'); for (const bad of [Object.assign(result(),{schemaVersion:2}), result('ZZZzzzzzz33','x'), result('AAAaaaaaa11','missing'), (()=>{let x=result();x.summary='https://bad.example';return x;})(), (()=>{let x=result();x.summary='Based on transcript';return x;})()]) assert.throws(()=>TitleAI.validateResult(bad,s)); });
test('buildReport computes deterministic zero and null statistics with correct denominators', () => { const api=TitleAI.create({storage:memoryStorage(),getContext:()=>context()}); const s=api.snapshot('current'), a=TitleAI.validateResult(result(),s), r=TitleAI.buildReport(s,a), g=r.categories.needs[0]; assert.equal(r.videoCount,2); assert.equal(r.scoredCount,2); assert.equal(r.aboveCount,1); assert.equal(g.matchedCount,1); assert.equal(g.scoredCount,1); assert.equal(g.matchedMedian,3); assert.equal(g.otherMedian,0); assert.equal(g.maxChannelShare,1); assert.ok(g.limitations.some(x=>x.includes('탐색용'))); assert.deepEqual(r.unmatchedIds,['BBBbbbbbb22']); assert.deepEqual(g.evidence[0].spans,[{start:8,end:23}]); assert.equal(g.evidence[0].note,'Exact title phrase.'); });
test('queue enforces one global lease, supports failure, resume, completion and stale scope results', () => { let c=context(), tick=Date.parse('2026-01-01T00:00:00Z'); const storage=memoryStorage(), api=TitleAI.create({storage,getContext:()=>c,now:()=>new Date(tick)}); const job=api.enqueue('current'), same=api.enqueue('current'); assert.equal(job.id,same.id); assert.equal(job.status,'queued'); const claimed=api.claim('worker-1'); assert.equal(claimed.jobId,job.id); assert.equal(api.claim('worker-2'),null); api.fail(job.id,'temporary','retry'); api.resume(job.id); const again=api.claim('worker-2'); api.complete(again.jobId,result()); assert.equal(api.get('current').report.method,'chatgpt-title-analysis'); c=context({currentVideos:[{id:'AAAaaaaaa11',format:'long',title:'Changed title',channelId:'channel-a',researchMultiplier:3}]}); assert.equal(api.get('current'),null); assert.equal(api.list().filter(x=>x.status==='completed').length,1); });
test('stale lease is reclaimed and corruption is read-only', () => { let tick=0; const st=memoryStorage(), api=TitleAI.create({storage:st,getContext:()=>context(),now:()=>new Date(tick)}); api.enqueue('current'); api.claim('a'); tick=1200001; assert.ok(api.claim('b')); const bad={getItem:()=>'{oops',setItem:()=>{throw Error('must not write')}}; const broken=TitleAI.create({storage:bad,getContext:()=>context()}); assert.deepEqual(broken.list(),[]); assert.throws(()=>broken.enqueue('current'),/corrupt/); });
test('snapshot uses public check fields, rejects empty scopes, and has order-stable identity', () => { const s=memoryStorage(); const a=TitleAI.create({storage:s,getContext:()=>context({currentVideos:[{id:'AAAaaaaaa11',format:'long',title:'A',channelId:'channel-a',researchMultiplier:0,rssViewCount:0,rssCheckedAt:'2026-02-01'}]})}).snapshot('current'); assert.equal(a.rows[0].views,0); assert.equal(a.rows[0].scoreAsOf,'2026-02-01'); const ordered=[{id:'AAAaaaaaa11',format:'long',title:'A',channelId:'channel-a',researchMultiplier:1},{id:'BBBbbbbbb22',format:'long',title:'B',channelId:'channel-a',researchMultiplier:1}]; const b=TitleAI.create({storage:memoryStorage(),getContext:()=>context({currentVideos:ordered.slice().reverse()})}).snapshot('current'); const c=TitleAI.create({storage:memoryStorage(),getContext:()=>context({currentVideos:ordered})}).snapshot('current'); assert.equal(b.key,c.key); assert.throws(()=>TitleAI.create({storage:memoryStorage(),getContext:()=>context({currentVideos:[]})}).snapshot('current'),/at least one/); });
test('truthful Korean title-only disclaimer is accepted while source claims are rejected', () => { const s=TitleAI.create({storage:memoryStorage(),getContext:()=>context()}).snapshot('current'); const ok=result(); ok.limitations=['영상 내용·자막은 확인하지 않았습니다.']; assert.doesNotThrow(()=>TitleAI.validateResult(ok,s)); const bad=result(); bad.summary='Based on transcript'; assert.throws(()=>TitleAI.validateResult(bad,s)); });
test('does not make network calls', () => { const old=globalThis.fetch; globalThis.fetch=()=>{throw Error('network')}; try { const api=TitleAI.create({storage:memoryStorage(),getContext:()=>context()}); api.enqueue('current'); assert.ok(api.claim('local')); } finally { globalThis.fetch=old; } });

function canonicalTitleEngine(model, family, connection, source = 'runtime') {
  return { provider: 'aside-agent', model, execution: { connection, modelId: model, family, source } };
}
test('canonical Aside engines change provenance, not title evidence or report statistics', () => {
  const s = TitleAI.create({ storage: memoryStorage(), getContext: context }).snapshot('current');
  const legacy = TitleAI.validateResult(result(), s);
  const report = TitleAI.buildReport(s, legacy);
  assert.equal(report.method, 'chatgpt-title-analysis');
  for (const engine of [canonicalTitleEngine('gpt-5', 'openai', 'openai'), canonicalTitleEngine('claude-sonnet-4-5', 'anthropic', 'anthropic', 'routine-config'), canonicalTitleEngine('gemini-2.5-pro', 'google', 'google')]) {
    const checked = TitleAI.validateResult({ ...result(), ...engine }, s);
    assert.deepEqual(checked, { ...legacy, ...engine });
    assert.deepEqual(TitleAI.buildReport(s, checked), { ...report, method: 'aside-title-analysis' });
    assert.throws(() => TitleAI.validateResult({ ...result('AAAaaaaaa11', 'fabricated'), ...engine }, s));
  }
});
test('title validation rejects false family, source, legacy attribution and direct API route', () => {
  const s = TitleAI.create({ storage: memoryStorage(), getContext: context }).snapshot('current');
  for (const identity of [
    canonicalTitleEngine('claude-sonnet-4-5', 'openai', 'openai'),
    canonicalTitleEngine('gemini-2.5-pro', 'google', 'google', 'guessed'),
    { provider: 'existing-openai-aside', model: 'claude-sonnet-4-5' },
    { provider: 'google', model: 'gemini-2.5-pro' }
  ]) assert.throws(() => TitleAI.validateResult({ ...result(), ...identity }, s));
});
test('loading a legacy completed title report reuses it without writing or analyzing it', () => {
  const storage = memoryStorage(), snap = TitleAI.create({ storage, getContext: context }).snapshot('current');
  const completed = { id: 'legacy-job', status: 'completed', snapshot: snap, analysis: result(), report: { method: 'chatgpt-title-analysis', summary: 'historical report' } };
  const queued = { id: 'old-queue', status: 'queued', snapshot: { ...snap, scope: 'folder', key: 'old-folder' } };
  const old = JSON.stringify({ jobs: [completed, queued] });
  storage.setItem(TitleAI.KEY, old);
  storage.setItem = () => { throw Error('a cached completed job must not be rewritten'); };
  const api = TitleAI.create({ storage, getContext: context });
  assert.deepEqual(api.get('current').analysis, completed.analysis);
  assert.deepEqual(api.get('current').report, completed.report);
  assert.deepEqual(api.jobs()[1], queued);
  assert.equal(storage.getItem(TitleAI.KEY), old);
  assert.equal(api.enqueue('current').id, completed.id);
  assert.equal(storage.getItem(TitleAI.KEY), old);
});

test('current and folder snapshots filter before the 60 limit and expose counts, not excluded titles', () => {
  const video=(i,more)=>({id:String(i).padStart(11,'0'),title:'excluded-secret-'+i,...more});
  const excluded=Array.from({length:80},(_,i)=>video(i,i%2?{durationSeconds:179}:{format:'short',durationSeconds:999}));
  const rows=[...excluded,video(90,{title:'long title',durationSeconds:181})];
  for(const scope of ['current','folder']){
    const store=memoryStorage(), api=TitleAI.create({storage:store,getContext:()=>context({currentVideos:rows,folderVideos:rows})});
    const snap=api.enqueue(scope).snapshot;
    assert.deepEqual(snap.selection,{long:1,short:40,unknown:40});
    assert.deepEqual(snap.rows.map(v=>[v.title,v.format]),[['long title','long']]);
    assert.ok(!JSON.stringify(api.claim('w')).includes('excluded-secret'));
    assert.deepEqual(JSON.parse(snap.key).ids,[[rows.at(-1).id,'long title',null]]);
  }
  const only=TitleAI.create({storage:memoryStorage(),getContext:()=>context({currentVideos:excluded})});
  assert.throws(()=>only.enqueue('current'),/confirmed long-form/); assert.equal(only.get('current'),null);
  const tooMany=TitleAI.create({storage:memoryStorage(),getContext:()=>context({currentVideos:rows.map(v=>({...v,format:'long'}))})});
  assert.throws(()=>tooMany.enqueue('current'),/60/);
});
test('legacy mixed queued or leased snapshots are policy-cancelled intact; completed history remains untouched', () => {
  const storage=memoryStorage(), api=TitleAI.create({storage,getContext:context}), clean=api.snapshot('current');
  const make=(id,status,format)=>({id,status,createdAt:'2025-01-01',snapshot:{...clean,rows:[clean.rows[0],{...clean.rows[1],format}],key:id}});
  const old=make('mixed','queued','short'), lease={...make('lease','processing',null),workerId:'old',leaseAt:Date.now()}, past={...make('past','completed','short'),report:{note:'keep'}};
  storage.setItem(TitleAI.KEY,JSON.stringify({jobs:[old,lease,past]}));
  assert.equal(api.claim('worker'),null);
  for (const [i,job] of [old,lease].entries()) {
    const audit=api.jobs()[i]; assert.equal(audit.status,'cancelled');assert.equal(audit.cancelReason,'format-policy');assert.deepEqual(audit.snapshot,job.snapshot);
    assert.throws(()=>api.resume(job.id),/format-policy/);assert.equal(audit.leaseAt,undefined);
  }
  assert.deepEqual(api.jobs()[2],past);
  const fresh=api.enqueue('current');assert.equal(api.claim('worker').jobId,fresh.id);
  assert.deepEqual(api.jobs()[2],past);
});
test('format changes prevent completion even when a title worker already holds the lease', () => {
  const c=context(), storage=memoryStorage(), api=TitleAI.create({storage,getContext:()=>c});
  const j=api.enqueue('current');api.claim('w');c.currentVideos[0].format='short';
  assert.throws(()=>api.complete(j.id,result()),/format-policy/);
  assert.deepEqual(api.jobs()[0].snapshot,j.snapshot);assert.equal(api.jobs()[0].status,'cancelled');
});

test('a private or Shorts duplicate in either scope overrides a stale long-form copy',()=>{
  const long=context().currentVideos[0];
  for(const hidden of [{isPrivate:true},{format:'short'},{youtubeUrl:'https://www.youtube.com/shorts/'+long.id}]){
    const c=context({currentVideos:[long],folderVideos:[{...long,...hidden,title:'do not send'}]}),api=TitleAI.create({storage:memoryStorage(),getContext:()=>c});
    assert.throws(()=>api.enqueue('current'),/confirmed long-form/);assert.throws(()=>api.enqueue('folder'),/confirmed long-form/);
  }
});

test('a queued immutable folder snapshot cannot be claimed after catalog-wide metadata identifies a Short outside the active scope',()=>{
  const c=context(), storage=memoryStorage(), api=TitleAI.create({storage,getContext:()=>c});
  c.folderVideos=[c.currentVideos[0]];const j=api.enqueue('folder');
  c.currentVideos=[];c.folderVideos=[];c.allVideos=[{id:j.snapshot.rows[0].id,format:'short'}];
  assert.equal(api.claim('w'),null);assert.equal(api.jobs()[0].cancelReason,'format-policy');
  assert.deepEqual(api.jobs()[0].snapshot,j.snapshot);
});
