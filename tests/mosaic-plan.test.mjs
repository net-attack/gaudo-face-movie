import test from 'node:test';
import assert from 'node:assert/strict';
import {mosaicDimensions,mosaicLayout,planMosaic,separateMosaicPhotos} from '../mosaic-plan.mjs';
const image=(w,h)=>({width:w,height:h,data:new Uint8ClampedArray(w*h*4)});
const feature=color=>({aspect:1,pixels:Uint8Array.from({length:432},(_,i)=>color[i%3])});
test('Grid and variable collage cover the target without overlapping tiles',()=>{
 for(const layout of ['grid','collage']){
  const tiles=mosaicLayout(image(64,48),{width:512,height:384,count:100,layout});
  assert.equal(tiles.reduce((sum,t)=>sum+t.w*t.h,0),512*384);
  for(let i=0;i<tiles.length;i++)for(let j=i+1;j<tiles.length;j++){const a=tiles[i],b=tiles[j];assert.ok(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y);}
  if(layout==='collage')assert.ok(new Set(tiles.map(t=>t.w+'x'+t.h)).size>3);
 }
});
test('Mosaic uses source IDs matched to target colors, including every selected source',()=>{
 const target=image(12,6);for(let y=0;y<6;y++)for(let x=0;x<12;x++)target.data.set(x<6?[255,0,0,255]:[0,0,255,255],(y*12+x)*4);
 const result=planMosaic(target,[{id:1,feature:feature([255,0,0])},{id:2,feature:feature([0,0,255])}],{width:128,height:64,count:2,layout:'grid',gap:0,useAll:true});
 assert.deepEqual(result.tiles.map(t=>t.source),[1,2]);assert.equal(result.used,2);
 assert.equal(result.tiles[0].x,0);assert.equal(result.tiles[1].x,64);
});
test('Large mosaic dimensions respect the memory budget and gaps stay within cells',()=>{
 const dimensions=mosaicDimensions(1,16000);assert.ok(dimensions.width*dimensions.height<=80_000_000);
 for(const tile of mosaicLayout(image(64,64),{width:64,height:64,count:1000,layout:'grid',gap:8}))assert.ok(tile.x+tile.w<=64&&tile.y+tile.h<=64&&tile.w>0);
 assert.throws(()=>mosaicDimensions(0,10000));
});
test('Adaptive refinement improves a silhouette while preserving coverage and every source',()=>{
 const target=image(80,80);for(let y=0;y<80;y++)for(let x=0;x<80;x++){const c=(x-40)**2+(y-40)**2<24**2?230:20;target.data.set([c,c,c,255],(y*80+x)*4);}
 const pool=[{id:1,feature:feature([20,20,20])},{id:2,feature:feature([230,230,230])}];
 const result=planMosaic(target,pool,{width:512,height:512,count:4,layout:'grid',gap:0,useAll:true,quality:95,variation:false});
 assert.ok(result.quality.similarity>result.quality.initial+10);assert.ok(result.quality.iterations>0);assert.ok(result.tiles.length>4);
 assert.equal(result.tiles.reduce((sum,t)=>sum+t.w*t.h,0),result.width*result.height);assert.equal(result.used,2);assert.ok(result.width>512,'Resolution grows automatically when finer tiles need more pixels');
 for(let i=1;i<result.quality.history.length;i++)assert.ok(result.quality.history[i]>=result.quality.history[i-1]);
});
test('Spatial structure distinguishes sources with identical average colors',()=>{
 const target=image(60,60),left=feature([0,0,0]),right=feature([0,0,0]);
 for(let y=0;y<60;y++)for(let x=0;x<60;x++)target.data.set(x<30?[240,240,240,255]:[10,10,10,255],(y*60+x)*4);
 for(let y=0;y<12;y++)for(let x=0;x<12;x++)for(let c=0;c<3;c++){left.pixels[(y*12+x)*3+c]=x<6?240:10;right.pixels[(y*12+x)*3+c]=x<6?10:240;}
 const result=planMosaic(target,[...Array.from({length:48},(_,i)=>({id:i+10,feature:right})),{id:2,feature:left}],{width:512,height:512,count:1,layout:'grid',gap:0,adaptive:false});
 assert.equal(result.tiles[0].source,2);assert.ok(result.quality.similarity>95);
});
test('Unreachable quality stops honestly at source limits without fabricating target pixels',()=>{
 const target=image(20,20);target.data.fill(255);
 const result=planMosaic(target,[{id:7,feature:feature([0,0,0])}],{width:512,height:512,count:4,layout:'grid',gap:0,quality:99,maxTiles:100});
 assert.equal(result.quality.met,false);assert.equal(result.quality.reason,'source-photo matching limit reached');assert.ok(result.tiles.every(t=>t.source===7));
});

