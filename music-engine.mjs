/** @typedef {{ends:number[], spans:number[], zoomStarts:number[], fromShots:number[], warning:string}} TransitionPlan */
const fps=24;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

/** Optimize the complete path on a bounded lattice of integer video frames.
 * @returns {TransitionPlan} Ends include the first frame and exclusive film end.
 */
export function schedule(n,audio,c){
  if(!n)return {ends:[0],spans:[],zoomStarts:[],fromShots:[],warning:audio?"Noch keine Fotos ausgewählt.":""};
  let min=Math.max(1,Math.ceil(c.min*fps)), max=Math.max(min,Math.floor(c.max*fps));
  const available=audio?c.end-c.start:Infinity;
  const availableFrames=audio?Math.max(0,Math.floor(available*fps+1e-8)):Infinity;
  let fit="";
  if(audio){
    const least=Math.ceil(availableFrames/max),most=Math.floor(availableFrames/min);
    fit=n<least ? "Zu wenige Fotos für den ganzen Musikausschnitt: "+(least-n)+" weitere nötig." :
      n>most ? "Zu viele Fotos für die Mindestdauer: "+(n-most)+" über dem Richtwert." :
      "Fotoanzahl passt zum Musikausschnitt.";
    if(n>availableFrames){
      fit+=" Nur die ersten "+availableFrames+" Fotos passen mit je einem Frame.";
      n=availableFrames;
    }
    if(!n)return {ends:[0],spans:[],zoomStarts:[],fromShots:[],warning:fit};
  }
  const rhythmic=audio && c.mode!=="off" && audio.beats.length>1;
  const adaptive=rhythmic && c.mode==="cinematic";
  const capacity=n*max/fps;
  let target=c.duration || (available<=capacity ? available : n*(rhythmic?(min*.25+max*.75):max)/fps);
  if(audio && !c.duration && available>capacity){
    if(c.shortage==="hold")target=available;
    else if(c.shots){
      const boundaries=[...audio.sections.map(x=>x[0]),...audio.downbeats];
      const nearby=boundaries.map(t=>t-c.start).filter(t=>t>=.8*target && t<=target);
      if(nearby.length)target=Math.max(...nearby);
    }
  }
  const total=Math.min(availableFrames,Math.max(n,Math.round(target*fps)));
  let warning=c.max<c.min?"Maximum raised to minimum.":"";
  if(total<min*n || total>max*n){
    warning="Bilddauer an die verfügbare Filmlänge angepasst.";
    min=Math.min(min,Math.floor(total/n));max=Math.max(max,Math.ceil(total/n));
  }
  const rewards=new Map();
  function event(time,weight){
    const f=Math.round((time-c.start)*fps);
    if(f<0 || f>total)return;
    for(let d=-2;d<=2;d++)if(f+d>=0 && f+d<=total)
      rewards.set(f+d,Math.max(rewards.get(f+d)||0,weight/(1+Math.abs(d))));
  }
  if(audio && !["off","manual"].includes(c.mode)){
    for(const t of audio.beats)event(t,c.mode==="downbeat"?2:5);
    if(c.mode!=="beat")for(const t of audio.downbeats)event(t,7);
    if(c.mode==="cinematic"){
      for(const [t,strength] of audio.onsets)event(t,strength*c.accent*2);
      for(const [t] of audio.sections)event(t,c.structure*3);
    }
  }
  const mean=total/n;
  function motion(end,length){
    const energy=audio?.envelope[Math.floor((c.start+end/fps)*10)]?.[1]??.5;
    const span=Math.min(length,Math.round((c.transition??Math.min(1,length/fps/2))*fps*
      (adaptive && c.speed?1.3-.6*energy:1)));
    return {energy,span};
  }
  let previous=new Map([[0,0]]);
  const parents=[];
  for(let i=1;i<=n;i++){
    const ideal=Math.round(i*mean);
    const low=Math.max(i*min,total-(n-i)*max,ideal-48);
    const high=Math.min(i*max,total-(n-i)*min,ideal+48);
    const scores=new Map(),links=new Map();
    for(let end=low;end<=high;end++){
      if(i===n && end!==total)continue;
      for(const [start,score] of previous){
        const length=end-start;
        if(length<min || length>max)continue;
        const {energy}=motion(end,length);
        const burst=c.shots?.[i-1]?.story?.activity;
        const desired=burst && (adaptive || !audio)?Math.max(min,Math.min(max,8)):
          mean*(rhythmic?1+(.5-energy)*.7*c.intensity:1);
        let value=score-((length-desired)/mean)**2;
        if(c.shots && !burst && length<12)value-=4*(12-length)/12;
        if(i<n)value+=c.intensity*(rewards.get(end)||0);
        if(value>(scores.get(end)??-Infinity)){scores.set(end,value);links.set(end,start);}
      }
    }
    previous=scores;parents.push(links);
  }
  const ends=[total];
  for(let i=n-1;i>=0;i--)ends.unshift(parents[i].get(ends[0]));
  if(c.mode==="manual")for(let i=1;i<n;i++){
    const wanted=c.markers?.[i-1]??ends[i];
    ends[i]=clamp(Math.round(wanted),Math.max(ends[i-1]+min,total-(n-i)*max),
      Math.min(ends[i-1]+max,total-(n-i)*min));
  }
  const beats=(audio?.beats??[]).map(t=>Math.round((t-c.start)*fps));
  const zoomStarts=[],spans=[],fromShots=[];
  let beat=0,framing=0;
  for(let i=0;i<n;i++){
    const start=ends[i],end=ends[i+1];
    while(beat<beats.length && beats[beat]<=start+2)beat++;
    const timed=beats.length>1 && c.mode!=="off";
    const cue=timed ? beats[beat]??end : start+Math.max(1,Math.round((end-start)/3));
    const deadline=timed?Math.min(end-1,beats[beat+1]??end-1):end-1;
    const span=i?Math.min(motion(cue,end-start).span,deadline-cue):0;
    fromShots.push(framing);
    zoomStarts.push(Math.min(end,cue));
    spans.push(span>=2?span:0);
    if(span>=2)framing=i;
  }
  const slots=ends.slice(1).map((end,i)=>{
    const start=ends[i],time=c.start+start/fps,shot=c.shots?.[i],previous=c.shots?.[i-1];
    const energy=audio?.envelope[Math.floor(time*10)]?.[1]??0;
    const burst=Boolean(shot?.story?.activity);
    const blend=i && !burst && c.style && c.style!=="cut" && energy<.8 ?
      Math.max(0,Math.min(12,Math.floor((end-start)/3),zoomStarts[i]-start)):0;
    const reliable=shot?.morphSafe && previous?.morphSafe && shot?.points?.length===4 && previous?.points?.length===4;
    return {start,end,energy,event:shot?.story?.event??null,burst,blend,
      transition:blend?(c.style==="morph" && reliable?"morph":"dissolve"):"cut",
      section:audio?.sections.findLast(([t])=>t<=time)?.[1]??null,
      cutPriority:rewards.get(start)??0,match:1-Math.abs(energy-(burst?1:.35))};
  });
  return {ends,spans,zoomStarts,fromShots,slots,warning:[fit,warning].filter(Boolean).join(" ")};
}

export function drawTimeline(canvas,audio,plan,start){
  const ctx=canvas.getContext("2d"),w=canvas.width,h=canvas.height;
  ctx.clearRect(0,0,w,h);
  const duration=plan.ends.at(-1)/fps;
  if(!duration || !audio)return;
  for(let x=0;x<w;x++){
    const row=audio.envelope[Math.floor(10*(start+x/w*duration))];
    if(!row)continue;
    ctx.fillStyle="#748982";ctx.fillRect(x,h*.48*(1-row[0]),1,Math.max(1,h*.96*row[0]));
    ctx.fillStyle="#dafa93";ctx.fillRect(x,(1-row[1])*(h-5),1,3);
  }
  for(const [times,color,height] of [[audio.beats,"#adc3cd",8],[audio.downbeats,"#64caff",18],
    [plan.zoomStarts.filter((_,i)=>plan.spans[i]>0).map(f=>start+f/fps),"#e982da",h*.8],
    [audio.sections.map(x=>x[0]),"#ff9b62",h],[plan.ends.slice(1,-1).map(f=>start+f/fps),"#fff",h*.5]]){
    ctx.fillStyle=color;
    for(const t of times)ctx.fillRect((t-start)/duration*w,0,2,height);
  }
}
