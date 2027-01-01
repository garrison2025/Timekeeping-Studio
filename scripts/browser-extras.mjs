import assert from 'node:assert/strict';
export async function checkExtras(t,newTab){
  const checkGuide=async()=>{
    assert.equal(await t.js(`(()=>{
      const rows=[...document.querySelectorAll('main>.guide>.reading-row')];
      return rows.length>0&&rows.every(row=>{
        const title=row.querySelector('h2').getBoundingClientRect();
        const copy=row.querySelector('.reading-copy').getBoundingClientRect();
        return innerWidth>860?Math.abs(title.top-copy.top)<2&&title.right<=copy.left:title.bottom<=copy.top;
      });
    })()`),true,'guide headings stay paired with their answers');
  };
  await t.go('/','#formats');
  await t.until('!!document.querySelector("#goal-form select")','planner controls');
  assert.equal(await t.js('document.querySelector("#break-tools a").getAttribute("href")'),'#break-examples');
  assert.equal(await t.js(`(()=>{
    const panel=document.querySelector('#break-examples');
    const table=panel.querySelector('table');
    return table.rows.length===4&&table.offsetWidth<=panel.clientWidth+1&&
      table.rows[2].cells[2].textContent.includes('7:15')&&panel.querySelectorAll('a[href="#break-tools"]').length===2;
  })()`),true,'break examples fit and link back to shift controls');
  assert.equal(await t.text('.hero h1'),'Time card calculator');
  assert.equal(await t.js("new Set([...document.querySelectorAll('.preferences>.sub>summary path')].map(p=>p.getAttribute('d')).filter(d=>d.startsWith('M'))).size"),5);
  for(const width of [320,390,540,768,901,1024,1200,1440,1920]){
    await t.cmd('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    assert.equal(await t.js(`(()=>{
      const guide=document.querySelector('.guidebook'),pair=guide.querySelector('.shift-pair');
      const [a,b]=[...pair.children].map(el=>el.getBoundingClientRect());
      return guide.scrollWidth<=guide.clientWidth+1&&
        (innerWidth<761?b.top>=a.bottom:b.left>=a.right);
    })()`),true,'examples layout at '+width);
    const layout=await t.js(`(()=>{
      const tools=[...document.querySelectorAll('details.mini-tool')];

      const rect=sel=>document.querySelector(sel).getBoundingClientRect();
      const issues=[];
      const checkEdges=state=>{
        const card=rect('.workbench');
        for(const el of [...tools,document.querySelector('.guidebook'),document.querySelector('.shift-pair'),document.querySelector('#break-examples')]){
          const box=el.getBoundingClientRect();
          if(Math.abs(box.left-card.left)>1||Math.abs(box.right-card.right)>1)
            issues.push(state+' width: '+(el.id||el.className));
        }
      };
      checkEdges('closed');
      tools.forEach(p=>p.open=true);
      checkEdges('open');
      for(const p of tools)if(p.clientWidth<1||p.scrollWidth>p.clientWidth+1)issues.push(p.id);
      if(tools.length!==5)issues.push('missing tool');
      if(innerWidth>540&&Math.abs(rect('#clock-now').top-rect('#clockform input').top)>2)issues.push('clock action');
      if(innerWidth>540)for(const [field,unit] of [["#goal-form input","#goal-form select"],["#clockform [name=completed]","#clockform select"]]){
        if(Math.abs(rect(field).top-rect(unit).top)>2)issues.push(field+" unit position");
      }
      if(innerWidth>900&&Math.abs(rect('#duration-inputs').top-rect('.conversion-grid h3').top)>2)issues.push('conversion columns');
      if(rect('#minute-chart').width>rect('#duration-converter').width)issues.push('chart');
      tools.forEach(p=>p.open=false);
      return issues;
    })()`);
    assert.deepEqual(layout,[],'calculator layout at '+width+': '+layout.join(', '));
  }
  await t.cmd('Emulation.clearDeviceMetricsOverride');
  await t.click('.shift-review summary');
  assert.equal(await t.js("document.querySelector('.shift-review details').open"),true);
  await t.click('#formats');await t.fill('#fmt-clock','12');await t.click('#format-dialog button:last-child');
  await t.fill('#goal-form [name=worked]','32');await t.fill('#goal-form [name=start]','09:30');
  await t.click('#goal-form button');
  assert.match(await t.text('#plan-status'),/5:30 PM/);
  await t.js(`(async()=>{
    const f=document.querySelector('#shift-file'), dt=new DataTransfer();
    dt.items.add(new File(['date,in,out,meal,mealStart,rate\\n'+document.querySelector('#period-start').value+',09:00,17:30,30,12:00,20'],'sample.csv'));
    f.files=dt.files;await f.onchange();
  })()`);
  assert.match(await t.text('#shift-preview'),/5:30 PM/);
  await t.click('#formats');await t.fill('#fmt-clock','24');await t.click('#format-dialog button:last-child');
  assert.equal(await t.js("document.querySelectorAll('#format-dialog[open]').length"),0);
  assert.match(await t.text('#shift-preview'),/17:30/);
  assert.match(await t.text('#plan-status'),/17:30/);
  await t.fill('#goal-form select','minutes');
  assert.match(await t.text('#goal-form small'),/0 hr 32 min/);
  await t.fill('#goal-form select','decimal');
  await t.fill('#goal-form [name=worked]','32.25');
  assert.match(await t.text('#goal-form small'),/32 hr 15 min/);
  await t.click('#shift-apply');await t.click('#show-project');
  await t.fill('[data-row="0"][data-key=project]','Alpha');
  // The imported shift is on the period start, which may differ from today.
  await t.js('document.querySelector("#shift-0 .fold-day")?.click()');
  assert.match(await t.text('#break-day'),/^Shift 1 /);
  await t.click('#lunch-action');
  assert.equal(await t.js('document.activeElement.matches("#shift-0 [data-key=meal]")'),true);
  assert.equal(await t.js('document.activeElement.value'),'30');
  await t.click('#break-action');
  await t.js(`[...document.querySelectorAll("dialog[open] input")].forEach((x,i)=>{
    x.value=['11:00','11:15','12:00','12:30'][i];x.dispatchEvent(new Event('input',{bubbles:true}));
  })`);
  await t.click('dialog[open] footer button:last-child');
  assert.match(await t.text('#project-summary'),/155\.00/);
  await t.click('#hide-rate');
  assert.doesNotMatch(await t.text('#project-summary'),/155/);
  assert.match(await t.text('#submission'),/Pay hidden/);
  await t.until('document.querySelector("#save-state").textContent.includes("revision")','card saved');
  await t.go('/my-timesheets/','#history-search');
  await t.fill('#history-search','Alpha');assert.equal(await t.js('document.querySelectorAll(".saved-row").length'),1);
  await t.fill('#history-search','Beta');assert.equal(await t.js('document.querySelectorAll(".saved-row").length'),0);
  for(const [path,ready] of [['/my-timesheets/','#history-search'],['/timesheet-templates/','.template-grid']]){
    if(path.includes('templates')){
      await t.go(path,ready);
      assert.equal(await t.js("document.querySelectorAll('.template-art img').length===4&&[...document.querySelectorAll('.template-art img')].every(img=>img.naturalWidth>0)"),true);
      assert.equal(await t.js("document.querySelectorAll('.sheet-preview').length"),2);
      assert.deepEqual(await t.js("[...document.querySelectorAll('.sheet-preview tbody')].map(body=>body.rows.length)"),[7,14]);
      assert.deepEqual(await t.js("[...document.querySelectorAll('.sheet-preview tfoot tr')].map(row=>row.cells[2].textContent)"),['38:45','38:45','41:30','80:15']);
      await t.js("document.querySelectorAll('.sheet-preview').forEach(d=>d.open=true)");
    }
    for(const width of [320,390,768,1024,1440]){
      await t.cmd('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
      await checkGuide();
      if(width>=1024&&path.includes('templates'))assert.equal(await t.js("[...document.querySelectorAll('.sheet-preview>div')].every(x=>x.scrollWidth<=x.clientWidth+1)"),true);
      assert.equal(await t.js("document.documentElement.scrollWidth<=innerWidth+1&&Math.abs(document.querySelector('main>.guide').offsetWidth-document.querySelector('main>.hero').offsetWidth)<=1"),true,path+' full width at '+width);
    }
    await t.cmd('Emulation.clearDeviceMetricsOverride');
  }
  await t.go('/overtime-calculator/','#formats');
  await t.click('.task-links a[href="#custom-overtime"]');
  await t.until('document.querySelector("#custom-overtime").open','daily estimate shortcut');
  assert.equal(await t.js('document.querySelector("#scenario select").value'),'day');
  await t.fill('#scenario select','day');await t.fill('#scenario [name=wage]','20');
  assert.match(await t.text('#scenario output'),/220/);
  await t.fill('#scenario [name=wage]','24');
  await t.fill('#scenario [name=work]','8.33');
  assert.match(await t.text('#scenario output'),/8:00 regular · 0:20 overtime .*204\.00.*Rounded/);
  await t.fill('#scenario [name=work]','11');
  await t.fill('#scenario [name=limit]','9');
  assert.match(await t.text('#scenario output'),/288\.00/);
  await t.fill('#scenario select','week');
  await t.fill('#scenario [name=work]','42');
  await t.fill('#scenario [name=limit]','38');
  await t.fill('#scenario select','day');
  assert.match(await t.text('#scenario output'),/9:00 regular · 2:00 overtime · .*288\.00/);
  await t.fill('#scenario select','week');
  assert.match(await t.text('#scenario output'),/38:00 regular · 4:00 overtime · .*1056\.00/);
  await t.go('/pto-accrual-calculator/','#draft-clear');
  await t.click('.task-links a[href="#project-date"]');
  await t.until('location.hash==="#project-date"','PTO date shortcut');
  await t.click('#pto-example');
  for(const [k,v] of Object.entries({frequency:'biweekly',accrualBasis:'period',perPeriod:'4.62',nextPayDate:'2027-01-01',balance:'0',used:'0',extraPay:'credit'}))await t.fill('#ptoform [name='+k+']',v);
  await t.click('#ptoform button[type=submit]');
  assert.match(await t.text('#pto-result'),/13\.86/);
  await t.go('/privacy/','#count-enabled:not(:disabled)');
  assert.equal(await t.js("localStorage.getItem('timesheet.activity.v1')"),null);
  await t.click('#count-enabled');
  const storage="localStorage.getItem('timesheet.activity.v1')";
  await t.until(storage+"!==null",'enable counters');
  await t.go('/#batch-time','#batch-input');
  await t.fill('#batch-input','8:20');
  await t.click('#batch-run');
  await t.js("document.addEventListener('click',e=>{if(e.target.matches('a[download]'))e.preventDefault()},{capture:true})");
  await t.click('#batch-download');
  await t.until("JSON.parse("+storage+").csv===1",'csv count');
  await t.go('/','#example-standard');
  await t.js("document.addEventListener('click',e=>{if(e.target.matches('a[download]'))e.preventDefault()},{capture:true})");
  await t.click('#examples > summary');
  await t.click('#example-standard');
  await t.click('#csv');
  await t.until("JSON.parse("+storage+").exampleExport===1",'exampleExport count');
  await t.until("JSON.parse("+storage+").csv===1",'csv count');
  await t.go('/','#shift-file');
  await t.js(`(async()=>{
    let download;
    const original=URL.createObjectURL;
    document.addEventListener('click',e=>{if(e.target.matches('a[download]'))e.preventDefault();},true);
    URL.createObjectURL=blob=>{download=blob;return original.call(URL,blob);};
    try{document.querySelector('#shift-sample').click();}finally{URL.createObjectURL=original;}
    const dt=new DataTransfer(),file=document.querySelector('#shift-file');
    dt.items.add(new File([download],'renamed.csv'));
    file.files=dt.files;await file.onchange();
  })()`);
  await t.click('#shift-apply');
  await t.until("document.querySelector('#save-state').textContent.includes('revision')",'example saved');
  await t.click('#csv');
  await t.click('#shift-reuse');
  await t.until("JSON.parse("+storage+").exampleExport===3",'sample reimport and transfer');
  assert.equal(await t.js("JSON.parse("+storage+").csv"),1);
  await t.go('/timesheet-templates/#biweekly-example','#biweekly-example[open]');
  await t.js("document.querySelector('.template-grid a[download][href$=pdf]').addEventListener('click',e=>e.preventDefault(),{once:true})");
  await t.click('.template-grid a[download][href$=pdf]');
  await t.until("JSON.parse("+storage+").blankPdf===1",'blankPdf count');
  await t.js("document.querySelector('#biweekly-example a[download]').addEventListener('click',e=>e.preventDefault(),{once:true})");
  await t.click('#biweekly-example a[download]');
  await t.until("JSON.parse("+storage+").exampleExcel===1",'exampleExcel count');
  const other=await newTab();
  await other.go('/timesheet-templates/','.template-grid a[download]');
  const burst=`(()=>{
    const a=document.querySelector('.template-grid a[download][href$=pdf]');
    a.addEventListener('click',e=>e.preventDefault());
    for(let i=0;i<25;i++)a.click();
  })()`;
  await Promise.all([t.js(burst),other.js(burst)]);
  await t.until("JSON.parse("+storage+").blankPdf===51",'both tabs retain every click');
  await t.go('/privacy/','#count-enabled:checked');
  await t.click('#count-enabled');
  await t.until(storage+"===null",'opt out clears counters');
  await other.js(burst);
  assert.equal(await other.js(storage),null);
  await t.go('/biweekly-time-card-calculator/','.fold-heading span');
  await checkGuide();
  assert.deepEqual(await t.js("[...document.querySelectorAll('main>.guide>.reading-row')].map(row=>row.querySelectorAll('.reading-copy p').length)"),[1,2,2]);
  const secondRange=await t.js("document.querySelectorAll('.fold-heading span')[1].textContent");
  await t.click('#advanced-shifts > summary');
  await t.fill('#advanced-shifts [data-row="1"][data-key=date]',await t.js("document.querySelector('#period-start').value"));
  await t.js("document.dispatchEvent(new Event('formatschange'))");
  assert.equal(await t.js("Array.from(document.querySelectorAll('.fold-heading span')).at(-1).textContent"),secondRange,'Week 2 dates survive non-consecutive Week 1');
}
