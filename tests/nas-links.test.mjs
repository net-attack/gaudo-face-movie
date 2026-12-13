import test from 'node:test';
import assert from 'node:assert/strict';
import {nasPhotoUrl} from '../nas-links.mjs';
test('Links target the selected photo and correct Synology space',()=>{
 assert.equal(nasPhotoUrl('https://nas.example:5001',false,42),'https://nas.example:5001/?launchApp=SYNO.Foto.AppInstance#/personal_space/timeline/item/42');
 assert.match(nasPhotoUrl('https://my-nas.de7.quickconnect.to/',true,99),/#\/shared_space\/timeline\/item\/99$/);
});
test('Links never forward credentials, session queries or invalid photo IDs',()=>{
 assert.equal(nasPhotoUrl('https://user:secret@nas.example',false,42),null);
 assert.equal(nasPhotoUrl('javascript:alert(1)',false,42),null);
 assert.equal(nasPhotoUrl('https://nas.example',false,0),null);
 assert.equal(nasPhotoUrl('https://nas.example',false,'42/else'),null);
 assert.ok(!nasPhotoUrl('https://nas.example/?_sid=private',false,42).includes('private'));
});
