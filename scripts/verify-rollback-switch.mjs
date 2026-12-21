import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtemp,mkdir,readdir,readFile,rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {extname,join,resolve,sep} from 'node:path';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {openChromeHarness} from './chrome-transport.mjs';

assert.ok(process.argv[2],'Usage: node scripts/verify-rollback-switch.mjs /absolute/exact-W4/dist');
const v2=resolve(process.argv[2]), rollback=resolve('dist');
assert.notEqual(v2,rollback,'Two separate local builds are required');
async function distDigest(path){
 const items=[];
 async function walk(dir,relative=''){
  for(const item of await readdir(dir,{withFileTypes:true})){
   const rel=relative+item.name;
   if(item.isDirectory())await walk(join(dir,item.name),rel+'/');
   else{assert.ok(item.isFile(),'Unexpected non-regular entry in dist');items.push(rel);}
  }
 }
 await walk(path);
 const hash=createHash('sha256');
 for(const rel of items.sort())hash.update(Buffer.byteLength(rel)+':'+rel).update(createHash('sha256').update(await readFile(join(path,rel))).digest());
 return hash.digest('hex');
}
assert.equal(await distDigest(v2),'3e7e6b0a996db468051e66f2038b667dc93c50fc33c46564510bd78448cd620a','exact c1b6760 artifact');
assert.equal(await distDigest(rollback),'e57a4a8f6ea1b206c0e7f5c92c7d5a203cc869c3fdc35152a5c47e8f97067e4e','exact companion artifact');
const chrome=[process.env.CHROME_BIN,'/usr/bin/chromium','/usr/bin/google-chrome','/usr/bin/google-chrome-stable'].filter(Boolean).find(x=>spawnSync(x,['--version'],{encoding:'utf8'}).status===0);
assert.ok(chrome,'Native Chromium required; no CI skip');

let root=v2, browser, phase='seed-V2';
const dir=await mkdtemp(join(tmpdir(),'timekeeping-switch-')),out=join(dir,'downloads');
await mkdir(out);
const policy=new Map();
for(const path of [v2,rollback]){
 const csp=(await readFile(join(path,'_headers'),'utf8')).match(/^\s*Content-Security-Policy:\s*(.+)$/m)?.[1];
 for(const directive of ["script-src 'self'","connect-src 'none'","form-action 'none'"])assert.ok(csp?.includes(directive));
 policy.set(path,csp);
}
const traffic=[],events=[],served=[],outcomes=new Map(),sessions=new Map();
const calibrations={
 light:'/__rollout-static-native-control-witness/light/',
 dark:'/__rollout-static-native-control-witness/dark/'
};
const calibrationHtml=variant=>'<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="'+variant+'"><title>Native form icons</title><main id="native-controls">'+(variant==='dark'?'<input type="time"><input type="time"><input type="number">':'<input type="date"><input type="time"><input type="datetime-local"><input type="month"><input type="week"><input type="number"><select><option></option></select>')+'</main>';
// Independently witness constant resources emitted by Chrome's UA controls
// in a new no-script page. Never learn from the application or its archive.
// Chromium source: third_party/blink/renderer/core/html/resources/html.css
const knownNativeImages=new Set(), calibratedBy={light:new Set(),dark:new Set()};
const nativeControlImage=e=>typeof e.url==='string'&&e.url.length<=32_768&&
 /^data:image\/(?:svg\+xml|png)(?:[;,])/i.test(e.url)&&e.type==='Image'&&['parser','other'].includes(e.initiator);
