// Editorial public topics. Never derive seeds or candidate creators from local user data.
import {randomUUID} from 'node:crypto';
import {lstat,readFile,writeFile,rename,rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import Request from './research-request.js';
import {searchPublicPage,samplePublicCreator,withSearchMetadata} from './research.mjs';

export const TOPICS=Object.freeze(['여행 브이로그','혼자 여행','국내 당일치기','일본 여행','일상 브이로그','자취 브이로그','먹방 브이로그','직장인 브이로그']);
const MAX_CREATORS=24, WORKERS=3, TARGET=460, HISTORY_RESERVE=60;
const requireValue=(ok,msg)=>{if(!ok)throw new Error(msg);};
async function pool(inputs,fn){
  const results=new Array(inputs.length); let i=0;
  await Promise.all(Array.from({length:Math.min(inputs.length,WORKERS)},async()=>{
    while(i<inputs.length){const at=i++;try{results[at]=await fn(inputs[at]);}catch{results[at]=null;}}
  }));return results;
}
function* interleave(groups){
  const max=Math.max(0,...groups.map(group=>group?.length||0));
  for(let i=0;i<max;i++)for(const group of groups)if(group?.[i])yield group[i];
}
function insert(map,v){
  const prev=map.get(v.id);requireValue(!prev || prev.youtubeChannelId===v.youtubeChannelId,'Conflicting public video identity.');
  if(!prev)map.set(v.id,v);
}
export async function collectResearchFeed({fetcher=fetch,now=new Date().toISOString(),existing={version:1,updatedAt:null,videos:[]}}={}){
  const updatedAt=new Date(now).toISOString(),history=Request.catalog(existing).videos;
  const pages=await pool(TOPICS,async topic=>Request.catalog({version:1,updatedAt,videos:await searchPublicPage(topic,fetcher)}).videos);
  const hits=new Map();for(const v of interleave(pages))insert(hits,v);
  requireValue(hits.size>0,'No fresh public search videos; previous research files preserved.');
  // Round-robin order gives later topics a chance at the global 24-feed budget.
  const creators=[...new Set([...hits.values()].map(v=>v.youtubeChannelId))].slice(0,MAX_CREATORS);
  const samples=await pool(creators,uc=>samplePublicCreator(uc,fetcher,updatedAt));
  const fresh=new Map(),rss=new Set();
  for(const v of interleave(samples)){
    insert(fresh,hits.has(v.id)?withSearchMetadata(v,hits.get(v.id)):v);rss.add(v.id);
  }
  for(const v of hits.values())insert(fresh,v);
  const old=[];for(const v of history){
    if(fresh.has(v.id))requireValue(fresh.get(v.id).youtubeChannelId===v.youtubeChannelId,'Conflicting public catalog history.');
    else old.push(v);
  }
  // Prefer fresh measured rows, retain some history, and reserve space below the hard
  // schema cap for subsequent interactive requests (new rows append to the catalog).
  const current=[...fresh.values()].slice(0,TARGET-Math.min(old.length,HISTORY_RESERVE));
  const keep=TARGET-current.length,retained=keep?old.slice(-keep):[];
  const catalog=Request.catalog({version:1,updatedAt,videos:[...current,...retained]});
  const info=(key,rows)=>({...key,status:rows===null?'error':rows.length?'ok':'empty',count:rows?.length||0});
  const topics=TOPICS.map((topic,i)=>info({topic},pages[i])),feeds=creators.map((youtubeChannelId,i)=>info({youtubeChannelId},samples[i]));
  const manifest={version:1,source:'youtube-public-search+creator-rss',updatedAt,status:[...topics,...feeds].some(s=>s.status!=='ok')?'partial':'ok',
    topics,feeds,searchVideoIds:current.filter(v=>hits.has(v.id)).map(v=>v.id),rssVideoIds:current.filter(v=>rss.has(v.id)).map(v=>v.id),
    freshVideoCount:current.length,retainedVideoCount:retained.length,videoCount:catalog.videos.length};
  return {catalog,manifest};
}
async function readOptional(file,max){
  let stat;try{stat=await lstat(file);}catch(e){if(e.code==='ENOENT')return null;throw e;}
  requireValue(stat.isFile() && stat.size<=max,'Unexpected public research file.');return readFile(file,'utf8');
}
// Shared workflow concurrency must serialize repository writers. Stage both documents
// first, restore the catalog if the manifest rename fails. No issue receipts or board writes.
export async function refreshResearchFeed({dir='.',fetcher=fetch,now=new Date().toISOString()}={}){
  const cat=path.resolve(dir,'research-data.json'),meta=path.resolve(dir,'research-feed.json');
  const original=await readOptional(cat,6000000);await readOptional(meta,100000);
  const {catalog,manifest}=await collectResearchFeed({fetcher,now,existing:original===null?undefined:JSON.parse(original)});
  const suffix='.'+randomUUID()+'.tmp',c=cat+suffix,m=meta+suffix,backup=c+'.old';let replaced=false;
  try{
    await writeFile(c,JSON.stringify(catalog,null,2)+'\n',{flag:'wx'});
    await writeFile(m,JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
    if(original!==null)await writeFile(backup,original,{flag:'wx'});
    await rename(c,cat);replaced=true;await rename(m,meta);
  }catch(e){if(replaced){if(original===null)await rm(cat);else await rename(backup,cat);}throw e;}
  finally{await Promise.all([c,m,backup].map(f=>rm(f,{force:true})));}
  return manifest;
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{requireValue(process.argv.length===2,'Usage: node research-feed.mjs');const m=await refreshResearchFeed();
    console.log('Public research '+m.status+': '+m.freshVideoCount+' fresh videos; '+m.rssVideoIds.length+' verified RSS measurements; '+m.retainedVideoCount+' retained.');
    for(const s of [...m.topics,...m.feeds])if(s.status!=='ok')console.log((s.topic||s.youtubeChannelId)+': '+s.status);
  }catch(e){console.error('Public research refresh failed: '+(e?.message==='No fresh public search videos; previous research files preserved.'?e.message:'Invalid source identity, public catalog or storage failure.'));process.exitCode=1;}
}
