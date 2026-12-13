import {reportTask,finishTask} from "./activity.js";
const $=id=>document.getElementById(id);
const steps={
  connection:["Connect your photo library","Connect your Synology NAS to Gaudo. Your people library in Synology Photos is where your film begins."],
  photos:["Choose the moments for your film","Choose a person from Synology Photos. Gaudo loads their photos and refines the face alignment on your device."],
  edit:["Make the film your own","Review the preview, adjust the movement and add music if you like. The timeline shows every moment of your film."],
  export:["Save your film","Happy with the preview? Choose the quality and save your face movie as an MP4."]
};
let active="connection",busy=false,ready=false;
export function showStep(step,{focus=true}={}){
  if(!steps[step] || busy)return;
  const changed=active!==step;
  active=step;
  if(changed&&step==='photos')$('workspace-library').open=true;
  else if(changed&&['edit','export'].includes(step))$('workspace-library').open=false;
  $('workspace-inputs').hidden=step==='connection';
  for(const [name] of Object.entries(steps))$("panel-"+name).hidden=name!==step;
  for(const button of document.querySelectorAll("button[data-step]")){
    if(button.dataset.step===step)button.setAttribute("aria-current","step");
    else button.removeAttribute("aria-current");
  }
  document.body.dataset.step=step;
  $("step-caption").textContent="YOUR WORKSPACE · CHANGE ANYTHING AT ANY TIME";
  const mosaic=$('project-mode')?.value==='mosaic';
  const mosaicSteps={connection:steps.connection,photos:['Choose photos for your mosaic','Choose a Synology person and date range. Your source photos are used to rebuild a target portrait.'],edit:['Build your face mosaic','Choose a target portrait and a uniform grid or mixed-size collage.'],export:['Save your face mosaic','Export from NAS originals as HEIC or JPEG within your chosen file-size limit.']};
  [$("step-title").textContent,$("step-description").textContent]=(mosaic?mosaicSteps:steps)[step];
  if(location.hash!=="#"+step)history.replaceState(null,"","#"+step);
  if(focus){$("step-title").focus({preventScroll:true});window.scrollTo({top:0,behavior:"instant"});}
}
for(const button of document.querySelectorAll("button[data-step],[data-go]"))button.addEventListener("click",event=>{
  event.preventDefault();showStep(button.dataset.step||button.dataset.go);
});
window.addEventListener("hashchange",()=>showStep(location.hash.slice(1)));
export function setConnectionState(connection,{advance=false}={}){
  const connected=connection?.connected===true;
  $("connection-session").hidden=!connected;
  $("connection").hidden=connected;
  $("session").hidden=!connected||connection.verified!==true;
  $("nas-connect-prompt").hidden=connected&&connection.verified===true;
  $("connection-dot").classList.toggle("connected",connected);
  $("connection-badge").classList.toggle("connected",connected);
  $("connection-badge").textContent=connected?(connection.verified?"Connected":"Saved"):"Not connected";
  $("connection-indicator").textContent=connected?(connection.verified?"Synology connected":"Connection saved"):"NAS not connected";
  $("nav-connection-state").textContent=connected?"Connection saved":"Set up your photo library";
  document.querySelector('button[data-step="connection"]').classList.toggle("is-complete",connected);
  if(connected){
    $("connected-nas").textContent=connection.source||connection.nas;
    $("connected-account").textContent=connection.account||"Signed in";
    $("connected-space").textContent=connection.team?"Shared space":"Personal space";
    if(advance && active==="connection")showStep("photos");
  }
}
export function updateFilm({count=0,available=0,seconds=0,music=null}={}){
  ready=count>=2;
  const label=count?count+" Photos":"No photos yet";
  for(const id of ["selection-count","preview-count","export-photo-count"])$(id).textContent=label;
  $("nav-photos-state").textContent=count?count+" of "+available+" photos selected":"Find the right moments";
  $("export-duration").textContent=seconds?seconds.toLocaleString("en",{maximumFractionDigits:1})+" seconds":"—";
  $("export-music").textContent=music||"No music";
  $("preview-hint").textContent=ready?"Faces automatically aligned · "+seconds.toLocaleString("en",{maximumFractionDigits:1})+" seconds":"Your preview appears once your photos are ready.";
  $("photo-selection-empty").hidden=available>0;
  $("auto").disabled=available===0||busy;
  $("photos-next-hint").textContent=ready?"Change the person, selection or music above whenever you like.":"Choose a person above. Photos load automatically.";
  for(const element of document.querySelectorAll("[data-needs-film]"))element.disabled=!ready||busy;
  for(const element of document.querySelectorAll("[data-empty-film]"))element.hidden=ready;
  document.querySelector('button[data-step="photos"]').classList.toggle("is-complete",ready);
}
export function setExportBusy(value){
  busy=value;
  $('workspace-inputs').inert=value;
  $('project-mode').disabled=value;
  document.body.classList.toggle("is-exporting",value);
  window.dispatchEvent(new CustomEvent('gaudo:exportbusy',{detail:{busy:value}}));
  for(const button of document.querySelectorAll("button[data-step],[data-go]"))button.disabled=value||button.hasAttribute("data-needs-film")&&!ready;
  $("exportMovie").textContent=value?"Exporting your film …":"Save film";
}
$("service-unavailable").hidden=location.port==="8766";
showStep(steps[location.hash.slice(1)]?location.hash.slice(1):"connection",{focus:false});
updateFilm();

export function finishStartup(){finishTask('startup');document.getElementById('startup').hidden=true;document.querySelector('.app-shell').inert=false;document.dispatchEvent(new Event('gaudo:ready'));}
export function startupStage(label){reportTask('startup',label,null,null,{priority:50});}
document.getElementById('skip-startup').onclick=finishStartup;

document.querySelector('.app-shell').inert=true;

reportTask("startup","Opening your film studio …",null,null,{priority:50});

window.addEventListener("gaudo:projectchange",()=>showStep(active,{focus:false}));
