import assert from 'node:assert/strict';

// A separate disposable Chrome context in the existing smoke. No owner data,
// production navigation, or extra dependencies. Changes stay on the loopback origin.
export async function assertBiweeklyPaidBreakdown(page){
 const start='2026-10-05', id='ci-biweekly-paid-breakdown';
 const fixture={
  id,mode:'biweekly',start,weekAt:'00:00',timeMode:'wall',zone:'America/New_York',interval:1,
  hideRate:false,federalOvertime:true,rows:[
   ...Array.from({length:5},(_,i)=>({date:'2026-10-0'+(5+i),kind:'work',in:'08:00',out:i?'16:00':'16:01',rate:'10.07'})),
   {date:'2026-10-10',kind:'leave',leaveMinutes:'10',rate:'12.98'},
  ],
 };
 const breakdown='#biweekly-pay-breakdown';
 const boxOpen=()=>page.js('document.querySelector('+JSON.stringify(breakdown)+')?.open===true');
 const focus=selector=>page.js('document.querySelector('+JSON.stringify(selector)+').focus()');
 const toggleBreakdown=async()=>{await focus(breakdown+' > summary');await page.enterKey();};
 const editorText=()=>page.text('#totals');
 const exactGross=async amount=>assert.match(await editorText(),new RegExp('Estimated gross\\s*\\$'+amount.replace('.','\\.')+' before deductions'),'actual editor gross');
 const openPaidDetails=async()=>{await toggleBreakdown();await page.until('document.querySelector("#biweekly-pay-breakdown")?.open===true','native Enter expands paid breakdown');};
 const parts=()=>page.js('[...document.querySelectorAll("#biweekly-pay-breakdown dt,#biweekly-pay-breakdown dd")].map(e=>e.textContent.trim())');

 await page.go('/biweekly-time-card-calculator/','#shift-0 input');
 const seeded=await page.js('(async ()=>{'+
  'if(!/^http:\\/\\/127\\.0\\.0\\.1:\\d+$/.test(location.origin))throw Error("fixture requires loopback");'+
  'const {createStore,STORAGE_KEY}=await import("/assets/core/store.mjs");'+
  'if(localStorage.getItem(STORAGE_KEY)!==null)throw Error("fixture requires disposable empty archive");'+
  'const io={getItem:k=>localStorage.getItem(k),setItem:(k,v)=>localStorage.setItem(k,v)};'+
  'const save=await createStore(io,navigator.locks).save('+JSON.stringify(fixture)+',0);'+
  'return {id:save.id,rev:save.rev};})()');
 assert.deepEqual(seeded,{id,rev:1});
 await page.go('/biweekly-time-card-calculator/?id='+id,breakdown);
 await exactGross('405.22');
 assert.equal(await boxOpen(),false,'details start collapsed');
 await openPaidDetails();
 assert.deepEqual(await parts(),['Base wages','$402.97','Overtime premium','$0.08','Other paid time','$2.16','Week gross estimate','$405.22']);
 assert.ok((await page.text(breakdown)).includes("Weighted regular rate: $10.07/h"));
 assert.match(await page.text(breakdown),/Gross is rounded once from the unrounded amounts/);
 const snapshot=await page.text(breakdown);
 await exactGross('405.22');
 try{
  await page.cmd('Emulation.setEmulatedMedia',{media:'print'});
  assert.equal(await page.js('matchMedia("print").matches && getComputedStyle(document.querySelector("#biweekly-pay-breakdown")).display==="none"'),true,'screen-only details absent even while expanded in Chrome print media');
 }finally{await page.cmd('Emulation.setEmulatedMedia',{media:'screen'});}
 assert.equal(await page.js('getComputedStyle(document.querySelector("#biweekly-pay-breakdown")).display!=="none"'),true,'screen display restored after print simulation');
 await toggleBreakdown();
 await page.until('document.querySelector("#biweekly-pay-breakdown")?.open===false','native Enter collapses paid breakdown');
 await exactGross('405.22');
 await openPaidDetails();

 await page.click('.workbench .sub.options > summary');
 await page.click('#hide-rate');
 await page.until('document.getElementById("hide-rate").checked && !document.querySelector("#biweekly-pay-breakdown")','Hide Pay removes details entirely');
 const timeOnly=await editorText();
 assert.doesNotMatch(timeOnly,/\$|Estimated gross|Base wages|rounded once/i);
 assert.match(timeOnly,/Paid non-worked time/);
 await page.click('#hide-rate');
 await page.until('!document.getElementById("hide-rate").checked && !!document.querySelector("#biweekly-pay-breakdown")','paid again');
 await exactGross('405.22');
 await openPaidDetails();
 assert.equal(await page.text(breakdown),snapshot,'Hide Pay roundtrip made no changes to paid components');

 await page.click('#federal');
 await page.until('!document.getElementById("federal").checked && !!document.querySelector("#biweekly-pay-breakdown")','estimate disabled');
 await exactGross('405.13');
 await openPaidDetails();
 assert.deepEqual(await parts(),['Base wages','$402.97','Overtime premium','Not estimated','Other paid time','$2.16','Week gross estimate','$405.13']);
 assert.doesNotMatch(await page.text(breakdown),/rounded once/);
 await page.click('#federal');
 await page.until('document.getElementById("federal").checked && /Saved in this browser/.test(document.getElementById("save-state").textContent)','synthetic paid settings settled before context closes');
 await exactGross('405.22');
 console.log('Biweekly paid breakdown: native Chromium expand/collapse, exact totals, Hide Pay, disabled estimate and print stylesheet verified.');
}

