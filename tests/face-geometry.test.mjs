import test from "node:test";
import assert from "node:assert/strict";
import {eyeFrame,cameraPath,alignmentFitness,overlapFitness} from "../face-geometry.mjs";
const transform=(p,scale,angle,dx,dy)=>[
  scale*(Math.cos(angle)*p[0]-Math.sin(angle)*p[1])+dx,
  scale*(Math.sin(angle)*p[0]+Math.cos(angle)*p[1])+dy
];
test("Eye alignment survives fivefold size changes, roll and translation",()=>{
  const base=[[-.5,0],[.5,0],[0,.5],[0,.95]];
  for(const scale of [.2,1,5,50])for(const angle of [-1.1,-.4,0,.7]){
    const points=base.map(p=>transform(p,scale,angle,200,100));
    const fit=eyeFrame(points);
    points.forEach((p,i)=>fit(p).forEach((value,k)=>assert.ok(Math.abs(value-base[i][k])<1e-10)));
  }
});
test("A new shot inherits the completed camera, including forced beatless moves",()=>{
  const views=[{zoom:10,x:1,y:2},{zoom:50,x:3,y:4},{zoom:4,x:5,y:6}];
  const plan={ends:[0,48,96,144],zoomStarts:[0,96,144],spans:[0,0,0]};
  const paths=cameraPath(views,plan);
  assert.deepEqual(paths[1].opening,views[0]);
  assert.deepEqual(paths[2].opening,views[1]);
  assert.ok(paths[1].span>0);
  assert.ok(paths[1].cue+paths[1].span<96);
  const fixed=cameraPath(views,plan,false);
  assert.ok(fixed.every(p=>p.span===0 && p.target===views[0]));
});
test("Fitness detects independent reference errors and ignores background",()=>{
  const reference=[[0,0],[10,0],[5,5],[5,10]];
  const perfect=alignmentFitness(reference,reference);
  assert.equal(perfect.eyeError,0);
  assert.ok(alignmentFitness(reference,reference.map(([x,y])=>[x+3,y])).eyeError>.2);
  assert.ok(alignmentFitness(reference,reference.map(([x,y])=>[x*2,y*2])).scaleError>.6);
  assert.equal(overlapFitness({points:reference},{points:reference}).error,null);
  assert.throws(()=>eyeFrame([[1,1],[1,1]]));
});
test("Multi-feature overlap keeps expression changes below eye changes",()=>{
  const points=[[0,0],[10,0],[5,5],[5,10]];
  const features={eyeCorners:[[0,0],[10,0]],noseBridge:[[5,2],[5,3]],noseTip:[[5,5]],mouthCorners:[[3,10],[7,10]],jaw:[[0,10],[5,14],[10,10]]};
  const reference={points,features};
  const smile={points,features:{...features,mouthCorners:[[2,12],[8,12]]}};
  const poorEyes={points,features:{...features,eyeCorners:[[3,0],[13,0]]}};
  assert.equal(overlapFitness(reference,reference).error,0);
  assert.ok(overlapFitness(reference,smile).error<overlapFitness(reference,poorEyes).error);
});
