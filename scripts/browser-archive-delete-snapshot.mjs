import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';

// In the normal native smoke only: two archive tabs, one disposable
// loopback context, and a single synthetic file in the existing test tmpdir.
export async function assertArchiveDeleteChecksRestoredSnapshot(a,b,backupPath){
 const id='ci-stale-archive-delete';
 const fixture={
  id,mode:'weekly',start:'2026-12-07',weekAt:'00:00',timeMode:'wall',zone:'America/New_York',interval:1,
  employee:'Fictional original worker',rows:[{date:'2026-12-07',kind:'work',in:'09:00',out:'17:00'}],
 };
 const archive='/my-timesheets/',remove='[data-delete="'+id+'"]';
 const storage='localStorage.getItem("timekeeping-studio:v1")';
 const dialogOpen='document.getElementById("confirm-dialog")?.open===true';
 const confirm='#confirm-dialog button[value=confirm]';
 const selectPath=async(target,path)=>{
  const {root}=await target.cmd('DOM.getDocument');
  const {nodeId}=await target.cmd('DOM.querySelector',{nodeId:root.nodeId,selector:'#restore-file'});
  assert.ok(nodeId,'real backup input found');
  await target.cmd('DOM.setFileInputFiles',{nodeId,files:[path]});
 };
 const reviewDelete=async target=>{
  await target.click(remove);
  await target.until(dialogOpen,'archive Delete confirmation displayed');
  assert.equal(await target.text('#confirm-title'),'Delete this local time card?');
  assert.match(await target.text('#confirm-text'),/starting 2026-12-07/);
 };

 await a.go(archive,'#record-list');
 const original=await a.js('(async()=>{'+
  'if(location.protocol!=="http:"||location.hostname!=="127.0.0.1")throw Error("fixture requires loopback");'+
  'const {createStore,STORAGE_KEY}=await import("/assets/core/store.mjs");'+
  'if(localStorage.getItem(STORAGE_KEY)!==null)throw Error("fixture requires a new context");'+
  'return await createStore(localStorage,navigator.locks,()=>"2026-12-08T00:00:00.000Z").save('+JSON.stringify(fixture)+',0);})()');
 assert.deepEqual([original.id,original.rev,original.rows[0].out],[id,1,'17:00']);
 const alternate={...original,employee:'Fictional restored worker',rows:[{...original.rows[0],out:'16:00'}]};
 const restoredBytes=JSON.stringify({format:'Timekeeping Studio',version:1,records:[alternate]});
 await writeFile(backupPath,restoredBytes);

 await a.go(archive,remove);
 await b.go(archive,remove);
 const initialBytes=await a.js(storage);
 assert.equal(await b.js(storage),initialBytes,'tabs share the same disposable archive');
 await a.cmd('Page.bringToFront');
 await reviewDelete(a);
 assert.equal(await a.js(storage),initialBytes,'review did not remove the original');

 await b.cmd('Page.bringToFront');
 await reviewDelete(b);
 await b.click(confirm);
 await b.until('!document.querySelector("#record-list article") && document.getElementById("library-message").textContent.includes("Card removed")','second tab confirmed original deletion');
 await selectPath(b,backupPath);
 await b.click('#restore-button');
 await b.until(dialogOpen,'second tab displayed real backup restore review');
 assert.equal(await b.text('#confirm-title'),'Restore items from this backup?');
 assert.equal(await b.text('#confirm-text'),'New cards to add: 1. Already present: 0. Conflicting cards left unchanged: 0. Existing cards to overwrite: 0.');
 await b.click(confirm);
 await b.until('document.getElementById("library-message").textContent.includes("Restore complete: 1 added")','second tab confirmed restored card');
 assert.equal(await b.js(storage),restoredBytes,'restored payload retained its exact ID, revision and timestamp with changed content');

 await a.cmd('Page.bringToFront');
 await a.until('document.querySelector("#record-list article")?.textContent.includes("Fictional restored worker")','first tab sees changed archive list');
 assert.equal(await a.js(dialogOpen),true,'the first tab still has its pre-restore Delete confirmation');
 await a.click(confirm);
 await a.until('document.getElementById("library-message").textContent.includes("Nothing was removed; review the current card")','stale archive Delete rejected');
 assert.doesNotMatch(await a.text('#library-message'),/Fictional|16:00|17:00/);
 assert.equal(await a.js(storage),restoredBytes,'first tab did not change restored archive bytes');
 assert.equal(await b.js(storage),restoredBytes,'second tab still has the exact restored file');

 await reviewDelete(a);
 await a.click(confirm);
 await a.until('!document.querySelector("#record-list article") && document.getElementById("library-message").textContent.includes("Card removed")','fresh Delete review of exact restored card succeeded');
 assert.equal(await b.js(storage),JSON.stringify({format:'Timekeeping Studio',version:1,records:[]}));
 console.log('Archive Delete: native Chromium two-tab stale review refused a different same-ID/revision/time backup; exact restored bytes survived and new review succeeded.');
}
