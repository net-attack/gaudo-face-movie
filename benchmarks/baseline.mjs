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

// Rows are in capture order. Rank once per temporal slice, then suppress repeats.
export function highlights(rows,limit,style){
  if(rows.length<2 || limit<2)return rows.slice(0,limit);
  const scenes=[];
  for(const row of rows){
    const last=scenes.at(-1),first=last?.shots[0];
    const elapsed=first && row.taken-first.taken;
    const match=first && compare(row.feature.pixels,first.feature.pixels);
    if(!first || elapsed>120000 || match.distance>.20){
      scenes.push({shots:[row],best:row});continue;
    }
    if(row.feature.quality>last.best.feature.quality)last.best=row;
    if(elapsed>=0 && elapsed<=15000 && match.localChange && match.distance>.035 &&
       last.shots.length<style.action && compare(row.feature.pixels,last.shots.at(-1).feature.pixels).distance>.035)
      last.shots.push(row);
  }
  const options=scenes.flatMap(scene=>scene.shots.length===1?[scene.best]:scene.shots);
  const n=Math.min(limit,options.length),start=rows[0].taken,span=rows.at(-1).taken-start;
  const buckets=Array.from({length:n},()=>[]);
  options.forEach((row,i)=>{
    const pos=span>0?(row.taken-start)/span:i/Math.max(1,options.length-1);
    buckets[Math.min(n-1,Math.max(0,Math.floor(pos*n)))].push(row);
  });
  const selected=[],selectedRows=new Set();
  function take(row){
    if(selectedRows.has(row))return false;
    if(selected.some(other=>compare(other.feature.pixels,row.feature.pixels).distance<.035))return false;
    selected.push(row);selectedRows.add(row);return true;
  }
  for(const bucket of buckets){
    bucket.sort((a,b)=>b.feature.quality-a.feature.quality);
    bucket.some(take);
  }
  for(let depth=0;selected.length<n && depth<options.length;depth++){
    let remaining=false;
    for(const bucket of buckets)if(bucket[depth]){
      remaining=true;take(bucket[depth]);if(selected.length===n)break;
    }
    if(!remaining)break;
  }
  if(selected.length<2 && rows.length>=2){
    const alternate=rows.findLast(row=>!selectedRows.has(row));
    if(alternate)selected.push(alternate);
  }
  const chosen=new Set(selected);
  return rows.filter(row=>chosen.has(row));
}
