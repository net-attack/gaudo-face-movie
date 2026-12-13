import {originalBitmap} from './original-photo.js';
import {semanticSettings} from './semantic-story.js';
import {arrangeSemantic} from './semantic-story.mjs';
import {musicSequence,uniquePhotos,sourcePhoto} from './music-story.mjs';
import {musicPacing} from './music-engine.mjs';
import {titleCardSettings,drawTitleCard} from './title-card.mjs';
import {meetsVideoResolution,meetsRenderedResolution} from "./photo-quality.mjs";
import {reviewFaces} from "./face-review.js";
import {confirmedGroup} from "./face-identity.mjs";
import {reportTask,finishTask,showStatus} from "./activity.js";
import {cacheRead,cacheWrite,cacheEpoch} from "./library-cache.mjs";
import {updateFilm,setExportBusy,finishStartup,startupStage} from "./workflow.js";
import {renderFilmTimeline,updateTimelinePosition} from "./film-timeline.js";
import {cameraPath,overlapFitness,faceScaleCorrections} from "./face-geometry.mjs";
import {photoKey,restoreTimeline} from "./story-plan.mjs";
import {song,player,bounds,candidates,suggested,timeline,plan,editMarker,resetMarkers,editor,musicUI} from "./studio.js";
import {detect, fromBox} from "./recognition.js";
const canvas = document.querySelector("#screen");
let ctx = canvas.getContext("2d");
let pool=[], times=[], camera, cache, cachedCount=0, factor=1;
let importedPhotos=[],libraryUI;
const photoPolicies=new Map();
const highRes=new Map();
const $=id=>document.getElementById(id);
const status = document.querySelector("#status");
const play = document.querySelector("#play");
const titleSettings=()=>titleCardSettings({text:$('video-title').value,seconds:$('title-seconds').value,foreground:$('title-color').value,background:$('title-background').value,size:$('title-size').value});
function renderTitle(settings=titleSettings()){$('empty').hidden=true;ctx.setTransform(factor,0,0,factor,0,0);drawTitleCard(ctx,settings);}
function updateTitleSummary(){const title=titleSettings();$('title-summary').textContent=title.frames?title.seconds+' s title card before the photos. Music starts after the title.':'No title card. Add a title to enable it.';if(pool.length)updateFilm({count:photos.length,available:pool.length,seconds:(times.at(-1)||0)+title.seconds,music:song?.file?.name});}
for(const id of ['video-title','title-seconds','title-color','title-background','title-size'])$(id).addEventListener('input',()=>{stopPlayback();updateTitleSummary();if(titleSettings().frames)renderTitle();else if(photos.length)render(0);else $('empty').hidden=false;});
$('title-preview').onclick=()=>{stopPlayback();if(titleSettings().frames)renderTitle();};
let core, photos = [], frame, playing = false, importSummary = "";
try {
  const wasm = await fetch("target/wasm32-unknown-unknown/release/gaudo_face_movie.wasm");
  core = (await WebAssembly.instantiate(await wasm.arrayBuffer())).instance.exports;
  status.textContent = "Connect Synology Photos to open your people library.";
} catch {
  status.textContent = "Image processing could not be loaded. Please restart Gaudo.";
  finishStartup();
}

