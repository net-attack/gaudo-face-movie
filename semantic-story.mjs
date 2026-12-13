import {photoKey} from './story-plan.mjs';
import {sourcePhoto} from './music-story.mjs';
const keyOf=photo=>photo.file?.storyId||photoKey(photo);
export function rankSemanticMatches(segments,images,{minimum=.26,margin=.01}={}){
 return segments.map((segment,index)=>{
  const choices=images.filter(image=>!image.error&&Number.isFinite(image.scores?.[index])).map(image=>({key:image.key,score:image.scores[index]})).sort((a,b)=>b.score-a.score);
  const baseline=choices[Math.floor(choices.length/2)]?.score;
  const accepted=Boolean(segment.reliable&&choices[0]?.score>=minimum&&(choices.length===1||choices[0].score-baseline>=margin));
  return {...segment,index,choices:choices.filter(choice=>choice.score>=Math.max(minimum,(choices[0]?.score||0)-.04)).slice(0,32),accepted};
 });
}
export function arrangeSemantic(input,available,story,{start=0,duration=0,scope='chorus',chronological=true,allowReuse=false,includeAll=false,times}={}){
 const eligible=new Map(available.filter(photo=>photo.policy!=='exclude').map(photo=>[keyOf(photo),sourcePhoto(photo)]));
 const result=input.slice(),used=new Set();let matched=0,eligibleSegments=0;
 for(let i=0;i<result.length;i++){
  const time=times?.[i]??result[i].sequence?.time??start+i*duration/Math.max(1,result.length);
  const segment=story.matches?.find(segment=>segment.start<=time&&segment.end>time&&segment.accepted&&(scope!=='chorus'||segment.refrain||segment.chorus));
  if(!segment){used.add(keyOf(result[i]));continue;}eligibleSegments++;
  const original=result[i],last=i?result[i-1]:null,next=result[i+1];
  let earliest=last?.taken??-Infinity,latest=next?.taken??Infinity;
  if(latest<earliest)earliest=-Infinity; // A deliberate repeat block starts a new capture-order run.
  const choice=segment.choices.find(choice=>{
   const photo=eligible.get(choice.key);if(!photo||(!allowReuse&&used.has(choice.key)))return false;
   if(last&&available.length>1&&keyOf(last)===choice.key)return false;
   if(original.policy==='keep'&&keyOf(original)!==choice.key)return false;
   if(chronological&&(!(photo.taken>=earliest)||!(photo.taken<=latest)))return false;
   if(includeAll&&(!result.slice(i).some(item=>keyOf(item)===choice.key)))return false;
   if(includeAll&&chronological&&choice.key!==keyOf(original))return false;
   return true;
  });
  if(!choice){used.add(keyOf(original));continue;}
  if(includeAll&&!allowReuse){const j=result.findIndex((photo,j)=>j>=i&&keyOf(photo)===choice.key);if(j>=0)[result[i],result[j]]=[result[j],result[i]];}
  const photo=eligible.get(choice.key);
  result[i]={...photo,sourcePhoto:photo,sequence:original.sequence,story:{...photo.story,reason:'Experimental lyric/image match',lyricMatch:{segment:segment.index,score:choice.score}}};
  used.add(choice.key);matched++;
 }
 return {photos:result,matched,eligibleSegments};
}
