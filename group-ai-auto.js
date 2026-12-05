/* Local metadata only. The existing title and caption stores own all jobs and results. */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./analysis-format.js') : root.AnalysisFormat);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GroupAIAuto = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (format) {
  'use strict';
  const KEY = 'hyorang-group-ai-auto-v1';
  const MAX_RAW = 1500000, MAX_GROUPS = 500, MAX_MEMBERS = 30000;
  const plain = v => v && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
  const exact = (v, keys) => plain(v) && Object.keys(v).length === keys.length && keys.every(k => Object.prototype.hasOwnProperty.call(v, k));
  const token = v => typeof v === 'string' && /^[A-Za-z0-9._:-]{1,160}$/.test(v) && !['__proto__','prototype','constructor'].includes(v);
  const videoId = v => token(v) && /^[A-Za-z0-9_-]{11}$/.test(v);
  const fp = v => typeof v === 'string' && /^[0-9a-f]{16}$/.test(v);
  const time = v => typeof v === 'string' && v.length === 24 && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
  const nullable = (v, fn) => v === null || fn(v);
  const knownStatus = v => ['queued','processing','paused','cancelled','completed','done','error'].includes(v);
  function check(ok, message) { if (!ok) throw new Error(message || 'Invalid group automation data.'); }
  const fresh = () => ({version:2, enabled:false, initialized:false, routineId:null, lastSyncedAt:null, groups:[]});
  const legacyGroup = id => ({id, memberIds:[], fingerprint:null, attempt:null, lastChangedAt:null, lastAddedCount:0,
    titleJobId:null, titleOwned:false, titleFingerprint:null, titleStatus:'baseline', titleError:null, contentError:null});
  const blank = id => ({...legacyGroup(id), observedIds:[], pendingFormatIds:[]});
  const deltaGroup = id => ({...blank(id), pendingTitleIds:[], pendingContentIds:[]});
  const MAX_TITLE_CHUNK = 60;
  const sortedIds = a => Array.isArray(a) && a.length <= MAX_MEMBERS && a.every((v,i) => videoId(v) && (!i || v > a[i-1]));
  function valid(s) {
    if (!exact(s, Object.keys(fresh())) || ![1,2,3].includes(s.version) || typeof s.enabled !== 'boolean' || typeof s.initialized !== 'boolean' ||
        !nullable(s.routineId, token) || (s.enabled && !(s.routineId && s.initialized)) || !nullable(s.lastSyncedAt, time) ||
        !Array.isArray(s.groups) || s.groups.length > MAX_GROUPS || (!s.initialized && s.groups.length)) return false;
    const ids = new Set(); let size = 0;
    return s.groups.every(r => {
      if (!exact(r, Object.keys((s.version===1 ? legacyGroup : s.version===2 ? blank : deltaGroup)(''))) || !token(r.id) || ids.has(r.id) || !sortedIds(r.memberIds)) return false;
      if (s.version>=2) {
        if (!sortedIds(r.observedIds) || !sortedIds(r.pendingFormatIds)) return false;
        const seen=new Set(r.observedIds), eligible=new Set(r.memberIds);
        if (!r.memberIds.every(id=>seen.has(id)) || !r.pendingFormatIds.every(id=>seen.has(id) && !eligible.has(id))) return false;
        if (s.version===3 && (r.attempt!==null || ![r.pendingTitleIds,r.pendingContentIds].every(a=>sortedIds(a) && a.every(id=>seen.has(id))))) return false;
      }
      ids.add(r.id); size += s.version===1 ? r.memberIds.length : r.observedIds.length;
      return size <= MAX_MEMBERS &&
        nullable(r.fingerprint,fp) && nullable(r.attempt,fp) && nullable(r.titleFingerprint,fp) && nullable(r.lastChangedAt,time) &&
        Number.isInteger(r.lastAddedCount) && r.lastAddedCount >= 0 && r.lastAddedCount <= MAX_MEMBERS && nullable(r.titleJobId,token) &&
        typeof r.titleOwned === 'boolean' && (!r.titleOwned || !!r.titleJobId) &&
        (knownStatus(r.titleStatus) || ['baseline','empty','scope-too-large','retry'].includes(r.titleStatus)) &&
        [null,'scope-too-large','title-queue-error'].includes(r.titleError) && [null,'content-queue-error'].includes(r.contentError);
    });
  }
  // Two 32-bit accumulators over sorted, unambiguously delimited public fields; no labels or raw titles in storage.
  function digest(rows) {
    let a = 2166136261, b = 5381;
    for (const r of rows) { const s = JSON.stringify([r.id,r.title,r.channelId]); for (let i=0; i<s.length; i++) {
      const c=s.charCodeAt(i); a=Math.imul(a ^ c,16777619); b=Math.imul(b,33) ^ c;
    }}
    return [a,b].map(x => (x>>>0).toString(16).padStart(8,'0')).join('');
  }
  function groupsFrom(input) {
    check(Array.isArray(input) && input.length <= MAX_GROUPS); let size = 0; const groups = new Map();
    for (const g of input) {
      check(plain(g) && token(g.id) && !groups.has(g.id) && Array.isArray(g.videos));
      size += g.videos.length; check(size <= MAX_MEMBERS, 'Group membership exceeds storage limit.');
      const rows = new Map(), kinds=new Map(), privateIds=new Set(), excluded = new Set();
      for (const v of g.videos) {
        check(plain(v) && videoId(v.id) && typeof v.title === 'string' && v.title.trim() && v.title.length <= 2048);
        check(v.channelId == null || (typeof v.channelId === 'string' && v.channelId.length <= 160));
        if(v.isPrivate===true || v.private===true || v.privacyStatus==='private' || v.visibility==='private') {privateIds.add(v.id);continue;}
        if (v.isLiveContent===true || v.live===true) excluded.add(v.id);
        const kind=format.classify(v), prior=kinds.get(v.id);
        // A duplicate row cannot override an explicit Shorts or private marker.
        if (prior==='short' || (prior==='long' && kind!=='short')) continue;
        kinds.set(v.id,kind);
        if (kind!=='long') {rows.delete(v.id);continue;}
        const row = {id:v.id,title:v.title.trim(),channelId:v.channelId?.trim() || null};
        // Only the public fields consumed by TitleAI.makeSnapshot may cross the adapter boundary.
        for (const k of ['researchMultiplier','providerMultiplier','views','rssViewCount','youtubeViewCountAtCheck']) if (Number.isFinite(v[k])) row[k]=v[k];
        for (const k of ['channelName','researchScoreAsOf','scoreAsOf','rssCheckedAt','youtubeMetadataCheckedAt','publishedAt']) if (typeof v[k]==='string' && v[k].length<=256) row[k]=v[k];
        row.format='long';
        if (Number.isFinite(v.durationSeconds) && v.durationSeconds>=0) row.durationSeconds=v.durationSeconds;
        if (typeof v.isLiveContent==='boolean') row.isLiveContent=v.isLiveContent;
        rows.set(v.id,Object.freeze(row));
      }
      for (const id of privateIds) {rows.delete(id);kinds.delete(id);}
      const observedIds=Array.from(kinds.keys()).sort(), unknown=observedIds.filter(id=>kinds.get(id)==='unknown');
      const ids=Array.from(rows.keys()).sort(), videos=Object.freeze(ids.map(id=>rows.get(id)));
      groups.set(g.id,{ids, observedIds, unknown, excluded, key:digest(videos), payload:Object.freeze({id:g.id,videos})});
    }
    return groups;
  }
  function titleMode(n) { return !n ? 'empty' : n>60 ? 'scope-too-large' : 'baseline'; }
  function titleResultVerified(j) {
    // The real TitleAI.complete() writes this result/report pair after evidence validation.
    // Inspect structural metadata only: no result bodies, quotes or notes enter this detector.
    return time(j.completedAt) && j.analysis?.schemaVersion===1 &&
      ['youtube-titles','youtube-title-thumbnails'].includes(j.analysis.sourceKind) &&
      ['aside-title-analysis','chatgpt-title-analysis'].includes(j.report?.method) &&
      j.report.videoCount===j.snapshot.rows.length;
  }
  function publicTitleRow(v) {
    return v && videoId(v.id) && typeof v.title==='string' && v.title.trim() &&
      v.isPrivate!==true && v.private!==true && v.privacyStatus!=='private' && v.visibility!=='private' &&
      (v.youtubeUrl==null || v.youtubeUrl==='https://www.youtube.com/watch?v='+v.id);
  }
  function create({storage,getGroups,title,content,isContentEnabled=()=>true,incrementalTitle=false,now=Date.now,withLock=fn=>Promise.resolve().then(fn)}) {
    const stamp=()=>new Date(now()).toISOString();
    function read() {
      try { const raw=storage.getItem(KEY); if (raw==null) return {raw,s:fresh()};
        check(typeof raw==='string' && raw.length<=MAX_RAW); const s=JSON.parse(raw); check(valid(s) && (s.version!==3 || incrementalTitle===true)); return {raw,s};
      } catch { throw new Error('Group automation storage is corrupt or unsafe and is read-only.'); }
    }
    function save({raw,s}) {
      check(valid(s)); const next=JSON.stringify(s); check(next.length<=MAX_RAW,'Group automation storage limit exceeded.');
      check(storage.getItem(KEY)===raw,'Group settings changed during sync; retry.'); storage.setItem(KEY,next); return next;
    }
    function baseline(id,g,old) {
      const r=blank(id); r.memberIds=g.ids; r.observedIds=g.observedIds; r.fingerprint=g.key; r.titleStatus=titleMode(g.ids.length);
      if (incrementalTitle===true && r.titleStatus==='scope-too-large') r.titleStatus='baseline';
      if (r.titleStatus==='scope-too-large') r.titleError=r.titleStatus;
      // A prior mixed-format snapshot stays in TitleAI history, but cannot be labeled current.
      if (old && old.titleFingerprint===g.key && old.titleJobId && !old.attempt && !old.titleError && r.titleStatus==='baseline') {
        for (const k of ['titleJobId','titleOwned','titleStatus','titleFingerprint','lastChangedAt','lastAddedCount']) r[k]=old[k];
      }
      return r;
    }
    function rebase(s,groups) {
      const old=new Map(s.groups.map(r=>[r.id,r]));
      s.groups=Array.from(groups,([id,g])=>baseline(id,g,old.get(id))); s.version=2;
    }
    function configure(input) {
      check(plain(input) && Object.keys(input).every(k=>k==='enabled'||k==='routineId') && typeof input.enabled==='boolean');
      const id=input.routineId ?? null; check(nullable(id,token) && (!input.enabled || id),'An existing routine ID is required.');
      const tx=read(), s=tx.s;
      if (input.enabled && (!s.initialized || s.version===1)) {rebase(s,groupsFrom(getGroups()));s.initialized=true;}
      // A disabled v1 store is left intact until we can baseline against a ready source.
      s.enabled=input.enabled; s.routineId=id; save(tx); return status();
    }
    function contentIndex() {
      const out=new Map(), priority={cancelled:0,done:1,unavailable:2,paused:3,queued:4,processing:5,verified:6};
      const jobs=content.jobs(), results=content.list(); check(Array.isArray(jobs) && Array.isArray(results));
      for (const j of jobs) { check(Array.isArray(j.entries)); for (const e of j.entries) {
        check(videoId(e.videoId)); const st=Object.hasOwn(priority,e.status) && e.status!=='verified' ? e.status : 'cancelled';
        if (!out.has(e.videoId) || priority[st]>priority[out.get(e.videoId)]) out.set(e.videoId,st);
      }}
      // ContentAI.list() exposes only verified results; never inspect or copy analysis text.
      for (const v of results) if (videoId(v.videoId) && (!v.verification || v.verification==='caption-quotes-checked')) out.set(v.videoId,'verified');
      return out;
    }
    function titleIndex() { const jobs=title.jobs(); check(Array.isArray(jobs)); return new Map(jobs.map(j=>[j.id,knownStatus(j.status)?j.status:'error'])); }
    function titleCoverage() {
      const jobs=title.jobs(); check(Array.isArray(jobs));
      const covered=new Set(), exactByJob=new Map(), active=new Map();
      for(const j of jobs) {
        const snap=j?.snapshot;
        if (!token(j?.id) || snap?.sourceKind!=='youtube-titles' || !Array.isArray(snap.rows) || !snap.rows.length) continue;
        const pending=['queued','processing','paused'].includes(j.status);
        if (!pending && !(j.status==='completed' && titleResultVerified(j))) continue;
        const ids=new Set(), rejected=new Set();
        for (const v of snap.rows) {
          if(publicTitleRow(v)) ids.add(v.id); else if(videoId(v?.id)) rejected.add(v.id);
        }
        for (const id of rejected) ids.delete(id);
        for (const id of ids) covered.add(id);
        if (pending) active.set(j.id,{status:j.status,ids});
        if (ids.size===snap.rows.length) exactByJob.set(j.id,{status:j.status,ids});
      }
      return {covered,exactByJob,active};
    }
    function viewOf(r,ids,ti,ci) {
      const t=r.titleStatus==='retry' ? 'retry' : ti.get(r.titleJobId)||r.titleStatus;
      let contentDone=0,contentPending=0,contentUnavailable=0,contentPaused=0;
      for (const id of ids) { const st=ci.get(id); if (st==='verified') contentDone++; else if (st==='unavailable') contentUnavailable++; else if (st==='paused') contentPaused++; else if (st==='queued'||st==='processing') contentPending++; }
      return Object.freeze({memberCount:ids.length,titleJobId:r.titleJobId,titleStatus:t,titleError:r.titleError,error:r.titleError||r.contentError,
        lastAddedCount:r.lastAddedCount,lastChangedAt:r.lastChangedAt,contentDone,contentPending,contentUnavailable,contentPaused,
        ...(incrementalTitle===true?{titleDeltaCount:r.pendingTitleIds?.length||0}:{})});
    }
    function stats(s) { return {enabled:s.enabled,initialized:s.initialized,routineId:s.routineId,groupCount:s.groups.length,lastSyncedAt:s.lastSyncedAt,
      pendingTitleCount:0,pendingContentCount:0,pausedCount:0,unavailableCount:0,errorCount:0}; }
    function status() {
      let out=stats(fresh());
      try { const {s}=read(); out=stats(s); if (s.groups.length) {
        if (s.version===1) rebase(s,groupsFrom(getGroups())); // preview only
        const ci=contentIndex(), ti=titleIndex(), ids=new Set(), jobs=new Set();
        // A retry intentionally keeps the older committed baseline. Count current pending members, not that baseline.
        const live=s.groups.some(r=>r.attempt) ? groupsFrom(getGroups()) : null;
        for (const r of s.groups) { if(r.titleJobId) jobs.add(r.titleJobId); if(r.titleError||r.contentError) out.errorCount++; for(const id of (r.attempt && live ? live.get(r.id)?.ids || [] : r.memberIds)) ids.add(id); }
        if (s.version===3) {
          const titleDelta=new Set(s.groups.flatMap(r=>r.pendingTitleIds)); out.titleDeltaCount=titleDelta.size;
          for (const [id,j] of titleCoverage().active) if ([...j.ids].some(v=>ids.has(v))) jobs.add(id);
        } else if(incrementalTitle===true) out.titleDeltaCount=0;
        for(const id of jobs){const t=ti.get(id); if(t==='queued'||t==='processing') out.pendingTitleCount++; else if(t==='paused') out.pausedCount++; else if(t==='error') out.errorCount++;}
        for(const id of ids){const c=ci.get(id); if(c==='queued'||c==='processing') out.pendingContentCount++; else if(c==='paused') out.pausedCount++; else if(c==='unavailable') out.unavailableCount++;}
      }} catch { out.errorCount++; } return Object.freeze(out);
    }
    function view(id) {
      if(!token(id)) return null;
      try { const {s}=read(); if(s.version===1 && s.initialized) rebase(s,groupsFrom(getGroups()));
        const r=s.groups.find(x=>x.id===id); if(!r) return null;
        const g=getGroups().find(x=>x.id===id); if(!g) return null;
        const ids=groupsFrom([g]).get(id).ids; return viewOf(r,ids,titleIndex(),contentIndex());
      } catch { return null; }
    }
    function syncIncremental(tx,groups,canEnqueueContent) {
      const s=tx.s, old=new Map(s.groups.map(r=>[r.id,r])), at=stamp();
      const next=[];
      for(const [id,g] of groups) {
        const prior=old.get(id), r={...deltaGroup(id),...prior}; next.push(r);
        const seen=new Set(r.observedIds), waiting=new Set(r.pendingFormatIds);
        const available=new Set([...g.ids,...g.unknown]);
        const added=g.ids.filter(v=>!seen.has(v)||waiting.has(v));
        const merge=(prior,more,accept)=>[...new Set([...prior,...more])].filter(accept).sort();
        // Dropped/private/Shorts rows are not eligible for replay. A still-public but
        // temporarily unknown row remains staged until public long-form is reconfirmed.
        r.pendingTitleIds=merge(r.pendingTitleIds,added,v=>available.has(v));
        r.pendingContentIds=canEnqueueContent() ?
          merge(r.pendingContentIds,added,v=>available.has(v)&&!g.excluded.has(v)) : [];
        r.pendingFormatIds=g.unknown.filter(v=>!seen.has(v)||waiting.has(v));
        r.memberIds=g.ids; r.observedIds=g.observedIds; r.fingerprint=g.key; r.attempt=null;
        if (added.length) {r.lastChangedAt=at; r.lastAddedCount=added.length;}
        if (s.version===2 || !prior) {
          // Keep history references, but a legacy full-scope retry/block is not a delta.
          if (['retry','scope-too-large'].includes(r.titleStatus) || !r.titleJobId) r.titleStatus=g.ids.length?'baseline':'empty';
          r.titleError=null; r.contentError=null;
        } else if (!r.titleJobId && !r.titleError) r.titleStatus=g.ids.length?'baseline':'empty';
      }
      s.groups=next; s.version=3; s.lastSyncedAt=at;
      // Commit detection before side effects. A crash after enqueue can then reconcile
      // against persisted queue rows; a failed staging write cannot create any jobs.
      tx.raw=save(tx);
      const stage=JSON.stringify(s);
      const needTitle=next.filter(r=>r.pendingTitleIds.length);
      if (needTitle.length) {
        let target;
        const clearCovered=index=>{
          for (const r of needTitle) {
            r.pendingTitleIds=r.pendingTitleIds.filter(v=>!index.covered.has(v));
            if (!r.pendingTitleIds.length && r.titleError) {
              r.titleError=null;
              r.titleStatus=r.titleJobId ? index.exactByJob.get(r.titleJobId)?.status||'baseline' : r.memberIds.length?'baseline':'empty';
            }
          }
        };
        try {
          clearCovered(titleCoverage());
          // One new snapshot per sync bounds queue churn; the remainder is durable.
          for (const r of needTitle) {
            const g=groups.get(r.id), pending=new Set(r.pendingTitleIds);
            const rows=g.payload.videos.filter(v=>pending.has(v.id)).slice(0,MAX_TITLE_CHUNK);
            if (!rows.length) continue;
            target=r;
            check(typeof title.enqueueIncremental==='function','A non-superseding incremental title adapter is required.');
            const job=title.enqueueIncremental(Object.freeze({id:r.id,videos:Object.freeze(rows)}));
            const index=titleCoverage(), exact=index.exactByJob.get(job?.id);
            check(exact && exact.ids.size===rows.length && rows.every(v=>exact.ids.has(v.id)), 'Title queue did not acknowledge exactly the public delta.');
            r.titleJobId=job.id;r.titleOwned=false;r.titleFingerprint=digest(rows);r.titleStatus=exact.status;r.titleError=null;
            clearCovered(index); break;
          }
        } catch {
          for (const r of target?[target]:needTitle) if(r.pendingTitleIds.length) {r.titleStatus='retry';r.titleError='title-queue-error';}
        }
      }
      let ci;
      for(const r of next) {
        r.contentError=null;
        if(!canEnqueueContent()) {r.pendingContentIds=[];continue;}
        if(!r.pendingContentIds.length) continue;
        try {
          ci=ci||contentIndex();
          const current=new Set(r.memberIds);
          r.pendingContentIds=r.pendingContentIds.filter(v=>!ci.has(v));
          const pending=r.pendingContentIds.filter(v=>current.has(v));
          for(let i=0;i<pending.length;i+=3) {
            if(!canEnqueueContent()) break;
            const batch=pending.slice(i,i+3), job=content.enqueue(batch);
            if (job && Array.isArray(job.entries) && batch.every(v=>job.entries.some(e=>e.videoId===v))) {
              for(const v of batch) ci.set(v,'queued');
            } else {ci=contentIndex();check(batch.every(v=>ci.has(v)), 'Content queue did not acknowledge all IDs.');}
          }
          r.pendingContentIds=r.pendingContentIds.filter(v=>!ci.has(v));
        } catch {r.contentError='content-queue-error';ci=null;}
      }
      if (!canEnqueueContent()) for (const r of next) {r.pendingContentIds=[];r.contentError=null;}
      if(JSON.stringify(s)!==stage) save(tx);
      return status();
    }
    async function sync() { return withLock(()=>{
      const tx=read(),s=tx.s; if(!s.enabled) return status();
      // Observe the preference inside the lock, before sampling membership. Once OFF is seen,
      // finish this sync as title-only even if the browser turns it back on before sync finishes.
      let contentAllowed=isContentEnabled();
      const canEnqueueContent=()=>contentAllowed && (contentAllowed=isContentEnabled());
      const groups=groupsFrom(getGroups());
      // Validate the entire old store and all current groups before the atomic replacement. No queue calls.
      if (s.version===1) {rebase(s,groups);s.lastSyncedAt=stamp();save(tx);return status();}
      if (incrementalTitle===true) return syncIncremental(tx,groups,canEnqueueContent);
      const old=new Map(s.groups.map(r=>[r.id,r])), cancels=new Set(), refs=new Map();
      for(const r of s.groups) if(r.titleJobId) refs.set(r.titleJobId,(refs.get(r.titleJobId)||0)+1);
      const next=[],at=stamp(); let ci;
      for(const [id,g] of groups) {
        const r=old.get(id)||blank(id); next.push(r);
        const seen=new Set(r.observedIds), waiting=new Set(r.pendingFormatIds), previous=new Set(r.memberIds);
        const observed=new Set(g.observedIds), pending=g.unknown.filter(v=>!seen.has(v)||waiting.has(v));
        const added=g.ids.filter(v=>!seen.has(v)||waiting.has(v));
        // Previously seen non-pending IDs may become long later. Include them in the next real
        // snapshot, never let their metadata resolution alone trigger a historical analysis.
        const retained=g.payload.videos.filter(v=>previous.has(v.id));
        const removed=r.memberIds.some(v=>!observed.has(v));
        const edited=retained.length===previous.size && previous.size>0 && digest(retained)!==r.fingerprint;
        function commit(attempt=null) {r.memberIds=g.ids;r.observedIds=g.observedIds;r.pendingFormatIds=pending;r.fingerprint=g.key;r.attempt=attempt;}
        if(!added.length && !removed && !edited && (!r.attempt || r.attempt!==g.key)) {
          if(r.fingerprint!==g.key || r.attempt) {
            Object.assign(r,baseline(id,g),{lastChangedAt:r.lastChangedAt,lastAddedCount:r.lastAddedCount});
          }
          commit();continue;
        }
        if(r.attempt!==g.key){r.lastChangedAt=at;r.lastAddedCount=added.length;}
        r.attempt=g.key;
        const prevJob=r.titleJobId,owned=r.titleOwned,mode=titleMode(g.ids.length);
        if(mode!=='baseline') {r.titleJobId=null;r.titleOwned=false;r.titleFingerprint=null;r.titleStatus=mode;r.titleError=mode==='empty'?null:mode;}
        else if(r.titleFingerprint!==g.key || !r.titleJobId || r.titleError) {
          try { const before=titleIndex(), job=title.enqueue(g.payload); check(job && token(job.id) && knownStatus(job.status));
            r.titleJobId=job.id;r.titleOwned=prevJob===job.id ? owned : !before.has(job.id);r.titleFingerprint=g.key;r.titleStatus=job.status;r.titleError=null;
          } catch {r.titleStatus='retry';r.titleError='title-queue-error';}
        }
        if(owned && prevJob!==r.titleJobId && refs.get(prevJob)===1) cancels.add(prevJob);
        r.contentError=null;
        if(added.length && canEnqueueContent()) try {
          ci=ci || contentIndex(); const pending=added.filter(v=>!g.excluded.has(v) && !ci.has(v));
          for(let i=0;i<pending.length;i+=3) {
            if(!canEnqueueContent()) break;
            const batch=pending.slice(i,i+3); const job=content.enqueue(batch);
            if (job && Array.isArray(job.entries) && batch.every(v=>job.entries.some(e=>e.videoId===v))) {
              for(const v of batch) ci.set(v,'queued');
            } else {ci=contentIndex();check(batch.every(v=>ci.has(v)), 'Content queue did not acknowledge all IDs.');}
          }
        } catch {r.contentError='content-queue-error';ci=null;}
        const titleRetry=r.titleError==='title-queue-error';
        if(!canEnqueueContent()) {
          // OFF acknowledges membership, not queue work: don't backfill these captions on ON.
          // Keep an independent title retry if needed; confirmed members are already baselined.
          r.contentError=null;commit(titleRetry?g.key:null);
        } else if(!titleRetry && !r.contentError) commit();
      }
      s.groups=next;s.lastSyncedAt=at;save(tx);
      // Cancellation is best effort, after the new references are durable. Never drop analysis history.
      for(const id of cancels) try {if(!s.groups.some(r=>r.titleJobId===id) && titleIndex().get(id)==='queued') title.cancel(id);} catch { /* Keep existing job. */ }
      return status();
    }); }
    return Object.freeze({configure,sync,status,view,KEY});
  }
  return Object.freeze({create,KEY});
});
