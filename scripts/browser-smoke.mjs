import {checkExtras} from './browser-extras.mjs';
import {unpackXlsx,numeric} from './xlsx-witness.mjs';
import assert from 'node:assert/strict';
import {assertPrintedShiftTable,inspectPrintedShifts} from './print-witness.mjs';
import {openChromeHarness} from './chrome-transport.mjs';
import {assertBiweeklyDetachedKeyboard} from './browser-biweekly-detached-preview.mjs';
import {assertSavedWorkweekInBrowser,readCompletedWorkweekCsv} from './browser-saved-workweek.mjs';
import {assertBiweeklyPaidBreakdown,assertWeeklyPaidBreakdown} from './browser-biweekly-paid-breakdown.mjs';
import {assertCopyRejectsNonexistentElapsedTarget} from './browser-copy-elapsed-gap.mjs';
import {assertArchiveDeleteChecksRestoredSnapshot} from './browser-archive-delete-snapshot.mjs';
import {assertEditorRejectsSameVersionRestore} from './browser-editor-restored-snapshot.mjs';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,readFile,readdir,rm,writeFile,mkdir,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
const hold = ms=>new Promise(r=>setTimeout(r,ms));
const temp=await mkdtemp(join(tmpdir(),'timekeeping-ui-'));
const artifacts=process.env.WITNESS_DIR??temp;
await mkdir(artifacts,{recursive:true});
const candidates=[process.env.CHROME_BIN,'/usr/bin/chromium','/usr/bin/google-chrome','/usr/bin/google-chrome-stable'].filter(Boolean);
const chromeBin=candidates.find(path=>spawnSync(path,['--version'],{encoding:'utf8'}).status===0);
if(!chromeBin){await rm(temp,{recursive:true,force:true});throw new Error('Chromium or Chrome is required; no CI skip');}
const server=spawn(process.execPath,['scripts/serve.mjs'],{env:{...process.env,PORT:'0'}});
const serverLog=await once(server.stdout,'data');
const base=String(serverLog[0]).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
assert.ok(base,'local static site started');
const network=[],scopedNetwork=[],debug=[],nativeDialogs=[],downloadEvents=[];
let chrome;
const cdp=(...args)=>chrome.cdp(...args);
function observe(message){
 if(message.method==='Runtime.exceptionThrown')debug.push(message.params?.exceptionDetails?.exception?.description??message.params?.exceptionDetails?.text);
 else if(message.method==='Network.requestWillBeSent'){
  const url=message.params?.request?.url??'';
  network.push(url);
  scopedNetwork.push({session:message.sessionId,url,transport:'request'});
 }
 else if(message.method==='Network.webSocketCreated')scopedNetwork.push({session:message.sessionId,url:message.params?.url??'',transport:'socket'});
 else if(message.method==='Page.javascriptDialogOpening')nativeDialogs.push(message.params?.type);
 else if(message.method==='Browser.downloadWillBegin'||message.method==='Browser.downloadProgress')downloadEvents.push(message);
}
async function tab(browserContextId){
 const {targetId}=await cdp('Target.createTarget',{url:'about:blank',browserContextId});
 const {sessionId:s}=await cdp('Target.attachToTarget',{targetId,flatten:true});
 const cmd=(name,args={})=>cdp(name,args,s);
 await cmd('Page.enable');await cmd('Runtime.enable');await cmd('Network.enable');
 async function js(expression){
  const out=await cmd('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(out.exceptionDetails)throw new Error(out.exceptionDetails.exception?.description??out.exceptionDetails.text);
  return out.result.value;
 }
 async function until(expression,label){
  for(let n=0;n<45;n++){
   try{const v=await js(expression);if(v)return v;}catch{}
   await hold(60);
  }
  throw new Error(label+' not verified. Browser exceptions: '+JSON.stringify(debug));
 }
 async function go(path,required){
  const url=base+path; await cmd('Page.navigate',{url});
  await until('location.href==='+JSON.stringify(url)+' && document.readyState==="complete" && Boolean(document.querySelector('+JSON.stringify(required)+'))',path);
  if(path==='/')await js("document.querySelector('body.simple-week #editor-switch')?.click()");
 }
 async function fill(selector,value){
  await js('(()=>{const el=document.querySelector('+JSON.stringify(selector)+'); if(!el)throw new Error("Missing field");el.focus();el.value='+JSON.stringify(value)+';el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));})()');
 }
 const click=selector=>js('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(!e||e.disabled)throw new Error("Missing/disabled action");e.click();return true;})()');
 const text=s=>js('document.querySelector('+JSON.stringify(s)+')?.textContent?.trim()??""');
 const tabKey=async()=>{await cmd('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9,nativeVirtualKeyCode:9});await cmd('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9,nativeVirtualKeyCode:9});};
 // Chromium's native Enter key also emits the character event for button activation.
 const enterKey=async()=>{const key={key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13};await cmd('Input.dispatchKeyEvent',{type:'keyDown',...key,text:'\r',unmodifiedText:'\r'});await cmd('Input.dispatchKeyEvent',{type:'keyUp',...key});};
 return {go,js,until,fill,click,text,tabKey,enterKey,cmd,session:s};
}
try{
 chrome=await openChromeHarness(chromeBin,temp,{onEvent:observe});
 const {version}=chrome;
 const {browserContextId:extrasCtx}=await cdp("Target.createBrowserContext",{disposeOnDetach:true});
 try{await checkExtras(await tab(extrasCtx),()=>tab(extrasCtx));}finally{await cdp("Target.disposeBrowserContext",{browserContextId:extrasCtx});}
 const {browserContextId:previewCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 try{
  await assertBiweeklyDetachedKeyboard(await tab(previewCtx));
 }finally{
  await cdp('Target.disposeBrowserContext',{browserContextId:previewCtx});
 }
 const {browserContextId:savedWorkweekCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 try{
  const downloadDir=await mkdtemp(join(temp,'saved-workweek-download-'));
  await cdp('Browser.setDownloadBehavior',{browserContextId:savedWorkweekCtx,behavior:'allow',downloadPath:downloadDir,eventsEnabled:true});
  const confirmNative=async(page,selector,accept)=>{
   const seen=nativeDialogs.length;
   const click=page.click(selector);click.catch(()=>{});
   for(let i=0;i<45&&nativeDialogs.length===seen;i++)await hold(60);
   assert.equal(nativeDialogs.length,seen+1,'one native confirm dialog opened');
   assert.equal(nativeDialogs.at(-1),'confirm');
   await page.cmd('Page.handleJavaScriptDialog',{accept});await click;
  };
  const activePage=await tab(savedWorkweekCtx);
  await assertSavedWorkweekInBrowser(activePage,confirmNative,downloadDir,downloadEvents);
  const activeEvents=scopedNetwork.filter(e=>e.session===activePage.session);
  const internal=e=>e.transport==='request'&&
    (e.url.startsWith(base+'/')||e.url.startsWith('blob:'+base+'/')||e.url.startsWith('data:')||e.url==='about:blank');
  assert.ok(activeEvents.some(e=>e.url.startsWith(base+'/')),'observe the saved workweek tab network before asserting no external requests');
  assert.equal(activeEvents.filter(e=>!internal(e)).length,0,'saved workweek made no off-origin network or socket requests');
  console.log('Saved workweek: retained raw recovery bytes and isolated tab with no external requests or WebSockets.');
 }finally{
  await cdp('Target.disposeBrowserContext',{browserContextId:savedWorkweekCtx});
 }
 const {browserContextId:payBreakdownCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 try{
  await assertBiweeklyPaidBreakdown(await tab(payBreakdownCtx));
 }finally{
  await cdp('Target.disposeBrowserContext',{browserContextId:payBreakdownCtx});
 }
 const {browserContextId:weeklyPayBreakdownCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 try{
  await assertWeeklyPaidBreakdown(await tab(weeklyPayBreakdownCtx));
 }finally{
  await cdp('Target.disposeBrowserContext',{browserContextId:weeklyPayBreakdownCtx});
 }
 const {browserContextId:copyGapContext}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 try{
  await assertCopyRejectsNonexistentElapsedTarget(await tab(copyGapContext));
 }finally{
  await cdp('Target.disposeBrowserContext',{browserContextId:copyGapContext});
 }
 const {browserContextId:archiveDeleteContext}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 try{
  await assertArchiveDeleteChecksRestoredSnapshot(await tab(archiveDeleteContext),await tab(archiveDeleteContext),join(temp,'archive-delete-synthetic-restore.json'));
 }finally{
  await cdp('Target.disposeBrowserContext',{browserContextId:archiveDeleteContext});
 }
 const {browserContextId:editorRestoreContext}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 try{
  const downloadDir=await mkdtemp(join(temp,'editor-restore-download-'));
  await cdp('Browser.setDownloadBehavior',{browserContextId:editorRestoreContext,behavior:'allow',downloadPath:downloadDir,eventsEnabled:true});
  await assertEditorRejectsSameVersionRestore(await tab(editorRestoreContext),await tab(editorRestoreContext),downloadDir);
 }finally{
  await cdp('Target.disposeBrowserContext',{browserContextId:editorRestoreContext});
 }
 const {browserContextId:importedZoneContext}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 try{
  const zoneTab=await tab(importedZoneContext);
  const date='2026-11-01',zones=['America/Toronto','EST5EDT'];
  const fixture={format:'Timekeeping Studio',version:1,records:zones.map((zone,i)=>({id:'ci-imported-zone-'+i,
   rev:1,updated:'2026-12-21T00:00:00.000Z',mode:'weekly',start:date,weekAt:'00:00',timeMode:'elapsed',zone,interval:1,
   rows:[{date,in:'01:30',out:'01:30',meal:'0',startFold:'earlier',endFold:'later'}]}))};
  await zoneTab.go('/','#zone');
  const readZone='(() => {const z=document.querySelector("#zone");return {selected:z.value,options:[...z.options].map(o=>o.value),temporary:z.querySelector("[data-saved-zone]")?.textContent??null}})()';
  const defaults=await zoneTab.js(readZone);
  assert.equal(defaults.selected,'America/New_York');
  assert.equal(defaults.options.length,8);
  assert.equal(defaults.temporary,null);
  const zoneRoundtrip=await zoneTab.js('(async()=>{if(location.hostname!=="127.0.0.1")throw Error("fixture requires loopback");const {createStore,STORAGE_KEY}=await import("/assets/core/store.mjs");if(localStorage.getItem(STORAGE_KEY)!==null)throw Error("fixture requires fresh storage");const store=createStore(localStorage,navigator.locks),fixture='+JSON.stringify(fixture)+';const rejects=[];for(const zone of ["+0530","Bad19Zone"]){try{store.previewRestore(JSON.stringify({...fixture,records:[{...fixture.records[0],zone}]}));rejects.push(false);}catch{rejects.push(true);}}const restored=await store.restore(store.previewRestore(JSON.stringify(fixture)));return {rejects,restored,zones:JSON.parse(store.backup()).records.map(card=>card.zone)};})()');
  assert.deepEqual(zoneRoundtrip,{rejects:[true,true],restored:{added:2,duplicates:0,conflicts:0},zones});
  for(const [i,savedZone] of zones.entries()){
   await zoneTab.go('/?id='+fixture.records[i].id,'#zone');
   await zoneTab.until('document.querySelector("#save-state").textContent.includes("Opened a saved card")','restored time-zone card loaded');
   assert.deepEqual(await zoneTab.js(readZone),{selected:savedZone,options:[...defaults.options,savedZone],temporary:savedZone+' (saved)'});
   assert.match(await zoneTab.text('#totals'),/1:00/);
   await zoneTab.fill('#time-mode','wall');assert.equal(await zoneTab.js('document.querySelector("#zone-field").hidden'),true);
   await zoneTab.fill('#time-mode','elapsed');assert.equal((await zoneTab.js(readZone)).selected,savedZone);
   await zoneTab.click('#save');
   await zoneTab.until('document.querySelector("#save-state").textContent.includes("Saved in this browser")','saved with original zone alias');
   if(i===zones.length-1){
    await zoneTab.fill('#zone','America/Chicago');
    assert.deepEqual(await zoneTab.js(readZone),{...defaults,selected:'America/Chicago'});
   }
  }
 }finally{
  await cdp('Target.disposeBrowserContext',{browserContextId:importedZoneContext});
 }
 const {browserContextId:hiddenRateCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 try{
  const page=await tab(hiddenRateCtx);
  await page.go('/','#shift-0 input');
  await page.fill('#period-start','2026-12-14');
  await page.fill('#shift-0 [data-key=in]','09:00');
  await page.fill('#shift-0 [data-key=out]','17:00');
  await page.fill('#shift-0 [data-key=meal]','30');
  await page.click('#advanced-shifts > summary');
  const first='#advanced-shifts [data-row="0"][data-key=rate]', second='#advanced-shifts [data-row="1"][data-key=rate]';
  await page.fill(first,'bad-rate');
  await page.fill(second,'20.00');
  assert.equal(await page.js('document.getElementById("csv").disabled'),true);
  assert.match(await page.text('#problem-0'),/Enter an hourly rate/);
  await page.click('#privacy-switch');
  const card='JSON.parse(localStorage.getItem("timekeeping-studio:v1"))?.records[0]';
  await page.until('document.getElementById("hide-rate").checked && !document.getElementById("csv").disabled && ('+card+')?.hideRate===true','actual time-only totals, export and synthetic browser save');
  assert.match(await page.text('#totals'),/7:30.*7\.50/);
  assert.equal(await page.js('!document.querySelector('+JSON.stringify(first)+')'),true);
  assert.deepEqual(await page.js('('+card+').rows.slice(0,2).map(r=>r.rate)'),['bad-rate','20.00']);
  await page.click('#privacy-switch');
  assert.deepEqual(await page.js('['+[first,second].map(x=>'document.querySelector('+JSON.stringify(x)+').value').join(',')+']'),['bad-rate','20.00']);
  assert.match(await page.text('#problem-0'),/Enter an hourly rate/);
  assert.equal(await page.js('document.getElementById("csv").disabled'),true);
 }finally{
  await cdp('Target.disposeBrowserContext',{browserContextId:hiddenRateCtx});
 }
 const {browserContextId:ctx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 await cdp('Browser.setDownloadBehavior',{browserContextId:ctx,behavior:'allow',downloadPath:temp,eventsEnabled:true});
 const linkedTool=await tab(ctx);
 await linkedTool.go('/#minute-chart','#shift-0 input');
 await linkedTool.until('document.activeElement.id==="minute-chart" && document.querySelector("#duration-converter").open','linked minute chart opened');
 assert.equal(await linkedTool.js('document.querySelector("#clock-out").open'),false);
 await linkedTool.click('#tool-shortcuts a[href="#clock-out"]');
 await linkedTool.until('document.querySelector("#clock-out").open && document.activeElement.matches("#clock-out > summary")','clock shortcut');
 assert.equal(await linkedTool.js('document.querySelector("#clock-out > summary").getBoundingClientRect().top>=0 && document.querySelector("#clock-out > summary").getBoundingClientRect().bottom<=innerHeight'),true);
 const main=await tab(ctx);
 await main.cmd('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});
 await main.go('/','#shift-0 input');
 assert.equal(await main.js('document.querySelector(\'meta[name=robots]\').content'),'noindex, follow');
 assert.equal(await main.js('document.documentElement.scrollWidth<=innerWidth'),true);
 const originalStart=await main.js('document.querySelector("#period-start").value');
 await main.click('#next-period');
 assert.notEqual(await main.js('document.querySelector("#period-start").value'),originalStart);
 await main.click('#prev-period');
 assert.equal(await main.js('document.querySelector("#period-start").value'),originalStart);
 // A direct date change needs the same protection as period navigation.
 const {browserContextId:moveContext}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 const move=await tab(moveContext);await move.go('/','#shift-0 input');
 await move.fill('#period-start','2026-12-14');
 await move.fill('#shift-0 [data-key=in]','09:00');
 await move.js('(()=>{window.moveReview={calls:[],allow:false};window.confirm=message=>{window.moveReview.calls.push(message);return window.moveReview.allow;};return true;})()');
 await move.fill('#period-start','2026-12-14');
 assert.equal(await move.js('window.moveReview.calls.length'),0);
 await move.fill('#period-start','2026-12-21');
 assert.equal(await move.js('window.moveReview.calls.length'),1);
 assert.equal(await move.js('document.querySelector("#period-start").value'),'2026-12-14');
 assert.match(await move.js('document.querySelector("#shift-0 [data-key=in]").ariaLabel'),/2026-12-14/);
 await move.js('(window.moveReview.allow=true)');
 await move.click('#next-period');
 assert.equal(await move.js('window.moveReview.calls.length'),2);
 assert.equal(await move.js('document.querySelector("#period-start").value'),'2026-12-21');
 assert.match(await move.js('document.querySelector("#shift-0 [data-key=in]").ariaLabel'),/2026-12-21/);
 assert.equal(await move.js('document.querySelector("#shift-0 [data-key=in]").value'),'09:00');
 await move.go('/biweekly-time-card-calculator/','#shift-7 input');
 await move.fill('#period-start','2026-12-07');
 await move.fill('#shift-0 [data-key=in]','09:00');await move.fill('#shift-0 [data-key=out]','17:00');
 await move.fill('#shift-7 [data-key=in]','10:00');await move.fill('#shift-7 [data-key=out]','16:00');
 await move.js('(()=>{window.moveReview={calls:[],allow:false};window.confirm=message=>{window.moveReview.calls.push(message);return window.moveReview.allow;};return true;})()');
 const biMoveState=()=>move.js('[0,7].map(i=>["in","out"].map(k=>{const e=document.querySelector("#shift-"+i+" [data-key="+k+"]");return [e.ariaLabel,e.value]}))');
 const biBefore=await biMoveState(),biTotals=await move.text('#totals');
 assert.match(biTotals,/14:00/);
 await move.fill('#period-start','2027-01-04');
 assert.equal(await move.js('document.querySelector("#period-start").value'),'2026-12-07');
 assert.equal(await move.js('window.moveReview.calls.length'),1);
 assert.deepEqual(await biMoveState(),biBefore);
 assert.equal(await move.text('#totals'),biTotals);
 await move.js('(window.moveReview.allow=true)');
 await move.fill('#period-start','2027-01-04');
 assert.equal(await move.js('document.querySelector("#period-start").value'),'2027-01-04');
 assert.equal(await move.js('window.moveReview.calls.length'),2);
 const biAfter=await biMoveState();
 assert.deepEqual(biAfter.map(p=>p.map(e=>e[1])),[['09:00','17:00'],['10:00','16:00']]);
 assert.match(biAfter[0][0][0],/2027-01-04/);
 assert.match(biAfter[1][0][0],/2027-01-11/);
 assert.match(await move.text('#totals'),/14:00/);
 await cdp('Target.disposeBrowserContext',{browserContextId:moveContext});
 const {browserContextId:boundsMoveContext}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 try{
  const bound=await tab(boundsMoveContext);
  for(const [start,rowDate,next,direction] of [['2099-12-10','2099-12-31','2099-12-18','next'],['1900-01-09','1900-01-01','1900-01-01','prev']]){
   await bound.go('/terms/','main h1');
   const card={id:'ci-period-bounds',rev:1,updated:'2026-12-21T00:00:00.000Z',mode:'weekly',start,
    weekAt:'00:00',timeMode:'wall',zone:'UTC',interval:1,rows:[{date:rowDate,in:'09:00',out:'17:00'}]};
   const raw=JSON.stringify({format:'Timekeeping Studio',version:1,records:[card]});
   await bound.js('(()=>{if(location.hostname!=="127.0.0.1")throw Error("fixture requires loopback");localStorage.setItem("timekeeping-studio:v1",'+JSON.stringify(raw)+');return true})()');
   await bound.go('/?id='+card.id,'#period-start');
   await bound.until('document.querySelector("#save-state").textContent.includes("Opened a saved card")','boundary draft loaded');
   await bound.js('(()=>{window.movePrompts=0;window.confirm=()=>{window.movePrompts++;return true};return true})()');
   const snapshot=()=>bound.js('(()=>{const id=s=>document.getElementById(s);return [id("period-start").value,id("period-label").textContent,id("shift-0").querySelector("[data-key=in]").value,id("shift-0").querySelector("[data-key=in]").ariaLabel,id("save-state").textContent,localStorage.getItem("timekeeping-studio:v1")];})()');
   const before=await snapshot();
   assert.equal(before[0],start);assert.equal(before[2],'09:00');assert.ok(before[3].includes(rowDate));
   await bound.fill('#period-start',next);
   assert.match(await bound.text('#export-msg'),/outside 1900–2099/);
   assert.deepEqual(await snapshot(),before);
   await bound.click('#'+direction+'-period');
   assert.match(await bound.text('#export-msg'),/not moved/);
   assert.deepEqual(await snapshot(),before);
   assert.equal(await bound.js('window.movePrompts'),0);
  }
 }finally{
  await cdp('Target.disposeBrowserContext',{browserContextId:boundsMoveContext});
 }
 const {browserContextId:numericDraftContext}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 try{
  const num=await tab(numericDraftContext);
  await num.go('/','#shift-0 input');
  // Today may not be Monday. Expand this specific quick-day panel before
  // sending real input to its controls, which are inert while collapsed.
  if(await num.js('document.querySelector("#shift-0 .fold-day")?.getAttribute("aria-expanded")==="false"'))
   await num.click('#shift-0 .fold-day');
  await num.fill('#shift-0 [data-key=in]','09:00');
  await num.fill('#shift-0 [data-key=out]','17:00');
  await num.fill('#shift-0 [data-key=meal]','30');
  await num.until('document.querySelector("#save-state").textContent.includes("revision 1")','initial 30-minute meal saved');
  const old=await num.js('localStorage.getItem("timekeeping-studio:v1")');
  assert.equal(await num.js('(()=>{const e=document.querySelector(\'#shift-0 [data-key=meal]\');e.focus();return document.activeElement===e})()'),true,'meal input receives focus before native incomplete value');
  await num.cmd('Input.insertText',{text:'e'});
  assert.equal(await num.js('document.querySelector(\'#shift-0 [data-key=meal]\').validity.badInput'),true);
  await num.click('#save');
  assert.match(await num.text('#save-state'),/Finish entering the highlighted number/);
  assert.equal(await num.js('["csv","xlsx","print","copy-summary"].every(k=>document.getElementById(k).disabled)'),true);
  assert.equal(await num.js('localStorage.getItem("timekeeping-studio:v1")'),old);
  // Repaint actions must not discard native unfinished input or enable export again.
  const rowCount=await num.js('document.querySelectorAll("#shifts [id^=shift-]").length');
  const oldPrivacy=await num.js('document.querySelector("#hide-rate").checked');
  await num.click('#privacy-switch');
  assert.equal(await num.js('document.querySelector("#hide-rate").checked'),oldPrivacy);
  await num.click('#add-shift');
  await num.click('#apply-monday');
  assert.equal(await num.js('document.querySelectorAll("#shifts [id^=shift-]").length'),rowCount);
  assert.equal(await num.js('document.querySelector("#shift-0 [data-key=meal]").validity.badInput'),true);
  assert.equal(await num.js('["csv","xlsx","print","copy-summary","mail"].every(k=>document.getElementById(k).disabled)'),true);
  assert.equal(await num.js('localStorage.getItem("timekeeping-studio:v1")'),old);
  await num.fill('#shift-0 [data-key=meal]','15');
  await num.until('document.querySelector("#save-state").textContent.includes("revision 2")','corrected 15-minute meal saved');
  assert.match(await num.text('#totals'),/7:45/);
  assert.equal(await num.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records[0].rows[0].meal'),'15');
  // Native time controls can also become partially empty while editing one
  // segment. Do not allow the empty exposed value to overwrite a saved punch.
  const savedPunch=await num.js('localStorage.getItem("timekeeping-studio:v1")');
  const punch='#shift-0 [data-key=out]';
  assert.equal(await num.js('(()=>{const e=document.querySelector('+JSON.stringify(punch)+');e.focus();return document.activeElement===e})()'),true);
  const del={key:'Delete',code:'Delete',windowsVirtualKeyCode:46,nativeVirtualKeyCode:46};
  await num.cmd('Input.dispatchKeyEvent',{type:'keyDown',...del});
  await num.cmd('Input.dispatchKeyEvent',{type:'keyUp',...del});
  assert.equal(await num.js('document.querySelector('+JSON.stringify(punch)+').validity.badInput'),true,'partially cleared native punch');
  await num.click('#save');
  assert.match(await num.text('#save-state'),/Finish entering the highlighted number or time/);
  assert.equal(await num.js('["csv","xlsx","print","copy-summary","mail"].every(k=>document.getElementById(k).disabled)'),true);
  await num.click('#add-shift');
  assert.equal(await num.js('document.querySelectorAll("#shifts [id^=shift-]").length'),rowCount);
  assert.equal(await num.js('document.querySelector('+JSON.stringify(punch)+').validity.badInput'),true);
  assert.equal(await num.js('localStorage.getItem("timekeeping-studio:v1")'),savedPunch);
  await num.fill(punch,'18:00');
  await num.until('document.querySelector("#save-state").textContent.includes("revision 3")','corrected clock punch saved');
  assert.equal(await num.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records[0].rows[0].out'),'18:00');
  assert.match(await num.text('#totals'),/8:45/);
 }finally{
  await cdp('Target.disposeBrowserContext',{browserContextId:numericDraftContext});
 }
 const {browserContextId:removeContext}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 const removal=await tab(removeContext);await removal.go('/','#shift-0 input');
 await removal.click('#advanced-shifts > summary');
 await removal.js('(()=>{window.deleteShiftTest={prompts:[],allow:false};window.confirm=message=>{window.deleteShiftTest.prompts.push(message);return window.deleteShiftTest.allow;};return true;})()');
 await removal.click('#advanced-shifts button[data-remove="6"]');
 assert.equal(await removal.js('window.deleteShiftTest.prompts.length'),0);
 assert.equal(await removal.js('document.querySelectorAll("#advanced-shifts .extended").length'),6);
 await removal.fill('#advanced-shifts [data-row="0"][data-key=kind]','leave');
 await removal.fill('#shift-0 [data-key=leaveMinutes]','90');
 await removal.click('#advanced-shifts button[data-remove="0"]');
 assert.match(await removal.js('window.deleteShiftTest.prompts[0]'),/Remove shift 1/);
 assert.equal(await removal.js('document.querySelector("#shift-0 [data-key=leaveMinutes]").value'),'90');
 assert.equal(await removal.js('document.querySelectorAll("#advanced-shifts .extended").length'),6);
 await removal.js('(window.deleteShiftTest.allow=true)');
 await removal.click('#advanced-shifts button[data-remove="0"]');
 assert.equal(await removal.js('window.deleteShiftTest.prompts.length'),2);
 assert.equal(await removal.js('document.querySelectorAll("#advanced-shifts .extended").length'),5);
 assert.equal(await removal.js('!!document.querySelector("#shift-0 [data-key=leaveMinutes]")'),false);
 await cdp('Target.disposeBrowserContext',{browserContextId:removeContext});
 // Real hit targets after animated layout, including both outside edges.
 for(const width of [1280,1024,768,390,320]){
  await main.cmd('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:width<800});
  await main.click('#shift-2 .fold-day');
  await main.click('#shift-6 .fold-day');
  await main.click('#shift-0 .fold-day');
  // Wait for the final device resize and the actual fold transitions.
  await main.js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
  await main.until('document.querySelector(".fold-week").getAnimations({subtree:true}).every(a=>a.playState!=="running"||a.effect.getTiming().iterations===Infinity)','fold settled '+width);
  assert.equal(await main.js('document.querySelectorAll(".fold-week .chosen").length'),1);
  assert.equal(await main.js('document.querySelector("#shift-0 .fold-day").ariaExpanded'),"true");
  assert.equal(await main.js('document.documentElement.scrollWidth<=innerWidth'),true,'fold width '+width);
  assert.equal(await main.js('[...document.querySelectorAll(".fold-day,#shift-0 input")].every(el=>{el.scrollIntoView({block:"center",behavior:"instant"});const b=el.getBoundingClientRect();return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))})'),true,'fold targets '+width);
 }
 // A genuine touch tap near the bottom of a short viewport should reveal
 // the new editor after the preceding card collapses (not steal input focus).
 await main.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:500,deviceScaleFactor:1,mobile:true});
 await main.cmd('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
 const tapDay=async row=>{
  const point=await main.js('(()=>{const e=document.querySelector("#shift-'+row+' .fold-day");e.scrollIntoView({block:"end",behavior:"instant"});const b=e.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2};})()');
  await main.cmd('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
  await main.cmd('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 };
 const visibleEditor=row=>main.js('(()=>{const r=document.querySelector("#shift-'+row+'");const b=r.querySelector(".fold-inputs").getBoundingClientRect();return r.classList.contains("chosen")&&b.top>=-1&&b.bottom<=innerHeight+1&&[...r.querySelectorAll("input")].every(e=>e.getBoundingClientRect().height>=48);})()');
 await tapDay(6);
 await hold(650);
 assert.equal(await visibleEditor(6),true,'touch switch reveals the entire Sunday editor');
 await tapDay(0);
 await hold(650);
 assert.equal(await visibleEditor(0),true,'touch switch reveals the entire Monday editor');
 await main.cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await tapDay(5);
 await hold(120);
 assert.equal(await visibleEditor(5),true,'reduced motion reveals editor without animation delay');
 await main.cmd('Emulation.setTouchEmulationEnabled',{enabled:false});
 await main.cmd('Emulation.setDeviceMetricsOverride',{width:320,height:850,deviceScaleFactor:1,mobile:true});
 await main.click('#shift-0 .fold-day');
 // The Fold's closed controls must be absent from assistive navigation without
 // breaking native buttons or the existing sequential shift-editing shortcut.
 await main.cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 assert.equal(await main.js('matchMedia("(prefers-reduced-motion: reduce)").matches && ["#shift-0","#entry-0"].every(s=>getComputedStyle(document.querySelector(s)).transitionDuration==="0s")'),true);
 const focusKey=async(key,code)=>{
  for(const type of ['keyDown','keyUp'])
   await main.cmd('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code});
 };
 const names=await main.js('[0,1].map(i=>document.querySelector("#shift-"+i+" [data-key=in]").getAttribute("aria-label"))');
 async function foldAccess(visible,hidden){
  const {nodes}=await main.cmd('Accessibility.getFullAXTree');
  const exposed=new Set(nodes.filter(n=>!n.ignored).map(n=>n.name?.value));
  assert.equal(exposed.has(visible),true,'selected weekday field is accessible');
  assert.equal(exposed.has(hidden),false,'collapsed weekday field is absent from the accessibility tree');
 }
 const focused=(row,key)=>main.js('document.activeElement.closest(".quick")?.id==='+JSON.stringify('shift-'+row)+' && document.activeElement.dataset.key==='+JSON.stringify(key));
 await foldAccess(names[0],names[1]);
 await main.js('document.querySelector("#shift-0 .fold-day").focus()');
 await focusKey('ArrowRight',39);
 assert.equal(await main.js('document.activeElement===document.querySelector("#shift-1 .fold-day") && document.querySelector("#shift-1 .fold-day").ariaExpanded==="true" && document.querySelectorAll(".fold-inputs[inert]").length===6'),true);
 await foldAccess(names[1],names[0]);
 await main.tabKey();
 assert.equal(await focused(1,'in'),true);
 await focusKey('Escape',27);
 assert.equal(await focused(1,'in'),true);
 assert.equal(await main.js('!document.activeElement.closest("[inert]")'),true);
 await main.cmd('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',modifiers:8,windowsVirtualKeyCode:9,nativeVirtualKeyCode:9});
 await main.cmd('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',modifiers:8,windowsVirtualKeyCode:9,nativeVirtualKeyCode:9});
 assert.equal(await focused(0,'meal'),true);
 await main.tabKey();
 assert.equal(await focused(1,'in'),true);
 await main.js('document.querySelector("#shift-3 .fold-day").click()');
 assert.equal(await main.js('document.activeElement===document.querySelector("#shift-3 .fold-day") && document.querySelector("#entry-1").inert && !document.activeElement.closest("[inert]")'),true);
 await main.js('document.querySelector("#shift-2 .fold-day").focus()');
 await main.enterKey();
 assert.equal(await main.js('document.activeElement===document.querySelector("#shift-2 .fold-day") && document.querySelector("#shift-2 .fold-day").ariaExpanded==="true" && document.querySelectorAll(".fold-inputs[inert]").length===6'),true);
 assert.equal(await main.js('document.documentElement.scrollWidth<=innerWidth && document.querySelector("#save-state").textContent.includes("nothing sent")'),true);
 await main.click('#shift-0 .fold-day');
 await main.cmd('Emulation.setEmulatedMedia',{features:[]});
 await main.js('window.scrollTo(0,0)');
 const {browserContextId:cycleContext}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 const cycle=await tab(cycleContext);await cycle.cmd('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});
 await cycle.go('/','#shift-0 input');
 const source={id:'copy-fixture-source',rev:1,updated:'2026-12-14T00:00:00.000Z',mode:'weekly',start:'2026-12-07',weekAt:'00:00',timeMode:'wall',zone:'America/New_York',interval:1,company:'Fictional company',notes:'REMOVE ONE-OFF NOTE',signature:'REMOVE OLD SIGNER',rows:[{date:'2026-12-07',kind:'work',in:'09:00',out:'17:00',meal:'30',rate:'20',project:'REMOVE OLD PROJECT'},{date:'2026-12-08',kind:'leave',leaveMinutes:'480',rate:'20'}]};
 await cycle.js('localStorage.setItem("timekeeping-studio:v1",'+JSON.stringify(JSON.stringify({format:'Timekeeping Studio',version:1,records:[source]}))+')');
 await cycle.fill('#period-start','2026-12-14');
 await cycle.click('#copy-prior');
 assert.equal(await cycle.js('document.querySelector("#cycle-copy-dialog").open'),true);
 assert.match(await cycle.text('#cycle-copy-dates'),/2026-12-07 → 2026-12-14/);
 assert.match(await cycle.text('#cycle-copy-dates'),/30 min unpaid meal · 7:30 worked/);
 assert.match(await cycle.text('#cycle-copy-omissions'),/1 paid leave/);
 assert.equal(await cycle.js('!document.querySelector("#cycle-copy-rate").checked && document.querySelector("#cycle-copy-dialog").getBoundingClientRect().right<=innerWidth'),true);
 assert.equal(await cycle.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records.length'),1);
 await cycle.click('#cycle-copy-dialog button[value=confirm]');
 await cycle.until('document.querySelector("#export-msg").textContent.includes("Prior worked shifts copied into a new card")','actual confirmed editor copy');
 assert.match(await cycle.text('#totals'),/7:30.*7\.50/);
 const records=await cycle.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records');
 assert.equal(records.length,2);
 const target=records.find(c=>c.id!=='copy-fixture-source'), kept=records.find(c=>c.id==='copy-fixture-source');
 assert.equal(target.start,'2026-12-14');assert.equal(target.notes,'');assert.equal(target.signature,'');assert.equal(target.rows[0].rate,'');assert.equal(target.rows[0].project,'');assert.ok(target.rows.every(x=>x.kind!=='leave'));
 assert.equal(kept.notes,'REMOVE ONE-OFF NOTE');assert.equal(kept.rows[1].leaveMinutes,'480');
 // An ambiguous period needs a deliberate source selection. Rate consent
 // must never carry over from a different employee.
 const {browserContextId:chooseCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 const choose=await tab(chooseCtx);
 await choose.cmd('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});
 await choose.go('/','#shift-0 input');
 const night={...source,employee:'Worker One',rows:[{...source.rows[0],in:'22:00',out:'06:30',mealStart:'01:00',paidBreak:'15'},{...source.rows[0],out:'12:00',meal:''}]};
 const alternative={...source,id:'copy-second-person',employee:'Worker Two',company:'Two Co',rows:[{...source.rows[0],out:'12:30'}]};
 await choose.js('localStorage.setItem("timekeeping-studio:v1",'+JSON.stringify(JSON.stringify({format:'Timekeeping Studio',version:1,records:[night,alternative]}))+')');
 await choose.fill('#period-start','2026-12-14');await choose.click('#copy-prior');
 assert.equal(await choose.js('document.querySelector("#cycle-copy-dialog button[value=confirm]").disabled'),true);
 await choose.fill('#copy-source','0');
 assert.match(await choose.text('#cycle-copy-dates'),/09:00–12:00 · 3:00 worked.*22:00–06:30 .next day. · 30 min unpaid meal at 01:00 · 15 min paid rest · 8:00 worked/s);
 assert.match(await choose.text('#copy-identity'),/11:00/);
 assert.equal(await choose.js('document.querySelector("#cycle-copy-dialog").scrollWidth<=document.querySelector("#cycle-copy-dialog").clientWidth'),true);
 await choose.click('#cycle-copy-rate');
 await choose.fill('#copy-source','1');
 assert.match(await choose.text('#copy-identity'),/Worker Two.*Two Co.*3:00/);
 assert.equal(await choose.js('!document.querySelector("#cycle-copy-rate").checked && document.querySelector("#cycle-copy-dialog").scrollWidth<=document.querySelector("#cycle-copy-dialog").clientWidth'),true);
 await choose.click('#cycle-copy-dialog button[value=confirm]');
 await choose.until('document.querySelector("#employee").value==="Worker Two"','selected employee copied');
 const existing=await choose.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records.find(c=>c.start==="2026-12-14")');
 await choose.go('/my-timesheets/','#record-list article');
 await choose.click('[data-copy="copy-second-person"]');
 assert.match(await choose.text('#library-message'),/already exists.*this employee/);
 await choose.click('[data-copy="copy-fixture-source"]');
 assert.match(await choose.text('#copy-identity'),/Worker One.*1 other card/);
 assert.equal(await choose.text('#cycle-copy-dialog button[value=confirm]'),'Create a separate card');
 await choose.click('#cycle-copy-dialog button[value=confirm]');
 await choose.until('document.querySelector("#employee")?.value==="Worker One"','second employee saved to the same dates');
 const targets=await choose.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records.filter(c=>c.start==="2026-12-14")');
 assert.equal(targets.length,2);
 assert.deepEqual(targets.find(c=>c.id===existing.id),existing);
 await choose.go('/my-timesheets/','#record-list article');
 await choose.click('#trends > summary');
 await choose.until('document.querySelector("#trend-body").textContent.includes("Worker Two")','trend links identify each employee');
 await choose.click('[data-delete="'+existing.id+'"]');
 assert.match(await choose.text('#confirm-text'),/Worker Two · Two Co/);
 await choose.click('#confirm-dialog button[value=cancel]');
 assert.equal(await choose.js('document.documentElement.scrollWidth<=innerWidth'),true);
 await cdp('Target.disposeBrowserContext',{browserContextId:chooseCtx});
 const cycleSaved=await tab(cycleContext);await cycleSaved.go('/my-timesheets/','#record-list article');
 await cycleSaved.click('[data-copy="copy-fixture-source"]');
 assert.match(await cycleSaved.text('#library-message'),/already exists.*not changed/);
 assert.equal(await cycleSaved.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records.length'),2);
 const {browserContextId:rateCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 // Library copy must not write another invalid card from complete-but-overlapping saved punches.
 const {browserContextId:copyOverlapCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 const copyOverlap=await tab(copyOverlapCtx);await copyOverlap.go('/my-timesheets/','#record-list');
 const overlapSource={...source,id:'copy-overlap-fixture',start:'2026-12-07',
  rows:[{date:'2026-12-07',in:'09:00',out:'17:00'},{date:'2026-12-07',in:'16:00',out:'18:00'}]};
 const overlapArchive=JSON.stringify({format:'Timekeeping Studio',version:1,records:[overlapSource]});
 await copyOverlap.js('localStorage.setItem("timekeeping-studio:v1",'+JSON.stringify(overlapArchive)+')');
 await copyOverlap.go('/my-timesheets/','#record-list article');
 await copyOverlap.click('[data-copy="copy-overlap-fixture"]');
 assert.equal(await copyOverlap.js('document.querySelector("#cycle-copy-dialog").open'),true);
 assert.equal(await copyOverlap.js('document.querySelector("#cycle-copy-dialog button[value=confirm]").disabled'),true);
 assert.match(await copyOverlap.text('#copy-identity'),/2026-12-14.*Overlaps shift 8 by 60 minutes/);
 await copyOverlap.click('#cycle-copy-dialog button[value=cancel]');
 assert.equal(await copyOverlap.js('localStorage.getItem("timekeeping-studio:v1")'),overlapArchive);
 await copyOverlap.go('/my-timesheets/','#record-list article');
 assert.equal(await copyOverlap.js('document.querySelectorAll("#record-list article").length'),1);
 await cdp('Target.disposeBrowserContext',{browserContextId:copyOverlapCtx});
 const rateCopy=await tab(rateCtx);await rateCopy.go('/my-timesheets/','#library-message');
 await rateCopy.js('localStorage.setItem("timekeeping-studio:v1",'+JSON.stringify(JSON.stringify({format:'Timekeeping Studio',version:1,records:[source]}))+')');
 await rateCopy.go('/my-timesheets/','#record-list article');
 await rateCopy.click('[data-copy="copy-fixture-source"]');
 assert.match(await rateCopy.text('#cycle-copy-rate-label'),/Use \$20\.00 per hour.*only if it still applies/);
 assert.equal(await rateCopy.js('!document.querySelector("#cycle-copy-rate").checked'),true);
 await rateCopy.click('#cycle-copy-rate');
 await rateCopy.click('#cycle-copy-dialog button[value=confirm]');
 await rateCopy.until('location.pathname==="/" && document.querySelector("#shift-0 [data-key=in]")?.value==="09:00" && Boolean(document.querySelector("#totals > div")?.textContent.trim())','explicit recurring-rate copy hydrates the shift and totals');
 assert.match(await rateCopy.text('#totals'),/\$150\.00/);
 assert.equal(await rateCopy.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records.find(x=>x.id!=="copy-fixture-source").rows[0].rate'),'20.00');
 const {browserContextId:sharingContext}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 const sharing=await tab(sharingContext);
 await sharing.cmd('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});
 await sharing.go('/','#shift-0 input');
 await sharing.click('#examples > summary');await sharing.click('#example-standard');
 await sharing.click('.sub:has(.names) > summary');await sharing.fill('#notes','NEVER-IN-MAIL fixture only');
 await sharing.js('(()=>{window.shareProof={copy:[],uri:[],fail:false};Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:s=>{if(window.shareProof.fail)return Promise.reject(new Error("fixture denies clipboard")); window.shareProof.copy.push(s);return Promise.resolve();}}}); document.addEventListener("click",event=>{const link=event.target.closest("a"); if(link?.getAttribute("href")?.startsWith("mailto:")){window.shareProof.uri.push(link.getAttribute("href"));event.preventDefault();}},true);return true;})()');
 // Capture and cancel the native default action before any OS mail handler can see it.
 await sharing.click('#mail');
 assert.deepEqual(await sharing.js('window.shareProof.uri'),['mailto:?subject=Timesheet']);
 assert.match(await sharing.text('#export-msg'),/No card details were included or sent/);
 await sharing.click('#copy-summary');
 assert.equal(await sharing.js('document.querySelector("#pay-copy-review").open && document.activeElement.id==="cancel-pay-copy"'),true);
 assert.match(await sharing.js('document.querySelector("#pay-copy-preview").value'),/\$750\.00.*NEVER-IN-MAIL/s);
 assert.equal(await sharing.js('window.shareProof.copy.length'),0);
 assert.equal(await sharing.js('document.querySelector("#pay-copy-review").getBoundingClientRect().right<=innerWidth && document.documentElement.scrollWidth<=innerWidth'),true);
 await sharing.cmd('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
 await sharing.cmd('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
 await sharing.until('!document.querySelector("#pay-copy-review").open && document.querySelector("#pay-copy-preview").value===""','paid-copy escape clears the staged data');
 assert.equal(await sharing.js('window.shareProof.copy.length'),0);
 await sharing.click('#copy-summary');
 await sharing.click('#cancel-pay-copy');
 await sharing.until('!document.querySelector("#pay-copy-review").open && document.querySelector("#pay-copy-preview").value===""','paid-copy cancel clears the staged data');
 assert.equal(await sharing.js('window.shareProof.copy.length'),0);
 await sharing.click('#copy-summary');
 const preview=await sharing.js('document.querySelector("#pay-copy-preview").value');
 await sharing.click('#confirm-pay-copy');
 await sharing.until('document.querySelector("#export-msg").textContent.includes("Summary copied")','paid-copy confirmed');
 assert.deepEqual(await sharing.js('window.shareProof.copy'),[preview]);
 await sharing.js('window.shareProof.fail=true');
 await sharing.click('#copy-summary');await sharing.click('#confirm-pay-copy');
 assert.equal(await sharing.js('document.querySelector("#pay-copy-review").open'),false);
 await sharing.until('document.querySelector("#export-msg textarea")?.value.includes("NEVER-IN-MAIL")','paid fallback visible');
 await sharing.js('window.shareProof.fail=false');
 await sharing.click('.options > summary');await sharing.click('#privacy-switch');
 assert.equal(await sharing.js('!document.querySelector("#export-msg textarea") && !document.querySelector("#hidden-pay-note").hidden'),true);
 assert.equal(await sharing.js('document.querySelector("#hide-rate").checked && document.querySelector("#privacy-switch").ariaPressed==="true"'),true);
 await sharing.click('#copy-summary');
 assert.equal(await sharing.js('document.querySelector("#pay-copy-review").open'),false);
 const [_,hoursOnly]=await sharing.js('window.shareProof.copy');assert.match(hoursOnly,/37:30.*37\.50/);assert.doesNotMatch(hoursOnly,/NEVER-IN-MAIL|\$750\.00|Estimated gross/);
 await sharing.js('window.shareProof.fail=true');
 await sharing.click('#copy-summary');
 await sharing.until('document.querySelector("#export-msg textarea").readOnly','time-only copy fallback');
 assert.equal(await sharing.js('document.querySelector("#export-msg textarea").value'),hoursOnly);
 await sharing.click('#mail');assert.deepEqual(await sharing.js('window.shareProof.uri'),['mailto:?subject=Timesheet','mailto:?subject=Timesheet']);
 // Notes can contain private pay details even when a missing rate prevents a gross estimate.
 await sharing.click('#privacy-switch');
 await sharing.fill('#advanced-shifts [data-row="0"][data-key=rate]','');
 await sharing.click('#copy-summary');
 assert.match(await sharing.text('#pay-copy-note'),/includes notes/);
 assert.equal(await sharing.text('#confirm-pay-copy'),'Copy with notes');
 assert.match(await sharing.js('document.querySelector("#pay-copy-preview").value'),/NEVER-IN-MAIL/);
 await sharing.click('#cancel-pay-copy');
 assert.equal(await sharing.js('window.shareProof.copy.length'),2);
 assert.equal(await sharing.js('document.querySelector("#export-msg textarea")===null'),true);
 const daily=await tab(ctx);await daily.go('/','#shift-0 input');
 await daily.fill('#mode','daily');
 assert.equal(await daily.js('document.querySelectorAll(".shift.quick").length'),1);
 assert.equal(await daily.js('document.querySelector("#federal").disabled'),true);
 await daily.click('#examples > summary');await daily.click('#example-standard');
 assert.match(await daily.text('#totals'),/7:30.*7\.50/);
 await main.cmd('Page.bringToFront');
 const deckTop=await main.js('document.querySelector(".fold-week").getBoundingClientRect().top+scrollY');
 await main.click('#examples > summary');
 assert.equal(await main.js('document.querySelector(".fold-week").getBoundingClientRect().top+scrollY'),deckTop);
 await main.click('#example-standard');
 assert.equal(await main.js('document.querySelector("#examples").open'),false);
 assert.equal(await main.js('document.querySelector("#shift-1 .fold-day em").title'),'09:00 – 17:00');
 assert.match(await main.text('#totals'),/37:30.*37\.50/);
 await main.js('document.querySelector(\'#shift-0 [data-key=in]\').focus()');
 await main.tabKey();assert.equal(await main.js('document.activeElement.dataset.key'),'out');
 await main.tabKey();assert.equal(await main.js('document.activeElement.dataset.key'),'meal');
 await main.tabKey();assert.equal(await main.js('document.activeElement.dataset.row+":"+document.activeElement.dataset.key'),'1:in');
 await main.click('#duration-converter > summary');
 await main.fill('#duration-value','7:57');
 assert.deepEqual(await main.js('[...document.querySelectorAll("#duration-answer strong")].map(el=>el.textContent)'),['7:57 / 7.95 h','7:55 / 7.92 h','8:00 / 8.00 h','8:00 / 8.00 h']);
 assert.equal(await main.text('#duration-answer div:nth-child(3) small'),'+3 min');
 for(const invalid of ['7:60','7.95','-1','600000','2:5']){
  await main.fill('#duration-value',invalid);
  assert.match(await main.text('#duration-answer'),/Use H:MM/);
  assert.equal(await main.js('document.querySelectorAll("#duration-answer strong").length'),0);
 }
 await main.fill('#duration-value','0');
 assert.equal(await main.text('#duration-answer strong'),'0:00 / 0.00 h');
 await main.fill('#duration-value','');
 assert.equal(await main.text('#duration-answer'),'');
 await main.click('#duration-converter > summary');
 await main.js('document.querySelector("#clock-out").open=true;document.querySelector("#clockform").requestSubmit()');
 assert.match(await main.text('#clock-result'),/06:30 the next day/);
 const clockFill=(field,value)=>main.fill('#clockform [name="'+field+'"]',value);
 const clockSubmit=()=>main.click('#clockform button[type=submit]');
 await clockFill('start','08:00');await clockSubmit();
 assert.match(await main.text('#clock-result'),/Clock out at 16:30.*Paid work remaining: 8:00.*0:30/);
 await clockFill('start','12:00');await clockFill('completed','240');await clockSubmit();
 assert.match(await main.text('#clock-result'),/Clock out at 16:30.*Paid work remaining: 4:00.*0:30/);
 await clockFill('start','12:30');await clockFill('meal','0');
 assert.equal(await main.text('#clock-result'),'','changing an input clears the previous estimate');
 await clockSubmit();assert.match(await main.text('#clock-result'),/Clock out at 16:30.*Paid work remaining: 4:00.*0:00/);
 await clockFill('start','23:45');await clockFill('completed','450');await clockSubmit();
 assert.match(await main.text('#clock-result'),/Clock out at 00:15 the next day.*Paid work remaining: 0:30/);
 await clockFill('completed','480');await clockSubmit();
 assert.match(await main.text('#clock-result'),/already met.*No additional time/);
 // Use browser text insertion, since assigning .value bypasses maxlength.
 const pastePaid=async text=>{
  await main.js('document.querySelector("#clockform [name=completed]").select()');
  await main.cmd('Input.insertText',{text});
  await clockSubmit();
 };
 await pastePaid('       4:15');
 assert.match(await main.text('#clock-result'),/03:30 the next day.*3:45/);
 await pastePaid('     4800');
 assert.match(await main.text('#clock-result'),/H:MM/);
 assert.equal(await main.js('document.activeElement.name'),'completed');
 await clockFill('completed','4:15');await clockSubmit();
 assert.match(await main.text('#clock-result'),/03:30 the next day.*3:45/);
 await clockFill('completed','4.25h');await clockSubmit();
 assert.match(await main.text('#clock-result'),/03:30 the next day .*3:30 AM/);
 await clockFill('completed','7.75h');await clockSubmit();
 assert.match(await main.text('#clock-result'),/00:00 the next day .*12:00 AM/);
 await clockFill('completed','4.01h');await clockSubmit();
 assert.match(await main.text('#clock-result'),/03:44 the next day.*3:59/);
 assert.match(await main.text('#clock-paid-hint'),/4 hr 1 min .*rounded/);
 await clockFill('completed','8.33h');await clockSubmit();
 assert.match(await main.text('#clock-paid-hint'),/8 hr 20 min .*rounded/);
 await clockFill('completed','4:60');await clockSubmit();
 assert.match(await main.text('#clock-result'),/H:MM/);
 await main.click('#clock-now');
 assert.match(await main.text('#clock-result'),/Reference time set to \d\d:\d\d/);
 await clockFill('hours','24');await clockFill('completed','1');await clockFill('meal','2');await clockSubmit();
 assert.match(await main.text('#clock-result'),/cannot exceed 24 hours/);
 await main.click('#examples > summary');
 await main.click('#example-overnight');
 assert.match(await main.text('#shift-0 .fold-day em'),/06:30 [＋+]1/);
 assert.match(await main.text('#totals'),/8:30.*8\.50/);
 const {browserContextId:overlapContext}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});const overlap=await tab(overlapContext);await overlap.go('/','#shift-0 input');await overlap.click('#examples > summary');await overlap.click('#example-standard');
 await overlap.click('#shift-0 .fold-day');
 assert.match(await overlap.text('#add-shift'),/Add a shift · Mon/);
 await overlap.click('#add-shift');
 await overlap.js('document.querySelector("#advanced-shifts").open=true');
 assert.equal(await overlap.js(`document.querySelector('#extra-rows [data-row="7"][data-key=date]').value===document.querySelector("#period-start").value`),true);
 await overlap.fill('#shift-7 [data-key=in]','09:30');await overlap.fill('#shift-7 [data-key=out]','10:00');
 assert.match(await overlap.text('#problem-7'),/Overlaps shift 1 by 30 minutes \(wall clock\)/);
 assert.equal(await overlap.js('document.querySelector("#csv").disabled && document.querySelector("#print").disabled'),true);
 assert.equal(await overlap.text('#shift-0 .fold-day b'),'Check');
 await overlap.fill('#shift-7 [data-key=in]','18:00');await overlap.fill('#shift-7 [data-key=out]','20:00');
 assert.equal(await overlap.text('#shift-0 .fold-day b'),'9:30');
 assert.match(await overlap.text('#split-days summary'),/9:30 worked/);
 await overlap.click('#split-days summary');
 await overlap.click('#split-days button:last-of-type');
 assert.equal(await overlap.js('document.activeElement.dataset.row'),'7');
 const {browserContextId:t10Context}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 const t10=await tab(t10Context);await t10.go('/','#shift-0 input');
 await t10.fill('#period-start','2026-12-14');
 await t10.fill('#shift-0 [data-key=in]','09:00');
 await t10.click('#shift-2 .fold-day');
 await t10.click('#review-input');
 assert.equal(await t10.js('document.activeElement.matches("#shift-0 [data-key=out]") && !document.activeElement.closest("[inert]")'),true);
 await t10.fill('#shift-0 [data-key=out]','12:00');
 await t10.click('#advanced-shifts > summary');
 await t10.fill('#advanced-shifts [data-row="1"][data-key=date]','2026-12-14');
 await t10.fill('#shift-1 [data-key=in]','11:55');await t10.fill('#shift-1 [data-key=out]','14:00');
 assert.equal(await t10.text('#problem-0'),'Overlaps shift 2 by 5 minutes (wall clock).');
 assert.equal(await t10.text('#problem-1'),'Overlaps shift 1 by 5 minutes (wall clock).');
 assert.doesNotMatch(await t10.text('#totals'),/Worked total/);
 assert.equal(await t10.js('["0","1"].every(i=>{const field=document.querySelector("#shift-"+i+" [data-key=in]");return field.getAttribute("aria-invalid")==="true"&&field.getAttribute("aria-describedby")==="problem-"+i;}) && document.querySelector("#csv").disabled && document.querySelector("#print").disabled'),true);
 await t10.fill('#shift-1 [data-key=in]','12:00');
 assert.match(await t10.text('#totals'),/Worked total5:00.*5\.00/);
 assert.equal(await t10.js('!document.querySelector("#csv").disabled&&!document.querySelector("#print").disabled&&!document.querySelector("#shift-0 [data-key=in]").hasAttribute("aria-invalid")'),true);
 assert.equal(await t10.text('#problem-1'),'');
 assert.equal(await t10.js('document.querySelector("#review-input")===null'),true);
 await cdp('Target.disposeBrowserContext',{browserContextId:t10Context});
 const {browserContextId:t10ElapsedContext}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 const t10Elapsed=await tab(t10ElapsedContext);await t10Elapsed.go('/','#shift-0 input');
 await t10Elapsed.fill('#period-start','2026-11-01');
 await t10Elapsed.click('.settings > summary');await t10Elapsed.fill('#time-mode','elapsed');
 await t10Elapsed.click('#advanced-shifts > summary');await t10Elapsed.fill('#advanced-shifts [data-row="1"][data-key=date]','2026-11-01');
 await t10Elapsed.fill('#shift-0 [data-key=in]','00:45');await t10Elapsed.fill('#shift-0 [data-key=out]','01:55');
 await t10Elapsed.fill('#shift-1 [data-key=in]','01:50');await t10Elapsed.fill('#shift-1 [data-key=out]','02:10');
 await t10Elapsed.fill('#advanced-shifts [data-row="0"][data-key=endFold]','earlier');
 await t10Elapsed.fill('#advanced-shifts [data-row="1"][data-key=startFold]','earlier');
 assert.equal(await t10Elapsed.text('#problem-0'),'Overlaps shift 2 by 5 minutes (elapsed time).');
 assert.equal(await t10Elapsed.text('#problem-1'),'Overlaps shift 1 by 5 minutes (elapsed time).');
 await t10Elapsed.fill('#advanced-shifts [data-row="1"][data-key=startFold]','later');
 assert.equal(await t10Elapsed.text('#problem-0'),'');
 assert.equal(await t10Elapsed.text('#problem-1'),'');
 assert.match(await t10Elapsed.text('#totals'),/Worked total1:30.*1\.50/);
 assert.equal(await t10Elapsed.js('!document.querySelector("#csv").disabled && !document.querySelector("#print").disabled'),true);
 await cdp('Target.disposeBrowserContext',{browserContextId:t10ElapsedContext});
 await main.cmd('Page.bringToFront');await main.click('.sub:has(.names) > summary');await main.fill('#employee','=4+4 中文');await main.fill('#notes','PRIVATE-WAGE-8427');
 await main.until('document.querySelector("#save-state").textContent.includes("revision 1")','automatic save');
 await main.click('.options > summary');await main.click('#hide-rate');
 await main.until('document.querySelector("#save-state").textContent.includes("revision 2")','hide-rate save');
 const reopen=await main.js('location.search');assert.match(reopen,/^\?id=/);
 await main.go('/'+reopen,'#shift-0 input');assert.equal(await main.js('document.querySelector("#employee").value'),'=4+4 中文');
 await main.click('#deliver > summary');
 assert.equal(await main.js('document.querySelector("#deliver").open && document.querySelector("#csv").getBoundingClientRect().width>0'),true);
 await main.click('#csv');
 assert.equal(await main.js('document.querySelector("#deliver").open'),false);
 const capturedDownload=async match=>{
  for(let i=0;i<35;i++){const paths=(await readdir(temp)).filter(n=>!n.endsWith('.crdownload')&&match.test(n));if(paths.length)return join(temp,paths[0]);await hold(70);}
  throw new Error('Download missing: '+match);
 };
 await main.click('#deliver > summary');
 await main.click('#xlsx');
 const book=unpackXlsx(await readFile(await capturedDownload(/^timesheet-.*-filled-time-only\.xlsx$/)));
 assert.doesNotMatch(book.text,/PRIVATE-WAGE-8427|Hourly rate USD|Pre-tax estimate|Estimate USD/);
 assert.match(book.sheet,/Signature/);
 const csv=await readFile(await capturedDownload(/^timesheet-.*\.csv$/),'utf8');
 assert.ok(csv.startsWith('\uFEFF'));assert.ok(csv.includes('"\'=4+4 中文"'));assert.ok(!csv.includes('Hourly rate USD'));
 assert.doesNotMatch(csv,/PRIVATE-WAGE-8427/);
 assert.equal(await main.js('document.querySelector("#notes").value'),'PRIVATE-WAGE-8427');
 const privatePrint=await main.cmd('Page.printToPDF',{paperWidth:8.5,paperHeight:11});
 const privateText=spawnSync('pdftotext',['-','-'],{input:Buffer.from(privatePrint.data,'base64'),encoding:'utf8'});
 assert.equal(privateText.status,0);
 assert.match(privateText.stdout,/8:30/);
 assert.doesNotMatch(privateText.stdout,/PRIVATE-WAGE-8427|170[.]00/);
 // Chromium must print the actual repeated clock note, not just leave it in screen DOM.
 const {browserContextId:repeatPrintCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 try {
  const repeatPage=await tab(repeatPrintCtx);
  await repeatPage.go('/','#shift-0 input');
  await repeatPage.fill('#period-start','2026-10-26');
  await repeatPage.click('.settings > summary');
  await repeatPage.fill('#time-mode','elapsed');
  await repeatPage.fill('#zone','America/New_York');
  await repeatPage.click('#shift-6 .fold-day');
  await repeatPage.fill('#shift-6 [data-key=in]','01:45');
  await repeatPage.fill('#shift-6 [data-key=out]','01:15');
  await repeatPage.click('#advanced-shifts > summary');
  await repeatPage.fill('#advanced-shifts [data-row="6"][data-key=startFold]','earlier');
  await repeatPage.fill('#advanced-shifts [data-row="6"][data-key=endFold]','later');
  await repeatPage.fill('#advanced-shifts [data-row="6"][data-key=rate]','123.45');
  await repeatPage.click('.sub:has(.names) > summary');
  await repeatPage.fill('#notes','PRIVATE-FOLD-NOTE-805.37');
  await repeatPage.fill('#signature','FOLD-SIGNOFF-QA');
  assert.match(await repeatPage.text('#totals'),/0:30.*0\.50.*\$61\.73/);
  await repeatPage.click('#privacy-switch');
  assert.equal(await repeatPage.js('document.querySelector("#hide-rate").checked && !document.querySelector("#print").disabled'),true);
  assert.equal(await repeatPage.js('document.querySelector("#notes").value'), 'PRIVATE-FOLD-NOTE-805.37');
  assert.match(await repeatPage.text('#totals'),/0:30.*0\.50/);
  await repeatPage.js('window.foldCopies=[];Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:s=>{window.foldCopies.push(s);return Promise.resolve();}}})');
  await repeatPage.click('#copy-summary');
  await repeatPage.until('window.foldCopies.length===1','real time-only Copy summary invokes the clipboard once');
  const foldCopy=await repeatPage.js('window.foldCopies[0]');
  assert.match(foldCopy,/Repeated clock entries:\n2026-11-01 · In 01:45: first occurrence \(UTC-04:00\); Out 01:15: second occurrence \(UTC-05:00\)/);
  assert.match(foldCopy,/Worked: 0:30 · 0\.50 h/);
  assert.doesNotMatch(foldCopy,/PRIVATE-FOLD-NOTE|805\.37|123\.45|61\.73|Hourly rate|Estimated gross|\(\+1 day\)/i);
  for(const [paper,paperWidth,paperHeight] of [['Letter',8.5,11],['A4',8.2677,11.6929]]){
   const pdf=await repeatPage.cmd('Page.printToPDF',{paperWidth,paperHeight,printBackground:true,preferCSSPageSize:false});
   const path=join(artifacts,'repeated-clock-time-only-'+paper.toLowerCase()+'.pdf');
   await writeFile(path,Buffer.from(pdf.data,'base64'));
   const layout=spawnSync('pdftotext',['-layout',path,'-'],{encoding:'utf8'});
   assert.equal(layout.status,0,paper+': synthetic PDF opens in Poppler');
   const pages=inspectPrintedShifts(layout.stdout);
   assert.equal(pages.length,1,paper+': report fits on one printed page');
   assert.deepEqual(pages[0].rows,['2026-11-01|01:45|01:15'],paper+': original punches print on exactly one shift row');
   const line=pages[0].text.replace(/\s+/g,' ');
   assert.match(line,/Total worked:\s*0:30.*0\.50 h/,paper+': correct net duration');
   // Poppler can emit a list glyph before Entry 1 and wrap a token at its hyphen.
   // Keep both punches/occurrences tied to the specific report entry and section.
   const heading=line.indexOf('Repeated clock times'), sign=line.indexOf('Supervisor signature:',heading+1);
   const occurrenceBlock=heading>=0&&sign>heading?line.slice(heading,sign):'';
   const exactRepeatedEntry=/\bEntry 1:\s+2026-11-01\s+·\s+In 01:45: first occurrence \(UTC-\s*04:00\);\s+Out 01:15: second occurrence \(UTC-\s*05:00\)/;
   assert.ok(exactRepeatedEntry.test(occurrenceBlock),paper+': both exact offset labels physically print in the repeated section. Synthetic text: '+JSON.stringify((occurrenceBlock||line).slice(0,1200)));
   assert.match(line,/Supervisor signature:\s*FOLD-SIGNOFF-QA/,paper+': intended signature remains');
   assert.doesNotMatch(line,/PRIVATE-FOLD-NOTE|805\.37|123\.45|61\.73|Hourly rate|Estimated gross|\(\+1 day\)/i,paper+': Hide Pay and real same-day folds');
   const bbox=spawnSync('pdftotext',['-bbox',path,'-'],{encoding:'utf8'});
   assert.equal(bbox.status,0);
   const physical=[...bbox.stdout.matchAll(/<page width="([\d.]+)" height="([\d.]+)">([\s\S]*?)<\/page>/g)];
   assert.equal(physical.length,1,paper+': no blank physical continuation page');
   const [,w,h,markup]=physical[0];
   assert.ok(Math.abs(+w-paperWidth*72)<1.75&&Math.abs(+h-paperHeight*72)<1.75,paper+': expected physical paper size');
   const words=[...markup.matchAll(/xMin="([-\d.]+)" yMin="([-\d.]+)" xMax="([-\d.]+)" yMax="([-\d.]+)"/g)];
   assert.ok(words.length>0&&words.every(([,xmin,ymin,xmax,ymax])=>+xmin>=0&&+ymin>=0&&+xmax<=+w+.5&&+ymax<=+h+.5),paper+': text remains inside the physical page');
  }
  console.log('Real PDF: NY repeated clock, 30 minutes and exact two offsets on one private Letter page and one private A4 page.');
 }finally{
  await cdp('Target.disposeBrowserContext',{browserContextId:repeatPrintCtx});
 }
 // Genuine browser calculation in one disposable context, using fictional shifts only.
 const {browserContextId:roundCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 const roundingTab=await tab(roundCtx);await roundingTab.cmd('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});
 await roundingTab.go('/','#shift-0 input');
 await roundingTab.fill('#period-start','2026-12-20');
 await roundingTab.fill('#shift-0 [data-key=in]','09:04');
 await roundingTab.fill('#shift-0 [data-key=out]','17:11');
 await roundingTab.fill('#shift-0 [data-key=meal]','30');
 await roundingTab.click('#advanced-shifts > summary');
 await roundingTab.fill('#advanced-shifts [data-row="0"][data-key=mealStart]','12:05');
 await roundingTab.fill('#advanced-shifts [data-row="0"][data-key=rate]','20.00');
 await roundingTab.click('.settings > summary');
 assert.match(await roundingTab.text('#totals'),/7:37.*152\.33/);
 assert.equal(await roundingTab.js('document.querySelector("#rounding").value'),'1');
 const roundingCsv=async()=>{
  const dir=await mkdtemp(join(temp,'rounding-csv-'));
  await cdp('Browser.setDownloadBehavior',{browserContextId:roundCtx,behavior:'allow',downloadPath:dir,eventsEnabled:true});
  const {frameTree}=await roundingTab.cmd('Page.getFrameTree');
  const filename='timesheet-2026-12-20.csv';
  // A filename can appear before Chromium has written any bytes.
  // Retain the exact byte comparison, but wait for the matching native completion.
  return readCompletedWorkweekCsv(downloadEvents,{filename,frameId:frameTree.frame.id,
   trigger:()=>roundingTab.click('#csv'),read:()=>readFile(join(dir,filename))});
 };
 const roundingPdf=async tag=>{
  const document=await roundingTab.cmd('Page.printToPDF',{paperWidth:8.5,paperHeight:11,printBackground:true});
  const destination=join(artifacts,'punch-comparison-'+tag+'.pdf');
  await writeFile(destination,Buffer.from(document.data,'base64'));
  const parsed=spawnSync('pdftotext',['-layout',destination,'-'],{encoding:'utf8'});
  assert.equal(parsed.status,0,'Actual punch comparison Print PDF must open in Poppler.');
  return parsed.stdout;
 };
 const rawRoundingCsv=await roundingCsv(), rawRoundingPdf=await roundingPdf('exact');
 await roundingTab.fill('#rounding','15');
 assert.match(await roundingTab.text('#rounding-simulation strong'),/In\/Out rounding simulation/);
 assert.match(await roundingTab.text('#totals'),/7:37.*152\.33.*7:45.*\+8 min/);
 const simDetails=await roundingTab.js('document.querySelector("#rounding-simulation li").textContent');
 assert.match(simDetails,/09:04.*17:11.*entered.*09:00.*17:15.*simulated/);
 assert.match(await roundingTab.text('#rounding-help'),/meal duration stays as entered.*no separate meal-end punch/);
 assert.equal(await roundingTab.js('document.documentElement.scrollWidth<=innerWidth'),true);
 assert.equal(await roundingTab.js('document.querySelector("#shift-0 [data-key=in]").value+":"+document.querySelector("#shift-0 [data-key=out]").value'),'09:04:17:11');
 const simulatedRoundingCsv=await roundingCsv();
 assert.deepEqual(simulatedRoundingCsv,rawRoundingCsv);
 assert.match(rawRoundingCsv.toString('utf8'),/09:04.*17:11/);
 const simulatedRoundingPdf=await roundingPdf('simulated');
 assert.match(rawRoundingPdf,/09:04\s+17:11/);
 assert.match(rawRoundingPdf,/7:37/);
 assert.doesNotMatch(rawRoundingPdf,/7:45|rounding simulation/);
 assert.equal(simulatedRoundingPdf,rawRoundingPdf,'Visible printed content stays exactly the same with simulation on.');
 await roundingTab.fill('#time-mode','elapsed');
 assert.match(await roundingTab.text('#totals'),/Wall clock only.*DST calculations stay exact/);
 assert.equal(await roundingTab.js('document.querySelector("#rounding-simulation")===null'),true);
 await roundingTab.fill('#time-mode','wall');
 await roundingTab.fill('#shift-0 [data-key=out]','');
 assert.match(await roundingTab.text('#totals'),/Correct the marked inputs/);
 assert.equal(await roundingTab.js('document.querySelector("#rounding-simulation")===null'),true);
 await cdp('Target.disposeBrowserContext',{browserContextId:roundCtx});
 const {browserContextId:coverageCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 const coverageTab=await tab(coverageCtx);await coverageTab.cmd('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});
 await coverageTab.go('/','#shift-0 input');
 await coverageTab.fill('#period-start','2026-12-14');
 await coverageTab.click('.options > summary');await coverageTab.click('#federal');
 await coverageTab.fill('#shift-6 [data-key=in]','22:00');await coverageTab.fill('#shift-6 [data-key=out]','06:00');
 await coverageTab.fill('#shift-6 [data-key=meal]','30');
 assert.match(await coverageTab.text('#problem-6'),/Enter the unpaid meal start/);
 assert.equal(await coverageTab.js('document.querySelector("#csv").disabled && !document.querySelector("#workweek-coverage")'),true);
 assert.equal(await coverageTab.text('#review-input'),'Review shift 7');
 await coverageTab.click('#review-input');
 assert.equal(await coverageTab.js('document.querySelector("#advanced-shifts").open && document.activeElement.dataset.key==="mealStart" && document.activeElement.dataset.row==="6"'),true);
 await coverageTab.fill('#advanced-shifts [data-row="6"][data-key=mealStart]','23:45');
 await coverageTab.fill('#advanced-shifts [data-row="6"][data-key=rate]','20.00');
 assert.match(await coverageTab.text('#totals'),/7:30.*1:45.*35\.00.*5:45.*115\.00.*partial estimate.*150\.00/);
 assert.match(await coverageTab.text('#workweek-coverage'),/2026-12-21 00:00.*Other hours are unknown/);
 assert.doesNotMatch(await coverageTab.text('#workweek-coverage'),/2026-12-14/);
 assert.equal(await coverageTab.js('document.documentElement.scrollWidth<=innerWidth'),true);
 await coverageTab.js('window.coverageCopies=[];Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:s=>{window.coverageCopies.push(s);return Promise.resolve();}}})');
 await coverageTab.click('#copy-summary');
 const payPreviewWithCoverage=await coverageTab.js('document.querySelector("#pay-copy-preview").value');
 assert.match(payPreviewWithCoverage,/Unpaid meal: 2026-12-20 23:45 to 2026-12-21 00:15/);
 assert.match(payPreviewWithCoverage,/2026-12-21 00:00/);
 assert.match(payPreviewWithCoverage,/Estimated gross: \$150\.00[\s\S]*Partial workweek coverage/);
 assert.equal(await coverageTab.js('window.coverageCopies.length'),0);
 await coverageTab.click('#confirm-pay-copy');
 await coverageTab.until('window.coverageCopies.length===1','confirmed paid summary written to synthetic clipboard sink');
 assert.equal(await coverageTab.js('window.coverageCopies[0]'),payPreviewWithCoverage);
 const printCoverage=async tag=>{
  const real=await coverageTab.cmd('Page.printToPDF',{paperWidth:8.5,paperHeight:11,printBackground:true});
  const path=join(artifacts,'partial-workweek-'+tag+'.pdf');
  await writeFile(path,Buffer.from(real.data,'base64'));
  const result=spawnSync('pdftotext',['-layout',path,'-'],{encoding:'utf8'});
  assert.equal(result.status,0);
  return result.stdout;
 };
 const paidCoverageText=await printCoverage('paid');
 assert.match(paidCoverageText,/Partial workweek coverage[\s\S]*2026-12-21/);
 assert.match(paidCoverageText,/Estimated gross, before deductions:\s*\$150\.00/);
 assert.match(paidCoverageText,/Unpaid meal:\s+2026-12-20\s+23:45\s+to\s+2026-12-21\s+00:15/);
 const saveCoverageCsv=async()=>{
  const destination=await mkdtemp(join(temp,'workweek-coverage-csv-'));
  await cdp('Browser.setDownloadBehavior',{browserContextId:coverageCtx,behavior:'allow',downloadPath:destination,eventsEnabled:true});
  await coverageTab.click('#csv');
  for(let i=0;i<40;i++){
   const f=(await readdir(destination)).find(x=>x.endsWith('.csv'));
   if(f)return readFile(join(destination,f),'utf8');
   await hold(60);
  }
  throw Error('Coverage CSV was not downloaded.');
 };
 const coveragePaidCsv=await saveCoverageCsv();
 await writeFile(join(artifacts,'partial-workweek-paid.csv'),coveragePaidCsv);
 assert.ok(coveragePaidCsv.startsWith('\uFEFF'));
 assert.match(coveragePaidCsv,/"Week beginning","2026-12-21 00:00","Worked minutes","345","Federal estimate overtime minutes","0","Estimated gross USD","\$115\.00"/);
 assert.match(coveragePaidCsv,/"Supervisor signature",""\r\n"Workweek estimate coverage","Partial workweek coverage\. [^\r\n]+"\r\n"Meal placement entry 1","Unpaid meal: 2026-12-20 23:45 to 2026-12-21 00:15"\r\n$/);
 const coverageXlsxDir=await mkdtemp(join(temp,'meal-placement-xlsx-'));
 await cdp('Browser.setDownloadBehavior',{browserContextId:coverageCtx,behavior:'allow',downloadPath:coverageXlsxDir,eventsEnabled:true});
 await coverageTab.click('#xlsx');
 let placedWorkbook;
 for(let i=0;i<40;i++){
  const f=(await readdir(coverageXlsxDir)).find(x=>x.endsWith('.xlsx'));
  if(f){placedWorkbook=await readFile(join(coverageXlsxDir,f));break;}
  await hold(60);
 }
 assert.ok(placedWorkbook,'actual meal placement workbook downloaded');
 const placedSheet=unpackXlsx(placedWorkbook).sheet;
 assert.match(placedSheet,/Unpaid meal: 2026-12-20 23:45 to 2026-12-21 00:15/);
 numeric(placedSheet,'Pre-tax estimate USD',150);
 await coverageTab.click('#hide-rate');
 const coverageNoPayCsv=await saveCoverageCsv();
 await writeFile(join(artifacts,'partial-workweek-no-pay.csv'),coverageNoPayCsv);
 assert.match(coverageNoPayCsv,/"Supervisor signature",""\r\n"Workweek estimate coverage","Partial workweek coverage/);
 assert.match(coverageNoPayCsv,/"Week beginning","2026-12-21 00:00","Worked minutes","345","Federal estimate overtime minutes","0"\r\n/);
 assert.doesNotMatch(coverageNoPayCsv,/USD|Hourly rate|Estimated gross|\$/i);
 assert.match(coverageNoPayCsv,/Unpaid meal: 2026-12-20 23:45 to 2026-12-21 00:15/);
 await coverageTab.click('#copy-summary');
 await coverageTab.until('window.coverageCopies.length===2','time-only summary written without pay confirmation');
 const noPaySummary=await coverageTab.js('window.coverageCopies[1]');
 assert.match(noPaySummary,/Unpaid meal: 2026-12-20 23:45 to 2026-12-21 00:15/);
 assert.match(noPaySummary,/Partial workweek coverage.*Other hours are unknown/);
 assert.doesNotMatch(noPaySummary,/USD|Hourly rate|Estimated gross|\$/i);
 assert.equal(await coverageTab.js('document.querySelector("#pay-copy-review").open'),false);
 const noPayCoverageText=await printCoverage('no-pay');
 assert.match(noPayCoverageText,/Partial workweek coverage[\s\S]*2026-12-21/);
 assert.doesNotMatch(noPayCoverageText,/USD|Hourly rate|Estimated gross|\$/i);
 assert.match(noPayCoverageText,/Unpaid meal:\s+2026-12-20\s+23:45\s+to\s+2026-12-21\s+00:15/);
 await coverageTab.fill('#shift-6 [data-key=in]','09:00');
 await coverageTab.fill('#shift-6 [data-key=out]','17:00');
 await coverageTab.fill('#advanced-shifts [data-row="6"][data-key=mealStart]','12:00');
 assert.match(await coverageTab.text('#totals'),/7:30/);
 assert.equal(await coverageTab.js('document.querySelector("#workweek-coverage")===null'),true);
 const containedCsv=await saveCoverageCsv();
 assert.doesNotMatch(containedCsv,/Workweek estimate coverage/);
 await writeFile(join(artifacts,'contained-workweek-no-pay.csv'),containedCsv);
 await cdp('Target.disposeBrowserContext',{browserContextId:coverageCtx});
 const {browserContextId:dstSaveCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 const dstSave=await tab(dstSaveCtx);await dstSave.go('/','#shift-0 input');
 await dstSave.fill('#mode','daily');
 await dstSave.fill('#period-start','2026-03-08');
 await dstSave.click('.settings > summary');
 await dstSave.fill('#time-mode','elapsed');
 await dstSave.fill('#shift-0 [data-key=in]','01:15');await dstSave.fill('#shift-0 [data-key=out]','04:30');
 const savedDst='JSON.parse(localStorage.getItem("timekeeping-studio:v1"))?.records[0]';
 await dstSave.until('('+savedDst+')?.rows[0]?.in==="01:15" && ('+savedDst+')?.rows[0]?.out==="04:30"','valid dated elapsed shift actually saved');
 const validDstBytes=await dstSave.js('localStorage.getItem("timekeeping-studio:v1")');
 await dstSave.fill('#shift-0 [data-key=in]','02:15');
 await dstSave.until('document.querySelector("#save-state").textContent.includes("the In clock time does not exist")','actual save refuses nonexistent elapsed In');
 assert.equal(await dstSave.js('localStorage.getItem("timekeeping-studio:v1")'),validDstBytes);
 assert.equal(await dstSave.js('document.querySelector("#csv").disabled && document.querySelector("#print").disabled && !document.querySelector("#rescue-card").hidden'),true);
 assert.equal(await dstSave.js('document.querySelector("#shift-0 [data-key=in]").value'),'02:15');
 await dstSave.fill('#shift-0 [data-key=in]','01:15');await dstSave.fill('#shift-0 [data-key=out]','02:15');
 await dstSave.until('document.querySelector("#save-state").textContent.includes("the Out clock time does not exist")','actual save refuses nonexistent elapsed Out');
 assert.equal(await dstSave.js('localStorage.getItem("timekeeping-studio:v1")'),validDstBytes);
 await dstSave.fill('#shift-0 [data-key=in]','03:15');await dstSave.fill('#shift-0 [data-key=out]','04:30');
 await dstSave.until('('+savedDst+')?.rows[0]?.in==="03:15" && ('+savedDst+')?.rows[0]?.out==="04:30"','corrected actual shift saves again');
 assert.equal((await dstSave.js(savedDst)).id,JSON.parse(validDstBytes).records[0].id);
 assert.equal(await dstSave.js('document.querySelector("#rescue-card").hidden && !document.querySelector("#csv").disabled'),true);
 await dstSave.click('#advanced-shifts > summary');
 const mealField='#advanced-shifts [data-row="0"][data-key=mealStart]';
 await dstSave.fill('#shift-0 [data-key=in]','01:15');
 await dstSave.fill('#shift-0 [data-key=meal]','15');
 await dstSave.fill(mealField,'03:00');
 await dstSave.until('('+savedDst+')?.rows[0]?.mealStart==="03:00"','valid placed meal saved before checking the error association');
 const mealGoodBytes=await dstSave.js('localStorage.getItem("timekeeping-studio:v1")');
 await dstSave.fill(mealField,'02:10');
 await dstSave.until('document.querySelector("#save-state").textContent.includes("the Meal start clock time does not exist")','placed nonexistent meal is refused');
 assert.equal(await dstSave.js('localStorage.getItem("timekeeping-studio:v1")'),mealGoodBytes);
 const mealCheck='(()=>{const meal=document.querySelector('+JSON.stringify(mealField)+');const other=[...document.querySelectorAll("#shift-0 input, #advanced-shifts [data-row=\'0\'][data-key]:not([data-key=mealStart])")];return meal.getAttribute("aria-invalid")==="true"&&meal.getAttribute("aria-describedby")==="problem-0"&&/clock time does not exist/.test(document.getElementById("problem-0").textContent)&&other.every(f=>!f.hasAttribute("aria-invalid")&&!f.hasAttribute("aria-describedby"));})()';
 assert.equal(await dstSave.js(mealCheck),true);
 await dstSave.fill('#shift-0 [data-key=out]','');
 assert.equal(await dstSave.js('(()=>{const f=document.querySelector('+JSON.stringify(mealField)+');return !f.hasAttribute("aria-invalid")&&document.querySelector("#shift-0 [data-key=out]").getAttribute("aria-invalid")==="true"&&/both In and Out/.test(document.getElementById("problem-0").textContent);})()'),true);
 await dstSave.fill('#shift-0 [data-key=out]','04:30');
 await dstSave.fill(mealField,'03:15');
 await dstSave.until('('+savedDst+')?.rows[0]?.mealStart==="03:15" && ('+savedDst+')?.rows[0]?.out==="04:30"','corrected meal permits the original card to save');
 assert.equal(await dstSave.js('(()=>{const f=document.querySelector('+JSON.stringify(mealField)+');return !f.hasAttribute("aria-invalid")&&document.getElementById("problem-0").textContent===""&&!document.querySelector("#shift-0 [data-key=out]").hasAttribute("aria-invalid")&&!document.querySelector("#csv").disabled;})()'),true);
 await cdp('Target.disposeBrowserContext',{browserContextId:dstSaveCtx});
 // The workweek control names the invalid setting; a failed fresh editor save keeps the last valid bytes.
 const {browserContextId:anchorCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 await cdp('Browser.setDownloadBehavior',{browserContextId:anchorCtx,behavior:'allow',downloadPath:temp,eventsEnabled:true});
 const anchorPage=await tab(anchorCtx);
 await anchorPage.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await anchorPage.go('/biweekly-time-card-calculator/','#shift-0 input');
 await anchorPage.fill('#period-start','2026-03-08');await anchorPage.click('.settings > summary');await anchorPage.fill('#time-mode','elapsed');
 await anchorPage.fill('#shift-0 [data-key=in]','08:00');await anchorPage.fill('#shift-0 [data-key=out]','10:00');
 await anchorPage.until('('+savedDst+')?.rows[0]?.out==="10:00"','valid anchor with fictional punches saved');
 const validAnchorBytes=await anchorPage.js('localStorage.getItem("timekeeping-studio:v1")');
 const anchorBefore=JSON.parse(validAnchorBytes).records[0];
 await anchorPage.fill('#week-time','02:15');
 await anchorPage.until('document.querySelector("#save-state").textContent.includes("fixed workweek start time does not exist")','fresh nonexistent elapsed anchor save refused');
 assert.equal(await anchorPage.js('localStorage.getItem("timekeeping-studio:v1")'),validAnchorBytes);
 assert.match(await anchorPage.text('#week-anchor-error'),/fixed workweek start time does not exist/);
 assert.match(await anchorPage.text('#totals'),/Correct the fixed workweek start time/);
 assert.equal(await anchorPage.js('(()=>{const f=document.querySelector("#week-time");return f.value==="02:15" && f.getAttribute("aria-invalid")==="true" && f.getAttribute("aria-describedby")==="week-anchor-error" && !document.querySelector("#week-anchor-error").hidden && !document.querySelector("#shift-0 input").hasAttribute("aria-invalid") && document.querySelector("#csv").disabled && document.querySelector("#print").disabled && !document.querySelector("#rescue-card").hidden;})()'),true);
 await anchorPage.click('#rescue-download');
 const anchorRescuePath=await capturedDownload(/^timekeeping-editable-copy\.json$/);
 const anchorRescue=JSON.parse(await readFile(anchorRescuePath,'utf8'));
 await unlink(anchorRescuePath);
 assert.equal(anchorRescue.version,1);
 assert.notEqual(anchorRescue.records[0].id,anchorBefore.id);
 assert.deepEqual([anchorRescue.records[0].weekAt,anchorRescue.records[0].rows[0].in,anchorRescue.records[0].rows[0].out],['02:15','08:00','10:00']);
 assert.equal(await anchorPage.js('localStorage.getItem("timekeeping-studio:v1")'),validAnchorBytes);
 await anchorPage.fill('#week-time','03:15');
 await anchorPage.until('('+savedDst+')?.weekAt==="03:15"','corrected anchor saved');
 const correctedAnchor=await anchorPage.js(savedDst);
 assert.deepEqual([correctedAnchor.id,correctedAnchor.rev,correctedAnchor.rows[0].in,correctedAnchor.rows[0].out],[anchorBefore.id,anchorBefore.rev+1,'08:00','10:00']);
 assert.equal(await anchorPage.js('document.querySelector("#week-anchor-error").hidden && !document.querySelector("#week-time").hasAttribute("aria-invalid") && !document.querySelector("#week-time").hasAttribute("aria-describedby") && !document.querySelector("#csv").disabled && !document.querySelector("#print").disabled && document.querySelector("#rescue-card").hidden'),true);
 assert.match(await anchorPage.text('#totals'),/Worked total2:00.*2\.00/);
 await cdp('Target.disposeBrowserContext',{browserContextId:anchorCtx});
 const {browserContextId:legacyAnchorCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 const legacyAnchor=await tab(legacyAnchorCtx);await legacyAnchor.go('/biweekly-time-card-calculator/','#shift-0 input');
 const legacyAnchorCard={...anchorBefore,id:'fictional-legacy-anchor',weekAt:'02:15'};
 const oldAnchorBytes=JSON.stringify({format:'Timekeeping Studio',version:1,records:[legacyAnchorCard]});
 await legacyAnchor.js('localStorage.setItem("timekeeping-studio:v1",'+JSON.stringify(oldAnchorBytes)+')');
 await legacyAnchor.go('/biweekly-time-card-calculator/?id=fictional-legacy-anchor','#shift-0 input');
 assert.equal(await legacyAnchor.js('localStorage.getItem("timekeeping-studio:v1")'),oldAnchorBytes);
 assert.equal(await legacyAnchor.js('document.querySelector("#week-time").value'), '02:15');
 assert.match(await legacyAnchor.text('#week-anchor-error'),/fixed workweek start time does not exist/);
 assert.equal(await legacyAnchor.js('document.querySelector("#csv").disabled && document.querySelector("#shift-0 [data-key=out]").value==="10:00"'),true);
 await legacyAnchor.click('.settings > summary');
 await legacyAnchor.fill('#time-mode','wall');
 await legacyAnchor.until('('+savedDst+')?.timeMode==="wall"','wall clock can save the same 02:15 setting');
 assert.equal((await legacyAnchor.js(savedDst)).weekAt,'02:15');
 assert.equal(await legacyAnchor.js('document.querySelector("#week-anchor-error").hidden && !document.querySelector("#csv").disabled'),true);
 await cdp('Target.disposeBrowserContext',{browserContextId:legacyAnchorCtx});
 // Presets fill only an explicitly selected untouched row, without copying pay.
 const {browserContextId:presetCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 try{
  const preset=await tab(presetCtx);await preset.go('/','#shift-0 input');
  await preset.fill('#period-start','2026-12-14');
  await preset.fill('#shift-1 [data-key=in]','08:00');await preset.fill('#shift-1 [data-key=out]','09:00');await preset.fill('#shift-1 [data-key=meal]','0');
  await preset.click('#shift-presets > summary');
  assert.equal(await preset.js('Array.from(document.querySelector("#preset-shift").options).some(o=>o.value==="1")'),false,'explicit zero row excluded');
  await preset.click('#shift-0 .fold-day');
  assert.equal(await preset.js('document.querySelector("#preset-shift").value'),'0');
  await preset.click('#preset-apply');
  assert.match(await preset.text('#totals'),/8:30/);
  assert.match(await preset.text('#preset-status'),/Filled shift 1 on 2026-12-14/);
  assert.equal(await preset.js('document.querySelector("#shift-0 [data-key=in]").value'),"09:00");
  assert.equal(await preset.js(`document.querySelector('#extra-rows [data-row="0"][data-key="rate"]').value`),"");
  assert.equal(await preset.js('Array.from(document.querySelector("#preset-shift").options).some(o=>o.value==="0")'),false,'filled row excluded');
  assert.equal(await preset.js('document.querySelector("#preset-apply").disabled && document.querySelector("#preset-shift").value===""'),true);
  await preset.js('document.querySelector("#preset-apply").click()');
  assert.match(await preset.text('#totals'),/8:30/);
  await preset.click('#shift-4 .fold-day');
  assert.equal(await preset.js('document.querySelector("#preset-shift").value'),'4');
  await preset.fill('#preset-kind','night');await preset.fill('#preset-shift','2');await preset.click('#preset-apply');
  assert.match(await preset.text('#totals'),/17:00/);
  assert.equal(await preset.js('document.querySelector("#shift-2 .fold-day").ariaExpanded==="true" && document.querySelector("#preset-apply").disabled'),true);
  assert.match(await preset.text('#add-shift'),/Wed Dec 16/);
  await preset.click('#save');
  await preset.until('document.querySelector("#save-state").textContent.includes("Saved in this browser")','preset edits saved');
  const persisted=await preset.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records[0]');
  assert.deepEqual([persisted.rows[0].in,persisted.rows[0].meal,persisted.rows[0].rate,persisted.rows[1].meal,persisted.rows[2].in,persisted.rows[2].out],['09:00','30','','0','22:00','06:30']);
  await preset.click('#advanced-shifts > summary');
  await preset.js(`document.querySelector('#extra-rows [data-row="5"][data-key=rate]').focus()`);
  assert.match(await preset.text('#add-shift'),/Sat Dec 19/);
  await preset.click('#add-shift');
  assert.equal(await preset.js('document.querySelector("#preset-shift").value'),'7');
  await preset.click('#preset-apply');
  assert.match(await preset.text('#preset-status'),/Filled shift 8 on 2026-12-19/);
  assert.match(await preset.text('#totals'),/25:30/);
 }finally{await cdp('Target.disposeBrowserContext',{browserContextId:presetCtx});}
 // A saved preference is isolated from actual cards and shared by both editors.
 const {browserContextId:prefCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 try{
  const pref=await tab(prefCtx);await pref.go('/','#shift-0 input');
  const archiveBefore=await pref.js('localStorage.getItem("timekeeping-studio:v1")');
  await pref.click('#shift-presets > summary');
  await pref.fill('#preset-in','10:00');await pref.fill('#preset-out','18:30');await pref.fill('#preset-meal','45');await pref.fill('#preset-mealStart','13:00');
  await pref.click('#preset-save');
  assert.match(await pref.text('#preset-status'),/Shift preset saved only in this browser/);
  assert.equal(await pref.js('localStorage.getItem("timekeeping-studio:v1")'),archiveBefore);
  assert.equal(await pref.js('document.querySelector("#shift-0 [data-key=in]").value'),'');
  await pref.go('/biweekly-time-card-calculator/','#shift-0 input');
  await pref.click('#shift-presets > summary');
  assert.equal(await pref.js('document.querySelector("#preset-kind").value'),'saved');
  assert.deepEqual(await pref.js('["in","out","meal","mealStart"].map(k=>document.getElementById("preset-"+k).value)'),['10:00','18:30','45','13:00']);
  const second=await tab(prefCtx);await second.go('/','#shift-0 input');
  await second.click('#shift-presets > summary');
  assert.equal(await second.js('document.querySelector("#preset-kind").value'),'saved');
  await second.fill('#preset-in','11:00');
  await pref.fill('#preset-in','09:30');await pref.click('#preset-save');
  await second.until('document.querySelector("#preset-status").textContent.includes("updated in another tab")','cross-tab preset update');
  assert.equal(await second.js('document.querySelector("#preset-in").value'),'11:00','another tab did not overwrite custom edits');
  await second.fill('#preset-kind','saved');
  assert.equal(await second.js('document.querySelector("#preset-in").value'),'09:30');
  await pref.click('#preset-clear');
  assert.equal(await pref.js('localStorage.getItem("timekeeping-studio:shift-preset:v1")'),null);
  assert.equal(await pref.js('document.querySelector("#preset-in").value'),'09:30');
  await second.until('document.querySelector("#preset-status").textContent.includes("cleared in another tab")','cross-tab preset clear');
  assert.equal(await second.js('document.querySelector("#preset-kind").value'),'custom');
  assert.equal(await second.js('document.querySelector("#preset-kind option[value=saved]").disabled'),true);
  assert.equal(await second.js('document.querySelector("#preset-in").value'),'09:30');
  assert.equal(await second.js('document.querySelector("#shift-0 [data-key=in]").value'),'');
  assert.equal(await pref.js('localStorage.getItem("timekeeping-studio:v1")'),archiveBefore);
  assert.equal(await pref.js('document.querySelector("#shift-0 [data-key=in]").value'),'');
 }finally{await cdp('Target.disposeBrowserContext',{browserContextId:prefCtx});}
 // Header details are opt-in, applied only to blank fields, and can be
 // cleared from the archive without deleting existing time cards.
 const {browserContextId:headerCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 try{
  const h1=await tab(headerCtx);await h1.go('/','#shift-0 input');
  await h1.fill('#company','FICTIONAL-COMPANY');await h1.fill('#employee','FICTIONAL-EMPLOYEE');await h1.fill('#department','FICTIONAL-DEPT');
  await h1.fill('#signature','DO-NOT-SAVE-SIGNATURE');await h1.fill('#notes','DO-NOT-SAVE-NOTES');
  await h1.click('#header-pref-save');
  assert.match(await h1.text('#header-pref-status'),/Details saved on this browser only/);
  assert.deepEqual(await h1.js('JSON.parse(localStorage.getItem("timekeeping-studio:header:v1")).header'),{company:'FICTIONAL-COMPANY',employee:'FICTIONAL-EMPLOYEE',department:'FICTIONAL-DEPT'});
  const h2=await tab(headerCtx);await h2.go('/biweekly-time-card-calculator/','#shift-0 input');
  assert.equal(await h2.js('document.querySelector("#employee").value'),'','profile does not automatically populate a blank card');
  await h2.fill('#company','OTHER-COMPANY');await h2.click('#header-pref-apply');
  assert.match(await h2.text('#header-pref-status'),/Filled 2 empty field/);
  assert.deepEqual(await h2.js('["company","employee","department","signature","notes"].map(k=>document.getElementById(k).value)'),['OTHER-COMPANY','FICTIONAL-EMPLOYEE','FICTIONAL-DEPT','','']);
  await h1.fill('#employee','UPDATED-EMPLOYEE');await h1.click('#header-pref-save');
  await h2.until('document.querySelector("#header-pref-status").textContent.includes("changed in another tab")','remote header update');
  assert.doesNotMatch(await h2.text('#header-pref-status'),/UPDATED-EMPLOYEE/);
  assert.equal(await h2.js('document.querySelector("#employee").value'),'FICTIONAL-EMPLOYEE');
  assert.equal(await h2.text('#time-pref-status'),'','header changes do not change the time notice');
  const archive=await tab(headerCtx);await archive.go('/my-timesheets/','#clear-header-pref');
  await archive.click('#clear-header-pref');
  assert.match(await archive.text('#library-message'),/Saved header details cleared/);
  await h2.until('document.querySelector("#header-pref-status").textContent.includes("cleared in another tab")','remote header removal');
  assert.equal(await archive.js('localStorage.getItem("timekeeping-studio:header:v1")'),null);
  assert.equal(await h2.js('document.querySelector("#employee").value'),'FICTIONAL-EMPLOYEE');
  await h2.click('#header-pref-apply');
  assert.match(await h2.text('#header-pref-status'),/No saved details/);
 }finally{await cdp('Target.disposeBrowserContext',{browserContextId:headerCtx});}
 // Bulk rates fill only missing rates on complete work shifts, and the
 // saved preference never changes a card without a separate Apply action.
 const {browserContextId:bulkRateCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 try{
  const page=await tab(bulkRateCtx);await page.go('/','#shift-0 input');
  for(const i of [0,1]){
   await page.fill('#shift-'+i+' [data-key=in]','09:00');await page.fill('#shift-'+i+' [data-key=out]','17:00');await page.fill('#shift-'+i+' [data-key=meal]','30');
  }
  await page.fill('#extra-rows [data-row="1"][data-key=rate]','0');
  await page.fill('#bulk-rate','20');
  await page.click('#bulk-rate-save');
  assert.equal(await page.js(`document.querySelector('#extra-rows [data-row="0"][data-key=rate]').value`),'');
  await page.click('#bulk-rate-apply');
  assert.match(await page.text('#bulk-rate-status'),/Filled 1 missing hourly rate/);
  assert.deepEqual(await page.js('[...document.querySelectorAll("#extra-rows [data-key=rate]")].map(el=>el.value)'),['20.00','0','','','','','']);
  assert.match(await page.text('#totals'),/\$150\.00/);
  await page.click('#hide-rate');
  assert.equal(await page.js('document.querySelector("#bulk-rate-panel").hidden'),true);
  assert.equal(await page.js('document.querySelector("#bulk-rate").value'),'');
  await page.click('#hide-rate');
  const next=await tab(bulkRateCtx);await next.go('/biweekly-time-card-calculator/','#shift-0 input');
  assert.equal(await next.js('document.querySelector("#bulk-rate").value'),'');
  await next.click('#bulk-rate-load');
  assert.equal(await next.js('document.querySelector("#bulk-rate").value'),'20.00');
  assert.ok((await next.js('[...document.querySelectorAll("#extra-rows [data-key=rate]")].map(el=>el.value)')).every(value=>value===''));
  const archive=await tab(bulkRateCtx);await archive.go('/my-timesheets/','#clear-rate-pref');
  await archive.click('#clear-rate-pref');assert.match(await archive.text('#library-message'),/Saved hourly rate cleared/);
  await next.until('document.querySelector("#bulk-rate-status").textContent.includes("cleared in another tab")','saved rate removal reached the editor');
  assert.equal(await next.js('document.querySelector("#bulk-rate").value'),'20.00','remote clear preserves current input');
  await next.click('#bulk-rate-load');assert.match(await next.text('#bulk-rate-status'),/No saved rate/);
 }finally{await cdp('Target.disposeBrowserContext',{browserContextId:bulkRateCtx});}
 // Reusable time settings are not automatically applied to new cards.
 const {browserContextId:timePrefCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 try{
  const first=await tab(timePrefCtx);await first.go('/','#shift-0 input');
  await first.fill('#time-mode','elapsed');await first.fill('#zone','America/Chicago');await first.fill('#week-time','07:00');await first.fill('#rounding','15');
  await first.click('#time-pref-save');assert.match(await first.text('#time-pref-status'),/Time settings saved/);
  const second=await tab(timePrefCtx);await second.go('/biweekly-time-card-calculator/','#shift-0 input');
  const readSettings='["time-mode","zone","week-time","rounding"].map(k=>document.getElementById(k).value)';
  assert.deepEqual(await second.js(readSettings),['wall','America/New_York','00:00','1']);
  await second.click('#time-pref-apply');assert.match(await second.text('#time-pref-status'),/Saved time settings applied/);
  assert.deepEqual(await second.js(readSettings),['elapsed','America/Chicago','07:00','15']);
  await second.fill('#shift-0 [data-key=in]','09:00');
  await second.fill('#rounding','5');
  await second.click('#time-pref-apply');assert.match(await second.text('#time-pref-status'),/No settings changed/);
  assert.deepEqual(await second.js(readSettings),['elapsed','America/Chicago','07:00','5']);
  assert.equal(await second.js('document.querySelector("#shift-0 [data-key=in]").value'),'09:00');
  await first.fill('#rounding','6');await first.click('#time-pref-save');
  await second.until('document.querySelector("#time-pref-status").textContent.includes("changed in another tab")','remote time update');
  assert.deepEqual(await second.js(readSettings),['elapsed','America/Chicago','07:00','5']);
  const archive=await tab(timePrefCtx);await archive.go('/my-timesheets/','#clear-time-pref');
  await archive.click('#clear-time-pref');assert.match(await archive.text('#library-message'),/Saved time settings cleared/);
  await second.until('document.querySelector("#time-pref-status").textContent.includes("cleared in another tab")','remote time removal');
  assert.equal(await second.js('document.querySelector("#shift-0 [data-key=in]").value'),'09:00');
  assert.deepEqual(await second.js(readSettings),['elapsed','America/Chicago','07:00','5']);
  await second.click('#time-pref-apply');assert.match(await second.text('#time-pref-status'),/No saved time settings/);
 }finally{await cdp('Target.disposeBrowserContext',{browserContextId:timePrefCtx});}
 // Applying Monday never erases pre-entered details or adds a second shift to a date.
 const {browserContextId:mondayCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 const monday=await tab(mondayCtx);await monday.go('/','#shift-0 input');
 await monday.fill('#period-start','2026-12-14');
 await monday.click('.options > summary');await monday.click('#show-project');
 await monday.click('#advanced-shifts > summary');
 const field=(row,key)=>'[data-row="'+row+'"][data-key="'+key+'"]';
 const put=(row,key,value)=>monday.fill(field(row,key),value);
 const rowAccess=`(()=>[...document.querySelectorAll('#advanced-shifts [data-key=date]')].map(date=>{
   const values=Object.fromEntries([...document.querySelectorAll('[data-row="'+date.dataset.row+'"][data-key]')]
     .map(el=>[el.dataset.key,el.type==='checkbox'?el.checked:el.value]));
   return values;
 }))()`;
 await put(0,'in','09:00');await put(0,'out','17:00');await put(0,'meal','30');
 await put(0,'project','FICTIONAL-MONDAY');await put(0,'rate','20');
 await put(1,'project','FICTIONAL-TUESDAY-ALREADY-SET');await put(1,'rate','35');await put(1,'meal','0');
 await put(3,'in','10:00');await put(3,'out','14:00');
 await monday.click('#add-shift');await put(7,'date','2026-12-17');
 await monday.click('#add-shift');await put(8,'date','2026-12-18');
 const before=await monday.js(rowAccess);
 for(const i of [2,4,8])assert.deepEqual([before[i].in,before[i].meal,before[i].rate,before[i].project,before[i].kind,before[i].overnight],['','','','','work',false]);
 await monday.click('#apply-monday');
 assert.match(await monday.text('#export-msg'),/filled 2 untouched weekday rows/);
 const after=await monday.js(rowAccess);
 assert.deepEqual(after.map(row=>row.date),before.map(row=>row.date),'scheduled dates remain unchanged');
 for(const i of [0,1,3,5,6,7,8])assert.deepEqual(after[i],before[i],'existing or extra row '+i+' remains unchanged');
 assert.deepEqual([after[1].in,after[1].meal,after[1].rate,after[1].project],['','0','35','FICTIONAL-TUESDAY-ALREADY-SET']);
 for(const i of [2,4])assert.deepEqual(after[i],{...before[0],date:before[i].date},'one Monday shift copied into untouched date '+before[i].date);
 await monday.click('#apply-monday');
 assert.match(await monday.text('#export-msg'),/No untouched Tuesday–Friday rows/);
 assert.deepEqual(await monday.js(rowAccess),after,'applying again is a no-op');
 await monday.until('JSON.parse(localStorage.getItem("timekeeping-studio:v1"))?.records[0]?.rows[4]?.in==="09:00"','two Monday copies saved locally');
 const storedMonday=await monday.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records[0].rows');
 assert.deepEqual([storedMonday[1].meal,storedMonday[1].rate,storedMonday[1].project,storedMonday[7].in,storedMonday[8].in],['0','35','FICTIONAL-TUESDAY-ALREADY-SET','','']);
 await cdp('Target.disposeBrowserContext',{browserContextId:mondayCtx});
 const {browserContextId:zeroMealCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 const zeroMeal=await tab(zeroMealCtx);await zeroMeal.go('/','#shift-0 input');
 await zeroMeal.fill('#period-start','2026-12-14');
 await zeroMeal.fill(field(0,'in'),'09:00');await zeroMeal.fill(field(0,'out'),'17:00');await zeroMeal.fill(field(0,'meal'),'30');
 await zeroMeal.fill(field(1,'meal'),'0');
 await zeroMeal.click('#apply-monday');
 assert.match(await zeroMeal.text('#export-msg'),/filled 3 untouched weekday rows/);
 assert.deepEqual(await zeroMeal.js(`[document.querySelector('#shift-1 [data-key=in]').value,document.querySelector('#shift-1 [data-key=meal]').value,document.querySelector('#shift-2 [data-key=in]').value]`),['','0','09:00'],'explicit zero alone is a detail; genuinely blank Wednesday still fills');
 await cdp('Target.disposeBrowserContext',{browserContextId:zeroMealCtx});
 // An elapsed weekday fill must be atomic when a target civil date never occurred.
 const {browserContextId:skippedFridayCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 const skippedFriday=await tab(skippedFridayCtx);await skippedFriday.go('/','#shift-0 input');
 const skippedFridayCard={id:'fictional-skipped-friday',rev:1,updated:'2026-12-21T08:00:00.000Z',mode:'weekly',
  start:'2011-12-26',weekAt:'00:00',timeMode:'elapsed',zone:'Pacific/Apia',interval:1,
  rows:Array.from({length:7},(_,i)=>({date:i<6?'2011-12-'+(26+i):'2012-01-01',...(i===0?{in:'09:00',out:'17:00',meal:'30'}:{})}))};
 const skippedFridayArchive=JSON.stringify({format:'Timekeeping Studio',version:1,records:[skippedFridayCard]});
 await skippedFriday.js('(()=>{if(location.hostname!=="127.0.0.1")throw Error("fixture requires loopback");localStorage.setItem("timekeeping-studio:v1",'+JSON.stringify(skippedFridayArchive)+');return true})()');
 const skippedFridayPath='/?id='+skippedFridayCard.id;
 await skippedFriday.go(skippedFridayPath,'#shift-0 input');
 assert.match(await skippedFriday.text('#totals'),/7:30/);
 await skippedFriday.click('#apply-monday');
 assert.match(await skippedFriday.text('#export-msg'),/No rows were changed.*2011-12-30.*does not exist/);
 assert.deepEqual(await skippedFriday.js('[1,2,3,4].map(i=>document.querySelector("#shift-"+i+" [data-key=in]").value)'),['','','','']);
 assert.match(await skippedFriday.text('#totals'),/7:30/);
 assert.equal(await skippedFriday.js('document.querySelector("#csv").disabled'),false);
 assert.equal(await skippedFriday.js('localStorage.getItem("timekeeping-studio:v1")'),skippedFridayArchive);
 await cdp('Target.disposeBrowserContext',{browserContextId:skippedFridayCtx});
 // A blank Tuesday can still collide with Wednesday's existing early shift.
 const {browserContextId:overnightFillCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 const overnightFill=await tab(overnightFillCtx);await overnightFill.go('/','#shift-0 input');
 await overnightFill.fill('#period-start','2026-12-14');
 await overnightFill.fill('#shift-0 [data-key=in]','22:00');
 await overnightFill.fill('#shift-0 [data-key=out]','06:00');
 await overnightFill.fill('#shift-2 [data-key=in]','05:00');
 await overnightFill.fill('#shift-2 [data-key=out]','08:00');
 await overnightFill.click('#save');
 await overnightFill.until('document.querySelector("#save-state").textContent.includes("Saved in this browser")','original overnight worked time saved');
 const overnightFillArchive=await overnightFill.js('localStorage.getItem("timekeeping-studio:v1")');
 assert.match(await overnightFill.text('#totals'),/11:00/);
 await overnightFill.click('#apply-monday');
 assert.match(await overnightFill.text('#export-msg'),/No rows were changed.*2026-12-15.*Overlaps shift 3 by 60 minutes/);
 assert.deepEqual(await overnightFill.js('[1,2,3,4].map(i=>document.querySelector("#shift-"+i+" [data-key=in]").value)'),['','05:00','','']);
 assert.match(await overnightFill.text('#totals'),/11:00/);
 assert.equal(await overnightFill.js('document.querySelector("#csv").disabled'),false);
 assert.equal(await overnightFill.js('localStorage.getItem("timekeeping-studio:v1")'),overnightFillArchive);
 await cdp('Target.disposeBrowserContext',{browserContextId:overnightFillCtx});

 // A date-only leave entry has no midnight punch; a genuinely missing date still fails.
 const {browserContextId:dateOnlyLeaveCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 const dateOnlyLeave=await tab(dateOnlyLeaveCtx);await dateOnlyLeave.go('/','#shift-0');
 const leaveFixture=(id,start,date,zone)=>({id,rev:1,updated:'2026-12-21T08:00:00.000Z',mode:'weekly',start,
  weekAt:'00:00',timeMode:'elapsed',zone,interval:1,rows:[{date,kind:'leave',leaveMinutes:'480',rate:'20'}]});
 const midnightLeave=leaveFixture('ci-midnight-leave','2026-09-01','2026-09-06','America/Santiago');
 const missingDateLeave=leaveFixture('ci-missing-day-leave','2011-12-26','2011-12-30','Pacific/Apia');
 const leaveArchive=JSON.stringify({format:'Timekeeping Studio',version:1,records:[midnightLeave,missingDateLeave]});
 await dateOnlyLeave.js('(()=>{if(location.hostname!=="127.0.0.1")throw Error("fixture requires loopback");localStorage.setItem("timekeeping-studio:v1",'+JSON.stringify(leaveArchive)+');return true})()');
 await dateOnlyLeave.go('/?id='+midnightLeave.id,'#shift-0');
 assert.match(await dateOnlyLeave.text('#totals'),/Paid non-worked time.*8:00.*not overtime hours/);
 assert.match(await dateOnlyLeave.text('#totals'),/\$160\.00/);
 assert.equal(await dateOnlyLeave.js('document.querySelector("#csv").disabled'),false);
 await dateOnlyLeave.go('/?id='+missingDateLeave.id,'#shift-0');
 assert.match(await dateOnlyLeave.text('#problem-0'),/paid leave date does not exist/);
 assert.equal(await dateOnlyLeave.js('document.querySelector("#csv").disabled'),true);
 assert.equal(await dateOnlyLeave.js('localStorage.getItem("timekeeping-studio:v1")'),leaveArchive);
 await cdp('Target.disposeBrowserContext',{browserContextId:dateOnlyLeaveCtx});


 // Real unload prompt and editable download on a blocked save, in a disposable profile.
 const {browserContextId:rescueCtx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 await cdp('Browser.setDownloadBehavior',{browserContextId:rescueCtx,behavior:'allow',downloadPath:temp,eventsEnabled:true});
 const rescue=await tab(rescueCtx);await rescue.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:800,deviceScaleFactor:1,mobile:true});
 await rescue.go('/','#shift-0 input');
 const cancelableBeforeUnload='(()=>{const event=new Event("beforeunload",{cancelable:true});window.dispatchEvent(event);return event.defaultPrevented;})()';
 assert.equal(await rescue.js(cancelableBeforeUnload),false);
 await rescue.js('window.savedSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==="timekeeping-studio:v1")throw new DOMException("synthetic quota","QuotaExceededError");return window.savedSet.call(this,k,v);}');
 await rescue.click('.sub:has(.names) > summary');await rescue.fill('#notes','SYNTHETIC UNSAVED, 中文');
 await rescue.fill('#shift-0 [data-key=in]','09:00');
 assert.equal(await rescue.js(cancelableBeforeUnload),true);
 assert.equal(await rescue.js('document.querySelector("#csv").disabled && document.querySelector("#print").disabled'),true);
 await rescue.until('document.querySelector("#save-state").textContent.includes("Browser storage is full")','quota is reported while input remains');
 assert.equal(await rescue.js('localStorage.getItem("timekeeping-studio:v1")'),null);
 assert.equal(await rescue.js('!document.querySelector("#rescue-card").hidden && document.documentElement.scrollWidth<=innerWidth'),true);
 assert.match(await rescue.text('#rescue-note'),/even hidden pay rates.*separate card/);
 const tap=await rescue.js('(()=>{const e=document.querySelector("h1");e.scrollIntoView();const r=e.getBoundingClientRect();return {x:Math.round(r.left+12),y:Math.round(r.top+12)};})()');
 await rescue.cmd('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...tap});
 await rescue.cmd('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...tap});
 assert.equal(await rescue.js('navigator.userActivation.hasBeenActive'),true);
 const navBefore=nativeDialogs.length;
 const pendingNavigation=rescue.cmd('Page.navigate',{url:base+'/my-timesheets/'});pendingNavigation.catch(()=>{});
 for(let i=0;i<45&&nativeDialogs.length===navBefore;i++)await hold(60);
 assert.equal(nativeDialogs.at(-1),'beforeunload');
 await rescue.cmd('Page.handleJavaScriptDialog',{accept:false});
 await pendingNavigation;
 assert.equal(await rescue.js('location.pathname'),'/');
 assert.equal(await rescue.js('document.querySelector("#notes").value'),'SYNTHETIC UNSAVED, 中文');
 await rescue.click('#rescue-download');
 const rescueFile=await capturedDownload(/^timekeeping-editable-copy\.json$/);
 const rescueRecord=JSON.parse(await readFile(rescueFile,'utf8')).records[0];
 assert.equal(rescueRecord.notes,'SYNTHETIC UNSAVED, 中文');assert.equal(rescueRecord.rows[0].in,'09:00');assert.equal(rescueRecord.rows[0].out,'');
 assert.equal(await rescue.js('localStorage.getItem("timekeeping-studio:v1")'),null);
 assert.equal(await rescue.js(cancelableBeforeUnload),true);
 await rescue.js('Storage.prototype.setItem=window.savedSet;');await rescue.click('#save');
 await rescue.until('document.querySelector("#save-state").textContent.includes("revision 1")','autosave recovered');
 assert.equal(await rescue.js('document.querySelector("#rescue-card").hidden'),true);
 assert.equal(await rescue.js(cancelableBeforeUnload),false);
 assert.notEqual(await rescue.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records[0].id'),rescueRecord.id);
 await rescue.go('/my-timesheets/','#record-list article');
 assert.equal(nativeDialogs.length,navBefore+1,'clean navigation shows no unsaved warning');

 const saved=await tab(ctx);await saved.go('/my-timesheets/','#record-list > article');
 assert.equal(await saved.js('document.querySelector(\'meta[name=robots]\').content'),'noindex, follow');
 const link=await saved.js('new URL(document.querySelector("#record-list a").href).search'); assert.match(link,/^\?id=/);
 await saved.click('#backup');
 const backupPath=await capturedDownload(/^timekeeping-backup\.json$/);const backup=await readFile(backupPath,'utf8');
 assert.equal(JSON.parse(backup).records[0].employee,'=4+4 中文');
 const selectFile=async (path,destination=saved)=>{
  const {root}=await destination.cmd('DOM.getDocument');
  const {nodeId}=await destination.cmd('DOM.querySelector',{nodeId:root.nodeId,selector:'#restore-file'});
  await destination.cmd('DOM.setFileInputFiles',{nodeId,files:[path]});
 };
 await selectFile(backupPath);await saved.click('#restore-button');
 await saved.until('document.querySelector("dialog").open','restore confirmation');
 assert.equal(await saved.text('#confirm-text'),'New cards to add: 0. Already present: 1. Conflicting cards left unchanged: 0. Existing cards to overwrite: 0.');
 await saved.click('dialog button[value=confirm]');
 await saved.until('document.querySelector("#library-message").textContent.includes("1 already present")','idempotent restore');
 const corrupted=join(temp,'broken.json');await writeFile(corrupted,'{ "format": ');
 await selectFile(corrupted);await saved.click('#restore-button');
 await saved.until('document.querySelector("#library-message").textContent.includes("not valid JSON")','bad backup preserved');
 assert.equal(await saved.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records[0].employee'),'=4+4 中文');
 await main.go('/'+link,'#shift-0 input');
 const concurrent=await tab(ctx);await concurrent.go('/'+link,'#shift-0 input');
 const addition=JSON.parse(backup);addition.records.push({...addition.records[0],id:'restore-demo-new-card',employee:'Only in synthetic backup'});
 const mixedBackup=join(temp,'mixed-restore.json');await writeFile(mixedBackup,JSON.stringify(addition));
 const savedBytes=await saved.js('localStorage.getItem("timekeeping-studio:v1")');
 await saved.cmd('Page.bringToFront');await selectFile(mixedBackup);await saved.click('#restore-button');
 await saved.until('document.querySelector("dialog").open','mixed restore preview');
 assert.equal(await saved.text('#confirm-text'),'New cards to add: 1. Already present: 1. Conflicting cards left unchanged: 0. Existing cards to overwrite: 0.');
 await saved.click('dialog button[value=cancel]');
 assert.equal(await saved.js('localStorage.getItem("timekeeping-studio:v1")'),savedBytes);
 await saved.click('#restore-button');
 await saved.until('document.querySelector("dialog").open','restore review remains open after second click');
 await main.cmd('Page.bringToFront');await main.fill('#employee','Locally saved first');await main.until('document.querySelector("#save-state").textContent.includes("revision 3")','new main revision');
 const updatedBytes=await main.js('localStorage.getItem("timekeeping-studio:v1")');
 await saved.cmd('Page.bringToFront');await saved.click('dialog button[value=confirm]');
 await saved.until('document.querySelector("#library-message").textContent.includes("matching saved card changed")','stale restore safely rejected');
 assert.equal(await saved.js('localStorage.getItem("timekeeping-studio:v1")'),updatedBytes);
 await saved.click('#restore-button');
 await saved.until('document.querySelector("dialog").open','re-review recalculates conflict count');
 assert.equal(await saved.text('#confirm-text'),'New cards to add: 1. Already present: 0. Conflicting cards left unchanged: 1. Existing cards to overwrite: 0.');
 await saved.click('dialog button[value=cancel]');
 const {browserContextId:restoreContext}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 const restoreTarget=await tab(restoreContext);await restoreTarget.go('/my-timesheets/','#restore-file');
 await selectFile(mixedBackup,restoreTarget);await restoreTarget.click('#restore-button');
 await restoreTarget.until('document.querySelector("dialog").open','clean profile restore review');
 assert.equal(await restoreTarget.text('#confirm-text'),'New cards to add: 2. Already present: 0. Conflicting cards left unchanged: 0. Existing cards to overwrite: 0.');
 assert.equal(await restoreTarget.js('localStorage.getItem("timekeeping-studio:v1")'),null);
 await restoreTarget.click('dialog button[value=confirm]');
 await restoreTarget.until('document.querySelector("#library-message").textContent.includes("2 added")','reviewed cards actually restored');
 assert.equal(await restoreTarget.js('localStorage.getItem("timekeeping-studio:v1")'),JSON.stringify(addition));
 await restoreTarget.go('/?id=restore-demo-new-card','#shift-0 .fold-day');
 await restoreTarget.click('#shift-1 .fold-day');
 const restoredIn=addition.records[1].rows[0].in;
 assert.ok(restoredIn);
 assert.deepEqual(await restoreTarget.js('[document.querySelector("#entry-0").inert,document.querySelector("#shift-0 [data-key=in]").value]'),[true,restoredIn]);
 await restoreTarget.js('document.querySelector("#shift-0 .fold-day").focus()');
 await restoreTarget.enterKey();
 await restoreTarget.tabKey();
 assert.deepEqual(await restoreTarget.js('[document.activeElement.closest(".quick").id,document.activeElement.dataset.key,document.activeElement.value,document.querySelector("#entry-0").inert]'),['shift-0','in',restoredIn,false]);
 assert.equal(await restoreTarget.js('localStorage.getItem("timekeeping-studio:v1")'),JSON.stringify(addition));
 await restoreTarget.go('/my-timesheets/','#restore-file');
 await selectFile(rescueFile,restoreTarget);await restoreTarget.click('#restore-button');
 await restoreTarget.until('document.querySelector("dialog").open','editable rescue file can be reviewed');
 assert.match(await restoreTarget.text('#confirm-text'),/New cards to add: 1.*Existing cards to overwrite: 0/);
 await restoreTarget.click('dialog button[value=confirm]');
 await restoreTarget.until('document.querySelectorAll("#record-list article").length===3','editable rescue adds only its new card');
 await restoreTarget.go('/?id='+rescueRecord.id,'#shift-0 input');
 assert.equal(await restoreTarget.js('document.querySelector("#notes").value'),'SYNTHETIC UNSAVED, 中文');
 assert.equal(await restoreTarget.js('document.querySelector("#shift-0 [data-key=in]").value+":"+document.querySelector("#shift-0 [data-key=out]").value'),'09:00:');
 // Bulk deletion reviews the exact archive. Reload expires in-memory undo.
 await restoreTarget.go('/my-timesheets/','#record-list article');
 await restoreTarget.click('#clear-cards');
 await restoreTarget.until('document.querySelector("#confirm-dialog").open','bulk delete review');
 assert.match(await restoreTarget.text('#confirm-text'),/3 saved card/);
 await restoreTarget.click('#confirm-dialog button[value=cancel]');
 assert.equal(await restoreTarget.js('document.querySelectorAll("#record-list article").length'),3);
 await restoreTarget.click('#clear-cards');
 const clearEditor=await tab(restoreContext);await clearEditor.go('/?id=restore-demo-new-card','#shift-0 input');
 await clearEditor.cmd('Page.bringToFront');
 await clearEditor.fill('#employee','Synthetic changed after clear review');
 await clearEditor.until('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records.some(c=>c.id==="restore-demo-new-card"&&c.employee==="Synthetic changed after clear review")','new revision while clear review open');
 await restoreTarget.cmd('Page.bringToFront');await restoreTarget.click('#confirm-dialog button[value=confirm]');
 await restoreTarget.until('document.querySelector("#library-message").textContent.includes("Nothing was removed")','stale bulk delete refused');
 assert.equal(await restoreTarget.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records.length'),3);
 await restoreTarget.click('#clear-cards');
 await restoreTarget.click('#confirm-dialog button[value=confirm]');
 await restoreTarget.until('document.querySelector("#clear-cards").disabled && !document.querySelector("#record-list article")','confirmed archive deletion');
 assert.equal(await clearEditor.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records.length'),0);
 await restoreTarget.go('/my-timesheets/','#clear-cards');
 assert.equal(await restoreTarget.js('document.querySelector("#clear-cards").disabled && document.querySelector("#undo-delete").hidden'),true);
 await selectFile(mixedBackup,restoreTarget);await restoreTarget.click('#restore-button');
 await restoreTarget.until('document.querySelector("#confirm-dialog").open','restore after bulk delete');
 await restoreTarget.click('#confirm-dialog button[value=confirm]');
 await restoreTarget.until('document.querySelectorAll("#record-list article").length===2','archive recovered from backup');
 // Native IndexedDB migration is opt-in, with legacy bytes retained until verification.
 const legacyBytes=await restoreTarget.js('localStorage.getItem("timekeeping-studio:v1")');
 await restoreTarget.click('#migrate-storage');
 assert.match(await restoreTarget.text('#confirm-text'),/2 saved card/);
 await restoreTarget.click('#confirm-dialog button[value=cancel]');
 assert.equal(await restoreTarget.js('localStorage.getItem("timekeeping-studio:v1")'),legacyBytes);
 await restoreTarget.js('window.originalSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==="timekeeping-studio:v1"&&v.includes("IndexedDB"))throw new Error("synthetic quota");return window.originalSet.call(this,k,v)};');
 await restoreTarget.click('#migrate-storage');await restoreTarget.click('#confirm-dialog button[value=confirm]');
 await restoreTarget.until('document.querySelector("#library-message").textContent.includes("original saved archive remains unchanged")','failed migration preserves source');
 assert.equal(await restoreTarget.js('localStorage.getItem("timekeeping-studio:v1")'),legacyBytes);
 await restoreTarget.js('Storage.prototype.setItem=window.originalSet');
 await restoreTarget.click('#migrate-storage');await restoreTarget.click('#confirm-dialog button[value=confirm]');
 await restoreTarget.until('document.querySelector("#storage-label").textContent.includes("IndexedDB")','verified IndexedDB upgrade');
 assert.match(await restoreTarget.js('localStorage.getItem("timekeeping-studio:v1")'),/IndexedDB/);
 const ledgerBytes='(async()=>{const {indexedLedger}=await import("/assets/core/browser-archive.mjs?v=ledger1");return indexedLedger(indexedDB).read()})()';
 assert.equal(await restoreTarget.js(ledgerBytes),legacyBytes);
 await restoreTarget.go('/my-timesheets/','#record-list article');
 await restoreTarget.until('document.querySelectorAll("#record-list article").length===2','IndexedDB archive reopens');
 const migratedEditor=await tab(restoreContext);await migratedEditor.go('/?id=restore-demo-new-card','#shift-0 input');
 await migratedEditor.cmd('Page.bringToFront');await migratedEditor.fill('#employee','Synthetic IndexedDB editor');
 await migratedEditor.until('document.querySelector("#save-state").textContent.includes("Saved in this browser")','IndexedDB edit saved');
 const persisted=JSON.parse(await migratedEditor.js(ledgerBytes));
 assert.equal(persisted.records.find(c=>c.id==="restore-demo-new-card").employee,'Synthetic IndexedDB editor');
 await restoreTarget.cmd('Page.bringToFront');
 await restoreTarget.until('document.querySelector("#record-list").textContent.includes("Synthetic IndexedDB editor")','IndexedDB archive updates across tabs');
 await restoreTarget.click('#clear-cards');
 await restoreTarget.until('document.querySelector("#confirm-dialog").open','IndexedDB clear review opens');
 await restoreTarget.click('#confirm-dialog button[value=confirm]');
 await restoreTarget.until('document.querySelector("#clear-cards").disabled && document.querySelector("#library-message").textContent.includes("removed")','IndexedDB clear succeeds');
 assert.equal(JSON.parse(await restoreTarget.js(ledgerBytes)).records.length,0);
 await restoreTarget.click('#undo-delete');
 await restoreTarget.until('document.querySelector("#undo-delete").hidden && document.querySelector("#record-list article")','IndexedDB undo restores saved cards');
 assert.deepEqual(JSON.parse(await restoreTarget.js(ledgerBytes)),persisted);
 await restoreTarget.click('#clear-cards');await restoreTarget.click('#confirm-dialog button[value=confirm]');
 await restoreTarget.until('document.querySelector("#clear-cards").disabled','clear restored cards');
 await selectFile(mixedBackup,restoreTarget);await restoreTarget.click('#restore-button');
 await restoreTarget.until('document.querySelector("#confirm-dialog").open','IndexedDB backup review');
 await restoreTarget.click('#confirm-dialog button[value=confirm]');
 await restoreTarget.until('document.querySelectorAll("#record-list article").length===2','IndexedDB backup restored');
 assert.equal(await restoreTarget.js(ledgerBytes),legacyBytes);
 await cdp('Target.disposeBrowserContext',{browserContextId:restoreContext});
 await concurrent.cmd('Page.bringToFront');
 await concurrent.fill('#employee','Other tab unsaved');
 await concurrent.until('document.querySelector("#save-state").textContent.includes("has not overwritten")','same record concurrent protection');
 assert.equal(await concurrent.js('!document.querySelector("#rescue-card").hidden && document.querySelector("#employee").value==="Other tab unsaved"'),true);
 assert.equal(await main.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records[0].employee'),'Locally saved first');
 await saved.click('[data-copy]');
 await saved.until('document.querySelector("#cycle-copy-dialog").open','saved copy opens a preview');
 assert.match(await saved.text('#cycle-copy-range'),/→.*through.*worked shift/);
 assert.equal(await saved.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records.length'),1);
 await saved.click('#cycle-copy-dialog button[value=cancel]');
 assert.equal(await saved.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records.length'),1);
 await saved.click('[data-copy]');
 await saved.click('#cycle-copy-dialog button[value=confirm]');
 await saved.until('location.pathname==="/" && Boolean(document.querySelector("#shift-0 input"))','duplicate next period opens');
 assert.equal(await saved.js('document.querySelector("#signature").value'),'');
 assert.equal(await saved.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records.length'),2);
 const library=await tab(ctx);await library.go('/my-timesheets/','#record-list article');
 await library.click('[data-delete]');await library.until('document.querySelector("dialog").open','delete confirmation');
 await library.click('dialog button[value=cancel]');assert.equal(await library.js('document.querySelectorAll("#record-list article").length'),2);
 await library.click('[data-delete]');await library.click('dialog button[value=confirm]');await library.until('document.querySelectorAll("#record-list article").length===1','approved local synthetic delete');
 // A conflicting tab can keep editing independently without a download/import round trip.
 const savedBeforeFork=await concurrent.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records[0]');
 assert.equal(await concurrent.js('!document.querySelector("#save-separate").hidden'),true);
 await concurrent.click('#save-separate');
 await concurrent.until('document.querySelector("#export-msg").textContent.includes("Separate card saved")','preserve conflicted edits');
 const forkId=await concurrent.js('new URL(location.href).searchParams.get("id")');
 assert.notEqual(forkId,savedBeforeFork.id);
 await concurrent.fill('#employee','Editing the copy');
 await concurrent.until('document.querySelector("#save-state").textContent.includes("revision 2")','autosave new identity');
 const afterFork=await concurrent.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records');
 assert.equal(afterFork.length,2);
 assert.deepEqual(afterFork.find(x=>x.id===savedBeforeFork.id),savedBeforeFork);
 assert.equal(afterFork.find(x=>x.id===forkId).employee,'Editing the copy');
 await concurrent.go('/?id='+forkId,'#shift-0 input');
 assert.equal(await concurrent.js('document.querySelector("#employee").value'),'Editing the copy');
 const {browserContextId:otContext}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 await cdp('Browser.setDownloadBehavior',{browserContextId:otContext,behavior:'allow',downloadPath:temp,eventsEnabled:true});
 const ot=await tab(otContext);await ot.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await ot.go('/overtime-calculator/','.overtime-row');
 await ot.fill('#rate-check','20.01');
 assert.equal(await ot.text('#rate-preview'),'1.5× · $30.015/hr   ·   2× · $40.02/hr');
 assert.equal(await ot.js('document.querySelector("#ot-csv").disabled'),true);
 await ot.fill('#rate-check','20.011');
 assert.match(await ot.text('#rate-preview'),/two decimal places/);
 await ot.fill('#rate-check','');
 assert.equal(await ot.text('#rate-preview'),'');
 await ot.js('(()=>{const native=window.confirm;const state={calls:[],allow:false,restore:()=>{window.confirm=native;}};window.otRemoveReview=state;window.confirm=(message)=>{state.calls.push(message);return state.allow;};return true;})()');
 await ot.click('#ot-rows button[data-remove="2"]');
 assert.equal(await ot.js('window.otRemoveReview.calls.length'),0);
 assert.equal(await ot.js('document.activeElement.getAttribute("aria-label")'),'Remove pay line 2');
 await ot.click('#ot-add');
 await ot.fill('#ot-rows [data-i="1"][data-k=description]','Unfinished fictional repair');
 await ot.click('#ot-rows button[data-remove="1"]');
 assert.match(await ot.js('window.otRemoveReview.calls[0]'),/Remove pay line 2/);
 assert.equal(await ot.js('document.querySelector(\'#ot-rows [data-i="1"][data-k=description]\').value'),'Unfinished fictional repair');
 assert.equal(await ot.js('document.querySelectorAll(".overtime-row").length'),3);
 await ot.js('(window.otRemoveReview.allow=true)');
 await ot.click('#ot-rows button[data-remove="1"]');
 assert.equal(await ot.js('window.otRemoveReview.calls.length'),2);
 assert.equal(await ot.js('document.querySelectorAll(".overtime-row").length'),2);
 assert.equal(await ot.js('document.activeElement.getAttribute("aria-label")'),'Remove pay line 2');
 assert.equal(await ot.js('document.querySelector(\'#ot-rows [data-i="1"][data-k=description]\').value'),'');
 await ot.click('#ot-add');
 await ot.js('window.otRemoveReview.restore();delete window.otRemoveReview');
 const otButtonsOff='document.querySelector("#ot-xlsx").disabled&&document.querySelector("#ot-csv").disabled&&document.querySelector("#ot-print").disabled';
 assert.equal(await ot.js(otButtonsOff),true);
 assert.equal(await ot.js('document.documentElement.scrollWidth<=innerWidth'),true);
 // Real worksheet controls preserve any partial edit when example replace is canceled.
 await ot.js('(()=>{const native=window.confirm;const review={calls:0,allow:false,restore:()=>{window.confirm=native;}};window.otExampleReview=review;window.confirm=()=>{review.calls++;return review.allow;};return true;})()');
 for(const [key,value,empty] of [['description','Fictional draft note',''],['minutes','15',''],['multiplier','15','10']]){
  const sel='#ot-rows [data-i="0"][data-k="'+key+'"]';
  const before=await ot.js('window.otExampleReview.calls');
  await ot.fill(sel,value);await ot.click('#ot-example');
  assert.equal(await ot.js('window.otExampleReview.calls'),before+1);
  assert.equal(await ot.js('document.querySelector('+JSON.stringify(sel)+').value'),value);
  await ot.fill(sel,empty);
 }
 await ot.click('#ot-example');
 assert.equal(await ot.js('window.otExampleReview.calls'),3,'prepared example loads freely in an untouched worksheet');
 assert.match(await ot.text('#ot-result'),/\$160\.00.*6:00/);
 assert.equal(await ot.js('document.querySelector("#ot-result .summary-main .summary-value").textContent'),"$160.00");
 assert.equal(await ot.js('document.querySelector("#ot-result .summary-stat .summary-value").textContent'),"6:00");
 for(const width of [320,390,650,651,768,900,901,1024,1100,1101,1280]){
  await ot.cmd('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<800});
  assert.equal(await ot.js('document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll(".overtime-row input,.overtime-row select,.summary-main,.summary-stat")].every(e=>{const b=e.getBoundingClientRect();return b.left>=0&&b.right<=innerWidth+1&&b.height>=44})'),true,'manual worksheet layout '+width);
  const widths=await ot.js('(()=>{const ctx=document.createElement("canvas").getContext("2d");return [...document.querySelectorAll(".overtime-row select")].map(e=>{const s=getComputedStyle(e);ctx.font=s.font;const text=Math.max(...[...e.options].map(o=>ctx.measureText(o.textContent).width));return {actual:e.clientWidth,required:Math.ceil(text+parseFloat(s.paddingLeft)+parseFloat(s.paddingRight)+18)};});})()');
  assert.ok(widths.length>0 && widths.every(x=>x.actual>=x.required),'full pay type label '+width+' '+JSON.stringify(widths));
 }
 await ot.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});

 await ot.fill('#ot-rows [data-i="0"][data-k=description]','Fictional confirmed replacement');
 await ot.js('window.otExampleReview.allow=true');
 await ot.click('#ot-example');
 assert.equal(await ot.js('window.otExampleReview.calls'),4);
 await ot.js('window.otExampleReview.restore();delete window.otExampleReview');
 assert.match(await ot.text('#ot-result'),/\$160\.00.*6:00/);
 assert.equal(await ot.js('document.querySelector("#ot-csv").getBoundingClientRect().right<=innerWidth&&document.querySelector("#ot-print").getBoundingClientRect().right<=innerWidth'),true);
 // A partly cleared native date must remain in the field, not disappear
 // when another pay line is added/removed; neither report can use old dates.
 const dateFirst='#ot-rows [data-i="0"][data-k=date]';
 await ot.cmd('Page.bringToFront');
 await ot.js('document.querySelector('+JSON.stringify(dateFirst)+').focus()');
 const dateDelete={key:'Delete',code:'Delete',windowsVirtualKeyCode:46,nativeVirtualKeyCode:46};
 await ot.cmd('Input.dispatchKeyEvent',{type:'keyDown',...dateDelete});
 await ot.cmd('Input.dispatchKeyEvent',{type:'keyUp',...dateDelete});
 const dateDraft=()=>ot.js('document.querySelector('+JSON.stringify(dateFirst)+').validity.badInput');
 assert.equal(await dateDraft(),true,'native date has an unfinished segment');
 assert.match(await ot.text('#ot-err-0'),/Finish entering a valid date/);
 assert.equal(await ot.js(otButtonsOff),true);
 const rowsBeforeDate=await ot.js('document.querySelectorAll(".overtime-row").length');
 await ot.click('#ot-add');
 assert.match(await ot.text('#ot-export-message'),/Finish entering the highlighted date/);
 await ot.click('#ot-rows [data-remove="1"]');
 assert.equal(await ot.js('document.querySelectorAll(".overtime-row").length'),rowsBeforeDate);
 assert.equal(await dateDraft(),true);
 assert.equal(await ot.js(otButtonsOff),true);
 await ot.fill(dateFirst,'2026-12-19');
 assert.match(await ot.text('#ot-result'),/\$160\.00.*6:00/);
 assert.equal(await ot.js(otButtonsOff),false);
 // A native unfinished numeric value is not the optional blank minute zero.
 const minutesFirst='#ot-rows [data-i="0"][data-k=minutes]';
 await ot.fill(minutesFirst,'');
 await ot.cmd('Input.insertText',{text:'e'});
 assert.equal(await ot.js('(()=>{const m=document.querySelector('+JSON.stringify(minutesFirst)+');return m.validity.badInput&&m.value===""})()'),true);
 assert.match(await ot.text('#ot-err-0'),/Finish entering a valid number/);
 assert.match(await ot.text('#ot-result'),/Complete the flagged lines/);
 assert.equal(await ot.js(otButtonsOff),true);
 await ot.fill(minutesFirst,'15');
 assert.match(await ot.text('#ot-result'),/\$165\.00.*6:15/);
 assert.equal(await ot.js(otButtonsOff),false);
 // An unfinished input must survive structural actions until corrected or explicitly discarded.
 await ot.click(minutesFirst);
 await ot.cmd('Input.insertText',{text:'e'});
 const otRowCount=await ot.js('document.querySelectorAll("#ot-rows .overtime-row").length');
 const minutesStillUnfinished=()=>ot.js('document.querySelector('+JSON.stringify(minutesFirst)+').validity.badInput');
 assert.equal(await minutesStillUnfinished(),true);
 await ot.click('#ot-add');
 assert.match(await ot.text('#ot-export-message'),/Finish entering the highlighted number/);
 assert.equal(await ot.js('document.querySelectorAll("#ot-rows .overtime-row").length'),otRowCount);
 assert.equal(await minutesStillUnfinished(),true);
 await ot.click('#ot-rows [data-remove="1"]');
 assert.equal(await ot.js('document.querySelectorAll("#ot-rows .overtime-row").length'),otRowCount);
 assert.equal(await minutesStillUnfinished(),true);
 assert.equal(await ot.js(otButtonsOff),true);
 await ot.fill(minutesFirst,'15');
 assert.match(await ot.text('#ot-result'),/\$165\.00.*6:15/);
 assert.equal(await ot.js(otButtonsOff),false);
 await ot.fill(minutesFirst,'');
 assert.match(await ot.text('#ot-result'),/\$160\.00.*6:00/);
 // A malformed-only extra row still requires explicit confirmation to discard.
 await ot.click('#ot-add');
 const minutesFourth='#ot-rows [data-i="3"][data-k=minutes]';
 await ot.fill(minutesFourth,'');
 assert.equal(await ot.js('document.activeElement===document.querySelector('+JSON.stringify(minutesFourth)+')'),true);
 await ot.cmd('Input.insertText',{text:'e'});
 assert.equal(await ot.js('document.querySelector(\'#ot-rows [data-i="3"][data-k=minutes]\').validity.badInput'),true);
 await ot.js('(()=>{const native=window.confirm;window.otDiscardCheck={count:0,allow:false,restore:()=>window.confirm=native};window.confirm=()=>{window.otDiscardCheck.count++;return window.otDiscardCheck.allow;};return true;})()');
 await ot.click('#ot-rows [data-remove="3"]');
 assert.equal(await ot.js('window.otDiscardCheck.count'),1);
 assert.equal(await ot.js('document.querySelector(\'#ot-rows [data-i="3"][data-k=minutes]\').validity.badInput'),true);
 await ot.js('(window.otDiscardCheck.allow=true)');
 await ot.click('#ot-rows [data-remove="3"]');
 assert.equal(await ot.js('window.otDiscardCheck.count'),2);
 await ot.js('window.otDiscardCheck.restore();delete window.otDiscardCheck');
 assert.equal(await ot.js('document.querySelectorAll("#ot-rows .overtime-row").length'),3);
 assert.match(await ot.text('#ot-result'),/\$160\.00.*6:00/);
 const otPdf=async(tag,paperWidth=8.5,paperHeight=11)=>{
  const data=await ot.cmd('Page.printToPDF',{paperWidth,paperHeight,printBackground:true,preferCSSPageSize:false});
  const path=join(artifacts,'manual-overtime-'+tag+'.pdf');await writeFile(path,Buffer.from(data.data,'base64'));
  const file=spawnSync('pdftotext',['-layout',path,'-'],{encoding:'utf8'});assert.equal(file.status,0);
  return {path,text:file.stdout};
 };
 const otCsv=async(tag)=>{
  await ot.click('#ot-csv'); await ot.click('#review-export');
  const path=await capturedDownload(/^manual-overtime-estimate\.csv$/);
  const bytes=await readFile(path);await unlink(path);
  assert.deepEqual([...bytes.subarray(0,3)],[239,187,191]);
  await writeFile(join(artifacts,'manual-overtime-'+tag+'.csv'),bytes);
  return bytes.toString('utf8');
 };
 await ot.js('(()=>{window.print=()=>{window.otClickedPrint=true;};return true;})()');
 await ot.click('#ot-print'); await ot.click('#review-export');
 assert.equal(await ot.js('window.otClickedPrint && document.querySelector("#print-report tbody").rows.length===3'),true);
 assert.match((await otPdf('160')).text,/Worked: 6:00.*\$160\.00/);
 assert.match(await otCsv('160'),/"","Total estimate before deductions","360","","","160\.00"/);
 await ot.click('#ot-xlsx'); await ot.click('#review-export');
 numeric(unpackXlsx(await readFile(await capturedDownload(/^overtime-worksheet-filled\.xlsx$/))).sheet,'Pre-tax estimate USD',160);
 await ot.click('#ot-hide-pay');
 await ot.click('#ot-xlsx'); await ot.click('#review-export');
 await ot.click('#ot-csv'); await ot.click('#review-export');
 const privateBook=unpackXlsx(await readFile(await capturedDownload(/^overtime-worksheet-filled-time-only\.xlsx$/)));
 const privateCsv=await readFile(await capturedDownload(/^manual-time-only\.csv$/),'utf8');
 for(const output of [privateBook.text,privateCsv,(await otPdf('hidden')).text]){
  assert.doesNotMatch(output,/160\.00|Hourly rate|multiplier|estimate USD/i);
  assert.match(output,/Total worked/i);
 }
 await ot.click('#ot-hide-pay');
 await ot.fill('#ot-rows [data-i="1"][data-k=minutes]','60');
 assert.equal(await ot.js(otButtonsOff),true);
 assert.match(await ot.text('#ot-result'),/Complete the flagged lines/);
 const invalidPrint=(await otPdf('invalid')).text;
 assert.match(invalidPrint,/Worksheet not ready to\s+print/);
 assert.doesNotMatch(invalidPrint,/\$160\.00|Fictional rate example|2026-12-19/);
 for(let i=0;i<3;i++){
  const selector=key=>'#ot-rows [data-i="'+i+'"][data-k="'+key+'"]';
  await ot.fill(selector('hours'),'0');await ot.fill(selector('minutes'),'20');await ot.fill(selector('rate'),'10');
  await ot.fill(selector('multiplier'),'10');
  await ot.fill(selector('description'),i===0?'\u2060 =fictional, "中文"':'Fictional third '+(i+1));
 }
 assert.match(await ot.text('#ot-result'),/\$10\.00.*1:00/);
 const thirdsCsv=await otCsv('round-once');
 assert.equal(thirdsCsv.split('\r\n').filter(x=>x.endsWith(',"3.33"')).length,3);
 assert.match(thirdsCsv,/"'\u2060 =fictional, ""中文"""/);
 assert.match(thirdsCsv,/"","Total estimate before deductions","60","","","10\.00"/);
 const thirdsPdf=(await otPdf('round-once')).text;
 assert.match(thirdsPdf,/Worked: 1:00.*\$10\.00/);
 assert.equal((thirdsPdf.match(/\$3\.33/g)??[]).length,3);
 assert.equal(await ot.js('localStorage.length'),0);
 const otLong='WRAPBEGIN'+('syntheticpayline'.repeat(8))+'WRAPEND';
 await ot.js(`(()=>{for(let i=3;i<46;i++)document.querySelector('#ot-add').click();
  for(let i=0;i<46;i++){
    const values={date:'2026-12-'+(19+Math.floor(i/12)),description:'OT-ROW-'+String(i+1).padStart(2,'0')+(i===0?' '+${JSON.stringify(otLong)}:''),hours:'1',minutes:'0',rate:'20',multiplier:'10'};
    for(const [k,v] of Object.entries(values)){
      const el=document.querySelector('#ot-rows [data-i="'+i+'"][data-k="'+k+'"]');el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));
    }
  }return true;})()`);
 assert.match(await ot.text('#ot-result'),/\$920\.00.*46:00/);
 for(const [tag,w,h] of [['letter',8.5,11],['a4',8.2677,11.6929]]){
  const {path,text}=await otPdf('46-'+tag,w,h);
  const pages=text.split('\f').filter(p=>p.trim()),data=pages.filter(p=>p.includes('OT-ROW-'));
  assert.ok(data.length>1,tag+' manual worksheet spans pages');
  for(const page of data)assert.match(page,/Date[^\n]*Description[^\n]*Worked[^\n]*Hourly rate[^\n]*Multiplier[^\n]*Line estimate/,tag+' repeats visible table headings');
  assert.deepEqual((text.match(/OT-ROW-\d{2}/g)??[]),Array.from({length:46},(_,i)=>'OT-ROW-'+String(i+1).padStart(2,'0')));
  assert.ok(text.replace(/\s/g,'').includes(otLong),tag+' retains long unbroken text');
  assert.match(text,/Worked: 46:00.*\$920\.00/);
  const pdf=await readFile(path);assert.ok(pdf.length>10000&&pdf.length<200000,tag+' bounded PDF bytes');
 }
 const longCsv=await otCsv('46-lines');
 assert.ok(Buffer.byteLength(longCsv)>1000&&Buffer.byteLength(longCsv)<20000);
 assert.equal((longCsv.match(/OT-ROW-\d{2}/g)??[]).length,46);
 assert.match(longCsv,/"","Total estimate before deductions","2760","","","920\.00"/);
 assert.equal(await ot.js('localStorage.length'),0);
 await cdp('Target.disposeBrowserContext',{browserContextId:otContext});
 const pto=await tab(ctx);await pto.go('/pto-accrual-calculator/','#pto-example');
 await pto.click('#pto-example');assert.match(await pto.text('#pto-result'),/14\.00 h.*10\.00 h.*17\.00 h/);
 assert.match(await pto.text('#pto-result'),/No use date entered: 4\.00 h deducted at the end/);
 assert.equal(await pto.js('document.querySelector("#pto-result .summary-main .summary-value").textContent'),"14.00 h");
 assert.equal(await pto.js('document.querySelectorAll("#pto-result .summary-stat").length'),4);
 for(const width of [320,390,768,1280]){
  await pto.cmd('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<800});
  assert.equal(await pto.js('document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll("#ptoform input,#ptoform select,#pto-result .summary-main,#pto-result .summary-stat")].filter(e=>e.getClientRects().length).every(e=>{const b=e.getBoundingClientRect();return b.left>=0&&b.right<=innerWidth+1&&b.height>=44})'),true,'PTO layout '+width);
  if(width<=390){
   await pto.until('!document.querySelector("#pto-list").hidden','daily balances visible');
   assert.equal(await pto.text('#pto-list details:last-child strong'),'Balance 14.00 h');
   assert.equal(await pto.js('[...document.querySelectorAll("#pto-list summary, #pto-csv, #pto-view")].every(el=>el.offsetHeight>=44 && el.scrollWidth<=el.clientWidth+1)'),true,'mobile controls fit '+width);
   await pto.click('#pto-view');
   assert.equal(await pto.js('document.querySelector("#ledger").scrollWidth>document.querySelector("#ledger").clientWidth'),true,'mobile ledger scrolls within its own region');
   await pto.click('#pto-view');
  }else{
   await pto.until('document.querySelector("#pto-list").hidden && !document.querySelector("#ledger").hidden','wide ledger visible');
  }
 }

 assert.match(await pto.text('#pto-use-guide'),/end of its date.*capped credit, then use/);
 assert.equal(await pto.js('document.querySelectorAll("#ledger tbody tr").length'),2);
 assert.match(await pto.text('#ledger'),/Carryover.*17.00.*Pay date.*10.00.*4.00.*14.00/s);
 await pto.click('#pto-csv'); await pto.click('#review-export');
 const leaveCsv=await readFile(await capturedDownload(/^pto-activity\.csv$/),'utf8');
 assert.equal(leaveCsv.charCodeAt(0),0xfeff);
 assert.deepEqual(leaveCsv.trim().split('\r\n').slice(1),[
   '"2027-01-01","","Carryover","25","17","0","0","0","8"',
   '"2027-01-31","","Pay date + Leave","8","0","10","0","4","14"'
 ]);
 await pto.js('document.querySelector("[name=leaveLog]").focus()');
 await pto.cmd('Input.insertText',{text:' '.repeat(3200)+'2027-01-02 5'});
 await pto.click('#ptoform button[type=submit]');
 assert.match(await pto.text('#pto-result'),/100 short dated PTO use lines/);
 assert.equal(await pto.js('document.querySelector("#pto-download").hidden'),true);
 await pto.fill('[name=leaveLog]','');
 await pto.fill('[name=annual]','100');
 assert.equal(await pto.js('document.querySelector("#pto-download").hidden'),true);
 const ptoFields={hireDate:'2026-01-01',balanceDate:'2026-12-01',projectDate:'2026-12-31',annual:'96',balance:'78',used:'8',max:'80',carry:'',frequency:'monthly'};
 for(const [key,value] of Object.entries(ptoFields))await pto.fill('#ptoform [name="'+key+'"]',value);
 const ptoSubmit=()=>pto.click('#ptoform button[type=submit]');
 // Fractions are retained internally, but the displayed rows must reconcile.
 for(const [key,value] of Object.entries({hireDate:'2026-01-01',balanceDate:'2026-01-01',
   projectDate:'2026-03-31',annual:'1',balance:'0',used:'0',max:'',carry:''}))await pto.fill('[name='+key+']',value);
 await ptoSubmit();
 assert.deepEqual(await pto.js('[...document.querySelectorAll("#ledger tbody tr")].map(row=>[...row.querySelectorAll("td")].slice(1).map(cell=>cell.textContent))'),[
   ['0.00','0.00','0.08','0.00','0.00','0.08'],
   ['0.08','0.00','0.09','0.00','0.00','0.17'],
   ['0.17','0.00','0.08','0.00','0.00','0.25']
 ]);
 assert.match(await pto.text('#pto-result'),/Projected balance: 0\.25 h.*credits 0\.25 h/);
 for(const [key,value] of Object.entries(ptoFields))await pto.fill('#ptoform [name="'+key+'"]',value);
 await pto.fill('[name=usedDate]','2026-12-15');await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/Projected balance: 78\.00 h.*credits 8\.00 h.*cap 0\.00 h.*2026-12-15: 8\.00 h; balance before 78\.00 h, after 70\.00 h/);
 await pto.fill('[name=usedDate]','2026-12-31');await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/Projected balance: 72\.00 h.*credits 2\.00 h.*cap 6\.00 h.*2026-12-31: 8\.00 h; balance before 80\.00 h, after 72\.00 h/);
 await pto.fill('[name=usedDate]','');await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/Projected balance: 72\.00 h.*No use date entered: 8\.00 h deducted at the end/);
 await pto.fill('[name=used]','0');
 await pto.fill('[name=leaveLog]','2026-12-31 2\n2026-12-15 8');await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/Projected balance: 76\.00 h.*10\.00 h used across 2 dated entries/);
 assert.deepEqual(await pto.js('[...document.querySelectorAll("#ledger tbody tr")].map(row=>[row.children[0].textContent,row.children[1].textContent,row.children[6].textContent,row.children[7].textContent])'),[
  ['2026-12-15','Leave','8.00','70.00'],['2026-12-31','Pay date + Leave','2.00','76.00']
 ]);
 await pto.fill('[name=balance]','2');
 assert.equal(await pto.text('#pto-result'),'');
 await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/Balance falls below zero on 2026-12-15/);
 await pto.fill('[name=leaveLog]','2026-12-15 8\n2026-12-15 2');await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/line 2:.*Combine PTO use on the same date/);
 await pto.fill('[name=leaveLog]','2026-12-15 8\n2026-12-32 2');await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/line 2:.*valid calendar date/);
 assert.equal(await pto.js('document.querySelectorAll("#ledger tbody tr").length'),0);
 await pto.fill('[name=leaveLog]','');
 await pto.fill('[name=balance]','78');
 await pto.fill('[name=used]','8');
 await pto.fill('[name=usedDate]','2026-12-01');await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/opening balance is for the end of that date.*from the next day/);
 await pto.fill('[name=frequency]','hourly');
 await pto.fill('[name=hourlyRate]','4.25');
 await pto.fill('[name=workLog]','2026-12-20,8');
 await pto.fill('[name=frequency]','weekly');
 await pto.fill('[name=nextPayDate]','2026-12-18');
 await pto.fill('[name=extraPay]','credit');
 await pto.fill('[name=frequency]','monthly');
 await pto.fill('[name=usedDate]','2027-01-01');await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/after the projection date/);
 await pto.js('(()=>{const native=window.confirm;window.ptoReview={calls:0,allow:false,restore:()=>{window.confirm=native;}};window.confirm=()=>{window.ptoReview.calls++;return window.ptoReview.allow;};return true;})()');
 const priorPtoOutput=await pto.text('#pto-result');
 await pto.click('#pto-example');
 assert.equal(await pto.js('window.ptoReview.calls'),1);
 assert.equal(await pto.js('document.querySelector("[name=usedDate]").value'),'2027-01-01');
 assert.equal(await pto.text('#pto-result'),priorPtoOutput);
 assert.deepEqual(await pto.js('["hourlyRate","workLog","nextPayDate","extraPay"].map(n=>document.querySelector("#ptoform").elements[n].value)'),['4.25','2026-12-20,8','2026-12-18','credit']);
 await pto.fill('[name=leaveLog]','2027-01-01 1');
 await pto.js('(window.ptoReview.allow=true)');
 await pto.click('#pto-example');
 assert.equal(await pto.js('window.ptoReview.calls'),2);
 await pto.js('window.ptoReview.restore()');
 assert.deepEqual(await pto.js('["hourlyRate","workLog","nextPayDate","extraPay"].map(n=>document.querySelector("#ptoform").elements[n].value)'),['','','','']);
 assert.equal(await pto.js('document.querySelector("[name=usedDate]").value'),'');
 assert.equal(await pto.js('document.querySelector("[name=leaveLog]").value'),'');
 assert.match(await pto.text('#pto-result'),/Projected balance: 14\.00 h/);
 // Opening and projection dates are both end-of-day: no next payroll is needed.
 for(const period of ['weekly','biweekly']){
  for(const [key,value] of Object.entries({frequency:period,hireDate:'2026-01-01',
    balanceDate:'2026-12-21',projectDate:'2026-12-21',annual:'120',balance:'12',
    used:'4',usedDate:'',max:'',carry:'',nextPayDate:''}))await pto.fill('[name='+key+']',value);
  assert.equal(await pto.js('document.querySelector("#next-pay").hidden && document.querySelector("[name=nextPayDate]").disabled'),true);
  await ptoSubmit();
  assert.match(await pto.text('#pto-result'),/opening balance is for the end of that date/);
  assert.equal(await pto.js('document.querySelector("#pto-download").hidden'),true);
  await pto.fill('[name=usedDate]','2026-12-21');await ptoSubmit();
  assert.match(await pto.text('#pto-result'),/opening balance is for the end of that date/);
  await pto.fill('[name=usedDate]','');
  await pto.fill('[name=projectDate]','2026-12-22');
  assert.equal(await pto.js('!document.querySelector("#next-pay").hidden && document.querySelector("[name=nextPayDate]").required && !document.querySelector("[name=nextPayDate]").checkValidity()'),true);
  await pto.fill('[name=nextPayDate]','2026-12-23');
  await pto.fill('[name=projectDate]','2026-12-21');
  await pto.fill('[name=projectDate]','2026-12-22');
  assert.equal(await pto.js('document.querySelector("[name=nextPayDate]").value'),'2026-12-23');
  await ptoSubmit();
  assert.match(await pto.text('#pto-result'),/Projected balance: 8\.00 h.*credits 0\.00 h in 0 credit event\(s\)/);
 }


 await pto.fill('[name=frequency]','hourly');
 for(const [key,val] of Object.entries({hireDate:'2026-01-01',balanceDate:'2026-12-19',
   projectDate:'2026-12-20',hourlyRate:'4',balance:'10',used:'2',usedDate:'',max:'',carry:'',workLog:''}))
  await pto.fill('[name='+key+']',val);
 await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/Use one date and actual hours per line/);
 await pto.fill('[name=workLog]','2026-12-20 0');await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/Projected balance: 8\.00 h.*credits 0\.00 h in 0 credit event\(s\)/);
 assert.deepEqual(await pto.js('[...document.querySelectorAll("#ledger tbody tr")].map(r=>r.children[1].textContent)'),['Leave']);
 await pto.fill('[name=projectDate]','2026-12-21');
 await pto.fill('[name=workLog]','2026-12-20 0\n2026-12-21 8');await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/Projected balance: 8\.32 h.*credits 0\.32 h in 1 credit event\(s\)/);
 assert.equal(await pto.js('document.querySelectorAll("#ledger tbody tr").length'),1);
 await pto.fill('[name=workLog]','2026-12-20 0\n2026-12-20 8');await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/one unique date/);
 await pto.fill('[name=workLog]','2026-12-20 24.01');await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/0–24 hours worked/);

 assert.equal(await pto.js('document.querySelector("[name=openingBasis]").value'),'snapshot');
 for(const [key,value] of Object.entries({frequency:'annual',hireDate:'2027-01-01',balanceDate:'2027-01-01',
   projectDate:'2027-01-01',balance:'0',annual:'80',used:'8',usedDate:'2027-01-01',max:'80',carry:'40',negative:'block'}))
  await pto.fill('[name='+key+']',value);
 await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/opening balance is for the end of that date/);
 await pto.fill('[name=openingBasis]','plan-year-opening');
 assert.equal(await pto.text('#pto-opening-date-label'),'Plan-year opening date');
 assert.match(await pto.text('#pto-use-guide'),/on or after the opening date/);
 assert.equal(await pto.text('#pto-result'),'','changing basis clears the old projection');
 await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/Projected balance: 72\.00 h.*credits 80\.00 h in 1 credit event/);
 assert.deepEqual(await pto.js('[...document.querySelectorAll("#ledger tbody tr")].map(r=>[...r.children].map(c=>c.textContent))'),[
  ['2027-01-01','Carryover + Annual grant + Leave','0.00','0.00','80.00','0.00','8.00','72.00'],
 ]);
 await pto.fill('[name=frequency]','weekly');
 assert.equal(await pto.js('!document.querySelector("#next-pay").hidden && document.querySelector("[name=nextPayDate]").required'),true);
 await pto.fill('[name=openingBasis]','snapshot');
 assert.equal(await pto.js('document.querySelector("#next-pay").hidden && document.querySelector("[name=nextPayDate]").disabled'),true);
 assert.equal(await pto.text('#ledger'),'');
 assert.match(await pto.text('#pto-opening-date-label'),/end of day/);
 await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/opening balance is for the end of that date/);
 console.log('PTO plan-year opening: native controls, one +80/-8 opening-day row, next payday state and unchanged default guard.');
 for(const [key,value] of Object.entries({frequency:'weekly',hireDate:'2026-09-01',balanceDate:'2027-03-03',
   projectDate:'2027-03-11',balance:'0',annual:'416',used:'0',usedDate:'',max:'',carry:'',negative:'block',
   nextPayDate:'2027-03-05',extraPay:'skip',resetMonth:'1',waitDays:'0'}))
  await pto.fill('[name='+key+']',value);
 const adjustmentState=()=>pto.js('(()=>{const form=document.querySelector("#ptoform");return [document.querySelector("#pto-pay-adjustments").open,document.querySelector("#pto-pay-adjustment-fields").disabled,form.elements.useConfirmedPayroll.checked,form.elements.confirmedPayThrough.required];})()');
 const firstRow=()=>pto.js('[...document.querySelectorAll("#ledger tbody tr:first-child > *")].slice(0,2).map(e=>e.textContent)');
 await ptoSubmit();
 assert.deepEqual(await adjustmentState(),[false,true,false,false],'ordinary PTO defaults to a collapsed, disabled pay calendar');
 assert.match(await pto.text('#pto-result'),/Projected balance: 8\.00 h/);
 assert.deepEqual(await firstRow(),['2027-03-05','Pay date']);
 await pto.click('#pto-pay-adjustments > summary');
 await pto.click('[name=useConfirmedPayroll]');
 assert.deepEqual(await adjustmentState(),[true,false,true,true]);
 assert.match(await pto.text('#pto-next-pay-label'),/normal scheduled payday/);
 assert.equal(await pto.text('#pto-result'),'','switching schedule clears the prior projection');
 await pto.click('#pto-pay-adjustments > summary');
 await ptoSubmit();
 assert.deepEqual(await adjustmentState(),[true,false,true,true],'missing required coverage reveals the closed optional fields');
 await pto.fill('[name=confirmedPayThrough]','2027-03-10');
 await pto.fill('[name=changedPaydays]','2027-03-05 2027-03-04');
 await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/Confirm the dated pay calendar through the projection date/);
 assert.equal(await pto.text('#ledger'),'');
 await pto.fill('[name=confirmedPayThrough]','2027-03-19');
 await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/Projected balance: 8\.00 h.*calendar confirmed through 2027-03-19/);
 assert.deepEqual(await firstRow(),['2027-03-04','Pay date · originally scheduled 2027-03-05']);
 await unlink(await capturedDownload(/^pto-activity[.]csv$/));
 await pto.click("#pto-csv"); await pto.click('#review-export');
 assert.match(await readFile(await capturedDownload(/^pto-activity[.]csv$/),"utf8"),/"2027-03-04","2027-03-05","Pay date"/);
 assert.equal(await pto.text('#ledger thead th:first-child'),'Actual date');
 assert.equal(await pto.js('document.querySelectorAll("#ledger tbody tr").length'),1);
 await pto.fill('[name=used]','12');
 await pto.fill('[name=usedDate]','2027-03-11');
 await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/exceeds the available balance on 2027-03-11/);
 assert.equal(await pto.text('#ledger'),'');
 await pto.fill('[name=projectDate]','2027-03-12');
 await pto.fill('[name=usedDate]','2027-03-12');
 await pto.click('#pto-pay-adjustments > summary');
 assert.deepEqual(await adjustmentState(),[false,false,true,true],'closing the disclosure preserves the opted-in schedule');
 await ptoSubmit();
 assert.match(await pto.text('#pto-result'),/Projected balance: 4\.00 h/);
 assert.deepEqual(await pto.js('[...document.querySelectorAll("#ledger tbody th")].map(e=>e.textContent)'),['2027-03-04','2027-03-12']);
 await pto.click('#pto-pay-adjustments > summary');
 await pto.click('[name=useConfirmedPayroll]');
 await pto.fill('[name=used]','0');await pto.fill('[name=usedDate]','');
 await ptoSubmit();
 assert.deepEqual(await pto.js('[...document.querySelectorAll("#ledger tbody th")].map(e=>e.textContent)'),['2027-03-05','2027-03-12']);
 assert.equal(await pto.text('#ledger thead th:first-child'),'Date');
 assert.doesNotMatch(await pto.text('#pto-result'),/calendar confirmed/);
 await pto.click('[name=useConfirmedPayroll]');
 await pto.fill('[name=frequency]','monthly');
 assert.equal(await pto.js('document.querySelector("#next-pay").hidden && document.querySelector("[name=useConfirmedPayroll]").disabled && document.querySelector("#pto-pay-adjustment-fields").disabled'),true);
 assert.deepEqual(await pto.js('[...new FormData(document.querySelector("#ptoform")).keys()].filter(k=>/Confirmed|confirmed|changedPaydays/.test(k))'),[]);
 console.log('PTO actual-payday override: fixed schedule unchanged, one moved date audited, confirmed coverage and no false pre-payday leave.');
 const templates=await tab(ctx);await templates.go('/timesheet-templates/','.template-grid');
 assert.equal(await templates.js('document.querySelectorAll("a[download]").length'),8);
 for(const name of ['weekly-timesheet.xlsx','biweekly-timesheet.xlsx','weekly-timesheet-example.xlsx','biweekly-timesheet-example.xlsx']){
  if(name.endsWith('-example.xlsx'))await templates.js("document.querySelectorAll('.sheet-preview').forEach(d=>d.open=true)");
  await templates.click('a[href="/downloads/'+name+'"]');
  const bytes=await readFile(await capturedDownload(new RegExp('^'+name+'$')));
  assert.deepEqual(bytes,await readFile('dist/downloads/'+name));
  assert.match(unpackXlsx(bytes).sheet,/COUNTA/);
  assert.equal(unpackXlsx(bytes).sheet.includes('EXAMPLE'),name.endsWith('-example.xlsx'));
 }
 assert.match(await templates.text('.template-grid'),/Monthly.*cannot be loaded/s);
 const templateEditor=await tab(ctx);await templateEditor.go('/timesheet-templates/','.template-grid');
 await templateEditor.click('a[href="/?template=weekly"]');await templateEditor.until('location.search==="?template=weekly"&&document.querySelectorAll(".shift.quick").length===7','weekly editable template');
 await templateEditor.go('/timesheet-templates/','.template-grid');await templateEditor.click('a[href="/biweekly-time-card-calculator/?template=biweekly"]');
 await templateEditor.until('location.search==="?template=biweekly"&&document.querySelectorAll(".shift.quick").length===14','biweekly editable template');
 for(const filename of ['printable-weekly-timesheet-blank.pdf','printable-biweekly-timesheet-blank.pdf','printable-monthly-timesheet-blank.pdf','payroll-minutes-to-decimal-conversion-chart.pdf']){
  const target='[href="/downloads/'+filename+'"]';
  assert.equal(await templates.js('document.querySelectorAll('+JSON.stringify('a[target="_blank"]'+target+' img')+').length'),1);
  await templates.click('a[download]'+target);
  const file=await capturedDownload(new RegExp('^'+filename.replace('.','\\.')+'$'));
  assert.deepEqual(await readFile(file),await readFile('static/downloads/'+filename));
 }
 const bi=await tab(ctx);await bi.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await bi.go('/biweekly-time-card-calculator/','#shift-0 input');
 await bi.click('#examples > summary');await bi.click('#example-biweekly');
 assert.match(await bi.text('#totals'),/45:00.*OT 5:00.*35:00.*OT 0:00/s);
 assert.equal(await bi.js('document.documentElement.scrollWidth<=innerWidth'),true);
 const screenshot=await bi.cmd('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
 await writeFile(join(artifacts,'timekeeping-biweekly-390.png'),Buffer.from(screenshot.data,'base64'));
 await bi.click('.sub:has(.names) > summary');await bi.fill('#signature','FICTIONAL-SUPERVISOR-END');
 const unbroken='NOTEWRAPBEGIN'+'syntheticlongworkingnote'.repeat(11)+'NOTEWRAPEND';
 await bi.fill('#notes',Array.from({length:32},(_,i)=>'Fictional dispatch note '+(i+1)+': verify equipment, dates and duties before applying a regular shift.').join('\n')+'\n'+unbroken+'\nEND-OF-FICTIONAL-NOTES');
 await bi.click('.options > summary');await bi.click('#show-project');
 await bi.click('#advanced-shifts > summary');
 const projectText='PROJECTWRAPBEGIN fictional greenhouse inspection and equipment handover where the label must wrap PROJECTWRAPEND';
 await bi.fill('#advanced-shifts [data-row="0"][data-key=project]',projectText);
 await bi.click("#shift-13 .fold-day");
 await bi.click('#privacy-switch');
 assert.match(await bi.text('#add-shift'),/Sun Dec 20/);
 await bi.click('#privacy-switch');
 assert.match(await bi.text("#add-shift"),/Sun Dec 20/);
 // 34 contiguous 10-minute shifts and one overnight start on the second Sunday;
 // both page sizes must fit dates, clock punches, and the next-day annotation.
 await bi.js('(()=>{for(let n=0;n<35;n++){document.querySelector("#add-shift").click();const last=[...document.querySelectorAll(".shift.quick")].at(-1);for(const [key,min] of (n===34?[["in",22*60],["out",6*60+30]]:[["in",n*10],["out",(n+1)*10]])){const f=last.querySelector("[data-key="+key+"]");f.value=String(Math.floor(min/60)).padStart(2,"0")+":"+String(min%60).padStart(2,"0");f.dispatchEvent(new Event("input",{bubbles:true}));}}return true;})()');
 assert.equal(await bi.js('document.querySelectorAll(".shift.quick").length'),49);
 const expectedPrintedRows=[7,8,9,10,11,14,15,16,17,18].map(day=>'2026-12-'+String(day).padStart(2,'0')+'|08:00|'+(day<14?'17:30':'15:30'));
 const hhmm=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
 for(let i=0;i<34;i++)expectedPrintedRows.push('2026-12-20|'+hhmm(i*10)+'|'+hhmm((i+1)*10));
 expectedPrintedRows.push('2026-12-20|22:00|06:30');
 console.log('Real Chrome print engine: '+version.product);
 for(const [tag,width,height] of [['letter',8.5,11],['a4',8.2677,11.6929]]){
  const result=await bi.cmd('Page.printToPDF',{paperWidth:width,paperHeight:height,printBackground:true,preferCSSPageSize:false});
  const where=join(artifacts,'timesheet-multipage-'+tag+'.pdf');await writeFile(where,Buffer.from(result.data,'base64'));
  const pdfText=spawnSync('pdftotext',['-layout',where,'-'],{encoding:'utf8'});assert.equal(pdfText.status,0,'pdftotext required');
  let pages;
  try { pages=assertPrintedShiftTable(pdfText.stdout,expectedPrintedRows,tag); }
  catch(error) {
   // Preserve local inspection evidence even if the CI temp profile is removed.
   // This browser test uses only generated fictional documents, not user data.
   const raw=spawnSync('pdftotext',['-raw',where,'-'],{encoding:'utf8'});
   const info=spawnSync('pdfinfo',[where],{encoding:'utf8'});
   const head=text=>text.split('\f').filter(x=>x.trim()).map(p=>p.split('\n').filter(line=>line.trim()).slice(0,12));
   console.error(tag+' print diagnostics:',JSON.stringify({size:info.stdout?.split('\n').filter(x=>/^Pages:|^Page size:/.test(x)),layout:head(pdfText.stdout),raw:head(raw.stdout||''),report:await bi.js('({heading:document.querySelector("#print-report h1")?.textContent,rows:document.querySelectorAll("#print-report tbody tr").length})')}));
   throw error;
  }
  const totalsPage=pages.filter(x=>x.includes('Period totals'));assert.equal(totalsPage.length,1);
  assert.ok(totalsPage[0].includes('2026-12-07 00:00')&&totalsPage[0].includes('2026-12-14 00:00'),'both week totals on the same page');
  assert.match(pages.at(-1),/FICTIONAL-SUPERVISOR-END/);
  const printed=pages.join('\n');
  assert.match(printed,/22:00\s+06:30\s+\(\+1 day\)/,tag+': intact overnight clock punches and next-day annotation');
  assert.ok(printed.replace(/\s/g,'').includes(unbroken)&&printed.includes('END-OF-FICTIONAL-NOTES'),tag+': long unbroken notes wrap without lost text');
  assert.ok(!printed.includes('Timekeeping Studio'),'no promotional host mark in export');
  const bbox=spawnSync('pdftotext',['-bbox',where,'-'],{encoding:'utf8'});assert.equal(bbox.status,0);
  const physical=[...bbox.stdout.matchAll(/<page width="([\d.]+)" height="([\d.]+)">([\s\S]*?)<\/page>/g)];
  assert.equal(physical.length,pages.length,tag+': physical page count');
  for(const [,w,h,markup] of physical){
   assert.ok(Math.abs(+w-width*72)<1.75&&Math.abs(+h-height*72)<1.75,tag+': expected physical paper size');
   const words=[...markup.matchAll(/xMin="([-\d.]+)" yMin="([-\d.]+)" xMax="([-\d.]+)" yMax="([-\d.]+)"/g)];
   assert.ok(words.length>0&&words.every(([,xmin,ymin,xmax,ymax])=>+xmin>=0&&+ymin>=0&&+xmax<=+w+.5&&+ymax<=+h+.5),tag+': printed text remains inside paper');
  }
  // The project is a flexible column and may wrap inside a long unbroken
  // word. Inspect its actual region so adjacent numeric text cannot mask loss.
  const firstWords=[...physical[0][3].matchAll(/<word xMin="([-\d.]+)" yMin="([-\d.]+)" xMax="([-\d.]+)" yMax="([-\d.]+)">([^<]*)<\/word>/g)]
    .map(([,x,y,,,word])=>({x:+x,y:+y,word}));
  const projectHeading=firstWords.find(w=>w.word==='Project'),rateHeading=firstWords.find(w=>w.word==='Hourly');
  const row1=firstWords.find(w=>w.word==='2026-12-07'&&w.y>(projectHeading?.y??Infinity));
  const row2=firstWords.find(w=>w.word==='2026-12-08'&&w.y>(row1?.y??Infinity));
  const firstRate=firstWords.find(w=>w.word==='$20.00'&&Math.abs(w.y-(row1?.y??Infinity))<2);
  assert.ok(projectHeading&&rateHeading&&row1&&row2&&firstRate,tag+': positioned printed project, rate and first two dates');
  // Body-rate and header glyph insets differ slightly. Use both to locate
  // the neighboring column instead of treating its first currency as project.
  const projectRight=Math.min(rateHeading.x,firstRate.x)-.25;
  const projectWords=firstWords.filter(w=>w.x>=projectHeading.x-.5&&w.x<projectRight&&w.y>=row1.y-.5&&w.y<row2.y-.5).map(w=>w.word).join('');
  assert.equal(projectWords,projectText.replace(/\s/g,''),tag+': full long project text inside its own printed column');
  console.log(tag+' actual Chromium print '+pages.length+' pages, 45 exact ordered rows, each data-page heading, overnight, long notes and signature inside paper');
 }
 assert.deepEqual(network.filter(url=>url&&!url.startsWith(base+'/')&&!url.startsWith('data:')&&!url.startsWith('blob:')),[]);
 assert.deepEqual(debug,[]);
 console.log(version.product+': 320/390 layout, keyboard, Daily/Weekly/Biweekly, start/partway Clock Out, exact and optional punch simulation, mode-specific overlap messages and correction, partial workweek export warnings, nonexistent elapsed punch and week-anchor save protection, manual overtime CSV/PDF and dated/undated PTO chronology, subject-only mail and pay preview, safe Apply Monday with prefilled dates/explicit zero/extra blanks, both copy-period previews, optional recurring rate and no-overwrite, four static PDF downloads, CSV, reviewed backup restore/cancel/stale-match, quota and stale-tab local rescue, true unsaved beforeunload, copy and deletion passed without off-origin page requests.');
}catch(error){console.error(error);process.exitCode=1;}
finally{
 if(chrome){try{await cdp('Browser.close');}catch{}await chrome.stop();}
 server.kill();await hold(200);
 await rm(temp,{recursive:true,force:true,maxRetries:3,retryDelay:200});
}
