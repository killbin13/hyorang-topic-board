/* Local UI for already-stored title analysis. It never calls a model or sends titles itself. */
(function (root, factory) {
  var api = factory(typeof module === 'object' && module.exports ? require('./group-ai-ui.js') : root.GroupAIUI);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TitleAIPanel = api;
})(typeof window !== 'undefined' ? window : globalThis, function (groupUI) {
  'use strict';
  var INITIAL = 6;
  function arr(v) { return Array.isArray(v) ? v : []; }
  function str(v) { return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim() : ''; }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]; }); }
  function n(v) { return typeof v === 'number' && Number.isFinite(v) ? v : null; }
  function stamp(v) { var d = new Date(v); return Number.isNaN(d.getTime()) ? '시각 미확인' : new Intl.DateTimeFormat('ko-KR', { timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false }).format(d) + ' KST'; }
  function scopeVideos(c, scope) { return arr(scope === 'folder' ? c.folderVideos : c.currentVideos); }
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
  function automationView(a){a=a||{};if(!a.enabled)return '<p class="tai-queue-note">수동 처리: 등록 후 Aside에 요청 문구를 보내 실행합니다. 웹사이트가 모델을 직접 호출하지는 않습니다.</p>';var labels={checking:'대기열 확인 중',idle:'확인 완료',processing:'제목 분석 처리 중',paused:'확인 필요 · 일시중지',error:'오류 확인 필요'};return '<section class="tai-auto" role="status"><strong>10분 자동 확인 설정됨</strong><p>요청을 등록하면 다음 Aside 확인 때 처리합니다. 다음 확인까지 약 10분이며, 진행 중 작업·대기량·PC 상태에 따라 더 늦어질 수 있습니다. PC와 Aside가 켜져 있어야 합니다.</p><p>'+(a.lastCheckedAt?'최근 확인: '+esc(stamp(a.lastCheckedAt))+' · '+esc(labels[a.lastState]||'상태 미확인')+(a.lastState==='idle'&&n(a.lastProcessedCount)>0?' · 이번 확인 완료 '+esc(a.lastProcessedCount)+'건':''):'첫 자동 확인 대기 중')+((a.lastCheckedAt&&!a.fresh)?' · 최근 확인이 없습니다. PC·Aside 상태를 확인하세요.':'')+'</p>'+(a.message?'<p>'+esc(a.message)+'</p>':'')+'<details><summary>사용량·중지 안내</summary><p>대기열 확인도 Aside AI 사용량을 쓸 수 있습니다. 별도 유료 API를 쓰지는 않습니다. 중지는 Aside에 “효랑 제목 자동 처리 중지해줘”라고 요청하세요.</p></details></section>';}
