import test from 'node:test';
import assert from 'node:assert/strict';
import {mosaicTargets} from '../mosaic-targets.mjs';
const rows=[{id:1,filename:'Photo 10.jpg',taken:Date.UTC(2020,0,1)},{id:2,filename:'Photo 2.jpg',taken:Date.UTC(2024,5,20),additional:{resolution:{width:4000,height:3000}}},{id:3,filename:'Undated.jpg'}];
test('Target chooser sorts by date or natural filename and keeps unknown dates last',()=>{
 assert.deepEqual(mosaicTargets(rows).map(r=>r.id),[2,1,3]);
 assert.deepEqual(mosaicTargets(rows,{sort:'oldest'}).map(r=>r.id),[1,2,3]);
 assert.deepEqual(mosaicTargets(rows,{sort:'name'}).map(r=>r.id),[2,1,3]);
 assert.equal(mosaicTargets(rows,{sort:'resolution'})[0].id,2);
});
test('Target chooser searches names and dates and filters a date range locally',()=>{
 assert.deepEqual(mosaicTargets(rows,{query:'2024 photo'}).map(r=>r.id),[2]);
 assert.deepEqual(mosaicTargets(rows,{from:'2023-01-01',to:'2025-01-01'}).map(r=>r.id),[2]);
 assert.throws(()=>mosaicTargets(rows,{from:'2025-01-01',to:'2020-01-01'}));
 assert.equal(mosaicTargets([{filename:'Invalid',taken:1e30}],{query:'2024'}).length,0);
});
