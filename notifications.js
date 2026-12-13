// Short, dismissible notifications live in the active top layer (dialog/fullscreen included).
let host;
const recent=new Map();
function place(){
 if(!host){host=document.createElement('div');host.className='notifications';host.id='gaudo-notifications';}
 const owner=[...document.querySelectorAll('dialog[open]')].at(-1)||document.fullscreenElement||document.body;
 if(host.parentElement!==owner)owner.append(host);return host;
}
export function notify(message,{error=false}={}){
 if(!message?.trim())return;
 const key=String(error)+message,now=Date.now();if(now-(recent.get(key)||0)<1500)return;recent.set(key,now);
 if(recent.size>100)for(const [id,time] of recent)if(now-time>10000)recent.delete(id);
 const root=place(),card=document.createElement('div'),text=document.createElement('span'),close=document.createElement('button');card.className='notification'+(error?' is-error':'');card.setAttribute('role',error?'alert':'status');text.textContent=message;
 close.type='button';close.textContent='×';close.setAttribute('aria-label','Dismiss notification');close.onclick=()=>card.remove();card.append(text,close);root.append(card);
 while(root.children.length>3)root.firstElementChild.remove();setTimeout(()=>card.remove(),error?10000:5000);
}
document.addEventListener('close',()=>{if(host)place();},true);document.addEventListener('fullscreenchange',()=>{if(host)place();});
