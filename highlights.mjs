// Compact spatial color samples retain background context and localized changes.
export function describe(image){
  const c=document.createElement("canvas");c.width=16;c.height=12;
  const ctx=c.getContext("2d");ctx.drawImage(image,0,0,16,12);
  const pixels=ctx.getImageData(0,0,16,12).data;
  let edges=0,clipped=0;
  for(let i=0;i<pixels.length;i+=4){
    const light=(pixels[i]+2*pixels[i+1]+pixels[i+2])/4;
    if(light<16 || light>242)clipped++;
    if(i%64)edges+=Math.abs(pixels[i+1]-pixels[i-3]);
  }
  return {pixels,quality:Math.min(1,edges/(192*40))*.55+(1-clipped/192)*.45};
}

function compare(a,b){
  let total=0,moved=0,stable=0;
  for(let i=0;i<a.length;i+=4){
    const d=(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]))/765;
    total+=d;if(d>.16)moved++;if(d<.08)stable++;
  }
  const size=a.length/4;
  return {distance:total/size,localChange:moved/size>.07 && stable/size>.55};
}

export const styles={
  balanced:{seconds:32,pace:1.75,action:2},
  quiet:{seconds:24,pace:2.2,action:1},
  action:{seconds:36,pace:1.2,action:3}
};

const hour=3600000;
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));

function tie(seed,index){
  let x=Math.imul(seed+1,2654435761)^Math.imul(index+1,2246822519);
  x=Math.imul(x^(x>>>16),3266489917);
  return ((x^(x>>>16))>>>0)/4294967296;
}

function separation(a,b){
  if(!a?.gps || !b?.gps)return 0;
  const [lat,lon]=a.gps,[lat2,lon2]=b.gps;
  return 111*Math.hypot(lat-lat2,(lon-lon2)*Math.cos((lat+lat2)*Math.PI/360));
}

// Every group is a contiguous run in capture order. Unknown dates form their own period.
export function segment(rows){
  const gaps=rows.slice(1).map((r,i)=>r.taken-rows[i].taken).filter(g=>g>0 && g<24*hour).sort((a,b)=>a-b);
  const eventGap=clamp(12*(gaps[gaps.length>>1]||hour),hour,18*hour);
  const events=[];
  let previous,scene,event;
  rows.forEach((row,index)=>{
    const date=Number.isFinite(row.taken)?new Date(row.taken):null;
    const period=date?date.getUTCFullYear():"Undated";
    const gap=Number.isFinite(row.taken) && Number.isFinite(previous?.taken)?row.taken-previous.taken:Infinity;
    if(!event || period!==event.period || gap>eventGap || separation(previous,row)>15 ||
       (previous?.album && row.album && previous.album!==row.album)){
      event={id:events.length+1,period,scenes:[],size:0,used:0};
      events.push(event);scene=null;
    }
    const change=scene?compare(row.feature.pixels,scene.first.feature.pixels):null;
    if(!scene || gap>Math.min(eventGap/4,120000) || change.distance>.20){
      scene={id:event.scenes.length+1,first:row,best:row,members:[row]};
      event.scenes.push(scene);
    }else{
      if(row.feature.quality+(row.favorite?.2:0)>scene.best.feature.quality+(scene.best.favorite?.2:0))scene.best=row;
      const progression=compare(row.feature.pixels,scene.members.at(-1).feature.pixels);
      if(row.taken-scene.first.taken<=15000 && gap>=0 && change.localChange &&
         progression.distance>.035)scene.members.push(row);
    }
    event.size++;
    row.story={event:event.id,period,scene:scene.id,index,activity:0,score:0,reason:"Similar scene or outside the image budget"};
    previous=row;
  });
  return events;
}

