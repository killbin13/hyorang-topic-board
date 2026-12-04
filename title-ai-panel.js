/* Local UI for stored title/thumbnail analysis and explicit queue requests only. */
(function (root, factory) {
  var api = factory(typeof module === 'object' && module.exports ? require('./group-ai-ui.js') : root.GroupAIUI,
    typeof module === 'object' && module.exports ? require('./analysis-format.js') : root.AnalysisFormat);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TitleAIPanel = api;
})(typeof window !== 'undefined' ? window : globalThis, function (groupUI, format) {
  'use strict';
  var INITIAL = 6;
  function arr(v) { return Array.isArray(v) ? v : []; }
  function str(v) { return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim() : ''; }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]; }); }
  function n(v) { return typeof v === 'number' && Number.isFinite(v) ? v : null; }
  function stamp(v) { var d = new Date(v); return Number.isNaN(d.getTime()) ? '시각 미확인' : new Intl.DateTimeFormat('ko-KR', { timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false }).format(d) + ' KST'; }
  function scopeVideos(c, scope) { return arr(scope === 'folder' ? c.folderVideos : c.currentVideos); }
  function nonPublic(v) { return v.private === true || v.isPrivate === true || [v.privacyStatus,v.visibility].some(function(x){return x && x !== 'public';}); }
  function publicRows(c, scope) {
    var blocked=new Set(), shorts=new Set(), rows=new Map();
    [].concat(arr(c.currentVideos),arr(c.folderVideos),arr(c.allVideos)).forEach(function(v){if(!v)return;if(nonPublic(v))blocked.add(v.id);else if(format.classify(v)==='short')shorts.add(v.id);});
    scopeVideos(c,scope).forEach(function(v){
      if(!v || typeof v.id!=='string' || !/^[A-Za-z0-9_-]{11}$/.test(v.id) || !str(v.title) || blocked.has(v.id))return;
      var row=shorts.has(v.id) ? Object.assign({},v,{format:'short'}) : v, prev=rows.get(v.id);
      if(!prev || (!format.isLongForm(prev) && format.isLongForm(row)))rows.set(v.id,row);
    });return Array.from(rows.values());
  }
  function sameRows(rows, targets) {
    if (!Array.isArray(rows) || !rows.length || rows.length !== targets.length) return false;
    var byId = new Map(targets.map(function(v){return [v.id,str(v.title)];}));
    return rows.every(function(v){return v && byId.get(v.id) === str(v.title) && byId.delete(v.id);});
  }
  function compatible(data, scope, targets) {
    var snap = data && data.snapshot;
    return !!(snap && snap.scope === scope && sameRows(snap.rows, targets) && snap.rows.every(format.isLongForm));
  }
  function previewImage(id) {
    return '<img data-tai-image="'+id+'" loading="lazy" decoding="async" src="https://i.ytimg.com/vi/'+id+'/maxresdefault.jpg" alt="">';
  }
  function preview(targets, visible, focusId) {
    var limit = Math.max(4,Number(visible)||4), full=targets.find(function(v){return v.id===focusId;});
    return '<section class="tai-preview"><h4>분석 대상 썸네일 · 롱폼 '+targets.length+'편</h4><p>공개 제목과 썸네일 미리보기입니다. 이미지를 누르면 YouTube에서 열립니다. AI는 제목만 분석합니다.</p>'+
      (full ? '<div class="tai-preview-full"><button type="button" data-tai-preview-back>목록으로 돌아가기</button><figure>'+previewImage(full.id)+'<figcaption>'+esc(titleOf(full))+'</figcaption></figure><a href="https://www.youtube.com/watch?v='+full.id+'" target="_blank" rel="noopener noreferrer">YouTube에서 열기</a></div>' : targets.length ? '<div class="tai-preview-grid">'+targets.slice(0,limit).map(function(v){
        var title = esc(titleOf(v));
        return '<article class="tai-preview-card"><a href="https://www.youtube.com/watch?v='+v.id+'" target="_blank" rel="noopener noreferrer">'+previewImage(v.id)+'<span>'+title+'</span></a><button type="button" data-tai-zoom="'+v.id+'" aria-label="'+title+' 썸네일 크게 보기">썸네일 크게 보기</button></article>';
      }).join('')+'</div>'+(targets.length>limit?'<button type="button" data-tai-preview-more>썸네일 더 보기 ('+Math.min(limit,targets.length)+'/'+targets.length+')</button>':'') : '<p class="tai-empty">미리 볼 수 있는 확인된 롱폼 영상이 없습니다.</p>')+'</section>';
  }
  function titleOf(v) { return str(v && v.title) || '제목 미확인'; }
  function kindLabel(kind) { return ({needs:'욕구 가설',topics:'주제·상황',titles:'제목 표현'})[kind] || '제목 단서'; }
  function scoreModeLabel(mode) { return ({research:'채널 중앙값 비교',provider:'원본 제공 배수'})[mode] || '미확인'; }
  function statusLabel(s) { return ({queued:'대기',processing:'처리 중',done:'완료',completed:'완료',paused:'일시중지',cancelled:'취소'})[s] || '상태 미확인'; }
  function errorText(value) { return str(typeof value === 'string' ? value : value && (value.message || value.kind)); }
  function jobRows(jobs) { return arr(jobs).filter(function (j) { return j && typeof j === 'object'; }); }
  function reportCategories(report, kind) { return report && report.categories ? arr(report.categories[kind]) : []; }
  function safeSegments(title, spans) {
    title = String(title == null ? '' : title); var valid = arr(spans).map(function (s) {
      var start = Number(s && s.start), end = Number(s && s.end);
      return Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start && end <= title.length ? {start:start,end:end} : null;
    }).filter(Boolean).sort(function (a,b) { return a.start - b.start || b.end - a.end; });
    var out = [], cursor = 0;
    valid.forEach(function (span) { if (span.start < cursor) return; if (span.start > cursor) out.push({text:title.slice(cursor, span.start),matched:false}); out.push({text:title.slice(span.start, span.end),matched:true}); cursor = span.end; });
    if (cursor < title.length || !out.length) out.push({text:title.slice(cursor),matched:false});
    return out;
  }
  function scopeName(c, scope) { return scope === 'folder' ? (str(c.folderName) ? '폴더 전체: ' + str(c.folderName) : '폴더 전체') : '현재 조건'; }
  function automationStale(a, now){ if(!a || !a.enabled || !a.lastCheckedAt) return false; var checked=new Date(a.lastCheckedAt).getTime(), limit=Number(a.staleAfterMinutes)||15, current=Number.isFinite(now)?now:Date.now(); return !Number.isFinite(checked) || current-checked>limit*60000 || a.fresh===false; }
  function automationView(a){a=a||{};if(!a.enabled)return '<p class="tai-queue-note">수동 처리: 등록 후 Aside에 요청 문구를 보내 실행합니다. 웹사이트가 모델을 직접 호출하지는 않습니다.</p>';var labels={checking:'대기열 확인 중',idle:'확인 완료',processing:'제목 분석 처리 중',paused:'확인 필요 · 일시중지',error:'오류 확인 필요'},stale=automationStale(a,Date.now()),troubled=stale||a.lastState==='error';var heading=troubled?'자동 확인은 설정됨 · 지연 또는 중단됨':'10분 자동 확인 설정됨';var detail=troubled?'자동 확인이 꺼진 것은 아닙니다. 최근 실행이 지연되었거나 중단되었을 수 있어 새 실행 시각을 약속할 수 없습니다. PC와 Aside 상태를 확인하세요.':'요청을 등록하면 다음 Aside 확인 때 처리합니다. 진행 중 작업·대기량·PC 상태에 따라 더 늦어질 수 있습니다. PC와 Aside가 켜져 있어야 합니다.';return '<section class="tai-auto" role="status"><strong>'+heading+'</strong><p>'+detail+'</p><p>'+(a.lastCheckedAt?'마지막 실제 확인: '+esc(stamp(a.lastCheckedAt))+' · '+esc(labels[a.lastState]||'상태 미확인')+(a.lastState==='idle'&&n(a.lastProcessedCount)>0?' · 이번 확인 완료 '+esc(a.lastProcessedCount)+'건':''):'첫 자동 확인 대기 중')+'</p>'+(a.message?'<p>'+esc(a.message)+'</p>':'')+'<details><summary>사용량·중지 안내</summary><p>대기열 확인도 Aside AI 사용량을 쓸 수 있습니다. 별도 유료 API를 쓰지는 않습니다. 중지는 Aside에 “효랑 제목 자동 처리 중지해줘”라고 요청하세요.</p></details></section>';}
