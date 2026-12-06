import {song,player,bounds,candidates,suggested,timeline,editor,musicUI} from "./studio.js";
import {detect, clusters, fromBox} from "./recognition.js";
const canvas = document.querySelector("#screen");
let ctx = canvas.getContext("2d");
let pool=[], times=[], camera, cache, cachedCount=0, factor=1;
let importedPhotos=[];
const highRes=new Map();
const $=id=>document.getElementById(id);
const files = document.querySelector("#files");
const status = document.querySelector("#status");
const play = document.querySelector("#play");
let core, photos = [], frame, playing = false, importSummary = "";
try {
  const wasm = await fetch("target/wasm32-unknown-unknown/release/gaudo_face_movie.wasm");
  core = (await WebAssembly.instantiate(await wasm.arrayBuffer())).instance.exports;
  files.disabled = false;
  status.textContent = location.port==="8766" ? "Ready to import from Synology Photos." : "Choose at least two local photos.";
} catch {
  status.textContent = "Could not load the image processor. See the build instructions in the README.";
}

const trace=document.querySelector("#trace");
const progress=document.querySelector("#progress");
function log(text) {
  trace.append(document.createTextNode(new Date().toLocaleTimeString("en")+"  "+text+"\n"));
  trace.scrollTop=trace.scrollHeight;
}
function stage(label,value,max) {
  document.querySelector("#phase").textContent=label;
  progress.max=Math.max(1,max);
  progress.value=value;
}
files.onchange = async () => {
  files.disabled=true;
  try {
    const list=Array.from(files.files);
    for(const file of list){
      let exifDate;try{exifDate=(await exifr.parse(file,["DateTimeOriginal"]))?.DateTimeOriginal;}catch{}
      file.taken=exifDate?.getTime?.() || file.lastModified;
    }
    await loadPhotos(candidates(list));
  }catch(error){status.textContent=error.message;}finally{files.disabled=false;}
};
async function loadPhotos(selected, regions = []) {
  const decoded = [];
  if (!regions.length) trace.replaceChildren();
  stage("Face alignment",0,selected.length);
  const partial=regions.some(Boolean) && regions.some(r=>!r);
  const panel = document.querySelector("#synology");
  const previouslyInert = panel.inert;
  panel.inert = true;
  files.disabled = true;
  cancelAnimationFrame(frame);
  playing = false;
  play.disabled = true;
  try {
    if (selected.length < 2) throw Error("Choose at least two photos.");
    for (const file of selected) {
      status.textContent = "Detecting faces · photo " + (decoded.length + 1) + " of " + selected.length;
      await new Promise(resolve => requestAnimationFrame(resolve));
      let image = await createImageBitmap(file);
      if(Math.max(image.width,image.height)>960){
        const scale=960/Math.max(image.width,image.height);
        const small=await createImageBitmap(image,{resizeWidth:Math.max(1,Math.round(image.width*scale)),resizeHeight:Math.max(1,Math.round(image.height*scale))});
        image.close();image=small;
      }
      const photo = {image, file, taken:file.taken, name:file.name, region:regions[decoded.length]};
      decoded.push(photo);
      const start=performance.now();
      const entry=photo.region;
      const box=entry?.box ?? entry;
      let source="Full-image face detection";
      if(box) {
        photo.confirmed=await fromBox(image,box,entry.points);
        source=photo.confirmed.source || "Landmarks estimated from the known face box";
        photo.faces=[photo.confirmed];
        if(partial && !photo.confirmed.descriptor) {
          const ref=document.createElement("canvas");
          ref.width=ref.height=150;
          ref.getContext("2d").drawImage(image,box[0]*image.width,box[1]*image.height,box[2]*image.width,box[3]*image.height,0,0,150,150);
          if(!faceapi.nets.faceRecognitionNet.isLoaded) await faceapi.nets.faceRecognitionNet.loadFromUri("./models");
          photo.confirmed.descriptor=await faceapi.computeFaceDescriptor(ref);
        }
      } else photo.faces=await detect(image);
      log(file.name+" · "+image.width+"×"+image.height+" · "+source+" · "+photo.faces.length+" face(s) · "+Math.round(performance.now()-start)+" ms");
      stage("Face alignment "+decoded.length+"/"+selected.length,decoded.length,selected.length);
      status.textContent += " · " + photo.faces.length + " detected locally";
    }
    const groups = clusters(decoded);
    status.textContent = "Faces grouped · " + groups.length + " groups · " + decoded.filter(p=>p.region).length + " face boxes";
    if (!groups.length) throw Error("No faces were detected in these photos.");
    if(groups[0].photos.length<2)throw Error("No person was matched in at least two photos.");
    selectGroup(groups[0],decoded,selected.length);
    importedPhotos.forEach(p=>p.image.close());
    importedPhotos=decoded;
    const choices = document.querySelector("#face-choices");
    choices.replaceChildren();
    for (const [index, group] of groups.entries()) {
      if(groups.length===1 || group.photos.length<2)continue;
      const button = document.createElement("button"); button.type="button"; button.className="face-choice";
      const preview=document.createElement("canvas"); preview.width=160; preview.height=120;
      const sample=group.photos[Math.floor(group.photos.length/2)]; const face=group.faces[Math.floor(group.faces.length/2)];
      const [x,y,w,h]=face.box;
      preview.getContext("2d").drawImage(sample.image,x*sample.image.width,y*sample.image.height,w*sample.image.width,h*sample.image.height,0,0,160,120);
      button.append(preview,document.createTextNode(`Face ${index+1} · ${group.photos.length} photos`));
      button.addEventListener("click",()=>selectGroup(group,decoded,selected.length));
      preview.style.pointerEvents="none"; choices.append(button);
    }
    choices.hidden=!choices.childElementCount; return true;
  } catch (error) {
    decoded.filter(p=>!photos.includes(p)).forEach(p=>p.image.close());
    log("Error · "+error.message);
    status.textContent = error.message;
    return false;
  } finally {
    play.disabled = photos.length < 2;
    files.disabled = false;
    panel.inert = previouslyInert;
  }
}

