let loading;
function loadModels() {
  if (!loading) {
    const nets = faceapi.nets;
    loading = Promise.all([nets.tinyFaceDetector, nets.faceLandmark68Net, nets.faceRecognitionNet]
      .map(net => net.loadFromUri("./models"))).catch(error => { loading = undefined; throw error; });
  }
  return loading;
}

const center = points => [
  points.reduce((v,p) => v+p.x,0)/points.length,
  points.reduce((v,p) => v+p.y,0)/points.length
];

export async function detect(image, region) {
  await loadModels();
  const surface = document.createElement("canvas");
  const [rx,ry,rw,rh]=region || [0,0,1,1];
  const left=Math.max(0,rx-rw*.55),top=Math.max(0,ry-rh*.55);
  const crop=[left,top,Math.min(1,rx+rw*1.55)-left,Math.min(1,ry+rh*1.55)-top];
  const sx=crop[0]*image.width, sy=crop[1]*image.height, sw=crop[2]*image.width, sh=crop[3]*image.height;
  const scale = Math.min(1.5, 1400/Math.max(sw,sh));
  surface.width = Math.max(1,Math.round(sw*scale));
  surface.height = Math.max(1,Math.round(sh*scale));
  surface.getContext("2d").drawImage(image,sx,sy,sw,sh,0,0,surface.width,surface.height);
  const detected = await faceapi.detectAllFaces(surface,new faceapi.TinyFaceDetectorOptions({inputSize:608,scoreThreshold:0.2}))
    .withFaceLandmarks().withFaceDescriptors();
  return detected.map(({landmarks, descriptor, detection}) => {
    const eyes = [center(landmarks.getLeftEye()),center(landmarks.getRightEye())].sort((a,b)=>a[0]-b[0]);
    const nose = landmarks.positions[30];
    const points = [...eyes,[nose.x,nose.y],center(landmarks.getMouth())].map(([x,y])=>[sx+x*sw/surface.width,sy+y*sh/surface.height]);
    const b=detection.box;
    return {points, descriptor, box:[(sx+b.x*sw/surface.width)/image.width,(sy+b.y*sh/surface.height)/image.height,b.width*sw/surface.width/image.width,b.height*sh/surface.height/image.height]};
  }).filter(face=>face.points[1][0]-face.points[0][0]>1);
}

export async function fromBox(image, box, storedPoints) {
  if(storedPoints?.length===4){
    const points=storedPoints.map(([x,y])=>[x*image.width,y*image.height]);
    const [left,right,nose,mouth]=points;
    const eyeY=(left[1]+right[1])/2;
    if(points.every(([x,y])=>Number.isFinite(x+y)) && right[0]>left[0]+1
      && Math.abs(right[1]-left[1])<right[0]-left[0] && mouth[1]>eyeY && nose[1]<mouth[1])
      return {box,points,source:"Frame-checked Synopticon landmarks"};
  }
  const candidates=(await detect(image,box)).map(face=>({face,score:overlap(face.box,box)})).sort((a,b)=>b.score-a.score);
  if(candidates[0]?.score>=0.3 && (!candidates[1] || candidates[0].score-candidates[1].score>0.1))
    return {...candidates[0].face,source:"Eyes measured on the displayed photo"};
  await loadModels();
  const crop=document.createElement("canvas");
  crop.width=crop.height=150;
  const [x,y,w,h]=box;
  crop.getContext("2d").drawImage(image,x*image.width,y*image.height,w*image.width,h*image.height,0,0,150,150);
  const marks=await faceapi.detectFaceLandmarks(crop);
  const eyes=[center(marks.getLeftEye()),center(marks.getRightEye())].sort((a,b)=>a[0]-b[0]);
  const nose=marks.positions[30];
  const points=[...eyes,[nose.x,nose.y],center(marks.getMouth())].map(([u,v])=>[(x+w*u/150)*image.width,(y+h*v/150)*image.height]);
  return {box,points};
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
