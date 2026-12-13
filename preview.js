const monitor=document.getElementById('preview-monitor'),toggle=document.getElementById('fullscreen-preview'),play=document.getElementById('play'),fullPlay=document.getElementById('fullscreen-play');
const expanded=()=>document.fullscreenElement===monitor||monitor.classList.contains('is-expanded');
function sync(){
  const active=expanded();
  toggle.disabled=document.getElementById('project-mode').value==='mosaic'?document.getElementById('mosaic-preview').dataset.ready!=='true':document.getElementById('empty').hidden===false;
  toggle.setAttribute('aria-label',active?'Exit fullscreen preview':'View preview fullscreen');
  toggle.title=active?'Exit fullscreen preview':'View preview fullscreen';
  toggle.setAttribute('aria-pressed',String(active));
  toggle.querySelector('use').setAttribute('href',active?'#i-contract':'#i-expand');
  fullPlay.disabled=play.disabled;fullPlay.textContent=play.textContent.trim();
}
async function close(){
  if(document.fullscreenElement===monitor)await document.exitFullscreen();
  monitor.classList.remove('is-expanded');document.body.classList.remove('preview-expanded');sync();
}
toggle.onclick=async()=>{
  if(expanded()){await close();return;}
  try{if(!monitor.requestFullscreen)throw Error('Fullscreen API unavailable');await monitor.requestFullscreen();}
  catch{monitor.classList.add('is-expanded');document.body.classList.add('preview-expanded');}
  sync();
};
fullPlay.onclick=()=>play.click();
document.addEventListener('fullscreenchange',sync);
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&monitor.classList.contains('is-expanded'))close();});
new MutationObserver(sync).observe(play,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['disabled']});
new MutationObserver(sync).observe(document.getElementById('empty'),{attributes:true,attributeFilter:['hidden']});
sync();

new MutationObserver(sync).observe(document.getElementById('mosaic-preview'),{attributes:true,attributeFilter:['data-ready']});
window.addEventListener('gaudo:projectchange',sync);
