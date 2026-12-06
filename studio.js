const $=id=>document.getElementById(id);
export let song=null;
export const player=new Audio();
export function bounds(){
  if(!song)return [0,0];
  const start=Math.max(0,Number($("songStart").value)), end=Math.min(song.duration,$("songEnd").value===""?song.duration:Number($("songEnd").value));
  if(!(end>start)) throw Error("Audio end must come after audio start.");
  return [start,end];
}
function sample(rows,count){
  if(count>=rows.length)return rows.slice();
  return Array.from({length:count},(_,i)=>rows[Math.round(i*(rows.length-1)/(count-1))]);
}
function dated(rows){
  const from=$("fromDate").value,to=$("toDate").value;
  if(from && to && from>to)throw Error("The end date must be on or after the start date.");
  const min=from?new Date(from+"T00:00:00").getTime():-Infinity;
  let max=to?new Date(to+"T23:59:59.999").getTime():Infinity;
  if($("mode").value==="recent")max=Math.min(max,new Date().setHours(23,59,59,999));
  return rows.filter(r=>r.taken?r.taken>=min && r.taken<=max:!from&&!to).sort((a,b)=>(a.taken||0)-(b.taken||0));
}
function limit(){
  const n=Number($("photo-count").value);
  if(!Number.isSafeInteger(n)||n<2)throw Error("Enter a whole number of at least two photos.");
  return n;
}
export function candidates(rows){
  rows=dated(rows);
  const mode=$("mode").value;
  if(mode==="manual")return rows;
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
export function suggested(pool){
  const rows=dated(pool), mode=$("mode").value;
  let count=mode==="manual"?rows.length:Math.min(limit(),rows.length);
  if(song && mode!=="manual"){const [a,b]=bounds();count=Math.min(count,Math.max(2,Math.round((b-a)/2.5)));}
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
export function timeline(n){
  const [a,b]=bounds();
  const requested=$("filmSeconds").valueAsNumber;
  const seconds=Number.isFinite(requested) && requested>0?requested:(song?b-a:2*n);
  // Allocate at least one video frame per selected photo.
  const frames=Math.max(n,Math.round(seconds*24)),duration=frames/24;
  const beats=song?song.beats.filter(x=>x>a && x<b).map(x=>x-a):[];
  const times=[0];
  for(let i=1;i<n;i++){
    const ideal=duration*i/n, radius=.45*duration/n;
    const valid=beats.filter(x=>Math.abs(x-ideal)<radius);
    const cut=valid.length?valid.reduce((x,y)=>Math.abs(x-ideal)<Math.abs(y-ideal)?x:y):ideal;
    const frame=Math.max(Math.round(times.at(-1)*24)+1,Math.min(frames-(n-i),Math.round(cut*24)));
    times.push(frame/24);
  }
  times.push(duration);return times;
}
export function editor(pool,chosen,update){
  const list=$("shots");list.replaceChildren();
  for(let i=0;i<pool.length;i++){
    const p=pool[i],card=document.createElement("article"),check=document.createElement("input"),label=document.createElement("label");
    check.type="checkbox";check.checked=chosen.includes(p);
    label.append(check," In film");const c=document.createElement("canvas");c.width=130;c.height=72;
    const fit=Math.min(130/p.image.width,72/p.image.height);
    c.getContext("2d").drawImage(p.image,(130-p.image.width*fit)/2,(72-p.image.height*fit)/2,p.image.width*fit,p.image.height*fit);
    const name=document.createElement("small");name.textContent=p.name;name.title=p.name;
    card.append(c,label,name,document.createTextNode(p.taken?new Date(p.taken).toLocaleDateString("en"):"Unknown date"));
    check.onchange=()=>update(pool,pool.filter(q=>q===p?check.checked:chosen.includes(q)));
    for(const [text,delta] of [["←",-1],["→",1]]){
      const btn=document.createElement("button");btn.textContent=text;btn.title="Move photo";btn.disabled=!pool[i+delta];btn.onclick=()=>{
        const order=pool.slice();[order[i],order[i+delta]]=[order[i+delta],order[i]];update(order,order.filter(q=>chosen.includes(q)));
      };card.append(btn);
    }
    list.append(card);
  }
}
export function musicUI(change,log){
  let generation=0;
  function clear(){generation++;player.pause();if(player.src)URL.revokeObjectURL(player.src);player.removeAttribute("src");song=null;}
  $("music").onchange=async()=>{
    const file=$("music").files[0];clear();const run=generation;
    if(!file){change();return;}
    $("songInfo").textContent="Finding tempo and beat positions …";
    try{
      const response=await fetch("/api/export/beats",{method:"POST",body:file});
      if(!response.ok)throw Error(await response.text());
      const metadata=await response.json();if(run!==generation)return;
      song={...metadata,file};player.src=URL.createObjectURL(file);$("songStart").value=0;$("songEnd").value="";
      $("songInfo").textContent=file.name+" · "+metadata.duration.toFixed(1)+" s · "+(metadata.beats.length?Math.round(metadata.bpm)+" BPM · "+metadata.beats.length+" Beats":"Evenly spaced cuts · no stable beat found");
      change();
    }catch(error){if(run===generation){$("songInfo").textContent=error.message;log(error.message);change();}}
  };
  $("silent").onclick=()=>{clear();$("music").value="";$("songInfo").textContent="No soundtrack";change();};
  for(const id of ["songStart","songEnd"])$(id).onchange=change;
}
