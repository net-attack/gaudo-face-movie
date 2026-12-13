import {mosaicView,mosaicZoomAt,visibleMosaicTiles} from './mosaic-viewport.mjs';
import {reportTask,finishTask} from './activity.js';
const canvas=document.getElementById('mosaic-preview'),monitor=document.getElementById('preview-monitor'),label=document.getElementById('mosaic-zoom-label');
let settleUntil=0,settleTimer;
let content,base,loader,aspectFor,view,frame,version=0,wasExpanded=false,queue=[],active=new Map(),cache=new Map(),failed=new Map(),cacheBytes=0;
const pointers=new Map();
const expanded=()=>document.fullscreenElement===monitor||monitor.classList.contains('is-expanded');
const enabled=()=>document.getElementById('project-mode').value==='mosaic';
function disposeCache(){for(const entry of cache.values())entry.bitmap.close();cache.clear();cacheBytes=0;}
function abortLoads(){for(const entry of active.values())entry.controller.abort();active.clear();queue=[];finishTask('mosaic-details');}
export function clearMosaicView(){version++;abortLoads();disposeCache();content=null;base=null;loader=null;view=null;failed.clear();canvas.dataset.zoom='1';canvas.dataset.visibleSources='0';pointers.clear();cancelAnimationFrame(frame);}
export function setMosaicView(plan,preview,loadImage,aspect){
 clearMosaicView();content=plan;loader=loadImage;aspectFor=aspect;base=document.createElement('canvas');base.width=preview.width;base.height=preview.height;base.getContext('2d').drawImage(preview,0,0);wasExpanded=expanded();requestDraw();
}
function interacting(){settleUntil=Date.now()+150;clearTimeout(settleTimer);settleTimer=setTimeout(requestDraw,160);}
function requestDraw(){cancelAnimationFrame(frame);frame=requestAnimationFrame(draw);}
function constrain(){
 if(!view||!content)return;
 const limitX=Math.max(0,(content.width*view.scale-view.width)/2),limitY=Math.max(0,(content.height*view.scale-view.height)/2);
 view=mosaicView(content,view.width,view.height,view.zoom,Math.max(-limitX,Math.min(limitX,view.panX)),Math.max(-limitY,Math.min(limitY,view.panY)));
}
function draw(){
 if(!content||!enabled())return;
 const full=expanded(),width=Math.max(1,monitor.clientWidth),height=Math.max(1,monitor.clientHeight),dpr=Math.min(2,devicePixelRatio||1);
 if(full!==wasExpanded){view=null;pointers.clear();wasExpanded=full;}
 view=mosaicView(content,width,height,view?.zoom||1,view?.panX||0,view?.panY||0);constrain();
 const w=Math.round(width*dpr),h=Math.round(height*dpr);if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
 const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#202020';ctx.fillRect(0,0,width,height);ctx.drawImage(base,view.x,view.y,content.width*view.scale,content.height*view.scale);
 const visible=visibleMosaicTiles(content,view),needs=new Map();
 for(const tile of visible){
  const entry=cache.get(tile.source);
  if(entry){const image=entry.bitmap,aspect=tile.w/tile.h,sw=Math.min(image.width,image.height*aspect),sh=Math.min(image.height,image.width/aspect);ctx.drawImage(image,(image.width-sw)/2,(image.height-sh)/2,sw,sh,view.x+tile.x*view.scale,view.y+tile.y*view.scale,tile.w*view.scale,tile.h*view.scale);entry.touched=performance.now();}
  if(full&&view.zoom>1.2){
   const aspect=aspectFor?.(tile.source)||1,required=Math.ceil(Math.max(tile.w*Math.max(1,1/aspect),tile.h*Math.max(1,aspect))*view.scale*dpr),previous=needs.get(tile.source);
   const priority=Math.hypot(view.x+(tile.x+tile.w/2)*view.scale-width/2,view.y+(tile.y+tile.h/2)*view.scale-height/2);
   if(!previous||required>previous.required)needs.set(tile.source,{id:tile.source,required,priority});
  }
 }
 canvas.dataset.detailSources=String(cache.size);canvas.dataset.detailSourceIds=[...cache.keys()].join(',');canvas.dataset.visiblePhotoIds=[...new Set(visible.map(tile=>tile.source))].join(',');
 label.textContent=Math.round(view.zoom*100)+'%';canvas.style.cursor=full?(pointers.size?'grabbing':'grab'):'default';
 schedule(needs);canvas.dataset.visibleSources=String(new Set(visible.map(tile=>tile.source)).size);canvas.dataset.zoom=String(view.zoom);
}
function schedule(needs){
 for(const [id,entry] of active)if(!needs.has(id))entry.controller.abort();
 queue=[];
 if(Date.now()<settleUntil){if(!active.size)finishTask('mosaic-details');return;}
 for(const need of needs.values()){
  const entry=cache.get(need.id);
  if(entry&&(entry.long>=need.required*.95||entry.level===3&&entry.long>=entry.originalLong*.95))continue;
  if(active.has(need.id)||failed.get(need.id)>Date.now())continue;
  let level=need.required<=160?0:need.required<=640?1:need.required<=1600?2:3;
  if(entry&&entry.level===level&&entry.long<need.required*.95)level=Math.min(3,level+1);
  queue.push({...need,level});
 }
 queue.sort((a,b)=>a.priority-b.priority);pump();
}
function pump(){
 if(!content||!enabled()||!expanded()){abortLoads();return;}
 while(Date.now()>=settleUntil&&active.size<3&&queue.length){
  const request=queue.shift(),controller=new AbortController(),token=version,record={controller};active.set(request.id,record);
  loader(request.id,request.level,request.required,controller.signal).then(result=>{
   if(token!==version||controller.signal.aborted){result.bitmap.close();return;}
   const old=cache.get(request.id);if(old){cacheBytes-=old.bytes;old.bitmap.close();}
   const bytes=result.bitmap.width*result.bitmap.height*4;
   cache.set(request.id,{...result,level:request.level,long:Math.max(result.bitmap.width,result.bitmap.height),bytes,touched:performance.now()});cacheBytes+=bytes;
   while(cacheBytes>128*1024*1024&&cache.size>1){const oldest=[...cache].filter(([id])=>id!==request.id).sort((a,b)=>a[1].touched-b[1].touched)[0];if(!oldest)break;oldest[1].bitmap.close();cacheBytes-=oldest[1].bytes;cache.delete(oldest[0]);}
  }).catch(error=>{if(token===version&&!controller.signal.aborted)failed.set(request.id,Date.now()+5000);}).finally(()=>{
   if(active.get(request.id)===record)active.delete(request.id);
   if(token===version){requestDraw();pump();}
  });
 }
 if(active.size||queue.length)reportTask('mosaic-details','Loading visible mosaic photo detail · '+(active.size+queue.length)+' photos',null,null,{priority:35});else finishTask('mosaic-details');
}
function point(event){const rect=canvas.getBoundingClientRect();return {x:event.clientX-rect.left,y:event.clientY-rect.top};}
function zoom(factor,pointAt){if(!content||!view||!expanded()||!enabled())return;interacting();view=mosaicZoomAt(content,view,view.zoom*factor,pointAt?.x??view.width/2,pointAt?.y??view.height/2);constrain();requestDraw();}
canvas.addEventListener('wheel',event=>{if(!content||!expanded()||!enabled())return;event.preventDefault();zoom(Math.exp(-Math.max(-200,Math.min(200,event.deltaY))*.003),point(event));},{passive:false});
canvas.addEventListener('dblclick',event=>{event.preventDefault();zoom(2,point(event));});
canvas.addEventListener('pointerdown',event=>{if(!content||!expanded()||!enabled())return;canvas.focus({preventScroll:true});pointers.set(event.pointerId,point(event));canvas.setPointerCapture(event.pointerId);requestDraw();});
canvas.addEventListener('pointermove',event=>{
 if(!pointers.has(event.pointerId)||!view)return;interacting();
 const old=[...pointers.values()],previous=pointers.get(event.pointerId),next=point(event);pointers.set(event.pointerId,next);
 if(pointers.size===1)view=mosaicView(content,view.width,view.height,view.zoom,view.panX+next.x-previous.x,view.panY+next.y-previous.y);
 else{const current=[...pointers.values()],distance=points=>Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y),center=points=>({x:(points[0].x+points[1].x)/2,y:(points[0].y+points[1].y)/2}),a=center(old),b=center(current);view=mosaicZoomAt(content,view,view.zoom*distance(current)/Math.max(1,distance(old)),a.x,a.y);view=mosaicView(content,view.width,view.height,view.zoom,view.panX+b.x-a.x,view.panY+b.y-a.y);}
 constrain();requestDraw();
});
for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,event=>{pointers.delete(event.pointerId);requestDraw();});
document.getElementById('mosaic-zoom-in').onclick=()=>zoom(2);document.getElementById('mosaic-zoom-out').onclick=()=>zoom(.5);document.getElementById('mosaic-zoom-fit').onclick=()=>{view=null;requestDraw();};
document.addEventListener('keydown',event=>{if(!expanded()||!enabled()||event.target.closest?.('input,select,textarea'))return;if(event.key==='+'||event.key==='='){event.preventDefault();zoom(2);}else if(event.key==='-'){event.preventDefault();zoom(.5);}else if(event.key==='0'){event.preventDefault();view=null;requestDraw();}});
document.addEventListener('fullscreenchange',requestDraw);new MutationObserver(requestDraw).observe(monitor,{attributes:true,attributeFilter:['class']});new ResizeObserver(requestDraw).observe(monitor);
window.addEventListener('gaudo:projectchange',()=>{if(!enabled()){abortLoads();disposeCache();view=null;}else requestDraw();});
