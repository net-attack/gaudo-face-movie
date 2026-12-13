/** @typedef {{ends:number[], spans:number[], zoomStarts:number[], fromShots:number[], warning:string}} TransitionPlan */
const fps=24;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

// Estimate a useful shot cadence from actual beat spacing, not a fixed half-second floor.
export function musicPacing(audio,c={}){
 if(!audio||['off','manual'].includes(c.mode)||!Array.isArray(audio.beats))return null;
 const start=c.start??0,end=c.end??audio.duration??Infinity;
 const beats=audio.beats.filter(t=>Number.isFinite(t)&&t>=start&&t<=end);
 const intervals=beats.slice(1).map((t,i)=>t-beats[i]).filter(t=>t>=.18&&t<=2).sort((a,b)=>a-b);
 if(intervals.length<2)return null;
 const beat=intervals[intervals.length>>1],deviation=intervals.map(t=>Math.abs(t-beat)).sort((a,b)=>a-b)[intervals.length>>1]/beat;
 const envelope=(audio.envelope||[]).slice(Math.floor(start*10),Number.isFinite(end)?Math.ceil(end*10):undefined);
 const energy=envelope.length?envelope.reduce((sum,row)=>sum+(row[1]||0),0)/envelope.length:.5;
 const group=c.mode==='downbeat'||c.feel==='quiet'?4:c.mode==='beat'||c.feel==='action'||(beat<=60/110&&energy>=.45&&deviation<.2)?1:2;
 const automatic=!c.pace||c.pace==='auto',canAccent=c.mode==='cinematic';
 const sensitivity=Number.isFinite(c.accent)?c.accent:1;
 const accents=(audio.onsets||[]).filter(([time,strength])=>time>=start&&time<=end&&strength>=.4/Math.max(.25,sensitivity));
 const accentSpacing=accents.length>2?(accents.at(-1)[0]-accents[0][0])/(accents.length-1):Infinity;
 const dense=accents.length>beats.length*1.25&&accentSpacing<beat*.9&&energy>=.45&&deviation<.2;
 const half=canAccent&&(c.pace==='half'||(c.pace==='fast'&&accents.length<3));
 const useAccents=canAccent&&!half&&(c.pace==='fast'||(automatic&&c.feel!=='quiet'&&dense));
 const desired=half?beat/2:useAccents?clamp(accentSpacing,beat*.5,beat*.85):beat*group;
 const minimum=Number.isFinite(c.min)?Math.max(1/fps,c.min):Math.max(1/fps,Math.floor(Math.min(beat*.8,desired*.6)*fps)/fps);
 const maximum=Math.max(minimum,Number.isFinite(c.max)?c.max:2);
 const label=half?'half-beat subdivisions':useAccents?'strong musical accents':group+' beat'+(group===1?'':'s')+' per photo';
 return {beat,group,minimum,seconds:clamp(desired,minimum,maximum),bpm:60/beat,label,useAccents,half};
}

/** Optimize the complete path on a bounded lattice of integer video frames.
 * @returns {TransitionPlan} Ends include the first frame and exclusive film end.
 */
export function schedule(n,audio,c){
  if(!n)return {ends:[0],spans:[],zoomStarts:[],fromShots:[],warning:audio?"No photos selected yet.":""};
  const pacing=musicPacing(audio,c);
  const minimum=Number.isFinite(c.min)?c.min:pacing?.minimum??.5,maximum=Number.isFinite(c.max)?c.max:2;
  let min=Math.max(1,Math.ceil(minimum*fps)), max=Math.max(min,Math.floor(maximum*fps));
  const available=audio?c.end-c.start:Infinity;
  const availableFrames=audio?Math.max(0,Math.floor(available*fps+1e-8)):Infinity;
  let fit="";
  if(audio){
    const least=Math.ceil(availableFrames/max),most=Math.floor(availableFrames/min);
    fit=n<least ? "Not enough photos for the entire music excerpt: "+(least-n)+" more needed." :
      n>most ? "Too many photos for the minimum shot length: "+(n-most)+" above the recommended count." :
      "The photo count fits the music excerpt.";
    if(n>availableFrames){
      fit+=" Only the first "+availableFrames+" photos fit at one frame each.";
      n=availableFrames;
    }
    if(!n)return {ends:[0],spans:[],zoomStarts:[],fromShots:[],warning:fit};
  }
  const rhythmic=audio && c.mode!=="off" && audio.beats.length>1;
  const adaptive=rhythmic && c.mode==="cinematic";
  const capacity=n*max/fps;
  let target=c.duration || (["repeat","chorus"].includes(c.shortage)?available:(pacing&&c.shortage!=="hold"?Math.min(available,n*pacing.seconds):(available<=capacity ? available : n*(rhythmic?(min*.25+max*.75):max)/fps)));
  if(audio && !c.duration && available>capacity){
    if(c.shortage==="hold")target=available;
    else if(c.shots&&!pacing){
      const boundaries=[...audio.sections.map(x=>x[0]),...audio.downbeats];
      const nearby=boundaries.map(t=>t-c.start).filter(t=>t>=.8*target && t<=target);
      if(nearby.length)target=Math.max(...nearby);
    }
  }
  const total=Math.min(availableFrames,Math.max(n,Math.round(target*fps)));
  let warning=maximum<minimum?"Maximum raised to minimum.":"";
  if(total<min*n || total>max*n){
    warning="Shot lengths adjusted to fit the available film duration.";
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
      for(const [t,strength] of audio.onsets)event(t,strength*c.accent*(pacing?.useAccents?7:2));
      if(pacing?.half)for(let i=1;i<audio.beats.length;i++)event((audio.beats[i-1]+audio.beats[i])/2,5);
      for(const [t] of audio.sections)event(t,c.structure*3);
    }
  }
  const mean=total/n;
  if(pacing&&!c.duration&&c.shortage!=='hold'&&target<available-1/fps)fit+=' Music is shortened to follow '+pacing.label+'.';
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
  ctx.fillStyle="#edf3e6";ctx.fillRect(0,0,w,h);
  for(let x=0;x<w;x++){
    const row=audio.envelope[Math.floor(10*(start+x/w*duration))];
    if(!row)continue;
    const peak=Math.min(1,Math.max(0,row[0]));
    ctx.fillStyle="#82a864";ctx.fillRect(x,h/2-h*.4*peak,1,Math.max(1,h*.8*peak));
  }
  ctx.fillStyle="#b2783f";for(const [time,strength] of audio.onsets||[]){if(strength<.4)continue;const x=(time-start)/duration*w;if(x>=0&&x<w)ctx.fillRect(x,h-5,1.5,5);}
  for(const [events,color,height] of [[audio.beats,"#769cb5",9],[audio.downbeats,"#315f82",h]]){
    ctx.fillStyle=color;
    for(const t of events){const x=(t-start)/duration*w;if(x>=0&&x<w)ctx.fillRect(x,0,1,height);}
  }
}
