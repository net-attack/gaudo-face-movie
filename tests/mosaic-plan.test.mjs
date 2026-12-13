import test from 'node:test';
import assert from 'node:assert/strict';
import {mosaicDimensions,mosaicLayout,planMosaic} from '../mosaic-plan.mjs';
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
