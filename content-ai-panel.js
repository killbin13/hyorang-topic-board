/* Local queue UI only. It never calls a model, stores keys, or fetches transcripts. */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./group-ai-ui.js') : root.GroupAIUI,
    typeof module === 'object' && module.exports ? require('./analysis-format.js') : root.AnalysisFormat);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ContentAIPanel = api;
})(globalThis, function (groupUI, format) {
  'use strict';
  const ID = /^[A-Za-z0-9_-]{11}$/;
  const text = value => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim() : '';
  const esc = value => text(String(value == null ? '' : value)).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const validId = value => ID.test(text(value));
  const youtube = id => validId(id) ? 'https://www.youtube.com/watch?v=' + encodeURIComponent(id) : '';
  const stamp = value => { const d = new Date(value); return Number.isNaN(d.getTime()) ? '날짜 알 수 없음' : d.toLocaleString('ko-KR'); };
  const arr = value => Array.isArray(value) ? value : [];
  const safeResult = value => value && value.schemaVersion === 1 && validId(value.videoId) ? value : null;
  const resultId = value => safeResult(value) ? value.videoId : '';
  const videoId = value => text(value && (value.videoId || value.id || value.youtubeId));
  const videoTitle = value => text(value && value.title) || '영상 제목 미확인';
  const lookupTitle = (id, videos, fallback) => { const found = arr(videos).find(v => videoId(v) === id && text(v.title)); return found ? videoTitle(found) : text(fallback) || '영상 제목 미확인'; };
  const scopeVideos = (context, scope) => arr(scope === 'folder' ? context.folderVideos : context.currentVideos);
  const isPublic = v => v && ![v.privacyStatus,v.visibility].some(x => x && x !== 'public') && v.private !== true && v.isPrivate !== true;
  const publicRows = (rows,other) => {
    const hidden=new Set(), shorts=new Set(), out=new Map();
    arr(rows).concat(arr(other)).forEach(v=>{if(!v)return;const id=videoId(v);if(!isPublic(v))hidden.add(id);else if(format.classify(v)==='short')shorts.add(id);});
    arr(rows).forEach(v=>{const id=videoId(v);if(!validId(id)||hidden.has(id))return;const row=shorts.has(id)?{...v,format:'short'}:v,prev=out.get(id);if(!prev||(!format.isLongForm(prev)&&format.isLongForm(row)))out.set(id,row);});return Array.from(out.values());
  };
  const scopedRows = (context,scope) => publicRows(scopeVideos(context,scope),arr(context.allVideos).concat(arr(context.folderVideos),arr(context.currentVideos)));
  const eligible = (videos, results) => {
    const done = new Set(arr(results).map(resultId).filter(Boolean));
    const seen = new Set();
    return publicRows(videos).filter(format.isLongForm).filter(v => {
      const id = videoId(v); if (!validId(id) || seen.has(id) || done.has(id) || v.isLiveContent === true || v.live === true) return false;
      seen.add(id); return v.privacyStatus !== 'private' && v.visibility !== 'private';
    });
  };
  const selectedIds = state => arr(state.selected).filter(validId).slice(0, 3);
  const scopedSelection = (state,candidates) => { const keys = new Set(candidates.map(videoId)); return selectedIds(state).filter(id => keys.has(id)); };
  const jobsSummary = jobs => arr(jobs).reduce((out, job) => {
    const entries = arr(job && job.entries); out.total += entries.length;
    for (const e of entries) if (e && e.status) out[e.status] = (out[e.status] || 0) + 1;
    return out;
  }, { total: 0, queued: 0, processing: 0, done: 0, unavailable: 0, limited: 0, error: 0, paused:0 });
  const contentPatterns = (results, videos) => {
    const scoped = new Map(publicRows(videos).filter(format.isLongForm).map(v => [videoId(v), v])); const rows = new Map();
    for (const r of arr(results)) { if (!r || r.verification !== 'caption-quotes-checked' || !scoped.has(r.videoId)) continue; for (const p of arr(r.contentPatterns)) { const id = text(p && p.id); if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) continue; const old = rows.get(id) || { id, label: text(p.label) || id, detail: text(p.detail), sources: [], channels: new Set() }; old.sources.push(r.videoId); const channel = text(scoped.get(r.videoId).channelId); if (channel) old.channels.add(channel); rows.set(id, old); } }
    return Array.from(rows.values()).map(x => ({ ...x, sources: Array.from(new Set(x.sources)) })).sort((a, b) => b.sources.length - a.sources.length || a.id.localeCompare(b.id));
  };
  const timecode = n => { const s = Math.max(0, Math.floor(Number(n) || 0)); return (Math.floor(s / 3600) ? Math.floor(s / 3600) + ':' : '') + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  const statusLabel = s => ({queued:'대기',processing:'처리 중',done:'완료',completed:'완료',paused:'일시중지',unavailable:'내용 미확인',limited:'사용 제한',error:'오류',cancelled:'취소'})[s] || '미확인';
  const errorLabel = e => typeof e === 'string' ? e : e && (e.message || e.kind) || '';
  const evidence = (rows, id) => arr(rows).map(row => '<li><strong>' + esc(row && row.label || '관찰') + '</strong><p>' + esc(row && row.detail || '') + '</p>' + (arr(row && row.evidence).length ? '<ul class="cai-quotes">' + arr(row.evidence).map(e => '<li>' + '<a href="' + youtube(id) + '&amp;t=' + Math.max(0, Math.floor(Number(e && e.start) || 0)) + '" target="_blank" rel="noopener noreferrer">' + timecode(e && e.start) + '–' + timecode(e && e.end) + '</a>: “' + esc(e && e.quote) + '”</li>').join('') + '</ul>' : '') + '</li>').join('');
  const resultCard = (r, videos) => {
    const url = youtube(r.videoId), basis = r.basis || {}, automatic = basis.kind === 'youtube-auto-captions';
    return '<article class="cai-result">' +
      '<div class="cai-result-head"><h4>' + esc(lookupTitle(r.videoId, videos)) + '</h4>' + (url ? '<a href="' + url + '" target="_blank" rel="noopener noreferrer">YouTube 열기</a>' : '') + '</div>' +
      '<p class="cai-meta">결과에 기록된 모델: ' + groupUI.resultModelView(r) + ' · 완료: ' + esc(stamp(r.completedAt)) + ' · 자막 언어: ' + esc(basis.language || '알 수 없음') + '</p>' +
      '<p class="cai-warning">' + (automatic ? '자동 자막 기반: 오인식 가능성이 있습니다. ' : '') + '영상 화면은 읽지 않았습니다. ' + (r.verification === 'caption-quotes-checked' ? '인용 자막은 확인됨.' : '가져온 결과이며 검증되지 않음.') + '</p>' +
      '<section><h5>내용 요약</h5><p>' + esc(r.summary || '요약 없음') + '</p></section>' +
      '<section><h5>관찰된 내용</h5><ul>' + evidence(r.observations, r.videoId) + '</ul></section>' +
      '<section><h5>구성</h5><ul>' + evidence(r.structure, r.videoId) + '</ul></section>' +
      '<section><h5>동기 가설 <span>검증되지 않음</span></h5><ul>' + arr(r.motiveHypotheses).map(x => '<li><strong>' + esc(x && x.hypothesis) + '</strong><p>확인 질문: ' + esc(x && x.testQuestion) + '</p></li>').join('') + '</ul></section>' +
      (arr(r.limitations).length ? '<details><summary>한계</summary><ul>' + arr(r.limitations).map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></details>' : '') +
      '<p class="cai-meta">자막 구간 ' + esc(basis.segmentCount) + '개 · ' + esc(basis.durationSeconds) + '초 · 발화 자막 범위 ' + timecode(r.sourceCoverage && r.sourceCoverage.firstTimestamp) + '–' + timecode(r.sourceCoverage && r.sourceCoverage.lastTimestamp) + ' (무자막 구간 미분석) · 가져옴: ' + esc(stamp(basis.fetchedAt)) + '</p></article>';
  };
  function render(state, context) {
    state = state || {}; context = context || {};
    const allResults = arr(state.results).map(safeResult).filter(Boolean);
    const raw = scopedRows(context,state.scope), totals = format.summary(raw), videos = raw.filter(format.isLongForm);
    const excludedIds = new Set(raw.filter(v => !format.isLongForm(v)).map(videoId));
    const oldCount = allResults.filter(r => excludedIds.has(r.videoId)).length;
    const results = allResults.filter(r => videos.some(v => videoId(v) === r.videoId));
    const displayVideos = videos.concat(publicRows(context.allVideos),publicRows(context.folderVideos),publicRows(context.currentVideos));
    const titleFor = (id, fallback) => lookupTitle(id, displayVideos, fallback);
    const candidates = eligible(videos, results); const chosen = scopedSelection(state,candidates); const summary = jobsSummary(state.jobs);
    const folderDisabled = !arr(context.folderVideos).length;
    const contentOff = state.groupAutomation && state.groupAutomation.contentEnabled === false;
    const result = results.find(x => x.videoId === state.resultId) || results[0];
    const scopedKnown = videos.filter(v => validId(videoId(v))).length;
    const patterns = contentPatterns(results, videos);
    return '<div class="cai-panel" aria-live="polite">' +
      '<header class="cai-intro"><h3>내용 분석 · Aside AI</h3>' + (contentOff ? '<p>내용분석이 꺼져 있습니다. 기존 결과는 열어볼 수 있고 제목분석과 형식 확인은 그대로 진행됩니다.</p>' : state.groupAutomation&&state.groupAutomation.enabled ? '<p>그룹에 새로 들어온 미분석 롱폼 영상과 등록한 요청은 기존 Aside가 10분마다 자동 확인합니다. 별도 처리 문구는 필요 없습니다. 웹사이트 직접 모델 호출은 아니며 PC·Aside 실행이 필요합니다.</p>' : '<p>요청은 이 기기에만 대기열로 등록됩니다. 실제 처리는 Aside에 <b>“효랑 내용 AI 대기열 처리해줘”</b>라고 말해 실행하세요. 복사는 실행이 아닙니다. 웹사이트에서 모델을 직접 호출하는 연결은 없습니다.</p>') + '</header>' +
      (groupUI.contentToggle?groupUI.contentToggle(state.groupAutomation):'')+groupUI.engineStatusView(state.engineStatus)+
      (state.groupAutomation&&state.groupAutomation.enabled?groupUI.render(state.groupAutomation):'')+
      '<div class="cai-toolbar"><div class="cai-scope" role="group" aria-label="영상 범위"><button data-cai="scope" data-value="current" class="' + (state.scope !== 'folder' ? 'active' : '') + '">현재 영상</button><button data-cai="scope" data-value="folder" ' + (folderDisabled ? 'disabled' : '') + ' class="' + (state.scope === 'folder' ? 'active' : '') + '">폴더' + (text(context.folderName) ? ': ' + esc(context.folderName) : '') + '</button></div><button data-cai="refresh">새로고침</button></div>' +
      '<section class="cai-request"><h4>최대 3개 공개 롱폼 영상 선택</h4><p class="cai-meta">확인된 롱폼 ' + totals.long + '편 · 쇼츠 ' + totals.short + '편 제외 · 형식 미확인 ' + totals.unknown + '편 제외</p><p class="cai-meta">분석됨 ' + results.filter(r => videos.some(v => videoId(v) === r.videoId)).length + '편 / 확인된 롱폼 ' + scopedKnown + '편 · 나머지 영상의 내용은 아직 확인하지 않았습니다.</p>' +
      (candidates.length ? '<div class="cai-video-list">' + candidates.map(v => { const id = videoId(v); return '<label><input type="checkbox" data-cai="pick" value="' + esc(id) + '" ' + (chosen.includes(id) ? 'checked ' : '') + (contentOff?'disabled':'') + '>' + esc(videoTitle(v)) + '</label>'; }).join('') + '</div>' : '<p class="cai-empty">선택 가능한 미분석 비라이브 공개 영상이 없습니다.</p>') +
      '<div class="cai-actions"><button data-cai="next3" '+(contentOff?'disabled':'')+'>다음 3개 선택</button><button data-cai="enqueue" ' + (contentOff || !chosen.length ? 'disabled' : '') + '>선택 영상 요청 등록</button><button data-cai="copy" ' + (contentOff || !chosen.length ? 'disabled' : '') + '>요청 문구 복사</button></div><p class="cai-fallback">제한 시 API 대체 가능 · 미설정, 자동 과금 없음</p></section>' +
      '<section class="cai-jobs"><h4>로컬 대기열</h4>' +(contentOff&&summary.queued+summary.processing>0?'<p>내용분석이 꺼져 있어 대기 요청을 보관합니다.</p>':'')+ '<p>전체 ' + summary.total + ' · 대기 ' + summary.queued + ' · 처리 중 ' + summary.processing + ' · 완료 ' + summary.done + ' · 일시중지 ' + summary.paused + ' · 내용 미확인 ' + summary.unavailable + ' · 오류 ' + (summary.limited + summary.error) + '</p>' +
      (arr(state.jobs).length ? '<div class="cai-job-list">' + arr(state.jobs).map((job, index) => '<article><strong>분석 요청 ' + (index + 1) + '</strong> <span>' + esc(statusLabel(job.status)) + '</span><p>' + arr(job.entries).map(e => esc(titleFor(e.videoId, e.title)) + ': ' + esc(statusLabel(e.status)) + (e.error ? ' (' + esc(errorLabel(e.error)) + ')' : '')).join(' · ') + '</p>' + (job.pauseReason ? '<p>중지 사유: ' + esc(job.pauseReason) + '</p>' : '') + ((job.status === 'paused' && !contentOff) ? '<button data-cai="resume" data-id="' + esc(job.id) + '">재개</button>' : '') + ((job.status === 'queued' || job.status === 'processing' || job.status === 'paused') ? '<button data-cai="cancel" data-id="' + esc(job.id) + '">취소</button>' : '') + '</article>').join('') + '</div>' : '<p class="cai-empty">등록된 작업이 없습니다.</p>') + '</section>' +
      '<section class="cai-patterns"><h4>내용에서 발견한 패턴</h4><p class="cai-meta">실제 자막 분석에서 찾은 내용 패턴만 묶었습니다. 제목 규칙이나 성과 일반화가 아닙니다. 자막 분석 완료 ' + results.filter(r => r.verification === 'caption-quotes-checked').length + '편 / 확인된 롱폼 ' + scopedKnown + '편.</p>' + (patterns.length ? '<div class="cai-pattern-list">' + patterns.map(p => '<article><strong>' + esc(p.label) + '</strong><p>' + esc(p.detail || '설명 없음') + '</p><small>' + (p.sources.length < 2 ? '탐색 사례/반복미확인' : '확인된 분석 ' + p.sources.length + '건') + (p.channels.size ? ' · 채널 ' + p.channels.size + '개' : '') + '</small><div>' + p.sources.map(id => '<button data-cai="result" data-id="' + esc(id) + '">근거 영상: ' + esc(titleFor(id)) + '</button>').join('') + '</div></article>').join('') + '</div>' : '<p class="cai-empty">확인된 자막 분석에서 저장된 내용 패턴이 없습니다.</p>') + '</section>' +
      '<section class="cai-results"><h4>저장된 분석 결과</h4><p class="cai-meta">현재 롱폼 범위에 저장된 분석만 표시합니다. 나머지 영상의 내용은 아직 확인하지 않았습니다.</p>' +
      (oldCount ? '<p class="cai-history">이전 범위의 저장 결과 '+oldCount+'편은 보존했습니다. 쇼츠 또는 형식 미확인 영상은 현재 롱폼 결과와 패턴 집계에 포함하지 않습니다.</p>' : '') +
      (results.length ? '<div class="cai-result-select">' + results.map(r => '<button data-cai="result" data-id="' + esc(r.videoId) + '" title="' + esc(titleFor(r.videoId)) + '" aria-pressed="' + ((result && result.videoId) === r.videoId ? 'true' : 'false') + '" class="' + ((result && result.videoId) === r.videoId ? 'active' : '') + '">' + esc(titleFor(r.videoId)) + '</button>').join('') + '</div>' + resultCard(result, displayVideos) : '<p class="cai-empty">저장된 분석 결과가 없습니다.</p>') + '</section>' +
      (state.message ? '<p class="cai-message">' + esc(state.message) + '</p>' : '') + '</div>';
  }
  function create(options) {
    const rootEl = options && options.root, api = options && options.api || {}, getContext = options && options.getContext;
    if (!rootEl || typeof rootEl !== 'object') throw new Error('ContentAIPanel.create requires root');
    let state = { scope: typeof options.getGroupAutomation==='function'&&options.getGroupAutomation().enabled?'folder':'current', selected: [], results: [], jobs: [], resultId: '', message: '' }, destroyed = false, unsubscribe = null;
    const context = () => { try { return typeof getContext === 'function' ? (getContext() || {}) : {}; } catch (_) { return {}; } };
    const draw = () => { state.engineStatus=groupUI.getEngineStatus(options); if(typeof options.getGroupAutomation==='function')state.groupAutomation=options.getGroupAutomation(); if (!destroyed) { const hadToggleFocus=rootEl.contains?.(document.activeElement)&&document.activeElement.hasAttribute('data-content-ai-toggle'); rootEl.innerHTML=render(state,context()); if(hadToggleFocus)rootEl.querySelector('[data-content-ai-toggle]')?.focus({preventScroll:true}); } };
    const invoke = async (name, args) => { if (typeof api[name] !== 'function') { state.message = '이 환경에서는 ' + name + ' API를 사용할 수 없습니다.'; draw(); return undefined; } try { return await api[name].apply(api, args || []); } catch (e) { state.message = name + ' 실패: ' + text(e && e.message) || '알 수 없는 오류'; draw(); return undefined; } };
    const refresh = async () => { const values = await Promise.all([invoke('list'), invoke('jobs')]); if (Array.isArray(values[0])) state.results = values[0]; if (Array.isArray(values[1])) state.jobs = values[1]; state.selected = selectedIds(state).filter(id => !state.results.some(r => r.videoId === id && r.verification === 'caption-quotes-checked')); if (!state.resultId && state.results[0]) state.resultId = resultId(state.results[0]); draw(); return state; };
    const currentSelection = () => scopedSelection(state,eligible(scopedRows(context(),state.scope),state.results));
    const requestText = () => '효랑 내용 AI 대기열 처리해줘\n영상 ID: ' + currentSelection().join(', ') + '\n자막 근거를 확인해 결과를 저장해줘.';
    const click = async event => { const node = event.target && event.target.closest && event.target.closest('[data-cai]'); if (!node || destroyed) return; const action = node.getAttribute('data-cai'), value = node.getAttribute('data-value'), id = node.getAttribute('data-id');
      if (['next3','enqueue','copy','resume'].includes(action)&&typeof options.getGroupAutomation==='function'&&options.getGroupAutomation()?.contentEnabled===false) { state.message='내용분석이 꺼져 있습니다.'; draw(); return; }
      if (action === 'scope') { state.scope = value === 'folder' ? 'folder' : 'current'; state.selected = []; draw(); }
      else if (action === 'refresh') await refresh();
      else if (action === 'next3') { state.selected = eligible(scopedRows(context(), state.scope), state.results).slice(0, 3).map(videoId); draw(); }
      else if (action === 'enqueue') { const ids = currentSelection(); if (ids.length) { const registered = await invoke('enqueue', [ids]); if (registered !== undefined) { state.message = registered ? (state.groupAutomation&&state.groupAutomation.enabled?'요청을 등록했습니다. 다음 10분 자동 확인 주기에 처리합니다.':'요청을 로컬 대기열에 등록했습니다. Aside에서 처리 문구를 보내 실제 실행하세요.') : '선택 영상은 이미 분석되어 새 요청을 만들지 않았습니다.'; await refresh(); } } }
      else if (action === 'copy') { if (!currentSelection().length) return; const value2 = requestText(); try { if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(value2); else throw new Error('clipboard unavailable'); state.message = '영상 ID만 포함한 요청 문구를 복사했습니다. 복사는 실행이 아닙니다.'; } catch (_) { state.message = '복사 기능을 사용할 수 없습니다. 요청 문구: ' + value2; } draw(); }
      else if (action === 'resume' && id) { await invoke('resume', [id]); await refresh(); }
      else if (action === 'cancel' && id) { await invoke('cancel', [id]); await refresh(); }
      else if (action === 'result' && validId(id)) { state.resultId = id; draw(); const detail = rootEl.querySelector && rootEl.querySelector('.cai-result'); if (detail && detail.scrollIntoView) detail.scrollIntoView({block:'start'}); }
    };
    const change = event => { const node = event.target; if (!node || node.getAttribute('data-cai') !== 'pick' || (typeof options.getGroupAutomation==='function'&&options.getGroupAutomation()?.contentEnabled===false)) return; const id = text(node.value); const set = new Set(currentSelection()); if (node.checked && eligible(scopedRows(context(),state.scope),state.results).some(v=>videoId(v)===id)) { if (set.size < 3) set.add(id); else state.message = '한 번에 최대 3개만 선택할 수 있습니다.'; } else set.delete(id); state.selected = Array.from(set); draw(); };
    rootEl.addEventListener && rootEl.addEventListener('click', click); rootEl.addEventListener && rootEl.addEventListener('change', change);
    if (typeof api.subscribe === 'function') { const ret = api.subscribe(() => { refresh(); }); if (typeof ret === 'function') unsubscribe = ret; }
    draw(); refresh();
    return { open(focusVideoId, openOptions) { if(openOptions&&openOptions.scope==='current')state.scope='current'; if (destroyed) return; rootEl.hidden = false; const wanted = text(focusVideoId); if (validId(wanted)) { state.resultId = wanted; const all = scopedRows(context(), state.scope); state.selected = eligible(all, state.results).some(v => videoId(v) === wanted) ? [wanted] : []; } else state.selected = eligible(scopedRows(context(), state.scope), state.results).slice(0, 3).map(videoId); draw(); }, refresh, destroy() { destroyed = true; if (unsubscribe) unsubscribe(); rootEl.removeEventListener && rootEl.removeEventListener('click', click); rootEl.removeEventListener && rootEl.removeEventListener('change', change); rootEl.innerHTML = ''; } };
  }
  return { create, render, _test: { validId, eligible, jobsSummary, youtube, contentPatterns } };
});