const requesterMatches=(event,session)=>typeof event.frame==='string'&&session?.docs.get(event.doc)===event.frame;
const types={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};
const server=createServer(async(req,res)=>{
 const active=root;
 try{
  assert.ok(req.method==='GET'||req.method==='HEAD');
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  const variant=Object.keys(calibrations).find(key=>calibrations[key]===path);
  if(variant){
   res.writeHead(200,{'Cache-Control':'no-store','Content-Type':'text/html; charset=utf-8',
    'Content-Security-Policy':"default-src 'none'; script-src 'none'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"});
   res.end(req.method==='HEAD'?undefined:calibrationHtml(variant));return;
  }
  let file=resolve(active,'.'+decodeURIComponent(path));
  assert.ok(file===active||file.startsWith(active+sep));
  if(path.endsWith('/'))file=join(file,'index.html');
  const bytes=await readFile(file);
  served.push({active,path});
  res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Content-Security-Policy':policy.get(active),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
  res.end(req.method==='HEAD'?undefined:bytes);
 }catch{res.writeHead(404).end();}
});
const editor='/biweekly-time-card-calculator/', shelf='/my-timesheets/', file='timekeeping-original-v2-recovery.json';
const id='qa-rollback-synthetic',zone='America/New_York',anchor={date:'2026-12-05',time:'00:00',zone},payday='2026-12-23';
const key='timekeeping-studio:v1',marker='{"format":"Timekeeping Studio IndexedDB","version":1}';
const fixture={id,rev:0,mode:'biweekly',start:'2026-12-01',weekAt:'03:00',timeMode:'elapsed',zone,interval:1,federalOvertime:true,employee:'Synthetic 刘',notes:'synthetic rollback witness',
 rows:['05','06','07','08','09'].map(d=>({date:'2026-12-'+d,in:'09:00',out:'18:00',meal:'0',rate:'20.00'}))};
