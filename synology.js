import {cachedFeature} from "./photo-cache.mjs";
import {describe} from "./highlights.mjs";
import {autoPick} from "./studio.js";
import {fromBox,targetRegion} from "./recognition.js";
export function setupImport(loadPhotos, files, debug) {
  const panel = document.querySelector("#synology");
  const form = document.querySelector("#connection");
  const session = document.querySelector("#session");
  const people = document.querySelector("#people");
  const message = document.querySelector("#nas-status");
  const importButton = document.querySelector("#import");
  let nas, team, sid;
  const lifetime=new AbortController();
  window.addEventListener("pagehide",()=>lifetime.abort(),{once:true});
  const preferenceKey = "gaudo.synology.connection";
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey));
    if (typeof saved?.nas === "string" && typeof saved?.account === "string") {
      form.elements.nas.value = saved.nas;
      form.elements.account.value = saved.account;
    }
  } catch {
    // The form also works when browser storage is unavailable.
  }
  panel.hidden = false;

  async function request(operation, image = false, signal) {
    lifetime.signal.throwIfAborted();
    const response = await fetch("/api/synology", {
      method: "POST",
      cache: "no-store",
      credentials: "omit", signal:signal?AbortSignal.any([signal,lifetime.signal]):lifetime.signal,
      headers: {"Content-Type":"application/json"},
      body: JSON.stringify({nas, team, sid, operation})
    });
    if (image && response.status === 404) return null;
    if (!response.ok) {
      const error = new Error(await response.text());
      error.sessionExpired = response.status === 401;
      throw error;
    }
    return image ? response.blob() : response.json();
  }

  async function run(action) {
    panel.inert = true;
    files.disabled = true;
    try { await action(); }
    catch (error) {
      if (error.sessionExpired) forgetSession();
      message.textContent = error.message;
      debug.log(error.message);
    }
    finally { debug.finish();panel.inert = false; files.disabled = false; }
  }

  const sessionKey = "gaudo.synology.tabSession";
  function forgetSession() {
    try { sessionStorage.removeItem(sessionKey); } catch {}
    sid = undefined;
    people.replaceChildren();
    session.hidden = true;
    form.hidden = false;
  }

  async function loadPeople() {
    form.hidden = true;
    session.hidden = false;
    importButton.disabled = true;
    people.replaceChildren();
    for (let offset = 0;; offset += 100) {
      const {list} = await request({kind:"people", offset});
      if (!Array.isArray(list)) throw Error("DSM did not return a list of people.");
      for (const person of list) {
        const option=new Option(person.name || ("Unbenannte Person " + person.id),person.id);
        if(Number.isSafeInteger(person.item_count))option.dataset.count=person.item_count;
        people.add(option);
      }
      if (list.length < 100) break;
    }
    const available=people.length>0;
    if(available){
      const prompt=new Option("Person auswählen","");
      prompt.disabled=true;
      people.add(prompt,0);
      people.selectedIndex=0;
    }
    importButton.disabled=true;
    message.textContent=available?"Wähle die Person für deinen Film.":"In diesem Bereich wurden keine Personen gefunden.";

  }

  async function restoreSession(saved) {
    openSteps();
    nas = saved.nas;
    sid = saved.sid;
    team = saved.team === true;
    form.elements.nas.value = nas;
    form.elements.account.value = saved.account || "";
    form.elements.space.value = team ? "team" : "personal";
    message.textContent = "DSM-Sitzung wird geladen …";
    await loadPeople();
  }

  form.onsubmit = event => {
    event.preventDefault();
    run(async () => {
      const fields = form.elements;
      nas = fields.nas.value.trim();
      team = fields.space.value === "team";
      message.textContent = "Verbindung zu Synology Photos wird aufgebaut …";
      const account = fields.account.value;
      const login = request({kind:"login", account, password:fields.password.value, otp:fields.otp.value.trim()});
      fields.password.value = fields.otp.value = "";
      sid = (await login).sid;
      if (!sid) throw Error("DSM did not return a session.");
      try {
        localStorage.setItem(preferenceKey, JSON.stringify({nas, account}));
      } catch {
        // Storage is optional for the import.
      }
      try { sessionStorage.setItem(sessionKey, JSON.stringify({nas, account, team, sid})); } catch {}
      await loadPeople();
    });
  };

  people.onchange=()=>{
    importButton.disabled=!people.value;
    message.textContent=people.value?"Person ausgewählt. Klicke auf Fotos laden.":"";
  };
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
  importButton.onclick = () => run(async () => {
    if(!people.value)throw Error("Wähle zuerst eine Person.");
    const countField = document.querySelector("#photo-count");
    const count = countField.valueAsNumber;
    if (!countField.validity.valid || !Number.isSafeInteger(count)) {
      throw Error("Gib eine ganze Zahl ab 2 ein.");
    }
    debug.clear();
    debug.log("Import started · Person "+people.value+" · "+count+" photos");
    debug.stage("Fotoindex mit Synology abgleichen und Zeitraum prüfen …");
    const selected = [];
    const regions = [];
    const selectedIds = [];
    const seen = new Set();
    let skipped = 0;
    const catalog=[];
    const mode=document.querySelector("#mode").value,descending=mode==="recent";
    const from=document.querySelector("#fromDate").value,to=document.querySelector("#toDate").value;
    if(from && to && from>to)throw Error("Das Enddatum muss am oder nach dem Startdatum liegen.");
    const lower=from?new Date(from+"T00:00:00").getTime()/1000:null;
    let upper=to?new Date(to+"T23:59:59").getTime()/1000:null;
    if(descending)upper=Math.min(upper??Infinity,Math.floor(new Date().setHours(23,59,59,999)/1000));
    const budget=["manual","auto"].includes(mode)?null:count*(mode==="spread" && document.querySelector("#diverse").checked?4:1);
    const pageSize=Math.min(100,budget??100);
    const page=async(offset,indexed=false,limit=pageSize,filtered=false,count_only=false)=>request({kind:"items",person_id:Number(people.value),
      offset,limit,descending,indexed,filtered,count_only,from_time:lower,to_time:upper,candidate_limit:budget,
      expected:Number(people.selectedOptions[0]?.dataset.count)||null});
    let result=await page(0,true),offset=0;
    debug.log(result.indexed?"Date selection from verified local index":"Date selection from DSM");
    const before=t=>t>0 && (descending?upper!==null && t>upper:lower!==null && t<lower);
    const past=t=>t>0 && (descending?lower!==null && t<lower:upper!==null && t>upper);
    if(!result.indexed && (budget!==null || mode==="auto")){
      debug.stage("Synology zählt die Fotos dieser Person im Zeitraum …");
      try{
        const total=Number((await page(0,false,1,true,true)).count);
        if(!Number.isSafeInteger(total) || total<0)throw Error("Ungültige Trefferzahl");
        const wanted=Math.min(total,budget??total),rows=[];
        // Read small groups across the entire filtered album, including both ends.
        const groups=mode==="spread" && wanted<total ? Math.ceil(wanted/5) : Math.ceil(wanted/100);
        for(let g=0;g<groups;g++){
          const first=Math.floor(g*wanted/groups),limit=Math.floor((g+1)*wanted/groups)-first;
          const skip=mode==="spread" && groups>1?Math.round(g*(total-wanted)/(groups-1)):0;
          debug.stage(total+" Fotos im Zeitraum · Auswahl zusammenstellen: "+rows.length+" von "+wanted,rows.length,wanted);
          const batch=(await page(first+skip,false,limit,true)).list;
          if(!Array.isArray(batch) || batch.length!==limit || batch.some(item=>before(item.time)||past(item.time)))
            throw Error("DSM-Filter liefert abweichende Ergebnisse");
          rows.push(...batch);
        }
        if(new Set(rows.map(item=>item.id)).size!==wanted)throw Error("Doppelte Ergebnisse im DSM-Filter");
        result={list:rows,indexed:true};
      }catch(error){
        if(error.sessionExpired || lifetime.signal.aborted)throw error;
        debug.log("DSM-Zeitraumfilter nicht verfügbar: "+error.message);
        debug.stage("DSM-Zeitraumfilter nicht verfügbar · Katalog wird durchsucht");
      }
    }
    if(!result.indexed && result.list.length===pageSize && before(result.list.at(-1).time)){
      // Seek to the first relevant page using one metadata record per probe.
      let probes=0;
      const earlier=async pageNumber=>{
        debug.stage("Zeitraum im Synology-Katalog suchen · Stichprobe "+(++probes));
        const probe=await page((pageNumber+1)*pageSize-1,false,1);
        return probe.list.length && before(probe.list[0].time);
      };
      let low=0,high=1;
      while(await earlier(high)){low=high;high*=2;}
      while(high-low>1){
        const mid=Math.floor((low+high)/2);
        if(await earlier(mid))low=mid;else high=mid;
      }
      offset=high*pageSize;result=await page(offset);
    }
    for(;;){
      const {list,indexed}=result;
      if(!Array.isArray(list))throw Error("DSM did not return a photo list.");
      const previous=seen.size;
      for(const item of list)if(!seen.has(item.id)){
        seen.add(item.id);
        if(!before(item.time) && !past(item.time))catalog.push({...item,taken:Number(item.time)*1000});
      }
      if(indexed || list.length<pageSize || seen.size===previous || past(list.at(-1)?.time)
         || (descending && debug.candidates(catalog).length>=count))break;
      offset+=list.length;
      debug.stage("Aufnahmedaten lesen · "+seen.size+" Katalogeinträge geprüft · "+catalog.length+" im Zeitraum");
      result=await page(offset);
    }
    let candidates=debug.candidates(catalog);
    if(mode==="auto" && candidates.length>60){
      // Compare small thumbnails before paying for face alignment and larger images.
      const analyzed=[];
      let completed=0;
      for(let offset=0;offset<candidates.length;offset+=4){
        await Promise.all(candidates.slice(offset,offset+4).map(async item=>{
          const thumb=item.additional?.thumbnail;
          const id=Number(thumb?.unit_id??item.id);
          item.feature=await cachedFeature(JSON.stringify([nas,team,item.id,thumb?.cache_key]),async()=>{
            for(const size of ["sm","m","xl"]){
              if(["none","converting"].includes(thumb?.[size]))continue;
              const blob=await request({kind:"image",id,cache_key:String(thumb?.cache_key??""),size},true);
              if(!blob)continue;
              const bitmap=await createImageBitmap(blob);
              try{return describe(bitmap);}finally{bitmap.close();}
            }
          });
          debug.stage("Szenen vergleichen · "+(++completed)+" von "+candidates.length,completed,candidates.length);
        }));
      }
      for(const row of candidates)if(row.feature)analyzed.push(row);
      const finalists=new Set(["balanced","quiet","action"].flatMap(style=>autoPick(analyzed,style,3)));
      candidates=analyzed.filter(row=>finalists.has(row));
    }
    debug.log(catalog.length+" Einträge · "+candidates.length+" previews requested");
    for(const [index,item] of candidates.entries()) {
        debug.stage("Vorschau laden · "+(index+1)+" von "+candidates.length+" · "+(item.filename||item.id),index,candidates.length);
        const thumb = item.additional?.thumbnail;
        const id = Number(thumb?.unit_id ?? item.id);
        let blob;
        for (const size of ["m", "sm", "xl"]) {
          if (thumb?.[size] === "converting" || thumb?.[size] === "none") continue;
          message.textContent = "Lade Foto " + (index + 1) + " von " + candidates.length + " …";
          try {
            blob = await request({kind:"image", id, cache_key:String(thumb?.cache_key ?? ""), size}, true);
          } catch (error) {
            throw Error((item.filename || "Foto " + id) + " · " + error.message);
          }
          if (blob) break;
        }
        if (blob) {
          const file=new File([blob], item.filename || ("Foto " + id));
          file.taken=item.taken;
          file.storyId=JSON.stringify([nas,team,item.id,thumb?.cache_key]);
          const sessionSid=sid;
          file.exportSources=(w,h)=>{
            const load=operation=>async(signal)=>{
              if(sid!==sessionSid)throw Error("DSM session changed");
              return request(operation,true,signal);
            };
            const original=load({kind:"original",id:item.id});
            if(["none","converting"].includes(thumb?.xl))return [original];
            const xl=load({kind:"image",id,cache_key:String(thumb?.cache_key ?? ""),size:"xl"});
            return Math.max(w,h)<=1600?[xl,original]:[original,xl];
          };
          selected.push(file);
          selectedIds.push(item.id);
          debug.log(item.filename+" · Foto ID "+item.id+" · Preview ID "+id+" · loaded");

          regions.push(targetRegion(item, people.value));
        }
        else skipped++;
    }
    const detail = skipped ? " Previews unavailable: " + skipped + "." : "";
    if (selected.length < 2) throw Error("Nur " + selected.length + " Fotos verfügbar. Ein Film braucht mindestens zwei." + detail);
    let targetRegions = [...regions];
    message.textContent = "Gesichtspositionen werden geprüft für " + selectedIds.length + " Fotos …";
    try {
      for(let offset=0;offset<selectedIds.length;offset+=500){
      const batch=selectedIds.slice(offset,offset+500);
      debug.stage("Gesichtspositionen aus dem Katalog abrufen · Fotos "+(offset+1)+" bis "+(offset+batch.length)+" von "+selectedIds.length);
      const response=await fetch("/api/synopticon/faces",{method:"POST",cache:"no-store",credentials:"omit",signal:lifetime.signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({space:team?"shared":"personal",person_id:Number(people.value),photo_ids:batch})});
      if(!response.ok) throw Error("HTTP "+response.status);
      const known=await response.json();
      batch.forEach((id,i)=>{
        const entry=known[String(id)];
        targetRegions[offset+i]=entry ?? regions[offset+i];
        debug.log("Foto ID "+id+" · "+(entry?"Synopticon match · bounding box "+entry.box.map(n=>n.toFixed(3)).join(", "):regions[offset+i]?"DSM face box":"No face box in Synopticon or DSM"));
      });
      }
    } catch(error){ if(lifetime.signal.aborted)throw error;debug.log("Synopticon lookup failed · "+error.message); }
    lifetime.signal.throwIfAborted();
    if (!await loadPhotos(selected, targetRegions.some(Boolean)?targetRegions:regions)) { message.textContent = "Analyse beendet. Details stehen im Aktivitätsprotokoll."; return; }
    message.textContent = selected.length + " Fotos geladen." + detail;
  });
  document.querySelector("#logout").onclick = () => run(async () => {
    const logout = request({kind:"logout"});
    forgetSession();
    await logout;
    message.textContent = "Abgemeldet.";
  });
  const start = document.querySelector("#start-import");
  const steps = document.querySelector("#nas-steps");
  function openSteps() {
    steps.hidden = false;
    start.setAttribute("aria-expanded", "true");
  }
  start.onclick = async () => {
    const countField = document.querySelector("#photo-count");
    if (!countField.disabled && !countField.reportValidity()) return;
    openSteps();
    if (sid && importButton.disabled) await run(loadPeople);
    (form.hidden ? people : form.elements.nas).focus();
  };

  let saved;
  try { saved = JSON.parse(sessionStorage.getItem(sessionKey)); } catch {}
  if (typeof saved?.sid === "string" && saved.sid && typeof saved.nas === "string") {
    run(() => restoreSession(saved));
  }
}
