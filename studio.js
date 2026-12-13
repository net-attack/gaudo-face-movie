import {highlightBudget,meetsVideoResolution} from "./photo-quality.mjs";
import {reportTask,finishTask,showStatus} from "./activity.js";
import {describe,highlights,styles,segment,reduceSimilar,highlightRecommendation} from "./highlights.mjs";
import {schedule,musicPacing} from "./music-engine.mjs";
const $=id=>document.getElementById(id);
export let song=null;
export const player=new Audio();
export function bounds(){
  if(!song)return [0,0];
  const start=Math.max(0,Number($("songStart").value)), end=Math.min(song.duration,$("songEnd").value===""?song.duration:Number($("songEnd").value));
  if(!(end>start)) throw Error("The music end must be after its start.");
  return [start,end];
}
function sample(rows,count){
  if(count>=rows.length)return rows.slice();
  return Array.from({length:count},(_,i)=>rows[Math.round(i*(rows.length-1)/(count-1))]);
}
function dated(rows){
  const from=$("fromDate").value,to=$("toDate").value;
  if(from && to && from>to)throw Error("The end date must be on or after the start date.");
  const min=from?new Date(from+"T00:00:00").getTime():-Infinity;
  let max=to?new Date(to+"T23:59:59.999").getTime():Infinity;
  if($("mode").value==="recent")max=Math.min(max,new Date().setHours(23,59,59,999));
  return rows.filter(r=>r.taken?r.taken>=min && r.taken<=max:!from&&!to).sort((a,b)=>(a.taken||0)-(b.taken||0));
}
function limit(){
  const n=Number($("photo-count").value);
  if(!Number.isSafeInteger(n)||n<2)throw Error("Enter a whole number of at least 2.");
  return n;
}
export function candidates(rows){
  rows=dated(rows);
  const mode=$("mode").value;
  if(["manual","auto","dedup"].includes(mode))return rows;
  const n=limit();
  if(mode==="recent")return rows.slice(-n);
  return sample(rows,Math.min(rows.length,n*($("diverse").checked?4:1)));
}
function signature(p){
  if(p.signature)return p.signature;
  const c=document.createElement("canvas");c.width=12;c.height=9;
  const ctx=c.getContext("2d");ctx.drawImage(p.image,0,0,12,9);
  return p.signature=ctx.getImageData(0,0,12,9).data;
}
function difference(a,b){
  const x=signature(a),y=signature(b);
  let sum=0;for(let i=0;i<x.length;i+=4)for(let k=0;k<3;k++)sum+=Math.abs(x[i+k]-y[i+k]);
  const pose=p=>Math.atan2(p.points[1][1]-p.points[0][1],p.points[1][0]-p.points[0][0]);
  return sum/(108*3*255)+Math.min(.25,Math.abs(pose(a)-pose(b))*.3);
}
function soundtrackPacing(){
 const [start,end]=bounds(),min=$('minShot').valueAsNumber,max=$('maxShot').valueAsNumber;
 return musicPacing(song,{start,end,min:Number.isFinite(min)?min:undefined,max:Number.isFinite(max)?max:2,mode:$('syncMode').value,feel:$('cutStyle').value,pace:$('cutPace').value,accent:$('accent').valueAsNumber});
}
export function configureHighlightBudget(rows){
  const custom=$('highlightStrategy').value==='custom';
  $('manual-highlight-count').hidden=!custom;$('highlight-density-field').hidden=custom;
  const recommendation=highlightRecommendation(rows,$('highlightDensity').value);
  const pacing=soundtrackPacing(),[start,end]=bounds(),duration=$('filmSeconds').valueAsNumber;
  const target=custom?highlightBudget($('highlightCount').value):pacing?Math.min(rows.length,Math.max(2,Math.ceil(Math.min(end-start,duration>0?duration:Infinity)/pacing.seconds))):recommendation.count;
  $('highlight-count-field').dataset.target=target;
  $('highlight-summary').textContent=custom?target.toLocaleString('en')+' requested highlight photos.':pacing?`Around ${target.toLocaleString('en')} highlights · ${pacing.label} · ${pacing.seconds.toFixed(2)} s between cuts. Similarity and quality checks may reduce the count.`:`Around ${target.toLocaleString('en')} highlights from ${recommendation.total.toLocaleString('en')} photos across ${recommendation.days.toLocaleString('en')} capture days. Similar scenes and quality checks can reduce the final count.`;
  return target;
}
export function autoPick(rows,styleName=$("cutStyle").value,reserve=1){
  const style=styles[styleName];
  const [start,end]=bounds();
  const duration=$("filmSeconds").valueAsNumber;
  const seconds=Math.min(song?end-start:style.seconds,duration>0?duration:Infinity);
  const target=$("storyCount").valueAsNumber>0?Math.floor($("storyCount").valueAsNumber):($('highlightStrategy').value==='custom'?highlightBudget($('highlightCount').value):configureHighlightBudget(rows));
  for(const row of rows)row.feature??=describe(row.image);
  return highlights(rows,Math.min(rows.length,target*reserve),style,{
    seed:$("storySeed").valueAsNumber,coverage:$("storyCoverage").valueAsNumber,
    diversity:$("storyDiversity").valueAsNumber,burstThreshold:1-$("storyBurst").valueAsNumber,
    allowSimilar:$("similarPolicy").value==="allow",
    energy:song?position=>song.envelope[Math.min(song.envelope.length-1,Math.floor((start+seconds*position)*10))]?.[1]??.5:null
  });
}
export function suggested(pool){
  const eligible=dated(pool).filter(p=>p.policy!=="exclude"&&($("photoQuality").value==="allow"||($("photoQuality").value==="source"?meetsVideoResolution(p.file.sourceResolution,Number($("exportScale").value)):Boolean(p.file.sourceResolution))));
  const set=new Set(pickEligible(eligible));
  return eligible.filter(p=>p.policy==="keep" || set.has(p));
}
function pickEligible(pool){
  const rows=dated(pool), mode=$("mode").value;
  if(mode==="auto")return autoPick(rows);
  if(mode==="dedup"){
    for(const row of rows)row.feature??=describe(row.image);
    return reduceSimilar(rows,{motion:$("keepMotion").checked});
  }
  let count=mode==="manual"?rows.length:Math.min(limit(),rows.length);

  if(mode==="recent")return rows.slice(-count);
  if(mode==="manual" || count<2)return rows;
  const span=rows.at(-1).taken-rows[0].taken;
  const result=[];
  let prev=-1;
  for(let i=0;i<count;i++){
    let best=prev+1,score=-Infinity;
    for(let j=prev+1;j<=rows.length-count+i;j++){
      const position=span>0?(rows[j].taken-rows[0].taken)/span:j/(rows.length-1);
      const diversity=$("diverse").checked && result.length?difference(rows[j],result.at(-1)):0;
      const value=-Math.abs(position-i/(count-1))+diversity/count;
      if(value>score){score=value;best=j;}
    }
    prev=best;result.push(rows[best]);
  }
  return result;
}
export let plan={ends:[0],spans:[]};
let manualFrames=[];
export function timeline(photos,restored){
  const n=photos.length;
  $("cutPace").disabled=$("syncMode").value!=="cinematic";
  const [start,end]=bounds();
  const number=(id,fallback)=>$(id).valueAsNumber>=0?$(id).valueAsNumber:fallback;
  plan=restored??schedule(n,song,{
    shots:photos,shortage:$("shortage").value,style:$("storyTransition").value,start,end,min:number("minShot",undefined),feel:$("cutStyle").value,max:number("maxShot",2),
    duration:!song && $("mode").value==="auto" ? number("filmSeconds",n*Math.max(number("minShot",.5),Math.min(number("maxShot",2),styles[$("cutStyle").value].pace))) : number("filmSeconds",0),transition:!$("cameraZoom").checked?0:number("zoomSeconds",null),
    mode:$("syncMode").value,pace:$("cutPace").value,intensity:number("intensity",1),
    accent:number("accent",1),structure:number("structure",1),speed:$("adaptiveSpeed").checked,
    markers:manualFrames});
  $("scheduleWarning").textContent=plan.warning;
  $("scheduleWarning").hidden=!plan.warning;
  $("musicSeek").max=Math.max(0,plan.ends.at(-1)-1);
  $("musicSeek").value=0;
  $("audition").disabled=n<2 || plan.ends.length<2;
  $("musicTimeline").title=(song?.sections??[]).filter(([t])=>t>=start && t<start+plan.ends.at(-1)/24)
    .map(([t,label])=>t.toFixed(1)+" s · "+label).join("\n");
  $("markerEditor").hidden=$("syncMode").value!=="manual" || n<2;
  $("markerIndex").max=Math.max(1,n-1);
  function showMarker(){
    const i=Math.max(1,Math.min(n-1,Number($("markerIndex").value)||1));
    $("markerIndex").value=i;
    $("markerFrame").value=plan.ends[i]??0;
  }
  $("markerIndex").onchange=showMarker;
  showMarker();
  return plan.ends.map(frame=>frame/24);
}
export function editMarker(){
  manualFrames=plan.ends.slice(1,-1);
  manualFrames[Number($("markerIndex").value)-1]=$("markerFrame").valueAsNumber||0;
}
export function resetMarkers(){manualFrames=[];}
let gallery={pool:[],chosen:[],update:()=>{}},galleryFilter="all",galleryLimit=80,galleryKey="";
export function editor(pool,chosen,update){
  const key=pool.map(row=>row.file?.storyId||row.name).join("|");
  if(key!==galleryKey){galleryLimit=80;galleryKey=key;}
  gallery={pool,chosen,update};renderGallery();
}
function renderGallery(){
  const {pool,chosen,update}=gallery,list=$("shots");
  const scrollTop=list.scrollTop,focused=document.activeElement?.dataset.photoKey;list.replaceChildren();
  for(const button of document.querySelectorAll('[data-gallery-filter]')){
    button.setAttribute('aria-pressed',String(button.dataset.galleryFilter===galleryFilter));
    button.onclick=()=>{galleryFilter=button.dataset.galleryFilter;galleryLimit=80;renderGallery();};
  }
  const filtered=pool.filter(photo=>galleryFilter==='all'||(galleryFilter==='selected')===chosen.includes(photo));
  const copies=filtered.map(original=>{original.feature??=describe(original.image);return {...original,original};});
  segment(copies);
  const periods=new Map();
  for(const copy of copies.slice(0,galleryLimit)){
    const date=copy.taken?new Date(copy.taken):null,key=date?date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0'):'undated';
    if(!periods.has(key))periods.set(key,{label:date?date.toLocaleDateString('en',{month:'long',year:'numeric'}):'Date unknown',scenes:new Map()});
    const scenes=periods.get(key).scenes,scene=copy.story.event+':'+copy.story.scene;
    if(!scenes.has(scene))scenes.set(scene,[]);scenes.get(scene).push(copy.original);
  }
  for(const period of periods.values()){
    const section=document.createElement('section'),heading=document.createElement('h3');section.className='photo-period';heading.textContent=period.label;section.append(heading);
    for(const scene of period.scenes.values()){
      const group=document.createElement('div');group.className='photo-scene';
      if(scene.length>1){const label=document.createElement('p');label.className='scene-label';label.textContent='Related moments · '+scene.length+' photos';group.append(label);}
      const grid=document.createElement('div');grid.className='photo-scene-grid';
      for(const photo of scene){
        const card=document.createElement('article'),label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=chosen.includes(photo);
        check.dataset.photoKey=photo.file?.storyId||photo.name;check.setAttribute('aria-label','Include in film: '+photo.name);
        const canvas=document.createElement('canvas');canvas.width=260;canvas.height=170;
        const fit=Math.min(260/photo.image.width,170/photo.image.height);canvas.getContext('2d').drawImage(photo.image,(260-photo.image.width*fit)/2,(170-photo.image.height*fit)/2,photo.image.width*fit,photo.image.height*fit);
        const toggle=document.createElement('span');toggle.append(check,document.createTextNode(' In film'));label.append(canvas,toggle);
        check.onchange=()=>{photo.policy=check.checked?'keep':'exclude';update(pool,pool.filter(row=>row===photo?check.checked:chosen.includes(row)));};
        const name=document.createElement('small');name.textContent=photo.name;name.title=photo.name;
        const date=document.createElement('small');date.textContent=photo.taken?new Date(photo.taken).toLocaleDateString('en',{day:'numeric',month:'short'}):'Date unknown';
        card.append(label,name,date);
        if(photo.file.semanticLabels?.length){const labels=document.createElement('small');labels.className='semantic-labels';labels.textContent='Local AI: '+photo.file.semanticLabels.map(item=>item.label).join(' · ');labels.title='Model suggestions, not verified NAS tags';card.append(labels);}
        const resolution=document.createElement('small'),size=photo.file.sourceResolution;resolution.textContent=size?'Original: '+size.width.toLocaleString('en')+' × '+size.height.toLocaleString('en'):'Original resolution unknown';card.append(resolution);
        const faceButton=document.createElement('button');faceButton.type='button';faceButton.className='reset-photo';faceButton.dataset.icon='face';faceButton.textContent='Choose face…';
        faceButton.onclick=()=>window.dispatchEvent(new CustomEvent('gaudo:reviewface',{detail:{storyId:photo.file.storyId}}));card.append(faceButton);
        if(photo.file?.synologyUrl){
          const link=document.createElement('a');link.className='nas-photo-link';link.dataset.icon='nas';link.textContent='Show in Synology Photos';
          link.href=photo.file.synologyUrl;link.target='_blank';link.rel='noopener noreferrer';
          link.setAttribute('aria-label','Show '+photo.name+' in Synology Photos');card.append(link);
        }
        if(photo.policy&&photo.policy!=='auto'){
          const reset=document.createElement('button');reset.type='button';reset.className='reset-photo';reset.textContent='Use suggestion';reset.onclick=()=>{photo.policy='auto';update(pool,suggested(pool));};card.append(reset);
        }
        grid.append(card);
      }
      group.append(grid);section.append(group);
    }
    list.append(section);
  }
  if(!filtered.length&&pool.length){const empty=document.createElement('p');empty.className='field-note';empty.textContent='No photos in this filter.';list.append(empty);}
  list.scrollTop=scrollTop;
  if(focused)[...list.querySelectorAll('input[data-photo-key]')].find(input=>input.dataset.photoKey===focused)?.focus({preventScroll:true});
  $("gallery-more").hidden=filtered.length<=galleryLimit;$("gallery-more").onclick=()=>{galleryLimit+=80;renderGallery();};
}
$("gallery-size").oninput=()=>$("shots").style.setProperty('--photo-size',$("gallery-size").value+'px');
export function musicUI(change,log){
  let generation=0,requestController;
  function clear(){requestController?.abort();finishTask('music');resetMarkers();$('musicTools').hidden=true;generation++;player.pause();if(player.src)URL.revokeObjectURL(player.src);player.removeAttribute('src');song=null;window.dispatchEvent(new Event('gaudo:musicchange'));$('audio-track-name').textContent='No music';$('export-music').textContent='No music';$('workspace-song-name').textContent='Optional · add a song at any time';}
  function install(metadata,file){
    song={...metadata,file};window.dispatchEvent(new Event('gaudo:musicchange'));$('audio-track-name').textContent=file.name;$('export-music').textContent=file.name;$('workspace-song-name').textContent=file.name;$('musicTools').hidden=false;player.src=URL.createObjectURL(file);$('songStart').value=0;$('songEnd').value='';
    $('songInfo').textContent=file.name+' · '+metadata.backend+(metadata.device?' · '+metadata.device.toUpperCase():'')+' · '+metadata.duration.toFixed(1)+' s · '+(metadata.warning?'Beat analysis unavailable · even cuts':metadata.beats.length?Math.round(metadata.bpm)+' BPM · '+metadata.beats.length+' beats':'Even cuts · no steady beat detected');
    change();
  }
  async function evenCuts(file){
    const audio=new Audio(),url=URL.createObjectURL(file);
    try{
      const duration=await new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(Error('The selected audio could not be opened. Check the network drive and try a local copy.')),15000);
        audio.onloadedmetadata=()=>{clearTimeout(timeout);Number.isFinite(audio.duration)&&audio.duration>0?resolve(audio.duration):reject(Error('The audio duration could not be read.'));};
        audio.onerror=()=>{clearTimeout(timeout);reject(Error('The selected audio file could not be opened.'));};audio.preload='metadata';audio.src=url;
      });
      return {duration,bpm:0,beats:[],downbeats:[],onsets:[],sections:[],envelope:Array.from({length:Math.ceil(duration*10)},()=>[0,0,0,0]),backend:'Even cuts',warning:true};
    }finally{audio.removeAttribute('src');audio.load();URL.revokeObjectURL(url);}
  }
  $('music').onchange=async()=>{
    const file=$('music').files[0];clear();const run=generation;if(!file){change();return;}
    requestController=new AbortController();$('songInfo').textContent=file.name;
    reportTask('music','Analyzing music · '+file.name,null,null,{priority:90});
    try{
      const response=await fetch('/api/export/beats',{method:'POST',body:file,signal:requestController.signal});
      if(!response.ok)throw Error(await response.text());
      const metadata=await response.json();if(run!==generation)return;
      if(!(metadata.duration>0)||!Array.isArray(metadata.beats)||!Array.isArray(metadata.envelope))throw Error('Music analysis returned incomplete data.');
      install(metadata,file);showStatus('Music ready · '+file.name+(metadata.device?' · '+metadata.device.toUpperCase():''));
    }catch(error){
      if(run!==generation)return;
      log(error.message);
      try{const metadata=await evenCuts(file);if(run!==generation)return;install(metadata,file);showStatus('Music loaded · '+file.name+' · beat analysis unavailable; using even cuts.');}
      catch(failure){if(run===generation){$('songInfo').textContent=file.name+' · could not be loaded';showStatus(failure.message,{error:true});change();}}
    }finally{if(run===generation)finishTask('music');}
  };
  $('silent').onclick=()=>{clear();$('music').value='';$('songInfo').textContent='No music selected';change();};
  for(const id of ['songStart','songEnd'])$(id).onchange=change;
}
