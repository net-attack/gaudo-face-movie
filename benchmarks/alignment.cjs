/* Run against a local debug package. No photos or per-photo results are committed. */
const fs=require("node:fs");
const path=require("node:path");
const {parseArgs}=require("node:util");
const {values}=parseArgs({options:{
  root:{type:"string"},output:{type:"string"},variant:{type:"string",default:"adaptive"},
  limit:{type:"string",default:"250"},playwright:{type:"string",default:"playwright"},
  browser:{type:"string"},labels:{type:"string"},stress:{type:"boolean",default:false}
}});
if(!values.root || !values.output)throw Error("--root and --output are required");
const {chromium}=require(values.playwright);
const root=path.resolve(values.root);
const manifest=JSON.parse(fs.readFileSync(path.join(root,"manifest.json")));
const geometry=JSON.parse(fs.readFileSync(path.join(root,"catalog-geometry-snapshot.json")));
let source=fs.readFileSync(path.join(__dirname,values.variant==="baseline"?"recognition-baseline.mjs":"../recognition.js"),"utf8");
if(values.variant==="fast")source=source.replace("[416,608]","[416]");
if(values.variant==="large")source=source.replace("[416,608]","[608]");
if(!["baseline","fast","large","adaptive"].includes(values.variant))throw Error("Unknown variant");
(async()=>{
  const fingerprint=require("node:crypto").createHash("sha256").update(source+values.limit+String(values.stress)+JSON.stringify(manifest.photos.map(p=>p.image))).digest("hex");
  let saved=[];
  try{const partial=JSON.parse(fs.readFileSync(values.output+".partial"));if(partial.fingerprint===fingerprint)saved=partial.results;}catch{}
  const browser=await chromium.launch({executablePath:values.browser,args:["--no-sandbox","--enable-unsafe-swiftshader"]});
  try{
    const page=await browser.newPage();
    await page.route("**/test-images/*",route=>{
      const name=new URL(route.request().url()).pathname.split("/").at(-1);
      if(!/^\d{3}\.png$/.test(name))return route.abort();
      return route.fulfill({body:fs.readFileSync(path.join(root,name)),contentType:"image/png"});
    });
    await page.route("**/recognition.js",route=>route.fulfill({body:source,contentType:"text/javascript"}));
    await page.exposeFunction("saveBenchmarkBatch",batch=>{
      saved.push(...batch);
      fs.writeFileSync(values.output+".partial",JSON.stringify({fingerprint,results:saved}));
    });
    await page.exposeFunction("benchmarkProgress",n=>process.stderr.write("Evaluated "+n+" photos\n"));
    await page.goto("http://localhost:8766/");
    const rows=manifest.photos.filter(row=>geometry[row.details.photoId]).slice(0,Number(values.limit));
    const evaluated=await page.evaluate(async({rows,geometry,stress,skip})=>{
      const {fromBox}=await import("/recognition.js");
      const results=[];
      for(const row of rows.slice(skip)){
        const bitmap=await createImageBitmap(await(await fetch("/test-images/"+row.image)).blob());
        const start=performance.now();
        const face=await fromBox(bitmap,geometry[row.details.photoId].box,{cache:false});
        results.push({image:row.image,name:row.details.name,width:bitmap.width,height:bitmap.height,
          face,ms:performance.now()-start});
        if(stress && results.length+skip<=12 && face){
          const half=await createImageBitmap(bitmap,{resizeWidth:Math.max(1,Math.round(bitmap.width*.75)),resizeHeight:Math.max(1,Math.round(bitmap.height*.75))});
          const changed=await fromBox(half,geometry[row.details.photoId].box,{cache:false});
          const resize=([x,y])=>[x*bitmap.width/half.width,y*bitmap.height/half.height];
          results.at(-1).rescaled=changed?{...changed,points:changed.points.map(resize),
            features:changed.features?Object.fromEntries(Object.entries(changed.features).map(([k,v])=>[k,v.map(resize)])):null}:null;
          half.close();
        }
        bitmap.close();
        await window.saveBenchmarkBatch([results.at(-1)]);
        if((results.length+skip)%25===0)await window.benchmarkProgress(results.length+skip);
      }
      let cacheProbe=null;
      if(stress && results.some(r=>r.face)){
        const row=results.find(r=>r.face);
        const bitmap=await createImageBitmap(await(await fetch("/test-images/"+row.image)).blob());
        const catalogRow=rows.find(r=>r.image===row.image);
        const box=geometry[catalogRow.details.photoId].box;
        const begin=performance.now(),cold=await fromBox(bitmap,box);
        const coldMs=performance.now()-begin;
        const again=performance.now(),warm=await fromBox(bitmap,box);
        cacheProbe={coldMs,warmMs:performance.now()-again,identical:JSON.stringify(cold)===JSON.stringify(warm)};
        bitmap.close();
      }
      if(stress){
        let falseAccepts=0;
        for(const pattern of ["black","stripes","gray"]){
          const c=document.createElement("canvas");c.width=c.height=160;
          const ctx=c.getContext("2d");ctx.fillStyle=pattern==="black"?"black":"#888";ctx.fillRect(0,0,160,160);
          if(pattern==="stripes")for(let x=0;x<160;x+=12){ctx.fillStyle="#333";ctx.fillRect(x,0,4,160);}
          const empty=await createImageBitmap(c);
          if(await fromBox(empty,[.25,.25,.5,.5],{cache:false}))falseAccepts++;
          empty.close();
        }
        await window.benchmarkProgress("negative controls, false accepts "+falseAccepts);
        results.negativeControls={tested:3,falseAccepts};
      }
      return {results,negativeControls:results.negativeControls,cacheProbe};

    },{rows,geometry,stress:values.stress,skip:saved.length});
    const result=saved;
    const sorted=result.map(x=>x.ms).sort((a,b)=>a-b);
    const summary={variant:values.variant,evaluated:result.length,accepted:result.filter(r=>r.face).length,
      medianMs:sorted[Math.floor(sorted.length/2)],totalMs:sorted.reduce((a,b)=>a+b,0)};
    if(values.labels){
      const {alignmentFitness,overlapFitness}=await import("../face-geometry.mjs");
      const labels=JSON.parse(fs.readFileSync(values.labels));
      const errors=[],costs=[];
      for(const row of result){
        const label=labels.find(x=>x.image===row.image);
        if(label){
          const cost=row.face?Math.min(1,alignmentFitness(label.points,row.face.points).eyeError):1;
          costs.push(cost);
          if(row.face)errors.push(cost);
        }
      }
      summary.manuallyLabeled=labels.length;summary.labeledAccepted=errors.length;
      summary.labeledLoss=costs.reduce((a,b)=>a+b,0)/Math.max(1,costs.length);
      summary.medianEyeError=errors.sort((a,b)=>a-b)[Math.floor(errors.length/2)]??null;
    }
    const {alignmentFitness,overlapFitness}=await import("../face-geometry.mjs");
    if(values.stress){
      const drifts=result.filter(r=>r.rescaled).map(r=>alignmentFitness(r.face.points,r.rescaled.points).eyeError).sort((a,b)=>a-b);
      summary.scaleStabilityEvaluated=drifts.length;
      const residuals=result.filter(r=>r.rescaled).map(r=>overlapFitness(r.face,r.rescaled).error).filter(v=>v!==null);
      summary.meanFeatureDrift=residuals.length?residuals.reduce((a,b)=>a+b,0)/residuals.length:null;
      summary.negativeControls=evaluated.negativeControls;
      summary.cacheProbe=evaluated.cacheProbe;
      summary.medianScaleDrift=drifts[Math.floor(drifts.length/2)]??null;
    }
    fs.writeFileSync(values.output,JSON.stringify({summary,results:result},null,2));
    console.log(JSON.stringify(summary));
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
