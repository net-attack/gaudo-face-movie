const version="scene-quality-2";
let connection;
function database(){
  connection??=new Promise((resolve,reject)=>{
    const request=indexedDB.open("gaudo-photo-features",1);
    request.onupgradeneeded=()=>request.result.createObjectStore("features");
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  return connection;
}
export async function cachedFeature(key,extract){
  const id=version+":"+key;
  try{
    const db=await database();
    const saved=await new Promise((resolve,reject)=>{
      const request=db.transaction("features").objectStore("features").get(id);
      request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
    });
    if(saved!==undefined)return saved;
  }catch{}
  const feature=await extract();
  if(feature!==undefined)try{
    const db=await database();
    await new Promise((resolve,reject)=>{
      const transaction=db.transaction("features","readwrite");
      transaction.objectStore("features").put(feature,id);
      transaction.oncomplete=resolve;transaction.onerror=()=>reject(transaction.error);
    });
  }catch{}
  return feature;
}
