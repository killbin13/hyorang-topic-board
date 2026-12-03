import test from 'node:test';
import assert from 'node:assert/strict';
import auto from './group-ai-auto.js';

const id = i => String(i).padStart(11,'0');
const video = i => ({id:id(i),title:'Public title '+i,channelId:'channel1',views:i});
const group = (gid,...members) => ({id:gid,name:'SECRET FOLDER',videos:members.map(video)});
const enable = a => a.configure({enabled:true,routineId:'aside-10-minutes'});
function fixture(groups=[]) {
  const f={groups,raw:null,tj:[],cj:[],results:[],payloads:[],batches:[],cancelled:[]};
  const storage={getItem:k=>{assert.equal(k,auto.KEY);return f.raw;},setItem:(k,v)=>{if(f.failSave)throw Error('quota');f.raw=v;}};
  const title={jobs:()=>f.tj,enqueue:g=>{
    f.payloads.push(g);if(f.failTitle)throw Error('SECRET TITLE ERROR');
    const key=JSON.stringify(g.videos.map(v=>[v.id,v.title,v.channelId]));
    let j=f.tj.find(x=>x.key===key);if(!j){j={id:'t-'+f.tj.length,status:'queued',key};f.tj.push(j);}return j;
  },cancel:jid=>{f.cancelled.push(jid);f.tj.find(j=>j.id===jid).status='cancelled';}};
  const content={list:()=>f.results,jobs:()=>f.cj,enqueue:ids=>{
    if(f.failContentAt===f.batches.length)throw Error('SECRET CONTENT ERROR');
    assert.ok(ids.length && ids.length<=3);f.batches.push([...ids]);const j={id:'c-'+f.cj.length,status:'queued',entries:ids.map(videoId=>({videoId,status:'queued'}))};f.cj.push(j);return j;
  }};
  let serial=Promise.resolve(),tick=0;const withLock=fn=>{const x=serial.then(fn);serial=x.catch(()=>{});return x;};
  f.client=()=>auto.create({storage,title,content,getGroups:()=>f.groups,now:()=>1700000000000+(++tick)*1000,withLock});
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
  Object.assign(g.videos[2],{privacyStatus:'private'});Object.assign(g.videos[3],{visibility:'private'});f.groups.push(g);await f.a.sync();assert.deepEqual(members(f),[id(5)]);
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