function selectGroup(group,decoded,total) {
  const matched=group.photos;
  status.textContent="Face selected · "+matched.length+" photos being aligned …";
  if(matched.length<2){status.textContent="This face was matched in fewer than two photos.";return;}
  matched.forEach((photo,i)=>{photo.points=group.faces[i].points;prepare(photo);});
  play.disabled=false;
  for(const photo of decoded) log(photo.name+" · "+(matched.includes(photo)?"in film":"skipped · no match for the selected person"));
  stage("Film ready",total,total);
  importSummary=matched.length+" of "+total+" photos with this face."; applyEdit(matched,suggested(matched)); if(photos.length>=2)startPlayback();
}
function prepare(p) {
  const [[ax,ay],[bx,by]] = p.points;
  const w=p.image.width, h=p.image.height;
  const eyeDistance=Math.hypot(bx-ax,by-ay);
  const tilt=Math.atan2(by-ay,bx-ax);
  // Respect the displayed orientation even for reclining faces and steep landmark estimates.
  const roll=Math.max(-Math.PI/12,Math.min(Math.PI/12,tilt));
  const dx=eyeDistance*Math.cos(roll),dy=eyeDistance*Math.sin(roll);
  p.vertices=[[0,0],[w,0],[w,h],[0,h],...p.points];
  p.triangles=faceMesh(p.vertices);
  p.world=p.vertices.map(([x,y]) => {
    const args=[x-(ax+bx)/2,y-(ay+by)/2,dx,dy];
    return [core.align_x(...args),core.align_y(...args)];
  });

  log(p.name+" · eye-line rotation "+(-roll*180/Math.PI).toFixed(1)+"°");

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

function layer(p, target, progress, opacity, view) {
  if(progress===0 || p===target){
    const [[x,y],[rightX,rightY],,[leftX,leftY]]=p.world;
    const {width,height}=p.image;
    ctx.save();ctx.globalAlpha=opacity;
    ctx.transform(view.zoom*(rightX-x)/width,view.zoom*(rightY-y)/width,
      view.zoom*(leftX-x)/height,view.zoom*(leftY-y)/height,view.x+view.zoom*x,view.y+view.zoom*y);
    ctx.drawImage(highRes.get(p)||p.image,0,0,width,height);ctx.restore();
    return;
  }
  const dst=p.world.map(([x,y],i)=>{
    const t=i<4?0:progress;
    return [view.x+view.zoom*(x+t*(target.world[i][0]-x)),view.y+view.zoom*(y+t*(target.world[i][1]-y))];
  });
  ctx.globalAlpha=opacity;
  for(const ids of p.triangles) triangle(p,ids.map(i=>p.vertices[i]),ids.map(i=>dst[i]));
  ctx.globalAlpha=1;
}
function resetStack(){
  cache=document.createElement("canvas");cache.width=960*factor;cache.height=540*factor;cachedCount=0;
}
function fitCamera(items){
  let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
  for(const p of items)for(const [x,y] of p.world.slice(0,4)){l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);}
  const zoom=Math.min(956/(r-l),536/(b-t));
  return {zoom,x:480-zoom*(l+r)/2,y:270-zoom*(t+b)/2};
}
function applyEdit(order,selection){
  stopPlayback();pool=order;photos=selection;
  times=photos.length?timeline(photos.length):[];
  camera=fitCamera(photos);
  for(const p of photos)p.view=fitCamera([p]);
  resetStack();if($("selection-options").open)editor(pool,photos,applyEdit);
  play.disabled=$("exportMovie").disabled=photos.length<2;
  status.textContent=photos.length+" photos in the cut"+(times.length?" · "+times.at(-1).toFixed(1)+" s":"");
  if(photos.length)render(0);
}
function advanceStack(i){
  if(i<cachedCount)resetStack();
  const output=ctx;ctx=cache.getContext("2d");ctx.setTransform(factor,0,0,factor,0,0);
  while(cachedCount<i){
    const p=photos[cachedCount++];
    layer(p,p,0,1,camera);
    highRes.get(p)?.close();highRes.delete(p);
  }
  ctx=output;
}
function shotAt(time){
  let i=0;while(i+1<photos.length && time>=times[i+1])i++;
  return i;
}
function transition(i){
  if(i===photos.length-1)return 0;
  const shot=times[i+1]-times[i],requested=$("morphSeconds").valueAsNumber;
  return Number.isFinite(requested)?Math.max(0,Math.min(requested,shot)):Math.min(1,shot*.5);
}
function render(time){
  const i=shotAt(time),p=photos[i],next=photos[Math.min(i+1,photos.length-1)];
  const morph=transition(i);
  const phase=morph?Math.min(1,Math.max(0,1-(times[i+1]-time)/morph)):0;
  const t=core.ease(phase);
  advanceStack(i);ctx.setTransform(factor,0,0,factor,0,0);
  ctx.fillStyle=$("bg").value;ctx.fillRect(0,0,960,540);
  const view={
    zoom:p.view.zoom+(next.view.zoom-p.view.zoom)*t,
    x:p.view.x+(next.view.x-p.view.x)*t,
    y:p.view.y+(next.view.y-p.view.y)*t
  };
  if(i){
    const ratio=view.zoom/camera.zoom;
    ctx.drawImage(cache,view.x-camera.x*ratio,view.y-camera.y*ratio,960*ratio,540*ratio);
    // Keep the most recent background photo sharp even on a deep zoom into the stack.
    layer(photos[i-1],photos[i-1],0,1,view);
  }
  layer(p,next,t,1,view);
  if(t>0 && next!==p)layer(next,p,1-t,t,view);
}
function startPlayback(){
  stopPlayback();playing=true;play.textContent="Stop preview";
  const start=performance.now(), [offset,audioEnd]=bounds();
  if(song){player.currentTime=offset;player.play().catch(()=>{if(playing)log("The browser blocked audio playback. Press Play preview to enable sound.");});}
  function tick(now){
    const elapsed=Math.max(0,(now-start)/1000);
    if(song && elapsed>=audioEnd-offset && !player.paused)player.pause();
    render(elapsed);status.textContent="Photo "+(shotAt(elapsed)+1)+" of "+photos.length+" · "+elapsed.toFixed(1)+" s";
    if(elapsed<times.at(-1))frame=requestAnimationFrame(tick);else stopPlayback();
  }
  tick(start);
}
function stopPlayback(){cancelAnimationFrame(frame);playing=false;player.pause();play.textContent="Play preview";}
play.onclick=()=>playing?stopPlayback():startPlayback();
function review(){try{if(pool.length)applyEdit(pool,suggested(pool));}catch(e){status.textContent=e.message;}}
$("selection-options").ontoggle=()=>{if($("selection-options").open)editor(pool,photos,applyEdit);};
for(const id of ["diverse","photo-count","fromDate","toDate"])$(id).onchange=review;
for(const id of ["filmSeconds","morphSeconds"]){
  $(id).onchange=()=>{
    if(!$(id).reportValidity()){$(id).value="";}
    if(photos.length)applyEdit(pool,photos);
  };
}
musicUI(review,log);$("auto").onclick=review;
$("bg").oninput=()=>{if(photos.length && !playing)render(0);};
$("mode").onchange=()=>{const mode=$("mode").value;
  $("photo-count").disabled=mode==="manual";
  $("count-label").textContent=mode==="recent"?"Most recent photos":mode==="manual"?"All photos in range":"Number of photos";
  review();};
