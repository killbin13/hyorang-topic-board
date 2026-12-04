import test from 'node:test';
import assert from 'node:assert/strict';
import pkg from './content-ai.js';
const { create, parseTranscript, validateAnalysis } = pkg;
const ids = ['AbCdEf12345', 'ZyXwVu98765', 'LmNoPq54321'];
function store(seed = {}) { const x = { ...seed }; return { x, getItem: k => x[k] ?? null, setItem: (k, v) => { x[k] = v; } }; }
function setup(s = store()) { let time = 1_700_000_000; return { s, tick: n => time += n, api: create({ storage: s, now: () => time, getVideos: () => ids.concat(['Qwerty98765']).map((id, i) => ({ id, format:'long', title: ['A <b>title</b>', 'B', 'C', 'D'][i] })) }) }; }
const transcript = '[00:00 - 00:05] Alpha ASR errror text\n[00:05 - 00:10] Bravo quote exact\n[00:10 - 00:15] Charlie closing';
function analysis(id = ids[0]) { return { schemaVersion: 1, videoId: id, completedAt: '2025-01-01T00:00:00.000Z', provider: 'existing-openai-aside', model: 'existing-agent', summary: 'Caption-grounded analysis.', observations: [ { label: 'one', detail: 'd', evidence: [{ start: 0, end: 5, quote: 'ASR errror' }] }, { label: 'two', detail: 'd', evidence: [{ start: 5, end: 10, quote: 'quote exact' }] }, { label: 'three', detail: 'd', evidence: [{ start: 10, end: 15, quote: 'closing' }] } ], structure: [], motiveHypotheses: [], limitations: ['Captions only'], basis: { kind: 'youtube-auto-captions', language: 'en', durationSeconds: 15, segmentCount: 3, visualReviewed: false, fetchedAt: '2025-01-01T00:00:00.000Z' } }; }
test('parses timestamp captions including hours and preserves ASR text', () => { assert.deepEqual(parseTranscript('[1:02:03 - 1:02:05] teh ASR'), [{ start: 3723, end: 3725, text: 'teh ASR' }]); });
test('queue transitions, duplicate reuse, and unknown IDs', () => { const { api } = setup(); const job = api.enqueue([ids[0]]); assert.equal(api.enqueue([ids[0]]).id, job.id); assert.throws(() => api.enqueue(['not-a-known-id'])); const claim = api.claim('worker'); assert.equal(claim.videoId, ids[0]); api.complete(job.id, ids[0], analysis(), transcript); assert.equal(api.summary().verifiedCount, 1); assert.equal(api.jobs()[0].status, 'done'); assert.equal(api.enqueue([ids[0]]), null); });
test('rejects missing captions and wrong time; permits explicitly spanned adjacent captions', () => { assert.equal(validateAnalysis(null, transcript, ids[0]).valid, false); assert.equal(validateAnalysis(analysis(), '', ids[0]).valid, false); const wrong = analysis(); wrong.observations[0].evidence[0] = { start: 5, end: 10, quote: 'ASR errror' }; assert.equal(validateAnalysis(wrong, transcript, ids[0]).valid, false); const out = analysis(); out.observations[0].evidence[0].quote = 'Alpha ASR errror text Bravo quote exact'; out.observations[0].evidence[0].end = 10; assert.equal(validateAnalysis(out, transcript, ids[0]).valid, true); });
test('XSS-shaped data stays data and private storage is untouched', () => { const s = store({ board: '{"private":true}', token: 'secret' }); const { api } = setup(s); const j = api.enqueue([ids[0]]), c = api.claim('w'); const a = analysis(); a.summary = '<img src=x onerror=alert(1)>'; api.complete(j.id, c.videoId, a, transcript); assert.equal(s.x.board, '{"private":true}'); assert.equal(s.x.token, 'secret'); assert.equal(api.list()[0].summary, '<img src=x onerror=alert(1)>'); });
test('limit resume keeps completed partial results and captions unavailable continues', () => { const { api } = setup(); const j = api.enqueue([ids[0], ids[1], ids[2]]); let c = api.claim('w'); api.complete(j.id, c.videoId, analysis(c.videoId), transcript); c = api.claim('w'); api.fail(j.id, c.videoId, 'limit', 'later'); assert.equal(api.summary().pausedCount, 1); api.resume(j.id); c = api.claim('w'); api.fail(j.id, c.videoId, 'captions-unavailable', 'none'); c = api.claim('w'); api.complete(j.id, c.videoId, analysis(c.videoId), transcript); assert.equal(api.summary().verifiedCount, 2); assert.equal(api.jobs()[0].status, 'done'); });
test('stale lease is recoverable', () => { const x = setup(); const j = x.api.enqueue([ids[0]]); x.api.claim('a'); x.tick(20 * 60 * 1000 + 1); assert.equal(x.api.claim('b').jobId, j.id); });

