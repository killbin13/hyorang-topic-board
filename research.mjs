/* Public discovery only: no credentials, private board data, paid APIs, or arbitrary URLs. */
import {createHash, randomUUID} from 'node:crypto';
import {request as httpsRequest} from 'node:https';
import {readFile,writeFile,rename,mkdir,rm,lstat,link,appendFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import Request from './research-request.js';
import {makePublicTransport,parseRSSIdentity} from './register.mjs';
import {parseFeed,median,SCORE_POLICY} from './refresh.mjs';
const origin='https://www.youtube.com', repo='killbin13/hyorang-topic-board', owner='killbin13';
const sourceError='공개 YouTube 검색 결과를 확인하지 못했습니다.', limitError='공개 영상 보관 한도(500개)에 도달했습니다.';
const fail=(ok,msg)=>{if(!ok) throw new Error(msg || sourceError);};
const validId=s=>typeof s==='string' && /^[A-Za-z0-9_-]{11}$/.test(s);
const validUC=s=>typeof s==='string' && /^UC[A-Za-z0-9_-]{22}$/.test(s);
const channelKey=uc=>'yt-'+createHash('sha256').update(uc).digest('hex').slice(0,24);
export function parseRequest(event,env) {
  const i=event?.issue;fail(env?.GITHUB_EVENT_NAME==='issues' && env.GITHUB_REPOSITORY===repo && event?.action==='opened' && event.repository?.full_name===repo && event.repository.owner?.login===owner && event.sender?.login===owner && i?.user?.login===owner && !i.pull_request && Number.isSafeInteger(i.number) && i.number>0,'Unauthorized public research event.');
  const fence='```',s=i.body;fail(typeof s==='string' && s.length<=2400,'Invalid research request.');
  const m=new RegExp('^'+Request.PREFIX+'\\r?\\n(?:\\r?\\n)?'+fence+'json\\r?\\n([\\s\\S]+?)\\r?\\n'+fence+'(?:\\r?\\n)?$').exec(s);
  fail(m,'Invalid research request.');try {const p=JSON.parse(m[1]);Request.body(p);
    // JSON.parse otherwise accepts duplicate keys. No nested values in this schema.
    const tokens=m[1].match(/"(?:[^"\\]|\\.)*"\s*:?/g);fail(tokens?.filter(t=>t.endsWith(':')).length===4);
    return Request.create(p.query,p.requestId);
  } catch {throw new Error('Invalid research request.');}
}
const publicTransport=makePublicTransport(fetch,httpsRequest);
function redirect(location,first) {
  fail(typeof location==='string' && location.length<=1600 && !/[\s\\#]/u.test(location));
  const raw=location.startsWith('/') && !location.startsWith('//')?origin+location:location;
  const expected=new URL(first);fail(raw.startsWith(origin+expected.pathname+'?'));
  const next=new URL(raw),a=expected.searchParams,b=next.searchParams;
  fail(next.pathname===expected.pathname && [...a].length===[...b].length && [...a].every(([k,v])=>b.getAll(k).length===1 && b.get(k)===v));return next.href;
}
async function publicText(url,html,fetcher) {
  const max=html?6000000:3000000,signal=AbortSignal.timeout(18000),seen=new Set();let current=url;
  for(;;) {
    fail(!seen.has(current) && seen.size<4);seen.add(current);
    const r=await (fetcher===fetch?publicTransport:fetcher)(current,{method:'GET',redirect:'manual',credentials:'omit',signal,headers:{Accept:html?'text/html':'application/atom+xml,application/xml,text/xml','User-Agent':'HyorangResearchBoard/1.0 (public video discovery)'}});
    if(r.redirected){await r.body?.cancel();fail(false);}
    if([301,302,303,307,308].includes(r.status)){await r.body?.cancel();current=redirect(r.headers.get('location'),url);continue;}
    const type=(r.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
    if(!r.ok || !(html?type==='text/html':['text/xml','application/xml','application/atom+xml'].includes(type)) || Number(r.headers.get('content-length'))>max || !r.body){await r.body?.cancel();fail(false);}
    let size=0;const parts=[];for await(const bytes of r.body){size+=bytes.byteLength;fail(size<=max);parts.push(bytes);}return Buffer.concat(parts).toString('utf8');
  }
}
function text(t,max=200) { const s=typeof t?.simpleText==='string'?t.simpleText:Array.isArray(t?.runs) && t.runs.every(x=>typeof x?.text==='string')?t.runs.map(r=>r.text).join(''):'';const v=s.trim();return v && v.length<=max && !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(v)?v:null; }
function fromRenderer(v) {
  if(!v || typeof v!=='object' || v.isAd || v.isPromoted || v.adInfo || v.promotedSparklesWebRenderer || v.adSlotRenderer) return null;
  const id=v.videoId,watch=v.navigationEndpoint?.watchEndpoint?.videoId,title=text(v.title,999);
  if(!validId(id) || (watch!=null && watch!==id) || !title)return null;
  const bylines=[v.ownerText,v.longBylineText,v.shortBylineText].flatMap(t=>Array.isArray(t?.runs)?t.runs:[]);
  const owners=bylines.map(r=>({uc:r?.navigationEndpoint?.browseEndpoint?.browseId,name:text({simpleText:r?.text},180)})).filter(x=>validUC(x.uc) && x.name);
  if(!owners.length || new Set(owners.map(o=>o.uc)).size!==1)return null;
  const {uc,name}=owners[0],styles=(Array.isArray(v.thumbnailOverlays)?v.thumbnailOverlays:[]).map(x=>x?.thumbnailOverlayTimeStatusRenderer?.style);
  const live=styles.includes('LIVE') || (Array.isArray(v.badges) && v.badges.some(b=>b?.metadataBadgeRenderer?.style==='BADGE_STYLE_TYPE_LIVE_NOW'));
  const short=styles.includes('SHORTS') || v.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url==='/shorts/'+id;
  const duration=text(v.lengthText)?.match(/^(?:(\d{1,4}):)?(\d{1,2}):([0-5]\d)$/);
  const seconds=duration && (!duration[1] || +duration[2]<60)?+(duration[1]||0)*3600 + +duration[2]*60 + +duration[3]:null;
  return {id,title,channelId:channelKey(uc),channelName:name,youtubeChannelId:uc,youtubeUrl:origin+'/watch?v='+id,thumbnail:'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg',publishedAt:null,publishedAtText:text(v.publishedTimeText),views:null,viewsText:text(v.viewCountText)||text(v.shortViewCountText),rssViewCount:null,rssCheckedAt:null,researchMultiplier:null,researchBaselineViewCount:null,researchSampleSize:0,researchScoreAsOf:null,format:short?'short':'unknown',durationSeconds:seconds,isLiveContent:live?true:null,sourceSource:'youtube-public-search'};
}
export function parseSearchPage(html) {
  fail(typeof html==='string' && html.length<=6000000);let data;
  for(const script of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    const m=/^\s*(?:(?:var\s+)?ytInitialData|window\[(?:"ytInitialData"|'ytInitialData')\])\s*=\s*({[\s\S]*})\s*;?\s*$/.exec(script[1]);
    if(m){try{data=JSON.parse(m[1]);}catch{}break;}
  }
  fail(!data?.alerts?.length && !data?.error && !data?.playabilityStatus?.errorScreen);
  const sections=data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents;fail(Array.isArray(sections));
  const videos=new Map();let explicitEmpty=false,nonVideo=false,broken=false;
  for(const section of sections){const items=section?.itemSectionRenderer?.contents;if(!Array.isArray(items))continue;
    for(const item of items){if(!item || typeof item!=='object' || Object.keys(item).some(k=>/^(?:adSlot|promoted|searchPyv|displayAd|inFeedAd|compactPromoted)/i.test(k)))continue;
      if(item.videoRenderer){const row=fromRenderer(item.videoRenderer);if(row)videos.set(row.id,row);else broken=true;if(videos.size===20)return [...videos.values()];}
      else if(validUC(item.channelRenderer?.channelId) && text(item.channelRenderer?.title) || (typeof item.playlistRenderer?.playlistId==='string' && /^PL[A-Za-z0-9_-]{12,60}$/.test(item.playlistRenderer.playlistId) && text(item.playlistRenderer.title)))nonVideo=true;
      else if(/^(?:no results(?: (?:found|for\b.*))?|검색\s?결과(?:가 없습니다| 없음))[.!]?$/i.test(text(item.messageRenderer?.text)||text(item.backgroundPromoRenderer?.title)||''))explicitEmpty=true;
    }
  }
  // A source change, challenge, or malformed renderer is not evidence of zero results.
  fail(videos.size || (!broken && (explicitEmpty || nonVideo)));return [...videos.values()];
}
// No channel registry input: one anonymous public results page per supplied topic.
export async function searchPublicPage(raw,fetcher=fetch) {
  const query=Request.create(raw,'0'.repeat(32)).query,url=new URL(origin+'/results');url.search=new URLSearchParams({search_query:query,hl:'ko',gl:'KR'}).toString();
  return parseSearchPage(await publicText(url.href,true,fetcher));
}
// Validate identity and measure a whole contemporaneous sample, not just search hits.
export async function samplePublicCreator(uc,fetcher=fetch,nowISO=new Date().toISOString()) {
  fail(validUC(uc));
  const xml=(await publicText(origin+'/feeds/videos.xml?channel_id='+uc,false,fetcher)).replace(/<!--[\s\S]*?-->/g,'');
  const creator=parseRSSIdentity(xml,uc),entries=parseFeed(xml,{youtubeChannelId:uc});
  const base=median(entries.map(e=>e.views)),score=entries.length>=SCORE_POLICY.minSampleSize && base>0;
  const videos=entries.map(e=>({id:e.id,title:e.title,channelId:channelKey(uc),channelName:creator.name,youtubeChannelId:uc,
    youtubeUrl:origin+'/watch?v='+e.id,thumbnail:'https://i.ytimg.com/vi/'+e.id+'/hqdefault.jpg',
    publishedAt:new Date(e.publishedAt).toISOString(),publishedAtText:null,views:e.views,viewsText:null,rssViewCount:e.views,rssCheckedAt:nowISO,
    researchBaselineViewCount:base,researchSampleSize:entries.length,researchMultiplier:score?Math.round(e.views/base*10000)/10000:null,
    researchScoreAsOf:score?nowISO:null,format:'unknown',durationSeconds:null,isLiveContent:null,sourceSource:'youtube-public-search'}));
  return Request.catalog({version:1,updatedAt:nowISO,videos}).videos;
}
export function withSearchMetadata(measured,hit) {
  fail(measured.id===hit.id && measured.youtubeChannelId===hit.youtubeChannelId,'Conflicting public video identity.');
  return {...measured,publishedAtText:hit.publishedAtText,viewsText:hit.viewsText,format:hit.format,durationSeconds:hit.durationSeconds,isLiveContent:hit.isLiveContent};
}
export async function searchPublicVideos(raw,fetcher=fetch,nowISO=new Date().toISOString()) {
  const rows=await searchPublicPage(raw,fetcher),creators=[...new Set(rows.map(v=>v.youtubeChannelId))].slice(0,6),byId=new Map();
  await Promise.all(creators.map(async uc=>{let sample;try{sample=await samplePublicCreator(uc,fetcher,nowISO);}catch{return;}
    for(const v of sample)byId.set(v.id,v);
  }));
  return Request.catalog({version:1,updatedAt:nowISO,videos:rows.map(v=>byId.has(v.id)?withSearchMetadata(byId.get(v.id),v):v)}).videos;
}
// The workflow serializes repository writes. Stage both documents before replacing the catalog;
// never overwrite a previous receipt. A write/rename failure cannot publish a partial success.
async function readSafe(file,max,optional=false) {
  let st;try{st=await lstat(file);}catch(e){if(optional && e.code==='ENOENT')return null;throw e;}
  fail(st.isFile() && st.size<=max,'Unexpected public file.');return await readFile(file,'utf8');
}
const json=o=>JSON.stringify(o,null,2)+'\n';
async function publish(file,catalogPath,result,next,original) {
  const tag='.'+randomUUID()+'.tmp', receiptStage=file+tag, catStage=catalogPath+tag, backup=catStage+'.old';let replaced=false;
  try {
    await writeFile(receiptStage,json(result),{flag:'wx'});
    if(next){await writeFile(catStage,json(next),{flag:'wx'});await writeFile(backup,original,{flag:'wx'});await rename(catStage,catalogPath);replaced=true;}
    await link(receiptStage,file);
  } catch(e){if(replaced)await rename(backup,catalogPath);throw e;}
  finally {await Promise.all([receiptStage,catStage,backup].map(f=>rm(f,{force:true})));}
}
export async function runResearch(event,env,{dir='.',fetcher=fetch,now=new Date().toISOString()}={}) {
  const p=parseRequest(event,env), completedAt=new Date(typeof now==='function'?now():now).toISOString();
  const folder=path.resolve(dir,'research-requests'), file=path.resolve(dir,Request.receiptPath(p.requestId)),cat=path.resolve(dir,'research-data.json');
  await mkdir(folder,{recursive:true});fail((await lstat(folder)).isDirectory(),'Invalid receipt directory.');
  const old=await readSafe(file,5000,true);if(old!==null)return Request.resultFor(p,JSON.parse(old));
  const original=await readSafe(cat,6000000), existing=Request.catalog(JSON.parse(original));let next;
  let r={version:1,requestId:p.requestId,query:p.query,status:'success',completedAt,videoIds:[]};
  let rows;try{rows=await searchPublicVideos(p.query,fetcher,completedAt);}catch{r.status='error';r.error=sourceError;}
  if(rows){const byId=new Map(existing.videos.map(v=>[v.id,v]));for(const row of rows){const prev=byId.get(row.id);fail(!prev || prev.youtubeChannelId===row.youtubeChannelId,'Conflicting public video identity.');byId.set(row.id,row);}
    if(byId.size>500){r.status='error';r.error=limitError;}else {r.videoIds=rows.map(v=>v.id);if(rows.length)next=Request.catalog({version:1,updatedAt:completedAt,videos:[...byId.values()]});}}
  r=Request.resultFor(p,r);await publish(file,cat,r,next,original);return r;
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try{const env=process.env;fail(process.argv.length===2 && env.GITHUB_EVENT_PATH,'Missing public request.');const r=await runResearch(JSON.parse(await readFile(env.GITHUB_EVENT_PATH,'utf8')),env);
    if(env.GITHUB_OUTPUT)await appendFile(env.GITHUB_OUTPUT,'status='+r.status+'\nrequest_id='+r.requestId+'\n');console.log('Public discovery: '+r.status);
  }catch{console.error('Invalid public research event or storage failure. No results published.');process.exitCode=1;}
}
