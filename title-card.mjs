export function titleCardSettings(value={}){
 const text=String(value.text||'').trim().slice(0,200);
 const frames=text?Math.round(Math.max(.5,Math.min(30,Number(value.seconds)||3))*24):0;
 const color=(value,fallback)=>/^#[0-9a-f]{6}$/i.test(value||'')?value:fallback;
 return {text,frames,seconds:frames/24,foreground:color(value.foreground,'#ffffff'),background:color(value.background,'#000000'),size:Math.max(24,Math.min(90,Number(value.size)||54))};
}

export function drawTitleCard(ctx,settings,width=960,height=540){
 ctx.save();ctx.fillStyle=settings.background;ctx.fillRect(0,0,width,height);
 const maxWidth=width*.84,maxHeight=height*.72;
 let lines=[],size=settings.size*width/960;
 for(;size>=14;size-=2){
  ctx.font=`600 ${size}px system-ui, sans-serif`;lines=[];
  for(const paragraph of settings.text.split(/\r?\n/)){
   let line='';
   for(const word of paragraph.split(/\s+/)){
    const candidate=line?line+' '+word:word;
    if(ctx.measureText(candidate).width<=maxWidth){line=candidate;continue;}
    if(line){lines.push(line);line='';}
    for(const character of word){
     if(line&&ctx.measureText(line+character).width>maxWidth){lines.push(line);line='';}
     line+=character;
    }
   }
   lines.push(line);
  }
  if(lines.length*size*1.3<=maxHeight)break;
 }
 ctx.fillStyle=settings.foreground;ctx.textAlign='center';ctx.textBaseline='middle';
 lines.forEach((line,i)=>ctx.fillText(line,width/2,height/2+(i-(lines.length-1)/2)*size*1.3));
 ctx.restore();
}
