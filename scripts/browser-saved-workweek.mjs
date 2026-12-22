import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';


// A download may create an empty destination before its content is ready. Pair a
// frame-scoped start with Chromium completion and only then read its exact bytes.
export async function readCompletedWorkweekCsv(events,{filename,frameId,trigger,read,pause=()=>delay(50),attempts=120}){
 const startAt=events.length;
 await trigger();
 let begun,finished;
 for(let i=0;i<attempts;i++){
  if(!begun)begun=events.slice(startAt).find(e=>e.method==='Browser.downloadWillBegin'&&e.params.frameId===frameId&&e.params.suggestedFilename===filename);
  if(begun){
   const terminal=events.slice(startAt).find(e=>e.method==='Browser.downloadProgress'&&e.params.guid===begun.params.guid&&['completed','canceled'].includes(e.params.state));
   if(terminal?.params.state==='canceled')throw new Error('Chromium canceled the saved-workweek CSV download.');
   if(terminal?.params.state==='completed'){
    finished=terminal.params;
    assert.ok(Number.isSafeInteger(finished.receivedBytes)&&finished.receivedBytes>0,'Chromium completed a nonempty saved-workweek CSV');
    try{
     const csv=await read();
     if(Buffer.byteLength(csv,'utf8')===finished.receivedBytes)return csv;
    }catch(error){if(error.code!=='ENOENT')throw error;}
   }
  }
  if(i+1<attempts)await pause();
 }
 if(!begun)throw new Error('Chromium did not start the saved-workweek CSV download for the expected frame and filename.');
 if(!finished)throw new Error('Chromium did not finish the saved-workweek CSV download for the expected GUID.');
 throw new Error('The completed saved-workweek CSV destination never reached the exact downloaded byte length.');
}
// This test only uses the real browser, live built local application and native IndexedDB.
// It runs in one new disposable context; the fixture is wholly synthetic.
export async function assertSavedWorkweekInBrowser(page,confirmNative,downloadDir,downloadEvents){
 const cardId='ci-w4-fixed-workweek';
 const editor='/biweekly-time-card-calculator/?id='+cardId;
 const panel='#independent-week-preview',control=k=>panel+' [data-week-preview="'+k+'"]';
 const fixture={id:cardId,rev:0,mode:'biweekly',start:'2026-12-01',weekAt:'03:00',timeMode:'elapsed',
  zone:'America/New_York',interval:1,federalOvertime:true,employee:'Synthetic W4 witness',
  rows:['05','06','07','08','09'].map(d=>({date:'2026-12-'+d,in:'09:00',out:'18:00',meal:'0',rate:'20.00'}))};
 const ledgerSource='(async()=>{const {indexedLedger}=await import("/assets/core/browser-archive.mjs?v=ledger1");return indexedLedger(indexedDB).read()})()';
 const domVal=s=>'document.querySelector('+JSON.stringify(s)+').value';
 await page.go('/biweekly-time-card-calculator/','#save');
 await page.cmd('Page.bringToFront');
 await page.js('(async()=>{if(location.hostname!=="127.0.0.1"||location.protocol!=="http:")throw Error("fixture requires loopback");const {createStore,STORAGE_KEY}=await import("/assets/core/store.mjs");if(localStorage.getItem(STORAGE_KEY)!==null)throw Error("fixture requires a clean browser context");await createStore(localStorage,navigator.locks).saveEditor('+JSON.stringify(fixture)+',null);})()');
 await page.go('/my-timesheets/','#migrate-storage');
 await page.until('document.querySelector("#record-list").textContent.includes("Synthetic W4 witness")&&!document.querySelector("#migrate-storage").hidden','fresh V1 fixture recognized');
 await page.click('#migrate-storage');
 await page.click('#confirm-dialog button[value=confirm]');
 await page.until('document.querySelector("#storage-label").textContent.includes("IndexedDB")','real IndexedDB migration completed');
 const before=await page.js(ledgerSource);
 assert.equal(JSON.parse(before).version,1);
 await page.go(editor,panel);
 await page.until('document.querySelector("#save-state").textContent.includes("Opened a saved card")','migrated card reopened');
 assert.match(await page.text('#totals'),/\$900\.00/);
 await page.click(panel+' summary');
 for(const [key,value] of Object.entries({anchorDate:'2026-12-05',anchorTime:'00:00',from:'2026-12-05',through:'2026-12-09',payday:'2026-12-23'}))await page.fill(control(key),value);
 await page.click(control('run'));
 assert.match(await page.text(control('output')),/\$950\.00/);
 assert.match(await page.text('#totals'),/\$900\.00/);
 assert.equal(await page.js(ledgerSource),before,'detached preview did not write IndexedDB');
 await confirmNative(page,control('apply-rule'),false);
 await page.until('document.querySelector('+JSON.stringify(control('rule-status'))+').textContent.includes("No change")','Cancel returned to untouched rule');
 assert.equal(await page.js(ledgerSource),before,'native Cancel preserved the exact archive');
 assert.equal(await page.text('#period-start-caption'),'First workweek date');
 assert.match(await page.text('#first-workweek-date-note'),/sets the workweek used to estimate overtime/);
 const lockName='timekeeping-studio:v1';
 const holdLock=()=>page.js('(async()=>{let started;const waiting=new Promise(r=>started=r);void navigator.locks.request('+JSON.stringify(lockName)+',()=>new Promise(r=>{window.releaseWorkweekFixture=r;started()}));await waiting;return true;})()');
 const releaseLock=()=>page.js('window.releaseWorkweekFixture()');
 const queueDepth=()=>page.js('(async()=>{const s=await navigator.locks.query();return s.pending.filter(e=>e.name==='+JSON.stringify(lockName)+').length})()');
 await holdLock();
 try{
  await confirmNative(page,control('apply-rule'),true);
  assert.equal(await queueDepth(),1,'confirmed rule queues its real save immediately, not after the ordinary edit debounce');
  assert.match(await page.text('#save-state'),/Saving the fixed workweek/);
  assert.match(await page.text(control('rule-status')),/Saving this fixed workweek/);
  assert.equal(await page.text('#period-start-caption'),'First workweek date');
  assert.match(await page.text('#totals'),/\$900\.00/);
  assert.equal(await page.js('document.querySelector("#csv").disabled'),true);
  assert.equal(await page.js(ledgerSource),before,'estimate and original bytes stay unchanged until the lock permits a commit');
 }finally{await releaseLock();}
 await page.until('document.querySelector("#save-state").textContent.includes("revision 2")','active independent rule committed once');
 await page.until('document.querySelector('+JSON.stringify(control('rule-status'))+').textContent.startsWith("Fixed workweek saved." )','explicit saved confirmation follows durable write');
 const persistedBytes=await page.js(ledgerSource), persisted=JSON.parse(persistedBytes);assert.equal(persisted.version,2);assert.equal(persisted.records.length,1);
 assert.deepEqual([persisted.records[0].id,persisted.records[0].rev,persisted.records[0].workweek],[cardId,2,
   {anchor:{date:'2026-12-05',time:'00:00',zone:'America/New_York'},payday:'2026-12-23'}]);
 assert.match(await page.text('#totals'),/\$950\.00/);
 assert.equal(await page.js('document.querySelector("#week-time").disabled'),true);
 assert.equal(await page.text('#period-start-caption'),'Pay period start date');
 assert.match(await page.text('#first-workweek-date-note'),/does not change the saved fixed workweek anchor or pay date/);
 await page.cmd('Page.reload');
 await page.until('document.querySelector("#save-state").textContent.includes("Opened a saved card")','V2 card reload uses persistent rule');
 await page.click(panel+' summary');
 assert.equal(await page.js(domVal(control('anchorDate'))),'2026-12-05');
 assert.equal(await page.js(domVal(control('payday'))),'2026-12-23');
 assert.equal(await page.text('#period-start-caption'),'Pay period start date');
 assert.match(await page.text('#totals'),/\$950\.00/);
 const readPaidCopy=async()=>{
  await page.js('window.workweekCopies=[];Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:s=>{window.workweekCopies.push(s);return Promise.resolve();}}})');
  await page.click('#copy-summary');
  const preview=await page.js(domVal('#pay-copy-preview'));
  assert.equal(await page.js('window.workweekCopies.length'),0);
  await page.click('#confirm-pay-copy');
  await page.until('window.workweekCopies.length===1','paid fixed-workweek summary copied after consent');
  assert.equal(await page.js('window.workweekCopies[0]'),preview);
  return preview;
 };
 const ruledCopy=await readPaidCopy();
 assert.match(ruledCopy,/Biweekly timesheet 2026-12-01 to 2026-12-14/);
 assert.match(ruledCopy,/Fixed workweek anchor: 2026-12-05 00:00 · America\/New_York/);
 assert.match(ruledCopy,/Pay date: 2026-12-23/);
 assert.match(ruledCopy,/Estimated gross: \$950\.00/);
 const filename='timesheet-2026-12-01.csv';
 const {frameTree}=await page.cmd('Page.getFrameTree');
 const csv=await readCompletedWorkweekCsv(downloadEvents,{filename,frameId:frameTree.frame.id,trigger:()=>page.click('#csv'),
  read:()=>readFile(join(downloadDir,filename),'utf8')});
 assert.match(csv,/"Estimated gross USD","\$950\.00"/);
 assert.match(csv,/"Fixed workweek anchor","2026-12-05 00:00 · America\/New_York"/);
 assert.match(csv,/"Pay date","2026-12-23"/);
 assert.equal(await page.js(ledgerSource),persistedBytes,'reload and download do not rewrite the native saved archive');
 const retainedRecovery='(async()=>{const {indexedLedger,unmodifiedV2Recovery}=await import("/assets/core/browser-archive.mjs?v=ledger1");return unmodifiedV2Recovery(localStorage,navigator.locks,indexedLedger(indexedDB));})()';
 assert.equal(await page.js(retainedRecovery),persistedBytes,'combined build preserves exact native rollback recovery bytes');
 assert.equal(await page.js(ledgerSource),persistedBytes,'private recovery read did not alter the active archive');
 await holdLock();
 try{
  await confirmNative(page,control('remove-rule'),true);
  assert.equal(await queueDepth(),1,'confirmed removal immediately queues its real save');
  assert.equal(await page.text('#period-start-caption'),'Pay period start date');
  assert.match(await page.text('#totals'),/\$950\.00/);
  assert.equal(await page.js(ledgerSource),persistedBytes,'removal must not precede its durable write');
 }finally{await releaseLock();}
 await page.until('document.querySelector("#save-state").textContent.includes("revision 3")','confirmed removal committed once');
 await page.until('document.querySelector('+JSON.stringify(control('rule-status'))+').textContent.startsWith("Fixed workweek removed and saved")','removal confirmation follows durable write');
 assert.equal(JSON.parse(await page.js(ledgerSource)).version,1);
 assert.equal(await page.text('#period-start-caption'),'First workweek date');
 assert.match(await page.text('#totals'),/\$900\.00/);
 await page.cmd('Page.reload');
 await page.until('document.querySelector("#save-state").textContent.includes("Opened a saved card")','reload after durable removal');
 assert.match(await page.text('#totals'),/\$900\.00/);
 const legacyCopy=await readPaidCopy();
 assert.doesNotMatch(legacyCopy,/Fixed workweek anchor:|Pay date:/);
 assert.match(legacyCopy,/Estimated gross: \$900\.00/);
 await page.click(panel+' summary');
 for(const [key,value] of Object.entries({anchorDate:'2026-12-05',anchorTime:'00:00',from:'2026-12-05',through:'2026-12-09',payday:''}))await page.fill(control(key),value);
 await page.click(control('run'));
 await confirmNative(page,control('apply-rule'),true);
 await page.until('document.querySelector("#save-state").textContent.includes("revision 4")','saved same independent rule without a pay date');
 assert.equal(await page.js(domVal(control('payday'))),'');
 await page.fill('#notes','PRIVATE-WORKWEEK-NOTES');
 await page.click('#privacy-switch');
 await page.click('#copy-summary');
 await page.until('window.workweekCopies.length===2','time-only summary copied without paid confirmation');
 const privateCopy=await page.js('window.workweekCopies[1]');
 assert.match(privateCopy,/Fixed workweek anchor: 2026-12-05 00:00 · America\/New_York/);
 assert.match(privateCopy,/Worked: 45:00/);
 assert.doesNotMatch(privateCopy,/Pay date:|PRIVATE-WORKWEEK-NOTES|Estimated gross|\$950\.00|20\.00/);
 console.log('Saved workweek: native confirm queues immediate verified save or removal; pending controls and old estimate stay honest until durably written.');
}
