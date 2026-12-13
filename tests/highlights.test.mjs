import test from "node:test";
import assert from "node:assert/strict";
import {highlights,styles} from "../highlights.mjs";

function shot(taken,r,g,b,patch=0){
  const pixels=new Uint8ClampedArray(16*12*4);
  for(let i=0;i<192;i++)pixels.set(i<patch?[255,255,255,255]:[r,g,b,255],i*4);
  return {taken,feature:{quality:.5,pixels}};
}
test("Keep one static scene and include later dates beyond ten inputs",()=>{
  const rows=Array.from({length:25},(_,i)=>shot(i*1000,18,18,18));
  rows.push(shot(86400000,200,30,20),shot(864000000,25,180,40));
  assert.deepEqual(highlights(rows,8,styles.balanced),[rows[0],...rows.slice(-2)]);
});
test("Action can retain distinct movement within the same short scene",()=>{
  const rows=[shot(1,20,20,20),shot(1001,20,20,20,20),shot(2001,20,20,20,39),shot(86400000,200,20,40)];
  const action=highlights(rows,4,styles.action);
  assert.ok(action.length>highlights(rows,4,styles.quiet).length);
  assert.deepEqual(action,[...action].sort((a,b)=>a.taken-b.taken));
});
test("Required and excluded policies override diversity and budget",()=>{
 const rows=[shot(1,20,20,20),shot(10000000,20,20,20),shot(20000000,240,240,240)];
 rows[0].policy="keep";rows[1].policy="keep";rows[2].policy="exclude";
 assert.equal(highlights(rows,1,styles.balanced).length,2);
});
test("Empty and single-photo libraries remain valid",()=>{
 assert.deepEqual(highlights([],10,styles.balanced),[]);
 const rows=[shot(1,20,20,20)];
 assert.deepEqual(highlights(rows,10,styles.balanced),rows);
});
test("Selection is reproducible and never reverses chronology",()=>{
 const rows=Array.from({length:200},(_,i)=>shot(100000+i*86400000,(i*39)%255,(i*19)%255,(i*83)%255));
 const first=highlights(rows,20,styles.balanced,{seed:7}).map(r=>r.taken);
 assert.deepEqual(highlights(rows,20,styles.balanced,{seed:7}).map(r=>r.taken),first);
 assert.deepEqual([...first].sort((a,b)=>a-b),first);
});

test('Reduce static repetitions while preserving a complete changing action sequence', async()=>{
 const {reduceSimilar}=await import('../highlights.mjs');
 const staticPhotos=Array.from({length:5},(_,i)=>shot(1000+i*1000,20,20,20));
 assert.equal(reduceSimilar(staticPhotos).length,1);
 const motion=[shot(1,20,20,20)];
 for(let frame=0;frame<9;frame++){
  const row=shot(1001+frame*1000,20,20,20);
  for(let pixel=0;pixel<20;pixel++)row.feature.pixels.set([255,255,255,255],((frame*20+pixel)%160)*4);
  motion.push(row);
 }
 assert.equal(reduceSimilar(motion,{motion:true}).length,motion.length);
 assert.equal(reduceSimilar(motion,{motion:false}).length,1);
});
test('Similar portraits from different days remain separate moments',async()=>{
 const {reduceSimilar}=await import('../highlights.mjs');
 const rows=[shot(1,20,20,20),shot(86400001,20,20,20)];
 assert.deepEqual(reduceSimilar(rows),rows);
});

test('Automatic highlight budget grows with collection size and timeline coverage',async()=>{
 const {highlightRecommendation}=await import('../highlights.mjs');
 const burst=Array.from({length:1600},(_,i)=>({taken:Date.UTC(2020,0,1)+i*1000}));
 const years=burst.map((_,i)=>({taken:Date.UTC(2000+Math.floor(i/80),i%12,1+i%27)}));
 assert.ok(highlightRecommendation(years).count>highlightRecommendation(burst).count);
 assert.ok(highlightRecommendation(years,'detailed').count>highlightRecommendation(years).count);
 assert.ok(highlightRecommendation(years,'compact').count<highlightRecommendation(years).count);
 assert.ok(highlightRecommendation(years).count>57);
 assert.ok(highlightRecommendation([...years,...years]).count>highlightRecommendation(years).count);
 assert.equal(highlightRecommendation([]).count,0);
 assert.equal(highlightRecommendation([{taken:NaN}]).count,1);
 assert.ok(highlightRecommendation(Array.from({length:100})).count<=100);
});
