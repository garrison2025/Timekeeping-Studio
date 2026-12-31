import {count,countReport} from './activity.mjs?v=3';
import {units} from './extras-ui.mjs?v=scope4';
import {punch,dateLabel} from './display.mjs';
import {weeklyPlan,convertBatch,readShifts,shiftTransfer} from './core/planning.mjs?v=transfer2';
import {calculateStoredTimecard,hhmm,addDays} from './core/time.mjs';
import {saveDownload,csvFromRows} from './core/export.mjs';
const $=key=>document.getElementById(key);
function table(target,rows){
  const grid=document.createElement('table');
  for(const [i,row] of rows.entries()){
    const tr=grid.insertRow();
    for(const value of row){
      const cell=document.createElement(i?'td':'th');
      if(!i)cell.scope='col';
      cell.textContent=value;tr.append(cell);
    }
  }
  target.replaceChildren(grid);
}
const download=(rows,name)=>saveDownload(csvFromRows(rows),name,'text/csv;charset=utf-8');
function mountGoals(read){
  const form=$('goal-form'),output=$('plan-status');
  if(!form)return ()=>{};
  let copied=false;
  const names=['worked','target','available'];
  const controls=names.map(name=>units(form.elements[name]));
  document.addEventListener('formatschange',()=>{if(output.textContent.startsWith('Weekly target'))calculate();});
  const calculate=()=>{
    try{
      const data=Object.fromEntries(new FormData(form));
      names.forEach((name,i)=>{if(data[name])data[name]=hhmm(controls[i].read());});
      output.textContent=weeklyPlan(data,punch).join('\n');}
    catch(e){output.textContent=e.message;}
  };
  form.oninput=e=>{if(e.target.name==='worked')copied=false;output.textContent='';};
  form.onsubmit=e=>{e.preventDefault();calculate();};
  $('use-week').onclick=()=>{
    const {card,result}=read();
    if(card.mode!=='weekly'||!result?.valid||!result.totalMinutes||result.weeks.filter(w=>w.worked).length!==1){
      output.textContent='Use a valid weekly card with worked time in one workweek, or enter the hours yourself.';return;
    }
    copied=true;
    form.elements.worked.value=hhmm(result.totalMinutes);controls[0].show();
    calculate();
    output.textContent+='\nCopied the current card hours once. Add any missing shifts and copy again after edits.';
  };
  let converted;
  const button=$('batch-download'),message=$('batch-message'),preview=$('batch-preview');
  $('batch-input').oninput=()=>{button.disabled=true;converted=null;preview.replaceChildren();message.textContent='';};
  $('batch-format').onchange=()=>{
    $('batch-input').placeholder=$('batch-format').value==='decimal'?'8.25':'8:15';
    $('batch-input').oninput();
  };
  $('batch-run').onclick=()=>{
    $('batch-input').oninput();
    try{
      converted=convertBatch($('batch-input').value,$('batch-format').value==='decimal');
      table(preview,converted);
      message.textContent='Total · '+converted.at(-1)[1]+' / '+converted.at(-1)[2]+' hours';
      button.disabled=false;
    }catch(e){message.textContent=e.message;}
  };
  button.onclick=()=>{try{download(converted,'decimal-hours.csv');count('csv');}catch{count('failed');message.textContent='Download failed. Try again.';}};
  return hide=>{
    const section=$('goal-pay');
    if(copied){
      copied=false;
      form.elements.worked.value='';controls[0].show();
      output.textContent='Card changed. Refresh with Use weekly card hours or enter worked time.';
    }
    if(hide!==section.disabled){
      section.disabled=section.hidden=hide;
      form.elements.goal.value=form.elements.rate.value='';
      if(!output.textContent.startsWith('Card changed.'))output.textContent='';
    }
  };
}
export function mountPlanning(read,blank,canUse,apply){
  const sync=mountGoals(read);
  const file=$('shift-file'),message=$('shift-message'),preview=$('shift-preview'),button=$('shift-apply');
  $('shift-reuse').onclick=()=>{
    clear();
    const {card,result,incomplete,isExample}=read();
    if(incomplete){message.textContent='Finish your entries first.';return;}
    let rows;
    try{rows=shiftTransfer(card,result);}catch(error){message.textContent=error.message;return;}
    try{
      download(rows,'import-shifts-'+card.start+'.csv');
      countReport('csv',isExample());
      message.textContent='Shift CSV requested. Import into a blank clock-time card for the same dates. Pay and personal details omitted.';
    }catch{countReport('failed',isExample());message.textContent='Could not download shifts. Try again.';}
  };
  let generation=0,pending;
  function clear(note=''){
    generation++;pending=null;button.disabled=true;preview.replaceChildren();message.textContent=note;
  }
  $('shift-sample').onclick=()=>{
    try{download([['date','in','out','meal','mealStart','rate'],[read().card.start,'09:00','17:00','30','12:00','']],'shift-example.csv');count('example');}
    catch{message.textContent='Could not download the example.';}
  };
  function check(card,rows){
    if(card.timeMode!=='wall')throw Error('Switch to wall clock time and select the CSV again.');
    if(!canUse())throw Error('Use a blank card. Existing shifts and unfinished edits will not be replaced.');
    if(card.hideRate&&rows.some(r=>r.rate))throw Error('Remove rates from the CSV or turn on Show pay before importing rates.');
    const result=calculateStoredTimecard({...card,rows});
    if(!result.valid){
      const issue=result.errors[0];
      throw Error('CSV line '+(issue.index+2)+'. '+issue.message.replace(/^Overlaps shift (\d+)/,(_,n)=>'Overlaps CSV line '+(+n+1)));
    }
    return result;
  }
  function draw(rows,card){
    const headers=['Date','In','Out','Meal','Meal start'];
    if(!card.hideRate)headers.push('Rate');
    table(preview,[headers,...rows.map(r=>[dateLabel(r.date),punch(r.in),punch(r.out),r.meal||'0',punch(r.mealStart)||'—',...(card.hideRate?[]:[r.rate||'—'])])]);
  }
  document.addEventListener('formatschange',()=>{if(pending)draw(pending,read().card);});
  file.onchange=async()=>{
    clear();
    const selected=file.files[0];file.value='';
    if(!selected)return;
    const active=generation;
    try{
      if(selected.size>65536)throw Error('Choose a CSV up to 64 KB.');
      const text=await selected.text();
      if(active!==generation)return;
      const {card}=read(),rows=readShifts(text,card.timeMode).map(r=>({...blank(r.date),...r}));
      const result=check(card,rows);
      draw(rows,card);
      message.textContent=rows.length+(rows.length===1?' shift · ':' shifts · ')+hhmm(result.totalMinutes)+' worked. Review before importing. The card will autosave locally.';
      pending=rows;button.disabled=false;
    }catch(e){clear(e.message);}
  };
  button.onclick=()=>{
    if(!pending)return;
    try{
      const {card}=read();check(card,pending);
      const rows=pending.slice();
      const first=Array.from({length:{daily:1,weekly:7,biweekly:14}[card.mode]},(_,i)=>{
        const date=addDays(card.start,i),index=rows.findIndex(r=>r.date===date);
        return index<0?blank(date):rows.splice(index,1)[0];
      });
      const next=first.length+rows.length<=100?[...first,...rows]:pending.slice();
      check(card,next);
      const n=pending.length;
      clear();apply(next);
      message.textContent='Imported '+n+(n===1?' shift':' shifts')+'. Check the totals and save status above.';
    }catch(e){clear(e.message);}
  };
  return hide=>{
    sync(hide);
    if(pending||!button.disabled)clear('Card changed. Select your CSV again.');
    else generation++;
  };
}
