import {musicPacing} from './music-engine.mjs';
export const sourcePhoto=photo=>photo.sourcePhoto||photo;
export const uniquePhotos=photos=>[...new Set(photos.map(sourcePhoto))];
// Original photos stay unique in the gallery; each timeline occurrence has its own camera state.
export function musicSequence(input,audio,settings={}){
 const sources=uniquePhotos(input),mode=settings.shortage;
 if(!sources.length||!audio||!['repeat','chorus'].includes(mode))return {photos:sources,mode:'once',repeated:0};
 const start=settings.start??0,end=settings.end??audio.duration??start;
 const seconds=Math.min(Math.max(0,end-start),settings.duration>0?settings.duration:Infinity);
 const cadence=musicPacing(audio,settings)?.seconds??Math.max(1/24,settings.max||2);
 const count=Math.min(Math.floor(seconds*24+1e-8),Math.max(sources.length,Math.ceil(seconds/cadence)));
 if(count<1)return {photos:[],mode,repeated:0};
 const sections=(audio.sections||[]).filter(([time])=>Number.isFinite(time)).slice().sort((a,b)=>a[0]-b[0]);
 const phrases=(settings.refrains||[]).map(segment=>({...segment,section:[segment.start,'Chorus phrase:'+segment.refrain]}));
 const sectionAt=time=>phrases.find(segment=>segment.start<=time&&segment.end>time)?.section||sections.findLast(([at])=>at<=time);
 const motifs=new Map(),seen=new Set(),photos=[];let cursor=0,last=-1,previousSection;
 for(let i=0;i<count;i++){
  const time=start+i*seconds/count,section=sectionAt(time);
  const label=String(section?.[1]||''),chorus=mode==='chorus'&&/chorus|refrain/i.test(label);
  const key=chorus?'chorus:'+label.toLowerCase():null;
  if(section!==previousSection){if(key&&!motifs.has(key))motifs.set(key,{indices:[],complete:false});previousSection=section;}
  const motif=key?motifs.get(key):null,offset=section?Math.floor((time-section[0])/Math.max(1/24,seconds/count)):0;
  let index=motif?.complete&&motif.indices.length?motif.indices[offset%motif.indices.length]:cursor%sources.length;
  if(count-i<=sources.length-seen.size)index=sources.findIndex((_,j)=>!seen.has(j));
  if(index<0)index=cursor%sources.length;
  if(index===last&&sources.length>1)index=(index+1)%sources.length;
  const repeated=seen.has(index);seen.add(index);last=index;
  const original=sources[index];
  photos.push({...original,sourcePhoto:original,story:{...original.story,reason:repeated?(motif?.complete?'Repeated chorus motif':'Reused to cover the full song'):original.story?.reason},sequence:{source:index,repeated,motif:key,time}});
  if(motif&&!motif.complete)motif.indices.push(index);
  const nextTime=start+(i+1)*seconds/count,nextSection=sectionAt(nextTime);
  if(motif&&nextSection!==section)motif.complete=true;
  cursor++;
 }
 return {photos,mode,repeated:photos.length-seen.size};
}
