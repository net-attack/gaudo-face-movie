// Local photo library. Authentication tokens never enter this database.
let opened,globalEpoch=0;
const epochs=new Map(),pending=new Map();
const databases=()=>opened??=new Promise((resolve,reject)=>{
  const request=indexedDB.open('gaudo-library',1);
  request.onupgradeneeded=()=>{
    const db=request.result;db.createObjectStore('groups',{keyPath:'id'});
    for(const store of ['items','assets'])db.createObjectStore(store,{keyPath:'id'}).createIndex('group','group');
  };
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>{opened=null;reject(request.error);};
});
const result=request=>new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
const complete=transaction=>new Promise((resolve,reject)=>{transaction.oncomplete=resolve;transaction.onabort=transaction.onerror=()=>reject(transaction.error);});
const announce=()=>globalThis.dispatchEvent?.(new CustomEvent('gaudo:cachechange'));
const bytes=value=>value instanceof Blob?value.size:new TextEncoder().encode(JSON.stringify(value)).length;
export const cacheEpoch=group=>globalEpoch+':'+(epochs.get(group)||0);
export function groupKey({source,account,team,person}){return JSON.stringify([source,account,Boolean(team),String(person)]);}
export async function registerGroup(id,label,scope){
  const epoch=cacheEpoch(id);
  try{const db=await databases();if(epoch!==cacheEpoch(id))return;const tx=db.transaction('groups','readwrite'),store=tx.objectStore('groups');const old=await result(store.get(id));store.put({...old,id,label,scope,lastUsed:Date.now()});await complete(tx);announce();}catch{}
}
export async function getCatalog(group){
  try{
    const db=await databases(),tx=db.transaction(['groups','items']);
    const [info,items]=await Promise.all([result(tx.objectStore('groups').get(group)),result(tx.objectStore('items').index('group').getAll(group))]);
    return info?{...info,items:items.sort((a,b)=>Number.isFinite(a.order)&&Number.isFinite(b.order)?a.order-b.order:Number(b.value.time)-Number(a.value.time)||Number(b.value.id)-Number(a.value.id)).map(row=>row.value)}:null;
  }catch{return null;}
}
export async function saveCatalog(group,items,{expected,epoch=cacheEpoch(group)}={}){
  if(epoch!==cacheEpoch(group))return false;
  try{
    const db=await databases();if(epoch!==cacheEpoch(group))return false;
    const tx=db.transaction(['groups','items'],'readwrite'),store=tx.objectStore('items'),groups=tx.objectStore('groups');
    // Replace metadata atomically: a partially refreshed catalog is never presented as complete.
    const keys=await result(store.index('group').getAllKeys(group));for(const key of keys)store.delete(key);
    for(const [order,value] of items.entries())store.put({id:JSON.stringify([group,value.id]),group,value,order,bytes:bytes(value)});
    const info=await result(groups.get(group));groups.put({...info,id:group,expected,complete:true,updatedAt:Date.now(),catalogCount:items.length,catalogBytes:items.reduce((sum,item)=>sum+bytes(item),0)});
    await complete(tx);announce();return true;
  }catch{announce();return false;}
}
export async function markCatalogChecked(group,epoch=cacheEpoch(group)){
  try{
    const db=await databases();if(epoch!==cacheEpoch(group))return;
    const tx=db.transaction('groups','readwrite'),store=tx.objectStore('groups');
    const info=await result(store.get(group));if(info)store.put({...info,updatedAt:Date.now()});
    await complete(tx);
  }catch{}
}
export async function cacheRead(group,kind,key){
  try{const db=await databases();return (await result(db.transaction('assets').objectStore('assets').get(JSON.stringify([group,kind,key]))))?.value;}catch{}
}
export async function cacheWrite(group,kind,key,value,epoch=cacheEpoch(group)){
  if(value===undefined||value===null||epoch!==cacheEpoch(group))return;
  try{
    const db=await databases();if(epoch!==cacheEpoch(group))return;
    const tx=db.transaction(['assets','groups'],'readwrite'),assets=tx.objectStore('assets'),groups=tx.objectStore('groups');
    const id=JSON.stringify([group,kind,key]);
    const [old,info]=await Promise.all([result(assets.get(id)),result(groups.get(group))]);
    if(!info)return;
    const size=bytes(value);assets.put({id,group,kind,value,bytes:size,touched:Date.now()});
    groups.put({...info,assetBytes:Math.max(0,(info.assetBytes||0)+size-(old?.bytes||0)),previewCount:(info.previewCount||0)+(kind==='preview'&&!old?1:0)});
    await complete(tx);announce();
  }catch{globalThis.dispatchEvent?.(new CustomEvent('gaudo:cachewarning',{detail:'The local cache is full or unavailable. You can keep making your film; new cache data will not be saved for now.'}));}
}
export async function cachedValue(group,kind,key,load){
  const id=JSON.stringify([group,kind,key]);if(pending.has(id))return pending.get(id);
  const epoch=cacheEpoch(group),task=(async()=>{
    const saved=await cacheRead(group,kind,key);if(saved!==undefined)return saved;
    const value=await load();await cacheWrite(group,kind,key,value,epoch);return value;
  })();pending.set(id,task);
  try{return await task;}finally{pending.delete(id);}
}
export async function cacheSummary(){
  try{
    const db=await databases(),groups=await result(db.transaction('groups').objectStore('groups').getAll());
    return groups.map(group=>({...group,bytes:(group.catalogBytes||0)+(group.assetBytes||0),photos:group.catalogCount||0,previews:group.previewCount||0}));
  }catch{return [];}
}
export async function clearCache(group){
  const db=await databases();
  if(group)epochs.set(group,(epochs.get(group)||0)+1);else globalEpoch++;
  globalThis.dispatchEvent?.(new CustomEvent('gaudo:cacheclearing',{detail:{group}}));
  const tx=db.transaction(['groups','items','assets'],'readwrite');
  if(!group){for(const name of ['groups','items','assets'])tx.objectStore(name).clear();}
  else{
    tx.objectStore('groups').delete(group);
    for(const name of ['items','assets']){
      const store=tx.objectStore(name),request=store.index('group').openKeyCursor(IDBKeyRange.only(group));
      request.onsuccess=()=>{const cursor=request.result;if(cursor){store.delete(cursor.primaryKey);cursor.continue();}};
    }
  }
  await complete(tx);announce();
}
export async function trimCache(maxBytes=512*1024*1024){
  const groups=(await cacheSummary()).sort((a,b)=>(a.lastUsed||0)-(b.lastUsed||0));
  let total=groups.reduce((sum,group)=>sum+group.bytes,0);
  // Evict old preview/measurement bundles before dropping useful metadata.
  if(total<=maxBytes)return;
  const db=await databases();
  for(const group of groups){
    const tx=db.transaction(['assets','groups'],'readwrite'),store=tx.objectStore('assets');
    let removed=0;
    await new Promise((resolve,reject)=>{
      const request=store.index('group').openCursor(IDBKeyRange.only(group.id));request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{const cursor=request.result;if(cursor){removed+=cursor.value.bytes||0;cursor.delete();cursor.continue();}else resolve();};
    });
    const info=await result(tx.objectStore('groups').get(group.id));
    if(info)tx.objectStore('groups').put({...info,assetBytes:0,previewCount:0});
    await complete(tx);total-=removed;if(total<=maxBytes)break;
  }
  announce();
}

// Remove AI-derived results while preserving the person's catalog, thumbnails and face alignment.
export async function clearAssetKinds(kinds,group){
 const db=await databases(),tx=db.transaction(['groups','assets'],'readwrite'),assets=tx.objectStore('assets'),groups=tx.objectStore('groups'),removed=new Map();
 await new Promise((resolve,reject)=>{const request=assets.openCursor();request.onerror=()=>reject(request.error);request.onsuccess=()=>{const cursor=request.result;if(!cursor){resolve();return;}const row=cursor.value;if((!group||row.group===group)&&kinds.includes(row.kind)){removed.set(row.group,(removed.get(row.group)||0)+(row.bytes||0));cursor.delete();}cursor.continue();};});
 for(const [id,size] of removed){const info=await result(groups.get(id));if(info)groups.put({...info,assetBytes:Math.max(0,(info.assetBytes||0)-size)});}
 await complete(tx);announce();
}
