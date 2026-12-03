(function(root, factory) {
  var common = typeof module === 'object' && module.exports;
  var api = factory(common ? require('./ai-engine.js') : root.AIEngine, common ? require('./analysis-format.js') : root.AnalysisFormat);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TitleAI = api;
})(typeof window !== 'undefined' ? window : globalThis, function(Engine, Format) {
  'use strict';
  var KEY = 'hyorang-title-ai-v1', YT = /^[A-Za-z0-9_-]{11}$/, KINDS = ['needs','topics','titles'];
  function finite(v) { return typeof v === 'number' && Number.isFinite(v); }
  function cleanText(v) { return typeof v === 'string' ? v.trim() : ''; }
  function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function freeze(v) { if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.keys(v).forEach(function(k){ freeze(v[k]); }); Object.freeze(v); } return v; }
  function iso(now) { var d = now(); return d && typeof d.toISOString === 'function' ? d.toISOString() : new Date(d || Date.now()).toISOString(); }
  function slug(v) { return typeof v === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v); }
  function safeDate(v) { return typeof v === 'string' && v ? v : null; }
  function plain(value) {
    if (!value || typeof value !== 'object') return true;
    if (Array.isArray(value)) return value.every(plain);
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return false;
    return Object.keys(value).every(function(k){ return k !== '__proto__' && k !== 'prototype' && k !== 'constructor' && plain(value[k]); });
  }
  function forbidden(value) {
    if (typeof value === 'string') return /(?:https?:\/\/|www\.)/i.test(value) || /(?:\bbased on (?:a )?transcript\b|\bi watched\b|\bI viewed\b|자막을 (?:읽|확인)었|영상 (?:내용을 )?(?:봤|시청했))/i.test(value);
    if (Array.isArray(value)) return value.some(forbidden);
    if (value && typeof value === 'object') return Object.keys(value).some(function(k){ return forbidden(value[k]); });
    return false;
  }
  function channelsById(channels) { var out = Object.create(null); (Array.isArray(channels) ? channels : []).forEach(function(c){ if (c && cleanText(c.id)) out[c.id] = cleanText(c.name || c.channelName); }); return out; }
  function requireFormat() {
    if (!Format || typeof Format.classify !== 'function' || typeof Format.summary !== 'function') throw new Error('Analysis format policy is unavailable.');
  }
  function privateRow(v) { return v.isPrivate === true || v.private === true || v.privacyStatus === 'private' || v.visibility === 'private'; }
  function excludedIds(context) {
    var hard = new Set(), unknown = new Set(), long = new Set();
    [].concat(Array.isArray(context.currentVideos) ? context.currentVideos : [], Array.isArray(context.folderVideos) ? context.folderVideos : [], Array.isArray(context.allVideos) ? context.allVideos : []).forEach(function(v) {
      if (!v) return;
      var kind = Format.classify(v);
      if (kind === 'short' || privateRow(v)) hard.add(v.id);
      else if (kind === 'long') long.add(v.id); else unknown.add(v.id);
    });
    unknown.forEach(function(id){if (!long.has(id)) hard.add(id);});
    return hard;
  }
  function makeSnapshot(context, scope, now) {
    if (scope !== 'current' && scope !== 'folder') throw new Error('scope must be current or folder');
    context = context || {}; var source = scope === 'current' ? context.currentVideos : context.folderVideos;
    source = Array.isArray(source) ? source : [];
    requireFormat();
    var selection = Format.summary(source), blocked = excludedIds(context);
    var mode = context.scoreMode === 'research' ? 'research' : context.scoreMode === 'provider' ? 'provider' : null;
    if (!mode) throw new Error('scoreMode must be research or provider');
    var threshold = finite(context.threshold) && context.threshold >= 0 ? context.threshold : null;
    if (threshold === null) throw new Error('threshold must be a finite non-negative number');
    var names = channelsById(context.channels), seen = Object.create(null), rows = [];
    source.forEach(function(v) {
      if (!v || !YT.test(v.id) || seen[v.id] || blocked.has(v.id) || Format.classify(v) !== 'long') return;
      var title = cleanText(v.title); if (!title) return;
      seen[v.id] = true;
      var channelId = cleanText(v.channelId), rawScore = mode === 'research' ? v.researchMultiplier : v.providerMultiplier;
      var rawViews = finite(v.views) ? v.views : finite(v.rssViewCount) ? v.rssViewCount : v.youtubeViewCountAtCheck;
      var rawAsOf = mode === 'research' ? (v.researchScoreAsOf || v.scoreAsOf || v.rssCheckedAt) : (v.scoreAsOf || v.youtubeMetadataCheckedAt || v.rssCheckedAt);
      rows.push({ id:v.id, title:title, channelId:channelId || null, channelName:cleanText(v.channelName) || names[channelId] || null,
        score:finite(rawScore) && rawScore >= 0 ? rawScore : null, scoreAsOf:safeDate(rawAsOf),
        views:finite(rawViews) && rawViews >= 0 ? rawViews : null, publishedAt:safeDate(v.publishedAt),
        format:'long', isLiveContent:v.isLiveContent === true,
        youtubeUrl:'https://www.youtube.com/watch?v=' + v.id });
    });
    if (!rows.length) {
      var empty = new Error('TitleAI snapshots require at least one confirmed long-form titled video.');
      empty.code = 'no-long-form-titles'; throw empty;
    }
    if (rows.length > 60) throw new Error('TitleAI snapshots allow at most 60 long-form videos; narrow the scope first.');
    var identity = rows.map(function(r){ return [r.id,r.title,r.channelId]; }).sort(function(a,b){ return JSON.stringify(a).localeCompare(JSON.stringify(b)); });
    var key = JSON.stringify({ids:identity,scoreMode:mode,threshold:threshold});
    return freeze({schemaVersion:1,sourceKind:'youtube-titles',scope:scope,scoreMode:mode,threshold:threshold,selection:selection,rows:rows,createdAt:iso(now),key:key});
  }
  function validateResult(result, snapshot) {
    if (!plain(result) || forbidden(result)) throw new Error('Result contains unsupported source claims, URLs, or unsafe fields.');
    if (!result || JSON.stringify(result).length > 50000 || result.schemaVersion !== 1 || result.sourceKind !== 'youtube-titles') throw new Error('Invalid result schema or source.');
    var engine = Engine.identity(result);
    if (!engine || cleanText(result.model).length > 200 || !safeDate(result.generatedAt) || typeof result.summary !== 'string' || result.summary.length > 2000 || !Array.isArray(result.limitations) || result.limitations.length > 50 || !result.limitations.every(function(x){return cleanText(x) && x.length <= 500;})) throw new Error('Invalid result metadata.');
    if (!result.categories || typeof result.categories !== 'object') throw new Error('Invalid categories.');
    var known = Object.create(null); snapshot.rows.forEach(function(r){known[r.id]=r;}); var total = 0, normalized = {schemaVersion:1,sourceKind:'youtube-titles',provider:engine.provider,model:engine.model,generatedAt:result.generatedAt,summary:result.summary.trim(),categories:{needs:[],topics:[],titles:[]},limitations:result.limitations.map(cleanText)};
    if (engine.execution) normalized.execution = engine.execution;
    KINDS.forEach(function(kind) {
      var groups = result.categories[kind]; if (!Array.isArray(groups) || groups.length > 20) throw new Error('Each category must contain at most 20 groups.');
      var ids = Object.create(null);
      groups.forEach(function(g) {
        if (!g || !slug(g.id) || ids[g.id]) throw new Error('Group IDs must be unique slugs.'); ids[g.id]=true;
        ['label','description','hypothesis','testQuestion'].forEach(function(k){if(!cleanText(g[k]) || cleanText(g[k]).length > 800) throw new Error('Groups require useful text.');});
        if (!Array.isArray(g.evidence) || !g.evidence.length) throw new Error('Groups require evidence.');
        var evSeen=Object.create(null), evidence=g.evidence.map(function(e) {
          if (!e || !known[e.videoId] || evSeen[e.videoId] || !cleanText(e.quote) || cleanText(e.quote).length > 160 || cleanText(e.note).length > 800) throw new Error('Evidence must have a known, unique video ID and a short quote.');
          var row=known[e.videoId], quote=cleanText(e.quote); if (row.title.indexOf(quote) < 0) throw new Error('Evidence quotes must be exact title substrings.'); evSeen[e.videoId]=true;
          return {videoId:e.videoId,quote:quote,note:cleanText(e.note)};
        });
        var limits = Array.isArray(g.limitations) ? g.limitations.filter(function(x){return cleanText(x);}).map(cleanText) : [];
        if (evidence.length === 1) limits.push('탐색용 단일 사례이며 반복은 확인되지 않았습니다.');
        normalized.categories[kind].push({id:g.id,label:cleanText(g.label),description:cleanText(g.description),hypothesis:cleanText(g.hypothesis),testQuestion:cleanText(g.testQuestion),evidence:evidence,limitations:limits}); total++;
      });
    });
    if (!total) throw new Error('Result must contain at least one useful group.');
    return freeze(normalized);
  }
  function median(values) { if (!values.length) return null; var a=values.slice().sort(function(x,y){return x-y;}), n=a.length; return n%2?a[(n-1)/2]:(a[n/2-1]+a[n/2])/2; }
  function buildReport(snapshot, analysis) {
    var all=snapshot.rows, channels=Object.create(null); all.forEach(function(r){channels[r.channelId || '']=true;});
    var scored=all.filter(function(r){return r.score !== null;}), above=scored.filter(function(r){return r.score>=snapshot.threshold;});
    var cats={needs:[],topics:[],titles:[]};
    KINDS.forEach(function(kind){ (analysis.categories[kind] || []).forEach(function(g){
      var matched=Object.create(null); g.evidence.forEach(function(e){matched[e.videoId]=e;}); var rows=all.filter(function(r){return matched[r.id];}), other=all.filter(function(r){return !matched[r.id];});
      var c=Object.create(null); rows.forEach(function(r){c[r.channelId || '']=true;}); var max=0; Object.keys(c).forEach(function(id){var n=rows.filter(function(r){return (r.channelId||'')===id;}).length; if(n>max)max=n;});
      var evid=rows.map(function(r){var e=matched[r.id], start=r.title.indexOf(e.quote); return {id:r.id,title:r.title,channelId:r.channelId,channelName:r.channelName,score:r.score,views:r.views,viewsAsOf:r.scoreAsOf,publishedAt:r.publishedAt,format:r.format,note:e.note || '',spans:[{start:start,end:start+e.quote.length}],youtubeUrl:r.youtubeUrl};});
      var limits=(g.limitations||[]).slice(); limits.push('제목만으로 묶은 근거이며 실제 시청자 원인은 확인할 수 없습니다.');
      if(rows.length < 10) limits.push('근거 수가 10개 미만인 탐색적 묶음입니다.');
      if(Object.keys(c).length<=1) limits.push('근거가 한 채널에만 있어 일반화할 수 없습니다.');
      if(rows.length && rows.every(function(r){return r.score !== null && r.score >= snapshot.threshold;})) limits.push('기준 이상 영상만 선택된 묶음일 수 있습니다.');
      if(rows.some(function(r){return !r.format;}) || new Set(rows.map(function(r){return r.format;}).filter(Boolean)).size > 1) limits.push('영상 형식이 미확인이거나 혼합되어 있습니다.');
      if(snapshot.scoreMode==='research') limits.push('연구 점수는 영상 연령을 보정하지 않았습니다.');
      cats[kind].push({id:g.id,kind:kind,label:g.label,description:g.description,hypothesis:g.hypothesis,testQuestion:g.testQuestion,matchedCount:rows.length,channelCount:Object.keys(c).length,scoredCount:rows.filter(function(r){return r.score!==null;}).length,aboveCount:rows.filter(function(r){return r.score!==null&&r.score>=snapshot.threshold;}).length,belowCount:rows.filter(function(r){return r.score!==null&&r.score<snapshot.threshold;}).length,unscoredCount:rows.filter(function(r){return r.score===null;}).length,matchedMedian:median(rows.filter(function(r){return r.score!==null;}).map(function(r){return r.score;})),otherMedian:median(other.filter(function(r){return r.score!==null;}).map(function(r){return r.score;})),maxChannelShare:rows.length ? max/rows.length : null,limitations:Array.from(new Set(limits)),evidence:evid});
    }); });
    var warnings=[]; if (all.some(function(r){return r.score===null;})) warnings.push({code:'unscored',text:'일부 영상은 점수가 확인되지 않았습니다.'}); if(snapshot.scoreMode==='research') warnings.push({code:'age-unadjusted',text:'연구 점수는 영상 연령을 보정하지 않았습니다.'});
    var matchedIds=Object.create(null); KINDS.forEach(function(kind){cats[kind].forEach(function(g){g.evidence.forEach(function(e){matchedIds[e.id]=true;});});});
    return freeze({method:analysis.provider === 'aside-agent' ? 'aside-title-analysis' : 'chatgpt-title-analysis',scoreMode:snapshot.scoreMode,threshold:snapshot.threshold,videoCount:all.length,channelCount:Object.keys(channels).length,scoredCount:scored.length,aboveCount:above.length,unscoredCount:all.length-scored.length,categories:cats,warnings:warnings,unmatchedIds:all.filter(function(r){return !matchedIds[r.id];}).map(function(r){return r.id;})});
  }
  function create(config) {
    if (!config || !config.storage || typeof config.getContext !== 'function') throw new Error('TitleAI.create requires storage and getContext.');
    var storage=config.storage, now=typeof config.now==='function'?config.now:function(){return new Date();}, listeners=[];
    function validJob(j) { return !!j && typeof j === 'object' && typeof j.id === 'string' && ['queued','processing','completed','paused','cancelled'].includes(j.status) && j.snapshot && j.snapshot.sourceKind === 'youtube-titles'; }
    function read() { var raw; try {raw=storage.getItem(KEY);} catch(e){return {state:{jobs:[]},corrupt:true};} if(!raw)return {state:{jobs:[]},corrupt:false}; try {var s=JSON.parse(raw); if(!s || !Array.isArray(s.jobs))throw Error(); return {state:{jobs:s.jobs.filter(validJob)},corrupt:false};} catch(e){return {state:{jobs:[]},corrupt:true};} }
    function write(state) { var r=read(); if(r.corrupt) throw new Error('TitleAI storage is corrupt and is read-only.'); storage.setItem(KEY,JSON.stringify(state)); listeners.slice().forEach(function(fn){try{fn();}catch(_){}}); }
    function current(scope){return makeSnapshot(config.getContext(),scope,now);}
    function stale(j){return j.status==='processing' && (!finite(j.leaseAt) || new Date(iso(now)).getTime()-j.leaseAt > 1200000);}
    function normalizeLeases(s){var changed=false;s.jobs.forEach(function(j){if(stale(j)){j.status='queued';delete j.workerId;delete j.leaseAt;changed=true;}});return changed;}
    function currentExclusions() {
      requireFormat();
      var c = config.getContext() || {};
      return excludedIds(c);
    }
    function eligibleSnapshot(snap, blocked) {
      return snap && Array.isArray(snap.rows) && snap.rows.length > 0 && snap.rows.every(function(v) {
        return v && !blocked.has(v.id) && Format.classify(v) === 'long';
      });
    }
    function policyCancel(j) {
      j.status='cancelled'; j.cancelReason='format-policy'; delete j.workerId; delete j.leaseAt;
    }
    function guardPending(state) {
      var pending=state.jobs.filter(function(j){return j.status==='queued'||j.status==='processing'||j.status==='paused';});
      if (!pending.length) return false;
      var blocked=currentExclusions(), changed=false;
      pending.forEach(function(j){if (!eligibleSnapshot(j.snapshot,blocked)) {policyCancel(j); changed=true;}});
      return changed;
    }
    function jobs(){var r=read(); normalizeLeases(r.state); return freeze(clone(r.state.jobs));}
    function snapshot(scope){return current(scope);}
    function enqueue(scope){var snap=current(scope), r=read(); if(r.corrupt) throw new Error('TitleAI storage is corrupt and is read-only.'); var recovered=normalizeLeases(r.state); if(guardPending(r.state)) recovered=true; var found=r.state.jobs.filter(function(j){return j.snapshot && j.snapshot.scope===scope && j.snapshot.key===snap.key && (j.status==='queued'||j.status==='processing'||j.status==='completed');})[0]; if(found){if(recovered)write(r.state);return freeze(clone(found));} var job={id:'title-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8),status:'queued',createdAt:iso(now),snapshot:snap};r.state.jobs.push(job);write(r.state);return freeze(clone(job));}
    function claim(workerId){if(!cleanText(workerId))throw new Error('workerId is required.');var r=read();if(r.corrupt)throw new Error('TitleAI storage is corrupt and is read-only.');var recovered=normalizeLeases(r.state); if(guardPending(r.state)) recovered=true;if(r.state.jobs.some(function(j){return j.status==='processing';})){if(recovered)write(r.state);return null;}var j=r.state.jobs.filter(function(x){return x.status==='queued';}).sort(function(a,b){return String(a.createdAt).localeCompare(String(b.createdAt));})[0];if(!j){if(recovered)write(r.state);return null;}j.status='processing';j.workerId=cleanText(workerId);j.leaseAt=new Date(iso(now)).getTime();write(r.state);return freeze({jobId:j.id,snapshot:clone(j.snapshot)});}
    function byId(id){var r=read();if(r.corrupt)throw new Error('TitleAI storage is corrupt and is read-only.');normalizeLeases(r.state);var j=r.state.jobs.filter(function(x){return x.id===id;})[0];return {r:r,j:j};}
    function complete(id,result){var x=byId(id);if(!x.j||x.j.status!=='processing')throw new Error('Only processing jobs can complete.');if(!eligibleSnapshot(x.j.snapshot,currentExclusions())){policyCancel(x.j);write(x.r.state);throw new Error('Title job cancelled: format-policy');}var analysis=validateResult(result,x.j.snapshot), report=buildReport(x.j.snapshot,analysis);x.j.status='completed';x.j.completedAt=iso(now);x.j.analysis=analysis;x.j.report=report;delete x.j.workerId;delete x.j.leaseAt;write(x.r.state);return freeze(clone(x.j));}
    function fail(id,kind,message){var x=byId(id);if(!x.j||x.j.status!=='processing')throw new Error('Only processing jobs can fail.');x.j.status='paused';x.j.error={kind:cleanText(kind)||'error',message:cleanText(message)};delete x.j.workerId;delete x.j.leaseAt;write(x.r.state);return freeze(clone(x.j));}
    function resume(id){var x=byId(id);if(!x.j||!['paused','cancelled'].includes(x.j.status))throw new Error('Only failed or cancelled jobs can resume.');if(x.j.cancelReason==='format-policy')throw new Error('Title job cancelled: format-policy');if(!eligibleSnapshot(x.j.snapshot,currentExclusions())){policyCancel(x.j);write(x.r.state);throw new Error('Title job cancelled: format-policy');}x.j.status='queued';delete x.j.error;delete x.j.cancelReason;write(x.r.state);return freeze(clone(x.j));}
    function cancel(id,reason){var x=byId(id);if(!x.j||!['queued','processing'].includes(x.j.status))throw new Error('Only pending or processing jobs can cancel.');x.j.status='cancelled';if(!eligibleSnapshot(x.j.snapshot,currentExclusions()))x.j.cancelReason='format-policy';else if(reason==='group-superseded')x.j.cancelReason=reason;else delete x.j.cancelReason;delete x.j.workerId;delete x.j.leaseAt;write(x.r.state);return freeze(clone(x.j));}
    function get(scope){var snap;try{snap=current(scope);}catch(e){if(e.code==='no-long-form-titles')return null;throw e;}var r=read();var found=r.state.jobs.filter(function(j){return j.status==='completed'&&j.snapshot&&j.snapshot.scope===scope&&j.snapshot.key===snap.key;}).sort(function(a,b){return String(b.completedAt).localeCompare(String(a.completedAt));})[0];return found?freeze({analysis:clone(found.analysis),snapshot:clone(found.snapshot),report:clone(found.report)}):null;}
    function list(){var r=read();normalizeLeases(r.state);return freeze(clone(r.state.jobs));}
    function subscribe(fn){if(typeof fn!=='function')throw new Error('subscribe requires a function.');listeners.push(fn);return function(){var i=listeners.indexOf(fn);if(i>=0)listeners.splice(i,1);};}
    return {snapshot:snapshot,get:get,jobs:jobs,list:list,enqueue:enqueue,claim:claim,complete:complete,fail:fail,resume:resume,cancel:cancel,subscribe:subscribe};
  }
  return {create:create,validateResult:validateResult,buildReport:buildReport,KEY:KEY};
});
