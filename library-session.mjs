import {getCatalog,saveCatalog,markCatalogChecked,cachedValue,cacheEpoch} from './library-cache.mjs';
// Metadata and image preparation are separate. Range/music changes reuse this metadata snapshot.
export class PersonLibrary {
  constructor({group,expected,request,progress=()=>{},refreshAfter=15*60*1000}){
    Object.assign(this,{group,expected,request,progress,refreshAfter});this.controller=new AbortController();this.rows=null;this.task=null;
  }
  abort(){this.controller.abort();}
  async catalog({refresh=false}={}){
    this.controller.signal.throwIfAborted();
    if(this.rows&&!refresh)return this.rows;
    if(this.task)return this.task;
    const saved=await getCatalog(this.group);
    const valid=saved?.complete;
    const countChanged=Number.isFinite(this.expected)&&saved?.expected!==this.expected;
    if(valid&&!refresh){
      this.rows=saved.items;
      this.progress({cached:true,loaded:this.rows.length,total:this.rows.length});
      if(countChanged||Date.now()-saved.updatedAt>this.refreshAfter)this.fetchCatalog({quickCheck:!countChanged}).catch(error=>{if(error.name!=='AbortError')this.progress({cached:true,offline:true,loaded:this.rows.length,total:this.rows.length});});
      return this.rows;
    }
    try{return await this.fetchCatalog();}
    catch(error){
      if(error.name==='AbortError'||error.sessionExpired||!saved?.complete)throw error;
      this.rows=saved.items;this.progress({cached:true,offline:true,loaded:this.rows.length,total:this.rows.length});return this.rows;
    }
  }
  async fetchCatalog({quickCheck=false}={}){
    if(this.task)return this.task;
    const epoch=cacheEpoch(this.group),signal=this.controller.signal;
    this.task=(async()=>{
      if(quickCheck)this.progress({phase:'check',loaded:0,total:100});
      const rows=[],seen=new Set();
      for(let offset=0;;){
        signal.throwIfAborted();
        const result=await this.request({kind:'items',offset,limit:100,descending:true,indexed:offset===0&&!quickCheck,expected:this.expected},false,signal);
        if(!Array.isArray(result.list))throw Error('Synology returned an invalid photo catalog.');
        if(quickCheck&&offset===0&&this.rows){
          const same=(a,b)=>a&&b&&a.id===b.id&&a.time===b.time&&JSON.stringify(a.additional)===JSON.stringify(b.additional);
          if(result.list.length===Math.min(100,this.rows.length)&&result.list.every((row,i)=>same(row,this.rows[i]))){
            await markCatalogChecked(this.group,epoch);
            this.progress({cached:true,complete:true,checked:true,loaded:this.rows.length,total:this.rows.length});return this.rows;
          }
        }
        const before=seen.size;
        for(const row of result.list)if(!seen.has(row.id)){seen.add(row.id);rows.push({...row,taken:Number(row.time)*1000});}
        this.progress({cached:false,updating:Boolean(this.rows),loaded:rows.length,total:this.expected||rows.length});
        if(result.indexed||result.list.length<100)break;
        if(seen.size===before)throw Error('The Synology catalog changed while loading. Please try again.');
        offset+=result.list.length;
        await new Promise(resolve=>setTimeout(resolve,0));
      }
      signal.throwIfAborted();this.rows=rows;
      await saveCatalog(this.group,rows,{expected:this.expected,epoch});this.progress({complete:true,loaded:rows.length,total:rows.length});return rows;
    })();
    try{return await this.task;}finally{this.task=null;}
  }
  async preview(item,size='m'){
    const thumb=item.additional?.thumbnail,revision=String(thumb?.cache_key??'');
    return cachedValue(this.group,'preview',JSON.stringify([item.id,revision,size]),async()=>{
      this.controller.signal.throwIfAborted();
      return this.request({kind:'image',id:Number(thumb?.unit_id??item.id),cache_key:revision,size},true,this.controller.signal);
    });
  }
  async previewAny(item,sizes=['sm','m','xl']){
    let lastError;
    for(const size of sizes){
      if(['none','converting'].includes(item.additional?.thumbnail?.[size]))continue;
      try{const blob=await this.preview(item,size);if(blob)return blob;}
      catch(error){if(error.name==='AbortError'||error.sessionExpired)throw error;lastError=error;}
    }
    if(lastError)throw lastError;return null;
  }
  async prefetch(rows,count=6){
    const previewRows=rows.slice(0,count);
    for(const [index,item] of previewRows.entries()){
      this.controller.signal.throwIfAborted();
      this.progress({phase:'previews',loaded:index,total:previewRows.length});
      const size=item.additional?.thumbnail?.sm==='none'?'m':'sm';
      try{await this.preview(item,size);}catch(error){if(error.name==='AbortError'||error.sessionExpired)throw error;}
    }
    this.progress({phase:'previews',complete:true,loaded:previewRows.length,total:previewRows.length});
  }
}
