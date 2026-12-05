import test from 'node:test';
import assert from 'node:assert/strict';
import auto from './group-ai-auto.js';

const id = i => String(i).padStart(11,'0');
const video = i => ({id:id(i),title:'Public title '+i,channelId:'channel1',views:i,format:'long'});
const group = (gid,...members) => ({id:gid,name:'SECRET FOLDER',videos:members.map(video)});
const enable = a => a.configure({enabled:true,routineId:'aside-10-minutes'});
function fixture(groups=[]) {
  const f={groups,raw:null,tj:[],cj:[],results:[],payloads:[],deltaPayloads:[],batches:[],cancelled:[],writeCount:0};
  const storage={getItem:k=>{assert.equal(k,auto.KEY);return f.raw;},setItem:(k,v)=>{f.writeCount++;if(f.failSave||f.failWriteAt===f.writeCount)throw Error('quota');f.raw=v;}};
  const title={jobs:()=>f.tj,enqueue:g=>{
    f.payloads.push(g);f.onTitleEnqueue?.();if(f.failTitle)throw Error('SECRET TITLE ERROR');
    const key=JSON.stringify(g.videos.map(v=>[v.id,v.title,v.channelId]));
    let j=f.tj.find(x=>x.key===key);if(!j){j={id:'t-'+f.tj.length,status:'queued',key};f.tj.push(j);}return j;
  },cancel:jid=>{f.cancelled.push(jid);f.tj.find(j=>j.id===jid).status='cancelled';}};
  title.enqueueIncremental=g=>{
    f.deltaPayloads.push(g);f.onTitleEnqueue?.();if(f.failDeltaAt===f.deltaPayloads.length)throw Error('SECRET DELTA ERROR');
    assert.ok(g.videos.length>0 && g.videos.length<=60);
    const job={id:'delta-'+f.tj.length,status:'queued',snapshot:{sourceKind:'youtube-titles',rows:g.videos}};
    f.tj.push(job);return job;
  };
  const content={list:()=>f.results,jobs:()=>f.cj,enqueue:ids=>{
    if(f.failContentAt===f.batches.length)throw Error('SECRET CONTENT ERROR');
    assert.ok(ids.length && ids.length<=3);f.batches.push([...ids]);const j={id:'c-'+f.cj.length,status:'queued',entries:ids.map(videoId=>({videoId,status:'queued'}))};f.cj.push(j);f.onContentEnqueue?.();return j;
  }};
  let serial=Promise.resolve(),tick=0;const withLock=fn=>{const x=serial.then(fn);serial=x.catch(()=>{});return x;};
  f.client=(isContentEnabled,incrementalTitle=false,adapter=title)=>auto.create({storage,title:adapter,content,isContentEnabled,incrementalTitle,getGroups:()=>f.groups,now:()=>1700000000000+(++tick)*1000,withLock});
  f.incremental=(contentOn=()=>false)=>f.client(contentOn,true); f.title=title;
  f.a=f.client(); return f;
}
const members=f=>f.batches.flat();

