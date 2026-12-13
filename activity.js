import {notify} from "./notifications.js";
import {ActivityState} from './activity-state.mjs';
const state=new ActivityState();
const footer=document.getElementById('activity-banner'),label=document.getElementById('phase'),progress=document.getElementById('progress'),percentage=document.getElementById('activity-percentage');
function render(){
  const current=state.current,active=state.active;
  const count=document.getElementById('activity-count');count.hidden=active.length<2;count.textContent=active.length+' active tasks';
  footer.dataset.state=current.error?'error':current.working?'working':'ready';
  label.textContent=current.label;
  progress.hidden=!current.working;
  progress.setAttribute('aria-label',current.label);
  if(current.total){progress.max=current.total;progress.value=current.value??0;percentage.textContent=Math.round((current.value??0)/current.total*100)+'%';}
  else{progress.removeAttribute('value');percentage.textContent='';}
  percentage.hidden=!current.working||!current.total;
  const alert=document.getElementById('activity-error');alert.hidden=!state.notice.error||!active.length;alert.textContent=state.notice.error?state.notice.label:'';
  const stack=document.getElementById('activity-stack'),keep=new Set(active.slice(1).map(task=>task.key));
  for(const row of [...stack.children])if(!keep.has(row.dataset.task))row.remove();
  for(const task of active.slice(1)){
    let row=[...stack.children].find(element=>element.dataset.task===task.key);
    if(!row){row=document.createElement('div');row.className='activity-task';row.dataset.task=task.key;row.setAttribute('role','listitem');const caption=document.createElement('div');caption.className='activity-caption';const text=document.createElement('span'),value=document.createElement('span'),bar=document.createElement('progress');caption.append(text,value);row.append(caption,bar);stack.append(row);}
    const [caption,bar]=row.children;caption.children[0].textContent=task.label;caption.children[1].textContent=task.total?Math.round((task.value||0)/task.total*100)+'%':'';
    bar.setAttribute('aria-label',task.label);if(task.total){bar.max=task.total;bar.value=task.value??0;}else bar.removeAttribute('value');
    stack.append(row);
  }

}
export function reportTask(key,label,value,total,{priority=50}={}){state.update(key,label,value,total,priority);render();}
export function finishTask(key){state.finish(key);render();}
export function showStatus(label,options={}){state.announce(label,options);render();if(!options.silent)notify(label,options);}
// Older rendering/import code writes these messages. Keep its diagnostics available while
// routing all user-visible operational messages through the one global activity banner.
for(const id of ['status','nas-status','cache-status','debugStatus']){
  const source=document.getElementById(id);if(!source)continue;
  source.hidden=true;source.removeAttribute('role');
  new MutationObserver(()=>{
    const text=source.textContent.trim();if(!text)return;
    if(id==='nas-status'&&state.tasks.has('connection'))reportTask('connection',text,null,null,{priority:40});
    else if(state.notice.label!==text||!state.notice.error)showStatus(text,{silent:true});
  }).observe(source,{childList:true,characterData:true,subtree:true});
}
render();

new ResizeObserver(()=>{document.body.style.paddingBottom=(Math.ceil(footer.getBoundingClientRect().height)+24)+'px';}).observe(footer);
