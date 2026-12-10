import test from "node:test";
import assert from "node:assert/strict";
import {schedule} from "../music-engine.mjs";
const audio={beats:[1,2.25,3,4],downbeats:[2.25],onsets:[],sections:[],envelope:[]};
const config={min:.5,max:3,duration:4,end:4,start:0,transition:.5,intensity:2,accent:1,structure:1,mode:"downbeat",anchor:.5};
test("Cut on the downbeat and start the camera on the following beat",()=>{
  const plan=schedule(2,audio,config);
  assert.equal(plan.ends[1],54);
  assert.equal(plan.zoomStarts[1],72);
  assert.equal(plan.spans[0],0);
  assert.ok(plan.spans[1]>0 && plan.zoomStarts[1]+plan.spans[1]<plan.ends[2]);
  assert.deepEqual(plan,schedule(2,audio,config));
});
test("A shot without a later beat holds its framing",()=>{
  const plan=schedule(2,{...audio,beats:[1,2.25]},config);
  assert.equal(plan.spans[1],0);
});
test("All photos fit, even with infeasible limits",()=>{
  for(const duration of [.1,20,401.3]){
    const p=schedule(57,null,{...config,duration});
    assert.equal(p.ends.length,58);
    assert.equal(p.ends.at(-1),Math.max(57,Math.round(duration*24)));
    for(let i=0;i<57;i++)assert.ok(p.ends[i+1]-p.ends[i]>=Math.max(1,p.spans[i]));
  }
});
test("Manual edits survive regeneration and bound extreme markers",()=>{
  const p=schedule(3,audio,{...config,mode:"manual",markers:[20,9999]});
  assert.equal(p.ends[1],20);assert.equal(p.ends[2],84);
});

test("Music bounds cap explicit duration and report photo capacity",()=>{
  for(const [n,message] of [[1,/Zu wenige/],[4,/passt/],[15,/Zu viele/],[150,/ersten 96/]]){
    const p=schedule(n,audio,{...config,duration:20,end:4.01});
    assert.equal(p.ends.at(-1),96);
    assert.equal(p.ends.length,Math.min(n,96)+1);
    assert.match(p.warning,message);
  }
});
