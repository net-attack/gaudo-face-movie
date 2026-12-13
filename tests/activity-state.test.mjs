import test from 'node:test';
import assert from 'node:assert/strict';
import {ActivityState} from '../activity-state.mjs';

test('Foreground work retains the banner while catalog counts update in the background',()=>{
 const state=new ActivityState();
 state.update('catalog','Building local catalog',1300,7323,20);
 state.update('export','Saving your film',40,100,100);
 state.update('catalog','Building local catalog',1400,7323,20);
 assert.equal(state.current.key,'export');
 state.finish('export');assert.equal(state.current.key,'catalog');assert.equal(state.current.value,1400);
});
test('Finishing another operation never clears current progress',()=>{
 const state=new ActivityState();state.update('catalog','Indexing photos',20,100,20);
 state.finish('music');assert.equal(state.current.working,true);assert.equal(state.current.value,20);
 state.finish('catalog');assert.equal(state.current.working,false);
});
test('Unknown totals are indeterminate and completed counts stay bounded',()=>{
 const state=new ActivityState();state.update('music','Analyzing music',0,0);
 assert.equal(state.current.total,null);assert.equal(state.current.value,null);
 state.update('music','Analyzing music',200,100);assert.equal(state.current.value,100);
});
test('Completion and error notices are retained until running tasks finish',()=>{
 const state=new ActivityState();state.update('catalog','Indexing',1,3);
 state.announce('Music analysis failed',{error:true});assert.equal(state.current.label,'Indexing');
 state.finish('catalog');assert.equal(state.current.label,'Music analysis failed');assert.equal(state.current.error,true);
});

test('Concurrent activities remain individually visible in a stable stack',()=>{
 const state=new ActivityState();state.update('mosaic','Analyzing mosaic sources',10,100,70);state.update('details','Loading photos',null,null,35);state.update('music','Analyzing MP3',1,5,90);
 assert.deepEqual(state.active.map(row=>row.key),['music','mosaic','details']);
 state.update('mosaic','Analyzing mosaic sources',40,100,70);
 assert.equal(state.active.find(row=>row.key==='mosaic').value,40);
 state.finish('music');assert.deepEqual(state.active.map(row=>row.key),['mosaic','details']);
});
