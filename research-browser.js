/* Public discovery UI. Effects (including issue creation) belong to the host. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ResearchBrowser = factory();
})(globalThis, function () {
  'use strict';
  const PAGE = 24, UNKNOWN = '미확인';
  const validVideo = s => typeof s === 'string' && /^[A-Za-z0-9_-]{11}$/.test(s);
  const validChannel = s => typeof s === 'string' && /^UC[A-Za-z0-9_-]{22}$/.test(s);
  const num = n => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
  const txt = s => typeof s === 'string' ? s.trim() : '';
  const arr = a => Array.isArray(a) ? a : [];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
  const iso = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d(?:T|$)/.test(s) && Number.isFinite(Date.parse(s)) ? new Date(s).toISOString() : null;
  const date = s => s ? s.slice(0,10) : UNKNOWN;
  const count = n => n === null ? UNKNOWN : n.toLocaleString('ko-KR');
  const labels = {all:'전체',long:'일반 영상',short:'쇼츠',unknown:'형식 미확인',collected:'내 등록 채널',discovered:'YouTube 탐색 피드',research:'자체 RSS 배수',provider:'제공처 표시 배수',latest:'최신 게시순',score:'높은 배수순',views:'조회수순',title:'제목순',none:'묶지 않기',channel:'채널별',format:'영상 형식별'};
  const score = (v, mode) => mode === 'provider' ? v.providerMultiplier : v.researchMultiplier;
  function collect(context = {}) {
    const channels = new Map(arr(context.channels).filter(Boolean).map(c => [c.id,c]));
    const videos = new Map(), registeredUC = new Set(arr(context.channels).map(c=>c?.youtubeChannelId).filter(validChannel));
    for (const [source, rows] of [['collected',context.videos],['discovered',context.catalogVideos]]) {
      for (const raw of arr(rows)) {
        if (!raw || !validVideo(raw.id)) continue;
        if(videos.has(raw.id)){const prior=videos.get(raw.id);prior[source]=true;continue;}
        const id = raw.id, board = source === 'collected', ch = board && channels.get(raw.channelId);
        const uc = [ch?.youtubeChannelId,raw.youtubeChannelId].find(validChannel) || null;
        const rss = num(raw.rssViewCount), exact = num(raw.youtubeViewCountAtCheck), baseline = num(raw.researchBaselineViewCount), sample = num(raw.researchSampleSize);
        const captured = iso(raw.researchScoreAsOf), duration = num(raw.durationSeconds);
        videos.set(id, {id,videoId:id,title:txt(raw.title) || '제목 미확인',channelId:uc || txt(raw.channelId),channelName:txt(ch?.name) || txt(raw.channelName) || '채널 미확인',youtubeChannelId:uc,
          youtubeUrl:'https://www.youtube.com/watch?v='+id,thumbnail:'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg',channelUrl:uc ? 'https://www.youtube.com/channel/'+uc : null,
          source,collected:board,discovered:!board,registered:board || registeredUC.has(uc),publishedAt:iso(raw.publishedAt),durationSeconds:duration,format:['long','short'].includes(raw.format) ? raw.format : 'unknown',
          views:rss ?? exact ?? num(raw.views),viewsAsOf:rss !== null ? iso(raw.rssCheckedAt) : exact !== null ? iso(raw.youtubeMetadataCheckedAt) : null,
          providerMultiplier:num(raw.providerMultiplier),scoreAsOf:iso(raw.scoreAsOf),researchBaselineViewCount:baseline,researchSampleSize:sample,researchScoreAsOf:captured,
          researchMultiplier:rss !== null && baseline > 0 && Number.isInteger(sample) && sample >= 5 && sample <= 15 && captured ? num(raw.researchMultiplier) : null});
      }
    }
    return [...videos.values()];
  }
  function defaults(view, mode) {
    return {query:'',format:'all',months:view === 'outlier' ? 3 : 0,minScore:view === 'outlier' ? 3 : 0,scoreMode:'research',source:'discovered',channel:'all',minViews:'',maxViews:'',sort:view === 'outlier' ? 'score' : 'latest',group:'none',limit:PAGE};
  }
  function cutoff(now, months) {
    const stamp = iso(now); if (!stamp) return null;
    const d = new Date(stamp), day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth()-months);
    const end = new Date(d); end.setUTCMonth(d.getUTCMonth()+1,0); d.setUTCDate(Math.min(day,end.getUTCDate())); return d.toISOString();
  }
  const fold = s => s.normalize('NFKC').toLocaleLowerCase('ko-KR');
  const terms = q => [...fold(txt(q)).matchAll(/"([^"]+)"|([^\s"]+)/gu)].map(m=>m[1] || m[2]);
  const bound = n => n === '' || n == null ? null : num(Number(n));
  const desc = (a,b) => a === b ? 0 : a == null ? 1 : b == null ? -1 : a < b ? 1 : -1;
  function filter(rows, state, now) {
    const words = terms(state.query), from = cutoff(now,state.months), to = iso(now), low = bound(state.minViews), high = bound(state.maxViews);
    const result = rows.filter(v => {
      const hay = fold(v.title+'\n'+v.channelName), value = score(v,state.scoreMode);
      return (state.format === 'all' || v.format === state.format) && (state.source === 'all' || v[state.source] === true) && (state.channel === 'all' || v.channelId === state.channel) &&
        (!state.months || (from && v.publishedAt && v.publishedAt >= from && v.publishedAt <= to)) && (!state.minScore || (value !== null && value >= state.minScore)) &&
        (low === null || (v.views !== null && v.views >= low)) && (high === null || (v.views !== null && v.views <= high)) && words.every(w=>hay.includes(w));
    });
    return result.sort((a,b) => (state.sort === 'title' ? a.title.localeCompare(b.title,'ko') : state.sort === 'views' ? desc(a.views,b.views) : state.sort === 'latest' ? desc(a.publishedAt,b.publishedAt) : desc(score(a,state.scoreMode),score(b,state.scoreMode))) || desc(a.publishedAt,b.publishedAt) || a.id.localeCompare(b.id));
  }
  function issueLink(raw) {
    try {
      const u = new URL(raw);
      return u.origin === 'https://github.com' && u.pathname === '/killbin13/hyorang-topic-board/issues/new' && !u.username && !u.password && !u.hash && [...u.searchParams.keys()].every(k=>k==='title'||k==='body') && ['title','body'].every(k=>u.searchParams.getAll(k).length === 1) ? u.href : null;
    } catch { return null; }
  }
  function option(v,name,current) {return '<option value="'+esc(v)+'"'+(String(v)===String(current)?' selected':'')+'>'+esc(name)+'</option>';}
  function select(name,label,options,current) {return '<label>'+label+'<select name="'+name+'">'+options.map(([k,v])=>option(k,v,current)).join('')+'</select></label>';}
  function chooser(s,key,label,values) {return select(key,label,values.map(k=>[k,labels[k]]),s[key]);}
  function numberField(name,label,value,step) {return '<label>'+label+'<input type="number" min="0" step="'+step+'" name="'+name+'" value="'+esc(value)+'" placeholder="제한 없음"></label>';}
  function toolbar(s,rows) {
    const channels = [...new Map(rows.filter(v=>v.channelId).map(v=>[v.channelId,v.channelName])).entries()].sort((a,b)=>a[1].localeCompare(b[1],'ko'));
    return '<form class="rb-toolbar" data-rb-form="filter"><div class="rb-section-head"><h3>탐색 필터</h3><span>등록하지 않은 채널도 포함 · 게시된 탐색 피드에서 검색</span></div><div class="rb-fields"><label class="rb-keyword">제목 · 채널 키워드<input type="search" name="query" maxlength="200" value="'+esc(s.query)+'" placeholder="공백으로 여러 단어, 큰따옴표로 구문 검색"></label>'+
      chooser(s,'source','탐색 대상',['discovered','collected','all'])+select('channel','채널',[['all','전체 채널'],...channels],s.channel)+chooser(s,'format','영상 형식',['all','long','short','unknown'])+
      select('months','게시 기간',[[0,'전체 기간'],...[1,3,6,12].map(n=>[n,'최근 '+n+'개월'])],s.months)+chooser(s,'scoreMode','배수 기준',['research','provider'])+numberField('minScore','최소 배수 (×)',s.minScore,'any')+
      numberField('minViews','최소 조회수',s.minViews,'1')+numberField('maxViews','최대 조회수',s.maxViews,'1')+chooser(s,'sort','정렬',['score','latest','views','title'])+chooser(s,'group','결과 묶기',['none','channel','format'])+
      '</div><div class="rb-actions"><button class="rb-primary" type="submit">필터 적용</button><button type="button" data-rb-act="reset">이 화면 필터 초기화</button></div></form>';
  }
  const durationLabel = n => n === null ? UNKNOWN : (Math.floor(n/3600) ? Math.floor(n/3600)+':'+String(Math.floor(n/60)%60).padStart(2,'0') : Math.floor(n/60))+':'+String(Math.floor(n)%60).padStart(2,'0');
  const external = ' target="_blank" rel="noopener noreferrer"';
  function action(name,id,label,off) {return '<button type="button" data-rb-act="'+name+'" data-id="'+id+'"'+(off?' disabled':'')+'>'+label+'</button>';}
  // A host with a validated catalog-backed bookmark and manual-analysis store may opt in.
  const actionable=(v,ctx)=>v.registered || (ctx.allowDiscoveredActions===true && validVideo(v.id) && validChannel(v.youtubeChannelId));
  function card(v,mode,opts) {
    const enabled=actionable(v,opts), s=score(v,mode), isSaved=enabled && opts.isSaved?.(v.id), own=v.researchMultiplier;
    return '<article class="rb-card"><a class="rb-cover" href="'+v.youtubeUrl+'"'+external+' aria-label="YouTube에서 '+esc(v.title)+' 보기"><img loading="lazy" decoding="async" referrerpolicy="no-referrer" src="'+v.thumbnail+'" alt=""><span>'+labels[v.format]+' · '+durationLabel(v.durationSeconds)+'</span></a><div class="rb-copy"><div class="rb-kicker"><span>'+labels[v.source]+'</span><strong>'+labels[mode]+' '+(s === null ? UNKNOWN : count(s)+'×')+'</strong></div><h4><a href="'+v.youtubeUrl+'"'+external+'>'+esc(v.title)+'</a></h4><p class="rb-channel">'+esc(v.channelName)+'</p><p>게시 '+date(v.publishedAt)+' · 조회 '+count(v.views)+(v.views!==null?'회':'')+'</p><details><summary>관측값과 기준</summary><dl><dt>조회수 관측일</dt><dd>'+date(v.viewsAsOf)+'</dd><dt>자체 배수</dt><dd>'+(own === null ? UNKNOWN : count(own)+'×')+'</dd><dt>기준 중앙값</dt><dd>'+count(v.researchBaselineViewCount)+'</dd><dt>채널 표본</dt><dd>'+count(v.researchSampleSize)+(v.researchSampleSize===null?'':'개')+'</dd><dt>자체 배수 관측일</dt><dd>'+date(v.researchScoreAsOf)+'</dd><dt>제공처 표시 배수</dt><dd>'+(v.providerMultiplier===null?UNKNOWN:count(v.providerMultiplier)+'×')+'</dd><dt>제공처 관측일</dt><dd>'+date(v.scoreAsOf)+'</dd></dl></details><div class="rb-actions">'+
      (enabled ? action('save',v.id,isSaved?'저장됨':'저장',isSaved || !opts.onSave)+action('analyze',v.id,'분석 열기',!opts.onAnalyze) : '')+(!v.registered ? (v.youtubeChannelId ? action('add',v.id,'채널 그룹 등록',!opts.onAddChannel) : '<a href="'+v.youtubeUrl+'"'+external+'>YouTube에서 보기</a>') : '')+'</div>'+(!v.registered && v.youtubeChannelId ? '<small>그룹 등록은 채널의 최신 피드를 수집합니다.'+(enabled?' 저장·분석은 그룹 등록 없이 가능합니다.':' 보드에 수집된 영상만 저장·분석할 수 있습니다.')+'</small>' : '')+'</div></article>'; 
  }
  function receipt(state,rows,mode,opts) {
    if (!state) return '';
    const text = esc(txt(state.query)), check = '<button type="button" data-rb-act="check"'+(!opts.onCheckSearch?' disabled':'')+'>처리 결과 확인</button>';
    let content = '';
    if (state.status === 'needs-submit') {const link=issueLink(state.issueUrl); content='<p>아직 제출되지 않았습니다. 소유자가 GitHub에서 Create를 한 번 눌러 주세요.</p>'+(link ? '<a class="rb-link" href="'+esc(link)+'"'+external+'>GitHub 이슈 작성 열기 ↗</a>' : '<p>안전한 이슈 작성 링크를 확인할 수 없습니다.</p>')+check;}
    else if (state.status === 'pending') content='<p>처리 대기 중입니다. 완료 후 결과를 확인해 주세요.</p>'+check;
    else if (state.status === 'error') content='<p>검색 요청 실패: '+esc(txt(state.error) || '결과를 가져오지 못했습니다.')+'</p>'+check;
    else if (state.status === 'success') {
      const ids=[...new Set(arr(state.videoIds).filter(validVideo))], byId=new Map(rows.map(v=>[v.id,v])), hits=ids.map(id=>byId.get(id)).filter(Boolean);
      content='<p>'+(ids.length ? '요청 결과 '+ids.length+'개 · 현재 목록에서 확인 '+hits.length+'개' : '검색이 완료되었지만 일치하는 공개 영상이 없습니다.')+'</p>'+(hits.length ? '<div class="rb-grid">'+hits.map(v=>card(v,mode,opts)).join('')+'</div>' : '')+(hits.length<ids.length ? '<p>아직 목록에 반영되지 않은 결과가 있습니다.</p>'+check : '');
    } else return '';
    return '<section class="rb-receipt" aria-label="공개 검색 처리 결과"><h3>최근 공개 요청: '+text+'</h3>'+content+'</section>';
  }
  function discovery(draft, opts) {
    return '<section class="rb-discovery"><div class="rb-section-head"><h3>다른 주제로 YouTube 검색</h3><span>등록 채널 제한 없음</span></div><p>등록하지 않은 채널까지 검색합니다. 검색어는 <b>공개 GitHub 이슈</b>에 기록되며, 소유자가 이슈 작성 화면에서 Create를 한 번 눌러야 시작됩니다. 유료 API와 Vidoutliers 쿼터는 사용하지 않습니다.</p><form data-rb-form="discover"><label>공개할 검색어<input name="publicQuery" type="text" minlength="2" maxlength="160" required autocomplete="off" value="'+esc(draft.query)+'" placeholder="예: 제주 혼자 여행"></label><label class="rb-consent"><input type="checkbox" name="publicConsent" data-public-query-consent required'+(draft.consent?' checked':'')+'>이 검색어가 공개되는 것에 동의합니다.</label><button type="submit" data-public-search-request class="rb-primary"'+(!opts.onSearch?' disabled':'')+'>공개 검색 요청</button></form></section>';
  }
  function cards(rows,state,opts) {
    const groups=new Map();
    for (const v of rows.slice(0,state.limit)) {
      const k=state.group==='channel'?v.channelId:state.group==='format'?v.format:'';
      if (!groups.has(k)) groups.set(k,[]); groups.get(k).push(v);
    }
    return [...groups.values()].map(items=>(state.group!=='none'?'<h3 class="rb-group">'+esc(state.group==='channel'?items[0].channelName:labels[items[0].format])+'</h3>':'')+'<div class="rb-grid">'+items.map(v=>card(v,state.scoreMode,opts)).join('')+'</div>').join('');
  }
  function render(view,s,ctx,opts={},draft={query:'',consent:false},notice='',formState=s) {
    opts={...opts,allowDiscoveredActions:ctx.allowDiscoveredActions===true};
    const rows=collect(ctx), scoped=rows.filter(v=>s.source==='all'||v[s.source]===true), globalRows=rows.filter(v=>v.discovered), globalChannels=new Set(globalRows.map(v=>v.youtubeChannelId).filter(Boolean)), externalChannels=new Set(globalRows.filter(v=>!v.registered).map(v=>v.youtubeChannelId).filter(Boolean)), matched=filter(rows,s,ctx.now), out=view==='outlier', scored=scoped.filter(v=>score(v,s.scoreMode)!==null).length;
    const channelCount=new Set(matched.map(v=>v.channelId).filter(Boolean)).size;
    const stat=(title,value)=>'<div><dt>'+title+'</dt><dd>'+count(value)+'</dd></div>';
    return '<section class="rb-shell rb-'+view+'" aria-label="'+(out?'리서치 아웃라이어':'영상찾기')+'"><header class="rb-hero"><div class="rb-eyebrow">'+(out?'01 / OUTLIER FEED':'02 / VIDEO FINDER')+'</div><h2>'+(out?'리서치 아웃라이어':'영상찾기')+'</h2><p>'+(out?'내가 등록하지 않은 채널에서도 평소보다 많이 본 영상을 발견합니다. 독립 공개 탐색 피드를 기본으로 비교하며, 내 등록 채널은 필터에서 따로 선택합니다.':'등록하지 않은 채널의 영상부터 둘러보세요. 여행·일상·먹방 등 공개 주제의 독립 탐색 피드에서 찾고, 다른 주제는 YouTube 공개 검색으로 요청할 수 있습니다.')+'</p><small>자료 기준일 (UTC) '+date(iso(ctx.now))+' · 탐색 피드 '+count(globalRows.length)+'편 / '+count(globalChannels.size)+'채널 · 미등록 '+count(externalChannels.size)+'채널 · 공개 검색·RSS로 수집한 표본이며 YouTube 전체 색인이 아닙니다.</small></header>'+
      (txt(ctx.catalogError) ? '<p role="status" class="rb-notice">공개 검색 목록 안내: '+esc(ctx.catalogError)+'</p>' : '')+(!out ? discovery(draft,opts)+receipt(ctx.searchState,rows,s.scoreMode,opts) : '')+toolbar(formState,rows)+
      '<div class="rb-notice" role="status" aria-live="polite">'+esc(notice)+'</div><section aria-label="필터 결과"><div class="rb-section-head"><h3>'+(out?'조건에 맞는 아웃라이어':'등록 채널과 무관한 탐색 결과')+'</h3><span>'+labels[s.sort]+'</span></div><dl class="rb-stats">'+stat('필터 일치 영상',matched.length)+stat('일치 채널',channelCount)+stat('탐색 대상 중 배수 확인',scored)+stat('탐색 대상 중 배수 미확인',scoped.length-scored)+'</dl><details class="rb-method"><summary>배수와 미확인 값 읽는 법</summary><p>자체 배수 = 같은 시점의 공개 RSS 조회수 ÷ 채널 최근 영상 최대 15개의 조회수 중앙값입니다. 조회수를 확인한 표본이 5개 이상이고 중앙값이 0보다 클 때만 표시합니다. 제공처 배수는 과거 Vidoutliers 화면에 표시된 값으로, 자체 계산과 다르며 제공처 공식은 검증되지 않았습니다.</p><p>조회수 필터는 숫자로 확인된 값만 사용합니다. 게시일이나 배수가 없는 영상은 해당 기간·최소 배수 조건에서 제외합니다. 형식 미확인은 쇼츠로 추정하지 않습니다.</p></details>'+
      (matched.length ? cards(matched,s,opts) : '<div class="rb-empty"><strong>'+(s.source==='discovered'&&!globalRows.length?'독립 탐색 피드가 아직 게시되지 않았습니다.':'일치하는 영상이 없습니다.')+'</strong><p>'+(s.source==='discovered'&&!globalRows.length?'내 등록 채널로 대신 채우지 않습니다. 공개 탐색 수집·게시 상태를 확인해 주세요.':'기간을 전체로 바꾸거나 최소 배수를 낮춰 보세요. 수집되지 않은 값은 0으로 계산하지 않습니다.')+'</p></div>')+
      '<footer class="rb-foot">'+Math.min(s.limit,matched.length)+' / '+matched.length+'개 표시'+(s.limit<matched.length ? ' '+action('more','','다음 '+Math.min(PAGE,matched.length-s.limit)+'개 보기',false) : '')+'</footer></section></section>';
  }
  const validKeys=['query','format','months','minScore','scoreMode','source','channel','minViews','maxViews','sort','group'];
  function readFilters(form,previous) {
    const next={...previous,limit:PAGE};
    for (const k of validKeys) if (form.elements[k]) next[k]=form.elements[k].value;
    const check=(key,list)=>{if (!list.includes(next[key])) throw Error('필터 값을 확인해 주세요.');};
    for (const [k,values] of Object.entries({format:['all','long','short','unknown'],source:['all','collected','discovered'],scoreMode:['research','provider'],sort:['score','latest','views','title'],group:['none','channel','format']})) check(k,values);
    next.query=txt(next.query).slice(0,200); next.months=Number(next.months); check('months',[0,1,3,6,12]);
    next.minScore=Number(next.minScore); if (num(next.minScore)===null) throw Error('최소 배수는 0 이상의 수로 입력해 주세요.');
    for (const k of ['minViews','maxViews']) if (next[k]!=='') {next[k]=Number(next[k]); if (!Number.isSafeInteger(next[k]) || next[k]<0) throw Error('조회수는 0 이상의 정수로 입력해 주세요.');}
    if (next.minViews!=='' && next.maxViews!=='' && next.minViews>next.maxViews) throw Error('최대 조회수가 최소 조회수보다 작습니다.');
    return next;
  }
  function create(opts) {
    const {root,getContext}=opts;
    const initialMode=getContext()?.scoreMode, views={outlier:defaults('outlier',initialMode), search:defaults('search',initialMode)};
    const drafts={outlier:{},search:{}}, notices={outlier:'',search:''}, draft={query:'',consent:false}, pending=new Set();
    let view=null, destroyed=false;
    const context=()=>getContext() || {};
    function refresh() {if (!destroyed && view) {const ctx=context();root.innerHTML=render(view,views[view],ctx,{...opts,isSaved:typeof ctx.isSaved==='function'?ctx.isSaved:null},draft,notices[view],{...views[view],...drafts[view]});}}
    function open(name) {if (!['outlier','search'].includes(name)) throw Error('알 수 없는 리서치 화면입니다.'); if (!destroyed) {view=name;refresh();}}
    function field(e) {
      if (!view) return; const n=e.target, form=n.form?.dataset?.rbForm;
      if (form==='filter' && validKeys.includes(n.name)) drafts[view][n.name]=n.value;
      else if (view==='search' && form==='discover') {
        if (n.name==='publicQuery' && n.value!==draft.query) {draft.query=n.value;draft.consent=false; const box=n.form.elements.publicConsent;if (box) box.checked=false;}
        if (n.name==='publicConsent') draft.consent=n.checked===true;
      }
    }
    async function run(key,fn,args,origin) {
      if (typeof fn!=='function' || pending.has(key)) return;
      pending.add(key); notices[origin]='';
      try {await fn(...args);} catch (e) {notices[origin]=typeof e?.message==='string'?e.message:'요청을 처리하지 못했습니다.';}
      finally {pending.delete(key);refresh();}
    }
    async function submit(e) {
      const form=e.target, kind=form.dataset?.rbForm;
      if (!view || !['filter','discover'].includes(kind)) return;
      e.preventDefault(); const origin=view; notices[origin]='';
      if (kind==='filter') {try {views[origin]=readFilters(form,views[origin]);drafts[origin]={};} catch (err) {notices[origin]=err.message;} refresh();return;}
      if (origin!=='search') return;
      const q=txt(form.elements.publicQuery?.value), consent=form.elements.publicConsent;
      if (!q || [...q].length<2 || [...q].length>80 || !consent?.checked || /[\p{Cc}\p{Cf}]/u.test(q)) {notices.search='2~80자의 검색어를 입력하고 공개에 동의해 주세요.'; refresh();return;}
      draft.query=q; draft.consent=false; consent.checked=false;
      await run('search',opts.onSearch,[q],origin);
    }
    async function click(e) {
      const el=e.target.closest?.('[data-rb-act]'); if (!view || !el || !root.contains(el) || el.disabled) return;
      const act=el.dataset.rbAct,id=el.dataset.id,origin=view;
      if (act==='more') {views[origin].limit+=PAGE; refresh();return;}
      if (act==='reset') {views[origin]=defaults(origin,initialMode);drafts[origin]={};notices[origin]='';refresh();return;}
      if (act==='check' && origin==='search') {await run('check',opts.onCheckSearch,[],origin);return;}
      const ctx=context(), row=collect(ctx).find(v=>v.id===id); if (!row) return;
      if (act==='save' && actionable(row,ctx) && !ctx.isSaved?.(id)) await run('save:'+id,opts.onSave,[id],origin);
      else if (act==='analyze' && actionable(row,ctx)) await run('analyze:'+id,opts.onAnalyze,[id],origin);
      else if (act==='add' && !row.registered && validChannel(row.youtubeChannelId)) await run('add:'+id,opts.onAddChannel,[{...row}],origin);
    }
    const handlers={input:field,change:field,submit,click}; for (const [k,h] of Object.entries(handlers)) root.addEventListener(k,h);
    return {open,refresh,getState:()=>({view,outlier:{...views.outlier},search:{...views.search}}),destroy(){destroyed=true;for (const [k,h] of Object.entries(handlers)) root.removeEventListener(k,h); root.innerHTML='';}};
  }
  return Object.freeze({create,defaults,collect,filter,render,issueLink,validVideo,validChannel});
});
