// Owner-confirmed public registration. No credentials, private endpoints, or redirects to YouTube.
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile, rename, mkdir, appendFile, rm } from 'node:fs/promises';
import path from 'node:path';
import {request as httpsRequest} from 'node:https';
import {Readable} from 'node:stream';
import { fileURLToPath } from 'node:url';
import { validateDataset, decodeXML } from './refresh.mjs';

const OWNER = 'killbin13', REPO = OWNER + '/hyorang-topic-board', GH = 'https://github.com/' + REPO;
const YT = 'https://www.youtube.com', UC = /^UC[A-Za-z0-9_-]{22}$/, RID = /^[a-f0-9]{32}$/;
const handle = /^@[\p{L}\p{M}\p{N}_.·-]{1,80}$/u;
const unsafe = /[\p{Cc}\p{Cf}\p{Cs}<>]/u;
class PublicError extends Error {}
const check = (ok, message) => { if (!ok) throw new PublicError(message); };
const isUC = s => typeof s === 'string' && UC.test(s);
const rss = id => YT + '/feeds/videos.xml?channel_id=' + id;
const registryId = id => 'yt-' + createHash('sha256').update(id).digest('hex').slice(0, 24);
const validName = s => typeof s === 'string' && s.trim() && s.length <= 180 && !unsafe.test(s);
const schemaError = 'Invalid public channel request.';
export function parseRef(raw) {
  const msg = 'Use a YouTube @handle or canonical UC channel ID.';
  check(typeof raw === 'string' && raw.length <= 1200 && !/[\s\\?#]/u.test(raw) && !unsafe.test(raw), msg);
  if (isUC(raw) || handle.test(raw)) return raw;
  // Match before URL normalization: explicit default ports, dot paths and credentials are not accepted.
  const m = /^https:\/\/(?:(?:www|m)\.)?youtube\.com\/(channel\/(UC[A-Za-z0-9_-]{22})|@([^/]+))\/?$/.exec(raw);
  check(m, msg);
  if (m[2]) return m[2];
  let value; try { value = decodeURIComponent('@' + m[3]); } catch { throw new PublicError(msg); }
  check(handle.test(value), msg); return value;
}
function queryValue(s) {
  check(typeof s === 'string' && s.trim() === s && Array.from(s).length >= 1 && Array.from(s).length <= 80 && !unsafe.test(s), 'Invalid channel search text.');
  return s;
}
function envelope(event, env) {
  const issue = event?.issue;
  check(env.GITHUB_EVENT_NAME === 'issues' && env.GITHUB_REPOSITORY === REPO && event?.action === 'opened' &&
    event.repository?.full_name === REPO && event.repository.owner?.login === OWNER && event.sender?.login === OWNER &&
    issue?.user?.login === OWNER && !issue.pull_request && Number.isSafeInteger(issue.number) && issue.number > 0 &&
    typeof env.GITHUB_RUN_ID === 'string' && /^[1-9]\d{0,20}$/.test(env.GITHUB_RUN_ID), 'Unauthorized registration event.');
  const m = typeof issue.body === 'string' && issue.body.length <= 12000 && /^HYORANG_CHANNEL_REQUEST_V1\r?\n(?:\r?\n)?```json\r?\n([\s\S]+?)\r?\n```(?:\r?\n)?$/.exec(issue.body);
  check(m, schemaError);
  let obj; try { obj = JSON.parse(m[1]); } catch { throw new PublicError(schemaError); }
  check(obj && typeof obj.requestId === 'string' && RID.test(obj.requestId), schemaError);
  return { obj, issueUrl: GH + '/issues/' + issue.number, runUrl: GH + '/actions/runs/' + env.GITHUB_RUN_ID };
}
function request(obj) {
  check(obj.schemaVersion === 1 && ['register','search'].includes(obj.action), schemaError);
  const register = obj.action === 'register', field = register ? 'channels' : 'query';
  check(Object.keys(obj).every(k => ['schemaVersion','requestId','action',field].includes(k)), schemaError);
  if (!register) return { ...obj, query: queryValue(obj.query) };
  check(Array.isArray(obj.channels) && obj.channels.length >= 1 && obj.channels.length <= 5, schemaError);
  return { ...obj, channels: [...new Set(obj.channels.map(parseRef))] };
}
export function parseIssue(event, env) { const {obj, ...links} = envelope(event, env); return {...request(obj), ...links}; }

// Validate raw redirect authority and path BEFORE URL normalisation can strip ports or dot segments.
// Search/feed redirects must keep the same query or ID. Channel identity is independently checked against the original ref.
function redirectTarget(location,current,original,status) {
  const msg='Official public source returned an unsupported redirect (HTTP '+status+').';
  check(typeof location==='string' && location.length<=2400 && !/[\s\\#]/u.test(location),msg);
  const raw=location.startsWith('/') && !location.startsWith('//') ? new URL(current).origin+location : location;
  const m=/^(https:\/\/(?:(?:www|m)\.)?youtube\.com)(\/[^?#]*)(?:\?([^#]*))?$/.exec(raw);
  check(m,msg); const [,origin,pathname,params]=m, first=new URL(original);
  if(first.pathname==='/results' || first.pathname==='/feeds/videos.xml') {
    const key=first.pathname==='/results'?'search_query':'channel_id', values=new URLSearchParams(params);
    check(pathname===first.pathname && [...values].length===1 && values.get(key)===first.searchParams.get(key),msg);
    return origin+first.pathname+first.search;
  }
  check(params===undefined,msg);
  let ref; try { ref=parseRef(origin+pathname); } catch { throw new PublicError(msg); }
  return origin+(isUC(ref)?'/channel/'+ref:'/@'+encodeURIComponent(ref.slice(1)))+(pathname.endsWith('/')?'/':'');
}
const publicMime=new Set(['text/html','application/atom+xml','application/xml','text/xml','application/json','text/plain','application/xhtml+xml','application/octet-stream']);
const networkCodes=new Set(['ENOTFOUND','EAI_AGAIN','ECONNRESET','ECONNREFUSED','ETIMEDOUT','ENETUNREACH','EHOSTUNREACH','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','UND_ERR_SOCKET','CERT_HAS_EXPIRED','UNABLE_TO_VERIFY_LEAF_SIGNATURE']);
const diagnosticClasses=new Set(['TypeError','RangeError','AggregateError','AbortError','TimeoutError','SystemError','HeadersOverflowError','ConnectTimeoutError','SocketError','HTTPParserError','ResponseStatusCodeError','Error']);
for(const code of ['UND_ERR_HEADERS_OVERFLOW','HPE_HEADER_OVERFLOW','UND_ERR_ABORTED','UND_ERR_RESPONSE_EXCEEDED_MAX_SIZE','UND_ERR_RES_CONTENT_LENGTH_MISMATCH','UND_ERR_CONNECT','UND_ERR_INVALID_ARG','UND_ERR_INFO','UND_ERR_RESPONSE','ERR_TLS_CERT_ALTNAME_INVALID','DEPTH_ZERO_SELF_SIGNED_CERT','SELF_SIGNED_CERT_IN_CHAIN','ERR_INVALID_ARG_TYPE','ERR_INVALID_URL','ERR_INVALID_CHAR','ERR_HTTP_INVALID_HEADER_VALUE','ERR_STREAM_PREMATURE_CLOSE','EACCES','EPERM','EPIPE','EHOSTDOWN','ENOBUFS','EADDRNOTAVAIL','ECONNABORTED','ABORT_ERR']) networkCodes.add(code);
function describeNetworkError(e,signal) {
  if(signal.aborted || e?.name==='TimeoutError') return 'TIMEOUT';
  const causes=[e?.cause,...(Array.isArray(e?.cause?.errors)?e.cause.errors.slice(0,3):[]),e].filter(Boolean);
  const code=causes.map(err=>err.code).find(c=>networkCodes.has(c));
  const classes=[...new Set(causes.map(err=>err.name).filter(s=>s!=='Error' && diagnosticClasses.has(s)))];
  return [code || 'NETWORK_ERROR',...classes].join('; ');
}
// Internal transport for already reconstructed URLs only. Retain one total timeout and bounded stream consumption in publicText.
// The header limit retry is a parser compatibility measure, not a retry of any HTTP response or challenge.
export function makePublicTransport(primary,requestImpl) {
  return async(url,opts)=>{
    try { return await primary(url,opts); } catch(e) {
      if(e?.cause?.code!=='UND_ERR_HEADERS_OVERFLOW' || opts.signal.aborted) throw e;
      return new Promise((resolve,reject)=>{
        const req=requestImpl(url,{method:'GET',signal:opts.signal,agent:false,rejectUnauthorized:true,maxHeaderSize:65536,
          headers:{Accept:opts.headers.Accept,'User-Agent':opts.headers['User-Agent'],'Accept-Encoding':'identity'}},res=>{
          // Expose only fields the public source reader uses; never forward Set-Cookie or other response headers.
          const headers=new Headers();
          try {
            for(const k of ['content-type','content-length','location']) if(typeof res.headers[k]==='string') headers.set(k,res.headers[k]);
            resolve({ok:res.statusCode>=200 && res.statusCode<300,status:res.statusCode,redirected:false,headers,body:Readable.toWeb(res)});
          } catch(error){res.destroy();reject(error);}
        });
        req.once('error',reject);req.end();
      });
    }
  };
}
const publicTransport=makePublicTransport(fetch,httpsRequest);
async function publicText(url, kind, fetcher) {
  const limit = kind === 'html' ? 6000000 : 3000000, signal=AbortSignal.timeout(18000), visited=new Set();
  let current=url;
  try {
    for(;;) {
      visited.add(current);
      const r=await (fetcher===fetch?publicTransport:fetcher)(current,{redirect:'manual',credentials:'omit',signal,headers:{
        Accept:kind==='html'?'text/html':'application/atom+xml,application/xml,text/xml','User-Agent':'HyorangResearchBoard/1.0 (public channel registration)'}});
      check(!r.redirected,'Official public source followed an unverified redirect.');
      if([301,302,303,307,308].includes(r.status)) {
        await r.body?.cancel();
        const next=redirectTarget(r.headers.get('location'),current,url,r.status);
        check(visited.size<=3 && !visited.has(next),'Official public source redirect limit or loop (HTTP '+r.status+').');
        current=next;continue;
      }
      const type=(r.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
      const description='HTTP '+r.status+', MIME '+(publicMime.has(type)?type:type?'other':'missing');
      if(!r.ok || !(kind==='html'?type==='text/html':['application/atom+xml','application/xml','text/xml'].includes(type))) {
        await r.body?.cancel(); throw new PublicError('Official public source unavailable ('+description+').');
      }
      if(Number(r.headers.get('content-length')||0)>limit || !r.body) {await r.body?.cancel();throw new PublicError('Unexpected public response size ('+description+').');}
      const parts=[];let size=0;
      for await(const chunk of r.body) {size+=chunk.byteLength;check(size<=limit,'Unexpected public response size ('+description+').');parts.push(chunk);}
      return Buffer.concat(parts).toString('utf8');
    }
  } catch(e) {
    if(e instanceof PublicError) throw e;
    throw new PublicError('Official public source unavailable ('+describeNetworkError(e,signal)+').');
  }
}
function avatar(s) {
  if (typeof s !== 'string' || s.length > 2048 || !/^https:\/\/(?:yt3\.ggpht\.com|yt3\.googleusercontent\.com|yt4\.ggpht\.com)\/[A-Za-z0-9_%=./-]+$/.test(s)) return '';
  return s;
}
function identity(id, name, h = '', image = '') {
  check(isUC(id) && validName(name), 'No verified official channel identity.');
  return {id:registryId(id), name:name.trim(), handle:typeof h === 'string' && handle.test(h) ? h : '', youtubeChannelId:id,
    rssUrl:rss(id), avatar:avatar(image), subscribersDisplay:null};
}
function initialData(html) {
  for (const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    const j = /^\s*(?:var\s+ytInitialData|window\["ytInitialData"\]|ytInitialData)\s*=\s*(\{[\s\S]*\})\s*;?\s*$/.exec(m[1]);
    if (j) { try { return JSON.parse(j[1]); } catch { /* unsupported page, never evaluate it */ } }
  }
  return null;
}
function headTags(html) {
  const head = /<head(?:\s[^>]*)?>([\s\S]*?)<\/head\s*>/i.exec(html)?.[1] || '';
  const clean = head.replace(/<!--[\s\S]*?-->|<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  return Array.from(clean.matchAll(/<(meta|link)\b((?:[^"'<>]|"[^"]*"|'[^']*')*)>/gi), m => {
    const tag=Object.create(null);
    for (const a of m[2].matchAll(/\s+([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) tag[a[1].toLowerCase()] = decodeXML(a[2] ?? a[3] ?? a[4]);
    return tag;
  });
}
const maybeRef = s => { try { return parseRef(s); } catch { return null; } };
// Some official channel identity fields still spell the vanity URL with http. Interpret the
// handle only, never navigate to a metadata URL or relax input/redirect validators.
const metadataRef = s => maybeRef(typeof s === 'string' && /^http:\/\/(?:(?:www|m)\.)?youtube\.com\/@/.test(s) ? 'https:' + s.slice(5) : s);
class IdentityConflict extends PublicError {}
export function parseChannelPage(html, raw) {
  const ref = parseRef(raw), tags = headTags(html), meta = initialData(html)?.metadata?.channelMetadataRenderer;
  const links = [meta?.channelUrl, meta?.vanityChannelUrl, ...(Array.isArray(meta?.ownerUrls) ? meta.ownerUrls : []),
    ...tags.filter(t => t.rel === 'canonical' || t.property === 'og:url').map(t => t.href || t.content)].map(metadataRef).filter(Boolean);
  const ids = [...new Set([meta?.externalId,...tags.filter(t => t.itemprop === 'channelId').map(t => t.content), ...links.filter(isUC)].filter(isUC))];
  if (ids.length > 1 || (isUC(ref) && ids.length && ids[0] !== ref)) throw new IdentityConflict('Conflicting official channel identity.');
  const handles = links.filter(h => handle.test(h));
  const matching = handles.find(h => h.normalize().toLowerCase() === ref.normalize().toLowerCase());
  if (!isUC(ref)) {
    check(handles.length, 'No verified official channel handle.');
    if (!matching) throw new IdentityConflict('Conflicting official channel handle.');
  }
  const name = meta?.title || tags.find(t => t.property === 'og:title')?.content;
  return identity(ids[0], name, matching || handles[0], meta?.avatar?.thumbnails?.at(-1)?.url || tags.find(t => t.property === 'og:image')?.content);
}
export function parseRSSIdentity(xml, id) {
  const msg = 'No verified official feed identity.';
  check(isUC(id) && /^\s*(?:<\?xml[^>]*>\s*)?<feed\b/.test(xml) && /<\/feed>\s*$/.test(xml) && !/<!DOCTYPE|<!ENTITY|<!\[CDATA\[/i.test(xml), msg);
  const header = xml.replace(/<!--[\s\S]*?-->/g,'').split(/<entry\b/,1)[0];
  const value = (s, tag) => decodeXML(new RegExp('<'+tag+'>([^<]*)</'+tag+'>').exec(s)?.[1]?.trim() || '');
  const author = /<author>([\s\S]*?)<\/author>/.exec(header)?.[1] || '';
  check([id,id.slice(2)].includes(value(header,'yt:channelId')) && value(author,'uri') === YT + '/channel/' + id, msg);
  return identity(id, value(author,'name') || value(header,'title'));
}
export async function resolveChannel(raw, fetcher = fetch) {
  const ref = parseRef(raw), url = isUC(ref) ? YT+'/channel/'+ref : YT+'/@'+encodeURIComponent(ref.slice(1));
  try { return parseChannelPage(await publicText(url,'html',fetcher),ref); }
  catch (e) { if (!isUC(ref) || e instanceof IdentityConflict) throw e; }
  // A UC ref can be independently verified against the official Atom feed's top-level author, even with zero entries.
  return parseRSSIdentity(await publicText(rss(ref),'xml',fetcher), ref);
}
export function searchCandidates(html) {
  const contents = initialData(html)?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents;
  check(Array.isArray(contents), 'Public channel search results unavailable.');
  const matches = new Map();
  for (const section of contents) for (const item of (Array.isArray(section?.itemSectionRenderer?.contents) ? section.itemSectionRenderer.contents : [])) {
    const c = item?.channelRenderer; if (!c || !isUC(c.channelId)) continue;
    const endpoint=c.navigationEndpoint?.browseEndpoint;
    if (endpoint?.browseId && endpoint.browseId !== c.channelId) continue;
    const name = c.title?.simpleText ?? (Array.isArray(c.title?.runs) ? c.title.runs.map(r=>r?.text || '').join('') : null);
    if (!validName(name)) continue;
    const h = maybeRef(YT+(endpoint?.canonicalBaseUrl || ''));
    matches.set(c.channelId,identity(c.channelId,name,h,c.thumbnail?.thumbnails?.at(-1)?.url));
    if (matches.size >= 12) return [...matches.values()];
  }
  return [...matches.values()];
}
export async function searchChannels(query, fetcher = fetch) {
  return searchCandidates(await publicText(YT+'/results?search_query='+encodeURIComponent(queryValue(query)), 'html',fetcher));
}

function project(c) { return {...identity(c.youtubeChannelId,c.name,c.handle,c.avatar), id:c.id}; }
export function registerChannels(original, resolved) {
  validateDataset(original); const data=structuredClone(original), found = new Map(); let changed=false;
  check(Array.isArray(data.folders) && new Set(data.channels.map(c=>c.youtubeChannelId)).size === data.channels.length, 'Invalid channel registry.');
  for (const r of resolved) {
    let c=data.channels.find(x=>x.youtubeChannelId === r.youtubeChannelId);
    if (!c) {
      check(data.channels.length < 50, 'Public registry has reached its 50-channel limit.');
      c=identity(r.youtubeChannelId,r.name,r.handle,r.avatar); check(!data.channels.some(x=>x.id===c.id),'Registry ID conflict.');
      data.channels.push(c);changed=true;
      let folder=data.folders.find(f=>f.id==='collected');
      if (!folder) data.folders.push(folder={id:'collected',name:'수집 채널',channelIds:[]});
      check(Array.isArray(folder.channelIds), 'Invalid public collection folder.');
      if (!folder.channelIds.includes(c.id)) folder.channelIds.push(c.id);
    } else {
      // Re-registration can fill missing verified identity fields but never replace snapshot metadata.
      const verified=identity(r.youtubeChannelId,r.name,r.handle,r.avatar);
      for(const key of ['handle','avatar']) if((c[key]==null || c[key]==='') && verified[key]) {c[key]=verified[key];changed=true;}
    }
    found.set(c.id,project(c));
  }
  validateDataset(data); return {data, channels:[...found.values()],changed};
}
export function finalizeResult(result,data,now=new Date().toISOString(),collectionFailed=false) {
  if (result.status !== 'collecting') return result;
  validateDataset(data); const attempt=data.autoRefresh?.lastAttemptAt;
  const fresh=!collectionFailed && Date.parse(attempt)>=Date.parse(result.requestedAt) && Date.parse(attempt)<=Date.parse(now);
  const channels=result.channels.map(c=>{
    const reg=data.channels.find(x=>x.id===c.id && x.youtubeChannelId===c.youtubeChannelId);
    const info=data.autoRefresh?.channels?.find(x=>x.id===c.id);
    const all=data.videos.filter(v=>v.channelId===c.id), collected=all.filter(v=>v.rssCheckedAt===attempt && Number.isSafeInteger(v.rssViewCount) && v.rssViewCount>=0);
    const ok=reg && fresh && info?.status==='success' && info.fetchedAt===attempt && collected.length===info.entryCount;
    return {...c,videoCount:all.length,collectionStatus:ok?'success':'error'};
  });
  const count=channels.filter(c=>c.collectionStatus==='success').length;
  const status=count && count===channels.length ? 'complete' : count ? 'partial':'error';
  return {...result,channels,status,completedAt:now,message:status==='complete'?'Public feed collection verified.':status==='partial'?'Some public feeds could not be collected.':'No current public feed collection could be verified.'};
}
async function atomic(file,data) {
  const tmp=file+'.'+randomUUID()+'.tmp';
  try { await writeFile(tmp,JSON.stringify(data,null,2)+'\n',{flag:'wx'}); await rename(tmp,file); }
  finally { await rm(tmp,{force:true}); }
}
const readJson=async file=>JSON.parse(await readFile(file,'utf8'));
// Best-effort handoff only after Pages deployment. The token goes only to GitHub's fixed REST origin.
export async function notifyIssue(event,env,result,fetcher=fetch) {
  const {obj,issueUrl}=envelope(event,env);
  check(result?.issueUrl===issueUrl && result.requestId===obj.requestId,'Mismatched registration receipt.');
  const labels={complete:'수집 완료',partial:'일부 채널만 수집 완료',error:'등록 또는 수집 실패','needs-selection':'검색 완료: 보드에서 채널을 선택하세요'};
  if(!Object.hasOwn(labels,result.status) || !env.GITHUB_TOKEN) return false;
  const api='https://api.github.com/repos/'+REPO+'/issues/'+event.issue.number;
  const site='https://killbin13.github.io/hyorang-topic-board/';
  const send=async (url,method,data)=>{
    const r=await fetcher(url,{method,redirect:'error',credentials:'omit',signal:AbortSignal.timeout(12000),
      headers:{Authorization:'Bearer '+env.GITHUB_TOKEN,Accept:'application/vnd.github+json','Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'},body:JSON.stringify(data)});
    await r.body?.cancel(); return r.ok;
  };
  try {
    const body=`${labels[result.status]}. [보드로 돌아가기](${site}) · [공개 처리 결과](${site}requests/${obj.requestId}.json)`;
    return await send(api+'/comments','POST',{body}) && await send(api,'PATCH',{state:'closed'});
  } catch { return false; }
}
export async function runRegistration(mode,event,env,{dir='.',fetcher=fetch,now=new Date().toISOString()}={}) {
  check(['--prepare','--finalize','--notify'].includes(mode),'Expected --prepare, --finalize or --notify.');
  const {obj,issueUrl,runUrl}=envelope(event,env), requestId=obj.requestId;
  const folder=path.join(dir,'requests'), file=path.join(folder,requestId+'.json'), board=path.join(dir,'board-data.json');
  let previous; try { previous=await readJson(file); } catch(e){ if(e.code!=='ENOENT') throw e; }
  if(previous) check(previous.issueUrl===issueUrl && previous.requestId===requestId,'Request ID belongs to a different issue.');
  if(mode==='--notify') {
    check(previous,'No published registration receipt.');
    if(!await notifyIssue(event,env,previous,fetcher)) console.warn('Issue handoff skipped or unavailable. Published data is unchanged.');
    return previous;
  }
  if(mode==='--finalize') {
    check(previous,'No prepared registration receipt.');
    if(previous.status!=='collecting') return previous;
    check(previous.runUrl===runUrl,'Receipt belongs to another workflow run.');
    const done=finalizeResult(previous,await readJson(board),now,env.HYORANG_COLLECTION_FAILED==='true'); await atomic(file,done); return done;
  }
  if(previous) { check(previous.status!=='collecting' || previous.runUrl===runUrl,'Request is being collected by another workflow run.'); return previous; }
  let result={schemaVersion:1,requestId,action:obj.action==='search'?'search':'register',status:'error',requestedAt:now,completedAt:now,issueUrl,runUrl,channels:[],candidates:[],message:''};
  let updated;
  try {
    const req=request(obj);
    if(req.action==='search') {
      const candidates=await searchChannels(req.query,fetcher);
      Object.assign(result,{status:'needs-selection',candidates,message:candidates.length?'Select a verified channel candidate to register.':'No channel candidates found. Try an official channel URL.'});
    } else {
      const resolved=[]; for(const ref of req.channels) resolved.push(await resolveChannel(ref,fetcher));
      const original=await readJson(board), {data,channels,changed}=registerChannels(original,resolved);
      if(changed) updated=data;
      const pending=channels.map(c=>({...c,videoCount:data.videos.filter(v=>v.channelId===c.id).length,collectionStatus:'pending'}));
      Object.assign(result,{status:'collecting',channels:pending,completedAt:null,message:'Channel registered; current public feed collection is pending.'});
    }
  } catch(e) {
    result.message=e instanceof PublicError ? e.message : 'Registration could not be verified. Registry unchanged.';
    if(process.env.GITHUB_ACTIONS==='true') console.warn('Registration: '+result.message);
  }
  await mkdir(folder,{recursive:true});
  if(updated) await atomic(board,updated);
  await atomic(file,result); return result;
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const env=process.env; check(process.argv.length===3 && env.GITHUB_EVENT_PATH,'Missing registration event.');
    const r=await runRegistration(process.argv[2],await readJson(env.GITHUB_EVENT_PATH),env);
    if(env.GITHUB_OUTPUT) await appendFile(env.GITHUB_OUTPUT,`status=${r.status}\nrequest_id=${r.requestId}\nneeds_refresh=${r.status==='collecting'}\n`);
    console.log('Channel request: '+r.status);
  } catch(e) { console.error(e instanceof PublicError ? e.message : 'Registration worker failed.'); process.exitCode=1; }
}