test('first enable baselines current members; disabled and unchanged sync enqueue nothing',async()=>{
  const f=fixture([group('a',3,2,1)]);await f.a.sync();assert.equal(f.raw,null);
  assert.throws(()=>f.a.configure({enabled:true}),/routine/i);enable(f.a);await f.a.sync();
  assert.equal(f.a.status().initialized,true);assert.equal(f.a.status().groupCount,1);assert.equal(f.a.view('a').memberCount,3);
  assert.equal(f.tj.length+f.cj.length,0);assert.ok(Object.isFrozen(f.a.status()));assert.ok(Object.isFrozen(f.a.view('a')));
  f.a.configure({enabled:false,routineId:null});f.groups[0].videos.push(video(4));await f.a.sync();assert.equal(f.tj.length,0);
  enable(f.a);await f.a.sync();assert.deepEqual(members(f),[id(4)]);assert.equal(f.payloads[0].videos.length,4);
});
test('fingerprint observes public title/channel edits but ignores metrics, name and order; payloads are projected',async()=>{
  const f=fixture([group('a',1,2)]);enable(f.a);const g=f.groups[0];g.name='SECRET RENAMED';g.videos.reverse();g.videos[0].views+=123;await f.a.sync();assert.equal(f.payloads.length,0);
  g.videos[0].title='Changed';g.videos[0].notes='SECRET VIDEO NOTES';await f.a.sync();
  g.videos[0].channelId='new';await f.a.sync();await f.a.sync();assert.equal(f.tj.length,2);assert.equal(f.cj.length,0);
  assert.ok(!JSON.stringify(f.payloads).includes('SECRET'));assert.ok(!f.raw.includes('SECRET'));assert.ok(!f.raw.includes('Public title'));assert.ok(Object.isFrozen(f.payloads[0].videos[0]));
});
test('new groups batch up to three and dedupe across groups and concurrent clients',async()=>{
  const f=fixture();enable(f.a);f.groups.push(group('a',1,2,3,4,5,6,7),group('b',7,6,5,4,3,2,1));
  await Promise.all([f.a.sync(),f.client().sync()]);assert.deepEqual(f.batches.map(x=>x.length),[3,3,1]);assert.equal(f.tj.length,1);assert.equal(f.payloads.length,2);
  assert.equal(f.a.status().pendingTitleCount,1);assert.equal(f.a.status().pendingContentCount,7);assert.equal(f.a.view('b').lastAddedCount,7);
});
test('verified results and every historical entry suppress auto requeue; counts are member-scoped',async()=>{
  const f=fixture();enable(f.a);f.results.push({videoId:id(1),verification:'caption-quotes-checked',summary:'untouched'});
  for(const [i,status] of ['unavailable','paused','cancelled','done','queued','processing'].entries())f.cj.push({id:'hist'+i,status,entries:[{videoId:id(i+2),status}]});
  const history=JSON.stringify(f.cj);f.groups.push(group('g',1,2,3,4,5,6,7,8));await f.a.sync();assert.deepEqual(members(f),[id(8)]);
  assert.equal(f.a.status().pausedCount,1);assert.equal(f.a.status().unavailableCount,1);assert.equal(f.a.view('g').contentDone,1);assert.equal(f.a.view('g').contentPending,3);
  f.groups[0].videos=[video(2)];assert.equal(f.a.view('g').contentDone,0);await f.a.sync();assert.equal(f.payloads.at(-1).videos.length,1);assert.equal(f.cj.length,7);
  assert.equal(JSON.stringify(f.cj.slice(0,6)),history);assert.equal(f.results[0].summary,'untouched');f.groups[0].videos=[];await f.a.sync();assert.equal(f.a.view('g').titleStatus,'empty');
  f.groups=[];await f.a.sync();assert.equal(f.a.status().groupCount,0);assert.equal(f.a.view('g'),null);assert.equal(f.cj.length,7);
});
test('live or private rows never trigger a caption request',async()=>{
  const f=fixture();enable(f.a);const g=group('g',1,2,3,4,5);Object.assign(g.videos[0],{isLiveContent:true});Object.assign(g.videos[1],{live:true});
  Object.assign(g.videos[2],{privacyStatus:'private'});Object.assign(g.videos[3],{visibility:'private'});g.videos.push(video(3),{...video(1),live:false});f.groups.push(g);await f.a.sync();assert.deepEqual(members(f),[id(5)]);
  assert.deepEqual(f.payloads[0].videos.map(v=>v.id),[1,2,5].map(id));
});
test('scope >60 is explicit and never truncated; still sends newly added captions',async()=>{
  const f=fixture([group('g',...Array.from({length:60},(_,i)=>i+1))]);enable(f.a);f.groups[0].videos.push(video(61));await f.a.sync();
  assert.equal(f.tj.length,0);assert.deepEqual(members(f),[id(61)]);assert.equal(f.a.view('g').titleStatus,'scope-too-large');assert.equal(f.a.view('g').error,'scope-too-large');
  f.groups[0].videos.shift();await f.a.sync();assert.equal(f.tj.length,1);assert.equal(f.payloads[0].videos.length,60);
});
test('corrupt, unsafe, and oversized state cannot be overwritten or enqueue jobs',async()=>{
  const f=fixture([group('a',1)]);enable(f.a);const valid=f.raw;
  for(const raw of ['', '{', valid.replace('{','{"__proto__":{},'), valid.replace('"id":"a"','"id":"constructor"'),valid.replace('"titleOwned":false','"titleOwned":true'), 'x'.repeat(1500001)]){
    f.raw=raw;assert.equal(f.a.status().enabled,false);assert.ok(f.a.status().errorCount);assert.throws(()=>enable(f.a),/read-only/);await assert.rejects(f.a.sync(),/read-only/);assert.equal(f.raw,raw);
  }assert.equal(f.cj.length+f.tj.length,0);assert.equal({}.polluted,undefined);
});
test('queue success then metadata write failure recovers via existing APIs without new jobs',async()=>{
  const f=fixture();enable(f.a);const baseline=f.raw;f.groups.push(group('g',1,2,3,4));f.failSave=true;
  await assert.rejects(f.a.sync(),/quota/);assert.equal(f.raw,baseline);f.failSave=false;await f.client().sync();assert.equal(f.tj.length,1);assert.equal(f.cj.length,2);
  assert.equal(JSON.parse(f.raw).groups[0].titleOwned,false);assert.equal(f.a.view('g').lastAddedCount,4);
});
test('retryable title error does not discard or re-enqueue successful caption additions',async()=>{
  const f=fixture([group('g',1)]);enable(f.a);const baseline=JSON.parse(f.raw).groups[0].fingerprint;f.groups[0].videos.push(video(2));f.failTitle=true;
  await f.a.sync();assert.equal(f.a.status().pendingContentCount,1);assert.equal(f.a.view('g').error,'title-queue-error');assert.equal(JSON.parse(f.raw).groups[0].fingerprint,baseline);assert.deepEqual(members(f),[id(2)]);assert.ok(!f.raw.includes('SECRET'));
  f.failTitle=false;await f.a.sync();assert.equal(f.a.view('g').error,null);assert.equal(f.a.view('g').lastAddedCount,1);assert.equal(f.tj.length,1);assert.equal(f.cj.length,1);
});
test('partial caption batch failure is retried without duplicating the successful title or batches',async()=>{
  const f=fixture();enable(f.a);f.groups.push(group('g',1,2,3,4,5));f.failContentAt=1;await f.a.sync();assert.equal(f.a.view('g').error,'content-queue-error');assert.equal(f.cj.length,1);
  f.failContentAt=-1;await f.a.sync();assert.deepEqual(members(f),[1,2,3,4,5].map(id));assert.equal(f.payloads.length,1);assert.equal(f.a.view('g').error,null);
});
test('content OFF still runs titles and baselines confirmed long members without changing content history',async()=>{
  const f=fixture([group('g',1,2,3)]);let contentOn=true;const a=f.client(()=>contentOn),g=f.groups[0];enable(a);
  f.cj.push({id:'old-queued',entries:[{videoId:id(1),status:'queued'}]},{id:'old-paused',entries:[{videoId:id(2),status:'paused'}]});
  f.results.push({videoId:id(3),verification:'caption-quotes-checked',summary:'original'});
  const history=JSON.stringify([f.cj,f.results]);g.videos.push(as(4,'unknown'));await a.sync();
  contentOn=false;g.videos[3].durationSeconds=181;g.videos.push(video(5),as(6,'unknown'));await a.sync();
  const [state]=JSON.parse(f.raw).groups;
  assert.deepEqual(state.memberIds,[1,2,3,4,5].map(id));assert.deepEqual(state.pendingFormatIds,[id(6)]);assert.equal(state.attempt,null);
  assert.deepEqual(f.payloads[0].videos.map(v=>v.id),state.memberIds);assert.equal(a.view('g').titleStatus,'queued');
  assert.equal(a.view('g').contentDone,1);assert.equal(a.view('g').contentPending,1);assert.equal(a.view('g').contentPaused,1);
  assert.equal(JSON.stringify([f.cj,f.results]),history);assert.deepEqual(members(f),[]);
  contentOn=true;await a.sync();assert.deepEqual(members(f),[]);assert.equal(f.payloads.length,1);
  g.videos[5].durationSeconds=181;g.videos.push(video(7));await a.sync();assert.deepEqual(members(f),[6,7].map(id));
});

