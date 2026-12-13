import {originalBitmap} from "./original-photo.js";
import {cachedFeature} from "./photo-cache.mjs";
let loading,backendReady,ssdLoading,inferenceQueue=Promise.resolve();
async function prepareBackend(){
  if(!backendReady)backendReady=(async()=>{
    const tf=faceapi.tf;
    try{if(await tf.setBackend('webgl')===false)throw Error('WebGL unavailable');}
    catch{await tf.setBackend('cpu');}
    await tf.ready?.();
  })().catch(error=>{backendReady=undefined;throw error;});
  return backendReady;
}
async function loadModels() {
  await prepareBackend();
  if (!loading) {
    const nets = faceapi.nets;
    loading = Promise.all([nets.tinyFaceDetector, nets.faceLandmark68Net]
      .map(net => net.loadFromUri("./models"))).catch(error => { loading = undefined; throw error; });
  }
  return loading;
}

const center = points => [
  points.reduce((v,p) => v+p.x,0)/points.length,
  points.reduce((v,p) => v+p.y,0)/points.length
];

// Only one inference may use the shared TensorFlow backend while it can fall back to CPU.
export function detect(...args){
  const task=inferenceQueue.then(async()=>{
    try{return await detectImage(...args);}
    catch(error){
      if(error.scanStage!=='model'&&!['InvalidStateError','NotSupportedError','AbortError'].includes(error.name)&&faceapi.tf.getBackend()==='webgl'){
        await faceapi.tf.setBackend('cpu');return detectImage(...args);
      }
      throw error;
    }
  });
  inferenceQueue=task.catch(()=>{});return task;
}
async function detectImage(image, region, descriptors=true, upscale=1.5, inputSize=region?416:608,detector="tiny") {
  try{await loadModels();}catch(error){error.scanStage='model';throw error;}
  if(descriptors && !faceapi.nets.faceRecognitionNet.isLoaded)await faceapi.nets.faceRecognitionNet.loadFromUri("./models");
  const surface = document.createElement("canvas");
  const [rx,ry,rw,rh]=region || [0,0,1,1];
  const left=Math.max(0,rx-rw*.55),top=Math.max(0,ry-rh*.55);
  const crop=[left,top,Math.min(1,rx+rw*1.55)-left,Math.min(1,ry+rh*1.55)-top];
  const sx=crop[0]*image.width, sy=crop[1]*image.height, sw=crop[2]*image.width, sh=crop[3]*image.height;
  const scale = region?Math.min(upscale,608/Math.max(sw,sh)):Math.min(1.5,1400/Math.max(sw,sh));
  surface.width = Math.max(1,Math.round(sw*scale));
  surface.height = Math.max(1,Math.round(sh*scale));
  surface.getContext("2d").drawImage(image,sx,sy,sw,sh,0,0,surface.width,surface.height);
  if(detector==='ssd'){
    ssdLoading??=faceapi.nets.ssdMobilenetv1.loadFromUri('./models').catch(error=>{ssdLoading=undefined;error.scanStage='model';throw error;});
    await ssdLoading;
  }
  const options=detector==='ssd'?new faceapi.SsdMobilenetv1Options({minConfidence:.3}):new faceapi.TinyFaceDetectorOptions({inputSize,scoreThreshold:0.2});
  const task = faceapi.detectAllFaces(surface,options)
    .withFaceLandmarks();
  const detected=await (descriptors?task.withFaceDescriptors():task);
  return detected.map(({landmarks, descriptor, detection}) => {
    const eyes = [center(landmarks.getLeftEye()),center(landmarks.getRightEye())].sort((a,b)=>a[0]-b[0]);
    const nose = landmarks.positions[30];
    const points = [...eyes,[nose.x,nose.y],center(landmarks.getMouth())].map(([x,y])=>[sx+x*sw/surface.width,sy+y*sh/surface.height]);
    const b=detection.box;
    const convert=p=>[sx+p.x*sw/surface.width,sy+p.y*sh/surface.height];
    const positions=landmarks.positions;
    const features={
      eyeCorners:[36,39,42,45].map(i=>convert(positions[i])),
      noseBridge:[27,28,29].map(i=>convert(positions[i])),
      noseTip:[30,31,35].map(i=>convert(positions[i])),
      mouthCorners:[48,54].map(i=>convert(positions[i])),
      jaw:[0,4,8,12,16].map(i=>convert(positions[i]))
    };
    return {points, features, descriptor, confidence:detection.score, box:[(sx+b.x*sw/surface.width)/image.width,(sy+b.y*sh/surface.height)/image.height,b.width*sw/surface.width/image.width,b.height*sh/surface.height/image.height]};
  }).filter(face=>face.points[1][0]-face.points[0][0]>1);
}

