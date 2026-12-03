/* Shared by the browser and the GitHub Actions worker. Does not perform network I/O. */
(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ResearchRequest = factory();
})(globalThis, function() {
  'use strict';
  const PREFIX = 'HYORANG_RESEARCH_REQUEST_V1', repo = 'https://github.com/killbin13/hyorang-topic-board';
  const rid = s => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s);
  const vid = s => typeof s === 'string' && /^[A-Za-z0-9_-]{11}$/.test(s);
  const uc = s => typeof s === 'string' && /^UC[A-Za-z0-9_-]{22}$/.test(s);
  const bad = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
  function need(ok, msg) { if (!ok) throw new Error(msg || '공개 데이터 형식을 확인할 수 없습니다.'); }
  function shape(o, allowed, required=allowed) {
    need(o && [Object.prototype,null].includes(Object.getPrototypeOf(o)) && Reflect.ownKeys(o).every(k => allowed.includes(k) && 'value' in Object.getOwnPropertyDescriptor(o,k)) && required.every(k=>Object.hasOwn(o,k)));
  }
  function query(raw) {
    const msg='URL이나 인증 정보 없이 공개할 검색어를 2~80자로 입력해 주세요.';
    need(typeof raw === 'string' && raw.length <= 240 && !bad.test(raw),msg);
    const q=raw.trim(), s=q.normalize('NFKC');
    need([...q].length>=2 && [...q].length<=80 && !/[<>\\@]/.test(s) && !/(?:\/\/|\b[a-z][\w+.-]*:\/|\b(?:mailto|data|javascript):|\bwww\.|\b(?:[a-z\d-]+\.)+[a-z]{2,}\b|\b(?:\d{1,3}\.){3}\d{1,3}\b)/i.test(s) && !/(?:\b(?:bearer|basic)\s+\S|(?:password|passwd|secret|token|api[_ -]?key|authorization|cookie|비밀번호|암호)\s*[:=]|\b(?:github_pat_|gh[pousr]_|sk-|AIza|AKIA)[A-Za-z0-9_-]{8,}|\beyJ[\w-]+\.eyJ[\w-]+\.)/i.test(s),msg);
    return q;
  }
  function create(raw,id) {need(rid(id),'요청 ID 형식 오류'); return {version:1,type:'video-search',query:query(raw),requestId:id};}
  function payload(o) { shape(o,['version','type','query','requestId']); need(o.version===1 && o.type==='video-search'); const p=create(o.query,o.requestId); need(p.query===o.query); return p; }
  function body(o) {const fence=String.fromCharCode(96).repeat(3);return PREFIX+'\n'+fence+'json\n'+JSON.stringify(payload(o),null,2)+'\n'+fence;}
  function issueUrl(o) {const b=body(o), u=new URL(repo+'/issues/new');u.searchParams.set('title','[공개 영상 검색] '+o.requestId);u.searchParams.set('body',b);return u.href;}
  function receiptPath(id) {need(rid(id));return 'research-requests/'+id+'.json';}
  const iso=s=>typeof s==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(s) && Number.isFinite(Date.parse(s));
  const errors=['공개 YouTube 검색 결과를 확인하지 못했습니다.','공개 영상 보관 한도(500개)에 도달했습니다.'];
  function resultFor(o,r) {const p=payload(o),keys=['version','requestId','query','status','completedAt','videoIds'];shape(r,[...keys,'error'],keys);
    need(r.version===1 && r.requestId===p.requestId && r.query===p.query && iso(r.completedAt) && ['error','success'].includes(r.status));
    need(Array.isArray(r.videoIds) && r.videoIds.length<=20 && Array.from(r.videoIds).every(vid) && new Set(r.videoIds).size===r.videoIds.length);
    need(r.status==='error'?r.videoIds.length===0 && errors.includes(r.error):!Object.hasOwn(r,'error'));
    return {version:1,requestId:p.requestId,query:p.query,status:r.status,completedAt:r.completedAt,videoIds:[...r.videoIds],...(r.status==='error'?{error:r.error}:{})};
  }
  const fields='id title channelId channelName youtubeChannelId youtubeUrl thumbnail publishedAt publishedAtText views viewsText rssViewCount rssCheckedAt researchMultiplier researchBaselineViewCount researchSampleSize researchScoreAsOf format durationSeconds isLiveContent sourceSource'.split(' ');
  const text=(s,max)=>typeof s==='string' && s===s.trim() && s.length>0 && s.length<=max && !bad.test(s);
  const count=n=>Number.isSafeInteger(n) && n>=0;
  function video(v) {
    shape(v,fields);need(vid(v.id) && uc(v.youtubeChannelId) && typeof v.channelId==='string' && /^yt-[0-9a-f]{24}$/.test(v.channelId) && text(v.title,999) && text(v.channelName,180));
    need(v.sourceSource==='youtube-public-search' && ['unknown','short','long'].includes(v.format) && (v.isLiveContent===null || typeof v.isLiveContent==='boolean'));
    need([v.publishedAt,v.rssCheckedAt,v.researchScoreAsOf].every(s=>s===null || iso(s)) && [v.publishedAtText,v.viewsText].every(s=>s===null || text(s,200)));
    need([v.views,v.rssViewCount,v.durationSeconds].every(n=>n===null || count(n)) && v.views===v.rssViewCount && (v.views===null)===(v.rssCheckedAt===null));
    const n=v.researchSampleSize,b=v.researchBaselineViewCount,m=v.researchMultiplier;
    need(count(n) && n<=15 && (b===null?n===0:n>0 && Number.isFinite(b) && b>=0 && b<=Number.MAX_SAFE_INTEGER));
    need(m===null?v.researchScoreAsOf===null:v.views!==null && n>=5 && b>0 && Number.isFinite(m) && m===Math.round(v.views/b*10000)/10000 && v.researchScoreAsOf===v.rssCheckedAt);
    // URLs from storage never enter the page. Reconstruct every outgoing link and image from validated IDs.
    return {...Object.fromEntries(fields.map(k=>[k,v[k]])),youtubeUrl:'https://www.youtube.com/watch?v='+v.id,thumbnail:'https://i.ytimg.com/vi/'+v.id+'/hqdefault.jpg'};
  }
  function catalog(input) {shape(input,['version','updatedAt','videos']);need(input.version===1 && (input.updatedAt===null || iso(input.updatedAt)) && Array.isArray(input.videos) && input.videos.length<=500);const videos=Array.from(input.videos,video);need(new Set(videos.map(v=>v.id)).size===videos.length);return {version:1,updatedAt:input.updatedAt,videos};}
  return Object.freeze({PREFIX,create,body,issueUrl,receiptPath,resultFor,catalog});
});
