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