const trace=document.querySelector("#trace");
let pendingLogs=[],logFrame,lastFitNote='';
function log(text) {
  pendingLogs.push(new Date().toLocaleTimeString("en")+"  "+text+"\n");
  if(logFrame)return;
  logFrame=requestAnimationFrame(()=>{
    logFrame=0;const fragment=document.createDocumentFragment();
    for(const line of pendingLogs.splice(0))fragment.append(document.createTextNode(line));
    trace.append(fragment);
    while(trace.childNodes.length>2000)trace.firstChild.remove();
    trace.scrollTop=trace.scrollHeight;
  });
}
function stage(label,value,max) {
  reportTask('film',label,value,max,{priority:document.body.classList.contains('is-exporting')?100:70});
}
async function loadPhotos(selected, regions = [], signal) {
  const decoded = [];
  if (!regions.length) trace.replaceChildren();
  stage("Refining face alignment",0,selected.length);

  stopPlayback();
  $("film-actions").hidden=true;
  play.disabled = true;
  try {
    if (!selected.length) throw Error("Choose at least two photos.");
    for (const file of selected) {
      signal?.throwIfAborted();
      status.textContent =  "Refining faces · Photo " + (decoded.length + 1) + " of " + selected.length;
      await new Promise(resolve => requestAnimationFrame(resolve));
      let image = await createImageBitmap(file);
      const detectorImage=image;
      if(Math.max(image.width,image.height)>960){
        const scale=960/Math.max(image.width,image.height);
        const small=await createImageBitmap(image,{resizeWidth:Math.max(1,Math.round(image.width*scale)),resizeHeight:Math.max(1,Math.round(image.height*scale))});
        image=small;
      }
      const photo = {image, file, gps:file.gps,album:file.album,favorite:file.favorite,dateSource:file.dateSource, taken:file.taken, name:file.name, region:regions[decoded.length]};
      decoded.push(photo);
      const start=performance.now();
      const entry=photo.region;
      const box=entry?.box ?? entry;
      const measurementKey=JSON.stringify(['landmarks-416-608-v3-identity',file.cacheKey,box,image.width,image.height]);
      const epoch=cacheEpoch(file.cacheGroup);
      const saved=file.cacheGroup?await cacheRead(file.cacheGroup,'faces',measurementKey):undefined;
      let source="Full-image face refinement";
      if(saved!==undefined && (!box||saved.length)){
        photo.faces=saved;photo.confirmed=box?saved[0]:undefined;source="Cached local face measurements";
        if(detectorImage!==image)detectorImage.close();
      }else if(box) {
        try{
          photo.confirmed=await fromBox(detectorImage,box,{cache:false});
          if(photo.confirmed){
            const resize=([x,y])=>[x*image.width/detectorImage.width,y*image.height/detectorImage.height];
            photo.confirmed.points=photo.confirmed.points.map(resize);
            if(photo.confirmed.features)for(const key of Object.keys(photo.confirmed.features))
              photo.confirmed.features[key]=photo.confirmed.features[key].map(resize);
          }
        }finally{if(detectorImage!==image)detectorImage.close();}
        source=photo.confirmed?.source ?? "Skipped: no clear face at the saved position";
        photo.faces=photo.confirmed ? [photo.confirmed] : [];
      } else {
        if(detectorImage!==image)detectorImage.close();
        photo.faces=[];
        source="Skipped: the selected person's face position could not be verified on the NAS";
      }
      signal?.throwIfAborted();
      photo.policy=photoPolicies.get(file.storyId)||'auto';
      if((saved===undefined||box&&!saved.length)&&file.cacheGroup)await cacheWrite(file.cacheGroup,'faces',measurementKey,photo.faces,epoch);
      log(file.name+" · "+image.width+"×"+image.height+" · "+source+" · "+photo.faces.length+" face(s) · "+Math.round(performance.now()-start)+" ms");
      stage("Refining face alignment "+decoded.length+"/"+selected.length,decoded.length,selected.length);
      status.textContent += " · " + photo.faces.length + " faces refined locally";
    }
    stage("Matching refined faces to the selected person");
    await new Promise(resolve=>requestAnimationFrame(resolve));
    await reviewFaces(decoded,signal);
    const groups = confirmedGroup(decoded);
    status.textContent = "Aligning faces for the preview …";
    if (!groups.length) throw Error("No verified face positions for this person were found. Check the assignments in Synology Photos, then refresh the catalog.");
    if(selected.length>1 && groups[0].photos.length<2)throw Error("Choose at least two photos showing the same person.");
    signal?.throwIfAborted();
    await selectGroup(groups[0],decoded,selected.length,signal);
    importedPhotos.forEach(p=>p.image.close());
    importedPhotos=decoded;
    const choices = document.querySelector("#face-choices");
    choices.replaceChildren();
    choices.hidden=!choices.childElementCount; return true;
  } catch (error) {
    decoded.filter(p=>!photos.some(item=>sourcePhoto(item)===p)).forEach(p=>p.image.close());
    if(error.name==='AbortError')throw error;
    showStatus(error.message,{error:true});
    log("Error · "+error.message);
    status.textContent = error.message;
    return false;
  } finally {
    play.disabled = photos.length < 2;
      $("film-actions").hidden=photos.length<2;
  }
}

async function selectGroup(group,decoded,total,signal) {
  const matched=group.photos;
  status.textContent="Person selected · "+matched.length+" photos being aligned …";
  stage('Preparing reviewed faces',0,matched.length);
  await new Promise(resolve=>setTimeout(resolve,0));
  signal?.throwIfAborted();

  matched.forEach((photo,i)=>{
    photo.points=group.faces[i].points;
    photo.features=group.faces[i].features;
    photo.alignmentConfidence=group.faces[i].confidence??null;
    photo.measured=Boolean(group.faces[i].descriptor || group.faces[i].source);
    const [left,right,nose]=photo.points,dx=right[0]-left[0],dy=right[1]-left[1],length2=dx*dx+dy*dy;
    const noseX=((nose[0]-left[0])*dx+(nose[1]-left[1])*dy)/length2;
    photo.morphSafe=photo.alignmentConfidence>=.7 && Math.abs(Math.atan2(dy,dx))<Math.PI/5 &&
      noseX>.15 && noseX<.85;
  });
  const scales=faceScaleCorrections(matched);
  let batchStarted=performance.now();
  for(let i=0;i<matched.length;i++){
    const photo=matched[i];photo.faceScale=scales[i];prepare(photo);
    if(performance.now()-batchStarted>=8){
      stage('Preparing reviewed faces',i+1,matched.length);
      await new Promise(resolve=>setTimeout(resolve,0));
      signal?.throwIfAborted();batchStarted=performance.now();
    }
  }
  play.disabled=false;
  const matchedSet=new Set(matched);
  for(const photo of decoded) log(photo.name+" · "+(matchedSet.has(photo)?"verified face":"skipped · no match for the selected person"));
  stage('Building your film preview',matched.length,matched.length);
  await new Promise(resolve=>setTimeout(resolve,0));
  signal?.throwIfAborted();
  importSummary=matched.length+" of "+total+" photos with a verified face position. Unverified photos were skipped."; applyEdit(matched,suggested(matched)); if(photos.length>=2 && !matchMedia("(prefers-reduced-motion: reduce)").matches)startPlayback();
  finishTask('film');
}
function prepare(p) {
  const [[ax,ay],[bx,by]] = p.points;
  const w=p.image.width, h=p.image.height;
  // Anchor position and roll on the eye vector; robust landmark distances refine scale.
  const dx=bx-ax,dy=by-ay;
  const roll=Math.atan2(dy,dx);
  p.vertices=[[0,0],[w,0],[w,h],[0,h],...p.points];
  p.triangles=faceMesh(p.vertices);
  p.world=p.vertices.map(([x,y]) => {
    const args=[x-(ax+bx)/2,y-(ay+by)/2,dx,dy];
    return [core.align_x(...args)*(p.faceScale||1),core.align_y(...args)*(p.faceScale||1)];
  });

  log(p.name+" · eye-line rotation "+(-roll*180/Math.PI).toFixed(1)+"° · multi-point scale "+(p.faceScale||1).toFixed(3));

}

