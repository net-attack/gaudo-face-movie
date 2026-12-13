import {originalBitmap} from "./original-photo.js";
import {reportTask,finishTask} from "./activity.js";
import {detect,fromBox,scanFaces} from './recognition.js';
import {faceRegion,faceBoxOverlap} from './face-identity.mjs';
import {cacheRead,cacheWrite} from './library-cache.mjs';
// Manual choices affect this local film only; no Synology assignment is changed.
export async function reviewFaces(photos,signal,{force=false}={}){
 const pending=[];
 for(const photo of photos){
  const saved=!force&&photo.file.cacheGroup?await cacheRead(photo.file.cacheGroup,'manual-face-v1',photo.file.cacheKey):undefined;
  if(saved?.width===photo.image.width&&saved?.height===photo.image.height){photo.confirmed=saved.face;continue;}
  if(!force&&photo.confirmed)continue;
  pending.push(photo);
 }
 if(!pending.length)return;
 const dialog=document.createElement('dialog');dialog.className='face-review';
 const title=document.createElement('h2');title.textContent='Confirm the selected person';
 const help=document.createElement('p');help.textContent='Click a numbered face frame or thumbnail to use it immediately. Back lets you revisit the previous photo. Changes apply only to your local film.';
 const name=document.createElement('p'),image=document.createElement('canvas'),choices=document.createElement('div'),status=document.createElement('p'),actions=document.createElement('div');
 const photoView=document.createElement('div'),frames=document.createElement('div');photoView.className='face-review-photo';frames.className='face-review-frames';photoView.append(image,frames);
 choices.className='face-review-choices';status.setAttribute('role','status');
 const scan=document.createElement('button');scan.textContent='Scan photo thoroughly';scan.dataset.icon='face';
 const manual=document.createElement('button');manual.textContent='Mark alignment points…';manual.hidden=true;
 const autoLabel=document.createElement('label'),autoScan=document.createElement('input');autoLabel.className='toggle';autoScan.type='checkbox';autoScan.checked=true;
 try{autoScan.checked=localStorage.getItem('gaudo.autoDetailedScan')!=='false';}catch{}
 autoScan.onchange=()=>{try{localStorage.setItem('gaudo.autoDetailedScan',String(autoScan.checked));}catch{}};
 autoLabel.append(autoScan,document.createTextNode('Automatically scan thoroughly when refinement fails'));
 const back=document.createElement('button');back.textContent='Back';
 const use=document.createElement('button'),skip=document.createElement('button'),done=document.createElement('button');use.dataset.icon='face';use.textContent='Use selected face';use.disabled=true;skip.textContent='Skip this photo';done.textContent='Finish review';
 actions.append(back,scan,manual,skip,done);dialog.append(title,help,name,photoView,status,choices,autoLabel,actions);document.body.append(dialog);
 let cancel;
 const aborted=new Promise((_,reject)=>{cancel=()=>reject(signal.reason||new DOMException('Aborted','AbortError'));signal?.addEventListener('abort',cancel,{once:true});});
 try{
  signal?.throwIfAborted();dialog.showModal();
  let index=0;
  while(index<pending.length){
   const photo=pending[index];
   signal?.throwIfAborted();name.textContent=`${photo.name} · ${index+1} / ${pending.length}`;
   image.width=photo.image.width;image.height=photo.image.height;image.getContext('2d').drawImage(photo.image,0,0);
   choices.replaceChildren();frames.replaceChildren();image.onclick=null;image.style.cursor='';use.disabled=true;scan.disabled=false;manual.hidden=true;status.textContent='Loading face positions …';
   let finish,chosen,busy=false,detailed;const action=new Promise(resolve=>{finish=resolve;});
   back.onclick=()=>finish(index?'back':'done');
   skip.onclick=()=>finish('skip');done.onclick=()=>finish('done');dialog.oncancel=event=>{event.preventDefault();finish('done');};
   let current=true;const scanController=new AbortController();
   const scanSignal=signal?AbortSignal.any([signal,scanController.signal]):scanController.signal;
   const candidates=[];
   const select=candidate=>{
    if(busy)return;chosen=candidate;use.disabled=false;
    for(const element of [...frames.children,...choices.children])element.setAttribute('aria-pressed',String(element.dataset.face===String(candidates.indexOf(candidate))));
    status.textContent=`Using face ${candidates.indexOf(candidate)+1} …`;
    use.onclick();
   };
   const add=candidate=>{
    const [x,y,w,h]=candidate.box;
    const existing=candidates.find(other=>faceBoxOverlap(other.box,candidate.box)>.35);
    if(existing){if(candidate.points&&!existing.points)Object.assign(existing,candidate,{box:existing.box});return;}
    candidates.push(candidate);const i=candidates.length-1;
    const frame=document.createElement('button');frame.type='button';frame.className='face-review-frame';frame.textContent=String(i+1);frame.dataset.face=i;frame.setAttribute('aria-label',`Select face ${i+1} in photo`);frame.setAttribute('aria-pressed','false');
    Object.assign(frame.style,{left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%'});frame.onclick=()=>select(candidate);frames.append(frame);
    const button=document.createElement('button'),crop=document.createElement('canvas');button.type='button';button.dataset.face=i;button.setAttribute('aria-label',`Select face ${i+1} thumbnail`);button.setAttribute('aria-pressed','false');
    crop.width=crop.height=128;crop.getContext('2d').drawImage(photo.image,x*photo.image.width,y*photo.image.height,w*photo.image.width,h*photo.image.height,0,0,128,128);
    button.append(crop,document.createTextNode(`Face ${i+1}`));button.onclick=()=>select(candidate);choices.append(button);
   };
   const startDetailed=(region)=>detailed??=(async()=>{
    try{
     const result=await scanFaces(photo,{signal:scanSignal,region,onFaces:faces=>{if(current)faces.forEach(add);},progress:message=>{if(current){status.textContent=message;reportTask('face-scan',message,null,null,{priority:75});}}});
     if(!current)return;
     result.faces.forEach(add);
     if(photo.file.cacheGroup)await cacheWrite(photo.file.cacheGroup,'face-scan-ssd-v1',photo.file.cacheKey,{width:photo.image.width,height:photo.image.height,faces:result.faces});
     return true;
    }catch(error){
      if(current){
        const reason=error.scanStage==='image'?'The image could not be opened for scanning.':error.scanStage==='model'?'The detailed face models could not be loaded. Reload Gaudo and retry.':error.sessionExpired?'Your NAS session expired. Reconnect and retry.':'Face computation failed on this device. Retry the scan or use the existing frames.';
        status.textContent=reason;console.warn('Gaudo detailed face scan failed',{stage:error.scanStage||'computation',name:error.name,message:error.message});
      }
      return false;
    }
    finally{if(current)finishTask('face-scan');}
   })();
   scan.onclick=async()=>{
    if(busy||scan.disabled)return;
    scan.disabled=true;
    try{const success=await startDetailed();if(success&&current&&!chosen)status.textContent=candidates.length?'Scan complete. Click a face frame to use it.':'No clear faces found. You can skip this photo.';}
    finally{if(current){scan.disabled=false;detailed=undefined;}}
   };
   manual.onclick=async()=>{
    if(!chosen||busy)return;
    busy=true;status.textContent='Loading NAS original for alignment …';
    let original;
    try{original=await originalBitmap(photo.file,scanSignal);}
    catch(error){busy=false;if(current)status.textContent=error.message;return;}
    busy=false;if(!current){original.close();return;}
    const [x,y,w,h]=chosen.box,ox=Math.max(0,x-w*.25),oy=Math.max(0,y-h*.25),cw=Math.min(1,x+w*1.25)-ox,ch=Math.min(1,y+h*1.25)-oy;
    frames.replaceChildren();choices.replaceChildren();manual.hidden=true;use.disabled=true;
    image.width=Math.round(cw*original.width);image.height=Math.round(ch*original.height);
    image.getContext('2d').drawImage(original,ox*original.width,oy*original.height,cw*original.width,ch*original.height,0,0,image.width,image.height);original.close();
    const points=[],labels=['left eye (left in the image)','right eye','nose tip','center of the mouth'];
    status.textContent='Click the '+labels[0]+'.';image.style.cursor='crosshair';
    image.onclick=event=>{
     const rect=image.getBoundingClientRect(),px=(event.clientX-rect.left)/rect.width,py=(event.clientY-rect.top)/rect.height;
     points.push([(ox+px*cw)*photo.image.width,(oy+py*ch)*photo.image.height]);
     const ctx=image.getContext('2d');ctx.fillStyle='#ffbc4c';ctx.beginPath();ctx.arc(px*image.width,py*image.height,3,0,Math.PI*2);ctx.fill();
     if(points.length<4){status.textContent='Click the '+labels[points.length]+'.';return;}
     image.onclick=null;image.style.cursor='';
     if(points[1][0]<=points[0][0]+1){status.textContent='Eye points are too close or reversed. Try marking them again.';manual.hidden=false;return;}
     chosen={box:chosen.box,points,confidence:0};use.disabled=false;use.onclick();
    };
   };
   use.onclick=async()=>{
    if(!chosen||busy)return;busy=true;use.disabled=true;status.textContent='Refining the selected face …';
    try{
     if(!current)return;
     let face=chosen.points?chosen:null;
     if(!face){
      const original=await originalBitmap(photo.file,scanSignal);
      try{
       face=await fromBox(original,chosen.box,{cache:false});
       if(face){
        const resize=([x,y])=>[x*photo.image.width/original.width,y*photo.image.height/original.height];
        face.points=face.points.map(resize);
        if(face.features)for(const key of Object.keys(face.features))face.features[key]=face.features[key].map(resize);
       }
      }finally{original.close();}
     }
     if(!face&&autoScan.checked){
      const success=await startDetailed(chosen.box);
      if(!current)return;
      const matches=candidates.filter(candidate=>candidate.points).map(candidate=>({face:candidate,score:faceBoxOverlap(candidate.box,chosen.box)})).sort((a,b)=>b.score-a.score);
      if(matches[0]?.score>=.3&&(!matches[1]||matches[0].score-matches[1].score>.1))face=matches[0].face;
      if(!success&&!face){manual.hidden=false;return;}
     }
     if(!current)return;
     if(face)finish(face);
     else{manual.hidden=false;status.textContent='Try “Scan photo thoroughly” for better detection, or mark the alignment points manually.';}
    }catch{if(current){manual.hidden=false;status.textContent='Automatic refinement failed. You can mark the alignment points manually.';}}
    finally{busy=false;if(current)use.disabled=!chosen;}
   };
   (async()=>{
    try{
     const rows=photo.file.nasFaces??await photo.file.loadFaceRegions?.();
     if(!current)return;
     for(const row of rows||[]){const box=faceRegion(row);if(box)add({box});}
     if(candidates.length)status.textContent='Click a numbered frame or face thumbnail to use it.';
    }catch{}
    try{
     let faces=[];try{faces=await detect(photo.image,undefined,false);}catch{}
     if(!current)return;
     for(const face of faces)add(face);
     const cached=photo.file.cacheGroup?await cacheRead(photo.file.cacheGroup,'face-scan-ssd-v1',photo.file.cacheKey):undefined;
     if(!current)return;
     if(cached?.width===photo.image.width&&cached?.height===photo.image.height)cached.faces.forEach(add);
     if(!chosen)status.textContent=candidates.length?'Click a face to use it. Face missing? Click “Scan photo thoroughly”.':'No clear faces found. Click “Scan photo thoroughly” or skip this photo.';
    }catch{if(current&&!candidates.length)status.textContent='No face positions available. You can skip this photo.';}
   })();
   let selected;
   try{selected=await Promise.race([action,aborted]);}finally{current=false;scanController.abort();finishTask('face-scan');}
   if(selected==='done')break;
   if(selected==='back'){index--;continue;}
   photo.confirmed=selected==='skip'?undefined:{...selected,source:'Manually confirmed for this local film'};
   if(photo.file.cacheGroup)await cacheWrite(photo.file.cacheGroup,'manual-face-v1',photo.file.cacheKey,{width:photo.image.width,height:photo.image.height,face:photo.confirmed??null});
   index++;
  }
 }finally{signal?.removeEventListener('abort',cancel);dialog.close();dialog.remove();}
}
