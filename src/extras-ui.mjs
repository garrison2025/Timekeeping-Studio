import {decimalInput,durationMinutes,projects,splitBreaks,simulate} from './core/extras.mjs?v=minute2';
import {hhmm,money,decimalHours,calculateStoredTimecard} from './core/time.mjs';
import {workedMinutes} from './core/clock-input.mjs?v=hours1';
import {punch,dateLabel} from './display.mjs';
const id=x=>document.getElementById(x);
export function units(field,clock=false){
  const select=document.createElement('select');
  select.innerHTML='<option value="hours">Hours or H:MM</option><option value="minutes">Minutes</option><option value="decimal">Decimal hours</option>';
  if(clock)select.value='minutes';
  const hint=clock?id('clock-paid-hint'):document.createElement('small');
  hint.setAttribute('aria-live','polite');
  field.after(hint);
  const label=document.createElement('label');
  label.textContent='Unit for '+({worked:'worked time',target:'target',available:'time left',completed:'paid time'})[field.name];
  label.append(select);field.closest('label').after(label);
  const suffix=()=>clock&&/^\d{1,3}(?:\.\d{1,4})?\s?h$/i.test(field.value.trim());
  const hours=()=>field.value.trim().replace(/h$/i,'');
  const read=()=>suffix()?decimalInput(hours(),1440):clock&&select.value==='minutes'?workedMinutes(field.value):
    select.value==='decimal'?decimalInput(field.value,clock?1440:10080):durationMinutes(field.value,select.value,clock?1440:10080);
  const show=()=>{
    field.removeAttribute('aria-invalid');
    if(!field.required&&!field.value){hint.textContent='';return;}
    try{
      const n=read();
      hint.textContent=Math.floor(n/60)+' hr '+n%60+' min'+((suffix()||select.value==='decimal')&&field.value.includes('.')&&Math.abs(Number(hours())*60-n)>1e-8?' (rounded)':'')+(clock?' already worked':'');
    }catch(e){hint.textContent=clock&&!suffix()&&select.value==='minutes'?'Try 4:15, 4.25h or 255 minutes.':e.message;}
  };
  field.addEventListener('input',show);select.addEventListener('input',show);show();
  return {read,show};
}
export function review(card,result,ok){
  const box=id('submission'),summary=box.querySelector('summary');
  summary.textContent='Before you submit · '+(ok?'Export enabled':'Export unavailable');
  const list=box.querySelector('ul');
  list.replaceChildren();
  const add=s=>{const li=document.createElement('li');li.textContent=s;list.append(li);};
  if(!result?.valid){
    add(result?.message||'Check incomplete or conflicting entries.');
    for(const e of result?.errors||[])add('Shift '+(e.index+1)+' · '+e.message);
  }else{
    add(result.lines.length?result.lines.length+' complete entries. '+(id('long-shift-review')?'Review spans over 16 hours.':'No long shifts flagged.'):'Enter a shift to enable export.');
    if(id('workweek-coverage'))add('Partial workweek. Review coverage before sharing.');
    if(id('leave-reviewed')&&!id('leave-reviewed').checked)add('Check the paid leave warning above.');
    if(!card.hideRate&&result.grossCents===null)add('Missing rate. Gross pay unavailable.');
  }
  add(card.hideRate?'Pay hidden. Review free text for private details.':'Pay visible in reports.');
  add((card.employee.trim()?'Employee entered':'Employee blank')+' · '+(card.signature.trim()?'Supervisor signature entered':'Signature blank, sign after printing if needed'));
  const region=id('project-summary'),rows=projects(card,result);
  region.hidden=!rows.length;region.replaceChildren();
  if(!rows.length)return;
  const title=document.createElement('h3');title.textContent='Projects & clients';
  region.append(title);
  for(const r of rows){
    const line=document.createElement('div'),label=document.createElement('strong'),value=document.createElement('span');
    label.textContent=r.name;
    value.textContent=hhmm(r.minutes)+' / '+decimalHours(r.minutes)+' h · '+(100*r.minutes/result.totalMinutes).toFixed(1)+'%'+
      (card.hideRate?'':r.baseCents===null?' · Check missing weekly rates':' · '+money(r.baseCents)+' base + '+money(r.premiumCents)+' overtime = '+money(r.baseCents+r.premiumCents));
    line.append(label,value);region.append(line);
  }
  const note=document.createElement('small');
  note.textContent='Worked time only.';
  if(!card.hideRate){
    note.textContent+=card.federalOvertime&&card.mode!=='daily'?
      ' Each fixed week’s overtime premium is shared in proportion to project minutes worked that week. This is a cost allocation estimate.':
      ' No automatic overtime included.';
    if(result.partialWorkweeks?.length)note.textContent+=' Partial week. Only recorded shifts are included.';
    if(result.grossCents!=null){
      const leave=result.weeks.reduce((sum,w)=>sum+w.leaveCents,0);
      const delta=result.grossCents-leave-rows.reduce((sum,r)=>sum+r.baseCents+r.premiumCents,0);
      if(leave)note.textContent+=' Paid leave outside projects: '+money(leave)+'.';
      if(delta)note.textContent+=' Weekly rounding adjustment: '+money(delta)+'.';
    }
  }
  region.append(note);
}
export function breaks(card,index,apply){
  const d=document.createElement('dialog');
  d.setAttribute('aria-label','Multiple unpaid breaks');
  d.innerHTML='<h2>Unpaid breaks</h2><p>Enter breaks in order. This replaces the meal with gaps between shifts. If a segment falls beyond the last date, breaks stay on the original shift.</p><div></div><button type="button" class="secondary">Add break</button><p role="status"></p><footer class="actions"><button type="button" class="secondary">Cancel</button><button type="button">Apply split</button></footer>';
  document.body.append(d);
  const [more,cancel,save]=d.querySelectorAll('button'),box=d.querySelector('div'),status=d.querySelector('[role=status]');
  const row=card.rows[index],original=JSON.stringify(card.rows);
  const elapsed=card.timeMode==='elapsed';
  if(elapsed)d.querySelector('p').textContent='Elapsed time in '+card.zone+'. Choose First or Second for each repeated clock time. Leave other times on Auto. Breaks stay on this shift and replace the meal.';
  function preview(){
    save.disabled=true;
    try{
      if(JSON.stringify(card.rows)!==original)throw Error('Card changed. Reopen breaks.');
      const pairs=[...box.children].map(el=>[...el.querySelectorAll('input')].map(x=>x.value+(x.closest('label').nextElementSibling?.querySelector('select')?.value||'')));
      const {rows,total}=splitBreaks(card,index,pairs);
      const next=card.rows.slice();next.splice(index,1,...rows);
      const check=calculateStoredTimecard({...card,rows:next});
      if(!check.valid)throw Error('Shift '+(check.errors[0].index+1)+' after splitting · '+check.errors[0].message);
      save.textContent=rows.length===1?'Save breaks':'Apply split';
      status.textContent=total+' min unpaid · '+rows.map(r=>dateLabel(r.date)+' '+punch(r.in)+'–'+punch(r.out)).join(' / ');
      save.disabled=false;return next;
    }catch(e){status.textContent=e.message;}
  }
  function add(values){
    const group=document.createElement('div');group.className='actions';
    group.innerHTML='<label>Start<input type="time"></label><label>End<input type="time"></label><button type="button" class="secondary">Remove</button>';
    if(elapsed)for(const field of group.querySelectorAll('input')){
      const label=document.createElement('label');
      label.textContent=field.parentElement.textContent+' occurrence';
      label.insertAdjacentHTML('beforeend','<select><option value="">Auto</option><option value="a">First</option><option value="b">Second</option></select>');
      field.parentElement.after(label);
    }
    group.querySelector('button').onclick=()=>{group.remove();preview();};
    if(values)group.querySelectorAll('input').forEach((field,i)=>{
      field.value=values[i].slice(0,5);
      if(elapsed)group.querySelectorAll('select')[i].value=values[i].slice(5);
    });
    box.append(group);preview();
  }
  d.querySelector('h2').textContent+=' · '+punch(row.in)+'–'+punch(row.out);
  d.oninput=preview;more.onclick=()=>add();cancel.onclick=()=>d.close();
  save.onclick=()=>{const next=preview();if(next){d.close();apply(next);}};
  d.onclose=()=>d.remove();
  if(row.breakRanges)row.breakRanges.split(',').forEach(pair=>add(pair.split('-')));
  else{add();add();}
  d.showModal();
}
export function mountScenario(){
  const form=id('scenario');
  if(!form)return;
  const f=form.elements;
  function run(){
    try{
      const daily=f.scope.value==='day';
      const r=simulate(f.work.value,f.limit.value,f.factor.value,f.wage.disabled?'':f.wage.value,daily?1440:10080);
      const rounded=[f.work.value,f.limit.value].some(v=>v.includes('.')&&Math.abs(Number(v)*60-Math.round(Number(v)*60))>1e-8);
      form.querySelector('output').textContent=hhmm(r.regular)+' regular · '+hhmm(r.ot)+' overtime'+(r.gross===null?'':' · '+money(r.gross)+' simulated gross')+(rounded?' · Rounded to the nearest minute':'');
    }catch(e){form.querySelector('output').textContent=e.message;}
  }
  // Scope-specific hours live only while this page is open. The rate and
  // multiplier are shared, so hiding pay never leaves a second rate in memory.
  const periods={day:{work:'10',limit:'8'},week:{work:'45',limit:'40'}};
  let active=f.scope.value;
  form.onsubmit=e=>e.preventDefault();
  function update(){
    if(active!==f.scope.value){
      periods[active]={work:f.work.value,limit:f.limit.value};
      active=f.scope.value;
      f.limit.value=periods[active].limit;
      f.work.value=periods[active].work;
    }
    run();
  }
  form.oninput=update;
  f.scope.onchange=update;
  run();
}
