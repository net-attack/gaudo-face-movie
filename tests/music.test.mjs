import test from "node:test";
import assert from "node:assert/strict";
import {schedule,musicPacing} from "../music-engine.mjs";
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
  for(const [n,message] of [[1,/Not enough/],[4,/fits/],[15,/Too many/],[150,/first 96/]]){
    const p=schedule(n,audio,{...config,duration:20,end:4.01});
    assert.equal(p.ends.at(-1),96);
    assert.equal(p.ends.length,Math.min(n,96)+1);
    assert.match(p.warning,message);
  }
});

test('Automatic minimum follows sub-half-second beats and keeps lively cuts fast',()=>{
 const beat=.48,track={duration:120,beats:Array.from({length:250},(_,i)=>i*beat),downbeats:[],onsets:[],sections:[],envelope:Array.from({length:1200},()=>[.8,.7,0,.7])};
 const settings={...config,min:undefined,max:2,duration:0,end:120,mode:'cinematic',shortage:'trim',feel:'balanced'};
 const result=schedule(60,track,settings);
 assert.ok(result.ends.at(-1)/24<30,'Photos must not be stretched over the entire track');
 const lengths=result.ends.slice(1).map((end,i)=>(end-result.ends[i])/24).sort((a,b)=>a-b);
 assert.ok(lengths[30]<=.5);assert.ok(lengths.some(v=>v<.5),'A fixed half-second floor must not reject faster beats');
 const held=schedule(60,track,{...settings,shortage:'hold'});assert.equal(held.ends.at(-1)/24,120);
});
test('Explicit minimum and film duration remain user-controlled',()=>{
 const track={duration:30,beats:Array.from({length:90},(_,i)=>i/3),downbeats:[],onsets:[],sections:[],envelope:[]};
 const result=schedule(20,track,{...config,min:.75,max:2,duration:20,end:30,mode:'beat',shortage:'trim'});
 assert.equal(result.ends.at(-1)/24,20);
 assert.ok(result.ends.slice(1).every((end,i)=>end-result.ends[i]>=18));
});

test('Fast cutting uses musical accents without falsifying the underlying tempo',()=>{
 const audio={duration:30,beats:Array.from({length:60},(_,i)=>i*.5),downbeats:[],onsets:Array.from({length:90},(_,i)=>[i/3,.8]),sections:[],envelope:Array.from({length:300},()=>[.8,.7,0,.8])};
 const config={start:0,end:30,mode:'cinematic',feel:'balanced',max:2,intensity:1,accent:1,structure:1,shortage:'trim'};
 const fast=musicPacing(audio,config);assert.equal(fast.bpm,120);assert.ok(Math.abs(fast.seconds-1/3)<1e-8);assert.ok(fast.minimum<fast.seconds);assert.equal(fast.useAccents,true);
 const steady=musicPacing(audio,{...config,pace:'steady'});assert.equal(steady.seconds,.5);assert.equal(steady.useAccents,false);
 const half=musicPacing(audio,{...config,pace:'half'});assert.equal(half.seconds,.25);
 const plan=schedule(90,audio,config);assert.equal(plan.ends.at(-1),720);assert.ok(plan.ends.every(Number.isFinite));
 assert.equal(musicPacing(audio,{...config,min:.6}).seconds,.6,'Explicit minimum remains authoritative');
});
test('Off-beat pace is restricted to automatic synchronization',()=>{
 const audio={duration:10,beats:Array.from({length:20},(_,i)=>i*.5),onsets:Array.from({length:30},(_,i)=>[i/3,.9]),envelope:[]};
 assert.equal(musicPacing(audio,{mode:'beat',pace:'half'}).seconds,.5);
 assert.equal(musicPacing({...audio,onsets:[]},{mode:'cinematic',pace:'fast',end:10}).half,true);
});
