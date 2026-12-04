import assert from 'node:assert/strict';
import workbench from './pattern-workbench.js';

const evidence = (o={}) => ({id:'dQw4w9WgXcQ',title:'<script>위험</script> 절약',channelId:'c1',channelName:'채널 & 하나',score:0,scoreMode:'provider',views:0,viewsDisplay:'0회',viewsAsOf:'2026-11-30',publishedAt:'2026-11-03',format:'long',isLiveContent:false,spans:[{start:8,end:10}],youtubeUrl:'https://evil.example/not-a-video',thumbnail:'https://evil.example/x.jpg',...o});
const pattern = (o={}) => ({id:'p1',kind:'needs',label:'절약',description:'반복 제목',hypothesis:'시청자의 실제 동기가 아니라 제목에서 본 가설',testQuestion:'다른 채널에서도 반복되는가?',matchedCount:3,channelCount:1,scoredCount:2,aboveCount:1,belowCount:1,unscoredCount:1,matchedMedian:1,otherMedian:null,maxChannelShare:1,channelCounts:[],limitations:['작은 표본'],evidence:[evidence(),evidence({id:'M7lc1UVf-VE',score:2,title:'절약하는 방법',publishedAt:'2026-10-01'}),evidence({id:'9bZkp7q19f0',score:null,title:'점수 없는 절약',publishedAt:null})],...o});
const report = (p=pattern()) => ({method:'title-rules-v2',scoreMode:'provider',threshold:1.5,videoCount:8,channelCount:1,scoredCount:2,aboveCount:1,unscoredCount:1,duplicateCount:0,formatCounts:{long:8,short:0,unknown:0},liveCount:0,overallMedian:1.2,channelCounts:[],warnings:[{code:'small',text:'표본이 작습니다.'}],categories:{needs:[p],topics:[],titles:[]},unmatchedIds:[]});
const engine={segments:(title)=>[{text:title.slice(0,title.lastIndexOf('절약')),matched:false},{text:'절약',matched:true}]};
function html(state={}) {return workbench.renderReport({report:report(),engine,state:{kind:'needs',patternId:'p1',visible:6,...state},callbacks:{analyze:()=>{},save:()=>{},isSaved:()=>false}});}
assert.match(html(),/&lt;script&gt;위험&lt;\/script&gt;/,'titles are escaped');
assert.match(html(),/<mark>절약<\/mark>/,'engine segments are marked');
assert.match(html(),/기준 이상/,'score classification is explicitly labeled in rendered evidence');
assert.match(html(),/실제 근거/,'evidence-first section is explicit');
assert.match(html(),/조회 0회/,'real zero views are retained');
assert.match(html(),/0배/,'real zero score is retained');
assert.ok(!html().includes('0점'),'research/provider scores are ratios, never points');
assert.match(html(),/조회 0회/,'numeric zero view takes precedence over display fallback');
assert.match(html(),/범위 대비 3 \/ 8/,'coverage uses matched and report video denominator');
assert.match(html(),/배수 확인 2 \/ 3/,'scored denominator is explicit');
assert.match(html(),/배수 미확인/,'null score is labeled unknown');
assert.ok(!html().includes('evil.example'),'arbitrary supplied URLs are never rendered');
assert.match(html(),/youtube\.com\/watch\?v=dQw4w9WgXcQ/,'valid IDs produce canonical YouTube links');
assert.match(html(),/i\.ytimg\.com\/vi\/dQw4w9WgXcQ/,'valid IDs produce canonical thumbnails');
assert.match(html(),/한 채널 근거입니다/,'single channel is explicit');
assert.match(workbench.renderReport({report:report(pattern({matchedCount:1})),engine,state:{kind:'needs',patternId:'p1'}}),/탐색용 단일사례 · 반복 미확인/,'singleton patterns are explicitly exploratory');
const untrusted = workbench.renderReport({report:report(pattern({evidence:[evidence({id:'bad',youtubeUrl:'https://evil.invalid/?v=dQw4w9WgXcQ'})]})),engine,state:{kind:'needs',patternId:'p1'}});
assert.ok(!untrusted.includes('youtube.com/watch?v=dQw4w9WgXcQ'),'untrusted URL cannot supply a video ID');
const trusted = workbench.renderReport({report:report(pattern({evidence:[evidence({id:'bad',youtubeUrl:'https://www.youtube.com/watch?v=dQw4w9WgXcQ'})]})),engine,state:{kind:'needs',patternId:'p1'}});
assert.match(trusted,/youtube\.com\/watch\?v=dQw4w9WgXcQ/,'trusted canonical YouTube URL may supply a video ID');
assert.match(html({evidenceFilter:'below'}),/기준 미만 반례/,'below filter shows actual counterexample');
assert.ok(!html({evidenceFilter:'below'}).includes('점수 없는 절약'),'below filter excludes unscored');
assert.match(html({evidenceFilter:'unscored'}),/점수 없는 <mark>절약<\/mark>/,'unscored filter shows unscored evidence');
assert.match(html({visible:1}),/1 \/ 3개 표시 · 전체 근거 3개/,'pagination uses filtered visible count and full denominator');
assert.match(workbench.renderReport({report:report(pattern({evidence:[]})),engine,state:{kind:'needs',patternId:'p1'}}),/이 조건의 실제 근거가 없습니다/,'empty evidence state is explicit');
assert.match(workbench.renderReport({report:report(pattern()),engine,state:{kind:'topics',patternId:'missing'}}),/발견한 반복 패턴이 없습니다/,'empty category is explicit');
console.log('pattern-workbench: 24 assertions passed');
for(const [mode,label] of [['research','자체 배수'],['provider','원본 수집배수']]){
 const root={innerHTML:'',addEventListener(){},removeEventListener(){},contains(){return true;},querySelector(){return null;}};
 const controller=workbench.create({root,engine:{...engine,analyze(_v,_c,o){return{...report(),scoreMode:o.scoreMode};}},getContext:()=>({currentVideos:Array(8).fill(evidence()),folderVideos:Array(8).fill(evidence()),channels:[{id:'c1',name:'채널'}],folderName:'합성 자료',scoreMode:mode,threshold:1.5})});controller.open();assert.ok(root.innerHTML.includes('<strong>'+label+'</strong>'),'score source label matches actual selected mode');
}
assert.match(html(),/<p class="pw-kicker">욕망 가설<\/p>/,'category labels are Korean');assert.ok(!html().includes('T00:00:00'),'ISO machine timestamps are not shown verbatim');

