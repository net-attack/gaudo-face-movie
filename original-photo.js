import {isRawPhoto} from "./photo-formats.mjs";
// Original NAS pixels only. Browser-incompatible originals are decoded by the local imaging helper.
const cached=new Map();let total=0;
export async function originalBitmap(file,signal){
 if(isRawPhoto(file))throw Error('Camera RAW originals are not used. Choose a rendered photo instead.');
 const key=file.storyId||file;
 let blob=cached.get(key);
 if(blob){cached.delete(key);cached.set(key,blob);}
 if(!blob){
  const load=file.loadOriginal||file.exportSources?.(2400,2400)?.[0];
  blob=load?await load(signal):file;
  if(!blob)throw Error('The NAS original is unavailable.');
  if(blob.size<=128*1024*1024){cached.set(key,blob);total+=blob.size;while(total>128*1024*1024){const first=cached.keys().next().value;total-=cached.get(first).size;cached.delete(first);}}
 }
 signal?.throwIfAborted();
 try{return await createImageBitmap(blob);}
 catch{
  const response=await fetch('/api/imaging/decode',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:blob,signal});
  if(!response.ok)throw Error(await response.text());
  return createImageBitmap(await response.blob());
 }
}
window.addEventListener('gaudo:cacheclearing',event=>{
 for(const [key,blob] of cached){let group;try{group=JSON.parse(key)[0];}catch{}if(!event.detail.group||group===event.detail.group){total-=blob.size;cached.delete(key);}}
});
