import {performance} from "node:perf_hooks";
import {highlights as baseline,styles} from "./baseline.mjs";
import {highlights} from "../highlights.mjs";
for(const size of [200,10000]){
 const rows=Array.from({length:size},(_,i)=>{
  const pixels=new Uint8ClampedArray(768);
  for(let k=0;k<768;k++)pixels[k]=(i*31+k*(i%13+1))%256;
  return {taken:Date.UTC(2000+Math.floor(i/500),0,1)+i*3600000,feature:{pixels,quality:(i%99)/100}};
 });
 for(const [name,selector] of [["baseline",baseline],["events",highlights]]){
  const before=performance.now(),chosen=selector(rows,80,styles.balanced);
  console.log(JSON.stringify({size,name,milliseconds:+(performance.now()-before).toFixed(2),selected:chosen.length,years:new Set(chosen.map(r=>new Date(r.taken).getUTCFullYear())).size}));
 }
}
