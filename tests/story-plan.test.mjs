import test from "node:test";
import assert from "node:assert/strict";
import {photoKey,restoreTimeline} from "../story-plan.mjs";
import {schedule} from "../music-engine.mjs";
test("Saved frame plan restores exact eligible order and rejects exclusions",()=>{
 const photos=[{name:"a",taken:1},{name:"b",taken:2}];
 const plan=schedule(2,null,{min:.5,max:2,duration:4,start:0,end:0,mode:"off",intensity:1,shots:photos});
 const doc={version:1,fps:24,audio:null,photos:photos.map(photoKey),plan};
 assert.deepEqual(restoreTimeline(doc,photos,null).plan,plan);
 photos[0].policy="exclude";
 assert.throws(()=>restoreTimeline(doc,photos,null));
});