export async function fromBox(image, box, options={}) {
  if(!Array.isArray(box) || box.length!==4 || !box.every(Number.isFinite) ||
     box[0]<0 || box[1]<0 || box[2]<=0 || box[3]<=0 || box[0]+box[2]>1.001 || box[1]+box[3]>1.001)return null;
  if(options.cache!==false && globalThis.crypto?.subtle){
    const left=Math.max(0,box[0]-box[2]*.55),top=Math.max(0,box[1]-box[3]*.55);
    const width=(Math.min(1,box[0]+box[2]*1.55)-left)*image.width;
    const height=(Math.min(1,box[1]+box[3]*1.55)-top)*image.height;
    const sample=document.createElement("canvas");
    sample.width=Math.max(1,Math.ceil(width));sample.height=Math.max(1,Math.ceil(height));
    const context=sample.getContext("2d",{willReadFrequently:true});
    context.drawImage(image,left*image.width,top*image.height,width,height,0,0,sample.width,sample.height);
    const pixels=context.getImageData(0,0,sample.width,sample.height).data;
    const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",pixels));
    const hash=Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
    const key=JSON.stringify(["landmarks-416-608-ssd-v2",image.width,image.height,box,hash]);
    return cachedFeature(key,()=>measureBox(image,box,options.onProgress));
  }
  return measureBox(image,box,options.onProgress);
}
async function measureBox(image,box,onProgress){
  let attempt=0;
  // Keep the normal path fast; only difficult crops need the stronger detector.
  for(const [detector,inputSize] of [['tiny',416],['tiny',608],['ssd',608]]){
    onProgress?.(detector==='ssd'?'Checking the original for finer face detail …':'Finding eyes, nose and mouth …',attempt++,3);
    // SSD needs surrounding context on some small/profile faces; identity stays constrained to the selected box.
    const candidates=(await detect(image,detector==='ssd'?undefined:box,false,1.5,inputSize,detector))
      .filter(face=>validLandmarks(face,image))
      .map(face=>({face,score:overlap(face.box,box)})).sort((a,b)=>b.score-a.score);
    if(candidates[0]?.score>=0.3 && (!candidates[1] || candidates[0].score-candidates[1].score>0.1)){
      onProgress?.('Face alignment ready',3,3);
      return {...candidates[0].face,source:detector==='ssd'?"Face geometry refined with the detailed detector":"Verified eye, nose and mouth geometry on displayed photo"};
    }
  }
  // Do not infer landmarks on an unverified crop or substitute a neighboring face.
  return null;
}
function validLandmarks(face,image){
  const [left,right,nose,mouth]=face.points;
  const dx=right[0]-left[0],dy=right[1]-left[1],distance=Math.hypot(dx,dy);
  if(face.confidence<.4 || distance<2)return false;
  const local=([x,y])=>[((x-left[0])*dx+(y-left[1])*dy)/(distance*distance),
    ((y-left[1])*dx-(x-left[0])*dy)/(distance*distance)];
  const n=local(nose),m=local(mouth);
  return face.points.every(([x,y])=>Number.isFinite(x+y) && x>=0 && y>=0 && x<=image.width && y<=image.height)
    && n[0]>-.4 && n[0]<1.4 && n[1]>.05 && n[1]<1.6
    && m[0]>-.4 && m[0]<1.4 && m[1]>n[1]+.08 && m[1]<2;
}
function overlap([x,y,w,h],[u,v,a,b]) {
  const area=Math.max(0,Math.min(x+w,u+a)-Math.max(x,u))*Math.max(0,Math.min(y+h,v+b)-Math.max(y,v));
  return area/(w*h+a*b-area);
}

