import test from 'node:test';
import assert from 'node:assert/strict';
import {mosaicView,mosaicZoomAt,visibleMosaicTiles} from '../mosaic-viewport.mjs';
const plan={width:1000,height:1000,tiles:Array.from({length:100},(_,i)=>({source:i,x:i%10*100,y:Math.floor(i/10)*100,w:100,h:100}))};
test('Zoom preserves the picture point under the cursor',()=>{
 const view=mosaicView(plan,800,600),x=440,y=370,before=[(x-view.x)/view.scale,(y-view.y)/view.scale];
 const after=mosaicZoomAt(plan,view,4,x,y);
 assert.ok(Math.abs((x-after.x)/after.scale-before[0])<1e-8);
 assert.ok(Math.abs((y-after.y)/after.scale-before[1])<1e-8);
});
test('Deep zoom requests only tiles intersecting the visible viewport',()=>{
 const fit=mosaicView(plan,500,500),deep=mosaicZoomAt(plan,fit,10,250,250);
 assert.equal(visibleMosaicTiles(plan,fit).length,100);
 assert.ok(visibleMosaicTiles(plan,deep).length<=4);
 const shifted=mosaicView(plan,500,500,10,-2000,-2000);
 assert.ok(visibleMosaicTiles(plan,shifted).every(tile=>tile.x>=800&&tile.y>=800));
});