// Insert landmarks into the photo rectangle using Delaunay triangulation.
// A fixed eye-nose-mouth topology can overlap when the nose is outside the eye-mouth triangle.
function faceMesh(vertices){
  let mesh=[[0,1,2],[0,2,3]];
  for(let i=4;i<vertices.length;i++){
    const [x,y]=vertices[i],boundary=new Map(),remaining=[];
    for(const tri of mesh){
      const [[ax,ay],[bx,by],[cx,cy]]=tri.map(j=>[vertices[j][0]-x,vertices[j][1]-y]);
      const inCircle=(ax*ax+ay*ay)*(bx*cy-by*cx)
        -(bx*bx+by*by)*(ax*cy-ay*cx)+(cx*cx+cy*cy)*(ax*by-ay*bx);
      if(inCircle < 0){remaining.push(tri);continue;}
      for(let j=0;j<3;j++){
        const a=tri[j],b=tri[(j+1)%3],key=Math.min(a,b)*vertices.length+Math.max(a,b);
        if(boundary.has(key))boundary.delete(key);else boundary.set(key,[a,b]);
      }
    }
    for(const [a,b] of boundary.values()){
      const [ax,ay]=vertices[a],[bx,by]=vertices[b];
      if((bx-ax)*(y-ay)-(by-ay)*(x-ax)>0)remaining.push([a,b,i]);
    }
    mesh=remaining;
  }
  return mesh;
}
function triangle(photo,src,dst) {
  const [[x,y],[x1,y1],[x2,y2]]=src;
  const [[u,v],[u1,v1],[u2,v2]]=dst;
  const det=(x1-x)*(y2-y)-(x2-x)*(y1-y);
  if(Math.abs(det)<0.00001) return;
  const a=((u1-u)*(y2-y)-(u2-u)*(y1-y))/det;
  const c=((x1-x)*(u2-u)-(x2-x)*(u1-u))/det;
  const b=((v1-v)*(y2-y)-(v2-v)*(y1-y))/det;
  const d=((x1-x)*(v2-v)-(x2-x)*(v1-v))/det;
  ctx.save(); ctx.beginPath(); ctx.moveTo(u,v); ctx.lineTo(u1,v1); ctx.lineTo(u2,v2);
  ctx.closePath(); ctx.clip(); ctx.transform(a,b,c,d,u-a*x-c*y,v-b*x-d*y);
  ctx.drawImage(highRes.get(photo) || photo.image,0,0,photo.image.width,photo.image.height); ctx.restore();
}