export function highlights(input,limit,style,options={}){
  const rows=input.filter(r=>r.policy!=="exclude");
  if(!rows.length)return [];
  const events=segment(rows);
  const pinned=rows.filter(r=>r.policy==="keep");
  const capacity=Math.min(rows.length,Math.max(limit,pinned.length));
  const selected=new Set(pinned),periodUse=new Map();
  const coverage=options.coverage??.65, diversity=options.diversity??.7,seed=options.seed??0;
  for(const row of pinned){
    row.story.reason="Required by you";
    events[row.story.event-1].used++;
    periodUse.set(row.story.period,(periodUse.get(row.story.period)||0)+1);
  }
  for(const event of events){
    event.units=event.scenes.map(scene=>{
      const first=scene.best;
      const position=first.story.index/Math.max(1,rows.length-1);
      const energy=options.energy?options.energy(position):.55;
      const burst=style.action>1 && scene.members.length>1 && energy>=(options.burstThreshold??.38);
      const members=burst?scene.members.slice(0,style.action):[first];
      const alignment=first.points?Math.min(1,Math.hypot(first.points[1][0]-first.points[0][0],first.points[1][1]-first.points[0][1])/45):.5;
      const score=.5*first.feature.quality+.1*alignment+.22*Number(!!first.favorite)+.12*Number(burst)*energy+
        .06*tie(seed,first.story.index);
      return {members,score,burst};
    }).sort((a,b)=>b.score-a.score);
    event.cursor=0;
  }
  // Weighted fair allocation favors unrepresented periods and diminishing event returns.
  while(selected.size<capacity){
    let best=null,priority=-Infinity;
    for(const event of events){
      const unit=event.units[event.cursor];
      if(!unit)continue;
      const value=unit.score+(coverage/(1+(periodUse.get(event.period)||0)))+
        diversity*Math.log1p(event.size)/(Math.log1p(event.size)+event.used*4+1);
      if(value>priority){priority=value;best=event;}
    }
    if(!best)break;
    const unit=best.units[best.cursor++],available=capacity-selected.size;
    const additions=unit.members.filter(r=>!selected.has(r));
    if(!additions.length)continue;
    const members=additions.length<=available?additions:[additions[0]];
    const first=members[0];
    if(!options.allowSimilar && [...selected].some(r=>compare(r.feature.pixels,first.feature.pixels).distance<.035)){
      first.story.reason="Near duplicate of a selected photo";continue;
    }
    for(const row of members){
      selected.add(row);
      row.story.score=unit.score;
      row.story.activity=members.length>1?1:0;
      row.story.reason=members.length>1?"Ordered change within one scene":!best.used?"Represents an uncovered event":"Additional distinct scene";
    }
    best.used+=members.length;
    periodUse.set(best.period,(periodUse.get(best.period)||0)+members.length);
  }
  return rows.filter(r=>selected.has(r));
}

// Collapse static repetitions within a scene while keeping measured changes in a short action sequence.
export function reduceSimilar(input,{motion=true}={}){
  const rows=input.filter(row=>row.policy!=="exclude"),chosen=new Set(rows.filter(row=>row.policy==="keep"));
  const events=segment(rows);
  for(const event of events)for(const scene of event.scenes){
    const members=motion&&scene.members.length>1?scene.members:[scene.best];
    for(const row of members){chosen.add(row);row.story.activity=members.length>1?1:0;row.story.reason=members.length>1?"Changing moment in an action sequence":"Representative of similar photos";}
  }
  return rows.filter(row=>chosen.has(row));
}

// A growing collection and a wider timeline deserve more highlights, with diminishing returns.
export function highlightRecommendation(rows,density='balanced'){
 const days=new Set(),periods=new Set();
 for(const row of rows){
  if(!Number.isFinite(row?.taken))continue;
  const date=new Date(row.taken);if(!Number.isFinite(date.getTime()))continue;
  const day=date.toISOString().slice(0,10);days.add(day);periods.add(day.slice(0,7));
 }
 const weight={compact:.6,balanced:1,detailed:1.6}[density]??1;
 const count=rows.length<2?rows.length:Math.min(rows.length,Math.max(2,Math.ceil(weight*(2*Math.sqrt(rows.length)+3*Math.sqrt(days.size)+periods.size))));
 return {count,total:rows.length,days:days.size,months:periods.size};
}
