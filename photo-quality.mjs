export function sourceResolution(item){
 const size=item?.additional?.resolution;
 const width=Number(size?.width),height=Number(size?.height);
 return width>0&&height>0&&Number.isFinite(width+height)?{width,height}:null;
}
export function meetsVideoResolution(size,scale){
 return Boolean(size&&Math.max(size.width,size.height)>=960*scale&&Math.min(size.width,size.height)>=540*scale);
}
export function meetsRenderedResolution(photo,zoom,scale){
 const size=photo.file.sourceResolution;if(!size)return false;
 const [a,b]=photo.points,eyes=Math.hypot(b[0]-a[0],b[1]-a[1]);
 const required=zoom*scale*(photo.faceScale||1)/eyes;
 // Portrait orientation and EXIF rotation are handled by comparing corresponding long sides.
 const available=Math.max(size.width,size.height)/Math.max(photo.image.width,photo.image.height);
 return Number.isFinite(required)&&required<=available*1.001;
}
export function highlightBudget(count,reserve=1){
 const n=Number(count);
 if(!Number.isSafeInteger(n)||n<2)throw Error('Choose a whole number of at least two highlight photos.');
 return n*reserve;
}
