import {workedInWeek,elapsedBreakMinutes,clock,addDays,rateCents} from './time.mjs';

export function durationMinutes(value,unit,max=10080){
  const s=value.trim(),pair=/^(\d{1,3}):([0-5]\d)$/.exec(s);
  let n;
  if(pair)n=+pair[1]*60+Number(pair[2]);
  else if(unit==='minutes'&&/^\d+$/.test(s))n=Number(s);
  else if(unit==='hours'&&/^\d+$/.test(s))n=Number(s)*60;
  else if(unit==='decimal'&&/^\d{1,3}(\.\d{1,4})?$/.test(s))n=Math.round(Number(s)*10000)*60/10000;
  if(!Number.isInteger(n)||n>max)throw Error('Check units or use H:MM. Enter whole minutes up to '+max/60+' hours.');
  return n;
}

// Distribute whole cents by largest remainder. Equal fractions retain input order.
function distribute(rows,target,numerator,denominator,key){
  let left=target;
  const ordered=rows.map(row=>{
    const n=numerator(row);
    row[key]=Math.floor(n/denominator);
    left-=row[key];
    return {row,remainder:n%denominator};
  }).sort((a,b)=>b.remainder-a.remainder);
  for(let i=0;i<left;i++)ordered[i].row[key]++;
}
export function projects(card,result){
  if(!card.showProject||!result.valid)return [];
  const all=new Map();
  for(const week of result.weeks){
    if(!week.worked)continue;
    const groups=new Map();
    for(const line of result.lines){
      if(line.leave)continue;
      const minutes=workedInWeek(line,week.starts);
      if(!minutes)continue;
      const name=(card.rows[line.index].project||'').trim()||'Unassigned';
      const row=groups.get(name)||{name,minutes:0,units:0};
      row.minutes+=minutes;
      if(!card.hideRate)row.units+=minutes*(line.rate??0);
      groups.set(name,row);
    }
    const rows=[...groups.values()];
    const priced=!card.hideRate&&week.straightCents!=null;
    if(priced){
      distribute(rows,week.straightCents,r=>r.units,60,'baseCents');
      distribute(rows,week.premiumCents,r=>week.premiumCents*r.minutes,week.worked,'premiumCents');
    }
    for(const part of rows){
      const row=all.get(part.name)||{name:part.name,minutes:0,baseCents:0,premiumCents:0};
      row.minutes+=part.minutes;
      if(!priced||row.baseCents===null)row.baseCents=row.premiumCents=null;
      else{row.baseCents+=part.baseCents;row.premiumCents+=part.premiumCents;}
      all.set(row.name,row);
    }
  }
  return [...all.values()].sort((a,b)=>b.minutes-a.minutes);
}

export function splitBreaks(card,index,pairs){
  const r=card.rows[index];
  if(!r||r.kind!=='work'||!pairs.length)throw Error('Choose a worked shift and enter a break.');
  if(card.timeMode==='elapsed'){
    if(pairs.length>100)throw Error('Use at most 100 breaks.');
    const row={...r,mealStart:'',mealFold:'',breakRanges:pairs.map(pair=>pair.join('-')).join(',')};
    const total=elapsedBreakMinutes(row,card.zone);
    return {rows:[{...row,meal:String(total)}],total};
  }
  if(+r.paidBreak)throw Error('Allocate paid rest minutes to individual shifts after splitting. Clear them here first.');
  const start=clock(r.in),offset=t=>clock(t)+(clock(t)<start?1440:0);
  const end=r.in===r.out&&r.overnight?start+1440:offset(r.out);
  let cursor=start,inTime=r.in,total=0;
  const rows=[];
  function segment(out){
    rows.push({...r,date:cursor>=1440?addDays(r.date,1):r.date,in:inTime,out,overnight:false,
      meal:'',mealStart:'',startFold:'',endFold:'',mealFold:''});
  }
  for(const [a,b] of pairs){
    const from=offset(a),to=offset(b);
    if(from<=cursor||to<=from||to>=end)throw Error('Enter breaks in order, strictly inside the shift, with work between breaks.');
    segment(a);total+=to-from;cursor=to;inTime=b;
  }
  segment(r.out);
  // Keep a single dated shift when a continuation would fall outside this card.
  const days={daily:1,weekly:7,biweekly:14}[card.mode];
  if(r.breakRanges||rows.at(-1).date>addDays(card.start,days-1)){
    if(pairs.length>100)throw Error('Use at most 100 breaks.');
    return {total,rows:[{...r,meal:String(total),mealStart:'',mealFold:'',breakRanges:pairs.map(p=>p.join('-')).join(',')}]};
  }
  if(card.rows.length+pairs.length>100)throw Error('This would exceed 100 shifts.');
  return {rows,total};
}

// Displayed hundredths of an hour can be fractional minutes. Bound before rounding.
export function decimalInput(value,max){
  const text=value.trim();
  if(text.includes(':'))return durationMinutes(text,'hours',max);
  if(!/^\d{1,3}(?:\.\d{1,4})?$/.test(text)||Number(text)>max/60)
    throw Error('Use decimal hours or H:MM up to '+max/60+' hours.');
  const units=Math.round(Number(text)*10000);
  if(units>0 && units*60<5000)throw Error('Enter at least half a minute or zero.');
  return Math.round(units*60/10000);
}
export function simulate(hours,threshold,multiplier,rate,limit){
  const minutes=decimalInput(hours,limit);
  const cap=decimalInput(threshold,limit);
  if(!/^\d{1,2}(\.\d{1,2})?$/.test(multiplier)||+multiplier<1||+multiplier>10)
    throw Error('Use a multiplier from 1 to 10 with at most two decimal places.');
  const ot=Math.max(0,minutes-cap),regular=minutes-ot;
  const cents=rate===''?null:rateCents(rate);
  return {regular,ot,gross:cents===null?null:Math.round(cents*(100*regular+Math.round(+multiplier*100)*ot)/6000)};
}