test('content toggle during title stage cannot enqueue OFF-observed or now-disabled captions',async()=>{
  for(const initiallyOn of [true,false]) {
    const f=fixture();let contentOn=initiallyOn;const a=f.client(()=>contentOn);enable(a);f.groups.push(group('g',1));
    f.onTitleEnqueue=()=>{contentOn=!initiallyOn;};await a.sync();assert.deepEqual(members(f),[]);
    assert.deepEqual(JSON.parse(f.raw).groups[0].memberIds,[id(1)]);assert.equal(a.view('g').titleJobId,'t-0');
    f.onTitleEnqueue=null;contentOn=true;await a.sync();assert.deepEqual(members(f),[]);assert.equal(f.payloads.length,1);
  }
});

test('an OFF title error commits the content baseline but retries the title when turned back ON',async()=>{
  const f=fixture();let contentOn=false;const a=f.client(()=>contentOn);enable(a);f.groups.push(group('g',1));f.failTitle=true;
  await a.sync();const [state]=JSON.parse(f.raw).groups;
  assert.deepEqual(state.memberIds,[id(1)]);assert.equal(state.attempt,state.fingerprint);assert.equal(a.view('g').error,'title-queue-error');
  contentOn=true;f.failTitle=false;await a.sync();assert.deepEqual(members(f),[]);assert.equal(f.payloads.length,2);
  assert.equal(a.view('g').titleJobId,'t-0');assert.equal(a.view('g').error,null);assert.equal(JSON.parse(f.raw).groups[0].attempt,null);
});

