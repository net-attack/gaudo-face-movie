import {musicPacing} from './music-engine.mjs';
export const sourcePhoto=photo=>photo.sourcePhoto||photo;
export const uniquePhotos=photos=>[...new Set(photos.map(sourcePhoto))];
// Keep the full library intact; only the film gets a chronological, song-sized subset.
export function fitMusicPhotos(input,audio,settings={}){
 if(!audio||!input.length)return {photos:input,omitted:0};
 const seconds=Math.min(Math.max(0,(settings.end??audio.duration??0)-(settings.start??0)),settings.duration>0?settings.duration:Infinity);
 const cadence=musicPacing(audio,settings)?.seconds??Math.max(1/24,Number.isFinite(settings.min)?settings.min:.5);
 const budget=Math.min(input.length,Math.floor(seconds*24+1e-8),Math.max(1,Math.floor(seconds/cadence+1e-8)));
 if(budget>=input.length)return {photos:input,omitted:0};
 const evenly=(rows,count)=>count<=0?[]:count===1?[rows[Math.floor((rows.length-1)/2)]]:Array.from({length:count},(_,i)=>rows[Math.round(i*(rows.length-1)/(count-1))]);
 const pinned=input.map((photo,index)=>({photo,index})).filter(row=>row.photo.policy==='keep');
 const chosen=new Set(evenly(pinned,Math.min(budget,pinned.length)).map(row=>row.index));
 const remaining=input.map((_,index)=>index).filter(index=>!chosen.has(index));
 for(const index of evenly(remaining,budget-chosen.size))chosen.add(index);
 return {photos:input.filter((_,index)=>chosen.has(index)),omitted:input.length-chosen.size};
}
// Original photos stay unique in the gallery; each timeline occurrence has its own camera state.
export function musicSequence(input,audio,settings={}){
 const fitted=fitMusicPhotos(uniquePhotos(input),audio,settings),sources=fitted.photos,mode=settings.shortage;
 if(!sources.length||!audio||!['repeat','chorus'].includes(mode))return {photos:sources,mode:'once',repeated:0,omitted:fitted.omitted};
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
 return {photos,mode,repeated:photos.length-seen.size,omitted:fitted.omitted};
}
