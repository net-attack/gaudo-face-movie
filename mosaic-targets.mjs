const collator=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
const timestamp=row=>{const time=Number.isFinite(row.taken)?row.taken:Number.isFinite(Number(row.time))?Number(row.time)*1000:NaN;return Number.isFinite(new Date(time).getTime())?time:NaN;};
export function mosaicTargets(rows,{query='',from='',to='',sort='newest'}={}){
 if(from&&to&&from>to)throw Error('The end date must be on or after the start date.');
 const min=from?new Date(from+'T00:00:00').getTime():-Infinity,max=to?new Date(to+'T23:59:59.999').getTime():Infinity;
 const terms=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
 return rows.filter(row=>{
  const time=timestamp(row),valid=Number.isFinite(time),date=valid?new Date(time).toISOString().slice(0,10):'';
  if((from||to)&&(!valid||time<min||time>max))return false;
  const text=(String(row.filename||'')+' '+date).toLocaleLowerCase();return terms.every(term=>text.includes(term));
 }).sort((a,b)=>{
  const name=collator.compare(a.filename||'',b.filename||'');
  if(sort==='name')return name;if(sort==='name-desc')return -name;
  if(sort==='resolution'){const area=row=>Number(row.additional?.resolution?.width||0)*Number(row.additional?.resolution?.height||0);return area(b)-area(a)||name;}
  const first=timestamp(a),second=timestamp(b);if(!Number.isFinite(first))return Number.isFinite(second)?1:name;if(!Number.isFinite(second))return -1;
  return (sort==='oldest'?first-second:second-first)||name;
 });
}
