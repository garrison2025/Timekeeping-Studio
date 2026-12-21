import assert from 'node:assert/strict';
import {STORAGE_KEY} from '../src/core/store.mjs';

// Called by the existing Chromium CI harness in a new, disposable context.
// No test-server writes; entering Elapsed mode may persist one synthetic blank card
// in that isolated browser context before the preview-only comparison starts.
export async function assertBiweeklyDetachedKeyboard(page){
 const panel='#independent-week-preview';
 const control=key=>panel+' [data-week-preview="'+key+'"]';
 const focus=selector=>page.js('document.querySelector('+JSON.stringify(selector)+').focus()');
 const snapshot=()=>page.js('({url:location.href, save:document.getElementById("save-state").textContent, key:localStorage.getItem('+
   JSON.stringify(STORAGE_KEY)+'), submits:window.__biweeklyPreviewSubmits, shifts:[...document.querySelectorAll(".workbench #shifts [data-row]")].map(e=>[e.dataset.row,e.dataset.key,e.value])})');
 const active=key=>page.js('document.activeElement===document.querySelector('+JSON.stringify(control(key))+')');
 await page.cmd('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});
 await page.go('/biweekly-time-card-calculator/',panel);
 await page.until('!document.querySelector('+JSON.stringify(panel)+').hidden && !!document.querySelector("#shift-0 input")','Biweekly preview workbench hydrated');
 assert.equal(await page.js('(()=>{const p=document.querySelector('+JSON.stringify(panel)+');const inputs=[...p.querySelectorAll("input,select,button")];return '+ 
   'JSON.stringify(inputs.map(e=>e.getAttribute("data-week-preview")))===JSON.stringify(["anchorDate","anchorTime","occurrence","from","through","payday","run","clear","apply-rule","remove-rule"])&&!p.closest(".workbench,form")&&inputs.every(e=>e.form===null&&!e.matches("[form],[name],[data-row],[data-key],[data-remove]"))&&'+
   'inputs.filter(e=>e.tagName==="BUTTON").every(e=>e.type==="button");})()'),true,'preview has no host form owner or editor hooks');
 await page.js('window.__biweeklyPreviewSubmits=0;document.addEventListener("submit",()=>{window.__biweeklyPreviewSubmits++},true);');
 assert.equal(await page.js('document.querySelector('+JSON.stringify(panel+' details')+').open'),false);
 await focus(panel+' summary');
 await page.enterKey();
 await page.until('document.querySelector('+JSON.stringify(panel+' details')+').open','native Enter opens independent workweek preview');
 await page.tabKey();
 assert.equal(await active('anchorDate'),true,'Tab reaches the first anchor date after the summary');
 const blank=await snapshot();
 assert.equal(blank.key,null,'fresh editor not previously saved');
 assert.equal(blank.submits,0);
 await page.fill(control('anchorDate'),'2026-11-01');
 await page.enterKey(); // An OS date picker may open; it must not submit an editor form.
 const escape={key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27};
 await page.cmd('Input.dispatchKeyEvent',{type:'keyDown',...escape});
 await page.cmd('Input.dispatchKeyEvent',{type:'keyUp',...escape});
 assert.deepEqual(await snapshot(),blank,'native Enter in preview date leaves main form/navigation/storage unchanged');
 assert.equal(await page.text(control('output')),'','Input Enter is not a Preview workweeks activation');
 assert.equal(await page.js('document.documentElement.scrollWidth<=innerWidth'),true,'expanded preview fits Chromium emulated 320 px');
 const {nodes}=await page.cmd('Accessibility.getFullAXTree');
 const names=new Set(nodes.filter(n=>!n.ignored).map(n=>n.name?.value));
 assert.equal(names.has('Preview workweeks'),true,'preview action exposed in browser accessibility tree');
 assert.equal(names.has('Clear preview'),true,'clear action exposed in browser accessibility tree');

 // Validates focus and recovery under the feature's existing Elapsed prerequisite,
 // without adding punches / pay data or interacting with the saved-card archive.
 await page.fill('#time-mode','elapsed');
 await page.until('/Saved in this browser/.test(document.getElementById("save-state").textContent)','synthetic Elapsed blank card saved before preview test');
 const before=await snapshot();
 assert.equal(before.submits,0);
 await page.fill(control('anchorDate'),'2026-11-01');
 await page.fill(control('anchorTime'),'');
 await page.fill(control('from'),'2026-11-01');
 await page.fill(control('through'),'2026-11-07');
 const run=async()=>{await focus(control('run'));await page.enterKey();};
 const invalid=async(key,label)=>{
   assert.equal(await active(key),true,label+' focus');
   assert.equal(await page.js('document.activeElement.getAttribute("aria-invalid")'), 'true',label+' aria-invalid');
   assert.equal(await page.js('document.activeElement.getAttribute("aria-describedby")'), 'independent-week-field-error',label+' uniquely-described input');
   assert.equal(await page.js('document.querySelector('+JSON.stringify(control('fieldError'))+').hidden'),false,label+' visible error');
   assert.deepEqual(await snapshot(),before,label+' no host submit, navigation or save');
 };
 await run(); await invalid('anchorTime','Missing clock time');
 assert.match(await page.text(control('fieldError')),/Local start time/);
 await page.fill(control('anchorTime'),'01:30');
 assert.equal(await page.js('document.querySelector('+JSON.stringify(control('fieldError'))+').hidden'),true,'correction clears first field error');
 await run(); await invalid('occurrence','Unselected repeated hour');
 assert.match(await page.text(control('fieldError')),/first or second occurrence/);
 await page.fill(control('occurrence'),'later');
 await run();
 assert.match(await page.text(control('status')),/Preview updated from entries open in this tab/);
 assert.match(await page.text(control('output')),/second occurrence/);
 assert.equal(await page.js('document.querySelector('+JSON.stringify(control('occurrence'))+').hasAttribute("aria-invalid")'),false);
 assert.deepEqual(await snapshot(),before,'successful preview remains independent of source, save, and navigation');
 await focus(control('clear'));await page.enterKey();
 assert.equal(await active('anchorDate'),true,'Clear returns focus to anchor date');
 assert.equal(await page.text(control('output')),'','Clear removes previous output');
 assert.deepEqual(await snapshot(),before,'Clear has no host-side effects');

 // The editor retains the last valid meal while native text is unfinished.
 // The detached preview must not present those stale minutes as current.
 await page.click('#shift-0 .fold-day');
 await page.fill('#shift-0 [data-key=in]','09:00');
 await page.fill('#shift-0 [data-key=out]','17:00');
 await page.fill('#shift-0 [data-key=meal]','30');
 await page.until('/Saved in this browser/.test(document.getElementById("save-state").textContent)','valid shift saved');
 const firstDate=await page.js('document.querySelector("#period-start").value');
 await page.fill(control('anchorDate'),firstDate);
 await page.fill(control('anchorTime'),'00:00');
 await page.fill(control('from'),firstDate);
 await page.fill(control('through'),firstDate);
 await run();
 assert.match(await page.text(control('output')),/worked 7:30/);
 const saved=await page.js('localStorage.getItem('+JSON.stringify(STORAGE_KEY)+')');
 await focus('#shift-0 [data-key=meal]');
 await page.cmd('Input.insertText',{text:'e'});
 assert.equal(await page.js('document.querySelector("#shift-0 [data-key=meal]").validity.badInput'),true);
 assert.equal(await page.text(control('output')),'','source invalidation clears prior preview');
 await run();
 assert.equal(await page.text(control('output')),'','unfinished number cannot expose stale workweek totals');
 assert.match(await page.text(control('status')),/Finish entering the highlighted number before previewing workweeks/);
 assert.equal(await page.js('localStorage.getItem('+JSON.stringify(STORAGE_KEY)+')'),saved);
 await page.fill('#shift-0 [data-key=meal]','15');
 await run();
 assert.match(await page.text(control('output')),/worked 7:45/);
}
