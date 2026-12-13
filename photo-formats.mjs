// Camera RAW originals are deliberately excluded from both projects and target selection.
const raw=new Set(['raw','raf','nef','nrw','cr2','cr3','crw','arw','sr2','srf','dng','rw2','rwl','orf','ori','pef','ptx','srw','x3f','3fr','fff','iiq','mos','mrw','erf','mef','kdc','dcr','k25','r3d','rwz']);
export function isRawPhoto(photo){
 const name=typeof photo==='string'?photo:photo?.filename||photo?.name||'';
 const extension=name.split('.').at(-1).toLowerCase();
 const mime=String(photo?.mime_type||photo?.type||photo?.additional?.mime_type||'').toLowerCase();
 return raw.has(extension)||/image\/(?:x-)?(?:raw|fuji-raf|nikon-nef|canon-cr[23w]|sony-arw|adobe-dng|panasonic-rw2|olympus-orf|pentax-pef|samsung-srw|sigma-x3f)/.test(mime);
}
