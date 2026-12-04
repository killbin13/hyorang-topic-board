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

const firstId = 'AAAaaaaaa11', secondId = 'BBBbbbbbb22';
function pairedResult(secondStatus='unchecked') {
  const analysis = { ...result(), ...canonicalTitleEngine('gpt-5','openai','openai'), sourceKind: 'youtube-title-thumbnails', summary: 'Exploratory grouping of titles and readable thumbnail phrases.' };
  analysis.thumbnailReadings = [{videoId:firstId,status:'read',text:'Data:  A better workday!'}, {videoId:secondId,status:secondStatus}];
  const evidence = analysis.categories.needs[0].evidence;
  evidence[0].source = 'title';
  evidence.push({videoId:firstId,source:'thumbnail',quote:'better workday',note:'Exact thumbnail phrase.'});
  return analysis;
}
const titleFixture = () => TitleAI.create({storage:memoryStorage(),getContext:context}).snapshot('current');

test('paired readings preserve exact text, normalize to snapshot order, and keep snapshots and legacy results title-only', () => {
  const s = titleFixture(), incoming = pairedResult('no-text');
  incoming.thumbnailReadings[1].text = '';
  incoming.thumbnailReadings.reverse();
  const analysis = TitleAI.validateResult(incoming,s);
  assert.equal(s.sourceKind,'youtube-titles');
  assert.equal(s.thumbnailReadings,undefined);
  assert.equal(analysis.sourceKind,'youtube-title-thumbnails');
  assert.deepEqual(analysis.execution,incoming.execution);
  assert.deepEqual(analysis.thumbnailReadings,[{videoId:firstId,status:'read',text:'Data:  A better workday!'},{videoId:secondId,status:'no-text'}]);
  assert.ok(Object.isFrozen(analysis.thumbnailReadings[0]));
  const legacy = TitleAI.validateResult(result(),s);
  assert.equal(legacy.sourceKind,'youtube-titles');
  assert.equal(legacy.thumbnailReadings,undefined);
  assert.equal(legacy.categories.needs[0].evidence[0].source,undefined);
  const oldReport = TitleAI.buildReport(s,legacy);
  assert.equal(oldReport.thumbnailCoverage,undefined);
  assert.equal(oldReport.categories.needs[0].evidence[0].thumbnailText,undefined);
});

test('paired result requires one well-formed reading per eligible ID and rejects media and URLs', () => {
  const s = titleFixture();
  const rejected = [
    x => { delete x.thumbnailReadings; },
    x => { x.thumbnailReadings.pop(); },
    x => { x.thumbnailReadings.push({videoId:'ZZZzzzzzz33',status:'unchecked'}); },
    x => { x.thumbnailReadings[1].videoId = firstId; },
    x => { x.thumbnailReadings[1].videoId = 'ZZZzzzzzz33'; },
    x => { x.thumbnailReadings[1].status = 'viewed'; },
    x => { x.thumbnailReadings[1].status = 'constructor'; },
    x => { x.thumbnailReadings[1].text = 'not directly read'; },
    x => { x.thumbnailReadings[1].text = null; },
    x => { delete x.thumbnailReadings[0].text; },
    x => { x.thumbnailReadings[0].text = ' '.repeat(2); },
    x => { x.thumbnailReadings[0].text = 'better workday'+'.'.repeat(387); },
    x => { x.thumbnailReadings[0].image = [42, 99]; },
    x => { x.thumbnailReadings[0].text += ' https://example.com/image.png'; },
    x => { x.thumbnailReadings[0].text += ' //example.com/image.png'; },
    x => { x.thumbnailReadings[0].text += ' data:image/png;base64,AAAA'; },
    x => { x.summary = 'I watched the video'; }
  ];
  for (const mutate of rejected) {
    const x = pairedResult(); mutate(x);
    assert.throws(() => TitleAI.validateResult(x,s),undefined,mutate.toString());
  }
  const max = pairedResult(); max.thumbnailReadings[0].text = 'better workday'+'.'.repeat(386);
  assert.equal(TitleAI.validateResult(max,s).thumbnailReadings[0].text.length,400);
});

test('combined evidence source is explicit; exact quotes match only the appropriate readable material', () => {
  const s = titleFixture();
  const rejected = [
    es => { delete es[0].source; },
    es => { es[0].source = 'caption'; },
    es => { es[0].source = 'thumbnail'; },
    es => { es[1].quote = es[0].quote; },
    es => { es[1].quote = ' better workday '; },
    es => { es[1].quote = 'Better workday'; },
    es => { es[1].videoId = secondId; },
    es => { es.push({...es[0]}); },
    es => { es.push({...es[1]}); }
  ];
  for (const mutate of rejected) {
    const x = pairedResult(); mutate(x.categories.needs[0].evidence);
    assert.throws(() => TitleAI.validateResult(x,s),undefined,mutate.toString());
  }
  const legacy = result();
  legacy.categories.needs[0].evidence[0].source = 'title';
  assert.doesNotThrow(() => TitleAI.validateResult(legacy,s));
  legacy.categories.needs[0].evidence[0].source = 'thumbnail';
  assert.throws(() => TitleAI.validateResult(legacy,s));
});