function layer(p,view,previous=null,warp=0){
  const [[x,y],[rightX,rightY],,[leftX,leftY]]=p.world;
  const {width,height}=p.image;
  ctx.save();
  ctx.transform(view.zoom*(rightX-x)/width,view.zoom*(rightY-y)/width,
    view.zoom*(leftX-x)/height,view.zoom*(leftY-y)/height,view.x+view.zoom*x,view.y+view.zoom*y);
  if(p.border || p.band){
    ctx.fillStyle="#fff";
    ctx.fillRect(-p.border,-p.border,width+2*p.border,height+2*p.border+p.band);
  }
  if(!previous || !warp){
    ctx.drawImage(highRes.get(p)||p.image,0,0,width,height);
    ctx.restore();return;
  }
  ctx.restore();
  const dst=p.world.map(([x,y],k)=>{
    const t=k<4?0:warp;
    return [view.x+view.zoom*(x+t*(previous.world[k][0]-x)),view.y+view.zoom*(y+t*(previous.world[k][1]-y))];
  });
  for(const ids of p.triangles)triangle(p,ids.map(k=>p.vertices[k]),ids.map(k=>dst[k]));

}
function resetStack(){
  cache=document.createElement("canvas");cache.width=960*factor;cache.height=540*factor;cachedCount=0;
}
function framePhoto(p){
  const {width,height}=p.image;
  const unit=$("paperFrame").checked ? Math.min(width,height)/100 : 0;
  p.border=unit*$("paperBorder").valueAsNumber;
  p.band=unit*$("paperBand").valueAsNumber;
  const [origin,right,,bottom]=p.world;
  const left=-p.border/width,top=-p.border/height;
  const endX=1-left,endY=1+(p.border+p.band)/height;
  p.paperCorners=[[left,top],[endX,top],[endX,endY],[left,endY]].map(([u,v])=>
    origin.map((n,k)=>n+u*(right[k]-n)+v*(bottom[k]-n)));
}
// A later opaque paper rectangle permanently hides any sheet enclosed by it.
function coversPhoto(top,under){
  if(!(top.border || top.band))return false;
  return top.paperCorners.every(([x,y],i)=>{
    const [u,v]=top.paperCorners[(i+1)%4];
    return under.paperCorners.every(([a,b])=>(u-x)*(b-y)-(v-y)*(a-x)>=0);
  });
}
function fitCamera(items){
  if(!items.length)return {zoom:1,x:480,y:270};
  let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
  for(const p of items)for(const [x,y] of p.paperCorners){l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);}
  const zoom=Math.min(956/(r-l),536/(b-t));
  return {zoom,x:480-zoom*(l+r)/2,y:270-zoom*(t+b)/2};
}
function applyEdit(order,selection,restored,qualitySkipped=0){
  stopPlayback();
  $("download").hidden=true;
  if(downloadUrl){URL.revokeObjectURL(downloadUrl);downloadUrl=null;$("download").removeAttribute('href');}
  const chronological=(a,b)=>(a.taken||Infinity)-(b.taken||Infinity)||a.name.localeCompare(b.name);
  pool=order.slice().sort(chronological);
  for(const photo of pool)if(photo.file.storyId)photoPolicies.set(photo.file.storyId,photo.policy||'auto');
  const quality=$('photoQuality').value,scale=Number($('exportScale').value);
  if(quality!=='allow'){
    const passed=selection.filter(p=>quality==='source'?meetsVideoResolution(p.file.sourceResolution,scale):Boolean(p.file.sourceResolution));
    if(restored&&passed.length!==selection.length)throw Error('The saved timeline contains photos below the current quality setting. Adjust quality or regenerate the timeline.');
    qualitySkipped+=selection.length-passed.length;selection=passed;
  }
  const selectedSources=uniquePhotos(selection).sort(chronological);
  const [musicStart,musicEnd]=bounds();
  const sequence=restored?{photos:selection.slice(),mode:restored.sequenceMode||'once',repeated:selection.length-selectedSources.length}:musicSequence(selectedSources,song,{refrains:semanticSettings().refrains,shortage:$('shortage').value,start:musicStart,end:musicEnd,duration:$('filmSeconds').valueAsNumber,mode:$('syncMode').value,pace:$('cutPace').value,feel:$('cutStyle').value,min:$('minShot').valueAsNumber,max:$('maxShot').valueAsNumber,accent:$('accent').valueAsNumber});
  const semantic=semanticSettings();
  if(!restored&&song&&semantic.story){
    const timing=musicPacing(song,{start:musicStart,end:musicEnd,mode:$('syncMode').value,pace:$('cutPace').value,feel:$('cutStyle').value,min:$('minShot').valueAsNumber,max:$('maxShot').valueAsNumber,accent:$('accent').valueAsNumber});
    const full=['repeat','chorus','hold'].includes($('shortage').value);
    const duration=Math.min(musicEnd-musicStart,$('filmSeconds').valueAsNumber>0?$('filmSeconds').valueAsNumber:full?Infinity:sequence.photos.length*(timing?.seconds||2));
    const eligible=pool.filter(photo=>quality==='allow'||(quality==='source'?meetsVideoResolution(photo.file.sourceResolution,scale):Boolean(photo.file.sourceResolution)));
    const provisionalTimes=timeline(sequence.photos);sequence.photos=sequence.photos.slice(0,plan.ends.length-1);sequence.framePlan=plan;
    const arranged=arrangeSemantic(sequence.photos,eligible,semantic.story,{start:musicStart,duration,scope:semantic.scope,chronological:semantic.chronological,allowReuse:['repeat','chorus'].includes($('shortage').value),includeAll:$('mode').value==='manual',times:provisionalTimes.map(time=>musicStart+time)});
    sequence.photos=arranged.photos;sequence.mode=['repeat','chorus'].includes(sequence.mode)?sequence.mode:'semantic';sequence.semanticMatches=arranged.matched;
  }
  photos=sequence.photos;
  times=timeline(photos,restored||sequence.framePlan);plan.sequenceMode=sequence.mode;plan.repeatedPhotos=sequence.repeated;plan.semanticMatches=sequence.semanticMatches||0;
  photos=photos.slice(0,plan.ends.length-1);
  photos.forEach(framePhoto);
  camera=fitCamera(photos);
  for(const p of photos)p.view=fitCamera([p]);
  const paths=cameraPath(photos.map(p=>p.view),plan,$("cameraZoom").checked);
  photos.forEach((p,i)=>{
    const path=paths[i];
    p.opening=path?.opening??p.view;
    p.alignmentDiagnostics=i?overlapFitness(photos[i-1],p):null;
    if(path){
      p.target=path.target;
      plan.zoomStarts[i]=path.cue;plan.spans[i]=path.span;
    }else p.target=p.view;
  });
  let laterZoom=0;
  for(let i=photos.length-1;i>=0;i--){
    laterZoom=Math.max(laterZoom,photos[i].view.zoom);
    const p=photos[i];
    p.stackZoom=Math.max(laterZoom,p.opening.zoom);
    p.coveredAt=Infinity;
    for(let j=i+1;j<photos.length;j++){
      if(coversPhoto(photos[j],p)){p.coveredAt=j;break;}
    }
  }
  if(quality==='face'&&photos.length){
    const rejected=new Set();
    for(let i=0;i<photos.length;i++){
      const p=photos[i];let zoom=p.opening.zoom;
      if($('cameraZoom').checked)for(let j=i;j<photos.length&&j<=p.coveredAt;j++)zoom=Math.max(zoom,photos[j].opening.zoom,photos[j].target.zoom);
      if(!meetsRenderedResolution(p,zoom,scale))rejected.add(sourcePhoto(p));
    }
    if(rejected.size)return applyEdit(order,selection.filter(p=>!rejected.has(sourcePhoto(p))),undefined,qualitySkipped+rejected.size);
  }
  $('quality-summary').textContent=quality==='allow'?'All original resolutions are allowed. Set a minimum to avoid upscaling low-resolution photos.':(qualitySkipped?qualitySkipped+' photos excluded by the minimum quality setting. ':'Minimum quality is active. Only qualifying photos are included. ')+(quality==='face'?'Faces are checked at the maximum zoom used while their photo is visible. ':'Original dimensions are checked against the selected video resolution. ')+((!photos.length)?'Try a lower minimum or a wider date range.':'');
  if($("inspector").open)inspect();
  resetStack();if($("selection-options").open)editor(pool,uniquePhotos(photos),applyEdit);
  play.disabled=$("exportMovie").disabled=photos.length<2;
  const fitNote=sequence.omitted?'Using '+uniquePhotos(photos).length+' of '+selectedSources.length+' photos to fit the music. All photos remain in Choose photos. ':'';
  status.textContent=fitNote+(sequence.repeated?photos.length+' shots · '+uniquePhotos(photos).length+' unique photos · '+sequence.repeated+' reused · ':photos.length===1?"Still-image preview · ": "")+(sequence.repeated?"":(times.length-1)+" photos in film")+(times.length?" · "+times.at(-1).toFixed(1)+" s":"");
  if(fitNote){$('scheduleWarning').textContent=fitNote+' '+plan.warning;$('scheduleWarning').hidden=false;}
  if(fitNote&&fitNote!==lastFitNote)showStatus(fitNote);lastFitNote=fitNote;
  $("empty").hidden=photos.length>0;
  $("film-actions").hidden=photos.length<2;
  updateFilm({count:photos.length,available:pool.length,seconds:(times.at(-1)||0)+(photos.length?titleSettings().seconds:0),music:song?.file?.name});
  renderFilmTimeline(photos,plan,song,bounds()[0]);
  if(photos.length && times.length>1)render(0);else ctx.clearRect(0,0,960,540);
}
$("debugSave").onclick=async()=>{
  const button=$("debugSave"),message=$("debugStatus");
  if(!pool.length){message.textContent="Load the person photos first.";return;}
  if(!$("debugCount").reportValidity() || !$("debugSeed").reportValidity())return;
  button.disabled=true;
  try{
    let state=Number($("debugSeed").value)>>>0;
    const seed=state,rows=pool.slice();
    for(let i=rows.length-1;i>0;i--){
      state=(Math.imul(state,1664525)+1013904223)>>>0;
      const j=Math.floor(state/4294967296*(i+1));[rows[i],rows[j]]=[rows[j],rows[i]];
    }
    const requested=Number($("debugCount").value);
    const selected=rows.slice(0,requested),samples=[];
    for(const [i,p] of selected.entries()){
      message.textContent="Preparing "+(i+1)+" of "+selected.length+" · "+p.name;
      const canvas=document.createElement("canvas");canvas.width=p.image.width;canvas.height=p.image.height;
      canvas.getContext("2d").drawImage(p.image,0,0);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
      samples.push({bytes:Array.from(new Uint8Array(await blob.arrayBuffer())),details:{
        name:p.name,taken:p.taken,width:p.image.width,height:p.image.height,
        points:p.points,features:p.features,alignmentConfidence:p.alignmentConfidence,alignmentDiagnostics:p.alignmentDiagnostics,region:p.region,measured:p.measured,world:p.world,
        view:p.view,opening:p.opening,story:p.story,selected:photos.some(item=>sourcePhoto(item)===p)
      }});
    }
    const settings=Object.fromEntries(["cameraZoom","sharpStack","paperFrame","paperBorder","paperBand","cutStyle","syncMode","cutPace","storyTransition"].map(id=>{
      const el=$(id);return [id,el.type==="checkbox"?el.checked:el.value];
    }));
    message.textContent="Saving local test package …";
    let result;
    for(let i=0;i<samples.length;i+=5){
      const response=await fetch("/api/debug/package",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({seed,settings,token:result?.token,photos:samples.slice(i,i+5)})});
      if(!response.ok)throw Error(await response.text());
      result=await response.json();
    }
    message.textContent=result.count+" of "+requested+" requested photos saved in "+result.path+
      (requested>pool.length?" · Only "+pool.length+" person photos are currently loaded. Import more photos to enlarge the sample.":"");
  }catch(error){message.textContent=error.message;}finally{button.disabled=false;}
};
function audioIdentity(){
  const [start,end]=bounds();
  return song?{hash:song.fingerprint,start,end}:null;
}
function inspect(){
  const list=$("storySlots");list.replaceChildren();
  for(const [i,slot] of (plan.slots??[]).entries()){
    const item=document.createElement("li"),p=photos[i],thumb=document.createElement("canvas");
    thumb.width=72;thumb.height=48;
    thumb.getContext("2d").drawImage(p.image,0,0,72,48);
    item.append(thumb,document.createTextNode(" "+p.name+" · "+slot.start+"–"+slot.end+" frames · "+slot.transition+
      (slot.section?" · "+slot.section:"")+(p.story?" · Event "+p.story.event+" · "+p.story.reason+" · score "+p.story.score.toFixed(2):"")+
      " · activity match "+Number(slot.match??0).toFixed(2)));
    list.append(item);
  }
}
$("inspector").ontoggle=()=>{if($("inspector").open)inspect();};
$("savePlan").onclick=()=>{
  if(!photos.length)return;
  const doc={version:['repeat','chorus','semantic'].includes(plan.sequenceMode)?2:1,fps:24,audio:audioIdentity(),photos:photos.slice(0,plan.ends.length-1).map(photoKey),plan};
  const link=document.createElement("a");link.href=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)],{type:"application/json"}));
  link.download="gaudo-timeline.json";link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
};
$("loadPlan").onchange=async()=>{
  try{
    const file=$("loadPlan").files[0];if(!file)return;
    const saved=restoreTimeline(JSON.parse(await file.text()),pool,audioIdentity());
    if(['repeat','chorus'].includes(saved.plan.sequenceMode))$('shortage').value=saved.plan.sequenceMode;
    applyEdit(pool,saved.photos,saved.plan);
  }catch(error){status.textContent=error.message;}finally{$("loadPlan").value="";}
};
function advanceStack(i){
  if(i<cachedCount)resetStack();
  const output=ctx;ctx=cache.getContext("2d");ctx.setTransform(factor,0,0,factor,0,0);
  while(cachedCount<i){
    const p=photos[cachedCount++];
    layer(p,camera);
    highRes.get(p)?.close();highRes.delete(p);
  }
  ctx=output;
}
function shotAt(time){
  let i=0;while(i+2<times.length && time>=times[i+1])i++;
  return i;
}
function render(time){
  if(times.length<2)return;
  const i=shotAt(time),p=photos[i],from=p.opening;
  const span=plan.spans[i];
  const move=span?core.ease(Math.min(1,Math.max(0,(time*24-plan.zoomStarts[i])/span))):0;
  const sharp=$("sharpStack").checked;
  if(!sharp)advanceStack(i);
  ctx.setTransform(factor,0,0,factor,0,0);
  ctx.fillStyle=$("bg").value;ctx.fillRect(0,0,960,540);
  const view=$("cameraZoom").checked ? {
    zoom:from.zoom+(p.target.zoom-from.zoom)*move,
    x:from.x+(p.target.x-from.x)*move,
    y:from.y+(p.target.y-from.y)*move
  } : p.opening;
  const slot=plan.slots[i],phase=slot.blend?Math.min(1,Math.max(0,(time*24-slot.start)/slot.blend)):1;
  if(sharp){
    for(let j=0;j<i;j++)if(photos[j].coveredAt>(phase<1?i-1:i))layer(photos[j],view);
  }else if(i){
    const ratio=view.zoom/camera.zoom;
    ctx.drawImage(cache,view.x-camera.x*ratio,view.y-camera.y*ratio,960*ratio,540*ratio);
    // Keep the most recent background photo sharp even on a deep zoom into the stack.
    layer(photos[i-1],view);
  }
  if(phase<1 && i){
    const target=ctx;
    if(!blendCanvas || blendCanvas.width!==960*factor){
      blendCanvas=document.createElement("canvas");blendCanvas.width=960*factor;blendCanvas.height=540*factor;
    }
    ctx=blendCanvas.getContext("2d");ctx.setTransform(factor,0,0,factor,0,0);ctx.clearRect(0,0,960,540);
    layer(p,view,photos[i-1],slot.transition==="morph" && p.measured && photos[i-1].measured?1-phase:0);
    ctx=target;ctx.save();ctx.globalAlpha=phase;ctx.drawImage(blendCanvas,0,0,960,540);ctx.restore();
  }else layer(p,view);
}
let blendCanvas;
function startPlayback(from=0,skipTitle=false){
  if(times.length<2)return;
  stopPlayback();playing=true;play.textContent="Stop preview";
  const title=titleSettings();
  if(!skipTitle&&from===0&&title.frames){
    const began=performance.now();
    const intro=now=>{renderTitle(title);status.textContent='Title · '+Math.min(title.seconds,(now-began)/1000).toFixed(1)+' / '+title.seconds+' s';if(now-began<title.seconds*1000)frame=requestAnimationFrame(intro);else startPlayback(0,true);};
    frame=requestAnimationFrame(intro);return;
  }
  const start=performance.now(), [offset,audioEnd]=bounds();
  let clockBase=start,mediaTime=from;
  const audible=Math.min(audioEnd-offset,times.at(-1));
  if(song && from<audible){player.volume=1;player.currentTime=offset+from;player.play().catch(()=>{if(playing)log("The browser blocked audio playback. Press Play preview to enable sound.");});}
  function tick(now){
    let elapsed=mediaTime+Math.max(0,(now-clockBase)/1000);
    if(song && !player.paused && mediaTime<audible){
      elapsed=Math.max(from,player.currentTime-offset);
      mediaTime=elapsed;clockBase=now;
    }
    $("musicSeek").value=Math.round(elapsed*24);
    updateTimelinePosition(Math.round(elapsed*24),{follow:true});
    if(song && audible>0){
      player.volume=Math.max(0,Math.min(1,(audible-elapsed)/Math.min(1,audible)));
      if(elapsed>=audible)player.pause();
    }
    render(elapsed);
    const label="Photo "+(shotAt(elapsed)+1)+" of "+photos.length;
    if(status.textContent!==label)status.textContent=label;
    if(elapsed<times.at(-1))frame=requestAnimationFrame(tick);else stopPlayback();
  }
  tick(start);
}
function stopPlayback(){cancelAnimationFrame(frame);playing=false;player.pause();play.textContent="Play preview";}
play.onclick=()=>playing?stopPlayback():startPlayback();
$("audition").onclick=()=>{if(photos.length>=2)startPlayback(Number($("musicSeek").value)/24);};
$("musicSeek").oninput=()=>{
  if(!photos.length)return;
  stopPlayback();
  const time=Number($("musicSeek").value)/24;
  render(time);
  updateTimelinePosition(Math.round(time*24));
};
function resetFilm(){
  stopPlayback();importedPhotos.forEach(photo=>photo.image.close());importedPhotos=[];
  applyEdit([],[]);
}
function updateCatalog(rows){
  const metadata=new Map(rows.map(row=>[JSON.stringify([row.id,row.additional?.thumbnail?.cache_key]),row]));
  pool=pool.filter(photo=>{
    const row=metadata.get(photo.file.cacheKey);if(!row)return false;
    photo.taken=photo.file.taken=row.taken;if(row.filename)photo.name=row.filename;return true;
  });
}
function reselect(){try{if(pool.length)applyEdit(pool,suggested(pool));}catch(e){status.textContent=e.message;}}
function review(){try{if(!libraryUI?.refresh())reselect();}catch(error){showStatus(error.message,{error:true});}}
$("selection-options").ontoggle=()=>{if($("selection-options").open)editor(pool,uniquePhotos(photos),applyEdit);};
for(const id of ["keepMotion","highlightStrategy","highlightDensity","highlightCount","photoQuality","diverse","photo-count","fromDate","toDate","cutStyle","storySeed","storyCount","storyCoverage","storyDiversity","storyBurst","similarPolicy"])$(id).onchange=review;
for(const id of ["filmSeconds","zoomSeconds"]){
  $(id).onchange=()=>{
    if(!$(id).reportValidity()){$(id).value="";}
    if(id==="filmSeconds"&&$("mode").value==="auto")review();else if(photos.length)applyEdit(pool,photos);
  };
}
for(const id of ["paperFrame","paperBorder","paperBand"]){
  $(id).onchange=()=>{
    for(const field of [$("paperBorder"),$("paperBand")]){
      if(!field.value || !field.reportValidity())field.value=field.defaultValue;
      field.disabled=!$("paperFrame").checked;
    }
    if(photos.length)applyEdit(pool,photos);
  };
}
for(const id of ["cameraZoom","sharpStack"]){
  $(id).onchange=()=>{if(photos.length)applyEdit(pool,photos);};
}
function reschedule(){applyEdit(pool,photos);}
for(const id of ["syncMode","cutPace","intensity","accent","structure","adaptiveSpeed","shortage","storyTransition","minShot","maxShot"]){
  $(id).onchange=()=>{if(["syncMode","cutPace","minShot","maxShot","accent"].includes(id)&&$("mode").value==="auto")review();else reschedule();};
}
$("markerFrame").onchange=()=>{editMarker();reschedule();};
$("regenerate").onclick=()=>{resetMarkers();reschedule();};
musicUI(()=>{if(document.getElementById("project-mode").value==="movie")$("mode").value==="auto"?review():reschedule();},log);$("auto").onclick=()=>{
  for(const photo of pool){photo.policy='auto';if(photo.file.storyId)photoPolicies.delete(photo.file.storyId);}
  review();
};
$("bg").oninput=()=>{if(photos.length && !playing)render(0);};
$("mode").onchange=()=>{const mode=$("mode").value;
  $("photo-count").disabled=["manual","auto","dedup"].includes(mode);
  $("countField").hidden=$("photo-count").disabled;
  $("styleField").hidden=mode!=="auto";
  $("diverse").parentElement.hidden=mode!=="spread";
  $("count-label").textContent=mode==="recent"?"Latest photos":mode==="manual"?"All photos in date range":"Number of photos";
  for(const radio of document.querySelectorAll('[name="photoPolicy"]'))radio.checked=radio.value===mode;
  $('highlight-count-field').hidden=mode!=='auto';
  review();};