// A different disposable context proves the home editor, including its Daily mode.
export async function assertWeeklyPaidBreakdown(page){
 const breakdown='#biweekly-pay-breakdown',start='2026-10-05';
 const weekly={mode:'weekly',start,weekAt:'00:00',timeMode:'wall',zone:'America/New_York',interval:1,hideRate:false,federalOvertime:true};
 const work=(n,out,rate)=>({date:'2026-10-0'+(5+n),kind:'work',in:'08:00',out,rate});
 const leave=rate=>({date:'2026-10-08',kind:'leave',leaveMinutes:'480',rate});
 const fixtures=[
  {...weekly,id:'ci-weekly-pay-under',rows:[work(0,'21:00','20'),work(1,'21:00','20'),work(2,'20:00','20'),leave('37')]},
  {...weekly,id:'ci-weekly-pay-mixed',rows:[work(0,'23:00','20'),work(1,'23:00','20'),work(2,'23:00','26'),leave('40')]},
  {...weekly,id:'ci-weekly-pay-missing',rows:[work(0,'16:00','')]},
  {...weekly,id:'ci-daily-pay',mode:'daily',federalOvertime:false,rows:[work(0,'16:00','20')]},
 ];
 const raw='localStorage.getItem("timekeeping-studio:v1")';
 const pairs=()=>page.js('[...document.querySelectorAll("#biweekly-pay-breakdown dt,#biweekly-pay-breakdown dd")].map(e=>e.textContent.trim())');
 const basis=(base,ot,other,gross)=>['Base wages',base,'Overtime premium',ot,'Other paid time',other,'Week gross estimate',gross];
 const opened='document.querySelector("#biweekly-pay-breakdown")?.open===true';
 async function visit(ix,ready='#shift-0 input'){
  await page.go('/?id='+fixtures[ix].id,ready);
  await page.until('document.getElementById("mode").value==='+JSON.stringify(fixtures[ix].mode),'expected mode loaded');
 }
 async function verifyPaid(ix,components){
  await visit(ix,breakdown);
  const before=await page.js(raw);
  assert.equal(await page.js(opened),false,'disclosure starts collapsed');
  await page.js('document.querySelector("#biweekly-pay-breakdown > summary").focus()');
  await page.enterKey();
  await page.until(opened,'native Enter expands weekly disclosure');
  assert.deepEqual(await pairs(),components);
  assert.ok((await page.text('#totals')).includes(components.at(-1)+' before deductions'),'exact same total in the existing tile');
  assert.equal(await page.js(raw),before,'reading wages makes no archive changes');
 }
 await page.go('/','#shift-0 input');
 const seeded=await page.js('(async()=>{'+
  'if(location.protocol!=="http:"||location.hostname!=="127.0.0.1")throw Error("fixture requires loopback");'+
  'const {createStore,STORAGE_KEY}=await import("/assets/core/store.mjs");'+
  'if(localStorage.getItem(STORAGE_KEY)!==null)throw Error("fixture requires disposable empty archive");'+
  'const store=createStore(localStorage,navigator.locks), saved=[];'+
  'for(const fixture of '+JSON.stringify(fixtures)+'){const card=await store.save(fixture,0);saved.push([card.id,card.rev]);}'+
  'return saved;})()');
 assert.deepEqual(seeded,fixtures.map(card=>[card.id,1]));
 await verifyPaid(0,basis('$760.00','$0.00','$296.00','$1056.00'));
 await verifyPaid(1,basis('$990.00','$55.00','$320.00','$1365.00'));
 await page.click('.workbench .sub.options > summary');
 await page.click('#hide-rate');
 await page.until('document.getElementById("hide-rate").checked && !document.querySelector("#biweekly-pay-breakdown") && /Saved in this browser/.test(document.getElementById("save-state").textContent)','weekly Hide Pay saves with no disclosure');
 assert.doesNotMatch(await page.text('#totals'),/\$|Base wages|Estimated gross/);
 assert.match(await page.text('#totals'),/Paid non-worked time/);
 await visit(2);
 await page.until('document.getElementById("totals").textContent.includes("Add an hourly rate to every entered row")','weekly missing-rate notice visible');
 assert.equal(await page.js('document.querySelector("#biweekly-pay-breakdown")===null'),true,'missing rate omits breakdown entirely');
 await visit(3);
 await page.until('document.getElementById("totals").textContent.includes("$160.00")','Daily result rendered');
 assert.equal(await page.js('document.querySelector("#biweekly-pay-breakdown")===null'),true,'Daily still has no weekly disclosure');
 console.log('Weekly paid breakdown: native disclosure, separate overtime and paid leave, Hide Pay, incomplete rates and unchanged Daily behavior.');
}