const clarityRoot={innerHTML:'',handlers:{},addEventListener(name,fn){this.handlers[name]=fn;},removeEventListener(){},contains(){return true;},querySelector(){return null;}};let contentTransfers=0;const clarityController=workbench.create({root:clarityRoot,engine:{...engine,analyze(){return report();}},getContext:()=>({currentVideos:[],folderVideos:[],channels:[],folderName:'Fixture',scoreMode:'provider'}),onContentAI(){contentTransfers++;}});clarityController.open();assert.match(clarityRoot.innerHTML,/현재 화면: 제목 규칙 분석/);assert.match(clarityRoot.innerHTML,/자료·배수 해석 안내 1개/);assert.ok(!clarityRoot.innerHTML.includes('해석 주의: 제목 자동 규칙'));assert.ok(!clarityRoot.innerHTML.includes('범위·점수·형식 관련 주의'));assert.match(clarityRoot.innerHTML,/Aside AI 자막 분석으로 이동/);clarityRoot.handlers.click({target:{closest:()=>({dataset:{},hasAttribute:n=>n==='data-pw-content-ai'})}});assert.equal(contentTransfers,1);clarityController.destroy();


// Thumbnail evidence is opt-in for verified stored combined reports, never for rules/legacy.
const sourceVideo=evidence({title:'<제목>만',spans:[{start:0,end:4}],thumbnailText:'첫 줄\n<문구>&',thumbnailSpans:[{start:4,end:8}]});
const sourceReport=report(pattern({evidence:[sourceVideo]}));
const rangedEngine={segments:(t,spans)=>{
  const s=spans[0]; return s?[{text:t.slice(0,s.start),matched:false},{text:t.slice(s.start,s.end),matched:true},{text:t.slice(s.end),matched:false}]:[{text:t,matched:false}];
}};
const sourceOpts={report:sourceReport,engine:rangedEngine};
const paired=workbench.renderReport({...sourceOpts,thumbnailEvidence:true});
assert.match(paired,/<strong class="pw-source-label">원제목<\/strong><mark>&lt;제목&gt;<\/mark>만<\/p>/);
assert.match(paired,/<strong class="pw-source-label">썸네일 문구<\/strong>첫 줄\n<mark>&lt;문구&gt;<\/mark>&amp;<\/p>/);
const rules=workbench.renderReport(sourceOpts);
assert.match(rules,/<mark>&lt;제목&gt;<\/mark>만/);
assert.doesNotMatch(rules,/원제목|썸네일 문구|&lt;문구&gt;/);
