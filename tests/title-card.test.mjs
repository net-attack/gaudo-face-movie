import test from 'node:test';
import assert from 'node:assert/strict';
import {titleCardSettings} from '../title-card.mjs';
test('Titles are optional and default to three seconds, white on black',()=>{
 assert.equal(titleCardSettings().frames,0);
 assert.deepEqual(titleCardSettings({text:'  Our memories  '}),{text:'Our memories',frames:72,seconds:3,foreground:'#ffffff',background:'#000000',size:54});
});
test('Intro duration uses exact video frames and safe bounded style values',()=>{
 const result=titleCardSettings({text:'Hello',seconds:1.234,foreground:'red',background:'#102030',size:1000});
 assert.equal(result.frames,30);assert.equal(result.seconds,1.25);assert.equal(result.foreground,'#ffffff');assert.equal(result.background,'#102030');assert.equal(result.size,90);
 assert.equal(titleCardSettings({text:'x'.repeat(500),seconds:999}).frames,720);
 assert.equal(titleCardSettings({text:'x'.repeat(500)}).text.length,200);
});
