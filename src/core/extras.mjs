import {clock,addDays,rateCents} from './time.mjs';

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

export function projects(card,result){
  const groups=new Map();
  if(!card.showProject||!result.valid)return [];
  for(const line of result.lines){
    if(line.leave||!line.worked)continue;
    const name=card.rows[line.index].project.trim()||'Unassigned';
    const row=groups.get(name)||{name,minutes:0,base:0};
    row.minutes+=line.worked;
    row.base=card.hideRate||line.rate==null||row.base===null?null:row.base+line.rate*line.worked;
    groups.set(name,row);
  }
  return [...groups.values()].sort((a,b)=>b.minutes-a.minutes);
}

export function splitBreaks(card,index,pairs){
  const r=card.rows[index];
  if(!r||r.kind!=='work'||!pairs.length)throw Error('Choose a worked shift and enter a break.');
  if(card.timeMode==='elapsed')throw Error('For elapsed time, enter separate shifts with DST choices.');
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

export function simulate(hours,threshold,multiplier,rate,limit){
  const minutes=durationMinutes(hours,'decimal',limit);
  const cap=durationMinutes(threshold,'decimal',limit);
  if(!/^\d{1,2}(\.\d{1,2})?$/.test(multiplier)||+multiplier<1||+multiplier>10)
    throw Error('Use a multiplier from 1 to 10 with at most two decimal places.');
  const ot=Math.max(0,minutes-cap),regular=minutes-ot;
  const cents=rate===''?null:rateCents(rate);
  return {regular,ot,gross:cents===null?null:Math.round(cents*(100*regular+Math.round(+multiplier*100)*ot)/6000)};
}
