import test from 'node:test';
import assert from 'node:assert/strict';
import api from './research-browser.js';

// Only synthetic public records. No DOM, network, storage, API key or live repository needed.
const {collect,filter,render,defaults,issueLink,create}=api;
const now='2026-03-31T12:00:00.000Z', uc='UC'+'z'.repeat(22), otherUc='UC'+'y'.repeat(22), a='A'.repeat(11), b='B'.repeat(11), c='C'.repeat(11), d='D'.repeat(11);
const row=(id,more={})=>({id,title:'새 영상',channelId:'board-id',publishedAt:'2026-03-01',...more});
const context=()=>({now,channels:[{id:'board-id',name:'별 여행',youtubeChannelId:uc}],videos:[row(a,{title:'<img> 눈 여행',format:'long',rssViewCount:400,youtubeViewCountAtCheck:20,researchMultiplier:4,researchBaselineViewCount:100,researchSampleSize:10,researchScoreAsOf:now,rssCheckedAt:now,providerMultiplier:2}),row(b,{title:'사과',durationSeconds:10,publishedAt:null,views:'1.2만',providerMultiplier:7})],catalogVideos:[row(a,{title:'SHADOW',rssViewCount:5}),row(c,{title:'눈 여행 함께',channelName:'꽃',channelId:'other',youtubeChannelId:otherUc,format:'short',views:0,publishedAt:'2026-02-28T12:00:00Z'}),row(d,{title:'기타',channelId:'bad',youtubeChannelId:'UCbad',views:Infinity,publishedAt:'invalid'})]});
function deepFreeze(v) {if(v && typeof v==='object' && !Object.isFrozen(v)){Object.freeze(v);for(const x of Object.values(v)) deepFreeze(x);}return v;}
const ids=rows=>rows.map(v=>v.id);
const query=(s,ctx=context())=>filter(collect(ctx),{...defaults('search'),source:'all',...s},ctx.now);
const markup=(ctx=context(),state={})=>render('search',{...defaults('search'),source:'all',...state},ctx);
function harness(ctx=context(),callbacks={}) {
  const events={}; const root={innerHTML:'',addEventListener:(k,h)=>{events[k]=h;},removeEventListener:(k,h)=>{if(events[k]===h)delete events[k];},contains:n=>!!n};
  const app=create({root,getContext:()=>ctx,...callbacks});
  const submit=(kind,elements)=>events.submit({target:{dataset:{rbForm:kind},elements},preventDefault(){}});
  const apply=fields=>submit('filter',Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,{value:String(v)}])));
  const click=(action,id)=>events.click({target:{closest:()=>({dataset:{rbAct:action,id}})}});
  return {app,root,events,submit,apply,click};
}

