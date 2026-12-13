import {drawTimeline} from "./music-engine.mjs";
const $=id=>document.getElementById(id);
let current={photos:[],plan:{ends:[0],slots:[]},audio:null,start:0},zoom=55;
const format=seconds=>Math.floor(seconds/60)+":"+String(Math.floor(seconds%60)).padStart(2,"0");
export function seekTimeline(frame){
  const end=current.plan.ends.at(-1)||0;
  frame=Math.min(Math.max(0,Math.round(frame)),Math.max(0,end-1));
  $("musicSeek").value=frame;
  $("musicSeek").dispatchEvent(new Event("input"));
}
export function updateTimelinePosition(frame,{follow=false}={}){
  const end=current.plan.ends.at(-1)||0;
  const clamped=Math.max(0,Math.min(frame,end));
  $("playhead").style.left=(end?clamped/end*100:0)+"%";
  $("timeline-track-seek").value=Math.min(clamped,Math.max(0,end-1));
  $("timeline-position").textContent=format(clamped/24)+" / "+format(end/24);
  const index=current.plan.ends.findIndex((finish,i)=>i>0&&finish>clamped)-1;
  for(const button of $("photo-track").children){
    const selected=Number(button.dataset.index)===Math.max(0,index);
    if(selected)button.setAttribute("aria-current","true");else button.removeAttribute("aria-current");
  }
  if(follow){
    const scroll=$("timeline-scroll"),x=end?clamped/end*$("timeline-tracks").clientWidth:0;
    if(x>scroll.scrollLeft+scroll.clientWidth-40 || x<scroll.scrollLeft)scroll.scrollLeft=Math.max(0,x-40);
  }
}
export function renderFilmTimeline(photos,plan,audio,start){
  current={photos,plan,audio,start};
  const duration=(plan.ends.at(-1)||0)/24;
  const width=Math.max(520,Math.ceil(duration*zoom));
  $("timeline-tracks").style.width=width+"px";
  $("timeline-empty").hidden=photos.length>0;
  $("timeline-scroll").hidden=!photos.length;
  $("timeline-duration").textContent=photos.length?photos.length+" Photos · "+format(duration):"No photos yet";
  $("audio-track-name").textContent=audio?.file?.name||"No music";
  $("audio-track-help").hidden=Boolean(audio);
  $("musicTimeline").hidden=!audio;
  $("musicTimeline").width=width;
  drawTimeline($("musicTimeline"),audio,plan,start);
  const ruler=$("timeline-ruler");ruler.replaceChildren();
  const interval=duration>120?10:duration>40?5:duration>15?2:1;
  for(let second=0;second<=duration;second+=interval){
    const label=document.createElement("span");label.style.left=(second/duration*100)+"%";label.textContent=format(second);ruler.append(label);
  }
  const track=$("photo-track");track.replaceChildren();
  for(let i=0;i<Math.min(photos.length,plan.ends.length-1);i++){
    const photo=photos[i],begin=plan.ends[i],end=plan.ends[i+1];
    const button=document.createElement("button");button.type="button";button.dataset.index=i;
    button.className="timeline-photo";button.style.width=(end-begin)/24/duration*100+"%";
    button.setAttribute("aria-label",`Photo ${i+1}: ${photo.name}, ${format(begin/24)} to ${format(end/24)}. Preview this moment.`);
    button.title=`${i+1}. ${photo.name}\n${(begin/24).toFixed(2)}–${(end/24).toFixed(2)} s`;
    const canvas=document.createElement("canvas");canvas.width=112;canvas.height=64;
    const ctx=canvas.getContext("2d"),fit=Math.min(112/photo.image.width,64/photo.image.height);
    ctx.fillStyle="#263a2b";ctx.fillRect(0,0,112,64);
    ctx.drawImage(photo.image,(112-photo.image.width*fit)/2,(64-photo.image.height*fit)/2,photo.image.width*fit,photo.image.height*fit);
    const caption=document.createElement("span");caption.textContent=(i+1)+" · "+((end-begin)/24).toLocaleString("en",{maximumFractionDigits:1})+" s";
    button.append(canvas,caption);button.onclick=()=>seekTimeline(begin);track.append(button);
  }
  $("timeline-track-seek").disabled=!photos.length;
  $("timeline-track-seek").max=Math.max(0,plan.ends.at(-1)-1);
  updateTimelinePosition(0);
}
$("timeline-track-seek").addEventListener("input",event=>seekTimeline(Number(event.target.value)));
$("timeline-zoom").addEventListener("input",event=>{zoom=Number(event.target.value);renderFilmTimeline(current.photos,current.plan,current.audio,current.start);updateTimelinePosition(Number($("musicSeek").value));});
$("musicTimeline").addEventListener("click",event=>{
  const rect=event.currentTarget.getBoundingClientRect();seekTimeline((event.clientX-rect.left)/rect.width*current.plan.ends.at(-1));
});
export function resetFilmTimeline(){renderFilmTimeline([],current.plan,null,0);}