function enqueueMessage(r,a){if(r===false)return '요청이 등록되지 않았습니다.';if(r&&r.status==='completed')return '이미 완료된 범위입니다. 새 작업을 만들지 않고 저장된 결과를 표시합니다.';if(r&&r.status==='processing')return '이 범위는 이미 처리 중입니다. 중복 실행하지 않습니다.';return a&&a.enabled?'자동 처리 대기열에 등록했습니다. 다음 10분 자동 확인 때 처리합니다. 등록 자체가 분석 완료는 아닙니다.':'제목 분석 요청을 로컬 대기열에 등록했습니다. Aside에서 처리 문구를 보내 실제 실행하세요.';}
  function analysisIntro(data, scope) {
    var a = data && data.analysis || {}, snap = data && data.snapshot || {};
    if (!data) return '<section class="tai-state"><strong>이 범위에 맞는 저장된 제목 분석이 없습니다.</strong><p>공개 영상 제목만 대상으로 로컬 대기열에 요청을 등록할 수 있습니다. 제목은 자막이나 시청 기록이 아닙니다.</p></section>';
    return '<section class="tai-analysis"><div><strong>저장된 제목 분석</strong><p>결과에 기록된 모델: '+groupUI.resultModelView(a)+' · 생성: '+esc(stamp(a.generatedAt))+'</p></div><p>'+esc(a.summary || '저장된 분석 요약이 없습니다.')+'</p><p class="tai-method">분석 당시 점수 지표: '+esc(scoreModeLabel(snap.scoreMode))+' · 비교 기준 '+esc(n(snap.threshold) === null ? '미확인' : snap.threshold+'배')+'. 제목의 표현을 관찰한 것이며 실제 시청자 욕구나 성과 원인을 확정하지 않습니다.</p>'+(arr(a.limitations).length ? '<details><summary>해석 한계</summary><ul>'+arr(a.limitations).map(function(x){return '<li>'+esc(x)+'</li>';}).join('')+'</ul></details>' : '')+'</section>';
  }
  function tabs(data, state) { return ['needs','topics','titles'].map(function (kind) { var count = reportCategories(data && data.report, kind).length; return '<button type="button" data-tai-kind="'+kind+'" class="'+(state.kind===kind?'active':'')+'" aria-selected="'+(state.kind===kind)+'">'+kindLabel(kind)+' <small>'+count+'</small></button>'; }).join(''); }
  function patternList(data, state) { var ps = reportCategories(data && data.report, state.kind); if (!ps.length) return '<p class="tai-empty">이 분류에 저장된 제목 패턴이 없습니다.</p>'; return ps.map(function(p) { return '<button type="button" class="tai-pattern '+(state.patternId===p.id?'active':'')+'" data-tai-pattern="'+esc(p.id)+'"><strong>'+esc(p.label || '이름 없는 패턴')+'</strong><span>근거 '+esc(p.matchedCount)+' · 채널 '+esc(p.channelCount)+'</span></button>'; }).join(''); }
  function reportDetail(data, state, workbench) {
    if (!data || !data.report) return '<section class="tai-state"><strong>결과 대기 중</strong><p>요청을 등록한 뒤 기존 Aside 처리 흐름이 분석을 저장하면 이곳에 실제 제목 근거가 표시됩니다.</p></section>';
    if (!reportCategories(data.report, state.kind).length) return '<section class="tai-state"><strong>이 분류에 저장된 제목 AI 패턴이 없습니다.</strong><p>현재 저장된 제목 분석에서 반복 근거가 확인되지 않았습니다.</p></section>';
    if (!workbench || typeof workbench.renderReport !== 'function') return '<section class="tai-state"><strong>보고서 렌더러를 불러올 수 없습니다.</strong><p>저장된 분석은 있지만 상세 보기 구성 요소가 연결되지 않았습니다.</p></section>';
    try { return '<div class="pattern-workbench tai-workbench">'+workbench.renderReport({ report:data.report, engine:{segments:safeSegments}, state:state, callbacks:{} })+'</div>'; }
    catch (_) { return '<section class="tai-state"><strong>저장된 보고서를 표시할 수 없습니다.</strong><p>분석 데이터 형식을 다시 확인해 주세요.</p></section>'; }
  }
  function jobsView(jobs) { var rows = jobRows(jobs); if (!rows.length) return '<p class="tai-empty">등록된 제목 분석 요청이 없습니다.</p>'; return '<div class="tai-jobs">'+rows.map(function(j, i) { var canStop = /^(queued|processing|paused)$/.test(j.status), problem = errorText(j.error); return '<article><strong>제목 분석 요청 '+(i+1)+'</strong><span>'+esc(statusLabel(j.status))+'</span>'+(j.pauseReason?'<p>중지 사유: '+esc(j.pauseReason)+'</p>':'')+(problem?'<p>오류: '+esc(problem)+'</p>':'')+(j.status==='paused'?'<button type="button" data-tai-resume data-job="'+esc(j.id)+'">재개</button>':'')+(canStop?'<button type="button" data-tai-cancel data-job="'+esc(j.id)+'">취소</button>':'')+'</article>'; }).join('')+'</div>'; }
  function render(state, context, workbench) {
    state = state || {}; context = context || {}; var scope = state.scope === 'folder' ? 'folder' : 'current', data = state.data || null, currentCount = arr(context.currentVideos).length, count = scopeVideos(context, scope).length, folderCount = arr(context.folderVideos).length;
    var stale = data && data.snapshot && data.snapshot.scope && data.snapshot.scope !== scope;
    return '<div class="tai-panel" aria-live="polite"><header class="tai-head"><h3>제목 분석 · Aside AI</h3><p><strong>영상의 실제 공개 제목</strong>을 읽어 패턴을 정리합니다. 자막, 영상 시청 기록, 실제 시청자 의도를 읽거나 확정하는 분석이 아닙니다.</p></header>'+
      '<div class="tai-toolbar"><div class="tai-scope" role="group" aria-label="제목 분석 범위"><button type="button" data-tai-scope="current" class="'+(scope==='current'?'active':'')+'">현재 조건 '+currentCount+'</button><button type="button" data-tai-scope="folder" '+(!folderCount?'disabled':'')+' class="'+(scope==='folder'?'active':'')+'">폴더 전체 '+folderCount+'</button></div><button type="button" data-tai-refresh>새로고침</button></div>'+
      groupUI.engineStatusView(state.engineStatus)+
      (state.groupAutomation&&state.groupAutomation.enabled?groupUI.render(state.groupAutomation):'')+
      '<section class="tai-request"><h4>'+esc(scopeName(context, scope))+' · 제목 '+count+'개</h4><p>최대 60개까지 가능합니다. 범위를 자동으로 줄이지 않습니다. 0개이거나 60개를 넘으면 요청을 등록하지 않고 이유를 표시합니다.</p><div><button type="button" data-tai-enqueue>이 범위 제목 분석 요청</button><button type="button" data-tai-copy>수동 요청 문구 복사</button></div>'+automationView(state.automation)+'</section>'+
      '<section class="tai-queue"><h4>로컬 대기열</h4>'+jobsView(state.jobs)+'</section>'+
      (stale ? '<p class="tai-stale">저장된 보고서는 '+esc(data.snapshot.scope === 'folder' ? '폴더 전체' : '현재 조건')+' 범위에서 생성되었습니다. 지금 선택한 범위와 다를 수 있습니다.</p>' : '')+
      '<section class="tai-report"><div class="tai-report-title"><h4>저장된 제목 보고서</h4>'+((data && data.snapshot) ? '<span>'+esc(data.snapshot.scope === 'folder' ? '폴더 전체' : '현재 조건')+' · '+esc(stamp(data.snapshot.createdAt))+'</span>' : '')+'</div>'+((scope === 'current' && count > 0 && count < 10) ? '<p class="tai-small-scope">현재 선택은 '+count+'개 제목입니다. 범위가 작거나 한 채널에 치우쳤다면 비교 결과를 일반화하지 마세요.</p>' : '')+analysisIntro(data,scope)+
      '<div class="tai-tabs" role="tablist" aria-label="제목 패턴 종류">'+tabs(data,state)+'</div><div class="tai-layout"><nav class="tai-list" aria-label="제목 패턴 목록">'+patternList(data,state)+'</nav><section class="tai-main" aria-label="선택한 제목 패턴"><div class="tai-detail-controls"><label>근거 필터 <select data-tai-filter><option value="all">근거 전체</option><option value="above">기준 이상</option><option value="below">기준 미만 반례</option><option value="unscored">점수 미확인</option></select></label><label>근거 정렬 <select data-tai-sort><option value="score">점수순</option><option value="latest">최신순</option></select></label></div>'+reportDetail(data,state,workbench)+'</section></div></section>'+ 
      '<div class="tai-links"><button type="button" data-tai-rules>단어 규칙 보기(참고)</button><button type="button" data-tai-content>자막 내용 분석</button></div>'+(state.message?'<p class="tai-message">'+esc(state.message)+'</p>':'')+'</div>';
  }
  function create(options) {
    options = options || {}; if (!options.root) throw new Error('TitleAIPanel.create requires root');
    var root = options.root, api = options.api || {}, getContext = options.getContext, workbench = options.workbench, dead = false, unsub = null;
    var state = {scope:typeof options.getGroupAutomation==='function'&&options.getGroupAutomation().enabled?'folder':'current',data:null,jobs:[],kind:'needs',patternId:'',evidenceFilter:'all',sort:'score',visible:INITIAL,message:'',requestJobId:'',automation:{enabled:false},groupAutomation:{enabled:false}};
    function context() { try { return typeof getContext === 'function' ? (getContext() || {}) : {}; } catch (_) { return {}; } }
    function normalize() { var ps = reportCategories(state.data && state.data.report, state.kind); if (!ps.some(function(p){return p.id===state.patternId;})) state.patternId = ps[0] ? ps[0].id : ''; }
    function draw() { state.engineStatus=groupUI.getEngineStatus(options); if(typeof options.getGroupAutomation==='function')state.groupAutomation=options.getGroupAutomation(); if (!dead) { root.innerHTML = render(state, context(), workbench); var f=root.querySelector && root.querySelector('[data-tai-filter]'), s=root.querySelector && root.querySelector('[data-tai-sort]'); if(f) f.value=state.evidenceFilter;if(s) s.value=state.sort; } }
    async function call(name,args) { if (typeof api[name] !== 'function') throw new Error(name+' API를 사용할 수 없습니다.'); return api[name].apply(api,args||[]); }
    async function refresh() { try { var values = await Promise.all([call('get',[state.scope]),call('jobs'),typeof api.automation==='function'?call('automation'):Promise.resolve({enabled:false})]); state.data = values[0] || null; state.jobs = arr(values[1]); state.automation=values[2]||{enabled:false}; var requested=state.jobs.find(function(j){return j.id===state.requestJobId;}); if(requested&&requested.status==='completed')state.message='제목 분석이 완료되어 결과를 저장했습니다.';else if(requested&&requested.status==='paused')state.message='제목 분석이 일시중지되었습니다. 오류 안내를 확인해 주세요.';else if(requested&&requested.status==='cancelled')state.message='제목 분석 요청을 취소했습니다.'; normalize(); } catch(e) { state.message='불러오기 실패: '+(str(e && e.message)||'알 수 없는 오류'); } draw(); return state; }
    async function enqueue() { try { await call('snapshot',[state.scope]); var r=await call('enqueue',[state.scope]); state.requestJobId=r&&r.id||'';state.automation=typeof api.automation==='function'?await call('automation'):{enabled:false};state.message=enqueueMessage(r,state.automation); await refresh(); } catch(e) { state.message='요청 등록 실패: '+(str(e && e.message)||'알 수 없는 오류'); draw(); } }
    async function copy() { var phrase='효랑 제목 AI 대기열 처리해줘'; try { if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('clipboard'); await navigator.clipboard.writeText(phrase); state.message='요청 문구를 복사했습니다. 복사는 실행이 아닙니다.'; } catch (_) { state.message='요청 문구: '+phrase; } draw(); }
    async function click(e) { var b=e.target && e.target.closest && e.target.closest('[data-tai-scope],[data-tai-refresh],[data-tai-enqueue],[data-tai-copy],[data-tai-kind],[data-tai-pattern],[data-tai-more],[data-pw-more],[data-tai-resume],[data-tai-cancel],[data-tai-rules],[data-tai-content]'); if(!b || dead) return;
      if(b.hasAttribute('data-tai-scope')) { state.scope=b.getAttribute('data-tai-scope')==='folder'?'folder':'current'; state.data=null; state.kind='needs';state.patternId=''; state.visible=INITIAL; draw(); await refresh(); }
      else if(b.hasAttribute('data-tai-refresh')) await refresh(); else if(b.hasAttribute('data-tai-enqueue')) await enqueue(); else if(b.hasAttribute('data-tai-copy')) await copy();
      else if(b.hasAttribute('data-tai-kind')) {state.kind=b.getAttribute('data-tai-kind');state.patternId='';state.visible=INITIAL;normalize();draw();}
      else if(b.hasAttribute('data-tai-pattern')) {state.patternId=b.getAttribute('data-tai-pattern');state.visible=INITIAL;draw();}
      else if(b.hasAttribute('data-tai-more') || b.hasAttribute('data-pw-more')) {state.visible+=INITIAL;draw();}
      else if(b.hasAttribute('data-tai-rules') && typeof options.onRuleReference==='function') options.onRuleReference();
      else if(b.hasAttribute('data-tai-content') && typeof options.onContentAI==='function') options.onContentAI();
      else if(b.hasAttribute('data-tai-resume')) {try{await call('resume',[b.getAttribute('data-job')]);await refresh();}catch(x){state.message='재개 실패: '+(str(x&&x.message)||'알 수 없는 오류');draw();}}
      else if(b.hasAttribute('data-tai-cancel')) {try{await call('cancel',[b.getAttribute('data-job')]);await refresh();}catch(x){state.message='취소 실패: '+(str(x&&x.message)||'알 수 없는 오류');draw();}}
    }
    function change(e) { var x=e.target;if(!x)return;if(x.matches && x.matches('[data-tai-filter]')){state.evidenceFilter=x.value;state.visible=INITIAL;draw();}else if(x.matches && x.matches('[data-tai-sort]')){state.sort=x.value;draw();} }
    root.addEventListener('click',click); root.addEventListener('change',change); if(typeof api.subscribe==='function') { try { var r=api.subscribe(function(){refresh();}); if(typeof r==='function')unsub=r; }catch(_){ } } draw(); refresh();
    return {open:function(){if(!dead){root.hidden=false;refresh();}},refresh:refresh,destroy:function(){dead=true;if(unsub)unsub();root.removeEventListener('click',click);root.removeEventListener('change',change);root.innerHTML='';}};
  }
  return {create:create,render:render,_test:{safeSegments:safeSegments,scopeVideos:scopeVideos,statusLabel:statusLabel,enqueueMessage:enqueueMessage}};
});