test('turning OFF during a pending content retry preserves the title and prior queued batch',async()=>{
  const f=fixture();let contentOn=true;const a=f.client(()=>contentOn);enable(a);f.groups.push(group('g',1,2,3,4,5));f.failContentAt=1;
  await a.sync();assert.equal(a.view('g').error,'content-queue-error');const oldJob=JSON.stringify(f.cj[0]);
  contentOn=false;await a.sync();assert.equal(a.view('g').error,null);assert.equal(a.view('g').titleJobId,'t-0');
  assert.equal(a.view('g').contentPending,3);assert.equal(JSON.stringify(f.cj[0]),oldJob);
  contentOn=true;f.failContentAt=-1;await a.sync();assert.deepEqual(members(f),[1,2,3].map(id));assert.equal(f.payloads.length,1);
});

test('content toggle is rechecked before every new batch',async()=>{
  const f=fixture();let contentOn=true;const a=f.client(()=>contentOn);enable(a);f.groups.push(group('g',1,2,3,4,5));
  f.onContentEnqueue=()=>{contentOn=false;};await a.sync();assert.deepEqual(members(f),[1,2,3].map(id));
  assert.equal(a.view('g').contentPending,3);assert.equal(a.view('g').error,null);assert.equal(JSON.parse(f.raw).groups[0].attempt,null);
  contentOn=true;await a.sync();assert.deepEqual(members(f),[1,2,3].map(id));
});

