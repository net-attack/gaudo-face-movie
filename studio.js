import {describe,highlights,styles} from "./highlights.mjs";
import {schedule,drawTimeline} from "./music-engine.mjs";
const $=id=>document.getElementById(id);
export let song=null;
export const player=new Audio();
export function bounds(){
  if(!song)return [0,0];
  const start=Math.max(0,Number($("songStart").value)), end=Math.min(song.duration,$("songEnd").value===""?song.duration:Number($("songEnd").value));
  if(!(end>start)) throw Error("Das Musikende muss nach dem Start liegen.");
  return [start,end];
}
function sample(rows,count){
  if(count>=rows.length)return rows.slice();
  return Array.from({length:count},(_,i)=>rows[Math.round(i*(rows.length-1)/(count-1))]);
}
function dated(rows){
  const from=$("fromDate").value,to=$("toDate").value;
  if(from && to && from>to)throw Error("Das Enddatum muss am oder nach dem Startdatum liegen.");
  const min=from?new Date(from+"T00:00:00").getTime():-Infinity;
  let max=to?new Date(to+"T23:59:59.999").getTime():Infinity;
  if($("mode").value==="recent")max=Math.min(max,new Date().setHours(23,59,59,999));
  return rows.filter(r=>r.taken?r.taken>=min && r.taken<=max:!from&&!to).sort((a,b)=>(a.taken||0)-(b.taken||0));
}
function limit(){
  const n=Number($("photo-count").value);
  if(!Number.isSafeInteger(n)||n<2)throw Error("Gib eine ganze Zahl ab 2 ein.");
  return n;
}
export function candidates(rows){
  rows=dated(rows);
  const mode=$("mode").value;
  if(mode==="manual" || mode==="auto")return rows;
  const n=limit();
  if(mode==="recent")return rows.slice(-n);
  return sample(rows,Math.min(rows.length,n*($("diverse").checked?4:1)));
}
function signature(p){
  if(p.signature)return p.signature;
  const c=document.createElement("canvas");c.width=12;c.height=9;
  const ctx=c.getContext("2d");ctx.drawImage(p.image,0,0,12,9);
  return p.signature=ctx.getImageData(0,0,12,9).data;
}
function difference(a,b){
  const x=signature(a),y=signature(b);
  let sum=0;for(let i=0;i<x.length;i+=4)for(let k=0;k<3;k++)sum+=Math.abs(x[i+k]-y[i+k]);
  const pose=p=>Math.atan2(p.points[1][1]-p.points[0][1],p.points[1][0]-p.points[0][0]);
  return sum/(108*3*255)+Math.min(.25,Math.abs(pose(a)-pose(b))*.3);
}
export function autoPick(rows,styleName=$("cutStyle").value,reserve=1){
  const style=styles[styleName];
  const [start,end]=bounds();
  const duration=$("filmSeconds").valueAsNumber;
  const seconds=Math.min(song?end-start:style.seconds,duration>0?duration:Infinity);
  const min=Math.max(1/24,$("minShot").valueAsNumber||.5);
  const max=Math.max(min,$("maxShot").valueAsNumber||2);
  const target=$("storyCount").valueAsNumber>0?Math.floor($("storyCount").valueAsNumber):Math.max(1,Math.ceil(seconds/Math.max(min,Math.min(max,style.pace))));
  for(const row of rows)row.feature??=describe(row.image);
  return highlights(rows,Math.min(rows.length,target*reserve),style,{
    seed:$("storySeed").valueAsNumber,coverage:$("storyCoverage").valueAsNumber,
    diversity:$("storyDiversity").valueAsNumber,burstThreshold:1-$("storyBurst").valueAsNumber,
    allowSimilar:$("similarPolicy").value==="allow",
    energy:song?position=>song.envelope[Math.min(song.envelope.length-1,Math.floor((start+seconds*position)*10))]?.[1]??.5:null
  });
}
export function suggested(pool){
  const eligible=dated(pool).filter(p=>p.policy!=="exclude");
  const set=new Set(pickEligible(eligible));
  return eligible.filter(p=>p.policy==="keep" || set.has(p));
}
function pickEligible(pool){
  const rows=dated(pool), mode=$("mode").value;
  if(mode==="auto")return autoPick(rows);
  let count=mode==="manual"?rows.length:Math.min(limit(),rows.length);

  if(mode==="recent")return rows.slice(-count);
  if(mode==="manual" || count<2)return rows;
  const span=rows.at(-1).taken-rows[0].taken;
  const result=[];
  let prev=-1;
  for(let i=0;i<count;i++){
    let best=prev+1,score=-Infinity;
    for(let j=prev+1;j<=rows.length-count+i;j++){
      const position=span>0?(rows[j].taken-rows[0].taken)/span:j/(rows.length-1);
      const diversity=$("diverse").checked && result.length?difference(rows[j],result.at(-1)):0;
      const value=-Math.abs(position-i/(count-1))+diversity/count;
      if(value>score){score=value;best=j;}
    }
    prev=best;result.push(rows[best]);
  }
  return result;
}
export let plan={ends:[0],spans:[]};
let manualFrames=[];
export function timeline(photos,restored){
  const n=photos.length;
  const [start,end]=bounds();
  const number=(id,fallback)=>$(id).valueAsNumber>=0?$(id).valueAsNumber:fallback;
  plan=restored??schedule(n,song,{
    shots:photos,shortage:$("shortage").value,style:$("storyTransition").value,start,end,min:number("minShot",.5),max:number("maxShot",2),
    duration:!song && $("mode").value==="auto" ? Math.min(number("filmSeconds",Infinity),styles[$("cutStyle").value].seconds,n*number("maxShot",2)) : number("filmSeconds",0),transition:!$("cameraZoom").checked?0:number("zoomSeconds",null),
    mode:$("syncMode").value,intensity:number("intensity",1),
    accent:number("accent",1),structure:number("structure",1),speed:$("adaptiveSpeed").checked,
    markers:manualFrames});
  $("scheduleWarning").textContent=plan.warning;
  $("scheduleWarning").hidden=!plan.warning;
  drawTimeline($("musicTimeline"),song,plan,start);
  $("musicSeek").max=Math.max(0,plan.ends.at(-1)-1);
  $("musicSeek").value=0;
  $("playhead").style.left="0%";
  $("audition").disabled=n<2 || plan.ends.length<2;
  $("musicTimeline").title=(song?.sections??[]).filter(([t])=>t>=start && t<start+plan.ends.at(-1)/24)
    .map(([t,label])=>t.toFixed(1)+" s · "+label).join("\n");
  $("markerEditor").hidden=$("syncMode").value!=="manual" || n<2;
  $("markerIndex").max=Math.max(1,n-1);
  function showMarker(){
    const i=Math.max(1,Math.min(n-1,Number($("markerIndex").value)||1));
    $("markerIndex").value=i;
    $("markerFrame").value=plan.ends[i]??0;
  }
  $("markerIndex").onchange=showMarker;
  showMarker();
  return plan.ends.map(frame=>frame/24);
}
export function editMarker(){
  manualFrames=plan.ends.slice(1,-1);
  manualFrames[Number($("markerIndex").value)-1]=$("markerFrame").valueAsNumber||0;
}
export function resetMarkers(){manualFrames=[];}
export function editor(pool,chosen,update){
  const list=$("shots");list.replaceChildren();
  for(let i=0;i<pool.length;i++){
    const p=pool[i],card=document.createElement("article"),check=document.createElement("input"),label=document.createElement("label");
    check.type="checkbox";check.checked=chosen.includes(p);
    label.append(check," Im Film");const c=document.createElement("canvas");c.width=130;c.height=72;
    const fit=Math.min(130/p.image.width,72/p.image.height);
    c.getContext("2d").drawImage(p.image,(130-p.image.width*fit)/2,(72-p.image.height*fit)/2,p.image.width*fit,p.image.height*fit);
    const name=document.createElement("small");name.textContent=p.name;name.title=p.name;
    card.append(c,label,name,document.createTextNode(p.taken?new Date(p.taken).toLocaleDateString("de"):"Datum unbekannt"));
    check.onchange=()=>{
      p.policy=check.checked?"keep":"exclude";
      update(pool,pool.filter(q=>q===p?check.checked:chosen.includes(q)));
    };
    const policy=document.createElement("select");
    policy.setAttribute("aria-label","Selection policy for "+p.name);
    for(const [key,text] of [["auto","Automatic"],["keep","Required"],["exclude","Excluded"]])policy.add(new Option(text,key));
    policy.value=p.policy||"auto";
    policy.onchange=()=>{p.policy=policy.value;update(pool,suggested(pool));};
    card.append(policy);
    if(p.story){const info=document.createElement("small");info.textContent=p.story.reason;info.title=info.textContent;card.append(info);}
    list.append(card);
  }
}
export function musicUI(change,log){
  let generation=0;
  function clear(){resetMarkers();$("musicTools").hidden=true;generation++;player.pause();if(player.src)URL.revokeObjectURL(player.src);player.removeAttribute("src");song=null;}
  $("music").onchange=async()=>{
    const file=$("music").files[0];clear();const run=generation;
    if(!file){change();return;}
    $("songInfo").textContent="Tempo und Taktschläge werden ermittelt …";
    try{
      const response=await fetch("/api/export/beats",{method:"POST",body:file});
      if(!response.ok)throw Error(await response.text());
      const metadata=await response.json();if(run!==generation)return;
      song={...metadata,file};$("musicTools").hidden=false;player.src=URL.createObjectURL(file);$("songStart").value=0;$("songEnd").value="";
      $("songInfo").textContent=file.name+" · "+metadata.backend+" · "+metadata.duration.toFixed(1)+" s · "+(metadata.beats.length?Math.round(metadata.bpm)+" BPM · "+metadata.beats.length+" Beats":"Gleichmäßige Schnitte · kein stabiler Takt erkannt");
      change();
    }catch(error){if(run===generation){$("songInfo").textContent=error.message;log(error.message);change();}}
  };
  $("silent").onclick=()=>{clear();$("music").value="";$("songInfo").textContent="Keine Musik ausgewählt";change();};
  for(const id of ["songStart","songEnd"])$(id).onchange=change;
}