test('content OFF blocks new work without touching storage and ON reuses existing eligible work', () => {
  let enabled = true, reads = 0, writes = 0, metadataReads = 0, updates = 0;
  const newId = 'Qwerty98765';
  const rows = [...ids, newId].map(id => ({ id, format: 'long' }));
  const s = store({ unrelated: 'keep' });
  const api = create({
    storage: {
      getItem: k => { reads++; return s.getItem(k); },
      setItem: (k, v) => { writes++; s.setItem(k, v); }
    },
    getVideos: () => { metadataReads++; return rows; },
    isEnabled: () => enabled
  });
  api.subscribe(() => { updates++; });
  const originalJob = api.enqueue([ids[0]]);
  api.claim('worker');
  const original = api.complete(originalJob.id, ids[0], analysis(), transcript);
  const pending = api.enqueue([ids[1], ids[2]]);
  api.claim('worker');
  api.fail(pending.id, ids[1], 'limit', 'retry later');
  const originalJobs = api.jobs(), previousStorage = { ...s.x };
  const previousCalls = [reads, writes, metadataReads, updates];

  enabled = false;
  rows[2].format = 'short';
  assert.throws(() => api.enqueue([newId]), { code: 'content-disabled' });
  assert.throws(() => api.resume(pending.id), { code: 'content-disabled' });
  assert.equal(api.claim('worker'), null);
  assert.deepEqual([reads, writes, metadataReads, updates], previousCalls);
  assert.deepEqual(api.list(), [original]);
  assert.deepEqual(api.jobs(), originalJobs);
  assert.equal(api.summary().verifiedCount, 1);
  assert.deepEqual(s.x, previousStorage);
  assert.deepEqual([writes, metadataReads, updates], previousCalls.slice(1));

  enabled = true;
  assert.equal(api.enqueue([ids[0]]), null);
  assert.equal(api.resume(pending.id).id, pending.id);
  assert.equal(api.claim('worker').videoId, ids[1]);
  assert.equal(api.jobs().find(j => j.id === pending.id).entries[1].error.kind, 'format-policy');
  api.complete(pending.id, ids[1], analysis(ids[1]), transcript);
  assert.deepEqual(api.list().find(r => r.videoId === ids[0]), original);
  assert.equal(api.enqueue([newId]).entries[0].videoId, newId);
  assert.equal(s.x.unrelated, 'keep');
});

test('content OFF blocks a claimed completion before reading its payload and does not reset the lease', () => {
  let enabled = true, time = 1_700_000_000;
  const s = store(), api = create({ storage: s, now: () => time, getVideos: () => ids.map(id => ({ id, format: 'long' })), isEnabled: () => enabled });
  const job = api.enqueue([ids[0]]);
  api.claim('first');
  const before = { ...s.x };
  const payload = new Proxy(analysis(), { get() { assert.fail('OFF must not process analysis'); } });

  enabled = false;
  assert.throws(() => api.complete(job.id, ids[0], payload, transcript), { code: 'content-disabled' });
  assert.equal(api.claim('second'), null);
  assert.deepEqual(s.x, before);
  assert.deepEqual(api.list(), []);
  enabled = true;
  assert.equal(api.claim('second'), null);
  assert.equal(api.complete(job.id, ids[0], analysis(), transcript).videoId, ids[0]);

  const retry = api.enqueue([ids[1]]);
  api.claim('first');
  const beforeExpiry = { ...s.x };
  enabled = false;
  time += 20 * 60 * 1000 + 1;
  assert.equal(api.claim('second'), null);
  assert.throws(() => api.complete(retry.id, ids[1], payload, transcript), { code: 'content-disabled' });
  assert.deepEqual(s.x, beforeExpiry);
  enabled = true;
  assert.deepEqual(api.claim('second'), { jobId: retry.id, videoId: ids[1], title: '' });
  assert.equal(api.jobs().find(j => j.id === retry.id).entries[0].attempts, 2);
});

