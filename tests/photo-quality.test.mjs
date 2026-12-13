import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceResolution,meetsVideoResolution,meetsRenderedResolution,highlightBudget} from '../photo-quality.mjs';
test('Original dimensions must match Full HD or 4K, including portrait photos',()=>{
 assert.equal(meetsVideoResolution({width:1920,height:1080},2),true);
 assert.equal(meetsVideoResolution({width:1080,height:1920},2),true);
 assert.equal(meetsVideoResolution({width:1280,height:720},2),false);
 assert.equal(meetsVideoResolution({width:1920,height:1080},4),false);
 assert.equal(meetsVideoResolution(null,2),false);
 assert.equal(sourceResolution({additional:{resolution:{width:'4000',height:3000}}}).width,4000);
});
test('Face pixel budget rejects small faces inside otherwise large originals',()=>{
 const photo={file:{sourceResolution:{width:4000,height:3000}},image:{width:800,height:600},points:[[100,100],[120,100]]};
 assert.equal(meetsRenderedResolution(photo,100,2),false);
 photo.points[1]=[200,100];
 assert.equal(meetsRenderedResolution(photo,100,2),true);
 assert.equal(meetsRenderedResolution(photo,200,4),false);
});
test('Highlight count is explicit and supports more than 57 photos',()=>{
 assert.equal(highlightBudget(200),200);
 assert.equal(highlightBudget(200,3),600);
 assert.equal(highlightBudget(1200),1200);
 for(const value of [0,1,1.5,NaN])assert.throws(()=>highlightBudget(value));
});
