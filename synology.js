import {targetRegion} from "./recognition.js";
export function setupImport(loadPhotos, files, debug) {
  const panel = document.querySelector("#synology");
  const form = document.querySelector("#connection");
  const session = document.querySelector("#session");
  const people = document.querySelector("#people");
  const message = document.querySelector("#nas-status");
  const importButton = document.querySelector("#import");
  let nas, team, sid;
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
    const response = await fetch("/api/synology", {
      method: "POST",
      cache: "no-store",
      credentials: "omit", signal,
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
    finally { panel.inert = false; files.disabled = false; }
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
        const option=new Option(person.name || ("Unnamed person " + person.id),person.id);
        if(Number.isSafeInteger(person.item_count))option.dataset.count=person.item_count;
        people.add(option);
      }
      if (list.length < 100) break;
    }
    importButton.disabled = !people.length;
    message.textContent = people.length ? "Choose a person and load their photos." : "No people found in this space.";
  }

  async function restoreSession(saved) {
    openSteps();
    nas = saved.nas;
    sid = saved.sid;
    team = saved.team === true;
    form.elements.nas.value = nas;
    form.elements.account.value = saved.account || "";
    form.elements.space.value = team ? "team" : "personal";
    message.textContent = "Restoring your DSM session …";
    await loadPeople();
  }

  form.onsubmit = event => {
    event.preventDefault();
    run(async () => {
      const fields = form.elements;
      nas = fields.nas.value.trim();
      team = fields.space.value === "team";
      message.textContent = "Connecting to Synology Photos …";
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

  importButton.onclick = () => run(async () => {
    const countField = document.querySelector("#photo-count");
    const count = countField.valueAsNumber;
    if (!countField.validity.valid || !Number.isSafeInteger(count)) {
      throw Error("Enter a whole number of at least two photos.");
    }
    debug.clear();
    debug.log("Import started · Person "+people.value+" · "+count+" photos");
    debug.stage("Load photos",0,count);
    const selected = [];
    const regions = [];
    const selectedIds = [];
    const seen = new Set();
    let skipped = 0;
    const catalog=[];
    const descending=document.querySelector("#mode").value==="recent";
    for(let offset=0;;) {
      message.textContent=offset?"Reading DSM catalog · "+offset+" entries":"Checking the local Synopticon capture-date index …";
      const {list,indexed,synced}=await request({kind:"items", person_id:Number(people.value),offset,limit:100,descending,
        indexed:offset===0,expected:Number(people.selectedOptions[0]?.dataset.count)||null});
      if(!offset)debug.log(indexed?"Capture dates from Synopticon SQLite · indexed "+new Date(synced*1000).toLocaleString("en"):"Using live DSM metadata · no matching complete local index");
      if(!Array.isArray(list)) throw Error("DSM did not return a photo list.");
      const previous=seen.size;
      for(const item of list) if(!seen.has(item.id)){
        seen.add(item.id); catalog.push({...item,taken:Number(item.time)*1000});
      }
      offset+=list.length;
      if(indexed || list.length<100 || seen.size===previous || (descending && debug.candidates(catalog).length>=count)) break;
    }
    const candidates=debug.candidates(catalog);
    debug.log(catalog.length+" entries · "+candidates.length+" previews requested");
    for(const item of candidates) {
        const thumb = item.additional?.thumbnail;
        const id = Number(thumb?.unit_id ?? item.id);
        let blob;
        for (const size of ["m", "sm", "xl"]) {
          if (thumb?.[size] === "converting" || thumb?.[size] === "none") continue;
          message.textContent = "Loading photo " + (selected.length + 1) + " of " + candidates.length + " …";
          try {
            blob = await request({kind:"image", id, cache_key:String(thumb?.cache_key ?? ""), size}, true);
          } catch (error) {
            throw Error((item.filename || "Photo " + id) + " · " + error.message);
          }
          if (blob) break;
        }
        if (blob) {
          const file=new File([blob], item.filename || ("Photo " + id));
          file.taken=item.taken;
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
          debug.log(item.filename+" · Photo ID "+item.id+" · Preview ID "+id+" · loaded");
          debug.stage("Load photos "+selected.length+"/"+candidates.length,selected.length,candidates.length);
          regions.push(targetRegion(item, people.value));
        }
        else skipped++;
    }
    const detail = skipped ? " Previews unavailable: " + skipped + "." : "";
    if (selected.length < 2) throw Error("Only " + selected.length + " photos available. A film needs at least two." + detail);
    let targetRegions = [...regions];
    message.textContent = "Checking Synopticon face positions for " + selectedIds.length + " photos …";
    try {
      for(let offset=0;offset<selectedIds.length;offset+=500){
      const batch=selectedIds.slice(offset,offset+500);
      const response=await fetch("/api/synopticon/faces",{method:"POST",cache:"no-store",credentials:"omit",headers:{"Content-Type":"application/json"},body:JSON.stringify({space:team?"shared":"personal",person_id:Number(people.value),photo_ids:batch})});
      if(!response.ok) throw Error("HTTP "+response.status);
      const known=await response.json();
      batch.forEach((id,i)=>{
        const entry=known[String(id)];
        targetRegions[offset+i]=entry ?? regions[offset+i];
        debug.log("Photo ID "+id+" · "+(entry?"Synopticon match · bounding box "+entry.box.map(n=>n.toFixed(3)).join(", "):regions[offset+i]?"DSM face box":"No face box in Synopticon or DSM"));
      });
      }
    } catch(error){ debug.log("Synopticon lookup failed · "+error.message); }
    if (!await loadPhotos(selected, targetRegions.some(Boolean)?targetRegions:regions)) { message.textContent = "Analysis finished. See the activity log for details."; return; }
    message.textContent = selected.length + " photos loaded for editing." + detail;
  });
  document.querySelector("#logout").onclick = () => run(async () => {
    const logout = request({kind:"logout"});
    forgetSession();
    await logout;
    message.textContent = "Signed out.";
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