test('explicit fail and cancel remain available as OFF maintenance', () => {
  let enabled = true;
  const api = create({ storage: store(), getVideos: () => [{ id: ids[0], format: 'long' }], isEnabled: () => enabled });
  const job = api.enqueue([ids[0]]);
  api.claim('worker');
  enabled = false;
  assert.equal(api.fail(job.id, ids[0], 'worker-stopped', 'maintenance').status, 'paused');
  assert.equal(api.cancel(job.id).status, 'cancelled');
});
test('corrupt storage is read-only and imports remain unchecked', () => { const s = store({ 'hyorang-content-ai-v1': '{broken', other: 'keep' }); const { api } = setup(s); assert.equal(s.x['hyorang-content-ai-v1'], '{broken'); assert.equal(api.summary().verifiedCount, 0); assert.throws(() => api.enqueue([ids[0]])); assert.equal(s.x['hyorang-content-ai-v1'], '{broken'); const clean = setup(); const backup = { version: 1, results: { [ids[0]]: analysis() } }; assert.equal(clean.api.importBackup(backup).imported, 1); assert.equal(clean.api.summary().verifiedCount, 0); assert.equal(clean.api.list().length, 0); assert.equal(s.x.other, 'keep'); });
test('only one unexpired entry is active across worker instances', () => { const s = store(); const a = setup(s), b = setup(s); const j = a.api.enqueue([ids[0]]); assert.equal(a.api.claim('a').jobId, j.id); assert.equal(b.api.claim('b'), null); });
test('a full overlapping job creates a safe job for remaining selected IDs', () => { const { api } = setup(); const first = api.enqueue(ids); const next = api.enqueue([ids[0], 'Qwerty98765']); assert.notEqual(next.id, first.id); assert.deepEqual(next.entries.map(e => e.videoId), ['Qwerty98765']); });
test('exact eleven-character YouTube IDs are required', () => { const { api } = setup(); assert.throws(() => api.enqueue(['short'])); assert.throws(() => api.enqueue(['twelve_chars'])); });
test('unchecked backup never replaces a verified result', () => { const { api } = setup(); const j = api.enqueue([ids[0]]), c = api.claim('w'); api.complete(j.id, c.videoId, analysis(), transcript); const original = api.list()[0].summary; const incoming = analysis(); incoming.summary = 'untrusted'; assert.equal(api.importBackup({ version: 1, results: { [ids[0]]: incoming } }).imported, 0); assert.equal(api.list()[0].summary, original); });
test('the module makes no provider or model call', () => { const { api } = setup(); assert.equal(api.summary().route, 'aside-agent'); assert.equal(api.summary().directProviderApi, false); assert.equal(api.summary().apiFallbackConfigured, false); });

