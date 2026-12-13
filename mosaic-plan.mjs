// Pure photo-only mosaic geometry and feature matching, shared with the planning worker.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function pixel(image,x,y){const i=(clamp(Math.floor(y*image.height),0,image.height-1)*image.width+clamp(Math.floor(x*image.width),0,image.width-1))*4;return [image.data[i],image.data[i+1],image.data[i+2]];}
const GRID=5;
function descriptor(image,rect,width,height){
 const values=[];
 for(let y=0;y<GRID;y++)for(let x=0;x<GRID;x++){
  const color=[0,0,0];for(let sy=0;sy<2;sy++)for(let sx=0;sx<2;sx++){
   const sample=pixel(image,(rect.x+(x+(sx+.5)/2)*rect.w/GRID)/width,(rect.y+(y+(sy+.5)/2)*rect.h/GRID)/height);for(let c=0;c<3;c++)color[c]+=sample[c]/4;
  }values.push(...color);
 }
 const mean=[0,1,2].map(c=>values.reduce((sum,v,i)=>sum+(i%3===c?v:0),0)/(GRID*GRID));
 const variance=values.reduce((sum,v,i)=>sum+(v-mean[i%3])**2,0)/values.length;
 return {values,mean,variance,signature:spatialSignature(values)};
}
function cropped(feature,aspect){
 const side=Math.round(Math.sqrt(feature.pixels.length/3)),sourceAspect=feature.aspect||1,cw=Math.min(1,aspect/sourceAspect),ch=Math.min(1,sourceAspect/aspect),values=[];
 for(let y=0;y<GRID;y++)for(let x=0;x<GRID;x++){
  const color=[0,0,0];for(let sy=0;sy<2;sy++)for(let sx=0;sx<2;sx++){
   const px=clamp(Math.floor(((1-cw)/2+(x+(sx+.5)/2)/GRID*cw)*side),0,side-1),py=clamp(Math.floor(((1-ch)/2+(y+(sy+.5)/2)/GRID*ch)*side),0,side-1),i=(py*side+px)*3;
   for(let c=0;c<3;c++)color[c]+=feature.pixels[i+c]/4;
  }values.push(...color);
 }
 return values;
}
function spatialSignature(values){
 const result=[];
 for(const [x0,y0,x1,y1] of [[0,0,2,2],[3,0,5,2],[0,3,2,5],[3,3,5,5]]){
  let sum=0;for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const i=(y*GRID+x)*3;sum+=.2126*values[i]+.7152*values[i+1]+.0722*values[i+2];}result.push(sum/4);
 }return result;
}
function signatureDistance(a,b){let sum=0;for(let i=0;i<a.length;i++)sum+=(a[i]-b[i])**2;return sum/a.length;}
function meanDistance(a,b){return .25*(a[0]-b[0])**2+.55*(a[1]-b[1])**2+.2*(a[2]-b[2])**2;}
function detailDistance(a,b){
 let color=0,edges=0;
 const light=(v,i)=>.2126*v[i]+.7152*v[i+1]+.0722*v[i+2];
 for(let i=0;i<a.length;i++)color+=(a[i]-b[i])**2;
 for(let y=0;y<GRID;y++)for(let x=0;x<GRID;x++){
  const i=(y*GRID+x)*3;
  for(const step of [x+1<GRID?3:0,y+1<GRID?GRID*3:0])if(step)edges+=((light(a,i+step)-light(a,i))-(light(b,i+step)-light(b,i)))**2;
 }
 return color/a.length+.3*edges/(2*GRID*(GRID-1));
}
export function mosaicDimensions(aspect,longEdge){
 if(!(aspect>0)||!Number.isFinite(aspect)||!Number.isFinite(longEdge)||longEdge<512||longEdge>16000)throw Error('Choose a mosaic size from 512 to 16,000 pixels.');
 let width=aspect>=1?longEdge:Math.round(longEdge*aspect),height=aspect>=1?Math.round(longEdge/aspect):longEdge;
 const scale=Math.min(1,Math.sqrt(80_000_000/(width*height)));width=Math.max(64,Math.floor(width*scale));height=Math.max(64,Math.floor(height*scale));
 return {width,height};
}
export function mosaicLayout(image,{width,height,count,layout='grid',gap=0}){
 if(!Number.isInteger(count)||count<1||count>30000||!['grid','collage'].includes(layout)||!Number.isInteger(gap)||gap<0||gap>8)throw Error('Invalid mosaic layout settings.');
 if(count>width*height)throw Error('Increase the pixel size or reduce the tile count.');
 let cells=[];
 if(layout==='grid'){
  const cols=Math.max(1,Math.round(Math.sqrt(count*width/height))),rows=Math.ceil(count/cols);
  for(let y=0;y<rows;y++){const rowCols=Math.min(cols,count-y*cols);for(let x=0;x<rowCols;x++){const left=Math.round(x*width/rowCols),top=Math.round(y*height/rows);cells.push({x:left,y:top,w:Math.round((x+1)*width/rowCols)-left,h:Math.round((y+1)*height/rows)-top});}}
 }else{
  const heap=[];let serial=0;
  const push=rect=>{const feature=descriptor(image,rect,width,height),node={...rect,priority:rect.w*rect.h*(1+feature.variance/4000),serial:serial++};let i=heap.length;heap.push(node);while(i>0){const parent=(i-1)>>1;if(heap[parent].priority>=node.priority)break;heap[i]=heap[parent];i=parent;}heap[i]=node;};
  const pop=()=>{const result=heap[0],last=heap.pop();if(heap.length){let i=0;while(i*2+1<heap.length){let child=i*2+1;if(child+1<heap.length&&heap[child+1].priority>heap[child].priority)child++;if(heap[child].priority<=last.priority)break;heap[i]=heap[child];i=child;}heap[i]=last;}return result;};
  push({x:0,y:0,w:width,h:height});
  while(heap.length+cells.length<count&&heap.length){
   const cell=pop(),axis=cell.w/cell.h>1.25?'x':cell.h/cell.w>1.25?'y':cell.serial%2?'x':'y',size=axis==='x'?cell.w:cell.h;
   if(size<32){cells.push(cell);continue;}
   const part=Math.round(size*(.42+(cell.serial%5)*.04));
   if(axis==='x'){push({x:cell.x,y:cell.y,w:part,h:cell.h});push({x:cell.x+part,y:cell.y,w:cell.w-part,h:cell.h});}
   else{push({x:cell.x,y:cell.y,w:cell.w,h:part});push({x:cell.x,y:cell.y+part,w:cell.w,h:cell.h-part});}
  }
  cells.push(...heap);
 }
 return cells.map(cell=>{const effective=Math.min(gap,cell.w-1,cell.h-1),inset=Math.floor(effective/2);return {x:cell.x+inset,y:cell.y+inset,w:Math.max(1,cell.w-effective),h:Math.max(1,cell.h-effective)};});
}
function initialMosaic(image,pool,options,progress=()=>{}){
 if(!pool.length)throw Error('Choose at least one source photo.');
 if(options.useAll&&pool.length>30000)throw Error('Choose at most 30,000 source photos when using every photo at least once.');
 const requested=options.useAll?Math.max(options.count,pool.length):options.count;
 const cells=mosaicLayout(image,{...options,count:Math.min(30000,requested)}).map(rect=>({...rect,feature:descriptor(image,rect,options.width,options.height)}));
 const photos=pool.map(photo=>({...photo,mean:[0,1,2].map(c=>photo.feature.pixels.reduce((sum,v,i)=>sum+(i%3===c?v:0),0)/(photo.feature.pixels.length/3)),uses:0,penalty:0}));
 for(const photo of photos)photo.signature=spatialSignature(cropped(photo.feature,photo.feature.aspect||1));
 const assigned=new Map(),cache=new Map();
 if(options.useAll){
  // Place every source at least once, in its closest still-available part of the target.
  for(let p=0;p<photos.length;p++){
   const photo=photos[p],choices=[];let best=-1,score=Infinity;
   for(let i=0;i<cells.length;i++){
    if(assigned.has(i))continue;const value=meanDistance(photo.mean,cells[i].feature.mean)+.5*signatureDistance(photo.signature,cells[i].feature.signature);
    if(choices.length<16||value<choices.at(-1).value){choices.push({i,value});choices.sort((a,b)=>a.value-b.value);if(choices.length>16)choices.pop();}
   }
   for(const choice of choices){const cell=cells[choice.i],bucket=Math.round(cell.w/cell.h*20),key=p+':'+bucket;if(!cache.has(key))cache.set(key,cropped(photo.feature,bucket/20));const value=detailDistance(cell.feature.values,cache.get(key));if(value<score){score=value;best=choice.i;}}
   if(best>=0){assigned.set(best,p);photo.uses++;photo.penalty=Math.log1p(photo.uses)*12;}
   if(p%64===0)progress(p,photos.length+cells.length);
  }
 }
 for(let i=0;i<cells.length;i++){
  if(assigned.has(i))continue;
  const cell=cells[i],shortlist=[];
  for(let p=0;p<photos.length;p++){
   const photo=photos[p],score=meanDistance(photo.mean,cell.feature.mean)+.5*signatureDistance(photo.signature,cell.feature.signature)+photo.penalty;
   if(shortlist.length<24||score<shortlist.at(-1).score){shortlist.push({p,score});shortlist.sort((a,b)=>a.score-b.score);if(shortlist.length>24)shortlist.pop();}
  }
  let best=shortlist[0].p,score=Infinity;
  for(const entry of shortlist){
   const photo=photos[entry.p],bucket=Math.round(cell.w/cell.h*20),key=entry.p+':'+bucket;
   if(!cache.has(key))cache.set(key,cropped(photo.feature,bucket/20));
   const value=detailDistance(cell.feature.values,cache.get(key))+photo.penalty;
   if(value<score){score=value;best=entry.p;}
  }
  assigned.set(i,best);photos[best].uses++;photos[best].penalty=Math.log1p(photos[best].uses)*12;
  if(i%64===0)progress(photos.length+i,photos.length+cells.length);
 }
 const tiles=cells.map((cell,i)=>({x:cell.x,y:cell.y,w:cell.w,h:cell.h,source:photos[assigned.get(i)].id}));
 progress(photos.length+cells.length,photos.length+cells.length);
 return {width:options.width,height:options.height,tiles,used:new Set(tiles.map(tile=>tile.source)).size};
}

