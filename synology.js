import {isRawPhoto} from "./photo-formats.mjs";
import {prepareMosaic,setMosaicAlbum,markMosaicLoading} from "./mosaic.js";
import {sourceResolution,meetsVideoResolution,highlightBudget} from "./photo-quality.mjs";
import {personFaceRegion} from "./face-identity.mjs";
import {nasPhotoUrl} from "./nas-links.mjs";
import {reportTask,finishTask,showStatus} from "./activity.js";
import {setConnectionState,showStep} from "./workflow.js";
import {cacheRead,cacheWrite,cachedValue,groupKey,registerGroup,trimCache} from "./library-cache.mjs";
import {PersonLibrary} from "./library-session.mjs";
import {renderPeople} from "./person-picker.js";
import {describe} from "./highlights.mjs";
import {autoPick,configureHighlightBudget} from "./studio.js";
import {fromBox,targetRegion} from "./recognition.js";
export function setupImport(loadPhotos, debug) {
  const panel = document.querySelector("#synology");
  const form = document.querySelector("#connection");
  const session = document.querySelector("#session");
  const people = document.querySelector("#people");
  const message = document.querySelector("#nas-status");
  const importButton = document.querySelector("#import");
  let nas, team, sid, connectionId, account, source, library, preparedPerson, runController, refreshTimer;
  let personVersion=0,activeRuns=0,preparedKeys=new Set(),semanticPreferred=new Set();
  function queuePreparation(){
    clearTimeout(refreshTimer);runController?.abort();
    if(!library||!people.value)return false;
    importButton.hidden=true;
    document.getElementById('exportMovie').disabled=true;
    if(document.getElementById('project-mode').value==='mosaic')markMosaicLoading();
    refreshTimer=setTimeout(()=>run(prepareFilm,{lock:false}),180);return true;
  }
  const lifetime=new AbortController();
  window.addEventListener("pagehide",()=>lifetime.abort(),{once:true});
  panel.hidden = false;

  async function request(operation, image = false, signal) {
    lifetime.signal.throwIfAborted();
    const response = await fetch("/api/synology", {
      method: "POST",
      cache: "no-store",
      credentials: "same-origin", signal:signal?AbortSignal.any([signal,lifetime.signal]):lifetime.signal,
      headers: {"Content-Type":"application/json"},
      body: JSON.stringify({nas, team, connection_id:connectionId, operation})
    });
    if (image && response.status === 404) return null;
    if (!response.ok) {
      const error = new Error(await response.text());
      error.sessionExpired = response.status === 401;
      throw error;
    }
    return image ? response.blob() : response.json();
  }

  async function run(action,{lock=true}={}) {
    activeRuns++;
    if(lock){panel.inert=true;session.inert=true;reportTask('connection','Checking your Synology connection …',null,null,{priority:40});}
    try { await action(); }
    catch (error) {
      if(error.name==="AbortError")return;
      if(!library?.task){finishTask('catalog');finishTask('preview-cache');}
      if (error.sessionExpired) forgetSession();
      message.textContent = error.message;
      if(library&&people.value){importButton.hidden=false;importButton.disabled=false;}
      showStatus(error.message,{error:true});
      debug.log(error.message);
    }
    finally { activeRuns--;if(!activeRuns)debug.finish();if(lock){panel.inert=false;session.inert=false;finishTask('connection');} }
  }

  // Migrate away from browser-held session tokens.
  try { sessionStorage.removeItem("gaudo.synology.tabSession");localStorage.removeItem("gaudo.synology.connection"); } catch {}
  function forgetSession() {
    clearTimeout(refreshTimer);
    window.dispatchEvent(new Event('gaudo:libraryreset'));
    finishTask('catalog');finishTask('preview-cache');finishTask('film');
    sid = undefined;library?.abort();library=null;runController?.abort();personVersion++;
    people.replaceChildren();
    session.hidden = true;
    form.hidden = false;
    setConnectionState({connected:false});
  }

  async function loadPeople() {
    importButton.disabled = true;
    people.replaceChildren();
    for (let offset = 0;; offset += 100) {
      const {list} = await request({kind:"people", offset});
      if (!Array.isArray(list)) throw Error("DSM did not return a list of people.");
      for (const person of list) {
        const option=new Option(person.name || ("Unnamed person " + person.id),person.id);
        if(Number.isSafeInteger(person.item_count))option.dataset.count=person.item_count;
        people.add(option);
      }
      if (list.length < 100) break;
    }
    const available=people.length>0;
    if(available){
      const prompt=new Option("Choose a person","");
      prompt.disabled=true;
      people.add(prompt,0);
      people.selectedIndex=0;
    }
    importButton.disabled=true;
    renderPeople();
    setConnectionState({connected:true,verified:true,nas,team,account,source},{advance:true});
    message.textContent=available?"Synology connected. Choose the person for your film.":"Connected, but no people were found in this space. Check that face recognition is set up in Synology Photos.";

  }

  async function connectionStatus(){
    const response=await fetch("/api/connection",{method:"POST",cache:"no-store",signal:lifetime.signal});
    if(!response.ok)throw Error(await response.text());
    return response.json();
  }
  async function restoreSession(saved) {
    nas=saved.nas;team=saved.team;account=saved.account;source=saved.source;connectionId=saved.connection_id;sid=crypto.randomUUID();
    form.elements.nas.value=source||nas;form.elements.account.value=account;
    form.elements.space.value=team?"team":"personal";
    setConnectionState({...saved,verified:false});
    message.textContent="Checking your saved Synology connection …";
    if(source && (!/^https?:/.test(source) || source.includes("quickconnect.to"))) {
      const refreshed=await fetch("/api/connection/refresh",{method:"POST",signal:lifetime.signal});
      if(!refreshed.ok)throw Error(await refreshed.text());
      nas=(await refreshed.json()).nas;
    }
    await loadPeople();
  }
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const fields=form.elements;
      nas=fields.nas.value.trim();source=nas;team=fields.space.value==="team";account=fields.account.value.trim();
      message.textContent="Connecting to Synology Photos …";
      const login=request({kind:"login",account,password:fields.password.value,otp:fields.otp.value.trim()});
      fields.password.value=fields.otp.value="";
      const connected=await login;
      if(!connected.connected)throw Error("Synology did not confirm a connection.");
      nas=connected.nas;source=connected.source;connectionId=connected.connection_id;sid=crypto.randomUUID();
      setConnectionState({...connected,verified:false});
      await loadPeople();
    });
  };
  document.querySelector("#retry-connection").onclick=()=>run(async()=>{
    const response=await fetch("/api/connection/refresh",{method:"POST",signal:lifetime.signal});
    if(!response.ok)throw Error(await response.text());
    await restoreSession(await response.json());
  });
  function updateRecommendation(rows=[]){
    if(document.getElementById('mode').value!=='auto')return;
    const quality=document.getElementById('photoQuality').value,scale=Number(document.getElementById('exportScale').value);
    const eligible=debug.candidates(rows).filter(item=>!isRawPhoto(item)).filter(item=>quality==='allow'||(quality==='source'?meetsVideoResolution(sourceResolution(item),scale):Boolean(sourceResolution(item))));
    configureHighlightBudget(eligible);
  }
  people.onchange=()=>{
    clearTimeout(refreshTimer);
    finishTask('catalog');finishTask('preview-cache');finishTask('film');
    runController?.abort();library?.abort();personVersion++;
    importButton.disabled=true;document.getElementById('refresh-library').disabled=!people.value;preparedPerson=null;preparedKeys.clear();
    semanticPreferred.clear();debug.reset();window.dispatchEvent(new Event('gaudo:libraryreset'));
    if(!people.value)return;
    const selected=people.selectedOptions[0],person=people.value,version=personVersion;
    document.getElementById('workspace-person-name').textContent=selected.text;
    importButton.hidden=true;
    const group=groupKey({source:source||nas,account,team,person});
    const expected=selected.dataset.count?Number(selected.dataset.count):undefined;
    const sessionId=sid;
    library=new PersonLibrary({group,expected,
      request:(operation,image,signal)=>{if(sid!==sessionId)throw new DOMException('Connection changed','AbortError');return request({...operation,person_id:Number(person)},image,signal);},
      progress:({cached,loaded,total,offline,complete,phase,updating})=>{
        if(version!==personVersion)return;
        const key=phase==='previews'?'preview-cache':'catalog';
        if(cached||offline||complete){finishTask(key);if(cached)showStatus(loaded.toLocaleString('en')+' catalog entries loaded from local cache'+(offline?' · NAS currently unavailable':'.'));return;}
        const label=(phase==='previews'?'Opening photo previews':phase==='check'?'Checking catalog changes on NAS':updating?'Updating catalog from NAS':'Building local catalog')+' · '+loaded.toLocaleString('en')+' / '+total.toLocaleString('en')+' photos';
        reportTask(key,label,loaded,total,{priority:phase==='previews'?10:20});
      }
    });
    const selectedLibrary=library;
    run(async()=>{
      await registerGroup(group,selected.text,{source:source||nas,account,team});
      const rows=await selectedLibrary.catalog();
      if(version!==personVersion)return;
      finishTask('catalog');updateRecommendation(rows);
      window.dispatchEvent(new CustomEvent('gaudo:libraryready',{detail:{rows,library:selectedLibrary,group,personName:selected.text}}));
      setMosaicAlbum({rows,allRows:rows,personName:selected.text,library:selectedLibrary,group,request:(operation,image,signal)=>selectedLibrary.request(operation,image,signal),signal:selectedLibrary.controller.signal,nas,team});
      const usable=rows.filter(row=>!isRawPhoto(row)).length;document.getElementById('photo-format-summary').textContent=(rows.length-usable).toLocaleString('en')+' RAW photos ignored. Camera RAW files are never used.';
      importButton.disabled=usable<2;
      message.textContent=rows.length.toLocaleString('en')+' photos available for '+selected.text+'. Loading your selection automatically …';
      selectedLibrary.prefetch(rows.filter(row=>!isRawPhoto(row)),6).catch(error=>{if(version!==personVersion)return;finishTask('preview-cache');if(error.sessionExpired){forgetSession();message.textContent=error.message;}});
      queuePreparation();
    },{lock:false});
  };
  document.getElementById('refresh-library').onclick=()=>run(async()=>{
    if(!library)return;
    const selectedLibrary=library,version=personVersion;
    selectedLibrary.faceRefresh=Date.now();preparedPerson=null;preparedKeys.clear();
    await selectedLibrary.catalog({refresh:true});
    if(version===personVersion)queuePreparation();
  },{lock:false});
  window.addEventListener('gaudo:cacheclearing',event=>{
    if(!library || event.detail.group&&event.detail.group!==library.group)return;
    clearTimeout(refreshTimer);library.abort();runController?.abort();library=null;personVersion++;
    finishTask('catalog');finishTask('preview-cache');finishTask('film');
    document.getElementById('person-library-status').textContent='Cache cleared. Select the person again to rebuild it.';
  });
  document.querySelector("#debugDirect").onclick=()=>run(async()=>{
    const button=document.querySelector("#debugDirect"),output=document.querySelector("#debugStatus");
    if(!people.value){output.textContent="Select a Synology person first.";return;}
    const amount=document.querySelector("#debugCount"),seedField=document.querySelector("#debugSeed");
    if(!amount.reportValidity() || !seedField.reportValidity())return;
    button.disabled=true;
    try{
      const from=document.querySelector("#fromDate").value,to=document.querySelector("#toDate").value;
      if(from && to && from>to)throw Error("Invalid date range.");
      const base={kind:"items",person_id:Number(people.value),offset:0,limit:1,filtered:true,
        from_time:from?Math.floor(new Date(from+"T00:00:00").getTime()/1000):null,
        to_time:to?Math.floor(new Date(to+"T23:59:59").getTime()/1000):null};
      output.textContent="Counting eligible person photos …";
      const total=Number((await request({...base,count_only:true})).count);
      if(!Number.isSafeInteger(total) || total<1)throw Error("No eligible photos returned by Synology.");
      const seed=Number(seedField.value)>>>0,wanted=Math.min(total,Number(amount.value)),offsets=new Set();
      let state=seed;
      // Sparse sampling without reading the catalog.
      const swaps=new Map();
      for(let i=0;i<wanted;i++){
        state=(Math.imul(state,1664525)+1013904223)>>>0;
        const remaining=total-i,j=Math.floor(state/4294967296*remaining);
        offsets.add(swaps.get(j)??j);
        swaps.set(j,swaps.get(remaining-1)??remaining-1);
      }
      let saved;
      const samples=[],seen=new Set();
      let completed=0;
      for(const offset of offsets){
        output.textContent="Loading random photo "+(completed+1)+" of "+wanted;
        debug.stage(output.textContent,completed,wanted);
        const item=(await request({...base,offset})).list?.[0];
        if(!item || seen.has(item.id))throw Error("The album changed during sampling. Try again.");
        if(isRawPhoto(item)){debug.log('Skipped RAW photo: '+item.filename);continue;}
        seen.add(item.id);
        const thumb=item.additional?.thumbnail;
        let blob;
        for(const size of ["m","sm","xl"]){
          if(["none","converting"].includes(thumb?.[size]))continue;
          blob=await request({kind:"image",id:Number(thumb?.unit_id??item.id),cache_key:String(thumb?.cache_key??""),size},true);
          if(blob)break;
        }
        if(!blob)throw Error("Preview unavailable for "+item.filename);
        const bitmap=await createImageBitmap(blob);
        try{
          let region=targetRegion(item,people.value),catalogRegion;
          if(!region){
            const response=await fetch("/api/synopticon/faces",{method:"POST",signal:lifetime.signal,
              headers:{"Content-Type":"application/json"},body:JSON.stringify({
                space:team?"shared":"personal",person_id:Number(people.value),photo_ids:[item.id]})});
            if(response.ok){
              catalogRegion=(await response.json())[String(item.id)];
              region=catalogRegion?.box;
            }
          }
          const face=region?await fromBox(bitmap,region):null;
          const canvas=document.createElement("canvas");
          canvas.width=bitmap.width;canvas.height=bitmap.height;
          canvas.getContext("2d").drawImage(bitmap,0,0);
          const png=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
          samples.push({bytes:Array.from(new Uint8Array(await png.arrayBuffer())),details:{
            name:item.filename,taken:Number(item.time)*1000,photoId:item.id,
            width:bitmap.width,height:bitmap.height,region,points:face?.points,
            measured:Boolean(face),source:face?.source,catalogRegion,additional:item.additional
          }});
        }finally{bitmap.close();}
        completed++;
        const response=await fetch("/api/debug/package",{method:"POST",signal:lifetime.signal,
          headers:{"Content-Type":"application/json"},body:JSON.stringify({seed,token:saved?.token,
            settings:{source:"Direct Synology sample",personId:Number(people.value),total,from,to},photos:samples})});
        if(!response.ok)throw Error(await response.text());
        saved=await response.json();samples.length=0;
      }
      output.textContent=saved.count+" random photos from "+total+" eligible photos saved in "+saved.path;
    }catch(error){output.textContent=error.message;}finally{button.disabled=false;}
  });
  async function prepareFilm(){
    if(!people.value||!library)throw Error('Choose a person first.');
    runController?.abort();runController=new AbortController();
    const signal=runController.signal,selectedLibrary=library,version=personVersion,person=people.value;
    const current=()=>{signal.throwIfAborted();if(version!==personVersion)throw new DOMException('Person changed','AbortError');};
    const group=selectedLibrary.group;
    debug.stage('Opening your local photo catalog …');
    const fullCatalog=await selectedLibrary.catalog();current();
    const catalog=fullCatalog.filter(row=>!isRawPhoto(row));
    document.getElementById('photo-format-summary').textContent=(fullCatalog.length-catalog.length).toLocaleString('en')+' RAW photos ignored. Camera RAW files are never used.';
    debug.updateCatalog(catalog);
    if(document.getElementById('project-mode').value==='mosaic'){
      debug.finish();await prepareMosaic({rows:debug.candidates(catalog),allRows:catalog,personName:people.selectedOptions[0]?.text,library:selectedLibrary,group,request,signal,nas,team});current();preparedPerson=person;return;
    }
    let candidates=debug.candidates(catalog),mode=document.getElementById('mode').value;
    const quality=document.getElementById('photoQuality').value,scale=Number(document.getElementById('exportScale').value);
    if(quality!=='allow'){const before=candidates.length;candidates=candidates.filter(item=>quality==='source'?meetsVideoResolution(sourceResolution(item),scale):Boolean(sourceResolution(item)));debug.log((before-candidates.length)+' photos excluded by original resolution or missing dimensions');}
    if(candidates.length<2){debug.reselect();message.textContent='Choose a date range and quality setting with at least two matching photos.';return;}
    const preferred=candidates.filter(item=>semanticPreferred.has(Number(item.id)));
    const target=mode==='auto'?configureHighlightBudget(candidates):0;
    const budget=mode==='auto'?highlightBudget(document.getElementById('storyCount').valueAsNumber>0?Math.floor(document.getElementById('storyCount').valueAsNumber):target,3):Infinity;
    if(mode==='auto'&&candidates.length>Math.max(600,budget)){
      const sample=new Map(),sampleCount=Math.max(600,budget),blocks=Math.ceil(sampleCount/6);
      for(let block=0;block<blocks;block++){
        const offset=Math.round(block*Math.max(0,candidates.length-6)/Math.max(1,blocks-1));
        for(const row of candidates.slice(offset,offset+6))sample.set(row.id,row);
      }
      for(const row of preferred)sample.set(row.id,row);
      candidates=[...sample.values()];
      debug.log('Scene analysis: '+candidates.length+' samples from '+catalog.length+' catalog photos');
    }
    if(mode==='auto'&&candidates.length>60){
      for(let offset=0;offset<candidates.length;offset+=4){
        current();
        await Promise.all(candidates.slice(offset,offset+4).map(async item=>{
          if(item.feature)return;
          item.feature=await cachedValue(group,'scene-v2',JSON.stringify([item.id,item.additional?.thumbnail?.cache_key]),async()=>{
            for(const size of ['sm','m']){
              if(['none','converting'].includes(item.additional?.thumbnail?.[size]))continue;
              const blob=await selectedLibrary.preview(item,size);if(!blob)continue;
              const bitmap=await createImageBitmap(blob);try{return describe(bitmap);}finally{bitmap.close();}
            }
          });
        }));
        debug.stage('Comparing scenes · '+Math.min(candidates.length,offset+4)+' / '+candidates.length,Math.min(candidates.length,offset+4),candidates.length);
      }
      const selected=new Map(autoPick(candidates.filter(row=>row.feature),document.getElementById('cutStyle').value,3).map(row=>[row.id,row]));for(const row of preferred)selected.set(row.id,row);candidates=[...selected.values()];
    }
    current();
    const keys=new Set(candidates.map(item=>JSON.stringify([item.id,item.additional?.thumbnail?.cache_key])));
    if(preparedPerson===person&&[...keys].every(key=>preparedKeys.has(key))){debug.reselect();return;}
    const selected=[],regions=[];
    for(const [index,item] of candidates.entries()){
      current();const thumb=item.additional?.thumbnail;let blob;
      for(const size of ['m','sm','xl']){
        if(['none','converting'].includes(thumb?.[size]))continue;
        blob=await selectedLibrary.preview(item,size);if(blob)break;
      }
      current();if(!blob)continue;
      const file=new File([blob],item.filename||'Photo '+item.id);
      file.synologyUrl=nasPhotoUrl(nas,team,item.id);file.sourceResolution=sourceResolution(item);
      file.semanticLabels=(await cacheRead(group,'semantic-labels-v1',JSON.stringify([item.id,item.additional?.thumbnail?.cache_key])))?.labels;
      file.nasMetadata={description:item.additional?.description,tags:item.additional?.tag,address:item.additional?.address,gps:item.additional?.gps};
      file.taken=item.taken;file.storyId=JSON.stringify([group,item.id,thumb?.cache_key]);file.cacheGroup=group;file.cacheKey=JSON.stringify([item.id,thumb?.cache_key]);
      const sessionSid=sid;
      file.loadOriginal=async(signal)=>{if(sid!==sessionSid)throw Error('The Synology connection changed. Reload this person.');return request({kind:'original',id:item.id},true,signal);};
      file.exportSources=(width,height)=>{
        const load=operation=>async(signal)=>{if(sid!==sessionSid)throw Error('The Synology connection changed. Reload this person before exporting.');return request(operation,true,signal);};
        const original=load({kind:'original',id:item.id}),xl=load({kind:'image',id:Number(thumb?.unit_id??item.id),cache_key:String(thumb?.cache_key??''),size:'xl'});
        return ['none','converting'].includes(thumb?.xl)?[original]:Math.max(width,height)<=1600?[xl,original]:[original,xl];
      };
      file.loadFaceRegions=async()=>{
        if(sid!==sessionSid)throw Error('The Synology connection changed. Reload this person.');
        return (await request({kind:'faces',id:item.id})).list;
      };
      // Read the face-level identity from DSM; album membership alone cannot identify a face.
      let region;
      try {
        const identityKey=JSON.stringify([item.id,thumb?.cache_key]);
        let saved=await cacheRead(group,'identity-v1',identityKey);
        if(!saved || saved.fetched<(selectedLibrary.faceRefresh||0) || Date.now()-saved.fetched>15*60*1000){
          saved={fetched:Date.now(),data:await request({kind:'faces',id:item.id},false,signal)};
          await cacheWrite(group,'identity-v1',identityKey,saved);
        }
        const faces=saved.data;file.nasFaces=faces.list;
        region=personFaceRegion(faces.list,person);
      } catch(error) {
        current();
        if(error.sessionExpired)throw error;
        debug.log(file.name+' · NAS face positions unavailable; checking saved catalog');
      }
      selected.push(file);regions.push(region);
      debug.stage('Preparing photo '+(index+1)+' / '+candidates.length,index+1,candidates.length);
    }
    if(selected.length<2)throw Error('At least two matching photos are needed in this date range.');
    const missing=regions.flatMap((region,index)=>region?[]:[index]);
    // Synology is authoritative; consult an optional local Synopticon catalog only for missing boxes.
    if(missing.length){
      try{
        const response=await fetch('/api/synopticon/faces',{method:'POST',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({space:team?'shared':'personal',person_id:Number(person),photo_ids:missing.map(index=>JSON.parse(selected[index].cacheKey)[0])})});
        if(response.ok){const known=await response.json();missing.forEach(index=>{regions[index]=known[String(JSON.parse(selected[index].cacheKey)[0])]||regions[index];});}
      }catch(error){current();debug.log('Optional local face catalog unavailable');}
    }
    current();
    if(await loadPhotos(selected,regions,signal)){
      current();preparedPerson=person;preparedKeys=keys;
      message.textContent=selected.length+' photos prepared from your local catalog. Date and music changes reuse cached data.';
      const limit=Number(document.getElementById('cache-limit').value)||512;
      trimCache(limit*1024*1024).catch(()=>{});
    }
  }
  importButton.onclick=()=>queuePreparation();
  document.querySelector("#logout").onclick=()=>run(async()=>{
    await request({kind:"logout"});
    forgetSession();
    message.textContent="Connection removed from this device. You can connect your NAS again.";
    showStep("connection");
  });
  run(async()=>{
    const saved=await connectionStatus();
    if(saved.connected)await restoreSession(saved);
  }).finally(()=>debug.ready());
  window.addEventListener('gaudo:musicchange',()=>semanticPreferred.clear());
  window.addEventListener('gaudo:semanticreset',()=>semanticPreferred.clear());
  window.addEventListener('gaudo:semanticselection',event=>{
    if(!library||event.detail.group!==library.group)return;
    semanticPreferred=new Set(event.detail.keys.flatMap(key=>{try{const [group,id]=JSON.parse(key);return group===library.group?[Number(id)]:[];}catch{return [];}}));
    if(document.getElementById('project-mode').value==='movie')run(prepareFilm,{lock:false});
  });
  window.addEventListener('gaudo:projectchange',()=>{runController?.abort();preparedPerson=null;preparedKeys.clear();queuePreparation();});
  return {refresh(){
    updateRecommendation(library?.rows||[]);
    if(!library||!people.value)return false;
    return queuePreparation();
  }};
}