test('supersession cancels exclusively owned queued jobs only',async()=>{
  for(const state of ['queued','processing','completed','cancelled','paused']){
    const f=fixture();enable(f.a);f.groups.push(group('g',1));await f.a.sync();f.tj[0].status=state;f.groups[0].videos.push(video(2));await f.a.sync();assert.deepEqual(f.cancelled,state==='queued'?['t-0']:[]);
  }
});
test('a manual/reused snapshot, even cancelled, paused or completed, is never bypassed or cancelled',async()=>{
  for (const state of ['queued','paused','cancelled','completed']) {
    const f=fixture();enable(f.a);f.tj.push({id:'manual',status:state,key:JSON.stringify([[id(1),'Public title 1','channel1']])});
    f.groups.push(group('g',1));await f.a.sync();assert.equal(f.a.view('g').titleJobId,'manual');assert.equal(f.a.view('g').titleStatus,state);f.groups[0].videos.push(video(2));await f.a.sync();assert.deepEqual(f.cancelled,[]);
  }
});
test('shared snapshot reference protects an owned job; deleting a group does not cancel anything',async()=>{
  const f=fixture();enable(f.a);f.groups.push(group('a',1),group('b',1));await f.a.sync();f.groups[0].videos.push(video(2));await f.a.sync();assert.deepEqual(f.cancelled,[]);
  f.groups=[];await f.a.sync();assert.equal(f.a.view('a'),null);assert.deepEqual(f.cancelled,[]);assert.equal(f.tj.length,2);
});

