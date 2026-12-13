// Pure photo-only mosaic geometry and feature matching, shared with the planning worker.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function pixel(image,x,y){const i=(clamp(Math.floor(y*image.height),0,image.height-1)*image.width+clamp(Math.floor(x*image.width),0,image.width-1))*4;return [image.data[i],image.data[i+1],image.data[i+2]];}
function descriptor(image,rect,width,height){
 const values=[];for(let y=0;y<3;y++)for(let x=0;x<3;x++)values.push(...pixel(image,(rect.x+(x+.5)*rect.w/3)/width,(rect.y+(y+.5)*rect.h/3)/height));
 const mean=[0,1,2].map(c=>values.filter((_,i)=>i%3===c).reduce((a,b)=>a+b,0)/9);
 const variance=values.reduce((sum,v,i)=>sum+(v-mean[i%3])**2,0)/27;
 return {values,mean,variance};
}
function cropped(feature,aspect){
 const sourceAspect=feature.aspect||1,cw=Math.min(1,aspect/sourceAspect),ch=Math.min(1,sourceAspect/aspect),values=[];
 for(let y=0;y<3;y++)for(let x=0;x<3;x++){
  const px=clamp(Math.floor(((1-cw)/2+(x+.5)/3*cw)*12),0,11),py=clamp(Math.floor(((1-ch)/2+(y+.5)/3*ch)*12),0,11),i=(py*12+px)*3;
  values.push(feature.pixels[i],feature.pixels[i+1],feature.pixels[i+2]);
 }
 return values;
}
function meanDistance(a,b){return .25*(a[0]-b[0])**2+.55*(a[1]-b[1])**2+.2*(a[2]-b[2])**2;}
function detailDistance(a,b){let sum=0;for(let i=0;i<27;i++)sum+=(a[i]-b[i])**2;return sum/27;}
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
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){const left=Math.round(x*width/cols),top=Math.round(y*height/rows);cells.push({x:left,y:top,w:Math.round((x+1)*width/cols)-left,h:Math.round((y+1)*height/rows)-top});}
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
export function planMosaic(image,pool,options,progress=()=>{}){
 if(!pool.length)throw Error('Choose at least one source photo.');
 if(options.useAll&&pool.length>30000)throw Error('Choose at most 30,000 source photos when using every photo at least once.');
 const requested=options.useAll?Math.max(options.count,pool.length):options.count;
 const cells=mosaicLayout(image,{...options,count:Math.min(30000,requested)}).map(rect=>({...rect,feature:descriptor(image,rect,options.width,options.height)}));
 const photos=pool.map(photo=>({...photo,mean:[0,1,2].map(c=>photo.feature.pixels.reduce((sum,v,i)=>sum+(i%3===c?v:0),0)/144),uses:0}));
 const assigned=new Map(),cache=new Map();
 if(options.useAll){
  // Place every source at least once, in its closest still-available part of the target.
  for(let p=0;p<photos.length;p++){
   const photo=photos[p],choices=[];let best=-1,score=Infinity;
   for(let i=0;i<cells.length;i++){
    if(assigned.has(i))continue;const value=meanDistance(photo.mean,cells[i].feature.mean);
    if(choices.length<16||value<choices.at(-1).value){choices.push({i,value});choices.sort((a,b)=>a.value-b.value);if(choices.length>16)choices.pop();}
   }
   for(const choice of choices){const cell=cells[choice.i],bucket=Math.round(cell.w/cell.h*20),key=p+':'+bucket;if(!cache.has(key))cache.set(key,cropped(photo.feature,bucket/20));const value=detailDistance(cell.feature.values,cache.get(key));if(value<score){score=value;best=choice.i;}}
   if(best>=0){assigned.set(best,p);photo.uses++;}
   if(p%64===0)progress(p,photos.length+cells.length);
  }
 }
 for(let i=0;i<cells.length;i++){
  if(assigned.has(i))continue;
  const cell=cells[i],shortlist=[];
  for(let p=0;p<photos.length;p++){
   const photo=photos[p],score=meanDistance(photo.mean,cell.feature.mean)+photo.uses*180;
   if(shortlist.length<24||score<shortlist.at(-1).score){shortlist.push({p,score});shortlist.sort((a,b)=>a.score-b.score);if(shortlist.length>24)shortlist.pop();}
  }
  let best=shortlist[0].p,score=Infinity;
  for(const entry of shortlist){
   const photo=photos[entry.p],bucket=Math.round(cell.w/cell.h*20),key=entry.p+':'+bucket;
   if(!cache.has(key))cache.set(key,cropped(photo.feature,bucket/20));
   const value=detailDistance(cell.feature.values,cache.get(key))+photo.uses*180;
   if(value<score){score=value;best=entry.p;}
  }
  assigned.set(i,best);photos[best].uses++;
  if(i%64===0)progress(photos.length+i,photos.length+cells.length);
 }
 const tiles=cells.map((cell,i)=>({x:cell.x,y:cell.y,w:cell.w,h:cell.h,source:photos[assigned.get(i)].id}));
 progress(photos.length+cells.length,photos.length+cells.length);
 return {width:options.width,height:options.height,tiles,used:new Set(tiles.map(tile=>tile.source)).size};
}
