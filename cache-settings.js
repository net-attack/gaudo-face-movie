import {cacheSummary,clearCache,trimCache} from './library-cache.mjs';
const $=id=>document.getElementById(id);
const size=bytes=>bytes<1024*1024?Math.round(bytes/1024)+' KB':(bytes/1024/1024).toLocaleString('en',{maximumFractionDigits:1})+' MB';
let timer,refreshing=false;
export async function refreshCacheSettings(){
  if(refreshing)return;refreshing=true;
  try{
    const groups=await cacheSummary(),total=groups.reduce((sum,group)=>sum+group.bytes,0);
    $('cache-total').textContent=size(total);$('cache-empty').hidden=groups.length>0;
    $('cache-clear-all').disabled=!groups.length;
    const list=$('cache-people');list.replaceChildren();
    for(const group of groups.sort((a,b)=>(b.lastUsed||0)-(a.lastUsed||0))){
      const row=document.createElement('li'),text=document.createElement('div'),name=document.createElement('strong'),info=document.createElement('small'),button=document.createElement('button');
      name.textContent=group.label||'Person';info.textContent=`${group.photos} catalog entries · ${group.previews} previews · ${size(group.bytes)}`;
      text.append(name,info);
      if(group.scope?.source){const scope=document.createElement('small');scope.textContent=[group.scope.account,group.scope.source,group.scope.team?'Shared':'Personal'].filter(Boolean).join(' · ');text.append(scope);}
      button.type='button';button.className='quiet';button.textContent='Clear cache';button.setAttribute('aria-label','Clear cache for '+name.textContent);
      button.onclick=async()=>{button.disabled=true;try{await clearCache(group.id);$('cache-status').textContent='Cache cleared for '+name.textContent+'. Your NAS originals are unchanged.';}catch{$('cache-status').textContent='The cache could not be cleared. Please try again.';button.disabled=false;}};
      row.append(text,button);list.append(row);
    }
  }finally{refreshing=false;}
}
$('cache-clear-all').onclick=async()=>{try{await clearCache();$('cache-status').textContent='Local library cache cleared. Your NAS originals are unchanged.';}catch{$('cache-status').textContent='The cache could not be cleared.';}};
$('cache-limit').onchange=async()=>{
  const limit=Number($('cache-limit').value);try{localStorage.setItem('gaudo.cacheLimit',String(limit));}catch{}
  await trimCache(limit*1024*1024);refreshCacheSettings();
};
try{const saved=localStorage.getItem('gaudo.cacheLimit');if([...$('cache-limit').options].some(o=>o.value===saved))$('cache-limit').value=saved;}catch{}
window.addEventListener('gaudo:cachechange',()=>{clearTimeout(timer);timer=setTimeout(refreshCacheSettings,350);});
window.addEventListener('gaudo:cachewarning',event=>{$('cache-status').textContent=event.detail;});
refreshCacheSettings();
