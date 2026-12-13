import {reportTask,finishTask,showStatus} from './activity.js';
const $=id=>document.getElementById(id);
let started=false,checking=false;
async function check(manual=false){
  if(checking)return;checking=true;$('check-updates').disabled=true;
  if(manual)reportTask('updates','Checking GitHub for updates …',null,null,{priority:30});
  try{
    const response=await fetch('/api/updates',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({force:manual})});
    if(!response.ok)throw Error('Could not check for updates.');
    const result=await response.json();
    $('installed-version').textContent=result.current?'v'+result.current:'Unknown';
    if(result.error)throw Error(result.error);
    $('update-status').textContent=result.available?'Version '+result.latest+' is available.':'You are using the latest available version.';
    let dismissed;try{dismissed=localStorage.getItem('gaudo.dismissedUpdate');}catch{}
    $('update-available').hidden=!result.available||!manual&&dismissed===result.latest;
    $('update-version').textContent=result.latest?'v'+result.latest:'';
    $('update-download').href=result.download_url||result.release_url;
    $('update-download').textContent=result.download_url?'Download update':'View release';
    $('update-notes').href=result.release_url;
    if(manual)showStatus(result.available?'Gaudo '+result.latest+' is available. Use Download update to install it manually.':'Gaudo is up to date.');
  }catch(error){
    $('update-status').textContent=error.message;
    if(manual)showStatus(error.message,{error:true});
  }finally{checking=false;$('check-updates').disabled=false;if(manual)finishTask('updates');}
}
function start(){if(started)return;started=true;if(location.port==='8766')check();}
$('check-updates').onclick=()=>check(true);
$('dismiss-update').onclick=()=>{
  const version=$('update-version').textContent.replace(/^v/,'');
  try{localStorage.setItem('gaudo.dismissedUpdate',version);}catch{}
  $('update-available').hidden=true;
};
document.addEventListener('gaudo:ready',start);
if($('startup').hidden)start();