export function targetRegion(item, personId) {
  const extra=item.additional;
  if (!Array.isArray(extra?.person)) return;
  const person=extra.person.find(p=>String(p.person_id ?? p.id)===String(personId));
  const box=person?.position ?? person?.region ?? person?.box;
  if (!box) return;
  let x=box.x ?? box.left, y=box.y ?? box.top;
  let w=box.width ?? box.right-x, h=box.height ?? box.bottom-y;
  if (![x,y,w,h].every(Number.isFinite) || w<=0 || h<=0) return;
  if (Math.max(x+w,y+h)>1.001) {
    if (!extra.resolution || (extra.orientation && extra.orientation!==1)) return;
    x/=extra.resolution.width; w/=extra.resolution.width;
    y/=extra.resolution.height; h/=extra.resolution.height;
  }
  if (x>=0 && y>=0 && x+w<=1.001 && y+h<=1.001) return [x,y,w,h];
}

function distance(a,b) { return faceapi.euclideanDistance(a.descriptor,b.descriptor); }
function nearest(faces, anchors) {
  const scores=faces.map(face=>({face, score:Math.min(...anchors.map(ref=>distance(face,ref)))})).sort((a,b)=>a.score-b.score);
  if (scores[0]?.score<0.52 && (!scores[1] || scores[1].score-scores[0].score>0.065)) return scores[0].face;
}

export function clusters(photos) {
  const known=photos.filter(photo=>photo.confirmed);
  if (known.length) {
    const anchors=known.flatMap(photo=>photo.faces.filter(face=>face.descriptor));
    const matches=photos.map(photo=>({photo,face:photo.confirmed || (anchors.length && nearest(photo.faces,anchors))})).filter(item=>item.face);
    if(matches.length>=2) return [{photos:matches.map(x=>x.photo), faces:matches.map(x=>x.face),authoritative:true}];
  }
  const detections=photos.flatMap((photo,photoIndex)=>photo.faces.map(face=>({photo,photoIndex,face})));
  const parent=detections.map((_,i)=>i);
  const find=i=>parent[i]===i?i:(parent[i]=find(parent[i]));
  const pairs=[];
  for(let i=0;i<detections.length;i++) for(let j=i+1;j<detections.length;j++) {
    if(detections[i].photoIndex===detections[j].photoIndex || !detections[i].face.descriptor || !detections[j].face.descriptor) continue;
    const d=distance(detections[i].face,detections[j].face);
    if(d<0.58) pairs.push({i,j,d});
  }
  pairs.sort((a,b)=>a.d-b.d);
  for(const {i,j} of pairs) {
    const a=find(i),b=find(j); if(a===b) continue;
    const left=detections.filter((_,k)=>find(k)===a), right=detections.filter((_,k)=>find(k)===b);
    if(left.some(x=>right.some(y=>x.photoIndex===y.photoIndex))) continue;
    parent[b]=a;
  }
  const groups=new Map();
  detections.forEach((item,i)=>{const root=find(i);if(!groups.has(root))groups.set(root,{photos:[],faces:[]});const group=groups.get(root);group.photos.push(item.photo);group.faces.push(item.face);});
  return [...groups.values()].sort((a,b)=>b.photos.length-a.photos.length);
}

