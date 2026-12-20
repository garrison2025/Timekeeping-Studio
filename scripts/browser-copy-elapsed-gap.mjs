import assert from 'node:assert/strict';

// The normal native smoke supplies one disposable Chromium context on loopback.
export async function assertCopyRejectsNonexistentElapsedTarget(page){
 const id='ci-copy-elapsed-gap',start='2026-03-01',next='2026-03-08';
 const note='COPY_DST_PRIVATE_NOTE',label='COPY_DST_PRIVATE_PROJECT',signature='COPY_DST_PRIVATE_SIGNATURE';
 const fixture={id,mode:'weekly',start,weekAt:'00:00',timeMode:'elapsed',zone:'America/New_York',interval:1,
  notes:note,signature,rows:[
   {date:start,kind:'work',in:'02:30',out:'05:30',rate:'20.00',project:label},
   {date:'2026-03-02',kind:'leave',leaveMinutes:'480',rate:'20.00'},
  ],
 };
 const archive='/my-timesheets/',copy='[data-copy="'+id+'"]';
 const dialog='#cycle-copy-dialog',submit=dialog+' button[value=confirm]';
 const storage='localStorage.getItem("timekeeping-studio:v1")';
 const records='JSON.parse('+storage+').records';
 const noPrivateStatus=/(COPY_DST_PRIVATE|mailto:)/;
 async function rejectWithStatus(status,locationCheck){
  assert.equal(await page.js('document.querySelector('+JSON.stringify(dialog)+')?.open===true'),true);
  assert.match(await page.text('#cycle-copy-dates'),/2026-03-01 → 2026-03-08/);
  assert.equal(await page.js('!document.getElementById("cycle-copy-rate").checked'),true);
  await page.click(submit);
  await page.until('!document.getElementById("cycle-copy-dialog").open && document.querySelector('+JSON.stringify(status)+')?.textContent.includes("The next-period card for 2026-03-08 was not created.")','actual copy rejection with requested target date');
  const message=await page.text(status);
  assert.match(message,/In clock time does not exist/);
  assert.doesNotMatch(message,noPrivateStatus);
  assert.equal(await page.js(locationCheck),true,'a rejected copy does not navigate');
 }

 await page.go('/','#shift-0 input');
 const seed=await page.js('(async()=>{'+
  'if(location.protocol!=="http:"||location.hostname!=="127.0.0.1")throw Error("fixture requires loopback");'+
  'const {createStore,STORAGE_KEY}=await import("/assets/core/store.mjs");'+
  'if(localStorage.getItem(STORAGE_KEY)!==null)throw Error("fixture requires a new context");'+
  'const saved=await createStore(localStorage,navigator.locks).save('+JSON.stringify(fixture)+',0);'+
  'return {id:saved.id,rev:saved.rev};})()');
 assert.deepEqual(seed,{id,rev:1});
 const sourceBytes=await page.js(storage);

 await page.fill('#period-start',next);
 await page.click('#copy-prior');
 await rejectWithStatus('#export-msg','location.pathname==="/" && !new URLSearchParams(location.search).has("id")');
 assert.equal(await page.js(storage),sourceBytes);
 assert.equal(await page.js('document.getElementById("period-start").value'),next);
 assert.equal(await page.js('document.querySelector("#shift-0 [data-key=in]").value'),'');
 assert.equal(await page.js('document.getElementById("csv").disabled'),true);

 await page.go(archive,'#record-list article');
 await page.click(copy);
 await rejectWithStatus('#library-message','location.pathname==="/my-timesheets/" && !location.search');
 assert.equal(await page.js(storage),sourceBytes);
 assert.equal(await page.js('document.querySelectorAll("#record-list article").length'),1);

 // Correct the original through the actual editor, then retry the same archive action.
 await page.go('/?id='+id,'#shift-0 input[data-key=in]');
 assert.equal(await page.js('document.querySelector("#shift-0 [data-key=in]").value'),'02:30');
 await page.fill('#shift-0 [data-key=in]','03:30');
 await page.until(records+'.some(x=>x.id==='+JSON.stringify(id)+' && x.rev===2 && x.rows[0].in==="03:30")','corrected source saved as the same card');
 const beforeRetry=(await page.js(records))[0];
 assert.equal(beforeRetry.start,start);
 assert.equal(beforeRetry.notes,note);
 assert.equal(beforeRetry.signature,signature);
 assert.equal(beforeRetry.rows[0].project,label);
 await page.go(archive,'#record-list article');
 await page.click(copy);
 await page.click(submit);
 await page.until('location.pathname==="/" && new URLSearchParams(location.search).has("id") && document.querySelector("#shift-0 [data-key=in]")?.value==="03:30" && document.querySelector("#totals > div")?.textContent.trim()','confirmed corrected copy opened a new card');
 const after=await page.js(records);
 const target=after.find(x=>x.id!==id);
 assert.equal(after.length,2);
 assert.deepEqual(after.find(x=>x.id===id),beforeRetry,'retry leaves source unchanged');
 assert.equal(target.id,await page.js('new URLSearchParams(location.search).get("id")'));
 assert.deepEqual([target.start,target.rev,target.timeMode,target.rows[0].in,target.rows[0].out],[next,1,'elapsed','03:30','05:30']);
 assert.deepEqual([target.notes,target.signature,target.rows[0].project,target.rows[0].rate],['','','','']);
 assert.ok(target.rows.every(x=>x.kind!=='leave'));
 assert.match(await page.text('#totals'),/2:00.*2\.00/);
 assert.equal(await page.js('document.getElementById("csv").disabled'),false);
 console.log('Next-period DST copy: native Chromium verifies independent editor and archive rejection, identical source bytes, corrected retry and private-field omissions.');
}