// Spatial edge buckets work for mixed-size tiles, including corner contact and gutters.
export function separateMosaicPhotos(input,choose,{gap=0,progress=()=>{}}={}){
 const tiles=input.map(tile=>({...tile})),buckets=new Map(),edges=[],cell=128,tolerance=Math.max(0,gap);
 for(let i=0;i<tiles.length;i++){
  const t=tiles[i],left=Math.floor(t.x/cell),right=Math.floor((t.x+t.w)/cell),top=Math.floor(t.y/cell),bottom=Math.floor((t.y+t.h)/cell),keys=new Set();
  for(let x=left;x<=right;x++){keys.add(x+':'+top);keys.add(x+':'+bottom);}
  for(let y=top;y<=bottom;y++){keys.add(left+':'+y);keys.add(right+':'+y);}
  edges.push([...keys]);for(const key of keys){if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(i);}
 }
 const near=i=>{const a=tiles[i],found=new Set(),visited=new Set();for(const key of edges[i]){const [x,y]=key.split(':').map(Number);for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(const j of buckets.get((x+dx)+':'+(y+dy))||[]){if(j===i||visited.has(j))continue;visited.add(j);const b=tiles[j],sx=Math.max(a.x-b.x-b.w,b.x-a.x-a.w,0),sy=Math.max(a.y-b.y-b.h,b.y-a.y-a.h,0);if(sx<=tolerance&&sy<=tolerance)found.add(j);}}return [...found];};
 let changed=0;
 for(let i=0;i<tiles.length;i++){
  const neighbors=near(i),forbidden=new Set(neighbors.map(j=>tiles[j].source));
  if(forbidden.has(tiles[i].source)){const next=choose(tiles[i],forbidden);if(next&&!forbidden.has(next.source)){tiles[i]={...tiles[i],...next};changed++;}}
  if(i%128===0)progress(i,tiles.length);
 }
 let conflicts=0;for(let i=0;i<tiles.length;i++)for(const j of near(i))if(j>i&&tiles[j].source===tiles[i].source)conflicts++;
 return {tiles,conflicts,changed};
}