export function assign(photos) {
  const anchors=[];
  for (const p of photos) {
    if (!p.region) continue;
    const ranks=p.faces.map(face=>({face,score:overlap(face.box,p.region)})).sort((a,b)=>b.score-a.score);
    if (ranks[0]?.score>0.22 && (!ranks[1] || ranks[0].score-ranks[1].score>0.12)) {
      p.match=ranks[0].face;
      anchors.push(p.match);
    }
  }
  if (!anchors.length) {
    // Each candidate gets at most one vote per photo. Equally recurring identities stay ambiguous.
    const candidates=photos.flatMap(p=>p.faces).map(face=>({
      face, support:photos.reduce((n,p)=>n+Number(Boolean(nearest(p.faces,[face]))),0)
    })).sort((a,b)=>b.support-a.support);
    const best=candidates[0];
    if (!best || best.support<2 || candidates.some(c=>c.support===best.support && distance(best.face,c.face)>0.52)) return [];
    anchors.push(best.face);
  }
  return photos.filter(p=>{
    const match=p.match ?? nearest(p.faces,anchors);
    if (!match) return false;
    p.points=match.points;
    return true;
  });
}

// Scan overlapping tiles so small faces are not lost when the whole photo is resized.
export async function scanFaces(photo,{signal,progress=()=>{},onFaces=()=>{},region}={}){
  const check=()=>signal?.throwIfAborted();
  await prepareBackend();check();
  const backend=()=>faceapi.tf.getBackend()==='webgl'?'GPU (WebGL)':'CPU';
  let original,surface;
  try{
    progress('Loading detailed photo for local scan …');
    try{original=await originalBitmap(photo.file,signal);}catch(error){error.scanStage='image';throw error;}
    check();surface=original;
    const tiles=[];
    const positions=size=>{const out=[0];for(let value=600;value<size-800;value+=600)out.push(value);if(size>800)out.push(size-800);return [...new Set(out)];};
    const left=region?Math.max(0,Math.floor((region[0]-region[2])*surface.width)):0,top=region?Math.max(0,Math.floor((region[1]-region[3])*surface.height)):0;
    const width=region?Math.min(surface.width-left,Math.ceil(region[2]*3*surface.width)):surface.width,height=region?Math.min(surface.height-top,Math.ceil(region[3]*3*surface.height)):surface.height;
    for(const y of positions(height))for(const x of positions(width))tiles.push([left+x,top+y,Math.min(800,width),Math.min(800,height)]);
    const run=async()=>{
      const faces=[];
      progress(`Scanning all faces · ${backend()} · detailed detector`,0,tiles.length+1);
      for(const face of await detect(surface,undefined,false,1.5,608,'ssd')){
        const map=([x,y])=>[x*photo.image.width/surface.width,y*photo.image.height/surface.height];
        face.points=face.points.map(map);
        if(face.features)for(const key of Object.keys(face.features))face.features[key]=face.features[key].map(map);
        faces.push(face);
      }
      check();onFaces(faces);
      for(const [index,[x,y,w,h]] of tiles.entries()){
        check();progress(`Scanning faces locally · ${backend()} · ${index+1} / ${tiles.length}`,index+1,tiles.length+1);
        await new Promise(resolve=>requestAnimationFrame(resolve));
        const tile=await createImageBitmap(surface,x,y,w,h);
        try{
          for(const face of await detect(tile,undefined,false,1.5,608)){
            if(!validLandmarks(face,tile))continue;
            const map=([a,b])=>[(x+a)*photo.image.width/surface.width,(y+b)*photo.image.height/surface.height];
            face.points=face.points.map(map);
            if(face.features)for(const key of Object.keys(face.features))face.features[key]=face.features[key].map(map);
            const [a,b,c,d]=face.box;face.box=[(x+a*w)/surface.width,(y+b*h)/surface.height,c*w/surface.width,d*h/surface.height];
            if(!faces.some(other=>overlap(other.box,face.box)>.35))faces.push(face);
          }
        }finally{tile.close();}
      }
      progress('Face scan complete',tiles.length+1,tiles.length+1);onFaces(faces);return faces;
    };
    const faces=await run();
    return {faces,backend:backend()};
  }finally{original?.close();}
}
