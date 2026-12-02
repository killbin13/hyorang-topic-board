import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import {EventEmitter} from 'node:events';
import {mkdtemp, writeFile, readFile, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {makePublicTransport,parseRef,parseIssue,parseChannelPage,parseRSSIdentity,resolveChannel,searchChannels,registerChannels,finalizeResult,runRegistration,notifyIssue} from './register.mjs';

const owner='killbin13',repo=owner+'/hyorang-topic-board',yt='https://www.youtube.com', a='UC'+'a'.repeat(22), b='UC'+'B'.repeat(22), rid='0f'.repeat(16);
const now='2026-01-01T09:00:00.000Z', later='2026-01-01T09:05:00.000Z';
const env={GITHUB_REPOSITORY:repo,GITHUB_EVENT_NAME:'issues',GITHUB_RUN_ID:'42'};
const req={schemaVersion:1,requestId:rid,action:'register',channels:['@공개']};
const event=(obj=req)=>({action:'opened',repository:{full_name:repo,owner:{login:owner}},sender:{login:owner},issue:{number:18,user:{login:owner},body:'HYORANG_CHANNEL_REQUEST_V1\n```json\n'+JSON.stringify(obj)+'\n```'}});
const feed=id=>yt+'/feeds/videos.xml?channel_id='+id;
const script=x=>'<script nonce="test">var ytInitialData = '+JSON.stringify(x)+';</script>';
const html=(id=b,name='공개 채널')=>'<html><head><link rel="canonical" href="'+yt+'/channel/'+id+'"><meta property="og:title" content="'+name+'"></head><body>'+script({metadata:{channelMetadataRenderer:{title:name,externalId:id,vanityChannelUrl:yt+'/@공개',avatar:{thumbnails:[{url:'https://yt3.ggpht.com/picture'}]}}}})+'</body></html>';
const xml=id=>'<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015"><yt:channelId>'+id.slice(2)+'</yt:channelId><title>Feed</title><author><name>Public &amp; Verified</name><uri>'+yt+'/channel/'+id+'</uri></author></feed>';
const response=(s,type='text/html')=>new Response(s,{headers:{'Content-Type':type}});
const base=()=>({channels:[{id:'gsaegi',name:'Original',youtubeChannelId:a,handle:'@original',rssUrl:feed(a),avatar:'https://yt3.ggpht.com/original',subscribersDisplay:'snapshot'}],folders:[{id:'vlog',name:'기존',channelIds:['gsaegi']}],
  videos:[{id:'V1234567890',youtubeUrl:yt+'/watch?v=V1234567890',channelId:'gsaegi',title:'Original',format:'long',providerMultiplier:11.2,youtubeMetadataCheckedAt:'2025-01-01T00:00:00Z'}],taxonomy:{custom:true},source:{description:'existing'}});
const result=c=>({requestId:rid,requestedAt:now,status:'collecting',completedAt:null,channels:c});
const denied=()=>assert.fail('Unexpected network access');
async function workspace(t){const dir=await mkdtemp(path.join(tmpdir(),'hyorang-req-')); t.after(()=>rm(dir,{recursive:true,force:true})); await writeFile(path.join(dir,'board-data.json'),JSON.stringify(base()));return dir;}

test('reference allowlist keeps Unicode and case-sensitive UC IDs; rejects normalized URL traps',()=>{
  for(const s of [a,yt+'/channel/'+a,'https://youtube.com/channel/'+a+'/']) assert.equal(parseRef(s),a);
  for(const s of ['@공개',yt+'/@%EA%B3%B5%EA%B0%9C']) assert.equal(parseRef(s),'@공개');
  assert.equal(parseRef(yt+'/@_daily.Hyorang'),'@_daily.Hyorang');
  assert.equal(parseRef('https://m.youtube.com/@daily.Hyorang'),'@daily.Hyorang');assert.equal(parseRef('https://m.youtube.com/channel/'+b),b);
  assert.throws(()=>parseRef('https://m.youtube.com.evil.invalid/@daily.Hyorang'));
  for(const s of [null,{},'',' UC','https://www.youtube.com:443/@a','https://a@youtube.com/@b','http://youtube.com/@b','https://youtube.com.evil.test/@b','https://youtu.be/x',yt+'/@a?x=1',yt+'/@a#x',yt+'/@a%2fsecret',yt+'/@%40bad',yt+'/@x%00',yt+'/x/../@ok',yt+'/channel/'+b+'/videos','\\\\evil.test','@a\u202e','@%aa','@a/b','@a\n','UC'+'A'.repeat(23)]) assert.throws(()=>parseRef(s));
});
test('request envelope authenticates original issue author, sender, repository, event and opened action',()=>{
  const valid=parseIssue(event(),env);assert.equal(valid.issueUrl,'https://github.com/'+repo+'/issues/18');
  for(const mutate of [e=>e.issue.user.login='outsider',e=>e.sender.login='outsider',e=>e.repository.owner.login='outsider',e=>e.repository.full_name='fork/repo',e=>e.action='edited',e=>e.issue.pull_request={},e=>e.issue.number='18']){const e=event();mutate(e);assert.throws(()=>parseIssue(e,env),/Unauthorized/);}
  for(const override of [{GITHUB_RUN_ID:'../x'},{GITHUB_REPOSITORY:'x'},{GITHUB_EVENT_NAME:'workflow_dispatch'}])assert.throws(()=>parseIssue(event(),{...env,...override}));
  const e=event();e.issue.body=e.issue.body.replaceAll('\n','\r\n');assert.deepEqual(parseIssue(e,env).channels,['@공개']);
});
test('rejects private fields, wrong version/type, extra text, oversize or malformed requests',()=>{
  for(const override of [{notes:'private'},{requestId:'../'+rid},{schemaVersion:'1'},{action:'any'},{channels:[]},{channels:Array(6).fill('@a')},{channels:[{}]},{action:'search',query:'text'}])assert.throws(()=>parseIssue(event({...req,...override}),env));
  for(const s of ['', ' ','x'.repeat(81),'one\nline','<name>'])assert.throws(()=>parseIssue(event({schemaVersion:1,requestId:rid,action:'search',query:s}),env));
  for(const changed of ['prefix\n'+event().issue.body,event().issue.body+'\nnotes',event().issue.body.replace('```json','```js')]){const e=event();e.issue.body=changed;assert.throws(()=>parseIssue(e,env));}
});
test('uses only channel-page metadata with consistent canonical identity; no inferred subscriber count',()=>{
  const c=parseChannelPage(html(),'@공개');assert.equal(c.youtubeChannelId,b);assert.equal(c.handle,'@공개');assert.equal(c.name,'공개 채널');assert.equal(c.rssUrl,feed(b));assert.equal(c.avatar,'https://yt3.ggpht.com/picture');assert.equal(c.subscribersDisplay,null);assert.equal(c.videoCount,undefined);
  const head='<head><meta content="'+b+'" itemprop="channelId"><meta property="og:title" content="A &amp; B"><meta property="og:image" content="https://evil.invalid/track"></head>';
  assert.throws(()=>parseChannelPage(head,'@공개'),/No verified official channel handle/);
  assert.deepEqual([parseChannelPage(head,b).name,parseChannelPage(head,b).avatar,parseChannelPage(head,b).handle],['A & B','','']);
  for(const bad of ['<head><meta property="og:title" content="No ID"></head>',script({related:{externalId:b,title:'Wrong'}}),'<body><link rel="canonical" href="'+yt+'/channel/'+b+'"></body>'])assert.throws(()=>parseChannelPage(bad,'@공개'),/verified/);
  assert.throws(()=>parseChannelPage(html(),a),/Conflicting/);assert.throws(()=>parseChannelPage(html(),'@other'),/Conflicting/);
});
test('legacy HTTP vanity and owner metadata can verify an HTTPS request, but are never fetched',async()=>{
  const h='@sample.Diary',metadata=url=>script({metadata:{channelMetadataRenderer:{externalId:b,title:'Public diary',channelUrl:yt+'/channel/'+b,vanityChannelUrl:url,ownerUrls:[url]}}});
  const legacy='http://www.youtube.com/'+h,calls=[];
  const c=await resolveChannel(h,url=>{calls.push(url);return response(metadata(legacy));});assert.equal(c.handle,h);assert.equal(c.youtubeChannelId,b);assert.deepEqual(calls,[yt+'/'+h]);
  assert.throws(()=>parseRef(legacy));assert.throws(()=>parseChannelPage(metadata(legacy),'@other'),/Conflicting/);assert.throws(()=>parseChannelPage(metadata(legacy),a),/Conflicting/);
  for(const url of ['http://user@youtube.com/'+h,'http://youtube.com:80/'+h,'http://youtube.com.evil.test/'+h,'http://evil.test/'+h,legacy+'?x=y',legacy+'#frag',legacy+'/../'+h,'http://youtube.com/x/../'+h,legacy+'%2F..','http://youtube.com/'+h+'\\\\evil'])assert.throws(()=>parseChannelPage(metadata(url),h),/No verified official channel handle/);
  let n=0;await assert.rejects(resolveChannel(h,()=>{n++;return new Response(null,{status:301,headers:{location:legacy}});}),/unsupported redirect/);assert.equal(n,1);
});
test('canonical fallback verifies feed header and author; rejects foreign, missing, entry-only and DTD data',()=>{
  assert.equal(parseRSSIdentity(xml(b),b).name,'Public & Verified');
  for(const bad of [xml(a),xml(b).replace('/channel/'+b,'/channel/'+a),xml(b).replace('<yt:channelId>','<entry><yt:channelId>'),xml(b).replace('<author>','<!--<author>').replace('</author>','</author>-->'),xml(b).replace('<feed ','<!DOCTYPE feed><feed '),'<feed></feed>'])assert.throws(()=>parseRSSIdentity(bad,b));
});
test('public transport is bounded, redirect-controlled and does not forward credentials',async()=>{
  const calls=[];const c=await resolveChannel(b,async(url,opts)=>{calls.push(url);assert.equal(opts.redirect,'manual');assert.equal(opts.credentials,'omit');assert.ok(opts.signal);assert.equal(opts.headers.Authorization,undefined);return url===feed(b)?response(xml(b),'application/atom+xml'):response('<html>Unavailable</html>');});
  assert.deepEqual(calls,[yt+'/channel/'+b,feed(b)]);assert.equal(c.handle,'');
  await assert.rejects(resolveChannel('https://evil.invalid/@x',denied));
  for(const [fake,expected] of [[()=>response(html(),'application/json'),/HTTP 200, MIME application\/json/],[()=>new Response(null,{status:429,headers:{'content-type':'text/plain'}}),/HTTP 429, MIME text\/plain/],[()=>new Response(null,{status:503,headers:{'content-type':'x-private/secret'}}),/HTTP 503, MIME other\)\.$/],[()=>new Response(html(),{headers:{'Content-Type':'text/html','Content-Length':'7000000'}}),/Unexpected public response size/],[()=>{throw Error('private network error detail');},/\(NETWORK_ERROR\)\.$/],[()=>{throw new Error('private host',{cause:{code:'ENOTFOUND'}});},/\(ENOTFOUND\)\.$/]])await assert.rejects(resolveChannel('@공개',fake),expected);
  let n=0;await assert.rejects(resolveChannel(a,()=>{n++;return response(html(b));}),/Conflicting/);assert.equal(n,1);
});
const overflow=()=>{throw new TypeError('sensitive transport text',{cause:Object.assign(new Error(),{code:'UND_ERR_HEADERS_OVERFLOW'})});};
function mockHTTPS(reply,inspect=()=>{}) {
  return (url,options,onResponse)=>{inspect(url,options);const req=new EventEmitter();req.end=()=>{const [code,headers,bytes]=reply();const res=Readable.from([Buffer.from(bytes)],{objectMode:false});Object.assign(res,{statusCode:code,headers});onResponse(res);};return req;};
}
test('exact native fetch header overflow retries once with validated TLS, a bounded header budget and shared abort signal',async()=>{
  let signal,first=0,second=0;
  const transport=makePublicTransport((_u,o)=>{first++;signal=o.signal;return overflow();},mockHTTPS(()=>[200,{'content-type':'text/html','set-cookie':'ignored'},html()],(u,o)=>{second++;assert.equal(u,yt+'/@'+encodeURIComponent('공개'));assert.equal(o.signal,signal);assert.equal(o.maxHeaderSize,65536);assert.equal(o.rejectUnauthorized,true);assert.equal(o.agent,false);assert.equal(o.method,'GET');assert.deepEqual(Object.keys(o.headers).sort(),['Accept','Accept-Encoding','User-Agent']);}));
  assert.equal((await resolveChannel('@공개',transport)).youtubeChannelId,b);assert.equal(first,1);assert.equal(second,1);
  for(const [code,headers,msg] of [[302,{location:'https://evil.invalid/secret'},/unsupported redirect/],[403,{'content-type':'text/html'},/HTTP 403/],[200,{'content-type':'text/html','content-length':'9000000'},/Unexpected public response size/]]) {
    await assert.rejects(resolveChannel('@공개',makePublicTransport(overflow,mockHTTPS(()=>[code,headers,'ignored']))),msg);
  }
});
test('no transport retry on ordinary errors, HTTP blocks, aborts or direct error code; unknown diagnostic detail stays private',async()=>{
  let fallbacks=0;const rejectFallback=()=>{fallbacks++;throw new Error('Unexpected fallback');};
  for(const [primary,msg] of [[()=>response('challenge','text/html'),/verified/],[()=>new Response(null,{status:429}),/HTTP 429/],[()=>{throw Object.assign(new Error(),{code:'UND_ERR_HEADERS_OVERFLOW'});},/UND_ERR_HEADERS_OVERFLOW/],[()=>{throw new TypeError('hidden',{cause:Object.assign(new Error('hidden'),{code:'SECRET_VALUE'})});},/NETWORK_ERROR; TypeError\)\.$/]])await assert.rejects(resolveChannel('@공개',makePublicTransport(primary,rejectFallback)),msg);
  await assert.rejects(makePublicTransport(overflow,rejectFallback)(yt+'/@a',{signal:AbortSignal.abort()}));assert.equal(fallbacks,0);
});
const redirect=location=>new Response(null,{status:302,headers:{Location:location}});
test('follows bounded official canonical redirects while still verifying the original handle',async()=>{
  const urls=[],destination='https://m.youtube.com/channel/'+b;
  const get=async(url,opts)=>{urls.push(url);assert.equal(opts.redirect,'manual');return urls.length===1?redirect('/channel/'+b):urls.length===2?redirect(destination):response(html());};
  assert.equal((await resolveChannel('@공개',get)).youtubeChannelId,b);assert.deepEqual(urls,[yt+'/@'+encodeURIComponent('공개'),yt+'/channel/'+b,destination]);
  let n=0;await assert.rejects(resolveChannel('@different',()=>++n===1?redirect(destination):response(html())),/Conflicting/);
  let loops=0;await assert.rejects(resolveChannel('@loop',()=>{loops++;return redirect('/@loop');}),/redirect limit or loop/);assert.equal(loops,1);
  let redirects=0;await assert.rejects(resolveChannel('@first',()=>redirect('/@step'+(++redirects))),/redirect limit/);assert.equal(redirects,4);
});
test('never follows redirects to unreviewed destinations or changed search/feed queries',async()=>{
  for(const loc of ['//evil.invalid/@ok','https://example.org/@ok','http://m.youtube.com/@ok','https://consent.youtube.com/@ok','https://youtube.com:443/@ok','https://x@www.youtube.com/@ok','/sorry/index','/signin','/@ok?continue=secret','/a/../@ok','/channel/'+a+'#fragment','/results?search_query=test']){
    let n=0;await assert.rejects(resolveChannel('@start',()=>{n++;return redirect(loc);}),/unsupported redirect \(HTTP 302\)/);assert.equal(n,1);
  }
  await assert.rejects(searchChannels('test',()=>redirect('/results?search_query=other')),/unsupported redirect/);
  const calls=[];await assert.rejects(resolveChannel(a,url=>{calls.push(url);return url===feed(a)?redirect('/feeds/videos.xml?channel_id='+b):response('unverified');}),/unsupported redirect/);assert.deepEqual(calls,[yt+'/channel/'+a,feed(a)]);
});
const renderer=(id,name)=>({channelRenderer:{channelId:id,title:{simpleText:name},navigationEndpoint:{browseEndpoint:{browseId:id,canonicalBaseUrl:'/@공개'}}}});
const listing=(items)=>script({contents:{twoColumnSearchResultsRenderer:{primaryContents:{sectionListRenderer:{contents:[{itemSectionRenderer:{contents:items}}]}}}}});
test('search accepts channelRenderer candidates only, drops conflicts, returns zero or multiple without choosing',async()=>{
  const items=[{videoRenderer:{ownerText:{runs:[{text:'fake channel'}]}}},renderer(b,'B'),renderer(a,'A'),renderer(a,'A')];const wrong=renderer(a,'bad');wrong.channelRenderer.navigationEndpoint.browseEndpoint.browseId=b;items.push(wrong);
  const c=await searchChannels('공개 & A',url=>{assert.equal(new URL(url).searchParams.get('search_query'),'공개 & A');return response(listing(items));});
  assert.deepEqual(c.map(x=>x.name),['B','A']);assert.ok(c.every(x=>x.subscribersDisplay===null && x.videoCount===undefined));
  assert.deepEqual(await searchChannels('none',()=>response(listing([]))),[]);await assert.rejects(searchChannels('none',()=>response('consent page')),/unavailable/);
});
test('registration is immutable and idempotent by UC, preserves old IDs and folder selections',()=>{
  const original=base(),before=structuredClone(original),fresh=parseChannelPage(html(),b),existing=parseChannelPage(html(a),a);
  const {data,channels}=registerChannels(original,[existing,fresh,fresh]);const id='yt-'+createHash('sha256').update(b).digest('hex').slice(0,24);
  assert.deepEqual(channels.map(x=>x.id),['gsaegi',id]);assert.deepEqual(data.folders,[before.folders[0],{id:'collected',name:'수집 채널',channelIds:[id]}]);
  assert.deepEqual(original,before);assert.deepEqual(data.channels[0],before.channels[0]);assert.deepEqual(data.videos,before.videos);assert.deepEqual(data.taxonomy,before.taxonomy);assert.deepEqual(registerChannels(data,[fresh]).data,data);
  const full=base();for(let i=1;i<50;i++){const cid='UC'+String(i).padStart(22,'0');full.channels.push({...full.channels[0],id:'ch'+i,youtubeChannelId:cid,rssUrl:feed(cid)});}assert.throws(()=>registerChannels(full,[fresh]),/50-channel/);assert.equal(full.channels.length,50);
});
test('finalize verifies fresh per-channel entry counts and views, handles partial or empty feeds truthfully',()=>{
  const {data,channels}=registerChannels(base(),[parseChannelPage(html(a),a),parseChannelPage(html(),b)]);
  const r=result(channels);data.autoRefresh={lastAttemptAt:later,channels:channels.map(c=>({id:c.id,status:'success',fetchedAt:later,entryCount:c.id==='gsaegi'?1:0}))};
  Object.assign(data.videos[0],{rssCheckedAt:later,rssViewCount:0});const done=finalizeResult(r,data,later);assert.equal(done.status,'complete');assert.deepEqual(done.channels.map(c=>c.videoCount),[1,0]);
  assert.equal(finalizeResult(r,data,later,true).status,'error');assert.equal(finalizeResult({...r,requestedAt:'2026-02-01T00:00:00Z'},data,later).status,'error');
  data.videos[0].rssViewCount=null;assert.equal(finalizeResult(r,data,later).status,'partial');data.autoRefresh.channels[1].fetchedAt=now;assert.equal(finalizeResult(r,data,later).status,'error');assert.equal(r.status,'collecting');
});
test('prepare writes a collecting receipt, survives duplicate and finalize, rejects cross-issue collisions',async t=>{
  const dir=await workspace(t);const opts={dir,now,fetcher:()=>response(html())};const prep=await runRegistration('--prepare',event(),env,opts);assert.equal(prep.status,'collecting');assert.equal(prep.completedAt,null);assert.equal(prep.channels[0].videoCount,0);assert.equal(prep.channels[0].collectionStatus,'pending');
  const board=JSON.parse(await readFile(path.join(dir,'board-data.json'),'utf8'));assert.equal(board.channels.length,2);assert.deepEqual(board.videos,base().videos);
  const opts2={dir,now:later,fetcher:denied};assert.deepEqual(await runRegistration('--prepare',event(),env,opts2),prep);
  const other=event();other.issue.number++;await assert.rejects(runRegistration('--prepare',other,env,opts2),/different issue/);
  const final=await runRegistration('--finalize',event(),env,opts2);assert.equal(final.status,'error');assert.equal(final.channels[0].videoCount,0);assert.deepEqual(await runRegistration('--finalize',event(),env,opts2),final);
  assert.deepEqual(await readdir(path.join(dir,'requests')),[rid+'.json']);assert.deepEqual(JSON.parse(await readFile(path.join(dir,'requests',rid+'.json'))),final);
});
test('collecting receipt counts existing published records without implying fresh collection',async t=>{
  const dir=await workspace(t);const r=await runRegistration('--prepare',event({...req,channels:['https://m.youtube.com/channel/'+a]}),env,{dir,now,fetcher:url=>{assert.equal(url,yt+'/channel/'+a);return response(html(a));}});
  assert.deepEqual(r.channels.map(c=>[c.id,c.videoCount,c.collectionStatus]),[['gsaegi',1,'pending']]);
});
test('prepare persists verified identity enrichment without new rows or changes to snapshot metadata',async t=>{
  const dir=await workspace(t),file=path.join(dir,'board-data.json'),original=base();original.channels[0].handle='';delete original.channels[0].avatar;await writeFile(file,JSON.stringify(original));
  const r=await runRegistration('--prepare',event(),env,{dir,now,fetcher:()=>response(html(a))});const updated=JSON.parse(await readFile(file,'utf8'));
  assert.equal(r.channels[0].id,'gsaegi');assert.deepEqual(updated,{...original,channels:[{...original.channels[0],handle:'@공개',avatar:'https://yt3.ggpht.com/picture'}]});
  assert.equal(registerChannels(updated,[parseChannelPage(html(a),a)]).changed,false);
});
test('unauthorized issue has no receipt, batch failures leave board byte-identical and sanitize errors',async t=>{
  const dir=await workspace(t),board=path.join(dir,'board-data.json'),before=await readFile(board);const evil=event();evil.sender.login='outsider';
  await assert.rejects(runRegistration('--prepare',evil,env,{dir,fetcher:denied}),/Unauthorized/);assert.deepEqual(await readdir(dir),['board-data.json']);
  const bad=event({...req,channels:['@공개','@failed']});const fail=await runRegistration('--prepare',bad,env,{dir,now,fetcher:url=>{if(url.endsWith('failed'))throw Error('sensitive detail');return response(html());}});
  assert.equal(fail.status,'error');assert.deepEqual(fail.channels,[]);assert.ok(!JSON.stringify(fail).includes('sensitive detail'));assert.deepEqual(await readFile(board),before);
});
test('invalid valid-ID request produces a sanitized error; search never modifies registry',async t=>{
  const dir=await workspace(t),before=await readFile(path.join(dir,'board-data.json'));const invalid=await runRegistration('--prepare',event({...req,notes:'personal-secret'}),env,{dir,fetcher:denied});assert.equal(invalid.status,'error');assert.ok(!JSON.stringify(invalid).includes('personal-secret'));
  const search=event({schemaVersion:1,requestId:'1'.repeat(32),action:'search',query:'검색'});const found=await runRegistration('--prepare',search,env,{dir,fetcher:()=>response(listing([renderer(b,'B')]))});assert.equal(found.status,'needs-selection');assert.equal(found.candidates.length,1);assert.deepEqual(found.channels,[]);assert.deepEqual(await readFile(path.join(dir,'board-data.json')),before);
});
test('terminal GitHub handoff only sends to fixed issue URLs and never publishes raw issue content',async()=>{
  const token='offline-test-value', auth={...env,GITHUB_TOKEN:token},e=event(),r={...parseIssue(e,env),status:'complete'},calls=[];
  assert.equal(await notifyIssue(e,auth,r,(url,o)=>{calls.push([url,o.method]);assert.equal(o.redirect,'error');assert.equal(o.headers.Authorization,'Bearer '+token);assert.ok(!o.body.includes(token) && !o.body.includes('@공개'));return new Response(null,{status:204});}),true);
  assert.deepEqual(calls,[['https://api.github.com/repos/'+repo+'/issues/18/comments','POST'],['https://api.github.com/repos/'+repo+'/issues/18','PATCH']]);assert.equal(await notifyIssue(e,env,r,denied),false);assert.equal(await notifyIssue(e,auth,{...r,status:'collecting'},denied),false);
  assert.equal(await notifyIssue(e,auth,r,()=>{throw Error(token);}),false);await assert.rejects(notifyIssue(e,auth,{...r,issueUrl:'https://other.invalid'},denied));
});
