import {isRawPhoto} from "./photo-formats.mjs";
import {setMosaicView,clearMosaicView} from "./mosaic-viewer.js";
import {mosaicTargets} from "./mosaic-targets.mjs";
import {originalBitmap} from "./original-photo.js";
import {reportTask,finishTask,showStatus} from './activity.js';
import {cachedValue} from './library-cache.mjs';
import {mosaicDimensions} from './mosaic-plan.mjs';
import {nasPhotoUrl} from './nas-links.mjs';
import {showStep,setExportBusy} from './workflow.js';
const $=id=>document.getElementById(id);
let targetRows=[],uploadedTarget=null,targetVersion=0,targetLimit=48,targetEpoch=0,targetObserver,targetUrls=[];
let sourcesLoading=false;
let context,rows=[],features=new Map(),excluded=new Set(),plan,targetBitmap,worker,controller,downloadUrl,urls=[],limit=48;
const mode=()=>$('project-mode').value;
function renderQuality(quality){
 const chart=$('mosaic-quality-chart'),svg=$('mosaic-quality-plot');
 const history=(quality?.history||[]).filter(Number.isFinite);chart.hidden=!history.length;if(!history.length)return;
 const target=Math.max(0,Math.min(100,Number(quality.threshold)||0)),first=history[0],last=history.at(-1),passes=history.length-1;
 const low=Math.max(0,Math.floor((Math.min(...history,target)-2)/5)*5),high=Math.min(100,Math.ceil((Math.max(...history,target)+2)/5)*5),range=Math.max(5,high-low);
 const x=i=>52+i/Math.max(1,passes)*566,y=value=>180-(value-low)/range*154;
 const text=(px,py,value,anchor='end')=>`<text x="${px}" y="${py}" text-anchor="${anchor}">${value}</text>`;
 let content='<title>Best estimated mosaic similarity over optimization passes</title>';
 for(let tick=0;tick<=4;tick++){const value=low+range*tick/4,py=y(value);content+=`<line class="quality-grid" x1="52" x2="618" y1="${py}" y2="${py}"/>`+text(43,py+4,value.toFixed(value%1?1:0)+'%');}
 content+=`<line class="quality-goal" x1="52" x2="618" y1="${y(target)}" y2="${y(target)}"/>`;
 content+=`<path class="quality-line" d="${history.map((v,i)=>(i?'L':'M')+x(i).toFixed(2)+','+y(v).toFixed(2)).join(' ')}"/>`;
 history.forEach((v,i)=>{content+=`<circle class="quality-point" cx="${x(i)}" cy="${y(v)}" r="${i===passes?4:2.5}"><title>Pass ${i}: ${v.toFixed(2)}% similarity</title></circle>`;});
 content+=text(52,202,'0','middle')+(passes?text(618,202,String(passes),'middle'):'')+text(335,218,'Optimization pass','middle')+text(618,16,'Goal '+target+'%');
 svg.innerHTML=content;svg.setAttribute('aria-label',`Similarity improved from ${first.toFixed(2)}% to ${last.toFixed(2)}% over ${passes} passes; goal ${target}%.`);svg.dataset.points=history.length;
 $('mosaic-quality-gain').textContent=last.toFixed(2)+'% · +'+(last-first).toFixed(2)+' percentage points';
}
function clearPreview(){renderQuality(null);clearMosaicView();plan=null;$('mosaic-download').hidden=true;$('mosaic-save').disabled=true;$('mosaic-preview').dataset.ready='false';}
function release({keepPicker=false}={}){targetVersion++;if(!keepPicker)closeTargetPicker();worker?.terminate();worker=null;controller?.abort();targetBitmap?.close();targetBitmap=null;for(const url of urls)URL.revokeObjectURL(url);urls=[];if(downloadUrl){URL.revokeObjectURL(downloadUrl);downloadUrl=null;}clearPreview();}
function pool(){return rows.filter(row=>!excluded.has(row.id)&&(uploadedTarget||!$('mosaic-exclude-target').checked||row.id!==Number($('mosaic-target').value)));}
function updateCounts(){const available=pool().length;if(mode()==='mosaic')$('preview-count').textContent=plan?plan.tiles.length.toLocaleString('en')+' tiles':'No mosaic yet';$('mosaic-source-count').textContent=available.toLocaleString('en')+' source photos · originals used for export';$('mosaic-generate').disabled=sourcesLoading||!features.size||!available||!targetBitmap;}
function invalidate(){clearPreview();updateCounts();}
function renderSources(){
 const list=$('mosaic-sources');list.replaceChildren();for(const url of urls)URL.revokeObjectURL(url);urls=[];
 for(const row of rows.slice(0,limit)){
  const card=document.createElement('article'),label=document.createElement('label'),check=document.createElement('input'),image=document.createElement('img'),name=document.createElement('small'),target=document.createElement('button'),link=document.createElement('a');
  check.type='checkbox';check.checked=!excluded.has(row.id);check.setAttribute('aria-label','Use in mosaic: '+row.filename);check.onchange=()=>{if(check.checked)excluded.delete(row.id);else excluded.add(row.id);invalidate();};
  image.width=160;image.height=110;image.loading='lazy';image.alt='';name.textContent=row.filename;
  label.append(image,check,document.createTextNode(' Use photo'));target.type='button';target.textContent='Use as target';target.dataset.icon='face';target.onclick=()=>{selectNasTarget(row.id);showStep('edit');};
  link.textContent='Show in Synology Photos';link.href=nasPhotoUrl(context.nas,context.team,row.id);link.target='_blank';link.rel='noopener noreferrer';
  card.append(label,name,target,link);list.append(card);
  context.library.previewAny(row).then(blob=>{if(blob&&image.isConnected){const url=URL.createObjectURL(blob);urls.push(url);image.src=url;}}).catch(()=>{});
 }
 $('mosaic-more').hidden=rows.length<=limit;
}
function closeTargetPicker(){
 targetEpoch++;targetObserver?.disconnect();finishTask('mosaic-target-previews');for(const url of targetUrls)URL.revokeObjectURL(url);targetUrls=[];
 if($('mosaic-target-dialog').open)$('mosaic-target-dialog').close();
}
function selectNasTarget(id){uploadedTarget=null;$('mosaic-target-upload').value='';$('mosaic-target').value=id;closeTargetPicker();changeTarget();}
async function changeTarget(){
 const version=++targetVersion,currentContext=context,file=uploadedTarget,row=targetRows.find(row=>row.id===Number($('mosaic-target').value));
 targetBitmap?.close();targetBitmap=null;invalidate();
 $('mosaic-exclude-target').disabled=Boolean(file);
 if(!file&&!row){$('mosaic-target-name').textContent='Choose a portrait from your NAS or upload one.';return;}
 $('mosaic-target-name').textContent=(file?'Uploaded target · ':'NAS target · ')+(file?.name||row.filename);
 try{
  let bitmap;
  if(file){const original=await originalBitmap(file);try{const scale=Math.min(1,960/Math.max(original.width,original.height));bitmap=await createImageBitmap(original,{resizeWidth:Math.max(1,Math.round(original.width*scale)),resizeHeight:Math.max(1,Math.round(original.height*scale))});}finally{original.close();}}
  else{const blob=await currentContext.library.previewAny(row,['m','sm','xl']);bitmap=blob?await createImageBitmap(blob):await originalBitmap({storyId:JSON.stringify([currentContext.group,row.id,row.additional?.thumbnail?.cache_key]),loadOriginal:()=>currentContext.request({kind:'original',id:row.id},true)});}
  if(version!==targetVersion||context!==currentContext){bitmap.close();return;}
  targetBitmap=bitmap;const canvas=$('mosaic-target-preview'),scale=Math.min(320/bitmap.width,240/bitmap.height);canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);updateCounts();
 }catch(error){if(version===targetVersion)showStatus('Target portrait could not be opened: '+error.message,{error:true});}
}
function renderTargetPicker(){
 const epoch=++targetEpoch,currentContext=context,grid=$('mosaic-target-grid'),scroll=grid.scrollTop;targetObserver?.disconnect();for(const url of targetUrls)URL.revokeObjectURL(url);targetUrls=[];grid.replaceChildren();
 let filtered;
 try{filtered=mosaicTargets(targetRows,{query:$('mosaic-target-search').value,from:$('mosaic-target-from').value,to:$('mosaic-target-to').value,sort:$('mosaic-target-sort').value});}
 catch(error){$('mosaic-target-results').textContent=error.message;$('mosaic-target-more').hidden=true;return;}
 $('mosaic-target-results').textContent=filtered.length?`Showing ${Math.min(targetLimit,filtered.length).toLocaleString('en')} of ${filtered.length.toLocaleString('en')} photos. Click a photo to use it.`:'No matching photos. Clear the search or date filters to see this person’s album.';
 $('mosaic-target-more').hidden=filtered.length<=targetLimit;
 const queue=[];let active=0;
 const pump=()=>{
  if(epoch!==targetEpoch)return;
  if(active||queue.length)reportTask('mosaic-target-previews','Loading target portrait thumbnails · '+(active+queue.length)+' photos',null,null,{priority:25});else finishTask('mosaic-target-previews');
  while(active<4&&queue.length){
   const {row,image}=queue.shift();active++;
   currentContext.library.previewAny(row).then(blob=>{if(blob&&epoch===targetEpoch&&image.isConnected){const url=URL.createObjectURL(blob);targetUrls.push(url);image.src=url;}}).catch(()=>{}).finally(()=>{active--;pump();});
  }
 };
 targetObserver=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){targetObserver.unobserve(entry.target);queue.push({row:entry.target._row,image:entry.target});}pump();},{root:grid,rootMargin:'200px'});
 for(const row of filtered.slice(0,targetLimit)){
  const button=document.createElement('button'),image=document.createElement('img'),name=document.createElement('strong'),date=document.createElement('small');button.type='button';button.className='target-photo';button.setAttribute('aria-label','Use target: '+row.filename);button.setAttribute('aria-pressed',String(!uploadedTarget&&String(row.id)===$('mosaic-target').value));
  image.width=180;image.height=135;image.alt='';image._row=row;name.textContent=row.filename||'Photo '+row.id;
  const time=Number.isFinite(row.taken)?row.taken:Number(row.time)*1000,size=row.additional?.resolution;date.textContent=(Number.isFinite(time)?new Date(time).toLocaleDateString('en'):'Date unknown')+(size?' · '+size.width+' × '+size.height:'');
  button.append(image,name,date);button.onclick=()=>selectNasTarget(row.id);grid.append(button);targetObserver.observe(image);
 }
 grid.scrollTop=scroll;
}
export function setMosaicAlbum(data){context=data;targetRows=(data.allRows||data.rows||[]).filter(row=>!isRawPhoto(row));if($('mosaic-target-dialog').open)renderTargetPicker();}
export function markMosaicLoading(){sourcesLoading=true;$('mosaic-generate').disabled=true;$('mosaic-save').disabled=true;}
$('mosaic-browse-target').onclick=()=>{if(!targetRows.length){showStep('photos');showStatus('Choose a person in Photos first. Their album will open here as soon as the catalog is ready.');return;}$('mosaic-target-title').textContent=(context?.personName||'This person')+' · photo album';$('mosaic-target-dialog').showModal();targetLimit=48;renderTargetPicker();$('mosaic-target-search').focus();};
$('mosaic-close-target').onclick=closeTargetPicker;$('mosaic-target-dialog').onclose=()=>{finishTask('mosaic-target-previews');targetEpoch++;targetObserver?.disconnect();for(const url of targetUrls)URL.revokeObjectURL(url);targetUrls=[];};
let targetSearchTimer;
$('mosaic-target-search').oninput=()=>{clearTimeout(targetSearchTimer);targetSearchTimer=setTimeout(()=>{targetLimit=48;renderTargetPicker();},150);};
for(const id of ['mosaic-target-sort','mosaic-target-from','mosaic-target-to'])$(id).onchange=()=>{targetLimit=48;$('mosaic-target-grid').scrollTop=0;renderTargetPicker();};
$('mosaic-target-more').onclick=()=>{targetLimit+=48;renderTargetPicker();};
$('mosaic-target-upload').onchange=()=>{const file=$('mosaic-target-upload').files?.[0];if(!file)return;if(isRawPhoto(file)){$('mosaic-target-upload').value='';showStatus('RAW files are not used. Choose a JPEG, PNG, HEIC, TIFF or WebP target portrait.',{error:true});return;}uploadedTarget=file;$('mosaic-target').value='';closeTargetPicker();changeTarget();};
export async function prepareMosaic(data){
 const samePerson=context?.group===data.group,oldExcluded=samePerson?excluded:new Set();release({keepPicker:samePerson&&$('mosaic-target-dialog').open});context=data;sourcesLoading=true;rows=data.rows.filter(row=>!isRawPhoto(row));excluded=oldExcluded;const preparedFeatures=new Map();features=preparedFeatures;limit=48;
 targetRows=(data.allRows||rows).filter(row=>!isRawPhoto(row));
 if($('mosaic-target-dialog').open)renderTargetPicker();
 if(!uploadedTarget&&!targetRows.some(row=>String(row.id)===$('mosaic-target').value))$('mosaic-target').value=mosaicTargets(targetRows,{sort:'newest'})[0]?.id||'';
 $('mosaic-tiles').value=Math.min(30000,Math.max(800,rows.length*2));
 $('mosaic-source-count').textContent='Analyzing photo colors and details …';
 renderSources();await changeTarget();
 let reused=0,analyzed=0;
 try{
  for(let offset=0;offset<rows.length;offset+=4){
   data.signal.throwIfAborted();reportTask('mosaic','Opening mosaic sources · '+offset.toLocaleString('en')+' / '+rows.length.toLocaleString('en')+' · '+reused.toLocaleString('en')+' cached · '+analyzed.toLocaleString('en')+' new',offset,rows.length,{priority:70});
   await Promise.all(rows.slice(offset,offset+4).map(async row=>{
    let computed=false;
    const feature=await cachedValue(data.group,'mosaic-feature-v2',JSON.stringify([row.id,row.additional?.thumbnail?.cache_key]),async()=>{
     computed=true;const blob=await data.library.previewAny(row);if(!blob)return;
     const bitmap=await createImageBitmap(blob);try{const canvas=document.createElement('canvas');canvas.width=canvas.height=24;canvas.getContext('2d').drawImage(bitmap,0,0,24,24);const rgba=canvas.getContext('2d').getImageData(0,0,24,24).data,pixels=new Uint8Array(24*24*3);for(let i=0;i<576;i++)pixels.set(rgba.slice(i*4,i*4+3),i*3);return {pixels,aspect:bitmap.width/bitmap.height};}finally{bitmap.close();}
    });if(feature){preparedFeatures.set(row.id,feature);if(computed)analyzed++;else reused++;}
   }));
  }
  data.signal.throwIfAborted();if(context!==data)return;sourcesLoading=false;updateCounts();showStatus('Mosaic sources ready · '+reused.toLocaleString('en')+' cached · '+analyzed.toLocaleString('en')+' newly analyzed. Choose a target photo and generate a preview.');
 }finally{if(context===data&&!data.signal.aborted){sourcesLoading=false;updateCounts();}finishTask('mosaic');}
}
async function generate(){
 if(!context||!targetBitmap)return;
 for(const field of $('mosaic-editor').querySelectorAll('input[type=number]'))if(!field.reportValidity())return;
 worker?.terminate();controller?.abort();controller=new AbortController();const signal=controller.signal;
 $('mosaic-generate').disabled=true;clearPreview();$('mosaic-preview').dataset.live='false';
 const controls=[...$('mosaic-editor').querySelectorAll('input,select,button')].filter(control=>control.id!=='mosaic-stop').map(control=>[control,control.disabled]);for(const [control] of controls)control.disabled=true;
 const stop=$('mosaic-stop');stop.hidden=false;stop.textContent='Cancel initial matching';stop.onclick=()=>controller.abort();
 let pendingPreview,previewDrawing,liveFailure;
 const live=next=>{renderQuality(next.quality);pendingPreview=next;if(previewDrawing)return;previewDrawing=(async()=>{while(pendingPreview){const current=pendingPreview;pendingPreview=null;await drawPreview(current,signal);$('mosaic-preview').dataset.live='true';$('mosaic-result').textContent=current.tiles.length.toLocaleString('en')+' tiles · best '+current.quality.similarity.toFixed(1)+'% / '+current.quality.threshold+'% target · '+current.quality.iterations+' passes · refining…';}})().catch(error=>{liveFailure=error;}).finally(()=>{previewDrawing=null;});};
 try{
  const selected=pool().filter(row=>features.has(row.id));if(!selected.length)throw Error('Choose at least one source photo besides the target.');
  reportTask('mosaic','Loading target portrait original',null,null,{priority:70});
  const targetRow=targetRows.find(row=>row.id===Number($('mosaic-target').value));
  const targetOriginal=await originalBitmap(uploadedTarget||{storyId:JSON.stringify([context.group,targetRow.id,targetRow.additional?.thumbnail?.cache_key]),loadOriginal:()=>context.request({kind:'original',id:targetRow.id},true,signal)},signal);
  const aspect=targetOriginal.width/targetOriginal.height;
  const dimensions=mosaicDimensions(aspect,Number($('mosaic-size').value));
  const canvas=document.createElement('canvas'),s=Math.min(1,2048/Math.max(targetOriginal.width,targetOriginal.height));canvas.width=Math.round(targetOriginal.width*s);canvas.height=Math.round(targetOriginal.height*s);canvas.getContext('2d').drawImage(targetOriginal,0,0,canvas.width,canvas.height);targetOriginal.close();
  const options={...dimensions,count:Number($('mosaic-tiles').value),layout:$('mosaic-layout').value,gap:Number($('mosaic-gap').value),useAll:$('mosaic-use-all').checked,adaptive:$('mosaic-adaptive').checked,variation:$('mosaic-variation').checked,quality:Number($('mosaic-quality').value)};
  worker=new Worker('/mosaic-worker.js',{type:'module'});
  plan=await new Promise((resolve,reject)=>{
   let latest;
   const abort=()=>{worker?.terminate();reject(new DOMException('Canceled','AbortError'));};
   stop.onclick=()=>{if(!latest){controller.abort();return;}worker?.terminate();signal.removeEventListener('abort',abort);latest.quality.reason='stopped by you';resolve(latest);};signal.addEventListener('abort',abort,{once:true});
   worker.onmessage=event=>{const message=event.data;if(message.preview){latest=message.preview;stop.textContent='Stop & keep result';live(latest);}if(message.progress)reportTask('mosaic',message.progress.stage||'Matching mosaic photos',message.progress.value,message.progress.total,{priority:70});if(message.error){signal.removeEventListener('abort',abort);reject(Error(message.error));}if(message.plan){signal.removeEventListener('abort',abort);resolve(message.plan);}};worker.onerror=()=>reject(Error('Mosaic planning failed. Try fewer tiles.'));
   worker.postMessage({image:canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height),pool:selected.map(row=>({id:row.id,feature:features.get(row.id)})),options});
  });
  renderQuality(plan.quality);signal.throwIfAborted();pendingPreview=null;if(previewDrawing)await previewDrawing;if(liveFailure)throw liveFailure;await drawPreview(plan,signal);
  const sourceContext=context,sourceRows=new Map(rows.map(row=>[row.id,row]));
  setMosaicView(plan,$('mosaic-preview'),async(id,level,required,signal)=>{
    const row=sourceRows.get(id);if(!row)throw Error('Mosaic source no longer available.');
    let bitmap;
    if(level===3)bitmap=await originalBitmap({storyId:JSON.stringify([sourceContext.group,id,row.additional?.thumbnail?.cache_key]),loadOriginal:signal=>sourceContext.request({kind:'original',id},true,signal)},signal);
    else{
      const preferred=['sm','m','xl'][level],blob=await sourceContext.library.preview(row,preferred);
      signal.throwIfAborted();
      if(blob)bitmap=await createImageBitmap(blob);
      else bitmap=await originalBitmap({storyId:JSON.stringify([sourceContext.group,id,row.additional?.thumbnail?.cache_key]),loadOriginal:signal=>sourceContext.request({kind:'original',id},true,signal)},signal);
    }
    const originalLong=Math.max(bitmap.width,bitmap.height),wanted=Math.min(originalLong,Math.max(1600,Math.ceil(required*1.15)));
    if(level===3&&wanted<originalLong){const scale=wanted/originalLong;const resized=await createImageBitmap(bitmap,{resizeWidth:Math.max(1,Math.round(bitmap.width*scale)),resizeHeight:Math.max(1,Math.round(bitmap.height*scale))});bitmap.close();bitmap=resized;}
    return {bitmap,originalLong};
  },id=>features.get(id)?.aspect||1);
$('mosaic-save').disabled=false;$('mosaic-preview').dataset.ready='true';$('fullscreen-preview').disabled=false;
  $('mosaic-result').textContent=plan.tiles.length.toLocaleString('en')+' tiles · '+plan.used.toLocaleString('en')+' different photos · '+plan.width.toLocaleString('en')+' × '+plan.height.toLocaleString('en')+' export pixels'+(plan.variation?.enabled?' · '+(plan.variation.conflicts?plan.variation.conflicts+' neighboring repeats remain (not enough alternatives)':'No neighboring photo repeats'):'')+' · '+plan.quality.similarity.toFixed(1)+'% estimated similarity / '+plan.quality.threshold+'% target · '+(plan.quality.met?'Target reached':'Target not reached')+' · '+plan.quality.iterations+' refinement passes'+(plan.quality.met?'':' · '+plan.quality.reason+'. This is the best result found; the requested quality was not reached.');showStatus(plan.quality.met?'Mosaic target reached · '+plan.quality.similarity.toFixed(1)+'% similarity. Export will use NAS originals.':'Mosaic target not reached · '+plan.quality.similarity.toFixed(1)+'% / '+plan.quality.threshold+'% requested · '+plan.quality.reason+'. The preview shows the best result found.');
 }catch(error){if(error.name!=='AbortError')showStatus(error.message,{error:true});}
 finally{worker?.terminate();worker=null;stop.hidden=true;for(const [control,disabled] of controls)control.disabled=disabled;finishTask('mosaic');updateCounts();}
}
async function drawPreview(result,signal){
 const canvas=$('mosaic-preview'),scale=Math.min(1200/result.width,900/result.height);canvas.width=Math.round(result.width*scale);canvas.height=Math.round(result.height*scale);const ctx=canvas.getContext('2d');ctx.fillStyle='#202020';ctx.fillRect(0,0,canvas.width,canvas.height);
 const bySource=new Map();for(const tile of result.tiles){if(!bySource.has(tile.source))bySource.set(tile.source,[]);bySource.get(tile.source).push(tile);}
 let completed=0;for(const [id,tiles] of bySource){signal.throwIfAborted();const row=rows.find(row=>row.id===id),blob=await context.library.previewAny(row);if(!blob)continue;const bitmap=await createImageBitmap(blob);
  try{for(const tile of tiles){const aspect=tile.w/tile.h,sw=Math.min(bitmap.width,bitmap.height*aspect),sh=Math.min(bitmap.height,bitmap.width/aspect);ctx.drawImage(bitmap,(bitmap.width-sw)/2,(bitmap.height-sh)/2,sw,sh,tile.x*scale,tile.y*scale,tile.w*scale,tile.h*scale);}}finally{bitmap.close();}
  if(++completed%16===0){reportTask('mosaic','Drawing mosaic preview',completed,bySource.size,{priority:70});await new Promise(r=>requestAnimationFrame(r));}
 }
}
async function save(){
 if(!plan||!context)return;
 controller?.abort();controller=new AbortController();const signal=controller.signal;let job;
 const cancel=$('mosaic-cancel');cancel.hidden=false;cancel.onclick=()=>controller.abort();setExportBusy(true);$('mosaic-save').disabled=true;$('mosaic-editor').inert=true;$('mosaic-photos').inert=true;$('project-mode').disabled=true;$('mosaic-format').disabled=true;$('mosaic-max-mb').disabled=true;
 const send=async(path,body,json=false)=>{const response=await fetch('/api/mosaic/'+path,{method:'POST',headers:{'Content-Type':json?'application/json':'application/octet-stream'},body:json?JSON.stringify(body):body,signal});if(!response.ok)throw Error(await response.text());return response;};
 try{
  const maximum=Number($('mosaic-max-mb').value);if(!Number.isFinite(maximum)||maximum<1||maximum>500)throw Error('Choose a maximum file size from 1 to 500 MB.');
  reportTask('mosaic','Starting original-resolution mosaic export',0,1,{priority:100});
  job=(await(await send('start',{...plan,format:$('mosaic-format').value,max_bytes:Math.floor(maximum*1_000_000)},true)).json()).job;
  const sources=[...new Set(plan.tiles.map(tile=>tile.source))];
  for(const [index,id] of sources.entries()){
   signal.throwIfAborted();const row=rows.find(row=>row.id===id);reportTask('mosaic','Rendering NAS originals · '+(index+1).toLocaleString('en')+' / '+sources.length.toLocaleString('en'),index,sources.length,{priority:100});
   const original=await context.request({kind:'original',id:row.id},true,signal);
   if(!original)throw Error('NAS original unavailable: '+row.filename);
   try{await send('tile/'+job+'/'+id,original);}catch(error){throw Error(row.filename+' · '+error.message);}
  }
  reportTask('mosaic','Compressing mosaic to the selected file-size limit',null,null,{priority:100});
  const response=await send('finish/'+job),blob=await response.blob();job=null;
  if(blob.size>maximum*1_000_000)throw Error('The rendered file exceeds the selected size limit.');
  if(downloadUrl)URL.revokeObjectURL(downloadUrl);downloadUrl=URL.createObjectURL(blob);const link=$('mosaic-download');link.href=downloadUrl;link.download='gaudo-face-mosaic.'+($('mosaic-format').value==='heic'?'heic':'jpg');link.hidden=false;link.click();
  showStatus('Mosaic saved · '+(blob.size/1_000_000).toFixed(1)+' MB · encoded from NAS originals.');
 }catch(error){showStatus(signal.aborted?'Mosaic export canceled.':error.message,{error:!signal.aborted});}
 finally{if(job)await fetch('/api/mosaic/cancel/'+job,{method:'POST'}).catch(()=>{});finishTask('mosaic');setExportBusy(false);$('mosaic-editor').inert=false;$('mosaic-photos').inert=false;$('project-mode').disabled=false;$('mosaic-format').disabled=false;$('mosaic-max-mb').disabled=false;cancel.hidden=true;$('mosaic-save').disabled=!plan;}
}
$('mosaic-generate').onclick=generate;$('mosaic-save').onclick=save;$('mosaic-target').onchange=changeTarget;
$('mosaic-more').onclick=()=>{limit+=48;renderSources();};
for(const id of ['mosaic-layout','mosaic-size','mosaic-tiles','mosaic-gap','mosaic-use-all','mosaic-exclude-target','mosaic-quality','mosaic-adaptive','mosaic-variation'])$(id).onchange=invalidate;
function switchMode(){
 controller?.abort();worker?.terminate();document.body.dataset.project=mode();
 document.querySelector('.preview-heading h2').textContent=mode()==='mosaic'?'Your mosaic preview':'Your film preview';document.querySelector('.workspace-bar strong').textContent=mode()==='mosaic'?'New face mosaic':'New face movie';
 document.querySelector('button[data-step="edit"] strong').textContent=mode()==='mosaic'?'Mosaic settings':'Film settings';document.querySelector('button[data-step="edit"] small').textContent=mode()==='mosaic'?'Target portrait & layout':'Style, movement & music';document.title=mode()==='mosaic'?'Gaudo · Face Mosaic':'Gaudo · Face Movie';
 $('import').textContent='Retry loading photos';
 try{localStorage.setItem('gaudo.project',mode());}catch{}
 updateCounts();window.dispatchEvent(new Event('gaudo:projectchange'));document.getElementById('fullscreen-preview').disabled=mode()==='mosaic'?!plan:document.getElementById('empty').hidden===false;
}
$('project-mode').onchange=switchMode;try{if(localStorage.getItem('gaudo.project')==='mosaic')$('project-mode').value='mosaic';}catch{}switchMode();
window.addEventListener('gaudo:libraryreset',()=>{release();context=null;rows=[];features.clear();excluded.clear();$('mosaic-sources').replaceChildren();$('mosaic-source-count').textContent='Choose a person; their mosaic photos are prepared automatically.';targetRows=[];$('mosaic-target').value='';$('mosaic-target-name').textContent='Choose a portrait from your NAS or upload one.';updateCounts();});
window.addEventListener('gaudo:cacheclearing',event=>{if(context&&(!event.detail.group||event.detail.group===context.group))window.dispatchEvent(new Event('gaudo:libraryreset'));});
