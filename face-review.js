import {notify} from "./notifications.js";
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
 const help=document.createElement('p');help.textContent='Click a face or press 1–9 to use it immediately. Enter / N: next · S: skip · ←: back · Esc: finish. Changes apply only to your local film.';
 const name=document.createElement('p'),image=document.createElement('canvas'),choices=document.createElement('div'),status=document.createElement('p'),actions=document.createElement('div');
 const photoView=document.createElement('div'),frames=document.createElement('div');photoView.className='face-review-photo';frames.className='face-review-frames';const notch=document.createElement('div'),bar=document.createElement('progress'),percent=document.createElement('span');notch.className='face-review-notch';bar.hidden=true;percent.hidden=true;percent.className='face-review-percent';bar.setAttribute('aria-label','Face refinement progress');status.className='face-review-phase';notch.append(status,percent,bar);photoView.append(image,frames,notch);
 image.tabIndex=0;choices.className='face-review-choices';status.setAttribute('role','status');
 const scan=document.createElement('button');scan.textContent='Scan photo thoroughly';scan.dataset.icon='face';
 const manual=document.createElement('button');manual.textContent='Mark alignment points…';manual.hidden=true;
 const autoLabel=document.createElement('label'),autoScan=document.createElement('input');autoLabel.className='toggle';autoScan.type='checkbox';autoScan.checked=true;
 try{autoScan.checked=localStorage.getItem('gaudo.autoDetailedScan')!=='false';}catch{}
 autoScan.onchange=()=>{try{localStorage.setItem('gaudo.autoDetailedScan',String(autoScan.checked));}catch{}};
 autoLabel.append(autoScan,document.createTextNode('Automatically scan thoroughly when refinement fails'));
 const back=document.createElement('button');back.textContent='Back';
 const next=document.createElement('button');next.textContent='Next';next.className='primary';
 const use=document.createElement('button'),skip=document.createElement('button'),done=document.createElement('button');use.dataset.icon='face';use.textContent='Use selected face';use.disabled=true;skip.textContent='Skip this photo';done.textContent='Finish review';
 for(const [button,key,shortcut] of [[back,'←','ArrowLeft'],[next,'Enter / N','Enter N'],[skip,'S','S'],[done,'Esc','Escape']]){button.setAttribute('aria-label',button.textContent);button.setAttribute('aria-keyshortcuts',shortcut);const hint=document.createElement('kbd');hint.textContent=key;hint.setAttribute('aria-hidden','true');button.append(hint);}
 actions.className='face-review-actions';actions.append(back,scan,manual,next,skip,done);dialog.append(title,help,name,actions,autoLabel,photoView,choices);document.body.append(dialog);
 let cancel;
 const aborted=new Promise((_,reject)=>{cancel=()=>reject(signal.reason||new DOMException('Aborted','AbortError'));signal?.addEventListener('abort',cancel,{once:true});});
 try{
  signal?.throwIfAborted();dialog.showModal();
  let index=0;
  while(index<pending.length){
   const photo=pending[index];
   signal?.throwIfAborted();name.textContent=`${photo.name} · ${index+1} / ${pending.length}`;
   image.width=photo.image.width;image.height=photo.image.height;image.getContext('2d').drawImage(photo.image,0,0);
   choices.replaceChildren();frames.replaceChildren();image.onclick=null;image.style.cursor='';use.disabled=true;next.disabled=true;scan.disabled=false;manual.hidden=true;status.textContent='Loading face positions …';image.focus({preventScroll:true});
   let finish,chosen,busy=false,detailed,markingManually=false;
   bar.hidden=true;percent.hidden=true;notch.dataset.state='idle';
   const setBusy=(message,value=null,total=null)=>{status.textContent=message;notch.dataset.state='working';bar.hidden=false;if(total){bar.max=total;bar.value=value??0;percent.hidden=false;percent.textContent=Math.round((value??0)/total*100)+'%';}else{bar.removeAttribute('value');percent.hidden=true;}reportTask('face-refinement',photo.name+' · '+message,value,total,{priority:80});};const action=new Promise(resolve=>{finish=resolve;});
   back.onclick=()=>finish(index?'back':'done');
   skip.onclick=()=>finish('skip');done.onclick=()=>finish('done');dialog.oncancel=event=>{event.preventDefault();finish('done');};
   let current=true;const scanController=new AbortController();
   const scanSignal=signal?AbortSignal.any([signal,scanController.signal]):scanController.signal;
   const candidates=[];
   const select=candidate=>{
    if(busy||!candidate)return;chosen=candidate;use.disabled=false;
    for(const element of [...frames.children,...choices.children])element.setAttribute('aria-pressed',String(element.dataset.face===String(candidates.indexOf(candidate))));
    status.textContent=`Using face ${candidates.indexOf(candidate)+1} …`;
    use.onclick();
   };
   const add=candidate=>{
    const [x,y,w,h]=candidate.box;
    const existing=candidates.find(other=>faceBoxOverlap(other.box,candidate.box)>.35);
    if(existing){if(candidate.points&&!existing.points)Object.assign(existing,candidate,{box:existing.box});return;}
    candidates.push(candidate);const i=candidates.length-1;next.disabled=!photo.confirmed&&candidates.length!==1;
    const frame=document.createElement('button');frame.type='button';frame.className='face-review-frame';frame.textContent=String(i+1);frame.dataset.face=i;frame.setAttribute('aria-label',`Select face ${i+1} in photo`);frame.setAttribute('aria-pressed','false');if(i<9)frame.setAttribute('aria-keyshortcuts',String(i+1));
    Object.assign(frame.style,{left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%'});frame.onclick=()=>select(candidate);frames.append(frame);
    const button=document.createElement('button'),crop=document.createElement('canvas');button.type='button';button.dataset.face=i;button.setAttribute('aria-label',`Select face ${i+1} thumbnail`);button.setAttribute('aria-pressed','false');if(i<9)button.setAttribute('aria-keyshortcuts',String(i+1));
    crop.width=crop.height=128;crop.getContext('2d').drawImage(photo.image,x*photo.image.width,y*photo.image.height,w*photo.image.width,h*photo.image.height,0,0,128,128);
    button.append(crop,document.createTextNode(`Face ${i+1}`));button.onclick=()=>select(candidate);choices.append(button);
   };
   const startDetailed=(region)=>detailed??=(async()=>{
    try{
     const result=await scanFaces(photo,{signal:scanSignal,region,onFaces:faces=>{if(current)faces.forEach(add);},progress:(message,value,total)=>{if(current){if(busy)setBusy(message,value,total);else{status.textContent=message;notch.dataset.state='working';bar.hidden=false;if(total){bar.max=total;bar.value=value??0;percent.hidden=false;percent.textContent=Math.round((value??0)/total*100)+'%';}else{bar.removeAttribute('value');percent.hidden=true;}reportTask('face-scan',message,value,total,{priority:75});}}}});
     if(!current)return;
     result.faces.forEach(add);
     if(photo.file.cacheGroup)await cacheWrite(photo.file.cacheGroup,'face-scan-ssd-v1',photo.file.cacheKey,{width:photo.image.width,height:photo.image.height,faces:result.faces});
     return true;
    }catch(error){
      if(current){
        const reason=error.scanStage==='image'?'The image could not be opened for scanning.':error.scanStage==='model'?'The detailed face models could not be loaded. Reload Gaudo and retry.':error.sessionExpired?'Your NAS session expired. Reconnect and retry.':'Face computation failed on this device. Retry the scan or use the existing frames.';
        status.textContent=reason;notch.dataset.state='error';notify(reason,{error:true});console.warn('Gaudo detailed face scan failed',{stage:error.scanStage||'computation',name:error.name,message:error.message});
      }
      return false;
    }
    finally{if(current){finishTask('face-scan');if(!busy){bar.hidden=true;percent.hidden=true;}}}
   })();
   scan.onclick=async()=>{
    if(busy||scan.disabled)return;
    scan.disabled=true;
    try{const success=await startDetailed();if(success&&current&&!chosen)status.textContent=candidates.length?'Scan complete. Click a face frame to use it.':'No clear faces found. You can skip this photo.';}
    finally{if(current){scan.disabled=false;detailed=undefined;}}
   };
   manual.onclick=async()=>{
    if(!chosen||busy)return;
    busy=true;setBusy('Loading NAS original for alignment …');
    let original;
    try{original=await originalBitmap(photo.file,scanSignal);}
    catch(error){busy=false;finishTask('face-refinement');if(current){bar.hidden=true;percent.hidden=true;notch.dataset.state='error';status.textContent=error.message;notify(error.message,{error:true});}return;}
    busy=false;finishTask('face-refinement');bar.hidden=true;percent.hidden=true;notch.dataset.state='idle';if(!current){original.close();return;}markingManually=true;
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
    if(!chosen||busy)return;busy=true;const started=performance.now();use.disabled=true;setBusy('Refining the selected face …');
    try{
     if(!current)return;
     let face=chosen.points?chosen:null;
     if(!face){
      setBusy('Loading NAS original …');
      const original=await originalBitmap(photo.file,scanSignal);
      try{
       face=await fromBox(original,chosen.box,{cache:false,onProgress:(message,value,total)=>{if(current)setBusy(message,value,total);}});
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
     if(face){setBusy('Face alignment ready',1,1);if(markingManually||performance.now()-started>600)notify('Face alignment saved · '+photo.name);finish(face);}
     else{manual.hidden=false;status.textContent='Try “Scan photo thoroughly” for better detection, or mark the alignment points manually.';}
    }catch{if(current){manual.hidden=false;notch.dataset.state='error';status.textContent='Automatic refinement failed. You can mark the alignment points manually.';notify(status.textContent,{error:true});}}
    finally{busy=false;finishTask('face-refinement');if(current){use.disabled=!chosen;bar.hidden=true;percent.hidden=true;if(notch.dataset.state!=='error')notch.dataset.state='idle';}}
   };
   next.disabled=!photo.confirmed&&candidates.length!==1;
   next.onclick=()=>{if(busy||markingManually)return;if(chosen)use.onclick();else if(photo.confirmed)finish('next');else if(candidates.length===1)select(candidates[0]);};
   dialog.onkeydown=event=>{
    if(!current||event.repeat||event.ctrlKey||event.altKey||event.metaKey||event.target.closest('input:not([type=checkbox]):not([type=radio]),textarea,select,[contenteditable=true]'))return;
    const key=event.key.toLowerCase();let action;
    if(/^[1-9]$/.test(key)&&!markingManually)action=()=>select(candidates[Number(key)-1]);
    else if(key==='s')action=()=>skip.click();
    else if(key==='arrowleft')action=()=>back.click();
    else if(key==='enter'||key==='n')action=()=>{if(!next.disabled)next.click();else status.textContent='Choose a face with 1–9 or click its frame first. Press S to skip.';};
    if(action){event.preventDefault();action();}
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
   try{selected=await Promise.race([action,aborted]);}finally{current=false;scanController.abort();finishTask('face-scan');finishTask('face-refinement');}
   if(selected==='done')break;
   if(selected==='back'){index--;continue;}
   if(selected==='next'){index++;continue;}
   photo.confirmed=selected==='skip'?undefined:{...selected,source:'Manually confirmed for this local film'};
   if(photo.file.cacheGroup)await cacheWrite(photo.file.cacheGroup,'manual-face-v1',photo.file.cacheKey,{width:photo.image.width,height:photo.image.height,face:photo.confirmed??null});
   index++;
  }
 }finally{signal?.removeEventListener('abort',cancel);dialog.close();dialog.remove();}
}