test('public union is immutable; exact board row wins and URLs are canonical',()=>{
  const ctx=context();ctx.videos[0].thumbnail='https://evil.test/pixel';ctx.videos[0].youtubeUrl='javascript:bad';ctx.catalogVideos.push(row('bad/id'),row('123456789012'));Object.defineProperty(ctx,'selectedFolder',{get(){throw Error('private folder read');}});deepFreeze(ctx);
  const rows=collect(ctx);assert.deepEqual(ids(rows),[a,b,c,d]);assert.equal(rows[0].views,400);assert.equal(rows[0].youtubeUrl,'https://www.youtube.com/watch?v='+a);assert.equal(rows[0].thumbnail,'https://i.ytimg.com/vi/'+a+'/hqdefault.jpg');assert.equal(rows[0].channelName,'별 여행');assert.equal(rows[0].channelUrl,'https://www.youtube.com/channel/'+uc);assert.equal(rows[3].channelUrl,null);
  for(const s of ['evil.test','javascript:bad','SHADOW','<img> 눈','bad/id']) assert.doesNotMatch(markup(ctx),new RegExp(s));assert.match(markup(ctx),/&lt;img&gt; 눈 여행/);
});
test('defaults, numeric bounds, modes, unknown values, literal AND and phrases',()=>{
  assert.deepEqual(ids(query(defaults('outlier'))),[a]);assert.deepEqual(ids(query({source:'discovered',format:'short'})),[c]);assert.deepEqual(ids(query({minViews:0,maxViews:0})),[c]);assert.deepEqual(ids(query({minViews:0})),[a,c]);assert.deepEqual(ids(query({query:'"눈 여행" 별'})),[a]);assert.deepEqual(ids(query({query:'여행 "눈 여행"'})),[a,c]);assert.deepEqual(ids(query({format:'unknown',sort:'title'})),[d,b]);assert.deepEqual(ids(query({scoreMode:'provider',minScore:3})),[b]);assert.equal(query({channel:uc}).length,2);
  const shortSample=context();shortSample.videos[0].researchSampleSize=4;assert.equal(query(defaults('outlier'),shortSample).length,0);
});
test('month-end windows use UTC, exclude unknown/future dates and do not invent today',()=>{
  const ctx=context();ctx.videos[0].publishedAt='2026-02-28T11:59:59Z';ctx.videos[1].publishedAt='2026-04-01';assert.deepEqual(ids(query({months:1},ctx)),[c]);ctx.now=null;assert.equal(query({months:1},ctx).length,0);assert.equal(query({months:0},ctx).length,4);
});
test('sort unknown numbers/dates last and retain ties deterministically',()=>{
  assert.deepEqual(ids(query({sort:'views'})).slice(0,2),[a,c]);assert.deepEqual(ids(query({sort:'score',scoreMode:'provider'})).slice(0,2),[b,a]);assert.deepEqual(ids(query({sort:'latest'})).slice(0,2),[a,c]);assert.match(markup(context(),{group:'format'}),/class="rb-group">쇼츠/);
});
test('switching views retains independent applied filters, score mode, pagination and local drafts',async()=>{
  const ctx=context();ctx.scoreMode='provider';const h=harness(ctx);h.app.open('outlier');await h.apply({query:'별',minScore:1,months:1,sort:'views',scoreMode:'provider'});h.app.open('search');assert.equal(h.app.getState().search.query,'');assert.equal(h.app.getState().search.months,0);await h.apply({query:'사과',scoreMode:'research'});await h.click('more');ctx.scoreMode='research';h.app.refresh();h.app.open('outlier');assert.equal(h.app.getState().outlier.query,'별');assert.equal(h.app.getState().outlier.scoreMode,'provider');assert.equal(h.app.getState().outlier.limit,24);h.app.open('search');assert.equal(h.app.getState().search.limit,48);assert.equal(h.app.getState().search.query,'사과');h.app.getState().search.limit=999;assert.equal(h.app.getState().search.limit,48);
  const n={name:'query',value:'아직 적용 안 함',form:{dataset:{rbForm:'filter'}}};const before=h.root.innerHTML;h.events.input({target:n});assert.equal(h.root.innerHTML,before);h.app.open('outlier');h.app.open('search');assert.match(h.root.innerHTML,/아직 적용 안 함/);assert.equal(h.app.getState().search.query,'사과');await h.apply({minViews:10,maxViews:0});assert.match(h.root.innerHTML,/최대 조회수가 최소 조회수보다 작습니다/);h.app.destroy();assert.equal(h.root.innerHTML,'');assert.equal(Object.keys(h.events).length,0);
});
test('actual pagination reveals only the remaining canonical unique cards',async()=>{
  const ctx={now,catalogVideos:Array.from({length:27},(_,i)=>row(String(i).padStart(11,'0')))};const h=harness(ctx);h.app.open('search');const total=()=>[...h.root.innerHTML.matchAll(/<article class="rb-card">/g)].length;assert.equal(total(),24);assert.match(h.root.innerHTML,/다음 3개 보기/);await h.click('more');assert.equal(total(),27);assert.doesNotMatch(h.root.innerHTML,/data-rb-act="more"/);await h.apply({query:'not found'});assert.match(h.root.innerHTML,/일치하는 영상이 없습니다/);
});
test('public submission is explicit and independent from local form; consent expires on edits',async()=>{
  const calls=[];const ctx=context();const h=harness(ctx,{onSearch:async q=>{calls.push(q);},onCheckSearch:()=>{calls.push('checked');}});h.app.open('search');await h.apply({query:'보관된 목록'});const elements={publicQuery:{name:'publicQuery',value:'  새로운 주제  '},publicConsent:{name:'publicConsent',checked:false}};const form={elements,dataset:{rbForm:'discover'}};for(const n of Object.values(elements)) n.form=form;h.events.input({target:elements.publicQuery});await h.submit('discover',elements);assert.deepEqual(calls,[]);elements.publicConsent.checked=true;h.events.change({target:elements.publicConsent});elements.publicQuery.value='다른 주제';h.events.input({target:elements.publicQuery});assert.equal(elements.publicConsent.checked,false);await h.submit('discover',elements);assert.deepEqual(calls,[]);elements.publicConsent.checked=true;h.events.change({target:elements.publicConsent});await h.submit('discover',elements);assert.deepEqual(calls,['다른 주제']);assert.equal(elements.publicConsent.checked,false);assert.equal(h.app.getState().search.query,'보관된 목록');await h.click('check');assert.deepEqual(calls,['다른 주제','checked']);
});
test('issue navigation is restricted to the trusted fixed endpoint and separate from pending/error/success',()=>{
  const base='https://github.com/killbin13/hyorang-topic-board/issues/new?title=x&body=y';assert.equal(issueLink(base),base);for(const u of [base.replace('.com','.com.example.test'),base.replace('https:', 'http:'),base.replace('/issues/new','/issues/1'),base.replace('github.com','bad:pw@github.com'),base+'&labels=urgent','javascript:alert(1)']) assert.equal(issueLink(u),null);
  const view=s=>markup({...context(),searchState:{query:'<secret>',...s}});assert.match(view({status:'needs-submit',issueUrl:base}),/GitHub 이슈 작성 열기/);assert.match(view({status:'needs-submit',issueUrl:base}),/target="_blank" rel="noopener noreferrer"/);assert.match(view({status:'needs-submit',issueUrl:'https://evil.test'}),/안전한 이슈 작성 링크/);assert.match(view({status:'pending'}),/처리 대기/);assert.match(view({status:'error',error:'<oops>'}),/&lt;oops&gt;/);assert.match(view({status:'success',videoIds:[]}),/검색이 완료되었지만/);assert.match(view({status:'success',videoIds:[a,a,'bad','E'.repeat(11)]}),/요청 결과 2개 · 현재 목록에서 확인 1개/);assert.match(view({status:'pending'}),/&lt;secret&gt;/);
});
test('action guards recheck registration, valid UC, saved state and never leak private fields',async()=>{
  const ctx=context();ctx.catalogVideos[1].notes='not public';ctx.isSaved=id=>id===b;const calls=[];const h=harness(ctx,{onSave:id=>calls.push(['save',id]),onAnalyze:id=>calls.push(['analyze',id]),onAddChannel:v=>calls.push(['add',v])});h.app.open('search');for(const [act,id] of [['save',c],['save',b],['analyze',c],['add',a],['add',d],['save','not-real'],['save',a],['analyze',a],['add',c]]) await h.click(act,id);assert.deepEqual(calls.slice(0,2),[['save',a],['analyze',a]]);assert.equal(calls.length,3);assert.equal(calls[2][1].youtubeChannelId,otherUc);assert.equal(calls[2][1].channelUrl,'https://www.youtube.com/channel/'+otherUc);assert.equal(calls[2][1].notes,undefined);assert.doesNotMatch(h.root.innerHTML,/not public/);
});
test('uploader callbacks are not invoked on open/render/refresh and failures are escaped',async()=>{
  let calls=0;const fail=async()=>{calls++;throw Error('<operation failed>');};const h=harness(context(),{onSave:fail,onAnalyze:fail,onSearch:fail,onAddChannel:fail,onCheckSearch:fail});h.app.open('outlier');h.app.open('search');h.app.refresh();assert.equal(calls,0);await h.click('save',a);assert.equal(calls,1);assert.match(h.root.innerHTML,/&lt;operation failed&gt;/);
});

