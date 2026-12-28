import {dayNumber,hhmm,money} from './core/time.mjs';

export function parseStub(text,amount=false){
  const raw=text.trim();
  if(!raw)return null;
  if(!amount&&/^\d{1,5}:[0-5]\d$/.test(raw)){
    const [h,m]=raw.split(':');return (+h*60)+Number(m);
  }
  if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(raw))throw Error(amount?'Use dollars and cents, for example 950.00.':'Use H:MM or decimal hours, for example 7:30 or 7.50.');
  const [whole,part='']=raw.split('.');
  const n=Number(whole)*100+Number(part.padEnd(2,'0'));
  if(amount)return n;
  if(n*60%100)throw Error('Use H:MM for hours that are not whole minutes.');
  return n*60/100;
}
const labels=['Regular','Overtime','Double time','Gross before deductions'];
export function mountComparison(anchor){
  const panel=document.createElement('details');
  panel.className='insight stub-check';panel.hidden=true;
  panel.innerHTML='<summary>Compare with a pay stub</summary><p>Enter matching pay lines for this period. Use hours like 7:30 or 7.50. Leave unknown values blank. Differences are the stub minus the estimate. Check dates, rates, breaks and any additional pay separately.</p><div class="stub-line"><span>Item</span><span>Estimate</span><span>Pay stub</span><span>Difference</span></div>'+
    labels.map((label,i)=>'<div class="stub-line"><label for="stub-'+i+'">'+label+'</label><strong></strong><input id="stub-'+i+'" aria-label="'+label+' on pay stub" type="text" autocomplete="off" placeholder="'+(i===3?'USD':'H:MM')+'"><output aria-live="polite"></output></div>').join('')+
    '<p class="hint">For review only. Stub values stay on this screen and are cleared when the estimate changes. They are never saved or exported.</p><button type="button" class="secondary">Clear comparison</button>';
  anchor.after(panel);
  const fields=[...panel.querySelectorAll('input')];
  let values=[];
  function show(input,i){
    const row=input.parentElement,out=row.querySelector('output'),format=i===3?money:hhmm;
    input.removeAttribute('aria-invalid');
    try{
      const actual=parseStub(input.value,i===3);
      const delta=actual-values[i];
      out.textContent=actual===null?'—':delta===0?'Match':(delta>0?'+':'−')+format(Math.abs(delta));
    }catch(e){input.setAttribute('aria-invalid','true');out.textContent=e.message;}
  }
  fields.forEach((el,i)=>el.oninput=()=>show(el,i));
  const clear=()=>fields.forEach((el,i)=>{el.value='';show(el,i);});
  panel.querySelector('button').onclick=clear;
  return amounts=>{
    if(JSON.stringify(values)!==JSON.stringify(amounts||[]))clear();
    values=amounts||[];
    panel.hidden=!amounts;
    fields.forEach((el,i)=>{
      const row=el.parentElement;
      row.hidden=values[i]==null;
      row.querySelector('strong').textContent=row.hidden?'':(i===3?money:hhmm)(values[i]);
      show(el,i);
    });
  };
}

export function overtimeState(card,result){
  if(card.mode==='daily')return null;
  const over=result.valid&&result.weeks.some(w=>w.worked>2400);
  return {enabled:card.federalOvertime,warning:over&&!card.federalOvertime};
}
export function mountReview(){
  const strip=document.getElementById('totals').closest('.review-strip');
  const box=document.createElement('div');
  box.className='ot-state';
  box.innerHTML='<span role="status"></span><button type="button" class="secondary"></button>';
  strip.before(box);
  const button=box.querySelector('button');
  button.onclick=()=>document.getElementById('federal').click();
  const compare=mountComparison(strip);
  return (card,result)=>{
    const state=overtimeState(card,result);
    box.hidden=!state;
    if(state){
      box.classList.toggle('threshold',state.warning);
      box.firstChild.textContent=state.enabled?'Weekly overtime estimate on · after 40 worked hours per fixed week':
        state.warning?'Over 40 hours in a workweek. This estimate excludes the overtime premium.':'Weekly overtime estimate off · no overtime premium included';
      button.textContent=state.enabled?'Turn off estimate':'Include overtime';
      button.setAttribute('aria-pressed',String(state.enabled));
    }
    const canCompare=result.valid&&result.lines.length&&!card.hideRate&&!result.partialWorkweeks?.length&&!result.leaveReviews?.length;
    const ot=state?.enabled&&canCompare?result.weeks.reduce((n,w)=>n+w.overtime,0):0;
    compare(canCompare?[result.totalMinutes-ot,state?.enabled?ot:null,null,result.grossCents]:null);
  };
}

export function ptoTrend(data,input){
  const rows=data.ledger,start=dayNumber(input.balanceDate),end=dayNumber(input.projectDate);
  const opening=rows[0]?.opening??data.hundredths;
  const balances=[opening,...rows.map(r=>r.closing)];
  const low=Math.min(0,...balances),high=Math.max(0,...balances);
  const y=n=>120-(n-low)/Math.max(1,high-low)*108;
  const x=date=>8+584*(dayNumber(date)-start+1)/(end-start+2);
  const path='M8 '+y(opening)+rows.map(r=>' H'+x(r.date)+' V'+y(r.closing)).join('')+' H592';
  const expiry=rows.filter(r=>r.expired>0);
  const hours=n=>(n/100).toFixed(2)+' h';
  const summary='Opening '+hours(opening)+' · Projected '+hours(data.hundredths)+' · Expires at carryover '+hours(data.carryLost);
  return '<h3>Projected PTO balance</h3><p>'+summary+'</p><div class="trend-scale">'+hours(high)+'</div>'+
    '<svg viewBox="0 0 600 132" role="img" aria-label="'+summary+'"><path stroke="currentColor" opacity=".45" stroke-dasharray="5 5" d="M8 '+y(0)+' H592"/>'+
    '<path stroke="currentColor" stroke-width="3" fill="none" d="'+path+'"/>'+
    expiry.map(r=>'<circle cx="'+x(r.date)+'" cy="'+y(r.closing)+'" r="5"><title>'+r.date+' · '+hours(r.expired)+' expired</title></circle>').join('')+
    '</svg><div class="trend-scale">'+hours(low)+'</div><div class="trend-dates"><span>'+input.balanceDate+'</span><span>'+input.projectDate+'</span></div>'+
    (expiry.length?'<p>Marked dates show carryover losses. The line includes same-day credits and leave.</p><ul>'+expiry.map(r=>'<li>'+r.date+' · '+hours(r.expired)+' expires</li>').join('')+'</ul>':'<p>No carryover loss in this period.</p>')+
    '<small>Credits missed at the balance cap: '+hours(data.capLost)+'. These are separate from expiring hours.</small>';
}
