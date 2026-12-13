// DSM launch links open the browser's own NAS session; never put the API session token in a URL.
export function nasPhotoUrl(base,team,itemId){
  const id=Number(itemId);
  if(!Number.isSafeInteger(id)||id<1)return null;
  try{
    const url=new URL(base);
    if(!['http:','https:'].includes(url.protocol)||!url.hostname||url.username||url.password)return null;
    url.pathname='/';url.search='';url.searchParams.set('launchApp','SYNO.Foto.AppInstance');
    url.hash=`/${team?'shared':'personal'}_space/timeline/item/${id}`;
    return url.href;
  }catch{return null;}
}
