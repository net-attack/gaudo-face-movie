import test from 'node:test';
import assert from 'node:assert/strict';
import {musicSequence,uniquePhotos,fitMusicPhotos} from '../music-story.mjs';
import {schedule} from '../music-engine.mjs';
const sources=Array.from({length:6},(_,i)=>({name:'Photo '+i,taken:i+1,image:{id:i}}));
const audio={duration:20,beats:Array.from({length:40},(_,i)=>i*.5),onsets:[],downbeats:[],sections:[[0,'Verse candidate'],[4,'Chorus candidate'],[8,'Verse candidate'],[12,'Chorus candidate'],[16,'Outro candidate']],envelope:[]};
const settings={start:0,end:20,min:.25,max:2,mode:'beat',shortage:'repeat',duration:0,intensity:1,accent:1,structure:1};
test('Whole-song mode repeats occurrences without mutating or duplicating gallery sources',()=>{
 const result=musicSequence(sources,audio,settings);assert.equal(result.photos.length,40);assert.equal(result.repeated,34);assert.deepEqual(uniquePhotos(result.photos),sources);
 assert.ok(result.photos.every((p,i)=>!i||p.sourcePhoto!==result.photos[i-1].sourcePhoto));assert.ok(sources.every(p=>!p.sourcePhoto));
 const plan=schedule(result.photos.length,audio,{...settings,shots:result.photos});assert.equal(plan.ends.at(-1),20*24);
});
test('Repeated chorus sections reuse their picture motifs',()=>{
 const result=musicSequence(sources,audio,{...settings,shortage:'chorus'});
 const first=result.photos.filter(p=>p.sequence.time>=4&&p.sequence.time<8).map(p=>p.sequence.source);
 const second=result.photos.filter(p=>p.sequence.time>=12&&p.sequence.time<16).map(p=>p.sequence.source);
 assert.deepEqual(second,first);assert.equal(uniquePhotos(result.photos).length,6);
});
test('Fade-out remains the default and no repetition occurs without music',()=>{
 assert.deepEqual(musicSequence(sources,audio,{...settings,shortage:'trim'}).photos,sources);
 assert.deepEqual(musicSequence(sources,null,settings).photos,sources);
});
test('Recognized repeated lyric lines can define chorus motifs without audio section labels',()=>{
 const refrains=[{start:4,end:8,refrain:'phrase'},{start:12,end:16,refrain:'phrase'}];
 const result=musicSequence(sources,{...audio,sections:[]},{...settings,shortage:'chorus',refrains});
 const motif=start=>result.photos.filter(p=>p.sequence.time>=start&&p.sequence.time<start+4).map(p=>p.sequence.source);
 assert.deepEqual(motif(12),motif(4));
});
test('500 reviewed photos become an evenly spread chronological subset that fits the song',()=>{
 const large=Array.from({length:500},(_,i)=>({name:'Photo '+i,taken:i}));
 const result=musicSequence(large,audio,{...settings,shortage:'trim'});
 assert.equal(result.photos.length,40);assert.equal(result.omitted,460);
 assert.equal(result.photos[0],large[0]);assert.equal(result.photos.at(-1),large.at(-1));
 assert.ok(result.photos.every((p,i)=>!i||p.taken>result.photos[i-1].taken));
 const plan=schedule(result.photos.length,audio,{...settings,shortage:'trim',shots:result.photos});
 assert.equal(plan.ends.at(-1),20*24);assert.ok(!/Too many/.test(plan.warning));
 assert.equal(large.length,500);assert.ok(large.every(photo=>!photo.sequence));
});
test('Song-sized subsets prioritize pinned photos and respect an explicit shorter duration',()=>{
 const large=Array.from({length:500},(_,i)=>({taken:i,policy:[73,421].includes(i)?'keep':'auto'}));
 const result=fitMusicPhotos(large,audio,{...settings,duration:5});
 assert.equal(result.photos.length,10);assert.ok(result.photos.includes(large[73]));assert.ok(result.photos.includes(large[421]));
 assert.ok(result.photos.every((p,i)=>!i||p.taken>result.photos[i-1].taken));
});
test('More pins than available slots still produce a valid subset, including in whole-song mode',()=>{
 const large=Array.from({length:500},(_,i)=>({taken:i,policy:'keep'}));
 for(const shortage of ['trim','repeat','chorus','hold']){
  const result=musicSequence(large,audio,{...settings,shortage});
  assert.equal(result.photos.length,40);assert.equal(result.omitted,460);
 }
});
test('No music keeps all photos; short or silent excerpts cannot create invalid shot counts',()=>{
 const large=Array.from({length:500},(_,i)=>({taken:i}));
 assert.equal(fitMusicPhotos(large,null,settings).photos.length,500);
 assert.equal(fitMusicPhotos(large,{duration:.1,beats:[]},{min:.5}).photos.length,1);
 assert.equal(fitMusicPhotos(large,{duration:0,beats:[]},{}).photos.length,0);
});
