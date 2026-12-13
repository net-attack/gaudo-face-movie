// The local project stores references and frame decisions, never image bytes or credentials.
export function photoKey(p){
  return JSON.stringify([p.file?.storyId??p.name,p.taken??null,p.file?.size??0]);
}
export function restoreTimeline(doc,pool,audio){
  if(! [1,2].includes(doc?.version) || doc.fps!==24 || JSON.stringify(doc.audio)!==JSON.stringify(audio))
    throw Error("Load the same soundtrack and audio segment before restoring this timeline.");
  const byKey=new Map(pool.filter(p=>p.policy!=="exclude").map(p=>[photoKey(p),p]));
  const repeated=doc.version===2&&['repeat','chorus','semantic'].includes(doc.plan?.sequenceMode);
  if(!Array.isArray(doc.photos) || !doc.photos.length || (!repeated&&new Set(doc.photos).size!==doc.photos.length))
    throw Error("Invalid or repeated photo reference.");
  const originals=doc.photos.map(key=>byKey.get(key));
  const photos=repeated?originals.map(photo=>photo?({...photo,sourcePhoto:photo}):undefined):originals;
  if(photos.some(p=>!p) || pool.some(p=>p.policy==="keep" && !originals.includes(p)))
    throw Error("The referenced photos or required selections do not match this library.");
  const plan=doc.plan,n=photos.length;
  if(!plan || !Array.isArray(plan.ends) || plan.ends.length!==n+1 || plan.ends[0]!==0 ||
     !["spans","fromShots","zoomStarts","slots"].every(k=>Array.isArray(plan[k]) && plan[k].length===n))
    throw Error("Invalid timeline dimensions.");
  for(let i=0;i<n;i++){
    const [start,end]=plan.ends.slice(i,i+2),slot=plan.slots[i];
    if(!Number.isSafeInteger(end) || end<=start || end>24*86400 ||
       !Number.isInteger(plan.zoomStarts[i]) || plan.zoomStarts[i]<start || plan.zoomStarts[i]>end ||
       !Number.isInteger(plan.spans[i]) || plan.spans[i]<0 || plan.zoomStarts[i]+plan.spans[i]>end ||
       !Number.isInteger(plan.fromShots[i]) || plan.fromShots[i]<0 || plan.fromShots[i]>i ||
       !slot || slot.start!==start || slot.end!==end || !Number.isInteger(slot.blend) || slot.blend<0 ||
       slot.blend>end-start || !["cut","dissolve","morph"].includes(slot.transition))
      throw Error("Invalid shot at position "+(i+1));
    if(!repeated && i && (photos[i].taken||Infinity)<(photos[i-1].taken||Infinity))throw Error("Photos must be chronological.");
  }
  if(audio && plan.ends.at(-1)>Math.floor((audio.end-audio.start)*24+1e-8))throw Error("Timeline exceeds the soundtrack.");
  return {photos,plan};
}