function enqueueMessage(r,a){if(r===false)return '요청이 등록되지 않았습니다.';if(r&&r.status==='completed')return '이미 완료된 범위입니다. 새 작업을 만들지 않고 저장된 결과를 표시합니다.';if(r&&r.status==='processing')return '이 범위는 이미 처리 중입니다. 중복 실행하지 않습니다.';return a&&a.enabled?(automationStale(a,Date.now())||a.lastState==='error'?'자동 처리 대기열에 등록했습니다. 자동 확인은 설정되어 있지만 최근 실행이 지연되었거나 오류 상태여서 실행 시각을 약속할 수 없습니다.':'자동 처리 대기열에 등록했습니다. 다음 Aside 확인 때 처리합니다. 등록 자체가 분석 완료는 아닙니다.'):'제목·썸네일 분석 요청을 로컬 대기열에 등록했습니다. Aside에서 처리 문구를 보내 실제 실행하세요.';}
  function isCombined(data) { return !!(data && data.analysis && data.analysis.sourceKind === 'youtube-title-thumbnails'); }
  function thumbnailCoverageView(report) {
    var coverage = report && report.thumbnailCoverage;
    var labels = [['read','문구 읽음'],['noText','문구 없음'],['unreadable','판독 불가'],['unavailable','이미지 확보 불가'],['unchecked','미확인']];
    var details = coverage && labels.every(function(pair){return Number.isSafeInteger(coverage[pair[0]]) && coverage[pair[0]] >= 0;}) ?
      '<dl class="tai-thumbnail-counts">'+labels.map(function(pair){return '<div><dt>'+pair[1]+'</dt><dd>'+coverage[pair[0]]+'편</dd></div>';}).join('')+'</dl><p>‘문구 없음’은 확인한 이미지에서 글자가 발견되지 않은 경우입니다. 판독 불가·이미지 확보 불가·미확인은 문구 유무를 판단할 수 없는 경우입니다.</p>' :
      '<p>저장된 확인 범위 집계가 없어 문구 확인 여부를 판단할 수 없습니다.</p>';
    return '<aside class="tai-thumbnail-coverage" aria-label="썸네일 문구 확인 범위"><strong>썸네일 문구 확인 범위</strong>'+details+'</aside>';
  }
  function analysisIntro(data, combined) {
    var a = data && data.analysis || {}, snap = data && data.snapshot || {};
    if (!data) return '<section class="tai-state"><strong>이 범위에 맞는 저장된 제목 분석이 없습니다.</strong><p>공개 영상의 제목과 썸네일 문구 분석을 로컬 대기열에 요청할 수 있습니다.</p></section>';
    return '<section class="tai-analysis"><div><strong>'+(combined?'저장된 제목·썸네일 분석':'저장된 제목 분석')+'</strong><p>결과에 기록된 모델: '+groupUI.resultModelView(a)+' · 생성: '+esc(stamp(a.generatedAt))+'</p></div><p>'+esc(a.summary || '저장된 분석 요약이 없습니다.')+'</p><p class="tai-method">분석 당시 점수 지표: '+esc(scoreModeLabel(snap.scoreMode))+' · 비교 기준 '+esc(n(snap.threshold) === null ? '미확인' : snap.threshold+'배')+'. '+(combined?'제목과 확인된 썸네일 문구의 표현을 관찰한 결과입니다.':'공개 제목만 분석한 결과입니다. 썸네일 문구는 확인하지 않았습니다.')+' 실제 시청자 욕구나 성과 원인을 확정하지 않습니다.</p>'+(arr(a.limitations).length ? '<details><summary>해석 한계</summary><ul>'+arr(a.limitations).map(function(x){return '<li>'+esc(x)+'</li>';}).join('')+'</ul></details>' : '')+'</section>';
  }
  function tabs(data, state) { return ['needs','topics','titles'].map(function (kind) { var count = reportCategories(data && data.report, kind).length; return '<button type="button" data-tai-kind="'+kind+'" class="'+(state.kind===kind?'active':'')+'" aria-selected="'+(state.kind===kind)+'">'+kindLabel(kind)+' <small>'+count+'</small></button>'; }).join(''); }
  function patternList(data, state) { var ps = reportCategories(data && data.report, state.kind); if (!ps.length) return '<p class="tai-empty">이 분류에 저장된 제목 패턴이 없습니다.</p>'; return ps.map(function(p) { return '<button type="button" class="tai-pattern '+(state.patternId===p.id?'active':'')+'" data-tai-pattern="'+esc(p.id)+'"><strong>'+esc(p.label || '이름 없는 패턴')+'</strong><span>근거 '+esc(p.matchedCount)+' · 채널 '+esc(p.channelCount)+'</span></button>'; }).join(''); }
  // Legacy snapshots do not store a folder ID: prove membership row-by-row in the
  // selected public scope. Never infer compatibility from counts or display names.
  function sameSelection(snap, scope, context) {
    return snap && snap.scope === scope && (!snap.folderId || snap.folderId === context.folderId);
  }
  function matchesRows(rows, byId) {
    if (!Array.isArray(rows) || !rows.length || rows.length > byId.size) return false;
    var seen = new Set();
    return rows.every(function(row) {
      var target = row && byId.get(row.id);
      if (!target || seen.has(row.id) || nonPublic(row) || !format.isLongForm(row)) return false;
      seen.add(row.id);
      return typeof row.title === 'string' && row.title === target.title.trim() &&
        (row.channelId || '') === (typeof target.channelId === 'string' ? target.channelId.trim() : '');
    });
  }
  function scoreProof(snap, c) {
    return (c.scoreMode === 'research' || c.scoreMode === 'provider') && c.scoreMode === snap.scoreMode &&
      n(c.threshold) !== null && c.threshold >= 0 && c.threshold === snap.threshold;
  }
  function hasCategories(body) {
    return body && body.categories && ['needs','topics','titles'].every(function(k){return Array.isArray(body.categories[k]);});
  }
  function completedTime(job) {
    return Date.parse(job.completedAt) || Date.parse(job.snapshot.createdAt) || 0;
  }
  function savedSubset(jobs, scope, c, byId, allowFull) {
    var best = null;
    jobRows(jobs).forEach(function(job) {
      var snap = job.snapshot, report = job.report;
      if (job.status !== 'completed' || !sameSelection(snap,scope,c) || !scoreProof(snap,c) ||
          !hasCategories(job.analysis) || !hasCategories(report) || !matchesRows(snap.rows,byId) ||
          (!allowFull && snap.rows.length === byId.size) || (report.videoCount != null && report.videoCount !== snap.rows.length) ||
          (report.threshold != null && report.threshold !== snap.threshold) || (report.scoreMode != null && report.scoreMode !== snap.scoreMode)) return;
      if (!best || snap.rows.length > best.snapshot.rows.length ||
          (snap.rows.length === best.snapshot.rows.length && completedTime(job) > completedTime(best))) best = job;
    });
    return best;
  }
  // A synthesis is a separate browser-local report, not an automatic job.
  function cumulativeReport(scope, context, targets) {
    if (scope !== 'folder' || !targets.length || targets.length > 500 || typeof window === 'undefined') return null;
    try {
      var id = new URL(window.location.href).searchParams.get('folder');
      if (!id || !/^folder-[a-zA-Z0-9_-]+$/.test(id)) return null;
      var raw = window.localStorage.getItem('hyorang-title-ai-rollups-v1');
      if (!raw || raw.length > 2500000) return null;
      var saved = JSON.parse(raw), job = saved.version === 1 && saved.folders && Object.prototype.hasOwnProperty.call(saved.folders,id) && saved.folders[id];
      if (!job || job.rollup !== 'verified-title-aggregate-v1' || job.status !== 'completed' || !compatible(job,scope,targets) || !scoreProof(job.snapshot,context) || !matchesRows(job.snapshot.rows,new Map(targets.map(function(row){return [row.id,row];}))) ||
          !isCombined(job) || !hasCategories(job.analysis) || !hasCategories(job.report) || job.report.videoCount !== targets.length) return null;
      var engine = window.TitleAI;
      if (!engine || typeof engine.validateResult !== 'function' || typeof engine.buildReport !== 'function') return null;
      var compact = JSON.parse(JSON.stringify(job.analysis));
      ['needs','topics','titles'].forEach(function(kind){ compact.categories[kind].forEach(function(group){ if (Array.isArray(group.limitations) && !group.limitations.length) delete group.limitations; group.evidence.forEach(function(e){ if (!e.note) delete e.note; }); }); });
      var analysis = engine.validateResult(compact,job.snapshot);
      var report = engine.buildReport(job.snapshot,analysis);
      return { rollup:job.rollup, snapshot:job.snapshot, analysis:analysis, report:report };
    } catch (_) { return null; }
  }
  function pendingJob(jobs, scope, c, byId, activeOnly) {
    var earlier = null, exact = null;
    jobRows(jobs).forEach(function(job) {
      var snap = job.snapshot, active = /^(queued|processing)$/.test(job.status);
      if (!(active || (!activeOnly && job.status === 'completed')) || !sameSelection(snap,scope,c) ||
          (c.scoreMode && snap.scoreMode && c.scoreMode !== snap.scoreMode) ||
          (n(c.threshold) !== null && n(snap.threshold) !== null && c.threshold !== snap.threshold) || !matchesRows(snap.rows,byId)) return;
      if (snap.rows.length === byId.size) { if (active && !exact) exact = {job:job,subset:false}; }
      else if (!earlier || (active && earlier.job.status === 'completed')) earlier = {job:job,subset:true};
    });
    return exact || earlier;
  }
  function jobNotice(waiting,count) {
    if (!waiting) return '';
    var job = waiting.job;
    if (waiting.subset) return '<section class="tai-state"><strong>이전 범위 '+esc(job.snapshot.rows.length)+'편 분석 '+esc(job.status==='processing'?'진행 중':job.status==='completed'?'완료':'대기 중')+' · 현재 '+esc(count)+'편으로 범위 변경</strong><p>이 작업은 이전 범위에 대해서만 저장됩니다. 현재 전체 범위의 결과로 표시하거나 재계산하지 않습니다.</p></section>';
    return '<section class="tai-state"><strong>'+esc(job.status==='processing'?'이 범위의 제목 분석을 처리 중입니다.':'이 범위의 제목 분석 요청이 대기 중입니다.')+'</strong><p>저장된 결과가 도착하면 실제 제목 근거와 분류를 표시합니다. 자동 확인 설정과 처리 상태는 별개입니다.</p></section>';
  }
  function coverageView(snap,count,folderBasis) {
    var label = folderBasis !== null ? '표시 중: 저장된 폴더 분석 '+snap.rows.length+'편 · 현재 조건 '+count+'편과 다름 / 현재 폴더 '+folderBasis+'편 중 추가 '+(folderBasis-snap.rows.length)+'편 미분석' :
      '저장된 분석 '+snap.rows.length+'편 / 현재 롱폼 '+count+'편 / 추가 '+(count-snap.rows.length)+'편 미분석';
    return '<aside class="tai-coverage"><strong>'+label+'</strong><p>분석 대상 저장 시각: '+esc(stamp(snap.createdAt))+' · 아래 통계와 제목 근거는 저장된 '+snap.rows.length+'편만 반영합니다.</p></aside>';
  }
  function reportDetail(data, state, workbench, notice, combined) {
    if (!data || !data.report) return notice || '<section class="tai-state"><strong>결과 대기 중</strong><p>요청을 등록한 뒤 기존 Aside 처리 흐름이 분석을 저장하면 이곳에 실제 제목 근거가 표시됩니다.</p></section>';
    if (!reportCategories(data.report, state.kind).length) return '<section class="tai-state"><strong>이 분류에 저장된 '+(combined?'제목·썸네일':'제목 AI')+' 패턴이 없습니다.</strong><p>현재 저장된 분석에서 반복 근거가 확인되지 않았습니다.</p></section>';
    if (!workbench || typeof workbench.renderReport !== 'function') return '<section class="tai-state"><strong>보고서 렌더러를 불러올 수 없습니다.</strong><p>저장된 분석은 있지만 상세 보기 구성 요소가 연결되지 않았습니다.</p></section>';
    try { return '<div class="pattern-workbench tai-workbench">'+workbench.renderReport({ report:data.report, engine:{segments:safeSegments}, state:state, callbacks:{}, thumbnailEvidence:combined })+'</div>'; }
    catch (_) { return '<section class="tai-state"><strong>저장된 보고서를 표시할 수 없습니다.</strong><p>분석 데이터 형식을 다시 확인해 주세요.</p></section>'; }
  }
  function jobsView(jobs) { var rows = jobRows(jobs); if (!rows.length) return '<p class="tai-empty">등록된 제목 분석 요청이 없습니다.</p>'; return '<div class="tai-jobs">'+rows.map(function(j, i) { var canStop = /^(queued|processing|paused)$/.test(j.status), problem = errorText(j.error); return '<article><strong>제목 분석 요청 '+(i+1)+'</strong><span>'+esc(statusLabel(j.status))+'</span>'+(j.snapshot && arr(j.snapshot.rows).some(function(v){return !format.isLongForm(v);})?'<p>이전 범위: 쇼츠 또는 형식 미확인 영상이 포함된 요청입니다. 현재 롱폼 보고서와 구분합니다.</p>':'')+(j.pauseReason?'<p>중지 사유: '+esc(j.pauseReason)+'</p>':'')+(problem?'<p>오류: '+esc(problem)+'</p>':'')+(j.status==='paused'?'<button type="button" data-tai-resume data-job="'+esc(j.id)+'">재개</button>':'')+(canStop?'<button type="button" data-tai-cancel data-job="'+esc(j.id)+'">취소</button>':'')+'</article>'; }).join('')+'</div>'; }
  function resolveView(state, context, exact) {
    var scope = state.scope === 'folder' ? 'folder' : 'current';
    var current = publicRows(context,'current'), folder = publicRows(context,'folder'), raw = scope === 'folder' ? folder : current;
    var targets = raw.filter(format.isLongForm), byId = new Map(targets.map(function(r){return [r.id,r];}));
    var snap = exact && exact.snapshot;
    var acceptable = compatible(exact,scope,targets) && sameSelection(snap,scope,context) && matchesRows(snap.rows,byId) &&
      (!context.scoreMode || snap.scoreMode === context.scoreMode) && (n(context.threshold) === null || snap.threshold === context.threshold);
    var subset = !acceptable && savedSubset(state.jobs,scope,context,byId), folderBasis = null;
    // Request targets remain the selected filter. Only the explicitly labelled reader
    // may show a saved folder report, independently validated against this folder.
    if (!acceptable && !subset && scope === 'current' && targets.length) {
      var folderIds = new Map(folder.filter(format.isLongForm).map(function(r){return [r.id,r];}));
      if (matchesRows(targets,folderIds)) {
        subset = savedSubset(state.jobs,'folder',context,folderIds,true);
        if (subset) folderBasis = folderIds.size;
      }
    }
    var cumulative = cumulativeReport(scope,context,targets);
    var data = cumulative || (acceptable ? exact : subset || null);
    return {scope:scope,current:current,folder:folder,raw:raw,targets:targets,data:data,subset:cumulative ? null : subset,folderBasis:folderBasis,
      notice:jobNotice(pendingJob(state.jobs,scope,context,byId,!!data),targets.length),
      historical:!data && (exact || jobRows(state.jobs).some(function(j){return j.status === 'completed' && j.snapshot && j.snapshot.scope === scope && sameRows(j.snapshot.rows,raw) && !compatible(j,scope,targets);}))};
  }
  function normalize(state,data) {
    var ps = reportCategories(data && data.report,state.kind);
    if (!ps.some(function(p){return p.id === state.patternId;})) state.patternId = ps[0] ? ps[0].id : '';
  }
  function render(state, context, workbench) {
    state = Object.assign({kind:'needs'},state); context = context || {};
    var view = resolveView(state,context,state.data);
    state.data = view.data; normalize(state,view.data);
    return renderView(state,context,workbench,view);
  }
  function renderView(state, context, workbench, view) {
    var scope = view.scope, current = view.current, folder = view.folder, targets = view.targets, count = targets.length;
    var totals = format.summary(view.raw), data = view.data, historical = view.historical, combined = isCombined(data);
    var currentCount = current.filter(format.isLongForm).length, folderCount = folder.filter(format.isLongForm).length;
    return '<div class="tai-panel" aria-live="polite"><header class="tai-head"><h3>제목·썸네일 분석 · Aside AI</h3><p><strong>공개 영상 제목과 확인 가능한 썸네일 문구</strong>에서 패턴을 찾습니다. 기존 제목 전용 결과에는 썸네일 문구가 포함되지 않습니다. 자막, 영상 시청 기록, 실제 시청자 의도를 읽거나 확정하는 분석이 아닙니다.</p></header>'+
      '<div class="tai-toolbar"><div class="tai-scope" role="group" aria-label="제목 분석 범위"><button type="button" data-tai-scope="current" class="'+(scope==='current'?'active':'')+'">현재 조건 '+currentCount+'</button><button type="button" data-tai-scope="folder" '+(!folder.length?'disabled':'')+' class="'+(scope==='folder'?'active':'')+'">폴더 전체 '+folderCount+'</button></div><button type="button" data-tai-refresh>새로고침</button></div>'+
      '<p class="tai-scope-count">확인된 롱폼 '+count+'편 · 쇼츠 '+totals.short+'편 제외 · 형식 미확인 '+totals.unknown+'편 제외</p>'+
      preview(targets,state.previewVisible,state.focusId)+
      groupUI.engineStatusView(state.engineStatus)+
      (state.groupAutomation&&state.groupAutomation.enabled?groupUI.render(state.groupAutomation):'')+
      '<section class="tai-request"><h4>'+esc(scopeName(context, scope))+' · 제목 '+count+'개</h4><p>확인된 롱폼 1~60편의 공개 제목과 썸네일 문구 분석을 요청할 수 있습니다. 60편을 넘으면 먼저 범위를 줄여 주세요. 창을 열거나 썸네일을 보는 것만으로는 분석을 요청하지 않습니다.</p><div><button type="button" data-tai-enqueue '+(!count || count>60?'disabled':'')+'>이 범위 제목·썸네일 분석 요청</button><button type="button" data-tai-copy>수동 요청 문구 복사</button></div>'+automationView(state.automation)+'</section>'+
      '<section class="tai-queue"><h4>로컬 대기열</h4>'+jobsView(state.jobs)+'</section>'+
      (historical ? '<p class="tai-stale"><strong>이전 범위의 제목 보고서는 보존했습니다.</strong> 기존 결과의 분석 대상이 현재 확인된 롱폼 범위와 달라 이전 요약·통계를 롱폼 결과로 표시하지 않습니다. 새 보고서가 필요하면 이 범위로 요청하세요.</p>' : '')+
      '<section class="tai-report"><div class="tai-report-title"><h4>'+(data && data.rollup ? '누적 제목·썸네일 보고서 · 롱폼 '+count+'편' : combined?'저장된 제목·썸네일 보고서':'저장된 제목 보고서')+'</h4>'+((data && data.snapshot) ? '<span>'+esc(data.snapshot.scope === 'folder' ? '폴더 전체' : '현재 조건')+' · '+esc(stamp(data.snapshot.createdAt))+'</span>' : '')+'</div>'+(view.subset ? coverageView(data.snapshot,count,view.folderBasis)+view.notice : '')+(combined ? thumbnailCoverageView(data.report) : '')+((scope === 'current' && count > 0 && count < 10) ? '<p class="tai-small-scope">현재 선택은 '+count+'개 제목입니다. 범위가 작거나 한 채널에 치우쳤다면 비교 결과를 일반화하지 마세요.</p>' : '')+analysisIntro(data,combined)+
      '<div class="tai-tabs" role="tablist" aria-label="제목 패턴 종류">'+tabs(data,state)+'</div><div class="tai-layout"><nav class="tai-list" aria-label="제목 패턴 목록">'+patternList(data,state)+'</nav><section class="tai-main" aria-label="선택한 제목 패턴"><div class="tai-detail-controls"><label>근거 필터 <select data-tai-filter><option value="all">근거 전체</option><option value="above">기준 이상</option><option value="below">기준 미만 반례</option><option value="unscored">점수 미확인</option></select></label><label>근거 정렬 <select data-tai-sort><option value="score">점수순</option><option value="latest">최신순</option></select></label></div>'+reportDetail(data,state,workbench,view.notice,combined)+'</section></div></section>'+ 
      '<div class="tai-links"><button type="button" data-tai-rules>단어 규칙 보기(참고)</button><button type="button" data-tai-content>자막 내용 분석</button></div>'+(state.message?'<p class="tai-message">'+esc(state.message)+'</p>':'')+'</div>';
  }
  function create(options) {
    options = options || {}; if (!options.root) throw new Error('TitleAIPanel.create requires root');
    var root = options.root, api = options.api || {}, getContext = options.getContext, workbench = options.workbench, dead = false, unsub = null;
    var state = {scope:typeof options.getGroupAutomation==='function'&&options.getGroupAutomation().enabled?'folder':'current',data:null,jobs:[],kind:'needs',patternId:'',evidenceFilter:'all',sort:'score',visible:INITIAL,message:'',requestJobId:'',automation:{enabled:false},groupAutomation:{enabled:false}};
    function context() { try { return typeof getContext === 'function' ? (getContext() || {}) : {}; } catch (_) { return {}; } }
    var exactData = null; // Keep the API lookup separate from the report selected for reading.
    function draw() { state.engineStatus=groupUI.getEngineStatus(options); if(typeof options.getGroupAutomation==='function')state.groupAutomation=options.getGroupAutomation(); if (!dead) { var c = context(), view = resolveView(state,c,exactData); state.data = view.data; normalize(state,view.data); root.innerHTML = renderView(state,c,workbench,view); var f=root.querySelector && root.querySelector('[data-tai-filter]'), s=root.querySelector && root.querySelector('[data-tai-sort]'); if(f) f.value=state.evidenceFilter;if(s) s.value=state.sort; } }
    async function call(name,args) { if (typeof api[name] !== 'function') throw new Error(name+' API를 사용할 수 없습니다.'); return api[name].apply(api,args||[]); }
    var refreshId = 0;
    async function refresh() { var seq = ++refreshId; try { var count=publicRows(context(),state.scope).filter(format.isLongForm).length; var values = await Promise.all([count && count<=60 ? call('get',[state.scope]) : Promise.resolve(null),call('jobs'),typeof api.automation==='function'?call('automation'):Promise.resolve({enabled:false})]); if (seq !== refreshId || dead) return state; exactData = values[0] || null; state.jobs = arr(values[1]); state.automation=values[2]||{enabled:false}; var requested=state.jobs.find(function(j){return j.id===state.requestJobId;}); if(requested&&requested.status==='completed')state.message=(isCombined(requested)?'제목·썸네일 분석':'제목 분석')+'이 완료되어 결과를 저장했습니다.';else if(requested&&requested.status==='paused')state.message='제목 분석이 일시중지되었습니다. 오류 안내를 확인해 주세요.';else if(requested&&requested.status==='cancelled')state.message='제목 분석 요청을 취소했습니다.'; } catch(e) { exactData=null; state.jobs=[]; state.message='불러오기 실패: '+(str(e && e.message)||'알 수 없는 오류'); } draw(); return state; }
    async function enqueue() { try { var count=publicRows(context(),state.scope).filter(format.isLongForm).length; if (!count || count>60) {state.message='확인된 롱폼 제목 1~60개만 요청할 수 있습니다.';draw();return;} var r=await call('enqueue',[state.scope,{refreshSources:true}]); state.requestJobId=r&&r.id||'';state.automation=typeof api.automation==='function'?await call('automation'):{enabled:false};state.message=enqueueMessage(r,state.automation); await refresh(); } catch(e) { state.message='요청 등록 실패: '+(str(e && e.message)||'알 수 없는 오류'); draw(); } }
    async function copy() { var phrase='효랑 제목 AI 대기열 처리해줘'; try { if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('clipboard'); await navigator.clipboard.writeText(phrase); state.message='요청 문구를 복사했습니다. 복사는 실행이 아닙니다.'; } catch (_) { state.message='요청 문구: '+phrase; } draw(); }
    async function click(e) { var b=e.target && e.target.closest && e.target.closest('[data-tai-zoom],[data-tai-preview-back],[data-tai-preview-more],[data-tai-scope],[data-tai-refresh],[data-tai-enqueue],[data-tai-copy],[data-tai-kind],[data-tai-pattern],[data-tai-more],[data-pw-more],[data-tai-resume],[data-tai-cancel],[data-tai-rules],[data-tai-content]'); if(!b || dead) return;
      if(b.hasAttribute('data-tai-zoom')) {state.focusId=b.getAttribute('data-tai-zoom');draw();var back=root.querySelector && root.querySelector('[data-tai-preview-back]');if(back)back.focus();}
      else if(b.hasAttribute('data-tai-preview-back')) {var previous=state.focusId;state.focusId='';draw();if (/^[A-Za-z0-9_-]{11}$/.test(previous)) {var trigger=root.querySelector && root.querySelector('[data-tai-zoom="'+previous+'"]');if(trigger)trigger.focus();}}
      else if(b.hasAttribute('data-tai-preview-more')) {state.previewVisible=(state.previewVisible||4)+6;draw();}
      else if(b.hasAttribute('data-tai-scope')) { state.previewVisible=4;state.focusId='';state.scope=b.getAttribute('data-tai-scope')==='folder'?'folder':'current'; exactData=null; state.kind='needs';state.patternId=''; state.visible=INITIAL; draw(); await refresh(); }
      else if(b.hasAttribute('data-tai-refresh')) await refresh(); else if(b.hasAttribute('data-tai-enqueue')) await enqueue(); else if(b.hasAttribute('data-tai-copy')) await copy();
      else if(b.hasAttribute('data-tai-kind')) {state.kind=b.getAttribute('data-tai-kind');state.patternId='';state.visible=INITIAL;draw();}
      else if(b.hasAttribute('data-tai-pattern')) {state.patternId=b.getAttribute('data-tai-pattern');state.visible=INITIAL;draw();}
      else if(b.hasAttribute('data-tai-more') || b.hasAttribute('data-pw-more')) {state.visible+=INITIAL;draw();}
      else if(b.hasAttribute('data-tai-rules') && typeof options.onRuleReference==='function') options.onRuleReference();
      else if(b.hasAttribute('data-tai-content') && typeof options.onContentAI==='function') options.onContentAI();
      else if(b.hasAttribute('data-tai-resume')) {try{await call('resume',[b.getAttribute('data-job')]);await refresh();}catch(x){state.message='재개 실패: '+(str(x&&x.message)||'알 수 없는 오류');draw();}}
      else if(b.hasAttribute('data-tai-cancel')) {try{await call('cancel',[b.getAttribute('data-job')]);await refresh();}catch(x){state.message='취소 실패: '+(str(x&&x.message)||'알 수 없는 오류');draw();}}
    }
    function change(e) { var x=e.target;if(!x)return;if(x.matches && x.matches('[data-tai-filter]')){state.evidenceFilter=x.value;state.visible=INITIAL;draw();}else if(x.matches && x.matches('[data-tai-sort]')){state.sort=x.value;draw();} }
    // Some videos lack a max-resolution thumbnail. Fall back only to the same canonical ID.
    function imageStatus(e) {var image=e.target, id=image && image.getAttribute && image.getAttribute('data-tai-image');if(!id || !/^[A-Za-z0-9_-]{11}$/.test(id) || !(e.type==='error' || (image.naturalWidth && image.naturalWidth<=120)))return;var base='https://i.ytimg.com/vi/'+id+'/';if(image.getAttribute('src')===base+'maxresdefault.jpg')image.setAttribute('src',base+'mqdefault.jpg');}
    root.addEventListener('load',imageStatus,true);root.addEventListener('error',imageStatus,true);
    root.addEventListener('click',click); root.addEventListener('change',change); if(typeof api.subscribe==='function') { try { var r=api.subscribe(function(){refresh();}); if(typeof r==='function')unsub=r; }catch(_){ } } draw(); refresh();
    return {open:function(){if(!dead){draw();root.hidden=false;refresh();}},refresh:refresh,destroy:function(){dead=true;if(unsub)unsub();root.removeEventListener('load',imageStatus,true);root.removeEventListener('error',imageStatus,true);root.removeEventListener('click',click);root.removeEventListener('change',change);root.innerHTML='';}};
  }
  return {create:create,render:render,_test:{safeSegments:safeSegments,scopeVideos:scopeVideos,statusLabel:statusLabel,enqueueMessage:enqueueMessage,automationStale:automationStale}};
});