for(const id of ['exportScale','photoQuality'])$(id).onchange=()=>{if(pool.length)applyEdit(pool,suggested(pool));review();};
for(const radio of document.querySelectorAll('[name="photoPolicy"]'))radio.onchange=()=>{$("mode").value=radio.value;$("mode").dispatchEvent(new Event('change'));};
async function getDetail(p,attempted,signal){
  if(attempted.has(p))return;
  attempted.add(p);
  const eyeDistance=Math.hypot(p.points[1][0]-p.points[0][0],p.points[1][1]-p.points[0][1]);
  const ratio=($("sharpStack").checked?p.stackZoom:p.view.zoom)*factor*(p.faceScale||1)/eyeDistance;
  if(ratio<=1)return;
  const width=Math.max(1,Math.ceil(p.image.width*ratio)),height=Math.max(1,Math.ceil(p.image.height*ratio));
  const sources=p.file.exportSources ? [()=>originalBitmap(p.file,signal),...p.file.exportSources(width,height)] : [async()=>p.file];
  for(const load of sources){
    let bitmap;
    try{
      signal.throwIfAborted();
      const blob=await load(signal);
      if(!blob)throw Error("Image unavailable");
      bitmap=blob instanceof ImageBitmap?blob:await createImageBitmap(blob);
      const aspect=bitmap.width/bitmap.height;
      if(Math.abs(aspect/(p.image.width/p.image.height)-1)>.02)
        throw Error("Image proportions differ from the aligned preview");
      if(bitmap.width>width*1.05){
        const smaller=await createImageBitmap(bitmap,{resizeWidth:width,resizeHeight:height});
        bitmap.close();bitmap=smaller;
      }
      highRes.set(p,bitmap);
      return;
    }catch(error){bitmap?.close();signal.throwIfAborted();log(p.name+" · "+error.message);}
  }
  log(p.name+" · exporting with the aligned "+p.image.width+"×"+p.image.height+" preview");
}
let downloadUrl;
$("exportMovie").onclick=async()=>{
  if(photos.length<2 || times.length<2)return;
  stopPlayback();
  const controller=new AbortController(), signal=controller.signal;
  const cancel=$("cancelExport");
  const controls=[...document.querySelectorAll(".controls input,.controls select,.controls textarea,.controls button,#play,#exportMovie")].filter(el=>!el.disabled);
  for(const el of controls)el.disabled=true;
  $("shots").inert=true;
  setExportBusy(true);
  cancel.hidden=false;cancel.disabled=false;
  cancel.onclick=()=>{controller.abort();cancel.disabled=true;stage("Canceling export",0,1);};
  const preview=ctx,output=document.createElement("canvas");const scale=Number($("exportScale").value);output.width=960*scale;output.height=540*scale;
  let token="",dest;
  async function send(action,body){
    const response=await fetch("/api/export/"+action,{method:"POST",headers:{"x-export":token},body,signal:action==="cancel" || action.startsWith("start?")?undefined:signal});
    if(!response.ok)throw Error(await response.text());return response;
  }
  try{
    if(window.showSaveFilePicker){const handle=await window.showSaveFilePicker({suggestedName:"gaudo-face-movie.mp4",types:[{description:"MP4-Film",accept:{"video/mp4":[".mp4"]}}]});dest=await handle.createWritable();}
    signal.throwIfAborted();
    // Reuse the exact plan currently displayed, including restored frame edits.
    const [audioStart,audioEnd]=bounds();
    const title=titleSettings();
    const options=new URLSearchParams({start:audioStart,duration:times.at(-1)+title.seconds,scale});
    if(title.frames)options.set('audio_delay',title.seconds);
    if(song)options.set("audio_length",Math.min(audioEnd-audioStart,times.at(-1)));
    stage("Preparing your film",0,1);
    token=await (await send("start?"+options,song?.file)).text();
    signal.throwIfAborted();
    factor=scale;ctx=output.getContext("2d",{alpha:false,willReadFrequently:true});resetStack();
    if(title.frames){
      renderTitle(title);const pixels=ctx.getImageData(0,0,output.width,output.height).data;
      for(let remaining=title.frames;remaining>0;){const count=Math.min(240,remaining);await send('frame?repeat='+count,pixels);remaining-=count;stage('Rendering title card',title.frames-remaining,title.frames);}
    }
    const attempted=new Set();
    const frames=Math.round(times.at(-1)*24);
    const started=performance.now();
    for(let n=0;n<frames;){
      const time=n/24,i=shotAt(time);
      if(!$("sharpStack").checked)advanceStack(i);
      if(n===plan.ends[i] && $("sharpStack").checked){
        for(const [p,bitmap] of highRes)if(p.coveredAt<i){bitmap.close();highRes.delete(p);}
      }
      await getDetail(photos[i],attempted,signal);
      render(time);
      const cue=plan.zoomStarts[i],span=plan.spans[i];
      let until=plan.ends[i+1];
      if(span && n<cue+span)until=n<cue?cue:n+1;
      if(n<plan.ends[i]+plan.slots[i].blend)until=n+1;
      const repeat=Math.max(1,Math.min(240,until-n));
      const pixels=ctx.getImageData(0,0,output.width,output.height).data;
      await send("frame?repeat="+repeat,pixels);n+=repeat;
      const speed=n/Math.max(.001,(performance.now()-started)/1000);
      stage("Save film · "+n+"/"+frames+" frames · "+speed.toFixed(1)+" fps",n,frames);
    }
    stage("Finishing the MP4 file");
    const finished=await send("finish");token="";
    stage("Saving the MP4 file");
    if(dest){await finished.body.pipeTo(dest,{signal});dest=null;status.textContent="Film saved.";return;}
    const video=await finished.blob();
    if(downloadUrl)URL.revokeObjectURL(downloadUrl);downloadUrl=URL.createObjectURL(video);
    const link=$("download");link.href=downloadUrl;link.hidden=false;link.click();status.textContent="Your film is ready to download.";
  }catch(e){showStatus(signal.aborted?"Export canceled.":e.message,{error:!signal.aborted});status.textContent=signal.aborted?"Export canceled.":e.message;log(status.textContent);stage(status.textContent,0,1);}
  finally{
    finishTask('film');
    if(dest)await dest.abort().catch(()=>{});
    if(token)await send("cancel").catch(()=>{});
    for(const img of highRes.values())img.close();highRes.clear();
    ctx=preview;factor=1;resetStack();render(0);$("shots").inert=false;cancel.hidden=true;cancel.onclick=null;
    for(const el of controls)el.disabled=false;
    setExportBusy(false);
  }
};
if(core && location.port==="8766"){
  const {setupImport}=await import("./synology.js");
  startupStage('Restoring your Synology connection …');
  libraryUI=setupImport(loadPhotos,{log,stage,candidates,reselect,updateCatalog,reset:resetFilm,ready:finishStartup,finish:()=>{finishTask('film');},clear:()=>trace.replaceChildren()});
}

if(!core || location.port!=="8766")finishStartup();

let reviewingFace=false;
window.addEventListener('gaudo:reviewface',async event=>{
  if(reviewingFace)return;
  const photo=importedPhotos.find(row=>row.file.storyId===event.detail.storyId);if(!photo)return;
  reviewingFace=true;stopPlayback();
  try{
    await reviewFaces([photo],undefined,{force:true});
    const group=confirmedGroup(importedPhotos)[0];
    if(group)await selectGroup(group,importedPhotos,importedPhotos.length);
  }catch(error){showStatus(error.message,{error:true});}
  finally{reviewingFace=false;}
});

window.addEventListener('gaudo:semanticready',()=>{const labels=new Map(semanticSettings().labels.map(image=>[image.key,image.labels]));for(const photo of pool)if(labels.has(photo.file.storyId))photo.file.semanticLabels=labels.get(photo.file.storyId);if(pool.length&&document.getElementById('project-mode').value==='movie')reschedule();});
window.addEventListener('gaudo:semanticcleared',()=>{for(const photo of pool)delete photo.file.semanticLabels;});
window.addEventListener('gaudo:projectchange',()=>{stopPlayback();if(document.getElementById('project-mode').value==='movie'&&photos.length)applyEdit(pool,photos);});
