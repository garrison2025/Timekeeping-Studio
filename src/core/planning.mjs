import {clock,clockLabel,rateCents,dayNumber,hhmm,decimalHours} from './time.mjs';

function duration(text){
  const value=String(text).trim(),parts=/^(\d{1,3}):([0-5]\d)$/.exec(value);
  const minutes=parts?Number(parts[1])*60+Number(parts[2]):/^\d{1,5}$/.test(value)?Number(value):NaN;
  if(!Number.isInteger(minutes)||minutes>10080)throw Error('Use H:MM or whole minutes, up to 168:00.');
  return minutes;
}
export function weeklyPlan({worked,target,start,meal,rate,goal,premium}){
  const done=duration(worked),wanted=duration(target),reference=clock(start);
  if(!/^\d{1,4}$/.test(meal)||+meal>1440)throw Error('Enter 0–1440 minutes of upcoming breaks.');
  const when=remaining=>{
    if(remaining<=0)return 'already reached';
    const end=reference+remaining+Number(meal);
    return hhmm(remaining)+' left'+(remaining+Number(meal)>1440?' across shifts':' · '+clockLabel(end)+(end>=1440?' next day':''));
  };
  const out=['Weekly target · '+when(wanted-done),'40-hour mark · '+(done>2400?hhmm(done-2400)+' over':when(2400-done))];
  if(goal||rate){
    const cents=rateCents(rate),amount=rateCents(goal);
    if(!cents||!amount)throw Error('Enter both a positive hourly rate and a weekly gross target, or clear both.');
    // Solve in 120ths of a cent, rounding up only the final required minute.
    const units=amount*120,base=2*cents;
    const needed=premium&&units>2400*base?2400+Math.ceil((units-2400*base)/(3*cents)):Math.ceil(units/base);
    out.push('Gross target · '+(needed>10080?'unreachable in 168 hours':hhmm(needed)+' total · '+when(needed-done)));
  }
  return out;
}
export function convertBatch(text){
  const lines=text.trim().split(/\r?\n/);
  if(lines.length>500)throw Error('Use up to 500 durations.');
  let total=0;
  const rows=lines.map((line,i)=>{
    let mins;
    try{mins=duration(line);}catch(e){throw Error('Line '+(i+1)+'. '+e.message);}
    total+=mins;
    return [i+1,hhmm(mins),decimalHours(mins)];
  });
  return [['Line','Hours:minutes','Decimal hours'],...rows,['Total',hhmm(total),decimalHours(total)]];
}

// Intentionally limited to single-line, typed shift columns. Never evaluate formulas.
export function readShifts(text){
  if(typeof text!=='string'||text.length>65536)throw Error('Use a CSV up to 64 KB.');
  const lines=text.trim().split(/\r\n|\n|\r/);
  const cells=line=>line.split(',').map(s=>s.trim().replace(/^"([^"]*)"$/,'$1').trim());
  const header=cells(lines.shift()).map(s=>s.toLowerCase());
  const required=['date','in','out'],allowed=[...required,'meal','mealstart','rate'];
  if(!required.every(k=>header.includes(k))||header.some(k=>!allowed.includes(k))||new Set(header).size!==header.length)
    throw Error('Use date,in,out with optional meal,mealStart,rate columns. Download the example to check the format.');
  if(!lines.length||lines.length>100)throw Error('Use 1–100 data rows.');
  return lines.map((line,index)=>{
    try{
      const values=cells(line);
      if(values.length!==header.length)throw Error('Column count does not match the header.');
      const r=Object.fromEntries(header.map((key,i)=>[key,values[i]]));
      dayNumber(r.date);clock(r.in);clock(r.out);
      if(r.mealstart)clock(r.mealstart);
      if(r.meal&&!/^\d{1,4}$/.test(r.meal))throw Error('Use whole unpaid minutes.');
      rateCents(r.rate);
      return {date:r.date,in:r.in,out:r.out,meal:r.meal||'',mealStart:r.mealstart||'',rate:r.rate||''};
    }catch(e){throw Error('CSV line '+(index+2)+'. '+e.message);}
  });
}
