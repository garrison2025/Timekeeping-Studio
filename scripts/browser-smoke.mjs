import assert from 'node:assert/strict';
import {assertPrintedShiftTable} from './print-witness.mjs';
import {unpackXlsx,numeric} from './xlsx-witness.mjs';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,readFile,readdir,rm,writeFile,mkdir} from 'node:fs/promises';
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
const child=spawn(chromeBin,['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--no-default-browser-check','--remote-debugging-pipe','--user-data-dir='+join(temp,'profile'),'about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
let serial=0,pending=new Map(),tail=Buffer.alloc(0),debug=[];
child.stdio[4].on('data',data=>{
 tail=Buffer.concat([tail,data]);let split;
 while((split=tail.indexOf(0))>=0){
  const raw=tail.subarray(0,split);tail=tail.subarray(split+1);
  const message=JSON.parse(raw.toString('utf8'));
  if(message.id){const op=pending.get(message.id);pending.delete(message.id);if(op)message.error?op.reject(new Error(message.error.message)):op.resolve(message.result);}
  else if(message.method==='Runtime.exceptionThrown')debug.push(message.params?.exceptionDetails?.exception?.description??message.params?.exceptionDetails?.text);
  else if(message.method==='Network.requestWillBeSent')network.push(message.params?.request?.url??'');
 }
});
const network=[];
function cdp(method,params={},sessionId){
 const mid=++serial;
 return new Promise((resolve,reject)=>{
  pending.set(mid,{resolve,reject});child.stdio[3].write(JSON.stringify({id:mid,method,params,...(sessionId?{sessionId}:{})})+'\0');
  const timer=setTimeout(()=>{if(pending.delete(mid))reject(new Error(method+' timeout'));},8000);timer.unref();
 });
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
 }
 async function fill(selector,value){
  await js('(()=>{const el=document.querySelector('+JSON.stringify(selector)+'); if(!el)throw new Error("Missing field");el.focus();el.value='+JSON.stringify(value)+';el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));})()');
 }
 const click=selector=>js('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(!e||e.disabled)throw new Error("Missing/disabled action");e.click();return true;})()');
 const text=s=>js('document.querySelector('+JSON.stringify(s)+')?.textContent?.trim()??""');
 const tabKey=async()=>{await cmd('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9,nativeVirtualKeyCode:9});await cmd('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9,nativeVirtualKeyCode:9});};
 return {go,js,until,fill,click,text,tabKey,cmd};
}
try{
 const version=await cdp('Browser.getVersion');
 const {browserContextId:ctx}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});
 await cdp('Browser.setDownloadBehavior',{browserContextId:ctx,behavior:'allow',downloadPath:temp,eventsEnabled:true});
 const main=await tab(ctx);
 await main.cmd('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});
 await main.go('/','#shift-0 input');
 assert.equal(await main.js('document.querySelector(\'meta[name=robots]\').content'),'noindex, follow');
 assert.equal(await main.js('document.documentElement.scrollWidth<=innerWidth'),true);
 const daily=await tab(ctx);await daily.go('/','#shift-0 input');
 await daily.fill('#mode','daily');
 assert.equal(await daily.js('document.querySelectorAll(".shift.quick").length'),1);
 assert.equal(await daily.js('document.querySelector("#federal").disabled'),true);
 await daily.click('#examples > summary');await daily.click('#example-standard');
 assert.match(await daily.text('#totals'),/7:30.*7\.50/);
 await main.cmd('Page.bringToFront');await main.click('#examples > summary');await main.click('#example-standard');
 assert.match(await main.text('#totals'),/37:30.*37\.50/);
 await main.js('document.querySelector(\'#shift-0 [data-key=in]\').focus()');
 await main.tabKey();assert.equal(await main.js('document.activeElement.dataset.key'),'out');
 await main.tabKey();assert.equal(await main.js('document.activeElement.dataset.key'),'meal');
 await main.tabKey();assert.equal(await main.js('document.activeElement.dataset.row+":"+document.activeElement.dataset.key'),'1:in');
 await main.js('document.querySelector("#clock-out").open=true;document.querySelector("#clockform").requestSubmit()');
 assert.match(await main.text('#clock-result'),/06:30 the next day/);
 await main.click('#example-overnight');
 assert.match(await main.text('#totals'),/8:30.*8\.50/);
 const {browserContextId:overlapContext}=await cdp('Target.createBrowserContext',{disposeOnDetach:true});const overlap=await tab(overlapContext);await overlap.go('/','#shift-0 input');await overlap.click('#examples > summary');await overlap.click('#example-standard');
 await overlap.click('#add-shift');
 await overlap.js('document.querySelector("#advanced-shifts").open=true');
 await overlap.fill('#advanced-shifts [data-row="7"][data-key=date]',await overlap.js('document.querySelector("#period-start").value'));
 await overlap.fill('#shift-7 [data-key=in]','09:30');await overlap.fill('#shift-7 [data-key=out]','10:00');
 assert.match(await overlap.text('#problem-7'),/Overlaps another shift/);
 assert.equal(await overlap.js('document.querySelector("#csv").disabled && document.querySelector("#print").disabled && document.querySelector("#xlsx").disabled'),true);
 await main.cmd('Page.bringToFront');await main.click('.sub:has(.names) > summary');await main.fill('#employee','=4+4 中文');
 await main.until('document.querySelector("#save-state").textContent.includes("revision 1")','automatic save');
 await main.click('.options > summary');await main.click('#hide-rate');
 await main.until('document.querySelector("#save-state").textContent.includes("revision 2")','hide-rate save');
 const reopen=await main.js('location.search');assert.match(reopen,/^\?id=/);
 await main.go('/'+reopen,'#shift-0 input');assert.equal(await main.js('document.querySelector("#employee").value'),'=4+4 中文');
 await main.click('#csv');
 const capturedDownload=async match=>{
  for(let i=0;i<35;i++){const paths=(await readdir(temp)).filter(n=>!n.endsWith('.crdownload')&&match.test(n));if(paths.length)return join(temp,paths[0]);await hold(70);}
  throw new Error('Download missing: '+match);
 };
 const csv=await readFile(await capturedDownload(/^timesheet-.*\.csv$/),'utf8');
 assert.ok(csv.startsWith('\uFEFF'));assert.ok(csv.includes('"\'=4+4 中文"'));assert.ok(!csv.includes('Hourly rate USD'));
 await main.cmd('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
 await main.click('#xlsx');
 const timeOnlyFile=await capturedDownload(/^timesheet-weekly-\d{4}-\d{2}-\d{2}-filled-time-only\.xlsx$/);
 const timeOnlyBytes=await readFile(timeOnlyFile),hiddenBook=unpackXlsx(timeOnlyBytes);
 await main.cmd('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
 numeric(hiddenBook.sheet,'Worked',510);
 assert.ok(hiddenBook.sheet.includes('=4+4 中文'),'user text survived as inline text');
 assert.doesNotMatch(hiddenBook.text,/<f>|Hourly rate|estimate USD|numFmtId="168"|<v>20<\/v>|<v>170<\/v>/i);
 const privacyPdf=await main.cmd('Page.printToPDF',{paperWidth:8.5,paperHeight:11});
 const privacyFile=join(artifacts,'time-only-workbench.pdf');await writeFile(privacyFile,Buffer.from(privacyPdf.data,'base64'));
 const privacyText=spawnSync('pdftotext',['-layout',privacyFile,'-'],{encoding:'utf8'});
 assert.equal(privacyText.status,0);
 assert.match(privacyText.stdout,/Total worked:.*8:30.*8\.50/s);
 assert.match(privacyText.stdout,/Supervisor signature/);
 assert.doesNotMatch(privacyText.stdout,/Hourly rate|Estimated gross|\$170|\$20[.]00/i);
 await writeFile(join(artifacts,'time-only-workbench.xlsx'),timeOnlyBytes);
 const saved=await tab(ctx);await saved.go('/my-timesheets/','#record-list > article');
 assert.equal(await saved.js('document.querySelector(\'meta[name=robots]\').content'),'noindex, follow');
 const link=await saved.js('new URL(document.querySelector("#record-list a").href).search'); assert.match(link,/^\?id=/);
 await saved.click('#backup');
 const backupPath=await capturedDownload(/^timekeeping-backup\.json$/);const backup=await readFile(backupPath,'utf8');
 assert.equal(JSON.parse(backup).records[0].employee,'=4+4 中文');
 const selectFile=async path=>{
  const {root}=await saved.cmd('DOM.getDocument');
  const {nodeId}=await saved.cmd('DOM.querySelector',{nodeId:root.nodeId,selector:'#restore-file'});
  await saved.cmd('DOM.setFileInputFiles',{nodeId,files:[path]});
 };
 await selectFile(backupPath);await saved.click('#restore-button');
 await saved.until('document.querySelector("dialog").open','restore confirmation');
 await saved.click('dialog button[value=confirm]');
 await saved.until('document.querySelector("#library-message").textContent.includes("1 already present")','idempotent restore');
 const corrupted=join(temp,'broken.json');await writeFile(corrupted,'{ "format": ');
 await selectFile(corrupted);await saved.click('#restore-button');
 await saved.until('document.querySelector("#library-message").textContent.includes("not valid JSON")','bad backup preserved');
 assert.equal(await saved.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records[0].employee'),'=4+4 中文');
 await main.go('/'+link,'#shift-0 input');
 const concurrent=await tab(ctx);await concurrent.go('/'+link,'#shift-0 input');
 await main.fill('#employee','Locally saved first');await main.until('document.querySelector("#save-state").textContent.includes("revision 3")','new main revision');
 await concurrent.fill('#employee','Other tab unsaved');
 await concurrent.until('document.querySelector("#save-state").textContent.includes("has not overwritten")','same record concurrent protection');
 assert.equal(await main.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records[0].employee'),'Locally saved first');
 await saved.click('[data-copy]');
 await saved.until('location.pathname==="/" && Boolean(document.querySelector("#shift-0 input"))','duplicate next period opens');
 assert.equal(await saved.js('document.querySelector("#signature").value'),'');
 assert.equal(await saved.js('JSON.parse(localStorage.getItem("timekeeping-studio:v1")).records.length'),2);
 const library=await tab(ctx);await library.go('/my-timesheets/','#record-list article');
 await library.click('[data-delete]');await library.until('document.querySelector("dialog").open','delete confirmation');
 await library.click('dialog button[value=cancel]');assert.equal(await library.js('document.querySelectorAll("#record-list article").length'),2);
 await library.click('[data-delete]');await library.click('dialog button[value=confirm]');await library.until('document.querySelectorAll("#record-list article").length===1','approved local synthetic delete');
 const ot=await tab(ctx);await ot.go('/overtime-calculator/','.overtime-row');
 assert.equal(await ot.js('document.querySelector("#ot-xlsx").disabled'),true);
 await ot.click('#ot-example');assert.match(await ot.text('#ot-result'),/\$160\.00/);
 await ot.click('#ot-xlsx');
 const otPaid=await readFile(await capturedDownload(/^overtime-worksheet-filled\.xlsx$/));
 numeric(unpackXlsx(otPaid).sheet,'Pre-tax estimate USD',160);
 await writeFile(join(artifacts,'overtime-worksheet-filled.xlsx'),otPaid);
 await ot.click('#ot-hide-pay');await ot.click('#ot-xlsx');
 const otOnly=unpackXlsx(await readFile(await capturedDownload(/^overtime-worksheet-filled-time-only\.xlsx$/)));
 assert.doesNotMatch(otOnly.text,/USD|Multiplier|numFmtId="168"|<v>160<\/v>/);
 numeric(otOnly.sheet,'Total worked',360);
 await ot.click('#ot-csv');
 const otCsv=await readFile(await capturedDownload(/^overtime-worksheet-filled\.csv$/),'utf8');
 assert.ok(otCsv.startsWith('\uFEFF')&&otCsv.includes('"Total worked","","360","6:00","6.00"'));
 assert.doesNotMatch(otCsv,/USD|Multiplier|\$160/);
 const manualPdf=await ot.cmd('Page.printToPDF',{paperWidth:8.2677,paperHeight:11.6929});
 const manualPath=join(artifacts,'time-only-manual-A4.pdf');await writeFile(manualPath,Buffer.from(manualPdf.data,'base64'));
 const manualText=spawnSync('pdftotext',['-layout',manualPath,'-'],{encoding:'utf8'});
 assert.equal(manualText.status,0);assert.match(manualText.stdout,/Time-only worksheet/);assert.match(manualText.stdout,/Total worked:\s+6:00\s+\/\s+6\.00/);assert.doesNotMatch(manualText.stdout,/USD|Multiplier|\$160|Timekeeping Studio/);
 const pto=await tab(ctx);await pto.go('/pto-accrual-calculator/','#pto-example');
 await pto.click('#pto-example');assert.match(await pto.text('#pto-result'),/14\.00 h.*10\.00 h.*17\.00 h/);
 const templates=await tab(ctx);await templates.go('/timesheet-templates/','.template-grid');
 assert.equal(await templates.js('document.querySelectorAll("a[download]").length'),6);
 assert.equal(await templates.js('[...document.querySelectorAll(".template-grid article")].find(x=>x.querySelector("h2")?.textContent==="Monthly").querySelectorAll("a[href$=\\\".xlsx\\\"]").length'),0);
 assert.match(await templates.text('.template-grid'),/Monthly.*cannot be loaded/s);
 const templateEditor=await tab(ctx);await templateEditor.go('/timesheet-templates/','.template-grid');
 await templateEditor.click('a[href="/?template=weekly"]');await templateEditor.until('location.search==="?template=weekly"&&document.querySelectorAll(".shift.quick").length===7','weekly editable template');
 await templateEditor.go('/timesheet-templates/','.template-grid');await templateEditor.click('a[href="/biweekly-time-card-calculator/?template=biweekly"]');
 await templateEditor.until('location.search==="?template=biweekly"&&document.querySelectorAll(".shift.quick").length===14','biweekly editable template');
 for(const filename of ['printable-weekly-timesheet-blank.pdf','printable-biweekly-timesheet-blank.pdf','printable-monthly-timesheet-blank.pdf','payroll-minutes-to-decimal-conversion-chart.pdf']){
  await templates.click('a[href="/downloads/'+filename+'"]');
  const file=await capturedDownload(new RegExp('^'+filename.replace('.','\\.')+'$'));
  assert.deepEqual(await readFile(file),await readFile('static/downloads/'+filename));
 }
 for(const filename of ['weekly-timesheet.xlsx','biweekly-timesheet.xlsx']){
  await templates.click('a[href="/downloads/'+filename+'"]');
  const file=await capturedDownload(new RegExp('^'+filename.replace('.','\\.')+'$'));
  const bytes=await readFile(file);
  assert.deepEqual(bytes,await readFile('dist/downloads/'+filename));
  assert.match(unpackXlsx(bytes).sheet,/<f>IFERROR\(/);
 }
 const bi=await tab(ctx);await bi.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await bi.go('/biweekly-time-card-calculator/','#shift-0 input');
 await bi.click('#examples > summary');await bi.click('#example-biweekly');
 assert.match(await bi.text('#totals'),/45:00.*OT 5:00.*35:00.*OT 0:00/s);
 await bi.click('#xlsx');
 const biFilled=await readFile(await capturedDownload(/^timesheet-biweekly-2026-12-07-filled\.xlsx$/));
 const biBook=unpackXlsx(biFilled);numeric(biBook.sheet,'Worked',4800);numeric(biBook.sheet,'Pre-tax estimate USD',1650);
 assert.match(biBook.sheet,/>Estimate USD<\/t><\/is><\/c><c [^>]+><v>950<\/v>/);
 assert.match(biBook.sheet,/>Estimate USD<\/t><\/is><\/c><c [^>]+><v>700<\/v>/);
 await writeFile(join(artifacts,'biweekly-45h-35h-filled.xlsx'),biFilled);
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
 console.log(version.product+': 320/390 layout, keyboard, Daily/Weekly/Biweekly, overtime/PTO, four existing PDF downloads, actual blank/filled Excel downloads, first offline workbook and XML privacy, actual time-only PDF/CSV, backup restore/quota model, live stale-tab protect, copy and deletion passed without off-origin page requests.');
}catch(error){console.error(error);process.exitCode=1;}
finally{
 try{await cdp('Browser.close');}catch{}
 child.kill();server.kill();await hold(200);
 await rm(temp,{recursive:true,force:true,maxRetries:3,retryDelay:200});
}
