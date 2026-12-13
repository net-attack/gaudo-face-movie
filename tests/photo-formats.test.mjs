import test from 'node:test';
import assert from 'node:assert/strict';
import {isRawPhoto} from '../photo-formats.mjs';
test('Camera RAW originals are excluded regardless of filename case',()=>{
 for(const name of ['DSCF4716.RAF','photo.NEF','photo.CR2','photo.CR3','photo.ARW','photo.dng','photo.RW2','photo.ORF'])assert.equal(isRawPhoto({filename:name}),true);
 assert.equal(isRawPhoto({name:'target',type:'image/x-fuji-raf'}),true);
 for(const name of ['photo.jpg','photo.PNG','photo.heic','photo.tiff','photo.webp'])assert.equal(isRawPhoto({filename:name}),false);
});