// Actual v1 shape: no v2-only fields.
function legacy(ids,gid='a') {
  return {id:gid,memberIds:ids.map(id),fingerprint:'0123456789abcdef',attempt:null,lastChangedAt:'2025-01-01T00:00:00.000Z',lastAddedCount:1,
    titleJobId:'old-'+gid,titleOwned:true,titleFingerprint:'0123456789abcdef',titleStatus:'completed',titleError:null,contentError:null};
}
const legacyState=(...groups)=>JSON.stringify({version:1,enabled:true,initialized:true,routineId:'aside-10-minutes',lastSyncedAt:'2025-01-01T00:00:00.000Z',groups});
const as=(i,format,more={})=>({...video(i),format,...more});
test('strict v1 upgrade is atomic and never backfills historical shorts or later-resolved unknowns',async()=>{
  const f=fixture([group('a',1),group('b',4)]);f.groups[0].videos.push(as(2,'short'),as(3,'unknown'));
  f.raw=legacyState(legacy([1,2,3]),legacy([4],'b'));const before=f.raw;
  f.tj.push({id:'old-a',status:'completed'},{id:'old-b',status:'completed'});f.results.push({videoId:id(2),summary:'original result'});
  const history=JSON.stringify([f.tj,f.results]);assert.equal(f.a.view('a').memberCount,1);assert.equal(f.a.view('a').contentDone,0);assert.equal(f.raw,before);
  f.failSave=true;await assert.rejects(f.a.sync(),/quota/);assert.equal(f.raw,before);f.failSave=false;
  await Promise.all([f.a.sync(),f.client().sync()]);assert.equal(JSON.parse(f.raw).version,2);assert.equal(f.a.status().routineId,'aside-10-minutes');
  f.groups[0].videos[2].durationSeconds=181;await f.a.sync();assert.equal(f.a.view('a').memberCount,2);
  assert.equal(f.batches.length+f.payloads.length+f.cancelled.length,0);assert.equal(JSON.stringify([f.tj,f.results]),history);
  f.groups[0].videos.push(as(5,'unknown',{durationSeconds:360,isShort:true}),as(6,'unknown',{durationSeconds:245}));await f.a.sync();
  assert.deepEqual(f.payloads[0].videos.map(v=>v.id),[1,3,6].map(id));assert.deepEqual(members(f),[id(6)]);assert.equal(f.payloads[0].videos.at(-1).durationSeconds,245);
});
test('new shorts never enqueue; new unknown survives reloads and queues once only after confirmation',async()=>{
  const f=fixture([group('a',1)]);enable(f.a);const g=f.groups[0];g.videos.push(as(2,'short',{durationSeconds:800}),as(3,'unknown',{durationSeconds:180}));
  await f.a.sync();g.videos[1].title='Changed short';g.videos[2].title='Changed unknown';await f.client().sync();
  assert.deepEqual(JSON.parse(f.raw).groups[0].pendingFormatIds,[id(3)]);assert.equal(f.batches.length+f.payloads.length,0);
  g.videos[2].durationSeconds=181;await Promise.all([f.client().sync(),f.a.sync()]);assert.deepEqual(members(f),[id(3)]);assert.equal(f.payloads.length,1);
  assert.deepEqual(f.payloads[0].videos.map(v=>v.id),[1,3].map(id));assert.deepEqual(JSON.parse(f.raw).groups[0].pendingFormatIds,[]);
  g.videos[2].durationSeconds=182;g.videos[2].youtubeMetadataCheckedAt='2026-01-01';await f.a.sync();assert.equal(f.payloads.length,1);assert.equal(f.batches.length,1);
});
test('60-long scope ignores Shorts and unconfirmed members even with duplicate conflicting rows',async()=>{
  const f=fixture();enable(f.a);const g=group('s',...Array.from({length:60},(_,i)=>i+1));
  g.videos.push(video(61),as(61,'short'),as(62,'long',{isShorts:true}),video(62),as(63,'unknown'));f.groups.push(g);await f.a.sync();
  assert.equal(f.payloads[0].videos.length,60);assert.equal(members(f).length,60);assert.equal(f.a.view('s').memberCount,60);
});
test('invalid v1 and inconsistent v2 states stay read-only; malformed group input does not migrate',async()=>{
  const f=fixture([group('a',1)]);const good=legacyState(legacy([1]));
  for(const raw of [good.replace('"id":"a"','"extra":true,"id":"a"'),good.replace('"version":1','"version":2'),legacyState(legacy([2,1])),good.replace('"version":1','"version":3')]) {
    f.raw=raw;await assert.rejects(f.a.sync(),/read-only/);assert.throws(()=>enable(f.a),/read-only/);assert.equal(f.raw,raw);
  }
  f.raw=good;f.groups[0].videos.push({id:'bad'});await assert.rejects(f.a.sync());assert.equal(f.raw,good);f.groups[0].videos.pop();await f.a.sync();
  const s=JSON.parse(f.raw);s.groups[0].pendingFormatIds=[id(1)];f.raw=JSON.stringify(s);const bad=f.raw;await assert.rejects(f.a.sync(),/read-only/);
  assert.equal(f.raw,bad);assert.equal(f.batches.length+f.payloads.length,0);
});

