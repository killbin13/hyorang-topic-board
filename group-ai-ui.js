/* Public UI text only. No model calls or private payloads. */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./ai-engine.js') : root.AIEngine);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.GroupAIUI = api;
})(globalThis, function (engine) {
  'use strict';
  const recorded = v => typeof v === 'string' ? v.trim() : '';
  function modelText(model) {
    if (!model || !engine || typeof engine.label !== 'function') return '미기록';
    return recorded(engine.label(model)) || '미기록';
  }
  function asOf(value) {
    if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return '';
    return ' (' + new Intl.DateTimeFormat('ko-KR', { timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false }).format(new Date(value)) + ' KST)';
  }
  function getEngineStatus(options) {
    try { return typeof options.getEngineStatus === 'function' ? options.getEngineStatus() || null : null; }
    catch (_) { return { version:1, route:'aside-agent', error:'unavailable' }; }
  }
  function engineStatusView(value) {
    const status = value && value.version === 1 && value.route === 'aside-agent' ? value : {};
    const config = status.configuredModel, execution = status.lastObservedExecution;
    const runtime = execution && execution.source === 'runtime' ? execution : null;
    return '<section class="ai-engine-status" aria-label="Aside AI 모델 정보"><p><b>루틴 설정 모델:</b> ' + esc(modelText(config)) + esc(asOf(status.configuredAt)) + '</p>' +
      '<p><b>최근 실행에서 확인된 모델:</b> ' + esc(modelText(runtime)) + (runtime ? esc(asOf(status.observedAt)) : '') + '</p>' +
      (execution && (execution.source === 'routine-config' || execution.source === 'connection-only') ? '<p>최근 작업 기록: ' + esc(modelText(execution)) + esc(asOf(status.observedAt)) + '</p>' : '') +
      '<p>모델 변경: Aside의 ‘효랑 그룹 AI 자동분석 · 10분’ 루틴에서 <b>MODEL</b>을 변경하세요. 루틴 설정값은 실제 실행 모델을 확인한 기록이 아닙니다.</p>' +
      (status.error ? '<p>모델 상태를 확인할 수 없습니다. Aside에서 루틴 설정을 확인하세요.</p>' : '') + '</section>';
  }
  function resultModelView(result) {
    if (!result || !engine) return '미기록';
    // Old imports may lack a provider. Preserve their raw model without inferring a provider.
    if (!recorded(result.provider)) return '공급자 미기록 · ' + esc(recorded(result.model) || '모델 ID 미기록');
    if (result.provider !== engine.PROVIDER && result.provider !== engine.LEGACY_PROVIDER) {
      return esc(recorded(result.provider)) + ' · ' + esc(recorded(result.model) || '모델 ID 미기록');
    }
    const label = engine.label(result);
    const source = result.execution && result.execution.source;
    return esc(recorded(label) || '미기록') + (source === 'routine-config' ? ' (실제 실행 모델 미확인)' : source === 'runtime' ? ' (실행 기록)' : '');
  }
  function executionNotice(a){
    if(!a||typeof a.enabled!=='boolean')return '';
    var title='',detail='';
    if(!a.enabled){title='자동 확인 꺼짐';detail='그룹 설정과 별개로 Aside 자동 확인이 꺼져 있습니다. 기존 요청은 보존됩니다.';}
    else if(a.lastState==='error'){title='자동 실행 연결 오류';detail='자동분석 설정은 켜져 있지만 최근 실행에 오류가 있습니다. 대기 중 요청과 기존 결과는 보존됩니다.';}
    else if(a.lastState==='paused'){title='자동 실행 일시중지';detail='자동분석 설정은 유지되며 확인이 필요한 작업은 자동 재시도하지 않습니다.';}
    else if(a.lastCheckedAt&&a.fresh===false){title='자동 확인 지연';detail='자동분석 설정은 켜져 있지만 최근 자동 확인이 없습니다. PC·Aside 및 기존 모델 연결을 확인하세요.';}
    else if(a.lastState==='processing'||a.lastState==='checking'){title='자동 확인 진행 중';detail='현재 기존 Aside가 대기열을 확인하거나 처리하고 있습니다.';}
    else if(!a.lastCheckedAt){title='첫 자동 확인 대기';detail='설정은 켜져 있으며 아직 실제 확인 기록이 없습니다.';}
    else {title='최근 자동 확인 정상';detail='완료 기록이 아닌 실제 최근 대기열 확인 상태입니다.';}
    return '<p class="group-ai-warning" role="status" aria-label="자동 실행 상태"><b>'+esc(title)+'</b> · '+esc(detail)+(a.lastCheckedAt?esc(asOf(a.lastCheckedAt)):'')+'</p>';
  }
  function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}function count(v){return Number.isInteger(v)&&v>=0?v:0;}function render(s){s=s||{};if(s.contextSource==='research'&&s.contentEnabled===false)return '<section class="group-ai-auto"><strong>내용분석 OFF</strong><p>저장된 내용 결과를 볼 수 있습니다. 이 영상에 새 자막 분석을 등록하려면 위 스위치를 켜세요.</p></section>';if(s.contextSource==='research'&&s.enabled)return '<section class="group-ai-auto"><strong>선택 롱폼 영상 내용분석 · 10분 자동 확인</strong><p>등록한 요청은 기존 Aside가 순차 처리합니다. 검색한 영상을 그룹에 자동 추가하거나 그룹 전체 범위를 바꾸지는 않습니다. PC·Aside 실행이 필요합니다.</p></section>';if(!s.enabled)return '<section class="group-ai-auto"><strong>그룹 자동분석 꺼짐</strong><p>기존 결과와 요청을 보존합니다.'+(s.contentEnabled===false?' 내용분석 OFF 상태에서는 새 내용 요청도 중지됩니다.':' 수동 요청은 사용할 수 있습니다.')+'</p></section>';var labels={baseline:'기존 결과 유지',empty:'영상 없음',queued:'대기',processing:'처리 중',completed:'완료',paused:'일시중지',cancelled:'취소',retry:'등록 재시도 필요','scope-too-large':'60편 초과 · 자동 갱신 보류'};var delta=Number.isInteger(s.titleDeltaCount);return '<section class="group-ai-auto"><strong>그룹 자동분석 켜짐 · 10분 확인</strong>'+executionNotice(s.automation)+'<p>'+(delta?'새로 확인된 롱폼만 제목·썸네일 분석':'확인된 롱폼 영상 추가 → 그룹 롱폼 제목 갱신')+(s.contentEnabled===false?' · 내용분석 OFF.':' + 새 롱폼 영상의 자막 내용 분석.')+' 쇼츠와 형식 미확인 영상은 제외합니다. 기존 영상은 기준점으로 유지하며 자동 소급 분석하지 않습니다.</p><p>제목 '+esc(labels[s.titleStatus]||'상태 확인 중')+' · 그룹 롱폼 영상 '+count(s.memberCount)+'편 · 내용 근거 확인 '+count(s.contentDone)+'편'+(s.contentUnavailable?' · 내용 미확인 '+count(s.contentUnavailable)+'편':'')+'</p><p>전체 대기: 제목 '+count(s.pendingTitleCount)+'건 · 내용 '+count(s.pendingContentCount)+'편'+(s.contentEnabled===false&&s.pendingContentCount?' (OFF로 보류)':'')+(s.pausedCount?' · 일시중지 '+count(s.pausedCount)+'건':'')+(s.errorCount?' · 등록 확인 필요 '+count(s.errorCount)+'건':'')+'</p>'+(s.error?'<p class="group-ai-warning">'+esc(s.error)+'</p>':'')+'<small>1회에 제목 1건'+(s.contentEnabled===false?'을 처리합니다. 형식 확인은 계속합니다.':'·내용 최대 3편씩 순차 처리합니다.')+' PC·Aside 실행 필요. 새 영상 수집 주기와 별개입니다. '+(delta?'완료된 영상은 재분석하지 않으며 최대 60편씩 나누어 처리합니다.':'자동 제목 분석은 자체 배수 1.5x 기준이며 그룹 롱폼 60편 초과 시 범위를 임의로 줄이지 않습니다.')+' 자막 없음·사용량 제한은 미확인/일시중지로 남깁니다. 중지: Aside에 “효랑 그룹 자동분석 중지해줘”.</small></section>'; }
  function contentToggle(s){
    if(!s||typeof s.contentEnabled!=='boolean')return '';
    const on=s.contentEnabled;
    return '<div class="content-ai-setting"><button type="button" role="switch" aria-label="내용분석" aria-checked="'+on+'" data-content-ai-toggle>내용분석 <b>'+ (on?'ON':'OFF')+'</b></button><span>'+ (on?'확인된 롱폼의 자막 분석을 실행합니다.':'새 자막 분석 중지 · 제목분석과 기존 결과는 유지')+'</span></div>';
  }
  return { render, executionNotice, getEngineStatus, engineStatusView, resultModelView, contentToggle };
});