// Refine only poorly matched regions, evaluating actual cropped photo features after each pass.
export function planMosaic(image,pool,options,progress=()=>{},preview=null){
 const desired=options.quality===undefined?85:Number(options.quality);
 if(!Number.isFinite(desired)||desired<50||desired>100)throw Error('Choose a target similarity from 50% to 100%. This is an optimization goal, not a guaranteed minimum.');
 const initial=initialMosaic(image,pool,options,(value,total)=>progress(value,total,'Initial photo matching'));
 const byId=new Map(pool.map(photo=>[photo.id,photo])),cache=new Map();
 const photos=pool.map(photo=>({...photo,mean:[0,1,2].map(c=>photo.feature.pixels.reduce((sum,v,i)=>sum+(i%3===c?v:0),0)/(photo.feature.pixels.length/3))}));
 for(const photo of photos)photo.signature=spatialSignature(cropped(photo.feature,photo.feature.aspect||1));
 const values=(photo,rect)=>{const bucket=Math.max(1,Math.round(rect.w/rect.h*40)),key=photo.id+':'+bucket;if(!cache.has(key))cache.set(key,cropped(photo.feature,bucket/40));return cache.get(key);};
 const evaluate=tile=>{const target=descriptor(image,tile,initial.width,initial.height),actual=values(byId.get(tile.source),tile);return {...tile,target,error:detailDistance(target.values,actual)};};
 let tiles=initial.tiles.map(evaluate);
 const similarity=()=>100*(1-Math.min(1,Math.sqrt(tiles.reduce((sum,t)=>sum+t.error*t.w*t.h,0)/tiles.reduce((sum,t)=>sum+t.w*t.h,0))/255));
 const best=(rect,forbidden=new Set())=>{
  const target=descriptor(image,rect,initial.width,initial.height),shortlist=[];
  for(const photo of photos){if(forbidden.has(photo.id))continue;const score=meanDistance(photo.mean,target.mean)+.5*signatureDistance(photo.signature,target.signature);if(shortlist.length<32||score<shortlist.at(-1).score){shortlist.push({photo,score});shortlist.sort((a,b)=>a.score-b.score);if(shortlist.length>32)shortlist.pop();}}
  if(!shortlist.length)return null;
  let winner,score=Infinity;for(const {photo} of shortlist){const error=detailDistance(target.values,values(photo,rect));if(error<score){score=error;winner=photo;}}
  return {...rect,source:winner.id,target,error:score};
 };
 const diversify=()=>{if(options.variation===false)return 0;const result=separateMosaicPhotos(tiles,best,{gap:options.gap,progress:(value,total)=>progress(value,total,'Avoiding neighboring photo repeats')});tiles=result.tiles;return result.conflicts;};
 let currentConflicts=diversify();
 const initialQuality=similarity(),history=[initialQuality];
 let bestTiles=tiles,bestQuality=initialQuality,bestConflicts=currentConflicts;
 let iterations=0,reason=initialQuality>=desired?'target reached':'refinement disabled';
 const snapshot=()=>({...initial,tiles:bestTiles.map(({target,error,...tile})=>tile),used:new Set(bestTiles.map(t=>t.source)).size,variation:{enabled:options.variation!==false,conflicts:bestConflicts},quality:{similarity:bestQuality,initial:initialQuality,threshold:desired,iterations,history:[...history],reason,met:bestQuality>=desired}});
 if(preview)preview(snapshot());
 const flatSources=photos.length===1&&photos.every(photo=>photo.feature.pixels.every((value,i)=>value===photo.feature.pixels[i%3]));
 const flatTarget=descriptor(image,{x:0,y:0,w:initial.width,h:initial.height},initial.width,initial.height).variance===0;
 if(bestQuality<desired&&flatSources&&flatTarget)reason='source-photo matching limit reached';
 if(options.adaptive!==false&&!(flatSources&&flatTarget))for(let pass=0;bestQuality<desired;pass++){
  const candidates=tiles.filter(t=>t.w>=32&&t.h>=32&&t.error>1e-8).sort((a,b)=>b.error*b.w*b.h-a.error*a.w*a.h).slice(0,Math.max(1,Math.ceil(tiles.length*.3)));
  if(!candidates.length){
   const grown=mosaicDimensions(initial.width/initial.height,Math.min(16000,Math.max(initial.width,initial.height)*2));
   if(grown.width<=initial.width||grown.height<=initial.height){reason='output-resolution limit reached';break;}
   const sx=grown.width/initial.width,sy=grown.height/initial.height;
   const scale=t=>({...t,x:Math.round(t.x*sx),y:Math.round(t.y*sy),w:Math.round((t.x+t.w)*sx)-Math.round(t.x*sx),h:Math.round((t.y+t.h)*sy)-Math.round(t.y*sy)});
   initial.width=grown.width;initial.height=grown.height;tiles=tiles.map(t=>evaluate(scale(t)));bestTiles=bestTiles.map(t=>evaluate(scale(t)));continue;
  }
  const passQuality=similarity();
  const replacements=new Map(),counts=new Map();for(const t of tiles)counts.set(t.source,(counts.get(t.source)||0)+1);
  for(let i=0;i<candidates.length;i++){
   const parent=candidates[i],left=Math.floor(parent.w/2),top=Math.floor(parent.h/2);
   const children=[{x:parent.x,y:parent.y,w:left,h:top},{x:parent.x+left,y:parent.y,w:parent.w-left,h:top},{x:parent.x,y:parent.y+top,w:left,h:parent.h-top},{x:parent.x+left,y:parent.y+top,w:parent.w-left,h:parent.h-top}].map(rect=>best(rect));
   if(options.useAll&&counts.get(parent.source)===1&&!children.some(t=>t.source===parent.source)){
    const source=byId.get(parent.source);let index=0,loss=Infinity;for(let c=0;c<children.length;c++){const t=children[c],error=detailDistance(t.target.values,values(source,t));if(error-t.error<loss){loss=error-t.error;index=c;}}
    children[index]=evaluate({...children[index],source:parent.source});
   }
   replacements.set(parent,children);counts.set(parent.source,counts.get(parent.source)-1);for(const t of children)counts.set(t.source,(counts.get(t.source)||0)+1);
   if(i%32===0)progress(i,candidates.length,'Refining mosaic · pass '+(pass+1)+' · similarity '+passQuality.toFixed(1)+'%');
  }
  tiles=tiles.flatMap(t=>replacements.get(t)||[t]);iterations++;
  currentConflicts=diversify();
  const quality=similarity();if(quality>bestQuality){bestQuality=quality;bestTiles=tiles;bestConflicts=currentConflicts;}
  history.push(bestQuality);reason=bestQuality>=desired?'target reached':'refining';
  progress(iterations,0,'Refining mosaic · pass '+iterations+' · '+tiles.length.toLocaleString('en')+' tiles · best '+bestQuality.toFixed(1)+'% / '+desired+'%');
  if(preview)preview(snapshot());
 }
 progress(1,1,'Mosaic similarity '+bestQuality.toFixed(1)+'%');
 return snapshot();
}