test('terminal two-second ASR overhang preserves metadata and raw source but is never citable',()=>{const raw=transcript+'\n[00:13 - 00:17] terminal overlap\n[00:15 - 00:17] end marker',a=analysis();a.basis.segmentCount=5;const before=raw,checked=validateAnalysis(a,raw,ids[0]);assert.equal(checked.valid,true);assert.equal(checked.analysis.basis.durationSeconds,15);assert.equal(checked.analysis.basis.segmentCount,5);assert.deepEqual(checked.analysis.sourceCoverage,{firstTimestamp:0,lastTimestamp:15,rawLastTimestamp:17,endOverhangSeconds:2});assert.match(checked.analysis.limitations.at(-1),/초과 자막은 인용 근거로 사용하지 않았습니다/);assert.equal(raw,before);for(const end of [15,17]){const bad=structuredClone(a);bad.observations[2].evidence[0]={start:13,end,quote:'terminal overlap'};assert.equal(validateAnalysis(bad,raw,ids[0]).valid,false);}});
test('larger overhang, post-video starts, remote long cues and hidden earlier overflow fail closed',()=>{for(const raw of [transcript+'\n[00:13 - 00:18] too long',transcript+'\n[00:16 - 00:17] after media', '[00:00 - 00:17] remote overflow\n'+transcript]){const a=analysis();a.basis.segmentCount=parseTranscript(raw).length;assert.equal(validateAnalysis(a,raw,ids[0]).error,'invalid-duration');}const a=analysis(),caps=parseTranscript(transcript);caps[0].end=100;assert.equal(validateAnalysis(a,caps,ids[0]).error,'invalid-duration');});
test('overhang completion preserves prior results, private stores and never extends media length',()=>{const x=setup(store({private:'KEEP'}));let j=x.api.enqueue([ids[0]]),c=x.api.claim('w');x.api.complete(j.id,c.videoId,analysis(),transcript);const previous=x.api.list()[0],raw=transcript+'\n[00:15 - 00:17] final marker';j=x.api.enqueue([ids[1]]);c=x.api.claim('w');x.api.fail(j.id,c.videoId,'transient','invalid-duration');x.api.resume(j.id);c=x.api.claim('w');const a=analysis(ids[1]);a.basis.segmentCount=4;x.api.complete(j.id,c.videoId,a,raw);assert.deepEqual(x.api.list().find(r=>r.videoId===ids[0]),previous);assert.equal(x.api.summary().verifiedCount,2);assert.equal(x.api.list().find(r=>r.videoId===ids[1]).basis.durationSeconds,15);assert.equal(x.s.x.private,'KEEP');assert.equal(x.api.jobs().find(j=>j.entries.some(e=>e.videoId===ids[1])).entries[0].error,undefined);});

function canonicalContentEngine(model, family, connection, source = 'runtime') {
  return { provider: 'aside-agent', model, execution: { connection, modelId: model, family, source } };
}
test('Aside engine changes preserve quote-checked analysis and never promote backup trust', () => {
  const legacy = validateAnalysis(analysis(), transcript, ids[0]).analysis;
  for (const engine of [canonicalContentEngine('gpt-5', 'openai', 'openai'), canonicalContentEngine('claude-sonnet-4-5', 'anthropic', 'anthropic', 'routine-config'), canonicalContentEngine('gemini-2.5-pro', 'google', 'google')]) {
    const { api } = setup(), job = api.enqueue([ids[0]]), claim = api.claim('worker');
    const checked = api.complete(job.id, claim.videoId, { ...analysis(), ...engine }, transcript);
    assert.deepEqual(checked, { ...legacy, ...engine });
    assert.deepEqual(api.list(), [checked]);
    assert.equal(api.enqueue([ids[0]]), null);
    const restored = setup().api;
    assert.equal(restored.importBackup(api.exportBackup()).imported, 1);
    assert.deepEqual(restored.list(), []);
    assert.deepEqual(restored.exportBackup().results[ids[0]].execution, engine.execution);
    assert.equal(restored.exportBackup().results[ids[0]].verification, 'imported-unchecked');
  }
});
test('caption validation rejects mismatched and direct API provenance, not just inaccurate quotes', () => {
  for (const identity of [
    canonicalContentEngine('gemini-2.5-pro', 'openai', 'openai'),
    canonicalContentEngine('claude-sonnet-4-5', 'anthropic', 'anthropic', 'guessed'),
    { provider: 'existing-openai-aside', model: 'gemini-2.5-pro' },
    { provider: 'anthropic', model: 'claude-sonnet-4-5' }
  ]) assert.equal(validateAnalysis({ ...analysis(), ...identity }, transcript, ids[0]).valid, false);
});
test('legacy verified captions and queued entries survive the new route without reads causing writes', () => {
  const recorded = { ...analysis(), verification: 'caption-quotes-checked' };
  const jobs = [{ id: 'old-job', status: 'queued', entries: [{ videoId: ids[1], title: 'B', status: 'queued', attempts: 0 }] }];
  const old = JSON.stringify({ version: 1, jobs, results: { [ids[0]]: recorded } });
  const key = 'hyorang-content-ai-v1', { api, s } = setup(store({ [key]: old }));
  assert.equal(api.summary().route, 'aside-agent');
  assert.deepEqual(api.list(), [recorded]);
  assert.deepEqual(api.jobs(), jobs);
  assert.equal(api.enqueue([ids[0]]), null);
  assert.equal(s.x[key], old);
});

