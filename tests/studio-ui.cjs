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
  // Expose an internal loader only in this synthetic browser fixture.
  await page.route('**/movie.js',async route=>{const response=await route.fetch();await route.fulfill({response,body:(await response.text())+'\nexport {loadPhotos};\n'});});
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
   export async function scanFaces(photo,{progress}){if(globalThis.__scanFails){const e=Error('Fixture model failure');e.scanStage='model';throw e;}globalThis.__detailedScans=(globalThis.__detailedScans||0)+1;progress('Scanning faces locally · CPU · 1 / 1');return {backend:'CPU',faces:[{box:[.2,.1,.6,.8],points:[[256,144],[384,144],[320,206],[320,269]],confidence:.95}]};}
   export async function fromBox(image,box){if(globalThis.__refinementFails)return null;globalThis.__refinements=(globalThis.__refinements||0)+1;return {box,points:[[image.width*.4,image.height*.3],[image.width*.6,image.height*.3],[image.width*.5,image.height*.43],[image.width*.5,image.height*.56]],confidence:.95,source:'Synthetic test fixture',descriptor:[0,0]};}
   export function targetRegion(){return [.2,.1,.6,.8];}
   export function clusters(rows){return [{photos:rows,faces:rows.map(row=>row.confirmed)}];}
  `}));
  const items=Array.from({length:6},(_,i)=>({id:i+1,filename:'Erinnerung '+(2019+i)+'.png',time:1546300800+i*31536000,additional:{resolution:i===0?{width:640,height:480}:{width:4000,height:3000},thumbnail:{unit_id:i+1,cache_key:'test',m:'ready',sm:'ready',xl:'ready'}}}));
  items.push({id:999,filename:'DSCF4716.RAF',time:1735689600,additional:{resolution:{width:6000,height:4000},thumbnail:{unit_id:999,cache_key:'raw',m:'ready',sm:'ready',xl:'ready'}}});
  await page.route('**/api/synology',async route=>{
   const request=route.request().postDataJSON();requests.push(request);const op=request.operation;
   if(op.kind==='login'){connected=true;metadata.team=request.team;return answer(route,metadata);}
   if(op.kind==='logout'){connected=false;return answer(route,{connected:false});}
   if(expired){connected=false;return answer(route,'Deine Synology-Sitzung ist abgelaufen. Bitte melde dich erneut an.',401);}
   if(op.kind==='faces')return answer(route,{list:[{person_id:8,face_bounding_box:{top_left:{x:0,y:0},bottom_right:{x:.1,y:.1}}},{person_id:7,face_bounding_box:{top_left:{x:.2,y:.1},bottom_right:{x:.8,y:.9}}}]});
   if(op.kind==='people')return answer(route,{list:[{id:7,name:'Mara',item_count:6}]});
   if(op.kind==='items')return answer(route,op.count_only?{count:6}:{list:items.slice(op.offset,op.offset+op.limit)});
   if(op.kind==='image'||op.kind==='original')return route.fulfill({contentType:'image/png',body:Buffer.from(pngs[(op.id-1)%6],'base64')});
   throw Error('Unexpected NAS operation '+op.kind);
  });
  let semanticStarts=0,semanticSlow=false;
  await page.route('**/api/semantic/**',route=>{
   const path=new URL(route.request().url()).pathname;
   if(path.endsWith('/cache'))return answer(route,{images:6,songs:1,analysisBytes:10000,modelBytes:300000000,modelsReady:true});
   if(path.endsWith('/start')){assert.equal(new URL(route.request().url()).searchParams.get('online'),'true');semanticStarts++;return answer(route,{job:'semantic-fixture'});}
   if(path.includes('/status/')){if(semanticSlow)return answer(route,{ready:false,phase:'Fixture local analysis',done:0,total:null});return answer(route,{ready:true,speech:{segments:[{start:0,end:6,text:'At the beach with friends',reliable:true,refrain:'fixture'},{start:6,end:12,text:'Happy birthday celebration',reliable:true,refrain:'fixture'}],title:'Fixture song',artist:'Fixture artist',language:'en',cached:false,reliableSegments:2,textSource:'LRCLIB timed lyrics',identification:'Shazam audio fingerprint',sourceUrl:'https://lrclib.net/api/get/1'}});}
   if(path.includes('/image/')){const id=Number(path.split('/').at(-1));return answer(route,{id,scores:[id===0?.4:.1,id===1?.4:.1],labels:[{label:'friends',score:.3,source:'local model'}],cached:false});}
   if(path.includes('/cancel/'))return answer(route,{canceled:true});
   return route.fallback();
  });
  await page.route('**/api/export/beats',route=>answer(route,{duration:12,bpm:120,beats:Array.from({length:24},(_,i)=>i*.5),downbeats:[0,2,4,6,8,10],onsets:[],sections:[],envelope:Array.from({length:120},(_,i)=>[.3+.6*Math.abs(Math.sin(i*.7)),.5,0,.4]),backend:'librosa'}));
  await page.goto('http://127.0.0.1:8766');await page.locator('#startup').waitFor({state:'hidden'});await page.locator('#synology:not([hidden])').waitFor();
  await page.locator('#theme-mode').selectOption('dark');
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
  assert.equal(await page.evaluate(()=>localStorage.getItem('gaudo.theme')),'dark');
  await page.reload();await page.locator('#startup').waitFor({state:'hidden'});
  assert.equal(await page.locator('#theme-mode').inputValue(),'dark');
  await page.locator('#theme-mode').selectOption('light');
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
  await page.locator('#theme-mode').selectOption('auto');
  await page.emulateMedia({colorScheme:'dark'});
  await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
  await page.emulateMedia({colorScheme:'light'});
  await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');

  assert.equal(await page.locator('#files').count(),0,'Local source uploads must not exist');
  assert.equal(await page.locator('#mosaic-target-upload').count(),1,'Uploads are restricted to the mosaic target');
  assert.equal(await page.locator('#connection').isVisible(),true);
  await page.evaluate(async()=>{
    const studio=await import('/studio.js');
    const rows=Array.from({length:120},(_,i)=>{let seed=i+1;const pixels=new Uint8ClampedArray(16*12*4);for(let n=0;n<pixels.length;n++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;pixels[n]=seed>>>24;}return {taken:1000000000+i*86400000,feature:{quality:.5,pixels}};});
    const strategy=document.getElementById('highlightStrategy');strategy.value='custom';
    const selected=studio.autoPick(rows);strategy.value='auto';
    if(selected.length!==120)throw Error('Explicit highlight count still truncates photos');
    const seconds=studio.timeline(selected).at(-1);
    if(seconds<=32)throw Error('Automatic film duration still has the old 32-second cap');
  });

  await page.evaluate(async()=>{
    const {registerGroup,saveCatalog,clearCache}=await import('/library-cache.mjs');
    const {PersonLibrary}=await import('/library-session.mjs');
    const group='cache-regression-test',rows=Array.from({length:251},(_,id)=>({id,time:1000-id}));
    await registerGroup(group,'Cache regression',{});await saveCatalog(group,rows.slice(0,250),{expected:250});
    const offsets=[],library=new PersonLibrary({group,expected:250,refreshAfter:-1,request:async op=>{offsets.push(op.offset);await new Promise(r=>setTimeout(r,5));return {list:rows.slice(op.offset,op.offset+100)};}});
    if((await library.catalog()).length!==250)throw Error('Stale cache was not returned immediately');
    await library.task;
    if(JSON.stringify(offsets)!=='[0]')throw Error('Unchanged catalog downloaded more than the first page');
    offsets.length=0;
    const changed=new PersonLibrary({group,expected:251,request:async op=>{offsets.push(op.offset);await new Promise(r=>setTimeout(r,5));return {list:rows.slice(op.offset,op.offset+100)};}});
    if((await changed.catalog()).length!==250)throw Error('Changed count blocked the cached catalog');
    await changed.task;
    if(changed.rows.length!==251)throw Error('Background update missed new catalog items');
    await clearCache(group);
  });
  assert.equal(await page.locator('#empty .empty-mascot').evaluate(el=>getComputedStyle(el).borderRadius),'0px');

  await page.evaluate(async()=>{
    const activity=await import('/activity.js');
    activity.reportTask('test-catalog','Building local catalog · 1,300 / 7,323 photos',1300,7323,{priority:20});
  });
  assert.equal(await page.locator('progress:visible').count(),1);
  assert.equal(await page.locator('#phase').innerText(),'Building local catalog · 1,300 / 7,323 photos');
  assert.equal(await page.locator('#progress').getAttribute('max'),'7323');
  assert.equal(await page.locator('.activity-mascot').evaluate(el=>getComputedStyle(el).animationName),'none');
  await page.emulateMedia({reducedMotion:'no-preference'});
  assert.equal(await page.locator('.activity-mascot').evaluate(el=>getComputedStyle(el).animationName),'gaudo-run');
  const firstFrame=await page.locator('.activity-mascot').evaluate(el=>getComputedStyle(el).backgroundPosition);
  await page.waitForTimeout(180);
  assert.notEqual(await page.locator('.activity-mascot').evaluate(el=>getComputedStyle(el).backgroundPosition),firstFrame);
  await page.emulateMedia({reducedMotion:'reduce'});

  await page.locator('button[data-step="edit"]').click();
  await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));
  const footer=await page.locator('#activity-banner').boundingBox();
  assert.ok(footer.y+footer.height<=1101&&footer.y>=0,'Activity banner must stay in the viewport');
  await page.evaluate(async()=>{
    const activity=await import('/activity.js');
    activity.reportTask('test-export','Saving your film',12,24,{priority:100});
    activity.reportTask('test-catalog','Building local catalog · 1,400 / 7,323 photos',1400,7323,{priority:20});
  });
  assert.equal(await page.locator('#phase').innerText(),'Saving your film');
  assert.equal(await page.locator('progress:visible').count(),2);
  assert.match(await page.locator('#activity-stack').innerText(),/1,400/);
  await page.evaluate(async()=>{const activity=await import('/activity.js');activity.reportTask('test-mp3','Analyzing song.mp3',1,5,{priority:90});});
  assert.equal(await page.locator('progress:visible').count(),3);
  assert.equal(await page.locator('#activity-count').innerText(),'3 active tasks');
  await page.evaluate(async()=>{(await import('/activity.js')).finishTask('test-mp3');});

  await page.evaluate(async()=>{(await import('/activity.js')).finishTask('test-export');});
  assert.match(await page.locator('#phase').innerText(),/1,400 \/ 7,323/);
  await page.evaluate(async()=>{(await import('/activity.js')).finishTask('test-catalog');});
  await page.locator('button[data-step="connection"]').click();

  fs.mkdirSync(values.output,{recursive:true});await page.screenshot({path:path.join(values.output,'connection-desktop.png'),fullPage:true});
  await page.locator('button[data-step="photos"]').click();assert.equal(await page.locator('#nas-connect-prompt').isVisible(),true);
  await page.locator('#start-import').click();
  await page.locator('[name="nas"]').fill('demo-quickconnect');await page.locator('[name="account"]').fill('demo-user');await page.locator('[name="password"]').fill('demo-password');await page.locator('[name="space"]').selectOption('team');
  await page.locator('#connect-button').click();await page.locator('#session:not([hidden])').waitFor();
  assert.equal(await page.locator('[name="password"]').inputValue(),'');assert.equal(await page.locator('[name="otp"]').inputValue(),'');
  assert.equal(await page.locator('#panel-photos').isVisible(),true);
  await page.getByRole('button',{name:'Mara 6 photos',exact:true}).click();await page.locator('[name="photoPolicy"][value="manual"]').check();assert.equal(await page.locator('#import').isVisible(),false,'Photo preparation must be automatic');
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===6).catch(async error=>{console.error(await page.evaluate(()=>({status:document.getElementById('status').textContent,nas:document.getElementById('nas-status').textContent,trace:document.getElementById('trace').textContent,shots:document.querySelectorAll('#shots article').length,timeline:document.querySelectorAll('#photo-track button').length})),errors);throw error;});
  assert.equal(await page.locator('#exportMovie').isEnabled(),true);
  const nasLink=page.locator('#shots .nas-photo-link').first();
  assert.match(await nasLink.getAttribute('href'),/^https:\/\/demo-nas.example\/\?launchApp=SYNO.Foto.AppInstance#\/shared_space\/timeline\/item\/1$/);
  assert.equal(await nasLink.getAttribute('target'),'_blank');

  await page.getByRole('button',{name:'Choose face…',exact:true}).first().click();
  await page.locator('dialog.face-review').waitFor();
  await page.locator('.face-review-frame').first().waitFor();
  assert.equal(await page.locator('.face-review-frame').count(),2);
  const faceToolbar=await page.locator('.face-review-actions').boundingBox(),facePicture=await page.locator('.face-review-photo').boundingBox();assert.ok(faceToolbar.y+faceToolbar.height<=facePicture.y,'Review actions must be above the photo');
  assert.equal(await page.evaluate(()=>globalThis.__detailedScans||0),0,'Opening review must use only the quick detector');
  await page.getByRole('button',{name:'Scan photo thoroughly',exact:true}).click();
  await page.waitForFunction(()=>globalThis.__detailedScans===1);
  await page.keyboard.press('2');
  await page.locator('dialog.face-review').waitFor({state:'detached'});
  assert.equal(await page.locator('dialog.face-review').count(),0);
  assert.equal(await page.locator('#face-choices button').count(),0);
  const scansBefore=await page.evaluate(()=>globalThis.__detailedScans||0);
  await page.evaluate(async()=>{
   const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;
   const blob=await new Promise(resolve=>canvas.toBlob(resolve));
   const photo={name:'Photo without NAS frames',file:new File([blob],'no-frames.png'),image:await createImageBitmap(blob)};
   window.__scanReview=(await import('/face-review.js')).reviewFaces([photo],undefined,{force:true}).then(()=>{window.__scanConfirmed=Boolean(photo.confirmed);photo.image.close();});
  });
  await page.getByRole('button',{name:'Scan photo thoroughly',exact:true}).click();
  await page.getByRole('button',{name:'Select face 1 in photo',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>globalThis.__detailedScans),scansBefore+1);
  await page.getByRole('button',{name:'Select face 1 in photo',exact:true}).click();
  await page.waitForFunction(()=>window.__scanConfirmed===true);
  await page.evaluate(async()=>{
   const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;const blob=await new Promise(r=>canvas.toBlob(r));
   const photos=await Promise.all(['Review one','Review two'].map(async name=>({name,file:Object.assign(new File([blob],name+'.png'),{nasFaces:[{face_bounding_box:{top_left:{x:.1,y:.1},bottom_right:{x:.3,y:.5}}},{face_bounding_box:{top_left:{x:.5,y:.1},bottom_right:{x:.8,y:.6}}}]}),image:await createImageBitmap(blob)})));
   window.__backReview=(await import('/face-review.js')).reviewFaces(photos,undefined,{force:true}).then(()=>{window.__backResult=photos.map(p=>p.confirmed?.box||null);photos.forEach(p=>p.image.close());});
  });
  await page.getByRole('button',{name:'Select face 1 in photo',exact:true}).click();
  await page.getByText('Review two · 2 / 2',{exact:true}).waitFor();
  await page.keyboard.press('ArrowLeft');
  await page.getByText('Review one · 1 / 2',{exact:true}).waitFor();
  await page.keyboard.press('Enter');await page.getByText('Review two · 2 / 2',{exact:true}).waitFor();
  await page.keyboard.press('ArrowLeft');await page.getByText('Review one · 1 / 2',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Select face 2 in photo',exact:true}).click();
  await page.getByText('Review two · 2 / 2',{exact:true}).waitFor();
  await page.keyboard.press('s');
  await page.waitForFunction(()=>window.__backResult?.length===2);
  assert.equal(await page.evaluate(()=>window.__backResult[0][0]),.5);
  assert.equal(await page.evaluate(()=>window.__backResult[1]),null);
  await page.evaluate(async()=>{
   window.__openAutoReview=async()=>{
    const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;const blob=await new Promise(r=>canvas.toBlob(r));
    const photo={name:'Automatic retry test',file:Object.assign(new File([blob],'retry.png'),{nasFaces:[{face_bounding_box:{top_left:{x:.2,y:.1},bottom_right:{x:.8,y:.9}}}]}),image:await createImageBitmap(blob)};
    window.__autoConfirmed=false;globalThis.__refinementFails=true;
    (await import('/face-review.js')).reviewFaces([photo],undefined,{force:true}).then(()=>{window.__autoConfirmed=Boolean(photo.confirmed);photo.image.close();});
   };
   await window.__openAutoReview();
  });
  assert.equal(await page.getByRole('checkbox',{name:'Automatically scan thoroughly when refinement fails',exact:true}).isChecked(),true);
  await page.getByRole('button',{name:'Select face 1 in photo',exact:true}).click();
  await page.waitForFunction(()=>window.__autoConfirmed===true);
  const scansAfterAutomatic=await page.evaluate(()=>globalThis.__detailedScans);
  await page.evaluate(()=>window.__openAutoReview());
  await page.getByRole('checkbox',{name:'Automatically scan thoroughly when refinement fails',exact:true}).uncheck();
  await page.getByRole('button',{name:'Select face 1 in photo',exact:true}).click();
  await page.getByText('Try “Scan photo thoroughly” for better detection, or mark the alignment points manually.',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>globalThis.__detailedScans),scansAfterAutomatic);
  await page.evaluate(()=>{globalThis.__scanFails=true;});
  await page.getByRole('button',{name:'Scan photo thoroughly',exact:true}).click();
  await page.locator('.face-review-phase').filter({hasText:'The detailed face models could not be loaded. Reload Gaudo and retry.'}).waitFor();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await page.evaluate(()=>window.__openAutoReview());
  assert.equal(await page.getByRole('checkbox',{name:'Automatically scan thoroughly when refinement fails',exact:true}).isChecked(),false);
  await page.getByRole('checkbox',{name:'Automatically scan thoroughly when refinement fails',exact:true}).check();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await page.evaluate(()=>{globalThis.__refinementFails=false;globalThis.__scanFails=false;});




  await page.locator('#shots input[type=checkbox]').first().uncheck();
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===5);
  await page.locator('[data-gallery-filter="excluded"]').click();
  assert.equal(await page.locator('#shots article').count(),1);
  await page.locator('#shots input[type=checkbox]').click();
  await page.locator('[data-gallery-filter="all"]').click();
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===6);
  await page.locator('#photoQuality').selectOption('source');
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===5);
  await page.locator('#photoQuality').selectOption('face');
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===5);
  await page.locator('#photoQuality').selectOption('allow');
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===6);
  await page.screenshot({path:path.join(values.output,'gallery-desktop.png'),fullPage:true});
  await page.locator('#panel-photos [data-go="edit"]:visible').click();
  assert.equal(await page.locator('#timeline-scroll').isVisible(),true);
  await page.locator('#fullscreen-preview').click();
  await page.waitForFunction(()=>document.fullscreenElement?.id==='preview-monitor'||document.getElementById('preview-monitor').classList.contains('is-expanded'));
  assert.equal(await page.locator('#fullscreen-preview').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#fullscreen-play').isVisible(),true);
  await page.locator('#fullscreen-preview').click();
  await page.waitForFunction(()=>!document.fullscreenElement&&!document.getElementById('preview-monitor').classList.contains('is-expanded'));

  await page.waitForLoadState('networkidle');
  const beforeChanges=requests.filter(r=>['items','image'].includes(r.operation.kind)).length;
  await page.locator('button[data-step="photos"]').click();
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
  await page.locator('button[data-step="edit"]').click();
  const music=Buffer.alloc(44+22050*12*2);music.write('RIFF',0);music.writeUInt32LE(music.length-8,4);music.write('WAVEfmt ',8);music.writeUInt32LE(16,16);music.writeUInt16LE(1,20);music.writeUInt16LE(1,22);music.writeUInt32LE(22050,24);music.writeUInt32LE(44100,28);music.writeUInt16LE(2,32);music.writeUInt16LE(16,34);music.write('data',36);music.writeUInt32LE(music.length-44,40);
  assert.equal(await page.locator('#workspace-library').isVisible(),true);
  assert.equal(await page.locator('#workspace-music').isVisible(),true);
  await page.locator('#music').setInputFiles({name:'Erinnerungen.wav',mimeType:'audio/wav',buffer:music});
  await page.waitForFunction(()=>document.getElementById('audio-track-name').textContent==='Erinnerungen.wav');
  assert.equal(await page.locator('#photo-track button').count(),6);
  assert.equal(requests.filter(r=>['items','image'].includes(r.operation.kind)).length,beforeChanges,'Adding music must not fetch photo data again');
  assert.equal(await page.locator('#shortage').inputValue(),'trim','Fade-out must remain the default');
  await page.locator('#shortage').selectOption('repeat');
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===24);
  await page.locator('#photo-track button').last().click();assert.ok(Number(await page.locator('#musicSeek').inputValue())>240,'The last reused occurrence must render and seek correctly');
  assert.match(await page.locator('#status').textContent(),/6 unique photos.*18 reused/);
  await page.locator('#shortage').selectOption('chorus');
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===24);
  await page.locator('#shortage').selectOption('trim');
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===6);
  await page.locator('#semantic-panel>summary').click();
  assert.equal(await page.locator('#semantic-online').isChecked(),false,'Online lookup must be opt-in');
  assert.equal(await page.locator('#semantic-fingerprint').isDisabled(),true);
  await page.locator('#semantic-online').check();
  assert.equal(await page.locator('#semantic-fingerprint').isDisabled(),false);
  semanticSlow=true;await page.locator('#semantic-run').click();await page.locator('#semantic-cancel').waitFor({state:'visible'});
  await page.evaluate(async()=>{(await import('/workflow.js')).setExportBusy(true);});semanticSlow=false;
  await page.waitForFunction(()=>document.getElementById('semantic-status').textContent.includes('6 photos labeled'));
  assert.equal(await page.locator('#shots .semantic-labels').count(),0,'AI must defer timeline updates during export');
  await page.evaluate(async()=>{(await import('/workflow.js')).setExportBusy(false);});
  await page.waitForFunction(()=>document.querySelectorAll('#shots .semantic-labels').length===6);
  await page.locator('#semantic-cancel').waitFor({state:'hidden'});
  assert.equal(semanticStarts,1);assert.equal(await page.locator('#semantic-enabled').isChecked(),true);
  assert.equal(await page.locator('#semantic-lyrics-source').getAttribute('href'),'https://lrclib.net/api/get/1');
  assert.match(await page.locator('#semantic-status').textContent(),/LRCLIB timed lyrics.*Shazam audio fingerprint/);
  assert.equal(await page.locator('#shots .semantic-labels').count(),6,'Local labels should appear in the photo gallery');
  await page.locator('#semantic-run').click();await page.locator('#semantic-cancel').waitFor({state:'hidden'});
  assert.equal(semanticStarts,1,'A second identical analysis must reuse the cached song story');
  await page.locator('#semantic-clear').click();
  await page.waitForFunction(()=>document.querySelectorAll('#shots .semantic-labels').length===0);
  assert.equal(await page.locator('#photo-track button').count(),6,'Clearing AI results must preserve prepared photos');
  assert.equal(requests.filter(r=>['items','image'].includes(r.operation.kind)).length,beforeChanges,'Repeat and AI changes must reuse the prepared catalog and thumbnails');
  semanticSlow=true;await page.locator('#semantic-context').fill('Different context to test cancel');await page.locator('#semantic-context').dispatchEvent('change');
  await page.locator('#semantic-run').click();await page.locator('#semantic-cancel').waitFor({state:'visible'});await page.locator('#semantic-cancel').click();
  await page.locator('#semantic-cancel').waitFor({state:'hidden'});assert.match(await page.locator('#semantic-status').textContent(),/canceled/);
  assert.equal(await page.locator('#photo-track button').count(),6);semanticSlow=false;

  await page.locator('#photo-track button').nth(2).click();
  assert.ok(Number(await page.locator('#musicSeek').inputValue())>0);
  const previous=await page.locator('#musicSeek').inputValue();await page.locator('#timeline-zoom').focus();await page.keyboard.press('End');
  assert.equal(await page.locator('#musicSeek').inputValue(),previous,'Timeline zoom must preserve the preview position');
  await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:path.join(values.output,'timeline-desktop.png')});
  await page.locator('button[data-step="export"]').focus();await page.keyboard.press('Enter');
  assert.equal(await page.locator('#step-title').innerText(),'Save your film');
  assert.equal(await page.locator('#export-music').innerText(),'Erinnerungen.wav');
  assert.equal(await page.locator('#export-photo-count').innerText(),'6 Photos');
  await page.setViewportSize({width:390,height:844});
  for(const step of ['connection','photos','edit','export']){
   await page.locator(`button[data-step="${step}"]`).click();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Mobile horizontal overflow in '+step);
  }
  await page.locator('button[data-step="edit"]').click();await page.screenshot({path:path.join(values.output,'timeline-mobile.png'),fullPage:true});
  const beforeWarm=requests.filter(r=>['items','image'].includes(r.operation.kind)).length;
  await page.reload();await page.waitForFunction(()=>document.getElementById('people').options.length===2&&!document.getElementById('session').hidden);
  assert.equal(await page.locator('#connection').isVisible(),false,'Saved connection must be restored');
  assert.equal(requests.filter(request=>request.operation.kind==='login').length,1,'Reload must not log in again');
  await page.locator('button[data-step="photos"]').click();
  await page.getByRole('button',{name:'Mara 6 photos',exact:true}).click();
  await page.locator('[name="photoPolicy"][value="manual"]').check();
  assert.equal(await page.locator('#import').isVisible(),false,'Photo preparation must be automatic');
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===6);
  assert.equal(requests.filter(r=>['items','image'].includes(r.operation.kind)).length,beforeWarm,'Warm reload must reuse metadata and preview blobs');
  assert.equal(await page.evaluate(()=>globalThis.__refinements||0),0,'Warm reload must reuse refined face measurements');
  assert.equal(await page.evaluate(()=>globalThis.__detailedScans||0),0,'Warm reload must not repeat detailed scans');
  assert.equal(requests.some(request=>'sid' in request),false,'No session token may be sent by browser code');
  await page.setViewportSize({width:1440,height:1100});
  const faceRequestsBeforeMosaic=requests.filter(r=>r.operation.kind==='faces').length;
  await page.locator('#project-mode').selectOption('mosaic');
  await page.locator('button[data-step="edit"]').click();
  await page.locator('#mosaic-browse-target').click();
  assert.equal(await page.locator('#mosaic-target-grid button').count(),6,'Person album must be available before preparing a mosaic');
  await page.waitForFunction(()=>[...document.querySelectorAll('#mosaic-target-grid img')].some(image=>image.complete&&image.naturalWidth>0));
  await page.locator('#mosaic-close-target').click();
  await page.locator('button[data-step="photos"]').click();
  assert.equal(await page.locator('#import').isVisible(),false,'Mosaic preparation must be automatic');
  await page.waitForFunction(()=>!document.getElementById('mosaic-generate').disabled);
  assert.equal(await page.locator('#mosaic-sources article').count(),6);
  assert.equal(await page.locator('#mosaic-variation').isChecked(),true,'Neighbor variation must be enabled by default');
  await page.locator('#project-mode').selectOption('movie');await page.locator('#project-mode').selectOption('mosaic');await page.waitForFunction(()=>!document.getElementById('mosaic-generate').disabled);
  assert.match(await page.locator('#phase').innerText(),/6 cached.*0 newly analyzed/);
  await page.locator('button[data-step="edit"]').click();
  assert.equal(await page.locator('#step-title').innerText(),'Build your face mosaic');
  assert.match(await page.locator('#photo-format-summary').textContent(),/1 RAW photos ignored/);
  await page.locator('#mosaic-browse-target').click();
  assert.equal(await page.locator('#mosaic-target-grid button').count(),6);
  await page.locator('#mosaic-target-sort').selectOption('oldest');
  assert.match(await page.locator('#mosaic-target-grid button').first().getAttribute('aria-label'),/2019/);
  await page.locator('#mosaic-target-search').fill('2024');
  await page.waitForFunction(()=>document.querySelectorAll('#mosaic-target-grid button').length===1);
  await page.locator('#mosaic-target-grid button').click();
  await page.waitForFunction(()=>!document.getElementById('mosaic-generate').disabled);
  assert.match(await page.locator('#mosaic-target-name').innerText(),/2024/);

  await page.locator('#mosaic-layout').selectOption('collage');
  await page.locator('#mosaic-size').fill('512');await page.locator('#mosaic-tiles').fill('20');
  await page.locator('#mosaic-adaptive').uncheck(); // Keep native export smoke small; adaptive matching is tested separately.
  await page.locator('#mosaic-quality').fill('101');await page.locator('#mosaic-generate').click();
  assert.equal(await page.locator('#mosaic-quality').evaluate(field=>field.validity.rangeOverflow),true);
  assert.equal(await page.locator('#mosaic-preview').getAttribute('data-ready'),'false');
  await page.locator('#mosaic-quality').fill('85');
  await page.locator('#mosaic-generate').click();
  await page.waitForFunction(()=>document.getElementById('mosaic-preview').dataset.ready==='true');
  assert.match(await page.locator('#mosaic-result').innerText(),/5 different photos/);
  assert.equal(requests.filter(r=>r.operation.kind==='faces').length,faceRequestsBeforeMosaic,'Mosaics must not require face landmark recognition');
  await page.screenshot({path:path.join(values.output,'mosaic-desktop.png'),fullPage:true});
  await page.locator('#fullscreen-preview').click();
  await page.waitForFunction(()=>document.fullscreenElement?.id==='preview-monitor'||document.getElementById('preview-monitor').classList.contains('is-expanded'));
  const detailRequestsBefore=requests.filter(r=>r.operation.kind==='image'&&r.operation.size==='xl').length;
  await page.locator('#mosaic-zoom-in').click();await page.locator('#mosaic-zoom-in').click();
  await page.waitForFunction(()=>Number(document.getElementById('mosaic-preview').dataset.zoom)>=4);
  await page.locator('#mosaic-zoom-in').click();await page.locator('#mosaic-zoom-in').click();
  await page.waitForFunction(()=>Number(document.getElementById('mosaic-preview').dataset.zoom)>=16);
  await page.waitForFunction(()=>Number(document.getElementById('mosaic-preview').dataset.detailSources)>0);
  const visibleSourceIds=await page.locator('#mosaic-preview').getAttribute('data-visible-photo-ids');
  assert.ok(visibleSourceIds.split(',').length<5,'A deep zoom must not load the whole collection');

  const viewerBox=await page.locator('#mosaic-preview').boundingBox();
  await page.mouse.move(viewerBox.x+viewerBox.width/2,viewerBox.y+viewerBox.height/2);await page.mouse.down();await page.mouse.move(viewerBox.x+viewerBox.width*.7,viewerBox.y+viewerBox.height*.55,{steps:5});await page.mouse.up();
  await page.waitForFunction(()=>Number(document.getElementById('mosaic-preview').dataset.visibleSources)>0);
  await page.locator('#mosaic-zoom-fit').click();
  await page.waitForFunction(()=>Number(document.getElementById('mosaic-preview').dataset.zoom)===1);
  await page.locator('#fullscreen-preview').click();

  await page.locator('button[data-step="export"]').click();
  assert.equal(await page.locator('#mosaic-format').inputValue(),'heic');assert.equal(await page.locator('#mosaic-max-mb').inputValue(),'30');
  await page.locator('#mosaic-max-mb').fill('1');
  const originalsBefore=requests.filter(r=>r.operation.kind==='original').length;
  const mosaicDownload=page.waitForEvent('download');await page.locator('#mosaic-save').click();
  const downloaded=await mosaicDownload;assert.equal(downloaded.suggestedFilename(),'gaudo-face-mosaic.heic');
  await downloaded.saveAs(path.join(values.output,'mosaic-test.heic'));
  assert.ok(fs.statSync(path.join(values.output,'mosaic-test.heic')).size<=1000000);
  assert.equal(requests.filter(r=>r.operation.kind==='original').length-originalsBefore,5,'Each used source must render from its original exactly once');
  await page.locator('button[data-step="edit"]').click();
  await page.locator('#mosaic-target-upload').setInputFiles({name:'Uploaded portrait.png',mimeType:'image/png',buffer:Buffer.from(pngs[0],'base64')});
  await page.waitForFunction(()=>!document.getElementById('mosaic-generate').disabled);
  assert.match(await page.locator('#mosaic-target-name').innerText(),/Uploaded target/);
  assert.equal(await page.locator('#mosaic-exclude-target').isDisabled(),true);
  const beforeUploadedTarget=requests.filter(r=>r.operation.kind==='original').length;
  await page.locator('#mosaic-generate').click();await page.waitForFunction(()=>document.getElementById('mosaic-preview').dataset.ready==='true');
  assert.match(await page.locator('#mosaic-result').innerText(),/6 different photos/);
  assert.equal(requests.filter(r=>r.operation.kind==='original').length,beforeUploadedTarget,'An uploaded target must not be fetched from or added to the NAS');
  await page.route('**/mosaic-worker.js',route=>route.fulfill({contentType:'text/javascript',body:`onmessage=({data})=>{const {options,pool}=data;const plan={width:options.width,height:options.height,tiles:[{x:0,y:0,w:options.width,h:options.height,source:pool[0].id}],used:1,quality:{similarity:70,threshold:100,initial:70,iterations:2,history:[60,65,70],reason:'refining',met:false}};postMessage({preview:plan});setInterval(()=>postMessage({progress:{value:1,total:0,stage:'Refining live fixture'}}),100);};`}));
  await page.locator('#mosaic-quality').fill('100');await page.locator('#mosaic-generate').click();
  await page.waitForFunction(()=>document.getElementById('mosaic-preview').dataset.live==='true');
  await page.locator('#mosaic-quality-chart').waitFor({state:'visible'});
  assert.equal(await page.locator('#mosaic-quality-plot').getAttribute('data-points'),'3');
  assert.match(await page.locator('#mosaic-quality-gain').textContent(),/70.00%.*10.00/);
  await page.locator('#mosaic-stop').click();
  await page.waitForFunction(()=>document.getElementById('mosaic-preview').dataset.ready==='true');
  assert.match(await page.locator('#mosaic-result').innerText(),/stopped by you/);
  assert.equal(await page.locator('#mosaic-quality-chart').isVisible(),true,'Stopping preserves the quality curve');
  assert.equal(await page.locator('#mosaic-save').isDisabled(),false,'Stopping must keep an exportable live result');
  assert.equal(await page.locator('#mosaic-stop').isVisible(),false);
  await page.unroute('**/mosaic-worker.js');
  await page.locator('#mosaic-target-upload').setInputFiles({name:'DSCF4716.RAF',mimeType:'image/x-fuji-raf',buffer:Buffer.from('RAW must not be used')});
  assert.match(await page.locator('#mosaic-target-name').innerText(),/Uploaded portrait.png/);
  assert.equal(requests.some(r=>r.operation.id===999),false,'RAW photos must never load previews or originals');

  await page.setViewportSize({width:390,height:844});
  for(const step of ['photos','edit','export']){await page.locator(`button[data-step="${step}"]`).click();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Mosaic mobile horizontal overflow');}
  await page.locator('#project-mode').selectOption('movie');

  await page.locator('button[data-step="connection"]').click();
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
  await page.locator('button[data-step="edit"]').click();
  await page.locator('#title-card>summary').click();
  await page.locator('#video-title').fill('Our memories');
  const musicBeforePersonChange=await page.locator('#workspace-song-name').textContent();
  await page.evaluate(async()=>{
    const option=new Option('Alex',8);option.dataset.count='6';document.getElementById('people').add(option);
    (await import('/person-picker.js')).renderPeople();
  });
  await page.locator('button[data-step="export"]').click();
  assert.equal(await page.locator('#workspace-library').isVisible(),true,'Person selection must remain available during export setup');
  await page.locator('#workspace-library>summary').click();
  await page.getByRole('button',{name:'Alex 6 photos',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===6);
  assert.equal(await page.locator('#workspace-song-name').textContent(),musicBeforePersonChange,'Changing people must keep the song');
  assert.equal(await page.locator('#video-title').inputValue(),'Our memories','Changing people must keep title settings');
  assert.equal(await page.locator('#panel-export').isVisible(),true,'Background preparation must not force navigation');
  await page.getByRole('button',{name:'Mara 6 photos',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('#photo-track button').length===6);
  await page.locator('button[data-step="connection"]').click();
  await page.locator('#logout').click();await page.locator('#connection:not([hidden])').waitFor();
  assert.equal(connected,false);assert.equal(await page.locator('#nas-connect-prompt').isVisible(),false); // parent photos step hidden
  await page.locator('#music').setInputFiles({name:'Bulk review.wav',mimeType:'audio/wav',buffer:music});
  await page.waitForFunction(()=>document.querySelector('#audio-track-name').textContent==='Bulk review.wav');
  await page.evaluate(async()=>{
    for(const [id,value] of Object.entries({mode:'manual',photoQuality:'allow',syncMode:'beat',shortage:'trim',filmSeconds:'',minShot:'.25',maxShot:'2',fromDate:'',toDate:''}))document.getElementById(id).value=value;
    const canvas=document.createElement('canvas');canvas.width=160;canvas.height=120;canvas.getContext('2d').fillRect(0,0,160,120);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    const files=Array.from({length:501},(_,i)=>Object.assign(new File([blob],'Bulk '+String(i).padStart(3,'0')+'.png'),{storyId:'bulk-'+i,taken:Date.UTC(2020,0,1)+i*86400000}));
    const regions=files.map((_,i)=>i<500?{box:[.2,.1,.6,.8]}:undefined);
    window.__bulkDone=undefined;window.__bulkTasks=[];
    window.__bulkObserver=new PerformanceObserver(list=>{if(window.__bulkFinishedAt)window.__bulkTasks.push(...list.getEntries().map(row=>row.duration));});window.__bulkObserver.observe({type:'longtask'});
    (await import('/movie.js')).loadPhotos(files,regions).then(ok=>{window.__bulkDone={ok,elapsed:performance.now()-window.__bulkFinishedAt};});
  });
  await page.locator('dialog.face-review').waitFor({timeout:45000});
  await page.evaluate(()=>{window.__bulkFinishedAt=performance.now();});
  await page.getByRole('button',{name:'Finish review',exact:true}).click();
  await page.waitForFunction(()=>window.__bulkDone!==undefined,{},{timeout:20000});
  const bulk=await page.evaluate(()=>{window.__bulkObserver.disconnect();return {...window.__bulkDone,longest:Math.max(0,...window.__bulkTasks)};});
  assert.equal(bulk.ok,true);assert.ok(bulk.elapsed<10000,'Finishing a 500-photo batch must not hang the page');
  assert.ok(bulk.longest<2000,'Review completion must not monopolize the browser main thread');
  assert.equal(await page.locator('#photo-track button').count(),24);
  assert.match(await page.locator('#scheduleWarning').textContent(),/Using 24 of 500 photos to fit the music/);
  assert.match(await page.locator('#photo-track button').first().getAttribute('title'),/Bulk 000/);
  assert.match(await page.locator('#photo-track button').last().getAttribute('title'),/Bulk 499/);
  assert.equal(await page.locator('#exportMovie').isDisabled(),false);
  await page.locator('button[data-step="edit"]').click();
  await page.locator('#title-preview').click();
  const titlePixels=await page.locator('#screen').evaluate(canvas=>{const c=canvas.getContext('2d'),pixels=c.getImageData(0,0,canvas.width,canvas.height).data;let white=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i]>200&&pixels[i+1]>200&&pixels[i+2]>200)white++;return {corner:[...c.getImageData(0,0,1,1).data],white};});
  assert.deepEqual(titlePixels.corner,[0,0,0,255]);assert.ok(titlePixels.white>1000,'The title must be visible as white text on black');
  assert.match(await page.locator('#export-duration').textContent(),/15 seconds/);
  await page.locator('#title-background').fill('#102030');await page.locator('#title-background').dispatchEvent('input');
  assert.deepEqual(await page.locator('#screen').evaluate(canvas=>[...canvas.getContext('2d').getImageData(0,0,1,1).data]),[16,32,48,255]);
  console.log('500-photo review finish: '+Math.round(bulk.elapsed)+' ms; longest main-thread task: '+Math.round(bulk.longest)+' ms; 24 song-sized shots.');
  assert.deepEqual(errors,[]);
  console.log('Studio UI tests passed: navigation, NAS import, thumbnail/audio timeline, seeking, export summary, mobile layout, session restore and removal. Screenshots: '+values.output);
 }finally{if(browser)await browser.close();if(server){server.kill();await new Promise(resolve=>server.once('exit',resolve));}fs.rmSync(config,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