test('catalog outages are visible, escaped, and do not hide independent board results',()=>{
  const ctx=context();ctx.catalogError='<public read failed>';for(const view of ['outlier','search']) {const text=render(view,defaults(view),ctx);assert.match(text,/공개 검색 목록 안내: &lt;public read failed&gt;/);assert.match(text,new RegExp('watch\\?v='+a));}
});

test('explicit catalog-backed host enables manual calls without registering channels; gate is checked at click time',async()=>{
  const ctx=context(),called=[];const h=harness(ctx,{onSave:id=>called.push(['save',id]),onAnalyze:id=>called.push(['analyze',id]),onAddChannel:v=>called.push(['add',v.id])});
  ctx.allowDiscoveredActions=true;h.app.open('search');assert.match(h.root.innerHTML,new RegExp('data-rb-act="save" data-id="'+c+'"'));assert.match(h.root.innerHTML,new RegExp('data-rb-act="add" data-id="'+c+'"'));assert.doesNotMatch(h.root.innerHTML,new RegExp('data-rb-act="save" data-id="'+d+'"'));await h.click('save',c);await h.click('analyze',c);await h.click('analyze',d);ctx.allowDiscoveredActions='true';await h.click('save',c);assert.deepEqual(called,[['save',c],['analyze',c]]);
});

// Registered-only regression: empty discovery must never masquerade as global research.
test('both views default to independent discovery and own RSS scores, not dashboard provider mode',()=>{for(const v of ['search','outlier']){assert.equal(defaults(v,'provider').source,'discovered');assert.equal(defaults(v,'provider').scoreMode,'research');const ctx={now,channels:context().channels,videos:context().videos,catalogVideos:[]};const html=render(v,defaults(v,'provider'),ctx);assert.match(html,/내 등록 채널로 대신 채우지 않습니다/);assert.doesNotMatch(html,/<article class="rb-card">/);}});
test('overlapping records retain both source memberships without duplicating cards',()=>{const rows=collect(context()),first=rows.find(v=>v.id===a);assert.equal(first.collected,true);assert.equal(first.discovered,true);assert.equal(first.title,'<img> 눈 여행');assert.deepEqual(ids(filter(rows,{...defaults('search'),source:'discovered'},now)).sort(),[a,c,d].sort());assert.equal(rows.filter(v=>v.id===a).length,1);});
test('default discovery includes unrelated creators without registering or mutating the board',()=>{const ctx=deepFreeze(context()),before=JSON.stringify(ctx),rows=collect(ctx),results=filter(rows,defaults('search','provider'),now);assert.ok(results.some(v=>v.youtubeChannelId===otherUc&&!v.registered));assert.ok(!results.some(v=>v.id===b));assert.equal(JSON.stringify(ctx),before);assert.match(render('search',defaults('search'),ctx),/미등록 1채널/);});
