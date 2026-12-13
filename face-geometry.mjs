/** Similarity coordinates keep eye midpoint, scale and roll stable without deforming photos. */
export function eyeFrame(points){
  const [left,right]=points;
  const dx=right[0]-left[0],dy=right[1]-left[1],length2=dx*dx+dy*dy;
  if(!Number.isFinite(length2) || length2<1e-8)throw Error("Invalid eye geometry.");
  const cx=(left[0]+right[0])/2,cy=(left[1]+right[1])/2;
  return ([x,y])=>[((x-cx)*dx+(y-cy)*dy)/length2,((y-cy)*dx-(x-cx)*dy)/length2];
}

/** Camera states use the same coordinate system as the aligned image stack. */
export function cameraPath(views,plan,enabled=true){
  let previous=views[0];
  return views.slice(0,plan.ends.length-1).map((view,i)=>{
    const start=plan.ends[i],end=plan.ends[i+1];
    let cue=plan.zoomStarts[i],span=enabled?plan.spans[i]:0;
    if(enabled && i && !span && end-start>=4){
      cue=start+Math.max(1,Math.floor((end-start-1)/3));
      span=Math.min(12,end-cue-1);
    }
    const opening=i?previous:view;
    if(span)previous=view;
    return {opening,target:enabled?view:opening,cue,span};
  });
}

/** Independent reference points must come from manual labels, not another model run. */
export function alignmentFitness(reference,estimated){
  const frame=eyeFrame(estimated);
  const mapped=reference.map(frame),ideal=[[-.5,0],[.5,0]];
  const eyeError=Math.sqrt(mapped.slice(0,2).reduce((sum,p,i)=>
    sum+(p[0]-ideal[i][0])**2+p[1]**2,0)/2);
  const eyeVector=[mapped[1][0]-mapped[0][0],mapped[1][1]-mapped[0][1]];
  return {eyeError,scaleError:Math.abs(Math.log(Math.hypot(...eyeVector))),
    rollDegrees:Math.abs(Math.atan2(eyeVector[1],eyeVector[0])*180/Math.PI),
    midpointError:Math.hypot((mapped[0][0]+mapped[1][0])/2,(mapped[0][1]+mapped[1][1])/2)};
}

/** Pose/expression-sensitive residuals are diagnostics, not a license to warp a face. */
export function overlapFitness(a,b){
  const fa=eyeFrame(a.points),fb=eyeFrame(b.points);
  const features=[["eyeCorners",1],["noseBridge",.8],["noseTip",.5],["mouthCorners",.2],["jaw",.1]];
  let sum=0,weight=0;
  const residuals={};
  for(const [name,w] of features){
    const first=a.features?.[name],second=b.features?.[name];
    if(!first || !second || first.length!==second.length)continue;
    const distance=Math.sqrt(first.reduce((total,p,i)=>{
      const x=fa(p),y=fb(second[i]);
      return total+Math.min(1,(x[0]-y[0])**2+(x[1]-y[1])**2);
    },0)/first.length);
    residuals[name]=distance;sum+=distance*w;weight+=w;
  }
  return {residuals,error:weight?sum/weight:null};
}

// Estimate a shared face size from robust landmark distances across this person's photos.
// Eye centers still anchor position and roll. Mouth/jaw get little influence on scale.
export function faceScaleCorrections(photos){
  const groups=[['eyeCorners',1],['noseBridge',.9],['noseTip',.65],['mouthCorners',.15],['jaw',.06]];
  const samples=photos.map(photo=>{
    const frame=eyeFrame(photo.points),points=[];
    for(const [name,weight] of groups){
      const values=photo.features?.[name]||[];
      values.forEach((point,i)=>{if(point?.length===2&&point.every(Number.isFinite))points.push({key:name+':'+i,p:frame(point),weight:weight/values.length});});
    }
    const distances=new Map();
    points.forEach((a,i)=>points.slice(i+1).forEach(b=>{
      const length=Math.hypot(a.p[0]-b.p[0],a.p[1]-b.p[1]);
      if(length>.2)distances.set(a.key+'/'+b.key,{length,weight:a.weight*b.weight});
    }));return distances;
  });
  const references=new Map();
  for(const sample of samples)for(const [key,value] of sample){if(!references.has(key))references.set(key,[]);references.get(key).push(value.length);}
  const median=values=>{const sorted=values.slice().sort((a,b)=>a-b),mid=Math.floor(sorted.length/2);return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;};
  const target=new Map([...references].filter(([,values])=>values.length>=Math.max(3,Math.ceil(photos.length/2))).map(([key,values])=>[key,median(values)]));
  return samples.map(sample=>{
    const ratios=[...sample].filter(([key])=>target.has(key)).map(([key,value])=>({value:Math.log(target.get(key)/value.length),weight:value.weight})).sort((a,b)=>a.value-b.value);
    if(ratios.length<6)return 1;
    const half=ratios.reduce((sum,row)=>sum+row.weight,0)/2;let sum=0;
    for(const row of ratios){sum+=row.weight;if(sum>=half)return Math.max(.85,Math.min(1.15,Math.exp(row.value)));}
    return 1;
  });
}