test('caption enqueue rejects Shorts and unknown duration atomically, without fetching or queuing captions',()=>{
  const rows=[{id:ids[0],durationSeconds:181},{id:ids[1],format:'short',durationSeconds:900},{id:ids[2],durationSeconds:180}];
  const s=store(), api=create({storage:s,getVideos:()=>rows});
  for(const excluded of [ids[1],ids[2]]) assert.throws(()=>api.enqueue([ids[0],excluded]),/format-policy/);
  assert.deepEqual(api.jobs(),[]);const j=api.enqueue([ids[0]]);assert.equal(api.claim('w').jobId,j.id);
  rows[0].format='short';assert.throws(()=>api.complete(j.id,ids[0],analysis(),transcript),/format-policy/);
  assert.deepEqual(api.list(),[]);assert.equal(api.jobs()[0].entries[0].error.kind,'format-policy');
});
test('backlog rechecks current metadata, skips terminal cancelled entries and continues to eligible work',()=>{
  const s=store(), rows=ids.map(id=>({id,format:'long'})), api=create({storage:s,getVideos:()=>rows});
  const batch=api.enqueue(ids);rows[0].format='short';delete rows[1].format;
  const claim=api.claim('w');assert.equal(claim.videoId,ids[2]);
  const held=api.jobs()[0];assert.deepEqual(held.entries.map(e=>e.status),['cancelled','cancelled','processing']);
  assert.deepEqual(held.entries.slice(0,2).map(e=>e.error.kind),['format-policy','format-policy']);
  api.complete(batch.id,ids[2],analysis(ids[2]),transcript);assert.equal(api.jobs()[0].status,'done');
  assert.equal(api.claim('w'),null);const old=api.list()[0];rows[2].format='short';
  assert.deepEqual(api.list(),[old]);assert.throws(()=>api.enqueue([ids[2]]),/format-policy/);
  rows[0].format='long'; const next=api.enqueue([ids[0]]);assert.notEqual(next.id,batch.id);assert.equal(api.claim('w').jobId,next.id);
});
test('fully excluded legacy job cannot starve the next job or lose its audit trail',()=>{
  const rows=ids.map(id=>({id,format:'long'})), api=create({storage:store(),getVideos:()=>rows});
  const bad=api.enqueue([ids[0]]), good=api.enqueue([ids[1]]);rows.shift();
  assert.equal(api.claim('worker').jobId,good.id);
  assert.deepEqual(api.jobs().find(j=>j.id===bad.id).entries.map(e=>[e.videoId,e.status,e.error.kind]),[[ids[0],'cancelled','format-policy']]);
  assert.equal(api.jobs().find(j=>j.id===bad.id).status,'cancelled');
});

test('an explicit Shorts or private duplicate cannot be reclassified by a public long-form copy',()=>{
  const long={id:ids[0],format:'long'};
  for(const hidden of [{...long,private:true},{...long,youtubeUrl:'https://www.youtube.com/shorts/'+long.id}])for(const rows of [[hidden,long],[long,hidden]]){
    const api=create({storage:store(),getVideos:()=>rows});assert.throws(()=>api.enqueue([long.id]),/format-policy/);assert.deepEqual(api.jobs(),[]);
  }
});