async function getDetail(p,attempted,signal){
  if(attempted.has(p))return;
  attempted.add(p);
  const eyeDistance=Math.hypot(p.points[1][0]-p.points[0][0],p.points[1][1]-p.points[0][1]);
  const ratio=p.view.zoom*factor/eyeDistance;
  if(ratio<=1)return;
  const width=Math.max(1,Math.ceil(p.image.width*ratio)),height=Math.max(1,Math.ceil(p.image.height*ratio));
  const sources=p.file.exportSources ? p.file.exportSources(width,height) : [async()=>p.file];
  for(const load of sources){
    let bitmap;
    try{
      signal.throwIfAborted();
      const blob=await load(signal);
      if(!blob)throw Error("Image unavailable");
      bitmap=await createImageBitmap(blob);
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
  if(photos.length<2)return;
  stopPlayback();
  const controller=new AbortController(), signal=controller.signal;
  const cancel=$("cancelExport");
  const controls=[...document.querySelectorAll(".controls input,.controls select,.controls button,#play,#exportMovie")].filter(el=>!el.disabled);
  for(const el of controls)el.disabled=true;
  $("shots").inert=true;
  cancel.hidden=false;cancel.disabled=false;
  cancel.onclick=()=>{controller.abort();cancel.disabled=true;stage("Cancelling export",0,1);};
  const preview=ctx,output=document.createElement("canvas");output.width=3840;output.height=2160;
  let token="",dest;
  async function send(action,body){
    const response=await fetch("/api/export/"+action,{method:"POST",headers:{"x-export":token},body,signal:action==="cancel" || action.startsWith("start?")?undefined:signal});
    if(!response.ok)throw Error(await response.text());return response;
  }
  try{
    if(window.showSaveFilePicker){const handle=await window.showSaveFilePicker({suggestedName:"gaudo-face-movie.mp4",types:[{description:"HEVC movie",accept:{"video/mp4":[".mp4"]}}]});dest=await handle.createWritable();}
    signal.throwIfAborted();
    times=timeline(photos.length);
    const [audioStart,audioEnd]=bounds();
    const options=new URLSearchParams({start:audioStart,duration:times.at(-1)});
    if(song)options.set("audio_length",audioEnd-audioStart);
    stage("Starting 4K encoder",0,1);
    token=await (await send("start?"+options,song?.file)).text();
    signal.throwIfAborted();
    factor=4;ctx=output.getContext("2d",{alpha:false});resetStack();
    const attempted=new Set();
    const frames=Math.round(times.at(-1)*24);
    const started=performance.now();
    for(let n=0;n<frames;){
      const time=n/24,i=shotAt(time);advanceStack(i);
      await getDetail(photos[i],attempted,signal);
      const end=times[i+1],morph=end-transition(i);
      if(time>=morph && i+1<photos.length)await getDetail(photos[i+1],attempted,signal);
      render(time);
      const stillEnd=i+1<photos.length?morph:end;
      const repeat=time<stillEnd?Math.max(1,Math.min(240,frames-n,Math.ceil(stillEnd*24)-n)):1;
      const jpeg=await new Promise(resolve=>output.toBlob(resolve,"image/jpeg",.96));
      if(!jpeg)throw Error("Could not render a 4K frame.");
      await send("frame?repeat="+repeat,jpeg);n+=repeat;
      const speed=n/Math.max(.001,(performance.now()-started)/1000);
      stage("4K export · "+n+"/"+frames+" frames · "+speed.toFixed(1)+" fps",n,frames);
    }
    stage("Finalizing MP4",frames,frames);
    const finished=await send("finish");token="";
    if(dest){await finished.body.pipeTo(dest,{signal});dest=null;status.textContent="4K export saved.";return;}
    const video=await finished.blob();
    if(downloadUrl)URL.revokeObjectURL(downloadUrl);downloadUrl=URL.createObjectURL(video);
    const link=$("download");link.href=downloadUrl;link.hidden=false;link.click();status.textContent="4K export complete.";
  }catch(e){status.textContent=signal.aborted?"Export cancelled.":e.message;log(status.textContent);stage(status.textContent,0,1);}
  finally{
    if(dest)await dest.abort().catch(()=>{});
    if(token)await send("cancel").catch(()=>{});
    for(const img of highRes.values())img.close();highRes.clear();
    ctx=preview;factor=1;resetStack();render(0);$("shots").inert=false;cancel.hidden=true;cancel.onclick=null;
    for(const el of controls)el.disabled=false;
  }
};
if(core && location.port==="8766"){
  const {setupImport}=await import("./synology.js");
  setupImport(loadPhotos,files,{log,stage,candidates,clear:()=>trace.replaceChildren()});
}
