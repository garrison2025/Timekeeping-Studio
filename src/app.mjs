import {count as countAction,countReport,setupCounts} from './activity.mjs?v=4';
import {mountScenario} from './extras-ui.mjs?v=scope4';
import {mountFormats,dateLabel,hints} from './display.mjs';
import {mountComparison,ptoTrend} from './insights.mjs';
import {attachDraft} from './draft.mjs?v=card2';
import {startWorkbench,startSaved} from './workbench.mjs?v=calendar6';
import {addDays,hhmm,money,rateCents,decimalHours,suggestRounding} from './core/time.mjs';
import {overtimeWorksheet,parsePaydayAdjustments,ptoOpeningBalance,ptoProjection} from './core/forms.mjs?v=card2';
import {csvFromRows,saveDownload} from './core/export.mjs';
import {canExportOvertime, overtimeCsv, overtimePrint, overtimeScreenStatus} from './core/overtime-export.mjs?v=drafts1';
import {manualReport,overtimeXlsx,xlsxMime} from './core/xlsx.mjs';
const id=s=>document.getElementById(s);
const localToday=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
const e=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
// Keep the accessible result text and qualifications. Use the
// existing calculated values and qualification messages as visual groups.
function resultMetrics(out,parts){
  const fragment=document.createDocumentFragment();
  parts.forEach(({kind,lead='',value='',tail=''},i)=>{
    if(i){
      const separator=document.createElement('span');separator.className='summary-separator';separator.textContent=' · ';fragment.append(separator);
    }
    const item=document.createElement('span');item.className='summary-'+kind;
    if(lead){const label=document.createElement('span');label.className='summary-label';label.textContent=lead;item.append(label);}
    if(value){const amount=document.createElement('strong');amount.className='summary-value';amount.textContent=value;item.append(amount);}
    if(tail){const note=document.createElement('span');note.className='summary-tail';note.textContent=tail.replace(/\b\d{4}-\d\d-\d\d\b/g,d=>dateLabel(d));item.append(note);}
    fragment.append(item);
  });
  out.replaceChildren(fragment);
}
// Use the same time-only projection and activity rows as the actual exports.
function reviewExport(trigger,content){
  trigger.addEventListener('click',()=>{
    const dialog=document.createElement('dialog');
    dialog.className='export-review';
    dialog.setAttribute('aria-labelledby','review-heading');
    dialog.innerHTML='<h2 id="review-heading">Review before exporting</h2><p class="hint"></p><div class="review-body" tabindex="0"></div><div class="actions"><button class="secondary" type="button" autofocus>Cancel</button><button type="button" id="review-export">Continue</button></div>';
    const projection=content();
    if(!projection)return;
    const body=dialog.querySelector('.review-body');
    body.innerHTML=projection.html;
    dialog.querySelector('p').textContent=projection.note;
    document.body.append(dialog);
    const close=()=>{dialog.close();dialog.remove();trigger.focus();};
    dialog.oncancel=event=>{event.preventDefault();close();};
    dialog.querySelector('button').onclick=close;
    const go=dialog.querySelector('#review-export');
    go.textContent=trigger.id==='ot-print'?'Print / PDF':trigger.id==='ot-xlsx'?'Download Excel':'Download CSV';
    go.onclick=()=>{
      close();
      if(content()?.html===projection.html)trigger.dispatchEvent(new Event('approved-export'));
    };
    dialog.showModal();
  });
}
function startOvertime(){
  const exampleRows=()=>[[3,10],[2,15],[1,20]].map(([hours,multiplier])=>({date:'2026-12-19',description:'Fictional rate example',hours:String(hours),minutes:'0',rate:'20',multiplier:String(multiplier)}));
  const isExample=()=>rows.length===3&&exampleRows().every((r,i)=>Object.keys(r).every(k=>rows[i][k]===r[k]));
  const compare=mountComparison(id('ot-result'));
  const base=id('rate-check'),preview=id('rate-preview');
  function showRates(){
    base.removeAttribute('aria-invalid');
    try{
      const cents=rateCents(base.value.trim());
      // A cent multiplied by 1.5 can yield an exact half cent.
      const half=cents%2?'5':'';
      preview.textContent=cents===null?'': '1.5× · '+money(Math.floor(cents*3/2))+half+'/hr   ·   2× · '+money(cents*2)+'/hr';
    }catch(error){
      base.setAttribute('aria-invalid','true');
      preview.textContent=error.message;
    }
  }
  base.addEventListener('input',showRates);
  showRates();
  const rows=[];
  const container=id('ot-rows'), csv=id('ot-csv'), print=id('ot-print'), report=id('print-report'), notice=id('ot-export-message');
  const hide=id('ot-hide-pay'), excel=id('ot-xlsx');
  hide.checked=hide.defaultChecked; base.value=base.defaultValue;
  hide.addEventListener('change',calc);
  excel.addEventListener('approved-export',()=>{
    if(!canExportOvertime(work))return;
    try{
      const projection=manualReport(rows,work,!hide.checked);
      saveDownload(overtimeXlsx(projection),hide.checked?'overtime-worksheet-filled-time-only.xlsx':'overtime-worksheet-filled.xlsx',xlsxMime);
      countReport('excel',isExample());notice.textContent='Excel download started. Check Downloads.';
    }catch{countReport('failed',isExample());notice.textContent='The Excel download could not start.';}
  });
  let work;
  for(const trigger of [excel,csv,print])reviewExport(trigger,()=>canExportOvertime(work)?{
    html:overtimePrint(rows,work,hide.checked),
    note:hide.checked?'Time only. Check descriptions for private details.':'Includes wages and rates. Check descriptions before sharing.'
  }:null);
  const renderPrint=()=>{report.innerHTML=overtimePrint(rows,work,hide.checked);};
  const blank=()=>({date:'',description:'',hours:'',minutes:'',rate:'',multiplier:'10'});
  const hasEntry=(r)=>Boolean(r.date||r.description||r.hours||r.minutes||r.rate||r.multiplier!=='10');
  const mark=(i,k)=>' data-i="'+i+'" data-k="'+k+'" aria-label="'+({date:'Date',description:'Description',hours:'Hours',minutes:'Minutes',rate:'Hourly rate',multiplier:'Pay type'}[k])+' for pay line '+(i+1)+'" aria-describedby="ot-err-'+i+'"';
  function render(){
    container.innerHTML=rows.map((r,i)=>{
      const field=(k,l,type,attrs='')=>'<label>'+l+' <input autocomplete="off" type="'+type+'"'+mark(i,k)+' value="'+e(r[k])+'" '+attrs+'></label>';
      return '<div class="overtime-row">'+field('date','Date','date')+field('description','Description','text','maxlength="150"')+field('hours','Hours','number','min="0" max="24"')+field('minutes','Minutes','number','min="0" max="59"')+field('rate','Hourly rate','text','inputmode="decimal" maxlength="10"')+
      '<label>Pay type <select autocomplete="off"'+mark(i,'multiplier')+'>'+[[10,'Regular · 1×'],[15,'Overtime · 1.5×'],[20,'Double time · 2×']].map(([v,l])=>'<option value="'+v+'"'+(String(v)===String(r.multiplier)?' selected':'')+'>'+l+'</option>').join('')+'</select></label><div class="pay-estimate"><span>Line estimate</span><output id="pay-line-'+i+'">—</output></div><button class="secondary" type="button" data-remove="'+i+'" aria-label="Remove pay line '+(i+1)+'">Remove</button><span class="error-line shift-error" id="ot-err-'+i+'"></span></div>';
    }).join('');
    hints(container);calc();
  }
  const unfinishedFields=()=>Array.from(container.querySelectorAll('input:is([type=number],[type=date])'))
    .filter(field=>field.validity.badInput);
  const unfinishedRows=()=>new Set(unfinishedFields().map(field=>Number(field.dataset.i)));
  function blockUnfinished(ignoredIndex){
    if(![...unfinishedRows()].some(index=>index!==ignoredIndex))return false;
    const hasDate=unfinishedFields().some(field=>field.type==='date'&&Number(field.dataset.i)!==ignoredIndex);
    notice.textContent='Finish entering the highlighted '+(hasDate?'date or number':'number')+' before adding or removing another pay line.';
    return true;
  }
  function calc(){
    work=overtimeWorksheet(rows);
    id('ot-review').textContent=work.warnings.join(' ');
    id('ot-review').hidden=!work.warnings.length;
    // Native numeric and date inputs can expose unfinished segment text
    // as an empty value. That is not a deliberate blank or zero.
    const draftFields=unfinishedFields(),unfinished=new Set(draftFields.map(field=>Number(field.dataset.i)));
    if(unfinished.size)work={...work,valid:false,minutes:null,cents:null,
      lines:work.lines.filter(line=>!unfinished.has(line.index)),
      errors:[...work.errors.filter(error=>!unfinished.has(error.index)),
        ...Array.from(unfinished,index=>({index,message:draftFields.some(field=>Number(field.dataset.i)===index&&field.type==='date')?'Finish entering a valid date.':'Finish entering a valid number of hours or minutes.'}))]};
    const byLine=new Map(work.lines.map(x=>[x.index,x]));
    excel.disabled=csv.disabled=print.disabled=!canExportOvertime(work);
    report.replaceChildren();
    notice.textContent='';
    rows.forEach((_,i)=>{
      const error=work.errors.find(x=>x.index===i);
      id('ot-err-'+i).textContent=error?.message||'';
      id('pay-line-'+i).textContent=error?'Check inputs':byLine.has(i)?money(byLine.get(i).cents):'—';
      const row=id('ot-err-'+i).closest('.overtime-row');
      row.classList.toggle('invalid',!!error);for(const el of row.querySelectorAll('input,select')){if(error)el.setAttribute('aria-invalid','true');else el.removeAttribute('aria-invalid');}
    });
    const out=id('ot-result'),status=overtimeScreenStatus(work);
    if(canExportOvertime(work))resultMetrics(out,[
      {kind:'main',lead:'Estimated before deductions: ',value:money(work.cents)},
      {kind:'stat',value:hhmm(work.minutes),tail:' total time'},
      ...status.split(' · ').slice(2).map(tail=>({kind:'note',tail}))
    ]);
    else out.textContent=status;
    compare(canExportOvertime(work)&&!hide.checked?[...[10,15,20].map(m=>work.lines.reduce((total,line)=>
      total+(Number(rows[line.index].multiplier)===m?line.mins:0),0)),work.cents]:null);
  }
  csv.addEventListener('approved-export',()=>{
    if(!canExportOvertime(work))return;
    try{
      saveDownload(overtimeCsv(rows,work,hide.checked),hide.checked?'manual-time-only.csv':'manual-overtime-estimate.csv','text/csv;charset=utf-8');
      countReport('csv',isExample());notice.textContent='CSV download started. Check Downloads.';
    }catch{countReport('failed',isExample());notice.textContent='The CSV download could not start.';}
  });
  print.addEventListener('approved-export',()=>{
    if(!canExportOvertime(work))return;
    try{renderPrint();window.print();countReport('print',isExample());notice.textContent='Choose Save as PDF in the print dialog.';}
    catch{countReport('failed',isExample());notice.textContent='The print dialog could not open.';}
  });
  window.addEventListener('beforeprint',renderPrint);
  window.addEventListener('afterprint',()=>report.replaceChildren());
  rows.push(blank(),blank(),blank());render();
  const saveDraft=attachDraft({
    key:'overtime',anchor:id('rate-title').closest('section'),
    incomplete:()=>unfinishedFields().length>0,
    read:()=>({base:base.value,hide:hide.checked,rows:rows.map(row=>({...row}))}),
    apply:data=>{
      if(typeof data.base!=='string'||typeof data.hide!=='boolean'||!Array.isArray(data.rows)||
        !data.rows.length||data.rows.length>100||data.rows.some(row=>
          !Object.keys(blank()).every(k=>typeof row[k]==='string')||!['10','15','20'].includes(row.multiplier)))
        throw Error('Invalid worksheet draft');
      base.value=data.base; hide.checked=data.hide;
      rows.splice(0,rows.length,...data.rows.map(row=>({...row})));
      showRates(); render();
      if([...container.querySelectorAll('input')].some(el=>el.value!==rows[el.dataset.i][el.dataset.k]))
        throw Error('Invalid worksheet input');
    }
  });
  base.addEventListener('input',saveDraft);
  hide.addEventListener('change',saveDraft);
  container.addEventListener('input',event=>{
    const el=event.target;
    if(!el.dataset.k)return;
    if(!el.validity.badInput)rows[+el.dataset.i][el.dataset.k]=el.value;
    calc();saveDraft();
  });
  container.addEventListener('click',event=>{
    const button=event.target.closest('button[data-remove]');
    if(!button)return;
    const index=Number(button.dataset.remove),row=rows[index];
    if(!row||blockUnfinished(index))return;
    const unfinished=unfinishedRows().has(index);
    if((hasEntry(row)||unfinished)&&!window.confirm('Remove pay line '+(index+1)+' and discard its entered values?'))return;
    rows.splice(index,1);if(!rows.length)rows.push(blank());render();saveDraft();
    const next=container.querySelectorAll('button[data-remove]')[Math.min(index,rows.length-1)];
    (next||id('ot-add')).focus();
  });
  id('ot-add').addEventListener('click',()=>{
    if(blockUnfinished())return;
    if(rows.length>=100){id('ot-result').textContent='At most 100 pay lines.';return;}
    rows.push(blank());render();saveDraft();container.querySelectorAll('.overtime-row')[rows.length-1]?.querySelector('input').focus();
  });
  id('ot-example').addEventListener('click',()=>{
    // Preserve partial input as well as already calculable rows.
    if((rows.some(hasEntry)||unfinishedRows().size)&&
      !window.confirm('Replace the entries on this worksheet with a fictional example?'))return;
    countAction('example');rows.splice(0,rows.length,...exampleRows());render();saveDraft();
  });
}
function startPto(){
  const example={accrualBasis:'annual',perPeriod:'',openingBasis:'snapshot',waitDays:'0',dayHours:'8',negative:'warn',resetMonth:'1',hireDate:'2026-01-01',balanceDate:'2026-12-31',projectDate:'2027-01-31',annual:'120',balance:'25',used:'4',usedDate:'',leaveLog:'',max:'30',carry:'8',frequency:'monthly',nextPayDate:'',hourlyRate:'',workLog:'',extraPay:'',confirmedPayThrough:'',changedPaydays:''};
  const isExample=()=>!payrollToggle.checked&&Object.entries(example).every(([k,v])=>form.elements[k].value===v);
  const form=id('ptoform'),out=id('pto-result');
  const payrollBox=id('pto-pay-adjustments'),payrollToggle=form.elements.useConfirmedPayroll,
    payrollFields=id('pto-pay-adjustment-fields'),confirmedThrough=form.elements.confirmedPayThrough;
  // Firefox can restore form history before module startup. Capture only clean defaults.
  form.reset();
  const goal=id('pto-goal');
  form.elements.balanceDate.value=localToday();
  form.elements.projectDate.value=addDays(localToday(),90);
  function freq(){
    const mode=id('frequency').value;
    id('work-log').hidden=form.elements.workLog.disabled=mode!=='hourly';
    const basis=form.elements.accrualBasis;
    basis.closest('label').hidden=basis.disabled=['hourly','annual'].includes(mode);
    const direct=!basis.disabled&&basis.value==='period';
    for(const field of [form.elements.annual,form.elements.hourlyRate,form.elements.perPeriod]){
      const active=field.name===(mode==='hourly'?'hourlyRate':direct?'perPeriod':'annual');
      field.closest('label').hidden=field.disabled=!active;
      field.required=active;
    }
    const openingDate=form.elements.balanceDate.value;
    const sameDay=openingDate!==''&&form.elements.projectDate.value===openingDate;
    const open=['weekly','biweekly'].includes(mode)&&(!sameDay||form.elements.openingBasis.value==='plan-year-opening');
    id('next-pay').hidden=!open;
    form.elements.nextPayDate.disabled=!open;
    form.elements.nextPayDate.required=open;
    form.elements.extraPay.disabled=!open;
    const adjusted=open&&payrollToggle.checked;
    payrollToggle.disabled=!open;
    payrollFields.hidden=payrollFields.disabled=!adjusted;
    confirmedThrough.required=adjusted;
    id('pto-pay-adjustments-summary').textContent=adjusted?'Confirmed pay calendar in use':'Optional: adjust actual paydays';
    id('pto-next-pay-label').textContent=adjusted?'First normal scheduled payday (before adjustments)':
      form.elements.openingBasis.value==='plan-year-opening'?'First pay date on or after plan-year opening':'Next pay date after balance date';
  }
  form.elements.accrualBasis.addEventListener('change',freq);freq();id('frequency').addEventListener('change',freq);
  for(const date of [form.elements.balanceDate,form.elements.projectDate]){
    date.addEventListener('input',freq);date.addEventListener('change',freq);
  }
  const opening=form.elements.balance,policy=form.elements.negative,openingError=id('pto-opening-error');
  let ledger=id('ledger');
  const ledgerHint=id('pto-ledger-scroll');
  function syncLedgerHint(){
    const overflow=ledger.childElementCount>0&&ledger.scrollWidth>ledger.clientWidth+1;
    ledgerHint.hidden=!overflow;
    if(overflow)ledger.setAttribute('aria-describedby',ledgerHint.id);
    else ledger.removeAttribute('aria-describedby');
  }
  // A resize (including rotation) can change whether the table needs scrolling.
  const ledgerObserver=new ResizeObserver(syncLedgerHint);
  ledgerObserver.observe(ledger);
  const download=id('pto-download'),downloadStatus=id('pto-download-status');
  const columns=['opening','expired','added','skipped','used','closing'];
  let activity=null;
  document.addEventListener('formatschange',()=>{if(out.querySelector('.summary-value'))calc();});
  const narrow=window.matchMedia('(max-width: 720px)');
  const view=id('pto-view'),list=id('pto-list');
  let preferTable=false;
  function syncView(){
    const compact=narrow.matches&&activity!==null;
    const showList=compact&&!preferTable;
    view.hidden=!compact;
    view.textContent=showList?'Show full table':'Show daily balances';
    list.hidden=!showList;
    ledger.hidden=showList;
    if(showList&&!list.childElementCount){
      list.innerHTML='<p class="hint">Select a date for details. Skipped credits do not increase your balance.</p>'+
        activity.rows.map((row,index)=>'<details data-index="'+index+'"><summary><span>'+e(dateLabel(row.date))+'</span><strong'+(row.closing<0?' class="shortfall"':'')+'>Balance '+(row.closing/100).toFixed(2)+' h</strong><small>'+
          e(row.event+(row.scheduledPayDate?' · originally scheduled '+dateLabel(row.scheduledPayDate):''))+'</small></summary></details>').join('');
    }
    syncLedgerHint();
  }
  // Build the breakdown only for rows the reader opens, even on long projections.
  list.addEventListener('toggle',event=>{
    const item=event.target;
    if(!activity||!item.open||item.parentElement!==list||item.querySelector('dl'))return;
    const row=activity.rows[Number(item.dataset.index)];
    const breakdown=document.createElement('dl');
    breakdown.innerHTML=columns.map(key=>'<dt>'+key[0].toUpperCase()+key.slice(1)+'</dt><dd>'+(row[key]/100).toFixed(2)+' h</dd>').join('');
    item.append(breakdown);
  },true);
  view.addEventListener('click',()=>{preferTable=!preferTable;syncView();});
  narrow.addEventListener('change',syncView);
  reviewExport(id('pto-csv'),()=>{
    if(!activity)return null;
    if(activity.inputs!==inputState()){
      clearProjection();out.textContent='Inputs changed. Project your balance again before downloading.';return null;
    }
    return {html:ledger.innerHTML,note:'Private leave activity. Check credits, usage and closing balances.'};
  });
  id('pto-csv').addEventListener('approved-export',()=>{
    if(!activity)return;
    if(activity.inputs!==inputState()){
      clearProjection();
      out.textContent='Inputs changed. Project your balance again before downloading.';
      return;
    }
    try{
      const rows=activity.rows.map(row=>[row.date,row.scheduledPayDate??'',row.event,
        ...columns.map(key=>row[key]/100)]);
      const header=['Date','Original date if moved','Event','Opening (h)','Expired (h)','Added (h)','Skipped (h)','Used (h)','Closing (h)'];
      saveDownload(csvFromRows([header,...rows]),'pto-activity.csv','text/csv;charset=utf-8');
      countReport('csv',isExample());downloadStatus.textContent='Download requested. Keep your leave details private.';
    }catch{
      countReport('failed',isExample());downloadStatus.textContent='Could not download the CSV. Your activity is still shown below. Try again or copy the table.';
    }
  });
  const chart=document.createElement('section');
  chart.id='pto-trend';chart.className='insight';chart.hidden=true;
  out.after(chart);
  const clearLedger=()=>{
    chart.replaceChildren();chart.hidden=true;
    activity=null;
    list.replaceChildren();
    list.hidden=view.hidden=true;
    ledger.hidden=false;
    download.hidden=true;
    downloadStatus.textContent='';
    // A freshly rendered projection needs a fresh scrollport. WebKit can
    // retain an old compositor scroll position when a hidden region is reused.
    if(ledger.childElementCount){
      const previous=ledger;
      ledger=previous.cloneNode(false);
      ledgerObserver.unobserve(previous);
      previous.replaceWith(ledger);
      ledgerObserver.observe(ledger);
    }
    syncLedgerHint();
  };
  const clearProjection=()=>{clearLedger();out.textContent='';};
  function syncOpeningBasis(){
    const plan=form.elements.openingBasis.value==='plan-year-opening';
    id('pto-opening-date-label').textContent=plan?'Plan-year opening date':'Current balance date (end of day)';
    id('pto-opening-label').textContent=plan?'Plan-year opening balance (hours)':'Current balance (hours)';
    id('pto-opening-basis-hint').textContent=plan?
      'Use the first day of the selected plan year and its balance before that day’s carryover, credit and leave. Those events are included in this projection.':
      'Credits and use on the current balance date are already included. Later dates are projected.';
    id('pto-use-date-start').textContent=plan?
      'Enter the opening balance before that date’s events. For a use date on or after the opening date,':
      'Enter the opening balance at the end of its date, including that day’s credits and PTO use. For later use dates,';
    freq();
  }
  form.elements.openingBasis.addEventListener('change',()=>{clearProjection();syncOpeningBasis();});
  payrollToggle.addEventListener('change',()=>{clearProjection();freq();});
  confirmedThrough.addEventListener('invalid',()=>{clearProjection();payrollBox.open=true;});
  syncOpeningBasis();
  function checkOpening(force=false){
    opening.min=policy.value==='warn'?'-99999.99':'0';
    let message='';
    if(force||opening.value!==''||opening.validity.badInput){
      try{ptoOpeningBalance(opening.value,policy.value);}catch(error){message=error.message;}
    }
    if(openingError.textContent!==message)openingError.textContent=message;
    openingError.hidden=!message;
    if(message){opening.setAttribute('aria-invalid','true');opening.setAttribute('aria-describedby',openingError.id);}
    else{opening.removeAttribute('aria-invalid');opening.removeAttribute('aria-describedby');}
    return !message;
  }
  checkOpening();
  form.addEventListener('input',event=>{clearProjection();if(event.target===opening||event.target===policy)checkOpening();});
  policy.addEventListener('change',()=>{clearProjection();checkOpening();});
  opening.addEventListener('invalid',()=>{clearProjection();checkOpening(true);});
  function calc(measure=false){
    clearLedger();
    if(!checkOpening(true)){out.textContent='';opening.focus();return;}
    try{
      const {useConfirmedPayroll,confirmedPayThrough,changedPaydays,...input}=Object.fromEntries(new FormData(form));
      const adjusted=useConfirmedPayroll==='yes';
      if(adjusted)input.actualPaydays={confirmedThrough:confirmedPayThrough,overrides:parsePaydayAdjustments(changedPaydays)};
      input.goalHours=goal.value;
      const data=ptoProjection(input),hours=c=>(c/100).toFixed(2)+' h';
      if(measure)countAction('calculation');
      chart.innerHTML=ptoTrend(data,input).replace(/\b\d{4}-\d\d-\d\d\b/g,d=>dateLabel(d));chart.hidden=false;
      if(data.ledger.length){
        activity={inputs:inputState(),rows:data.ledger};
        download.hidden=false;
        ledger.innerHTML='<table><caption>PTO activity in hours · skipped credits are never added</caption><thead><tr><th>'+(adjusted?'Actual date':'Date')+'</th><th>Event</th><th>Opening</th><th>Expired</th><th>Added</th><th>Skipped</th><th>Used</th><th>Closing</th></tr></thead><tbody>'+
          data.ledger.map(row=>'<tr><th scope="row">'+e(dateLabel(row.date))+'</th><td>'+e(row.event+(row.scheduledPayDate?' · originally scheduled '+dateLabel(row.scheduledPayDate):''))+'</td>'+columns.map(k=>'<td>'+(row[k]/100).toFixed(2)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
      }
      syncView();
      const use=data.datedUse;
      const detail=use?' · PTO used on '+use.date+': '+hours(use.used)+'; balance before '+hours(use.before)+', after '+hours(use.after)+'.':
        (data.undatedUsed?' · No use date entered: '+hours(data.undatedUsed)+' deducted at the end of the projection.':'');
      resultMetrics(out,[
        {kind:'main',lead:'Projected balance: ',value:hours(data.hundredths)},
        ...(goal.value?[{kind:'note',tail:'Target '+goal.value+' h · '+(data.goalDate?'first reached on '+data.goalDate:'not reached by '+input.projectDate)+'. Based on end-of-day balances after scheduled use.'}]:[]),
        {kind:'stat',lead:'Estimated credits ',value:hours(data.accrued),tail:' in '+data.credits+' credit event(s) · '+data.scheduledCredits+' scheduled · '+(data.scheduledCredits-data.credits)+' fully blocked by cap'},
        {kind:'stat',lead:'Carryover removed ',value:hours(data.carryLost)},
        {kind:'stat',lead:'Not accrued at max cap ',value:hours(data.capLost)},
        {kind:'stat',value:data.days.toFixed(2),tail:' workdays'},
        ...(adjusted?[{kind:'note',tail:'Pay calendar confirmed through '+confirmedPayThrough+'. Adjustments apply only to the dates entered.'}]:[]),
        ...(detail?[{kind:'note',tail:detail.slice(3)}]:[]),
        ...(data.datedUses?[{kind:'note',tail:hours(data.datedUses.reduce((sum,row)=>sum+row.used,0))+' used across '+data.datedUses.length+' dated entries. See the activity ledger for each debit.'}]:[]),
        ...(data.datedUses?.some(row=>row.belowZero)?[{kind:'warning',tail:'Balance falls below zero on '+data.datedUses.find(row=>row.belowZero).date+' in this estimate, even if later credits recover it.'}]:[]),
        ...(use?.belowZero?[{kind:'warning',tail:'Balance falls below zero on the use date in this estimate. Check your employer’s policy.'}]:[]),
        ...(data.shortfall?[{kind:'warning',tail:'Your planned leave exceeds the modeled balance.'}]:[])
      ]);}
    catch(error){clearLedger();out.textContent=error.message;}
  }
  form.addEventListener('submit',event=>{event.preventDefault();calc(true);});
  const inputState=()=>JSON.stringify(Array.from(form.elements).filter(field=>field.name||field===goal)
    .map(field=>[field.name,field.value,field.validity?.badInput===true,field.type==='checkbox'&&field.checked]));
  const blankState=inputState();
  let untouched=blankState;
  const fields=[...form.elements].filter(el=>el.name);
  const saveDraft=attachDraft({
    key:'pto',anchor:form,resetExample:()=>{untouched=blankState;},
    incomplete:()=>goal.validity.badInput||fields.some(el=>el.validity.badInput),
    read:()=>({...Object.fromEntries(fields.map(el=>[el.name,el.type==='checkbox'?el.checked:el.value])),goalHours:goal.value}),
    apply:data=>{
      goal.value=data.goalHours;
      for(const el of fields){
        const value=data[el.name];
        if(el.type==='checkbox'){
          if(typeof value!=='boolean')throw Error('Invalid checkbox');
          el.checked=value;
        }else{
          if(typeof value!=='string')throw Error('Invalid draft field');
          el.value=value;
          if(el.value!==value)throw Error('Invalid draft value');
        }
      }
      clearProjection();syncOpeningBasis();checkOpening();hints(form);
      payrollBox.open=payrollToggle.checked&&!payrollToggle.disabled;
    }
  });
  hints(form);
  form.addEventListener('input',saveDraft);
  form.addEventListener('change',saveDraft);
  id('pto-example').addEventListener('click',()=>{
    if(inputState()!==untouched&&!window.confirm('Replace your entered PTO values with a fictional example?'))return;
    countAction('example');

    goal.value='';payrollToggle.checked=false;payrollBox.open=false;
    for(const [k,v] of Object.entries(example))form.elements[k].value=v;
    syncOpeningBasis();untouched=inputState();hints(form);calc();saveDraft();
  });
}
function startDurationConverter(){
  const input=id('duration-value'),answer=id('duration-answer');
  function convert(){
    const raw=input.value.trim().replace('：',':');
    const parts=/^(\d{1,4}):([0-5]\d)$/.exec(raw);
    const minutes=parts?Number(parts[1])*60+Number(parts[2]):/^\d{1,6}$/.test(raw)?Number(raw):NaN;
    if(!Number.isInteger(minutes)||minutes>=600000){
      answer.textContent=raw?'Use H:MM up to 9999:59 or enter 0–599999 whole minutes.':'';
      if(raw)input.setAttribute('aria-invalid','true');
      else input.removeAttribute('aria-invalid');
      return;
    }
    input.removeAttribute('aria-invalid');
    const line=(label,total,change)=>'<div><span>'+label+'</span><strong>'+hhmm(total)+
      ' / '+decimalHours(total)+' h</strong><small>'+change+'</small></div>';
    answer.innerHTML=line('Entered',minutes,minutes+' min')+[5,6,15].map(interval=>{
      const {rounded,delta}=suggestRounding(minutes,interval);
      return line(interval+' min',rounded,delta===0?'No change':(delta>0?'+':'')+delta+' min');
    }).join('');
  }
  input.addEventListener('input',convert);
  convert();
  id('duration-inputs').hidden=false;
}
mountFormats();mountScenario();
setupCounts();
if(document.body.dataset.app==='templates'){
  function revealExample(){
    const target=document.getElementById(location.hash.slice(1));
    if(target?.matches('.sheet-preview'))target.open=true;
  }
  revealExample();
  window.addEventListener('hashchange',revealExample);
}
const page=document.body.dataset.app;
if(page==='overtime'){
  const reveal=()=>{
    if(location.hash!=='#custom-overtime')return;
    const panel=id('custom-overtime');
    panel.open=true;
    panel.querySelector('select').focus({preventScroll:true});
    panel.scrollIntoView({block:'start'});
  };
  window.addEventListener('hashchange',reveal);
  document.querySelectorAll('a[href="#custom-overtime"]').forEach(link=>link.addEventListener('click',()=>{
    if(location.hash===link.hash)reveal();
  }));
  reveal();
}
if(page==='card'){
  const ready=startWorkbench(false);
  startDurationConverter();
  const shortcuts=id('tool-shortcuts');
  function revealTool(){
    const fragment=location.hash;
    if(!['#clock-out','#duration-converter','#minute-chart','#week-plan','#batch-time'].includes(fragment))return;
    const target=id(fragment.slice(1));
    const panel=target.closest('details');
    panel.open=true;
    const focusTarget=target===panel?panel.querySelector('summary'):target;
    focusTarget.focus({preventScroll:true});
    target.scrollIntoView({block:'start'});
  }
  // Wait for the card above the tools to finish loading before positioning.
  // WebKit can move focus to the fragment after the module finishes.
  const loaded=document.readyState==='complete'?Promise.resolve():
    new Promise(resolve=>window.addEventListener('load',resolve,{once:true}));
  // Native fragment focus can land on the summary while the details are
  // still closed. Only real user interaction should cancel initial navigation.
  const initialHash=location.hash;
  // Expose the requested tool even before storage and the first frame are ready.
  if(initialHash)revealTool();
  let interacted=false;
  const onInteraction=()=>{interacted=true;};
  for(const event of ['pointerdown','keydown'])window.addEventListener(event,onInteraction,true);
  Promise.all([ready,loaded]).then(()=>{
    const position=()=>{
      if(!interacted && initialHash && location.hash===initialHash)revealTool();
    };
    position();
    // WebKit may reset focus to the document after its native fragment scroll.
    // Don't depend on animation frames in a background tab.
    setTimeout(()=>{
      const active=document.activeElement;
      if(active===document.body || active?.id===initialHash.slice(1))position();
      for(const event of ['pointerdown','keydown'])window.removeEventListener(event,onInteraction,true);
    },250);
  });
  window.addEventListener('hashchange',revealTool);
  shortcuts.addEventListener('click',event=>{
    const link=event.target.closest('a');
    if(!link||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    // Following the same fragment twice does not trigger hashchange.
    if(link.hash===location.hash){event.preventDefault();revealTool();}
  });
}
else if(page==='biweek')startWorkbench(true);
else if(page==='overtime')startOvertime();
else if(page==='pto')startPto();
else if(page==='saved')startSaved();

const town=document.getElementById('morning')?.shadowRoot;
if(town){
 const paths={timecard:'/',biweekly:'/biweekly-time-card-calculator/',overtime:'/overtime-calculator/',pto:'/pto-accrual-calculator/',templates:'/timesheet-templates/',history:'/my-timesheets/'};
 for(const btn of town.querySelectorAll('[data-tab]'))btn.onclick=()=>location.href=paths[btn.dataset.tab];
 if(!town.querySelector('#bench')){
   const home=town.querySelector('[data-export]');
   home.textContent='Open time card';home.onclick=()=>location.href='/';
 }
}

if(town){
  const theme=id('appearance'),slot=document.createElement('slot');
  slot.name='theme';theme.slot='theme';
  town.querySelector('.brandnav').insertBefore(slot,town.querySelector('.brandnav [data-export]'));
  town.host.append(theme);
  const sync=()=>town.host.toggleAttribute('data-night',document.documentElement.dataset.theme==='dark');
  sync();
  new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  const tabs=Array.from(town.querySelectorAll('[data-tab]'));
  tabs.forEach((tab,index)=>tab.onkeydown=e=>{
    const next={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:tabs.length-1}[e.key];
    if(typeof next==='number'){e.preventDefault();tabs[(next+tabs.length)%tabs.length].focus();}
  });
}
