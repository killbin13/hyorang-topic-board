/* No account credentials or third-party client libraries. This module also runs in node:test. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ChannelRegistration = api;
})(globalThis, function () {
  'use strict';
  const repo = 'https://github.com/killbin13/hyorang-topic-board';
  const uc = /^UC[A-Za-z0-9_-]{22}$/;
  const rid = /^[a-f0-9]{32}$/;
  const handle = /^@[\p{L}\p{M}\p{N}_.·-]{1,80}$/u;
  const canonical = id => 'https://www.youtube.com/channel/' + id;
  function ref(input) {
    const s = String(input).trim();
    if (uc.test(s)) return canonical(s);
    if (handle.test(s)) return s.normalize('NFC');
    // Match the raw authority/path before decoding: URL normalization can hide explicit ports or ../ segments.
    const match = /^https:\/\/(?:(?:www|m)\.)?youtube\.com\/(channel\/UC[A-Za-z0-9_-]{22}|@[^/?#\\\s]+)\/?$/i.exec(s);
    if (match) {
      if (match[1].startsWith('channel/') && uc.test(match[1].slice(8))) return canonical(match[1].slice(8));
      let h; try { h = decodeURIComponent(match[1]); } catch {}
      if (typeof h === 'string' && handle.test(h)) return h.normalize('NFC');
    }
    throw new Error('YouTube @핸들, 공식 채널 URL 또는 UC 채널 ID를 입력해 주세요. 영상 주소와 쿼리·조각은 사용할 수 없습니다.');
  }
  function request(action, input, requestId) {
    if (!rid.test(requestId)) throw new Error('요청 ID 형식 오류');
    const base = {schemaVersion: 1, requestId, action};
    if (action === 'search') {
      const query = String(input).trim();
      if (!query || [...query].length > 80 || /[\x00-\x1f\x7f]/.test(query)) throw new Error('검색할 채널 이름을 1~80자로 입력해 주세요.');
      return {...base, query};
    }
    if (action !== 'register' || !Array.isArray(input) || !input.length || input.length > 5) throw new Error('요청마다 채널을 1~5개 입력해 주세요.');
    return {...base, channels: [...new Set(input.map(ref))]};
  }
  function issueUrl(payload) {
    const p = request(payload.action, payload.action === 'search' ? payload.query : payload.channels, payload.requestId);
    const url = new URL(repo + '/issues/new');
    url.searchParams.set('title', '[채널 ' + (p.action === 'search' ? '검색' : '등록') + '] ' + p.requestId);
    url.searchParams.set('body', 'HYORANG_CHANNEL_REQUEST_V1\n```json\n' + JSON.stringify(p, null, 2) + '\n```');
    return url.href;
  }
  function lookupUrl(action,input) {
    if(action==='register'){const value=ref(input);return value[0]==='@'?'https://www.youtube.com/@'+encodeURIComponent(value.slice(1)):value;}
    const p=request(action,input,'0'.repeat(32)),url=new URL('https://www.youtube.com/results');url.searchParams.set('search_query',p.query);return url.href;
  }
  function findPending(records,payload,folderId) {
    const key=p=>p.action==='search'?JSON.stringify(['search',p.query]):JSON.stringify(['register',p.channels.map(s=>s[0]==='@'?s.normalize('NFC').toLowerCase():s).sort()]);
    const wanted=key(payload),matches=records.filter(r=>{try{return !r.terminal&&r.folderId===folderId&&key(r.payload)===wanted;}catch{return false;}});
    return matches.find(r=>r.opened)||matches[0]||null;
  }
  function newId() { return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2,'0')).join(''); }
  function findPublished(input, data) {
    const s = ref(input);
    const matches = data.channels.filter(c => (s[0] === '@' ? typeof c.handle === 'string' && c.handle.normalize('NFC').toLowerCase() === s.toLowerCase() : uc.test(c.youtubeChannelId) && canonical(c.youtubeChannelId) === s) && (data.videos.some(v => v.channelId === c.id) || data.autoRefresh?.channels?.some(row=>row.id===c.id && row.status==='success' && row.entryCount===0 && row.fetchedAt===data.autoRefresh.lastAttemptAt)));
    return matches.length === 1 ? matches[0] : null;
  }
  function mergePublic(local, next, seed) {
    const seen = new Map((local.publicFolderSnapshot || seed.folders).map(f => [f.id, f.channelIds]));
    for (const pub of next.folders) {
      const f = local.folders.find(x => x.id === pub.id), previous = seen.get(pub.id);
      if (!f && !previous) local.folders.push({...pub, channelIds: [...pub.channelIds]});
      else if (f && pub.id === 'collected') {
        for (const id of pub.channelIds) if (!(previous || []).includes(id) && !f.channelIds.includes(id)) f.channelIds.push(id);
      }
      // Keep tombstones if an older dataset is imported later.
      seen.set(pub.id, [...new Set([...(previous || []), ...pub.channelIds])]);
    }
    local.publicFolderSnapshot = Array.from(seen, ([id,channelIds]) => ({id,channelIds}));
  }
  function resultFor(p, value) {
    if (!value || value.schemaVersion !== 1 || value.requestId !== p.requestId || value.action !== p.action ||
      !(p.action === 'search' ? ['needs-selection','error'] : ['collecting','complete','partial','error']).includes(value.status)) throw new Error('요청과 일치하는 공개 결과를 확인할 수 없습니다.');
    const rows = value.channels || [], candidates = value.candidates || [];
    if (!Array.isArray(rows) || !Array.isArray(candidates) || rows.length > 5 || candidates.length > 100) throw new Error('채널 결과 형식 오류');
    if (rows.some(c => !c || !uc.test(c.youtubeChannelId) || typeof c.id !== 'string' || !c.id || typeof c.name !== 'string') || candidates.some(c => !c || !uc.test(c.youtubeChannelId) || typeof c.name !== 'string' || !c.name.trim())) throw new Error('공개 채널 정보를 확인할 수 없습니다.');
    if (value.status === 'complete' && (!rows.length || rows.some(c => c.collectionStatus !== 'success'))) throw new Error('수집 성공 기록이 없습니다.');
    const link = (s, type) => typeof s === 'string' && s.startsWith(repo + '/' + type + '/') && /^\d+$/.test(s.slice((repo+'/'+type+'/').length)) ? s : '';
    return {status:value.status, requestedAt:value.requestedAt||null, message: typeof value.message === 'string' ? value.message.slice(0,1000) : '', channels:rows.map(c=>({id:c.id,name:c.name,youtubeChannelId:c.youtubeChannelId,collectionStatus:c.collectionStatus,videoCount:Number.isInteger(c.videoCount)&&c.videoCount>=0?c.videoCount:null})), candidates:candidates.map(c=>({name:c.name,handle:typeof c.handle==='string'?c.handle:'',youtubeChannelId:c.youtubeChannelId})), issueUrl:link(value.issueUrl,'issues'),runUrl:link(value.runUrl,'actions/runs')};
  }
  // Resolve only actual board IDs, never synthesize a channel/record to approximate a completion.
  function reconcile(result, board, target) {
    const successes = result.channels.filter(c=>c.collectionStatus === 'success');
    const verified = successes.filter(c=>{
      if (!board.channels.some(ch=>ch.id === c.id && ch.youtubeChannelId === c.youtubeChannelId)) return false;
      const count=board.videos.filter(v=>v.channelId===c.id).length;
      if (count>0) return c.videoCount===null || count>=c.videoCount;
      const stats=board.autoRefresh?.channels?.find(row=>row.id===c.id);
      return c.videoCount===0 && stats?.status==='success' && stats.entryCount===0 && stats.fetchedAt===board.autoRefresh.lastAttemptAt && Date.parse(stats.fetchedAt)>=Date.parse(result.requestedAt);
    });
    if (verified.length !== successes.length) return false;
    if (target) for (const c of verified) if (!target.channelIds.includes(c.id)) target.channelIds.push(c.id);
    return true;
  }
  async function getJSON(relative, maxSize) {
    const url = new URL(relative, location.href); url.searchParams.set('_', String(Date.now()));
    const controller = new AbortController(), timer = setTimeout(()=>controller.abort(),15000);
    try {
      const res = await fetch(url, {cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:controller.signal});
      if (!res.ok) throw Object.assign(new Error('HTTP ' + res.status), {status:res.status});
      const text = await res.text(); if (text.length > maxSize) throw new Error('공개 파일 크기 제한');
      return JSON.parse(text);
    } finally { clearTimeout(timer); }
  }
  return {ref,request,issueUrl,newId,findPublished,mergePublic,resultFor,reconcile,getJSON,canonical,lookupUrl,findPending};
});
