import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,readdir,rm} from 'node:fs/promises';
import path from 'node:path';import {tmpdir} from 'node:os';
import {TOPICS,collectResearchFeed,refreshResearchFeed} from './research-feed.mjs';
import {parseSearchPage} from './research.mjs';import Request from './research-request.js';
const now='2026-01-01T01:02:03.000Z',uc=n=>'UC'+String(n).padStart(22,'0'),id=n=>String(n).padStart(11,'0');
const hit=(n,c)=>({videoRenderer:{videoId:id(n),title:{simpleText:'Public search '+n},ownerText:{runs:[{text:'Discovered creator',navigationEndpoint:{browseEndpoint:{browseId:uc(c)}}}]},viewCountText:{simpleText:'1.2만 회'},lengthText:{simpleText:'1:02'}}});
const page=items=>'<script>var ytInitialData = '+JSON.stringify({contents:{twoColumnSearchResultsRenderer:{primaryContents:{sectionListRenderer:{contents:[{itemSectionRenderer:{contents:items}}]}}}}})+';</script>';
const empty=page([{messageRenderer:{text:{simpleText:'No results found.'}}}]);
const xml=(ch,ids,counts)=>'<feed><yt:channelId>'+uc(ch)+'</yt:channelId><author><name>RSS creator</name><uri>https://www.youtube.com/channel/'+uc(ch)+'</uri></author>'+ids.map((n,i)=>'<entry><yt:videoId>'+id(n)+'</yt:videoId><yt:channelId>'+uc(ch)+'</yt:channelId><title>Public upload '+n+'</title><published>'+now+'</published><media:statistics views="'+counts[i]+'"/></entry>').join('')+'</feed>';
const response=(s,type)=>new Response(s,{headers:{'content-type':type}});
function fixture(search,feed){const urls=[];return {urls,fetcher:async(raw,opt)=>{
  const u=new URL(raw);urls.push(u);assert.equal(u.origin,'https://www.youtube.com');assert.equal(opt.credentials,'omit');assert.equal(opt.redirect,'manual');assert.deepEqual(Object.keys(opt.headers).sort(),['Accept','User-Agent']);
  if(u.pathname==='/results'){const i=TOPICS.indexOf(u.searchParams.get('search_query'));assert.ok(i>=0);assert.equal(u.searchParams.get('gl'),'KR');return response(search(i),'text/html');}
  assert.equal(u.pathname,'/feeds/videos.xml');return response(feed(Number(u.searchParams.get('channel_id').slice(2))),'application/atom+xml');
}};}
const dirFor=async t=>{const dir=await mkdtemp(path.join(tmpdir(),'public-discovery-'));t.after(()=>rm(dir,{recursive:true,force:true}));return dir;};
test('topic search discovers other uploads: direct hit, measured hit, RSS-only, and history remain distinguishable',async t=>{
  const dir=await dirFor(t),old=parseSearchPage(page([hit(500,90)]))[0];
  await writeFile(path.join(dir,'research-data.json'),JSON.stringify({version:1,updatedAt:null,videos:[old]}));
  // A directory cannot be parsed as a channel registry. The run has no dependency on it.
  await mkdir(path.join(dir,'board-data.json'));
  const counts=[12347,30,20,0,40],f=fixture(()=>page([hit(1,7),hit(99,8)]),c=>c===7?xml(7,[1,2,3,4,5],counts):xml(9,[99],[9]));
  const manifest=await refreshResearchFeed({dir,now,...f});
  const read=async n=>JSON.parse(await readFile(path.join(dir,n),'utf8'));
  assert.deepEqual(await read('research-feed.json'),manifest);
  const catalog=Request.catalog(await read('research-data.json')),rows=new Map(catalog.videos.map(v=>[v.id,v]));
  assert.deepEqual((await readdir(dir)).sort(),['board-data.json','research-data.json','research-feed.json']);
  assert.equal(rows.size,7);assert.equal(manifest.status,'partial');assert.equal(manifest.freshVideoCount,6);assert.equal(manifest.retainedVideoCount,1);
  assert.deepEqual(manifest.searchVideoIds,[id(1),id(99)]);assert.deepEqual(manifest.rssVideoIds,[1,2,3,4,5].map(id));
  assert.deepEqual(manifest.feeds.map(s=>[s.youtubeChannelId,s.status]),[[uc(7),'ok'],[uc(8),'error']]);assert.deepEqual(manifest.topics.map(s=>s.topic),TOPICS);
  const a=rows.get(id(1)),b=rows.get(id(2)),c=rows.get(id(99));assert.equal(a.views,12347);assert.equal(a.viewsText,'1.2만 회');assert.equal(a.researchBaselineViewCount,30);assert.equal(a.researchMultiplier,411.5667);assert.equal(a.researchSampleSize,5);assert.equal(a.researchScoreAsOf,now);
  assert.equal(b.views,30);assert.equal(b.researchMultiplier,1);assert.equal(b.viewsText,null);assert.equal(b.durationSeconds,null);assert.equal(rows.get(id(4)).researchMultiplier,0);
  assert.equal(c.views,null);assert.equal(c.researchMultiplier,null);assert.equal(c.publishedAt,null);assert.equal(c.viewsText,'1.2만 회');assert.deepEqual(rows.get(old.id),old);
  assert.equal(f.urls.length,TOPICS.length+2);assert.ok(f.urls.every(u=>u.searchParams.get('channel_id')!==uc(90))); // old catalog never seeds discovery
});
test('fixed topic/creator/page/sample/catalog budgets and room for issue history',async()=>{
  const old=parseSearchPage(page([hit(7000,999)]))[0],existing={version:1,updatedAt:null,videos:Array.from({length:500},(_,i)=>({...old,id:id(7000+i)}))};
  const f=fixture(i=>page(Array.from({length:24},(_,j)=>hit(i*30+j,i*30+j))),c=>xml(c,Array.from({length:17},(_,j)=>10000+c*20+j),Array.from({length:17},(_,j)=>j)));
  const {manifest:m,catalog}=await collectResearchFeed({now,...f,existing});assert.equal(f.urls.length,8+24);assert.equal(m.status,'ok');assert.equal(m.feeds.length,24);assert.ok(m.feeds.every(s=>s.count===15));assert.ok(m.topics.every(s=>s.count===20));
  assert.deepEqual(m.feeds.slice(0,8).map(s=>s.youtubeChannelId),TOPICS.map((_,i)=>uc(i*30)));assert.equal(m.rssVideoIds.length,360);
  assert.equal(catalog.videos.length,460);assert.equal(m.freshVideoCount,400);assert.equal(m.retainedVideoCount,60);assert.equal(catalog.videos.at(-1).id,id(7499));
  assert.equal(new Set([...m.searchVideoIds,...m.rssVideoIds]).size,m.freshVideoCount);assert.deepEqual(Request.catalog(catalog),catalog);
});
test('source outages/empty topics produce partial diagnostics, not fabricated metrics or copied errors',async()=>{
  const f=fixture(i=>{if(i===0)throw Error('never publish raw error details');return i===1?page([hit(1,3)]):empty;},()=>{throw Error('RSS down');});
  const {manifest:m,catalog}=await collectResearchFeed({now,...f});assert.equal(m.status,'partial');assert.deepEqual(m.topics.map(s=>s.status),['error','ok',...Array(6).fill('empty')]);assert.equal(m.feeds[0].status,'error');assert.ok(!JSON.stringify(m).includes('never publish'));assert.deepEqual(m.rssVideoIds,[]);assert.equal(catalog.videos[0].views,null);
});
test('all-blocked or all-empty fresh discovery preserves both previously published files byte-for-byte',async t=>{
  const dir=await dirFor(t),old={version:1,updatedAt:null,videos:parseSearchPage(page([hit(8,42)]))},a=JSON.stringify(old),b='previous public manifest';
  await writeFile(path.join(dir,'research-data.json'),a);await writeFile(path.join(dir,'research-feed.json'),b);
  for(const html of [empty,'upstream unavailable']){
    const f=fixture(()=>html,()=>{throw Error('unexpected RSS');});await assert.rejects(refreshResearchFeed({dir,now,...f}),/No fresh public search/);assert.equal(f.urls.length,8);
    assert.equal(await readFile(path.join(dir,'research-data.json'),'utf8'),a);assert.equal(await readFile(path.join(dir,'research-feed.json'),'utf8'),b);
  }
  assert.deepEqual((await readdir(dir)).sort(),['research-data.json','research-feed.json']);
});
test('conflicting owner identity cannot enter the public catalog',async()=>{
  const f=fixture(i=>page([hit(1,i+1)]),()=>{throw Error('unexpected RSS');});await assert.rejects(collectResearchFeed({now,...f}),/Conflicting public video identity/);assert.equal(f.urls.length,8);
});
