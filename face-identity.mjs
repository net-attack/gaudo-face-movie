// A person album may contain other people. Only face-level DSM IDs establish identity.
export function personFaceRegion(faces,personId){
  if(!Array.isArray(faces))return;
  const matches=faces.filter(face=>face.person_id!=null && String(face.person_id)===String(personId));
  if(matches.length!==1)return;
  return faceRegion(matches[0]);
}
export function faceRegion(face){
  const box=face?.face_bounding_box;
  const a=box?.top_left,b=box?.bottom_right;
  if(!a||!b||![a.x,a.y,b.x,b.y].every(Number.isFinite))return;
  if(a.x<0||a.y<0||b.x>1||b.y>1||b.x<=a.x||b.y<=a.y)return;
  return [a.x,a.y,b.x-a.x,b.y-a.y];
}
export function confirmedGroup(photos){
  const matched=photos.filter(photo=>photo.confirmed);
  return matched.length?[{photos:matched,faces:matched.map(photo=>photo.confirmed),authoritative:true}]:[];
}
export function faceBoxOverlap(a,b){
 const area=Math.max(0,Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1]));
 return area/(a[2]*a[3]+b[2]*b[3]-area);
}