const led="(async()=>{const {indexedLedger}=await import('/assets/core/browser-archive.mjs?v=ledger1');return indexedLedger(indexedDB).read()})()";
const field=k=>'[data-week-preview="'+k+'"]', Q=JSON.stringify;
try{
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const origin='http://127.0.0.1:'+server.address().port;
 browser=await openChromeHarness(chrome,dir,{onEvent:e=>{
  if(e.method==='Network.requestWillBeSent')traffic.push({
   url:e.params.request.url,doc:e.params.documentURL,type:e.params.type,initiator:e.params.initiator?.type,phase,
   sessionId:e.sessionId,frame:e.params.frameId,id:e.sessionId+':'+e.params.requestId
  });
  else if(e.method==='Network.loadingFailed'||e.method==='Network.responseReceived'){
   const id=e.sessionId+':'+e.params.requestId;
   if(e.method==='Network.loadingFailed')outcomes.set(id,{blocked:e.params.blockedReason,error:e.params.errorText});
   else outcomes.set(id,{status:e.params.response?.status});
  }
  else if(e.method.startsWith('Browser.download')||e.method==='Page.javascriptDialogOpening')events.push(e);
 }});
 const cdp=browser.cdp;
 async function page(role='app'){
  const {browserContextId:ctx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
  const {targetId}=await cdp('Target.createTarget',{url:'about:blank',browserContextId:ctx});
  const {sessionId}=await cdp('Target.attachToTarget',{targetId,flatten:true});
  const cmd=(m,p={})=>cdp(m,p,sessionId);
  for(const d of ['Page','Runtime','Network','DOM'])await cmd(d+'.enable');
  await cmd('Network.setCacheDisabled',{cacheDisabled:true});
  const identity={role,docs:new Map()};sessions.set(sessionId,identity);
  const js=async expression=>{
   const r=await cmd('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
   if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
   return r.result.value;
  };
  const until=async(expr,label)=>{for(let i=0;i<100;i++){try{const x=await js(expr);if(x)return x;}catch{}await delay(60);}throw Error('Failed '+label);};
  const go=async(path,s)=>{const {frameId}=await cmd('Page.navigate',{url:origin+path});assert.ok(frameId);identity.docs.set(origin+path,frameId);await until('location.href==='+Q(origin+path)+'&&document.readyState==="complete"&&!!document.querySelector('+Q(s)+')',path);};
  const click=s=>js('(()=>{const x=document.querySelector('+Q(s)+');if(!x||x.disabled)throw Error("Cannot click");x.click();})()');
  const fill=(s,v)=>js('(()=>{const x=document.querySelector('+Q(s)+');x.value='+Q(v)+';x.dispatchEvent(new Event("input",{bubbles:true}));x.dispatchEvent(new Event("change",{bubbles:true}));})()');
  const text=s=>js('document.querySelector('+Q(s)+').textContent');
  return {ctx,sessionId,cmd,js,until,go,click,fill,text};
 }
 const seed=async app=>{
  await app.until('document.querySelector("#totals").textContent.includes("Worked total")','editor initialization');
  await app.js('(async()=>{if(location.origin!=='+Q(origin)+'||localStorage.getItem('+Q(key)+')!==null)throw Error("Expected a fresh synthetic loopback origin");const {createStore}=await import("/assets/core/store.mjs");await createStore(localStorage,navigator.locks).saveEditor('+Q(fixture)+',null)})()');
 };
 const loadCard=async(app,qa,amount)=>{
  await app.go(editor+'?id='+id+'&qa='+qa,'#save');
  await app.until('document.querySelector("#save-state").textContent.includes("Opened a saved card")','saved card reopened');
  assert.ok((await app.text('#totals')).includes(amount));
 };
 // Blank/well-formed app cards fold complete weeks, and the app CSS
 // explicitly applies color-scheme:dark to their native date/time inputs.
 // Restored sparse cards and the period controls can instead be light.
 for(const [variant,calibration] of Object.entries(calibrations)){
  phase='native-controls-'+variant;
  const witness=await page('calibration-'+variant);
  await witness.go(calibration,'#native-controls');
  // Only the freshly navigated inert page may seed exact UA image bytes.
  for(let i=0;i<20;i++){
   const candidates=traffic.filter(e=>e.sessionId===witness.sessionId&&requesterMatches(e,sessions.get(e.sessionId))&&
     e.doc===origin+calibration&&nativeControlImage(e));
   for(const e of candidates)if(outcomes.get(e.id)?.status===200){
    knownNativeImages.add(e.url);calibratedBy[variant].add(e.url);
   }
   if(calibratedBy[variant].size&&candidates.every(e=>outcomes.has(e.id)))break;
   await delay(50);
  }
  await cdp('Target.disposeBrowserContext',{browserContextId:witness.ctx});
 }
 phase='seed-V2';
 const app=await page();
 await app.go(editor+'?qa=seed','#save');await seed(app);
 await app.go(shelf+'?qa=migrate','#migrate-storage');
 await app.until('document.querySelector("#record-list").textContent.includes("Synthetic 刘")','visible archived V1');
 await app.click('#migrate-storage');await app.click('#confirm-dialog button[value=confirm]');
 await app.until('document.querySelector("#storage-label").textContent.includes("IndexedDB")','native IDB migration');
 await loadCard(app,'before','$900.00');
 await app.click('#independent-week-preview summary');
 for(const [k,v] of Object.entries({anchorDate:anchor.date,anchorTime:anchor.time,from:'2026-12-05',through:'2026-12-09',payday}))await app.fill(field(k),v);
 await app.click(field('run'));
 assert.match(await app.text(field('output')),/\$950\.00/);
 const seen=events.length,click=app.click(field('apply-rule'));click.catch(()=>{});
 let confirmation;
 for(let i=0;i<90&&!confirmation;i++){confirmation=events.slice(seen).find(e=>e.sessionId===app.sessionId&&e.method==='Page.javascriptDialogOpening');if(!confirmation)await delay(60);}
 assert.equal(confirmation?.params.type,'confirm');await app.cmd('Page.handleJavaScriptDialog',{accept:true});await click;
 await app.until('document.querySelector("#save-state").textContent.includes("revision 2")','native V2 save');
 const original=await app.js(led),[card]=JSON.parse(original).records;
 assert.equal(JSON.parse(original).version,2);assert.deepEqual(card.workweek,{anchor,payday});
 assert.equal(await app.js('localStorage.getItem('+Q(key)+')'),marker);
 await app.go('/?qa=before-switch','#save');
 root=rollback;phase='load-rollback';
 await app.go(shelf+'?qa=companion','#backup');
 await app.until('document.querySelector("#storage-label").textContent==="Storage unavailable"&&document.querySelector("#record-list").textContent.includes("Download JSON backup")','rollback protected V2 contents');
 assert.equal(await app.js('document.querySelector("#clear-cards").disabled'),true);
 assert.equal(await app.js(led),original);
 await cdp('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:out,browserContextId:app.ctx,eventsEnabled:true});
 const {frameTree:{frame:{id:frameId}}}=await app.cmd('Page.getFrameTree');
 const net=offline=>app.cmd('Network.emulateNetworkConditions',{offline,latency:0,downloadThroughput:offline?0:-1,uploadThroughput:offline?0:-1});
 phase='offline-recovery';await net(true);
 const after=events.length;
 await app.click('#backup');
 let start,bytes;
 for(let i=0;i<120;i++){
  const es=events.slice(after);
  start??=es.find(e=>e.method==='Browser.downloadWillBegin'&&e.params.frameId===frameId&&e.params.suggestedFilename===file);
  const done=start&&es.find(e=>e.method==='Browser.downloadProgress'&&e.params.guid===start.params.guid&&e.params.state==='completed');
  if(done){const a=await readFile(join(out,file)).catch(e=>{if(e.code!=='ENOENT')throw e;});if(a?.length&&a.length===done.params.receivedBytes){bytes=a;break;}}
  await delay(50);
 }
 assert.ok(bytes,'native offline exact-download completion');assert.deepEqual(bytes,Buffer.from(original));
 assert.match(await app.text('#library-message'),/This rollback cannot open or edit it/);
 assert.equal(await app.js(led),original);assert.equal(await app.js('localStorage.getItem('+Q(key)+')'),marker);
 await net(false);

 phase='legacy-edit';const legacy=await page();
 await legacy.go(editor+'?qa=v1-seed','#save');await seed(legacy);
 await loadCard(legacy,'legacy','$900.00');
 await legacy.fill('#notes','explicit V1 editor save');
 await legacy.click('#save');
 await legacy.until('JSON.parse(localStorage.getItem('+Q(key)+')).records[0].notes==="explicit V1 editor save"','rollback saves edited V1 card');
 assert.equal(await legacy.js('JSON.parse(localStorage.getItem('+Q(key)+')).version'),1);

 await app.go('/?qa=rollback-exit','#save');
 root=v2;phase='return-to-V2';
 await loadCard(app,'v2-reopened','$950.00');assert.equal(await app.js(led),original);
 phase='fresh-profile-restore';const destination=await page();
 await destination.go(shelf+'?qa=restore-file','#restore-file');
 await destination.until('document.querySelector("#storage-label").textContent==="Browser-local storage"','empty fresh browser profile');
 const {root:{nodeId}}=await destination.cmd('DOM.getDocument');
 const input=await destination.cmd('DOM.querySelector',{nodeId,selector:'#restore-file'});
 await destination.cmd('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[join(out,file)]});
 await destination.until('!document.querySelector("#restore-button").disabled','native file input updated');
 await destination.click('#restore-button');await destination.until('document.querySelector("#confirm-dialog").open','review restored archive');
 assert.match(await destination.text('#confirm-text'),/New cards to add: 1/);
 await destination.click('#confirm-dialog button[value=confirm]');
 await destination.until('document.querySelector("#library-message").textContent.includes("1 added")','exact file restored');
 await loadCard(destination,'download-recovered','$950.00');
 assert.deepEqual(await destination.js('JSON.parse(localStorage.getItem('+Q(key)+')).records[0]'),card);
 for(const active of [v2,rollback])for(const path of [shelf,editor])assert.ok(served.some(r=>r.active===active&&r.path===path),'both exact builds served both routes');

 // Keep off-origin requests strict. Exempt only exact native control image bytes
 // proven in the independent inert browser context. Never log a
 // URL, username, path, fragment, query, blob ID, data payload or request body.
 const allowed=url=>url.startsWith(origin+'/')||url.startsWith('blob:'+origin+'/')||url==='about:blank';
 const confirmedControlImage=e=>nativeControlImage(e)&&knownNativeImages.has(e.url)&&
   requesterMatches(e,sessions.get(e.sessionId))&&outcomes.get(e.id)?.status===200;
 const controlEvents=traffic.filter(confirmedControlImage);
 const rejected=traffic.filter(e=>!allowed(e.url)&&!confirmedControlImage(e));
 {
  const token=value=>typeof value==='string'&&/^[A-Za-z0-9:_-]{1,60}$/.test(value)?value:undefined;
  function summary(value){
   try{
    const u=new URL(value),scheme=token(u.protocol)??'other';
    const dst=u.origin===origin?'expected-loopback':
      /^https?:$/.test(scheme)?(/^(127\.0\.0\.1|localhost|\[::1\])$/.test(u.hostname)?'other-loopback':
        'external:'+createHash('sha256').update(u.origin).digest('hex').slice(0,16)):'opaque-or-browser-owned';
    return {scheme,dst};
   }catch{return {scheme:'missing-or-unparseable'};}
  }
  const routes=new Map([['/','weekly-editor'],[editor,'biweekly-editor'],[shelf,'archive'],
    [calibrations.light,'native-controls-light'],[calibrations.dark,'native-controls-dark']]);
  function routeLabel(address){
   try{const u=new URL(address);return u.origin===origin?routes.get(u.pathname)??'other-local-route':'outside-known-document';}
   catch{return 'missing-document';}
  }
  // Count every event matchup; no truncation can hide a network event.
  const group=list=>{
   const keys=new Map();
   for(const e of list){
    const got=outcomes.get(e.id),session=sessions.get(e.sessionId);
    const label=JSON.stringify({target:summary(e.url),document:summary(e.doc),route:routeLabel(e.doc),type:token(e.type),
     initiator:token(e.initiator),phase:e.phase,role:session?.role,
     requesterExact:requesterMatches(e,session),knownPayload:knownNativeImages.has(e.url),
     variants:Object.keys(calibratedBy).filter(v=>calibratedBy[v].has(e.url)),
     status:Number.isInteger(got?.status)?got.status:undefined,blocked:token(got?.blocked),error:token(got?.error)});
    keys.set(label,(keys.get(label)??0)+1);
   }
   return [...keys].map(([label,count])=>({...JSON.parse(label),count}));
  };
  const result={observed:traffic.length,staticControlKinds:knownNativeImages.size,
   controlKindsByVariant:Object.fromEntries(Object.entries(calibratedBy).map(([v,set])=>[v,set.size])),
   staticControlEvents:controlEvents.length,rejected:rejected.length,acceptedStatic:group(controlEvents),rejectedDetails:group(rejected)};
  const write=rejected.length?console.error:console.log;
  write('Privacy gate classified '+JSON.stringify(result));
 }
 assert.ok(calibratedBy.light.size>0&&calibratedBy.dark.size>0&&controlEvents.some(e=>sessions.get(e.sessionId)?.role==='app'),
  'Chrome did not independently prove fixed native controls from the application and the inert page');
 assert.equal(rejected.length,0,'no requests to another origin or unknown embedded resources');
 console.log('Chromium rollback: same-origin exact build switch, offline V2 backup byte-equality, edited V1, V2 reopen, fresh-profile restore and $950 verified.');
}finally{
 await browser?.stop();
 if(server.listening)await new Promise(resolve=>server.close(resolve));
 await rm(dir,{recursive:true,force:true});
}
