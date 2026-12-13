export function mosaicView(plan,width,height,zoom=1,panX=0,panY=0){
 const fit=Math.min(width/plan.width,height/plan.height),scale=fit*zoom;
 return {width,height,zoom,panX,panY,fit,scale,x:(width-plan.width*scale)/2+panX,y:(height-plan.height*scale)/2+panY};
}
export function mosaicZoomAt(plan,view,zoom,x,y){
 zoom=Math.max(1,Math.min(256,zoom));
 const worldX=(x-view.x)/view.scale,worldY=(y-view.y)/view.scale,scale=view.fit*zoom;
 return mosaicView(plan,view.width,view.height,zoom,x-worldX*scale-(view.width-plan.width*scale)/2,y-worldY*scale-(view.height-plan.height*scale)/2);
}
export function visibleMosaicTiles(plan,view){
 return plan.tiles.filter(tile=>{const x=view.x+tile.x*view.scale,y=view.y+tile.y*view.scale;return x<view.width&&y<view.height&&x+tile.w*view.scale>0&&y+tile.h*view.scale>0;});
}
