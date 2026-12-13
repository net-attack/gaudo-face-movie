import {ActivityState} from './activity-state.mjs';
const state=new ActivityState();
const footer=document.getElementById('activity-banner'),label=document.getElementById('phase'),progress=document.getElementById('progress'),percentage=document.getElementById('activity-percentage');
function render(){
  const current=state.current;
  footer.dataset.state=current.error?'error':current.working?'working':'ready';
  label.textContent=current.label;
  progress.hidden=!current.working;
  progress.setAttribute('aria-label',current.label);
  if(current.total){progress.max=current.total;progress.value=current.value??0;percentage.textContent=Math.round((current.value??0)/current.total*100)+'%';}
  else{progress.removeAttribute('value');percentage.textContent='';}
  percentage.hidden=!current.working||!current.total;
}
export function reportTask(key,label,value,total,{priority=50}={}){state.update(key,label,value,total,priority);render();}
export function finishTask(key){state.finish(key);render();}
export function showStatus(label,options){state.announce(label,options);render();}
// Older rendering/import code writes these messages. Keep its diagnostics available while
// routing all user-visible operational messages through the one global activity banner.
for(const id of ['status','nas-status','cache-status','debugStatus']){
  const source=document.getElementById(id);if(!source)continue;
  source.hidden=true;source.removeAttribute('role');
  new MutationObserver(()=>{
    const text=source.textContent.trim();if(!text)return;
    if(id==='nas-status'&&state.tasks.has('connection'))reportTask('connection',text,null,null,{priority:40});
    else if(state.notice.label!==text||!state.notice.error)showStatus(text);
  }).observe(source,{childList:true,characterData:true,subtree:true});
}
render();
