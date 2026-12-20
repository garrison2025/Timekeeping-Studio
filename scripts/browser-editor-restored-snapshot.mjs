import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

// Two real editor tabs in a disposable loopback context; use the built store
// for the synthetic intervening restore and actual editor controls for saving.
export async function assertEditorRejectsSameVersionRestore(a,b,downloadDir){
 const id='ci-editor-restored-snapshot', stamp='2026-12-08T00:00:00.000Z';
 const note='Fictional unsaved stale note';
 const fixture={id,rev:0,mode:'weekly',start:'2026-12-07',weekAt:'00:00',timeMode:'wall',
  zone:'America/New_York',interval:1,rows:[{date:'2026-12-07',kind:'work',in:'09:00',out:'17:00'}]};
 const editor='/?id='+id, cardSelector='#shift-0 input[data-key=in]';
 const storage='localStorage.getItem("timekeeping-studio:v1")';
 const record='JSON.parse('+storage+').records.find(c=>c.id==='+JSON.stringify(id)+')';
 const safety='if(location.protocol!=="http:"||location.hostname!=="127.0.0.1")throw Error("fixture requires loopback");';

 await a.go('/',cardSelector);
 const original=await a.js('(async()=>{'+safety+
  'const {createStore,STORAGE_KEY}=await import("/assets/core/store.mjs");'+
  'if(localStorage.getItem(STORAGE_KEY)!==null)throw Error("fixture requires a new context");'+
  'return await createStore(localStorage,navigator.locks,()=>'+JSON.stringify(stamp)+').saveEditor('+JSON.stringify(fixture)+',null);})()');
 assert.deepEqual([original.id,original.rev,original.updated,original.rows[0].out],[id,1,stamp,'17:00']);
 await a.go(editor,cardSelector);
 assert.equal(await a.js('document.querySelector("#shift-0 [data-key=out]").value'),'17:00');

 await b.go('/terms/','main h1');
 const alternate={...original,rows:[{...original.rows[0],out:'16:00'}]};
 const archive=JSON.stringify({format:'Timekeeping Studio',version:1,records:[alternate]});
 const imported=await b.js('(async()=>{'+safety+
  'const {createStore}=await import("/assets/core/store.mjs");'+
  'const s=createStore(localStorage,navigator.locks);'+
  'await s.remove(s.read().find(x=>x.id==='+JSON.stringify(id)+'));'+
  'return await s.restore(s.previewRestore('+JSON.stringify(archive)+'));})()');
 assert.deepEqual(imported,{added:1,duplicates:0,conflicts:0});
 assert.equal(await b.js(storage),archive);

 await a.cmd('Page.bringToFront');
 await a.until('document.getElementById("save-state").textContent.includes("changed in another tab")','same-version cross-tab restore warning');
 await a.click('.sub:has(.names) > summary');
 await a.fill('#notes',note);
 await a.click('#save');
 await a.until('!document.getElementById("rescue-card").hidden && document.getElementById("save-state").textContent.includes("has not overwritten it")','real stale editor save refused and recovery exposed');
 assert.doesNotMatch(await a.text('#save-state'),/Fictional unsaved stale note|16:00/);
 assert.equal(await a.js('document.getElementById("notes").value'),note);
 assert.equal(await a.js(storage),archive);
 assert.equal(await b.js(storage),archive);

 await a.click('#rescue-download');
 await a.until('document.getElementById("export-msg").textContent.includes("Editable copy download started")','actual browser editable rescue start');
 const path=join(downloadDir,'timekeeping-editable-copy.json');
 let rescue;
 for(let i=0;i<40&&!rescue;i++){
  try{rescue=JSON.parse(await readFile(path,'utf8'));}
  catch(e){if(e.code!=='ENOENT')throw e;await delay(50);}
 }
 assert.ok(rescue,'real editable JSON download completed');
 assert.deepEqual([rescue.format,rescue.version,rescue.records.length],['Timekeeping Studio',1,1]);
 const recovered=rescue.records[0];
 assert.notEqual(recovered.id,id);
 assert.deepEqual([recovered.rev,recovered.notes,recovered.rows[0].out],[1,note,'17:00']);
 assert.equal(await b.js(storage),archive,'downloading rescue leaves the restored archive byte-identical');

 await b.cmd('Page.bringToFront');
 await b.go(editor,cardSelector);
 assert.equal(await b.js('document.querySelector("#shift-0 [data-key=out]").value'),'16:00');
 await b.click('.sub:has(.names) > summary');
 await b.fill('#notes','Fictional reviewed current card');
 await b.click('#save');
 await b.until(record+'?.rev===2 && '+record+'?.notes==="Fictional reviewed current card"','opened restored editor can save normally');
 assert.equal(await b.js(record+'.rows[0].out'),'16:00');
 assert.equal(await b.js('JSON.parse('+storage+').records.length'),1);
 console.log('Editor save: native Chromium same-version restore rejected stale edit; exact archive kept, actual independent JSON recovery downloaded, reopened card saved.');
}
