import {decimalInput} from './extras.mjs?v=minute2';
import {clock,clockLabel,rateCents,dayNumber,hhmm,decimalHours} from './time.mjs';

function duration(text){
  const value=String(text).trim(),parts=/^(\d{1,3}):([0-5]\d)$/.exec(value);
  const minutes=parts?Number(parts[1])*60+Number(parts[2]):/^\d{1,5}$/.test(value)?Number(value):NaN;
  if(!Number.isInteger(minutes)||minutes>10080)throw Error('Use H:MM or whole minutes, up to 168:00.');
  return minutes;
}
export function weeklyPlan({worked,target,start,meal,rate,goal,premium,available},format=x=>x){
  const done=duration(worked),wanted=duration(target),reference=clock(start);
  if(!/^\d{1,4}$/.test(meal)||+meal>1440)throw Error('Enter 0–1440 minutes of upcoming breaks.');
  const left=available?duration(available):10080-done;
  if(left+done>10080)throw Error('Worked time plus time left in the week cannot exceed 168 hours.');
  const when=remaining=>{
    if(remaining<=0)return 'already reached';
    if(remaining+Number(meal)>left)return hhmm(remaining)+" needed · not enough time left in this workweek including breaks";
    const end=reference+remaining+Number(meal);
    return hhmm(remaining)+' left'+(remaining+Number(meal)>1440?' across shifts':' · '+format(clockLabel(end))+(end>=1440?' next day':''));
  };
  const out=['Weekly target · '+when(wanted-done),'40-hour mark · '+(done>2400?hhmm(done-2400)+' over':when(2400-done))];
  if(goal||rate){
    const cents=rateCents(rate);
    let amount;
    try{amount=rateCents(goal);}catch{throw Error('Enter a weekly gross target up to $99,999.99 with at most two decimal places.');}
    if(!cents||!amount)throw Error('Enter both a positive hourly rate and a weekly gross target, or clear both.');
    // Solve in 120ths of a cent, rounding up only the final required minute.
    // Match the time card’s half-up rounding to the nearest cent.
    const units=amount*120-60,base=2*cents;
    const needed=premium&&units>2400*base?2400+Math.ceil((units-2400*base)/(3*cents)):Math.ceil(units/base);
    out.push('Gross target · '+(needed>10080?'unreachable in 168 hours':hhmm(needed)+' total · '+when(needed-done)));
  }
  return out;
}
export function convertBatch(text,decimal=false){
  const lines=text.trim().split(/\r?\n/);
  if(lines.length>500)throw Error('Use up to 500 durations.');
  let total=0;
  const rows=lines.map((line,i)=>{
    let mins;
    try{
      if(decimal){
        const value=line.trim();
        if(!/^\d{1,3}(?:\.\d{1,4})?$/.test(value)||Number(value)>168)throw Error('Enter 0–168 decimal hours with up to four decimal places.');
        mins=decimalInput(value,10080);
      }else mins=duration(line);
    }catch(e){throw Error('Line '+(i+1)+'. '+e.message);}
    total+=mins;
    return [i+1,hhmm(mins),decimalHours(mins)];
  });
  return [['Line','Hours:minutes','Decimal hours'],...rows,['Total',hhmm(total),decimalHours(total)]];
}

// A transfer file is a projection, not a report or archive. Keep only typed fields.
export const sampleShift={in:'09:00',out:'17:00',meal:'30',mealStart:'12:00',rate:''};
export function sampleCsv(date){
  return [['date',...Object.keys(sampleShift),'timeMode','example'],[date,...Object.values(sampleShift),'wall','studio']];
}
export function shiftTransfer(card,result,example=false){
  if(!result?.valid||!result.lines.length)throw Error('Complete the shifts before exporting.');
  if(card.timeMode==='elapsed')throw Error('Elapsed time requires time zone details. Use a JSON backup.');
  if(example&&result.lines.length===1&&card.rows[result.lines[0].index].sampleDate)
    return sampleCsv(card.rows[result.lines[0].index].date);
  const rows=[['date','in','out','meal','mealStart','timeMode']];
  for(const line of result.lines){
    const r=card.rows[line.index];
    if(line.leave||r.breakRanges||r.in===r.out||Number(r.paidBreak)>0)
      throw Error('Paid leave, paid rests, multiple breaks and 24-hour shifts need a JSON backup.');
    rows.push([r.date,r.in,r.out,String(line.meal),r.mealStart||'','wall']);
  }
  return rows;
}

// Intentionally limited to single-line, typed shift columns. Never evaluate formulas.
export function readShifts(text,mode='wall'){
  if(mode!=='wall')throw Error('Shift CSV requires wall clock time. Switch to wall clock or restore an elapsed-time JSON backup.');
  if(typeof text!=='string'||text.length>65536)throw Error('Use a CSV up to 64 KB.');
  const lines=text.trimEnd().split(/\r\n|\n|\r/);
  const cells=line=>line.split(',').map(s=>s.trim().replace(/^"([^"]*)"$/,'$1').trim());
  const header=cells(lines.shift()).map(s=>s.toLowerCase());
  const required=['date','in','out'],allowed=[...required,'meal','mealstart','rate','timemode','example'];
  if(!required.every(k=>header.includes(k))||header.some(k=>!allowed.includes(k))||new Set(header).size!==header.length)
    throw Error('Use date,in,out with optional meal,mealStart,rate,timeMode,example columns. Download the example to check the format.');
  if(!lines.length||lines.length>100)throw Error('Use 1–100 data rows.');
  return lines.map((line,index)=>{
    try{
      const values=cells(line);
      if(values.length!==header.length)throw Error('Column count does not match the header.');
      const r=Object.fromEntries(header.map((key,i)=>[key,values[i]]));
      if(header.includes('timemode')&&r.timemode!=='wall')throw Error('Only wall clock CSV is supported. Use JSON for elapsed time.');
      if(r.example&&r.example!=='studio')throw Error('Remove the example column for your own shifts.');
      dayNumber(r.date);clock(r.in);clock(r.out);
      if(r.mealstart)clock(r.mealstart);
      if(r.meal&&!/^\d{1,4}$/.test(r.meal))throw Error('Use whole unpaid minutes.');
      rateCents(r.rate);
      return {...(r.example==='studio'&&lines.length===1?{sampleDate:r.date}:{}),date:r.date,in:r.in,out:r.out,meal:r.meal||'',mealStart:r.mealstart||'',rate:r.rate||''};
    }catch(e){throw Error('CSV line '+(index+2)+'. '+e.message);}
  });
}
