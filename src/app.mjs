import {startWorkbench,startSaved} from './workbench.mjs';
import {addDays,hhmm,money} from './core/time.mjs';
import {overtimeWorksheet,ptoProjection} from './core/forms.mjs';
import {csvFromRows,saveDownload} from './core/export.mjs';
import {manualReport,overtimeXlsx,xlsxMime} from './core/xlsx.mjs';
const id=s=>document.getElementById(s);
const localToday=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
const e=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function startOvertime(){
  const rows=[];
  const container=id('ot-rows'), fileActions=['ot-print','ot-csv','ot-xlsx'];
  let work;
  const note=s=>id('ot-export-message').textContent=s;
  const blank=()=>({date:'',description:'',hours:'',minutes:'',rate:'',multiplier:'10'});
  const mark=(i,k)=>' data-i="'+i+'" data-k="'+k+'" aria-label="'+({date:'Date',description:'Description',hours:'Hours',minutes:'Minutes',rate:'Hourly rate',multiplier:'Pay type'}[k])+' for pay line '+(i+1)+'" aria-describedby="ot-err-'+i+'"';
  function render(){
    container.innerHTML=rows.map((r,i)=>{
      const field=(k,l,type,attrs='')=>'<label>'+l+' <input type="'+type+'"'+mark(i,k)+' value="'+e(r[k])+'" '+attrs+'></label>';
      return '<div class="overtime-row">'+field('date','Date','date')+field('description','Description','text','maxlength="150"')+field('hours','Hours','number','min="0" max="24"')+field('minutes','Minutes','number','min="0" max="59"')+field('rate','Hourly rate','text','inputmode="decimal" maxlength="10"')+
      '<label>Pay type <select'+mark(i,'multiplier')+'>'+[[10,'Regular · 1×'],[15,'Overtime · 1.5×'],[20,'Double time · 2×']].map(([v,l])=>'<option value="'+v+'"'+(String(v)===String(r.multiplier)?' selected':'')+'>'+l+'</option>').join('')+'</select></label><output id="pay-line-'+i+'">—</output><button class="secondary" type="button" data-remove="'+i+'" aria-label="Remove pay line '+(i+1)+'">Remove</button><span class="error-line shift-error" id="ot-err-'+i+'"></span></div>';
    }).join('');
    calc();
  }
  function calc(){
    work=overtimeWorksheet(rows);
    const byLine=new Map(work.lines.map(x=>[x.index,x]));
    fileActions.forEach(k=>id(k).disabled=!work.valid||work.lines.length===0);
    rows.forEach((_,i)=>{
      const error=work.errors.find(x=>x.index===i);
      id('ot-err-'+i).textContent=error?.message||'';
      id('pay-line-'+i).textContent=error?'Check inputs':byLine.has(i)?money(byLine.get(i).cents):'—';
      const row=id('ot-err-'+i).closest('.overtime-row');
      row.classList.toggle('invalid',!!error);for(const el of row.querySelectorAll('input,select')){if(error)el.setAttribute('aria-invalid','true');else el.removeAttribute('aria-invalid');}
    });
    id('ot-result').textContent=work.valid&&work.lines.length?'Estimated before deductions: '+money(work.cents)+' · '+hhmm(work.minutes)+' total time':(!work.valid?'Complete the flagged lines before totaling.':'');
  }
  function report(){return manualReport(rows,work,!id('ot-hide-pay').checked);}
  function output(r){
    const pay=Object.hasOwn(r,'gross');
    return {summary:['Total worked','',r.minutes,hhmm(r.minutes),(r.minutes/60).toFixed(2)],
      lines:r.lines.map(x=>[x.date,x.description,x.minutes,hhmm(x.minutes),(x.minutes/60).toFixed(2),...(pay?[money(x.rate),x.multiplier,money(x.cents)]:[])])};
  }
  function print(){
    const article=id('print-report');
    if(!work?.valid||!work.lines.length){article.textContent='Complete a valid line before printing this worksheet.';return;}
    const r=report(),display=output(r);
    const tr=(row,tag)=>'<tr>'+row.map(x=>'<'+tag+(tag==='th'?' scope="col"':'')+'>'+e(x)+'</'+tag+'>').join('')+'</tr>';
    article.innerHTML='<h1>'+r.title+'</h1><table><thead>'+tr(r.cols,'th')+'</thead><tbody>'+display.lines.map(row=>tr(row,'td')).join('')+'</tbody></table><section class="print-totals"><p>Total worked: '+hhmm(r.minutes)+' / '+(r.minutes/60).toFixed(2)+' h</p>'+(Object.hasOwn(r,'gross')?'<p>Estimated before deductions: '+money(r.gross)+'</p>':'')+'</section>';
  }
  window.addEventListener('beforeprint',print);
  function exporting(idName,fn){
    id(idName).addEventListener('click',()=>{try{fn();}catch(err){note('Export did not start: '+err.message);}});
  }
  exporting('ot-xlsx',()=>{const r=report();saveDownload(overtimeXlsx(r),Object.hasOwn(r,'gross')?'overtime-worksheet-filled.xlsx':'overtime-worksheet-filled-time-only.xlsx',xlsxMime);note('Excel download started. Review any pay details typed into descriptions before sharing.');});
  exporting('ot-csv',()=>{
    const r=report(),display=output(r), exportRows=[[r.title],r.cols,...display.lines,display.summary];
    if(Object.hasOwn(r,'gross'))exportRows.push(['Estimated before deductions',money(r.gross)]);
    saveDownload(csvFromRows(exportRows),'overtime-worksheet-filled.csv','text/csv;charset=utf-8');note('CSV download started.');
  });
  exporting('ot-print',()=>{print();window.print();note('Choose Save as PDF to keep a local copy.');});
  rows.push(blank(),blank(),blank());render();
  container.addEventListener('input',event=>{
    const el=event.target;if(el.dataset.k){rows[+el.dataset.i][el.dataset.k]=el.value;calc();}
  });
  container.addEventListener('click',event=>{
    const button=event.target.closest('button[data-remove]');
    if(!button)return;rows.splice(+button.dataset.remove,1);if(!rows.length)rows.push(blank());render();id('ot-add').focus();
  });
  id('ot-add').addEventListener('click',()=>{
    if(rows.length>=70){id('ot-result').textContent='At most 70 pay lines.';return;}
    rows.push(blank());render();container.querySelectorAll('.overtime-row')[rows.length-1]?.querySelector('input').focus();
  });
  id('ot-example').addEventListener('click',()=>{
    if(rows.some(r=>r.date||r.hours||r.rate)&&!window.confirm('Replace the entries on this worksheet with a fictional example?'))return;
    rows.splice(0,rows.length,...[[3,10],[2,15],[1,20]].map(([hours,multiplier])=>({date:'2026-12-19',description:'Fictional rate example',hours,minutes:'0',rate:'20',multiplier})));render();
  });
}
function startPto(){
  const form=id('ptoform'),out=id('pto-result');
  form.elements.balanceDate.value=localToday();
  form.elements.projectDate.value=addDays(localToday(),90);
  function freq(){const mode=id('frequency').value;const open=['weekly','biweekly'].includes(mode);id('next-pay').hidden=!open;form.elements.nextPayDate.required=open;}
  freq();id('frequency').addEventListener('change',freq);
  form.addEventListener('input',()=>{out.textContent='';});
  function calc(){
    try{const data=ptoProjection(Object.fromEntries(new FormData(form)));const hours=c=>(c/100).toFixed(2)+' h';
      out.textContent='Projected balance: '+hours(data.hundredths)+' · Estimated credits '+hours(data.accrued)+' in '+data.credits+' pay period(s) · Carryover removed '+hours(data.carryLost)+' · Not accrued at max cap '+hours(data.capLost)+(data.shortfall?' · Your planned leave exceeds the modeled balance.':'');}
    catch(error){out.textContent=error.message;}
  }
  form.addEventListener('submit',event=>{event.preventDefault();calc();});
  id('pto-example').addEventListener('click',()=>{
    const example={hireDate:'2026-01-01',balanceDate:'2026-12-31',projectDate:'2027-01-31',annual:'120',balance:'25',used:'4',max:'30',carry:'8',frequency:'monthly'};
    for(const [k,v] of Object.entries(example))form.elements[k].value=v;
    freq();calc();
  });
}
const page=document.body.dataset.app;
if(page==='card')startWorkbench(false);
else if(page==='biweek')startWorkbench(true);
else if(page==='overtime')startOvertime();
else if(page==='pto')startPto();
else if(page==='saved')startSaved();
