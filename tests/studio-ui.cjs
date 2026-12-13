/* Browser integration with synthetic NAS photos; recognition and DSM responses are fixtures.
 * node tests/studio-ui.cjs --playwright /path/to/playwright --browser /path/to/chrome --server /path/to/gaudo
 */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {parseArgs}=require('node:util');
const {values}=parseArgs({options:{playwright:{type:'string',default:'playwright'},browser:{type:'string'},server:{type:'string'},output:{type:'string',default:path.join(os.tmpdir(),'gaudo-ui-screenshots')}}});
const {chromium}=require(values.playwright);
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{
 let server,browser;const config=fs.mkdtempSync(path.join(os.tmpdir(),'gaudo-ui-config-'));
 try{
  if(values.server){
   server=spawn(path.resolve(values.server),['--no-browser'],{env:{...process.env,GAUDO_CONFIG_DIR:config},stdio:'inherit'});
   for(let i=0;i<100;i++){try{await fetch('http://127.0.0.1:8766');break;}catch{await delay(100);}}
  }
  browser=await chromium.launch({executablePath:values.browser,headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader']});
  const context=await browser.newContext({viewport:{width:1440,height:1100},reducedMotion:'reduce'});
  const page=await context.newPage();const errors=[];const requests=[];
  page.on('pageerror',error=>errors.push(error.message));
  const pngs=await page.evaluate(()=>Array.from({length:6},(_,i)=>{
   const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;const c=canvas.getContext('2d');
   c.fillStyle=['#a2b78a','#d5ba95','#99adb0','#b9a2a3','#bac4a5','#c6b383'][i];c.fillRect(0,0,640,480);
   c.fillStyle='#445944';c.beginPath();c.ellipse(320,450,150,180,0,0,Math.PI*2);c.fill();
   c.fillStyle='#e7c6a5';c.beginPath();c.ellipse(320,190,115,142,0,0,Math.PI*2);c.fill();
   c.fillStyle='#374337';for(const x of [256,384]){c.beginPath();c.arc(x,144,6,0,Math.PI*2);c.fill();}
   c.strokeStyle='#ac8064';c.lineWidth=4;c.beginPath();c.moveTo(320,174);c.lineTo(310,213);c.lineTo(329,213);c.stroke();
   c.beginPath();c.arc(320,236,35,0,Math.PI);c.stroke();c.fillStyle='#ffffff88';c.font='20px sans-serif';c.fillText(String(2019+i),25,440);
   return canvas.toDataURL('image/png').split(',')[1];
  }));
  let connected=false,expired=false;let metadata={connected:true,nas:'https://demo-nas.example/',source:'demo-quickconnect',account:'demo-user',team:true,connection_id:'test-public-connection'};
  const answer=(route,data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  let updateAvailable=false;
  await page.route('**/api/updates',route=>answer(route,{current:'0.0.1-alpha.5',available:updateAvailable,latest:updateAvailable?'0.0.1-alpha.6':undefined,release_url:'https://github.com/net-attack/gaudo-face-movie/releases/tag/v0.0.1-alpha.6',download_url:'https://github.com/net-attack/gaudo-face-movie/releases/download/v0.0.1-alpha.6/gaudo-linux-x86_64-portable.tar.gz'}));
  await page.route('**/api/connection',route=>answer(route,connected?metadata:{connected:false}));
  await page.route('**/api/connection/refresh',route=>answer(route,metadata));
  await page.route('**/api/synopticon/faces',route=>answer(route,{}));
  await page.route('**/recognition.js',route=>route.fulfill({contentType:'text/javascript',body:`
   export async function detect(){return [];}
   export async function fromBox(image,box){globalThis.__refinements=(globalThis.__refinements||0)+1;return {box,points:[[image.width*.4,image.height*.3],[image.width*.6,image.height*.3],[image.width*.5,image.height*.43],[image.width*.5,image.height*.56]],confidence:.95,source:'Synthetic test fixture',descriptor:[0,0]};}
   export function targetRegion(){return [.2,.1,.6,.8];}
   export function clusters(rows){return [{photos:rows,faces:rows.map(row=>row.confirmed)}];}
  `}));
  const items=Array.from({length:6},(_,i)=>({id:i+1,filename:'Erinnerung '+(2019+i)+'.png',time:1546300800+i*31536000,additional:{thumbnail:{unit_id:i+1,cache_key:'test',m:'ready',sm:'ready',xl:'ready'}}}));
  await page.route('**/api/synology',async route=>{
   const request=route.request().postDataJSON();requests.push(request);const op=request.operation;
   if(op.kind==='login'){connected=true;metadata.team=request.team;return answer(route,metadata);}
   if(op.kind==='logout'){connected=false;return answer(route,{connected:false});}
   if(expired){connected=false;return answer(route,'Deine Synology-Sitzung ist abgelaufen. Bitte melde dich erneut an.',401);}
   if(op.kind==='people')return answer(route,{list:[{id:7,name:'Mara',item_count:6}]});
   if(op.kind==='items')return answer(route,op.count_only?{count:6}:{list:items.slice(op.offset,op.offset+op.limit)});
   if(op.kind==='image'||op.kind==='original')return route.fulfill({contentType:'image/png',body:Buffer.from(pngs[(op.id-1)%6],'base64')});
   throw Error('Unexpected NAS operation '+op.kind);
  });
  await page.route('**/api/export/beats',route=>answer(route,{duration:12,bpm:120,beats:Array.from({length:24},(_,i)=>i*.5),downbeats:[0,2,4,6,8,10],onsets:[],sections:[],envelope:Array.from({length:120},(_,i)=>[.3+.6*Math.abs(Math.sin(i*.7)),.5,0,.4]),backend:'librosa'}));
  await page.goto('http://127.0.0.1:8766');await page.locator('#startup').waitFor({state:'hidden'});await page.locator('#synology:not([hidden])').waitFor();
  assert.equal(await page.locator('#files,input[accept="image/*"]').count(),0,'Local upload must not exist');
  assert.equal(await page.locator('#connection').isVisible(),true);
  await page.evaluate(async()=>{
    const activity=await import('/activity.js');
    activity.reportTask('test-catalog','Building local catalog · 1,300 / 7,323 photos',1300,7323,{priority:20});
  });
  assert.equal(await page.locator('progress:visible').count(),1);
  assert.equal(await page.locator('#phase').innerText(),'Building local catalog · 1,300 / 7,323 photos');
  assert.equal(await page.locator('#progress').getAttribute('max'),'7323');
  await page.locator('[data-step="edit"]').click();
  await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));
  const footer=await page.locator('#activity-banner').boundingBox();
  assert.ok(footer.y+footer.height<=1101&&footer.y>=0,'Activity banner must stay in the viewport');
  await page.evaluate(async()=>{
    const activity=await import('/activity.js');
    activity.reportTask('test-export','Saving your film',12,24,{priority:100});
    activity.reportTask('test-catalog','Building local catalog · 1,400 / 7,323 photos',1400,7323,{priority:20});
  });
  assert.equal(await page.locator('#phase').innerText(),'Saving your film');
  await page.evaluate(async()=>{(await import('/activity.js')).finishTask('test-export');});
  assert.match(await page.locator('#phase').innerText(),/1,400 \/ 7,323/);
  await page.evaluate(async()=>{(await import('/activity.js')).finishTask('test-catalog');});
  await page.locator('[data-step="connection"]').click();

  fs.mkdirSync(values.output,{recursive:true});await page.screenshot({path:path.join(values.output,'connection-desktop.png'),fullPage:true});
  await page.locator('[data-step="photos"]').click();assert.equal(await page.locator('#nas-connect-prompt').isVisible(),true);
  await page.locator('#start-import').click();
  await page.locator('[name="nas"]').fill('demo-quickconnect');await page.locator('[name="account"]').fill('demo-user');await page.locator('[name="password"]').fill('demo-password');await page.locator('[name="space"]').selectOption('team');
  await page.locator('#connect-button').click();await page.locator('#session:not([hidden])').waitFor();
  assert.equal(await page.locator('[name="password"]').inputValue(),'');assert.equal(await page.locator('[name="otp"]').inputValue(),'');
  assert.equal(await page.locator('#panel-photos').isVisible(),true);
  await page.getByRole('button',{name:'Mara 6 photos',exact:true}).click();await page.locator('[name="photoPolicy"][value="manual"]').check();await page.locator('#import').click();
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===6).catch(async error=>{console.error(await page.evaluate(()=>({status:document.getElementById('status').textContent,nas:document.getElementById('nas-status').textContent,trace:document.getElementById('trace').textContent,shots:document.querySelectorAll('#shots article').length,timeline:document.querySelectorAll('#photo-track button').length})),errors);throw error;});
  assert.equal(await page.locator('#exportMovie').isEnabled(),true);
  const nasLink=page.locator('#shots .nas-photo-link').first();
  assert.match(await nasLink.getAttribute('href'),/^https:\/\/demo-nas.example\/\?launchApp=SYNO.Foto.AppInstance#\/shared_space\/timeline\/item\/1$/);
  assert.equal(await nasLink.getAttribute('target'),'_blank');

  await page.locator('#shots input[type=checkbox]').first().uncheck();
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===5);
  await page.locator('[data-gallery-filter="excluded"]').click();
  assert.equal(await page.locator('#shots article').count(),1);
  await page.locator('#shots input[type=checkbox]').click();
  await page.locator('[data-gallery-filter="all"]').click();
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===6);
  await page.screenshot({path:path.join(values.output,'gallery-desktop.png'),fullPage:true});
  await page.locator('#panel-photos [data-go="edit"]').click();
  assert.equal(await page.locator('#timeline-scroll').isVisible(),true);
  await page.locator('#fullscreen-preview').click();
  await page.waitForFunction(()=>document.fullscreenElement?.id==='preview-monitor'||document.getElementById('preview-monitor').classList.contains('is-expanded'));
  assert.equal(await page.locator('#fullscreen-preview').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#fullscreen-play').isVisible(),true);
  await page.locator('#fullscreen-preview').click();
  await page.waitForFunction(()=>!document.fullscreenElement&&!document.getElementById('preview-monitor').classList.contains('is-expanded'));

  await page.waitForLoadState('networkidle');
  const beforeChanges=requests.filter(r=>['items','image'].includes(r.operation.kind)).length;
  await page.locator('[data-step="photos"]').click();
  await page.locator('#fromDate').fill('2020-01-01');await page.locator('#fromDate').dispatchEvent('change');
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===5);
  await page.locator('#fromDate').fill('');await page.locator('#fromDate').dispatchEvent('change');
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===6);
  await page.locator('#fromDate').fill('2029-01-01');await page.locator('#fromDate').dispatchEvent('change');
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===0);
  assert.equal(await page.locator('#exportMovie').isDisabled(),true,'An empty range must not export the previous selection');
  await page.locator('#fromDate').fill('');await page.locator('#fromDate').dispatchEvent('change');
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===6);
  assert.equal(requests.filter(r=>['items','image'].includes(r.operation.kind)).length,beforeChanges,'Date filters must reuse catalog and prepared photos');
  await page.locator('[data-step="edit"]').click();
  const music=Buffer.alloc(44+22050*12*2);music.write('RIFF',0);music.writeUInt32LE(music.length-8,4);music.write('WAVEfmt ',8);music.writeUInt32LE(16,16);music.writeUInt16LE(1,20);music.writeUInt16LE(1,22);music.writeUInt32LE(22050,24);music.writeUInt32LE(44100,28);music.writeUInt16LE(2,32);music.writeUInt16LE(16,34);music.write('data',36);music.writeUInt32LE(music.length-44,40);
  await page.locator('#music').setInputFiles({name:'Erinnerungen.wav',mimeType:'audio/wav',buffer:music});
  await page.waitForFunction(()=>document.getElementById('audio-track-name').textContent==='Erinnerungen.wav');
  assert.equal(await page.locator('#photo-track button').count(),6);
  assert.equal(requests.filter(r=>['items','image'].includes(r.operation.kind)).length,beforeChanges,'Adding music must not fetch photo data again');
  await page.locator('#photo-track button').nth(2).click();
  assert.ok(Number(await page.locator('#musicSeek').inputValue())>0);
  const previous=await page.locator('#musicSeek').inputValue();await page.locator('#timeline-zoom').focus();await page.keyboard.press('End');
  assert.equal(await page.locator('#musicSeek').inputValue(),previous,'Timeline zoom must preserve the preview position');
  await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:path.join(values.output,'timeline-desktop.png')});
  await page.locator('[data-step="export"]').focus();await page.keyboard.press('Enter');
  assert.equal(await page.locator('#step-title').innerText(),'Save your film');
  assert.equal(await page.locator('#export-music').innerText(),'Erinnerungen.wav');
  assert.equal(await page.locator('#export-photo-count').innerText(),'6 Photos');
  await page.setViewportSize({width:390,height:844});
  for(const step of ['connection','photos','edit','export']){
   await page.locator(`[data-step="${step}"]`).click();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Mobile horizontal overflow in '+step);
  }
  await page.locator('[data-step="edit"]').click();await page.screenshot({path:path.join(values.output,'timeline-mobile.png'),fullPage:true});
  const beforeWarm=requests.filter(r=>['items','image'].includes(r.operation.kind)).length;
  await page.reload();await page.waitForFunction(()=>document.getElementById('people').options.length===2&&!document.getElementById('session').hidden);
  assert.equal(await page.locator('#connection').isVisible(),false,'Saved connection must be restored');
  assert.equal(requests.filter(request=>request.operation.kind==='login').length,1,'Reload must not log in again');
  await page.locator('[data-step="photos"]').click();
  await page.getByRole('button',{name:'Mara 6 photos',exact:true}).click();
  await page.locator('[name="photoPolicy"][value="manual"]').check();
  await page.locator('#import').click();
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===6);
  assert.equal(requests.filter(r=>['items','image'].includes(r.operation.kind)).length,beforeWarm,'Warm reload must reuse metadata and preview blobs');
  assert.equal(await page.evaluate(()=>globalThis.__refinements||0),0,'Warm reload must reuse refined face measurements');
  assert.equal(requests.some(request=>'sid' in request),false,'No session token may be sent by browser code');
  await page.locator('[data-step="connection"]').click();
  await page.getByText('Local library cache',{exact:false}).first().click();
  await page.evaluate(async()=>{
    const cache=await import('/library-cache.mjs');await cache.registerGroup('test-other-person','Alex',{source:'different-nas'});
    await cache.saveCatalog('test-other-person',[{id:99,filename:'Other person.jpg'}],{expected:1});
  });
  await page.waitForFunction(()=>document.querySelectorAll('#cache-people li').length===2);
  assert.notEqual(await page.locator('#cache-total').innerText(),'0 KB');
  await page.getByRole('button',{name:'Clear cache for Mara',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('#cache-people li').length===1);
  assert.match(await page.locator('#cache-people').innerText(),/Alex/);
  await page.evaluate(async()=>{
    const cache=await import('/library-cache.mjs');const epoch=cache.cacheEpoch('test-other-person');
    await cache.clearCache('test-other-person');await cache.cacheWrite('test-other-person','preview','late',new Blob(['stale']),epoch);
    if(await cache.cacheRead('test-other-person','preview','late')!==undefined)throw Error('Deleted person was repopulated by stale work');
  });
  await page.evaluate(async()=>{
    const cache=await import('/library-cache.mjs');
    await cache.registerGroup('budget-old','Old person',{});await cache.saveCatalog('budget-old',[{id:1}],{expected:1});
    await cache.cacheWrite('budget-old','preview','one',new Blob([new Uint8Array(2048)]));
    await new Promise(resolve=>setTimeout(resolve,5));
    await cache.registerGroup('budget-new','Recent person',{});await cache.saveCatalog('budget-new',[{id:2}],{expected:1});
    await cache.cacheWrite('budget-new','preview','two',new Blob([new Uint8Array(2048)]));
    await cache.trimCache(3000);
    if(await cache.cacheRead('budget-old','preview','one')!==undefined)throw Error('Old preview was not evicted');
    if(!await cache.cacheRead('budget-new','preview','two'))throw Error('Recent preview was evicted too early');
    if(!(await cache.getCatalog('budget-old'))?.complete)throw Error('Eviction removed the metadata catalog');
  });
  await page.waitForFunction(()=>document.querySelectorAll('#cache-people li').length===2);
  await page.locator('#cache-clear-all').click();
  await page.waitForFunction(()=>document.querySelectorAll('#cache-people li').length===0);
  await page.getByText('About & updates',{exact:false}).first().click();
  updateAvailable=true;await page.locator('#check-updates').click();
  await page.locator('#update-available').waitFor({state:'visible'});
  assert.equal(await page.locator('#update-version').innerText(),'v0.0.1-alpha.6');
  assert.match(await page.locator('#update-download').getAttribute('href'),/github.com\/net-attack\/gaudo-face-movie\/releases\/download/);
  assert.equal(await page.locator('#installed-version').innerText(),'v0.0.1-alpha.5');
  await page.locator('#dismiss-update').click();assert.equal(await page.locator('#update-available').isVisible(),false);
  await page.locator('#logout').click();await page.locator('#connection:not([hidden])').waitFor();
  assert.equal(connected,false);assert.equal(await page.locator('#nas-connect-prompt').isVisible(),false); // parent photos step hidden
  assert.deepEqual(errors,[]);
  console.log('Studio UI tests passed: navigation, NAS import, thumbnail/audio timeline, seeking, export summary, mobile layout, session restore and removal. Screenshots: '+values.output);
 }finally{if(browser)await browser.close();if(server){server.kill();await new Promise(resolve=>server.once('exit',resolve));}fs.rmSync(config,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