test('paired report renders separate spans, counts unique videos, and measures coverage over the full snapshot', () => {
  const more = ['CCCcccccc33','DDDdddddd44','EEEeeeeee55'];
  const seed = context();
  seed.currentVideos.push(...more.map(id => ({id,title:'Extra title',format:'long',channelId:'channel-b'})));
  const s = TitleAI.create({storage:memoryStorage(),getContext:()=>seed}).snapshot('current');
  const x = pairedResult('no-text');
  x.thumbnailReadings.push(...more.map((videoId,i)=>({videoId,status:['unreadable','unavailable','unchecked'][i]})));
  const group = x.categories.needs[0];
  x.categories.topics = [{...group,id:'thumbnail-only',evidence:[group.evidence[1]]}];
  x.categories.titles = [{...group,id:'title-only',evidence:[{videoId:secondId,quote:'small workflow',source:'title'}]}];
  const analysis = TitleAI.validateResult(x,s), report = TitleAI.buildReport(s,analysis), g = report.categories.needs[0], row = g.evidence[0];
  assert.deepEqual(report.thumbnailCoverage,{read:1,noText:1,unreadable:1,unavailable:1,unchecked:1});
  assert.ok(report.warnings.some(w=>w.code==='thumbnail-coverage-incomplete'));
  assert.deepEqual([report.videoCount,report.channelCount,report.aboveCount,report.unscoredCount],[5,2,1,3]);
  assert.deepEqual(report.unmatchedIds,more);
  assert.deepEqual([g.matchedCount,g.channelCount,g.scoredCount,g.aboveCount,g.belowCount,g.unscoredCount,g.matchedMedian,g.otherMedian,g.maxChannelShare],[1,1,1,1,0,0,3,0,1]);
  assert.equal(g.evidence.length,1);
  assert.equal(row.title.slice(row.spans[0].start,row.spans[0].end),'better workflow');
  assert.equal(row.thumbnailText.slice(row.thumbnailSpans[0].start,row.thumbnailSpans[0].end),'better workday');
  assert.ok(row.note.includes('Exact title phrase.') && row.note.includes('Exact thumbnail phrase.'));
  assert.ok(g.limitations.some(x=>x.includes('단일 사례')));
  assert.ok(g.limitations.some(x=>x.includes('제목과 썸네일에서 직접 읽은 일부 문구')));
  assert.ok(!g.limitations.some(x=>x.includes('제목만으로')));
  assert.deepEqual(report.categories.topics[0].evidence[0].spans,[]);
  assert.deepEqual(report.categories.topics[0].evidence[0].thumbnailSpans,row.thumbnailSpans);
  assert.equal(report.categories.titles[0].evidence[0].thumbnailText,'');
  assert.deepEqual(report.categories.titles[0].evidence[0].thumbnailSpans,[]);
  assert.ok(!JSON.stringify(analysis).includes('https:'));
  assert.ok(Object.isFrozen(report.thumbnailCoverage));
});

test('explicit same-key refresh respects active jobs, keeps historical output, and prefers the new completion', () => {
  const storage = memoryStorage(), api = TitleAI.create({storage,getContext:context,now:()=>new Date('2026-01-01T00:00:00Z')});
  const initial = api.enqueue('current');
  api.claim('legacy');
  const previous = api.complete(initial.id,result());
  assert.equal(api.enqueue('current').id,initial.id);
  assert.equal(api.enqueue('current',{refreshSources:1}).id,initial.id);
  const upgrade = api.enqueue('current',{refreshSources:true});
  assert.notEqual(upgrade.id,initial.id);
  assert.deepEqual(upgrade.snapshot,initial.snapshot);
  assert.deepEqual(api.get('current').report,previous.report);
  assert.equal(api.enqueue('current',{refreshSources:true}).id,upgrade.id);
  assert.equal(api.enqueue('current').id,upgrade.id);
  assert.equal(api.claim('new').jobId,upgrade.id);
  assert.equal(api.enqueue('current',{refreshSources:true}).status,'processing');
  assert.deepEqual(api.get('current').analysis,previous.analysis);
  const ready = api.complete(upgrade.id,pairedResult('no-text'));
  assert.deepEqual(api.get('current').report,ready.report);
  assert.equal(api.enqueue('current',{refreshSources:true}).id,upgrade.id);
  assert.deepEqual(api.list(),[previous,ready]);
});

test('only unchecked and unavailable paired readings permit another deliberate refresh', () => {
  for (const status of ['unchecked','unavailable','unreadable','no-text']) {
    const api = TitleAI.create({storage:memoryStorage(),getContext:context});
    const first = api.enqueue('current'); api.claim('worker');
    const completed = api.complete(first.id,pairedResult(status));
    assert.equal(api.enqueue('current').id,first.id);
    const refresh = api.enqueue('current',{refreshSources:true});
    assert.equal(refresh.status,['unchecked','unavailable'].includes(status) ? 'queued' : 'completed');
    assert.deepEqual(api.get('current').report,completed.report);
  }
});