const many=(n,from=1)=>Array.from({length:n},(_,i)=>from+i);
const deltaIds=f=>f.deltaPayloads.map(g=>g.videos.map(v=>v.id));
function titleHistory(name,status,rows,resultType='youtube-title-thumbnails') {
  const job={id:name,status,snapshot:{scope:'folder',sourceKind:'youtube-titles',rows}};
  if (status==='completed') Object.assign(job,{completedAt:'2025-01-01T00:00:00.000Z',analysis:{schemaVersion:1,sourceKind:resultType,summary:'DO NOT COPY'},
    report:{method:'aside-title-analysis',videoCount:rows.length}});
  return job;
}
test('incremental: >60 historical videos, covered new IDs, and private/unknown/short exclusions',async()=>{
  const f=fixture([group('big',...many(82))]), a=f.incremental(); enable(a); await a.sync();
  assert.equal(a.view('big').titleStatus,'baseline'); assert.equal(a.status().errorCount,0);
  f.tj.push(titleHistory('paired','completed',[as(90,'long')]),titleHistory('legacy','completed',[as(91,'short'),as(92,undefined)],'youtube-titles'),
    titleHistory('queued','queued',[video(93)]),titleHistory('leased','processing',[video(94)]),titleHistory('held','paused',[video(95)]),
    titleHistory('unverified','completed',[video(96)],'some-other-source'),titleHistory('private','completed',[{...video(97),private:true}]),
    titleHistory('duplicate-private','completed',[video(98),{...video(98),visibility:'private'}]));
  const history=JSON.stringify(f.tj);
  f.groups[0].videos.push(...many(9,90).map(video),as(99,'short',{durationSeconds:777}),as(100,'unknown'),{...video(101),private:true});
  await Promise.all([a.sync(),f.incremental().sync()]);
  assert.deepEqual(deltaIds(f),[[96,97,98].map(id)]);
  assert.equal(JSON.stringify(f.tj.slice(0,8)),history); assert.deepEqual(f.cancelled,[]); assert.deepEqual(f.batches,[]);
  assert.equal(a.status().titleDeltaCount,0); assert.equal(a.view('big').memberCount,91); assert.ok(!f.raw.includes('DO NOT COPY'));
  f.groups[0].videos.find(v=>v.id===id(100)).durationSeconds=181;
  f.groups[0].videos[0].title='Historical title changed'; f.groups[0].videos.reverse();
  await a.sync(); await a.sync(); assert.deepEqual(deltaIds(f).at(-1),[id(100)]); assert.equal(f.deltaPayloads.length,2);
});
test('incremental: v1 migration still baselines and later resolution of historical unknowns does not backfill',async()=>{
  const f=fixture([group('a',1)]), a=f.incremental();
  f.groups[0].videos.push(as(2,'unknown'),as(3,'short')); f.raw=legacyState(legacy([1,2,3]));
  f.tj.push(titleHistory('old-a','completed',[video(1),as(3,'short')],'youtube-titles'));
  const history=JSON.stringify(f.tj); await a.sync(); assert.equal(JSON.parse(f.raw).version,2);
  f.groups[0].videos[1].durationSeconds=181; await a.sync(); assert.equal(JSON.parse(f.raw).version,3);
  assert.deepEqual(deltaIds(f),[]); assert.equal(JSON.stringify(f.tj),history);
  f.groups[0].videos.push(as(4,'unknown'));await a.sync();
  f.groups[0].videos[3].durationSeconds=183;await a.sync(); assert.deepEqual(deltaIds(f),[[id(4)]]);
});
test('incremental: v2 adoption preserves a large baseline, and an OFF legacy retry does not replay a folder',async()=>{
  const f=fixture([group('old',...many(70))]); enable(f.a);
  assert.equal(f.a.view('old').titleStatus,'scope-too-large');
  const a=f.incremental(); await a.sync(); assert.equal(a.view('old').titleStatus,'baseline'); assert.deepEqual(deltaIds(f),[]);
  f.groups[0].videos.push(video(71));await a.sync();assert.deepEqual(deltaIds(f),[[id(71)]]);
  assert.equal(a.view('old').error,null);assert.equal(f.payloads.length,0);
  const retry=fixture([group('old',1,2)]), legacyOff=retry.client(()=>false);enable(legacyOff);
  retry.groups[0].videos.push(video(3)); retry.failTitle=true;await legacyOff.sync();assert.equal(legacyOff.view('old').titleStatus,'retry');
  const adopted=retry.incremental(); await adopted.sync();assert.deepEqual(deltaIds(retry),[]);assert.deepEqual(retry.batches,[]);
  retry.groups[0].videos.push(video(4));await adopted.sync();assert.deepEqual(deltaIds(retry),[[id(4)]]);
});
test('incremental: split 125 first-channel IDs, resume partial failure, and dedupe other groups and reloads',async()=>{
  const f=fixture([group('existing',...many(80,500))]), a=f.incremental();enable(a);
  f.groups[0].videos.push(...many(125).map(video)); f.groups.push(group('other',1,65,125));
  await a.sync(); assert.deepEqual(deltaIds(f),[many(60).map(id)]); assert.equal(a.status().titleDeltaCount,65);
  const first=JSON.stringify(f.tj[0]); f.failDeltaAt=2; await f.incremental().sync();
  assert.equal(a.view('existing').error,'title-queue-error'); assert.equal(a.status().titleDeltaCount,65);
  f.failDeltaAt=0; await Promise.all([a.sync(),f.incremental().sync()]); await a.sync();
  assert.deepEqual(deltaIds(f).map(v=>v.length),[60,60,60,5]);
  assert.deepEqual(f.tj.flatMap(j=>j.snapshot.rows.map(v=>v.id)),many(125).map(id));
  assert.equal(JSON.stringify(f.tj[0]),first); assert.equal(a.status().pendingTitleCount,3);
  assert.equal(a.status().titleDeltaCount,0); assert.equal(a.view('existing').error,null); assert.deepEqual(f.cancelled,[]);
});
test('incremental: staging or acknowledgement quota errors do not lose remaining IDs or reenqueue success',async()=>{
  const f=fixture(), a=f.incremental(); enable(a); f.groups.push(group('new',...many(65)));
  f.failWriteAt=f.writeCount+1; await assert.rejects(a.sync(),/quota/); assert.equal(f.tj.length,0);
  f.failWriteAt=f.writeCount+2; await assert.rejects(a.sync(),/quota/); assert.equal(f.tj.length,1); assert.equal(a.status().titleDeltaCount,65);
  f.failWriteAt=0; await f.incremental().sync();
  assert.deepEqual(deltaIds(f).map(v=>v.length),[60,5]); assert.equal(a.status().titleDeltaCount,0);
  assert.deepEqual(f.tj.flatMap(j=>j.snapshot.rows.map(v=>v.id)),many(65).map(id));
});
test('incremental: missing or non-durable adapters leave explicit retries; legacy enqueue is never used',async()=>{
  const f=fixture(), missing=f.client(()=>false,true,{jobs:f.title.jobs,enqueue:f.title.enqueue}); enable(missing);
  f.groups.push(group('new',1,2));await missing.sync();assert.equal(missing.view('new').error,'title-queue-error');
  assert.equal(missing.status().titleDeltaCount,2); assert.deepEqual(f.payloads,[]); assert.deepEqual(f.cancelled,[]);
  const nonDurable=f.client(()=>false,true,{jobs:f.title.jobs,enqueueIncremental:()=>({id:'not-persisted',status:'queued'})});
  await nonDurable.sync(); assert.equal(nonDurable.view('new').error,'title-queue-error'); assert.equal(nonDurable.status().titleDeltaCount,2);
  await f.incremental().sync();assert.deepEqual(deltaIds(f),[[id(1),id(2)]]);
});
test('incremental: OFF is independent of title errors and does not backfill captions',async()=>{
  let on=true; const f=fixture(), a=f.incremental(()=>on); enable(a);
  f.cj.push({id:'old-paused',entries:[{videoId:id(999),status:'paused'}]});f.failDeltaAt=1;
  f.groups.push(group('new',1,2,3,4)); f.onTitleEnqueue=()=>{on=false;};await a.sync();
  assert.equal(a.status().titleDeltaCount,4); assert.deepEqual(f.batches,[]);
  on=true;f.onTitleEnqueue=null;await a.sync();assert.deepEqual(deltaIds(f).at(-1),[1,2,3,4].map(id));
  assert.deepEqual(f.batches,[]);assert.equal(f.cj[0].entries[0].status,'paused');
  f.groups[0].videos.push(video(5));await a.sync();assert.deepEqual(members(f),[id(5)]);
});
