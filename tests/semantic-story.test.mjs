import test from 'node:test';
import assert from 'node:assert/strict';
import {rankSemanticMatches,arrangeSemantic} from '../semantic-story.mjs';
const photo=(key,taken)=>({name:key,taken,file:{storyId:key}});
test('Semantic matching rejects uncertain speech, weak scores and ambiguous rankings',()=>{
 const segments=[{start:0,end:2,reliable:true},{start:2,end:4,reliable:false},{start:4,end:6,reliable:true}];
 const result=rankSemanticMatches(segments,[{key:'a',scores:[.32,.6,.27]},{key:'b',scores:[.29,.3,.265]}]);
 assert.equal(result[0].accepted,true);assert.equal(result[1].accepted,false);assert.equal(result[2].accepted,false);
});
test('Chronological semantic placement falls back when a match would reverse capture order',()=>{
 const sources=[photo('a',1),photo('b',2),photo('c',3)],story={matches:[{start:0,end:3,accepted:true,reliable:true,choices:[{key:'c',score:.4}]}]};
 const result=arrangeSemantic(sources,sources,story,{duration:3,scope:'all',chronological:true,includeAll:true});
 assert.deepEqual(result.photos.map(p=>p.name),['a','b','c']);
 const free=arrangeSemantic(sources,sources,story,{duration:3,scope:'all',chronological:false,includeAll:true});
 assert.equal(free.photos[0].name,'c');assert.deepEqual(new Set(free.photos.map(p=>p.name)),new Set(['a','b','c']));
});
test('Chorus-only mode does not silently apply lyric matches to verses or excluded photos',()=>{
 const a=photo('a',1),b=photo('b',2);b.policy='exclude';
 const story={matches:[{start:0,end:5,accepted:true,choices:[{key:'b',score:.4}]}]};
 assert.equal(arrangeSemantic([a],[a,b],story,{duration:3,scope:'chorus'}).matched,0);
 assert.equal(arrangeSemantic([a],[a,b],story,{duration:3,scope:'all'}).matched,0);
});

test('Several equally good photos are allowed when they clearly stand out from the collection',()=>{
 const images=[.4,.399,.398,.15,.14,.13,.12].map((score,index)=>({key:String(index),scores:[score]}));
 const result=rankSemanticMatches([{start:0,end:2,reliable:true}],images);
 assert.equal(result[0].accepted,true);assert.equal(result[0].choices.length,3);
});
test('Lyric placement follows actual cut timestamps rather than uniform estimated positions',()=>{
 const a=photo('a',1),b=photo('b',2),story={matches:[{start:6,end:8,accepted:true,choices:[{key:'b',score:.4}]}]};
 const result=arrangeSemantic([{...a,sequence:{time:0}}],[a,b],story,{duration:10,scope:'all',chronological:false,allowReuse:true,times:[6.5]});
 assert.equal(result.photos[0].name,'b');assert.equal(result.matched,1);
});
