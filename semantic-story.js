import {song,bounds,candidates} from './studio.js';
import {isRawPhoto} from './photo-formats.mjs';
import {cachedValue,cacheWrite,clearAssetKinds} from './library-cache.mjs';
import {rankSemanticMatches} from './semantic-story.mjs';
import {reportTask,finishTask,showStatus} from './activity.js';
const $=id=>document.getElementById(id);
let libraryContext,analysis,story,controller,activeJob,running=false,pendingApply=false;
const strength=()=>({strict:{minimum:.26,margin:.01},balanced:{minimum:.24,margin:.006},playful:{minimum:.22,margin:.003}}[$('semantic-strength').value]);
function update(){ $('semantic-run').disabled=running||!libraryContext||!song;$('semantic-clear').disabled=running; }
function clearStory(){pendingApply=false;analysis=story=null;$('semantic-enabled').checked=false;$('semantic-transcript-details').hidden=true;$('semantic-lyrics-source').hidden=true;$('semantic-transcript').replaceChildren();}
async function request(path,body,signal,headers){const response=await fetch('/api/semantic/'+path,{method:'POST',body,signal,headers});if(!response.ok)throw Error(await response.text());return response.json();}
async function cancel(){controller?.abort();if(activeJob){const job=activeJob;activeJob=null;await request('cancel/'+job).catch(()=>{});}}
function refreshMatches(){
 if(!$('semantic-offset').reportValidity())return;
 if(!analysis){window.dispatchEvent(new Event('gaudo:semanticready'));return;}
 const matches=rankSemanticMatches(analysis.speech.segments.map(segment=>({...segment,start:segment.start+(Number($('semantic-offset').value)||0),end:segment.end+(Number($('semantic-offset').value)||0)})),analysis.images,strength());
 for(const match of matches){const section=song?.sections?.findLast(([time])=>time<=match.start);match.chorus=/chorus|refrain/i.test(section?.[1]||'');}
 story={matches,group:libraryContext?.group};
 const count=matches.filter(match=>match.accepted&&($('semantic-scope').value!=='chorus'||match.refrain||match.chorus)).length;
 $('semantic-status').textContent=analysis.images.length.toLocaleString('en')+' photos labeled · '+analysis.cached.toLocaleString('en')+' cached image features · '+count+' usable lyric/image matches · '+(analysis.speech.title?[analysis.speech.artist,analysis.speech.title].filter(Boolean).join(' — ')+' · ':'')+(analysis.speech.textSource||'local CPU analysis')+(analysis.speech.identification?' · '+analysis.speech.identification:'')+'. Unmatched parts use the normal photo story.';
 if(count===0)$('semantic-enabled').checked=false;
 if(document.body.classList.contains('is-exporting')){pendingApply=true;return;}pendingApply=false;
 window.dispatchEvent(new CustomEvent('gaudo:semanticselection',{detail:{group:story.group,keys:matches.filter(match=>$('semantic-enabled').checked&&match.accepted).flatMap(match=>match.choices.slice(0,3).map(choice=>choice.key))}}));
 window.dispatchEvent(new Event('gaudo:semanticready'));
}
export function semanticSettings(){return {story:$('semantic-enabled').checked?story:null,scope:$('semantic-scope').value,chronological:$('semantic-chronological').checked,labels:analysis?.images||[],refrains:(analysis?.speech.segments||[]).filter(segment=>segment.refrain)};}
function showTranscript(speech){
 const link=$('semantic-lyrics-source');link.hidden=!speech.sourceUrl;if(speech.sourceUrl)link.href=speech.sourceUrl;
 const list=$('semantic-transcript');list.replaceChildren();for(const segment of speech.segments){const p=document.createElement('p');p.textContent=Math.floor(segment.start/60)+':'+String(Math.floor(segment.start%60)).padStart(2,'0')+' · '+segment.text+(segment.reliable?'':' · uncertain');list.append(p);} $('semantic-transcript-details').hidden=!speech.segments.length;
}
async function waitReady(job,signal){
 while(true){signal.throwIfAborted();const status=await request('status/'+job,undefined,signal);if(status.error)throw Error(status.error);reportTask('semantic',status.phase,status.done,status.total,{priority:65});if(status.ready)return status.speech;await new Promise(resolve=>setTimeout(resolve,300));}
}
async function analyze(){
 if(running||!libraryContext||!song)return;
 const context=libraryContext,track=song,rows=candidates(context.rows).filter(row=>!isRawPhoto(row));
 if(!rows.length){showStatus('No eligible photos in this date range.',{error:true});return;}
 controller=new AbortController();const signal=controller.signal;running=true;update();$('semantic-cancel').hidden=false;
 try{
  const theme=$('semantic-context').value.trim(),online=$('semantic-online').checked,fingerprint=online&&$('semantic-fingerprint').checked;
  const keyBytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['semantic-3-multilingual',track.fingerprint||[track.file.name,track.file.size,track.file.lastModified],theme,online,fingerprint,rows.map(row=>[row.id,row.additional?.thumbnail?.cache_key,row.additional?.description,row.additional?.tag,row.additional?.address])])));
  const cacheKey=[...new Uint8Array(keyBytes)].map(value=>value.toString(16).padStart(2,'0')).join('');
  let computed=false;
  reportTask('semantic','Opening cached local song story',null,null,{priority:65});
  const result=await cachedValue(context.group,'semantic-story-v1',cacheKey,async()=>{
   computed=true;const query=new URLSearchParams({group:context.group,context:theme,online:String(online),fingerprint:String(fingerprint)});
   const {job}=await request('start?'+query,track.file);activeJob=job;signal.throwIfAborted();
   const speech=await waitReady(job,signal),images=[];let cursor=0,cached=0,finished=0;
   const imageWorker=async()=>{
    while(cursor<rows.length){signal.throwIfAborted();const index=cursor++,row=rows[index],blob=await context.library.previewAny(row);if(!blob){finished++;continue;}
     let bitmap;try{bitmap=await createImageBitmap(blob);}catch{finished++;continue;}
     const canvas=document.createElement('canvas'),scale=Math.min(1,448/Math.max(bitmap.width,bitmap.height));canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
     const preview=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
     const meta=row.additional||{},metadata=[meta.description,meta.tag,meta.address].flatMap(function strings(value){if(typeof value==='string')return [value];if(Array.isArray(value))return value.flatMap(strings);if(value&&typeof value==='object')return Object.values(value).flatMap(strings);return [];}).join(' · ').slice(0,1000);
     const image=await request('image/'+job+'/'+index,preview,signal,{'x-photo-metadata':encodeURIComponent(metadata)});
     image.key=JSON.stringify([context.group,row.id,row.additional?.thumbnail?.cache_key]);images.push(image);if(image.cached)cached++;finished++;
     await cacheWrite(context.group,'semantic-labels-v1',JSON.stringify([row.id,row.additional?.thumbnail?.cache_key]),{labels:image.labels,model:'CLIP ViT-B/32'});
     reportTask('semantic','Labeling and matching photos locally · '+finished.toLocaleString('en')+' / '+rows.length.toLocaleString('en')+' · '+cached.toLocaleString('en')+' cached',finished,rows.length,{priority:65});
    }
   };
   await Promise.all([imageWorker(),imageWorker()]);return {speech,images,cached};
  });
  signal.throwIfAborted();if(libraryContext!==context||song!==track)return;
  analysis=result;if(!computed)analysis={...result,cached:result.images.length};showTranscript(result.speech);$('semantic-enabled').checked=true;refreshMatches();showStatus('Local song story ready · '+result.images.length.toLocaleString('en')+' photos analyzed. Uncertain matches fall back to the normal sequence.');
 }catch(error){if(signal.aborted){$('semantic-status').textContent='Local analysis canceled. The normal photo story remains available.';}else{$('semantic-status').textContent='Local matching could not finish: '+error.message+' Your normal photo story remains available.';showStatus(error.message,{error:true});}}
 finally{await cancel();running=false;$('semantic-cancel').hidden=true;finishTask('semantic');update();}
}
$('semantic-run').onclick=analyze;$('semantic-cancel').onclick=cancel;
$('semantic-clear').onclick=async()=>{try{await cancel();await request('cache',JSON.stringify({clear:true}),undefined,{'Content-Type':'application/json'});await clearAssetKinds(['semantic-story-v1','semantic-labels-v1']);clearStory();window.dispatchEvent(new Event('gaudo:semanticreset'));window.dispatchEvent(new Event('gaudo:semanticcleared'));$('semantic-status').textContent='Local AI analysis cache cleared. Downloaded models were kept.';window.dispatchEvent(new Event('gaudo:semanticready'));}catch(error){showStatus(error.message,{error:true});}};
for(const id of ['semantic-scope','semantic-strength','semantic-enabled','semantic-chronological','semantic-offset'])$(id).onchange=refreshMatches;
$('semantic-context').onchange=()=>{cancel();clearStory();$('semantic-status').textContent='Theme changed. Analyze again to apply the new context.';window.dispatchEvent(new Event('gaudo:semanticreset'));window.dispatchEvent(new Event('gaudo:semanticready'));};
window.addEventListener('gaudo:libraryready',event=>{libraryContext=event.detail;update();});
window.addEventListener('gaudo:libraryreset',()=>{cancel();libraryContext=null;clearStory();update();});
window.addEventListener('gaudo:musicchange',()=>{cancel();clearStory();$('semantic-status').textContent=song?'Ready to analyze this song and the selected person locally.':'Choose a person and add music to start.';update();});
window.addEventListener('gaudo:cacheclearing',event=>{if(!event.detail.group||event.detail.group===libraryContext?.group){cancel();clearStory();request('cache',JSON.stringify({clear:true,group:event.detail.group}),undefined,{'Content-Type':'application/json'}).catch(()=>{});}});
window.addEventListener('pagehide',()=>{if(activeJob)fetch('/api/semantic/cancel/'+activeJob,{method:'POST',keepalive:true}).catch(()=>{});});
update();