test('Invalid similarity goals are rejected rather than silently clamped',()=>{
 for(const quality of [101,0,49,-1,Infinity,NaN,''])assert.throws(()=>planMosaic(image(20,20),[{id:1,feature:feature([0,0,0])}],{width:512,height:512,count:4,layout:'grid',gap:0,quality}),/50% to 100%/);
});

test('Live refinement publishes an initial preview and updated best results',()=>{
 const target=image(40,40);for(let y=0;y<40;y++)for(let x=0;x<40;x++)target.data.set(x<20?[240,240,240,255]:[10,10,10,255],(y*40+x)*4);
 const previews=[];const result=planMosaic(target,[{id:1,feature:feature([10,10,10])},{id:2,feature:feature([240,240,240])}],{width:512,height:512,count:1,layout:'grid',gap:0,quality:100,variation:false},()=>{},p=>previews.push(p));
 assert.ok(previews.length>1);assert.equal(previews[0].tiles.length,1);assert.ok(result.quality.similarity>previews[0].quality.similarity);assert.ok(result.quality.met);assert.ok(result.tiles.length>1);
});

test('Default variation separates repeated photos along edges and corners without changing coverage',()=>{
 const target=image(40,40);target.data.fill(100);
 const pool=Array.from({length:12},(_,id)=>({id,feature:feature([100,100,100])}));
 const result=planMosaic(target,pool,{width:512,height:512,count:64,layout:'grid',gap:4,useAll:true,adaptive:false});
 assert.equal(result.variation.enabled,true);assert.equal(result.variation.conflicts,0);assert.equal(result.used,12);
 for(let i=0;i<result.tiles.length;i++)for(let j=i+1;j<result.tiles.length;j++){const a=result.tiles[i],b=result.tiles[j],dx=Math.max(a.x-b.x-b.w,b.x-a.x-a.w,0),dy=Math.max(a.y-b.y-b.h,b.y-a.y-a.h,0);if(dx<=4&&dy<=4)assert.notEqual(a.source,b.source);}
});
test('Mixed-size neighboring tiles are detected, including T junctions and corner contacts',()=>{
 const input=[{x:0,y:0,w:256,h:512,source:1},{x:256,y:0,w:256,h:256,source:1},{x:256,y:256,w:256,h:256,source:1}];
 const result=separateMosaicPhotos(input,(tile,forbidden)=>{const source=[1,2,3,4].find(id=>!forbidden.has(id));return {...tile,source};});
 assert.equal(result.conflicts,0);assert.equal(result.tiles.reduce((sum,t)=>sum+t.w*t.h,0),512*512);assert.ok(result.changed>0);assert.ok(input.every(t=>t.source===1),'Inputs must remain immutable');
});
test('Insufficient alternatives are reported without inventing image sources',()=>{
 const input=[{x:0,y:0,w:32,h:32,source:1},{x:32,y:0,w:32,h:32,source:1}];
 const result=separateMosaicPhotos(input,()=>null);assert.equal(result.conflicts,1);assert.ok(result.tiles.every(t=>t.source===1));
});
