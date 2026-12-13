import test from 'node:test';
import assert from 'node:assert/strict';
import {personFaceRegion,confirmedGroup} from '../face-identity.mjs';
const face=(id,x=0)=>({person_id:id,face_bounding_box:{top_left:{x,y:.1},bottom_right:{x:x+.2,y:.5}}});
test('Group photo uses the selected NAS person, irrespective of face order',()=>{
 const faces=[face(8),face(7,.5),face(9,.2)];
 assert.deepEqual(personFaceRegion(faces,7),[.5,.1,.19999999999999996,.4]);
 assert.deepEqual(personFaceRegion(faces.reverse(),'7'),[.5,.1,.19999999999999996,.4]);
});
test('Missing, duplicate and invalid person positions stay unassigned',()=>{
 for(const rows of [undefined,[],[face(8)],[face(7),face(7,.5)],[face(7,2)]])assert.equal(personFaceRegion(rows,7),undefined);
});
test('Unverified photos never borrow another identity or form a fallback group',()=>{
 const verified={confirmed:{points:[1]}},wrong={faces:[{descriptor:[0]}]};
 assert.deepEqual(confirmedGroup([wrong,verified])[0].photos,[verified]);
 assert.deepEqual(confirmedGroup([wrong]),[]);
});