$('semantic-panel').addEventListener('toggle',async()=>{if(!$('semantic-panel').open)return;try{const info=await request('cache',JSON.stringify({clear:false}),undefined,{'Content-Type':'application/json'});$('semantic-cache-state').textContent='Local AI cache: '+(info.analysisBytes/1e6).toFixed(1)+' MB · '+info.images+' image features · '+info.songs+' song transcripts · model weights: '+(info.modelBytes/1e6).toFixed(0)+' MB'+(info.modelsReady?' · ready':' · downloaded on explicit first use');}catch{}});

for(const id of ['fromDate','toDate'])$(id).addEventListener('change',()=>{cancel();clearStory();$('semantic-status').textContent='Date range changed. Analyze again for this selection.';window.dispatchEvent(new Event('gaudo:semanticreset'));});

for(const id of ['semantic-online','semantic-fingerprint'])$(id).onchange=()=>{cancel();$('semantic-fingerprint').disabled=!$('semantic-online').checked;clearStory();$('semantic-status').textContent='Song lookup settings changed. Analyze again to apply them.';window.dispatchEvent(new Event('gaudo:semanticreset'));window.dispatchEvent(new Event('gaudo:semanticready'));};

window.addEventListener('gaudo:exportbusy',event=>{if(!event.detail.busy&&pendingApply)setTimeout(()=>{if(pendingApply&&!document.body.classList.contains('is-exporting'))refreshMatches();},1000);});
