import {dayNumber,hhmm,money,calculateStoredTimecard} from './time.mjs';

export function fastTime(raw){
  const value=raw.trim().toLowerCase().replace('：',':');
  if(!value)return '';
  const match=/^(\d{1,2})(?::?(\d\d))?\s*(am|pm)?$/.exec(value);
  if(!match)throw Error('Use 830, 17:30 or 5:30pm.');
  let h=+match[1],m=+(match[2]||0);
  if(m>59||h>23||match[3]&&(h<1||h>12))throw Error('Check the clock time.');
  if(match[3])h=h%12+(match[3]==='pm'?12:0);
  return hhmm(h*60+m).padStart(5,'0');
}
export function mealMinutes(s){
  if(!s.trim())return '';
  if(!/^\d{1,4}$/.test(s.trim())||Number(s)>1440)throw Error('Enter a break in whole minutes, 0–1440.');
  return String(Number(s));
}
export function pasteRows(text,rows,start){
  if(!text.trim()||text.length>65536)throw Error('Paste up to 64 KB from a spreadsheet.');
  const lines=text.replace(/\r/g,'').replace(/\n+$/,'').split('\n');
  if(lines.length>101||lines.some(line=>!line.trim()))throw Error('Use up to 100 shifts without blank lines.');
  const next=structuredClone(rows),used=new Set();
  if(/^(date\t)?in\tout(\t(meal|break))?$/i.test(lines[0].trim()))lines.shift();
  if(!lines.length)throw Error('Paste at least one shift.');
  for(const [n,line] of lines.entries()){
    try{
      const cells=line.split('\t').map(x=>x.trim());
      let i=start+n;
      if(/^\d{4}-\d\d-\d\d$/.test(cells[0])){
        const date=cells.shift(),matches=rows.flatMap((r,i)=>r.date===date?[i]:[]);
        if(matches.length!==1)throw Error('Use a unique date on this card.');
        i=matches[0];
      }
      const r=next[i];
      if(!r||r.kind!=='work'||used.has(i))throw Error('No unique worked shift at this position.');
      if(r.in||r.out||r.meal!==''||r.mealStart||r.overnight||r.paidBreak)throw Error('This shift already has entries.');
      if(cells.length<2||cells.length>3||!cells[0]||!cells[1])throw Error('Use In, Out and optional meal minutes separated by tabs.');
      r.in=fastTime(cells[0]);r.out=fastTime(cells[1]);r.meal=mealMinutes(cells[2]||'');used.add(i);
    }catch(e){throw Error('Paste row '+(n+1)+': '+e.message);}
  }
  return next;
}
export function applyMeal(card,selected,threshold,minutes){
  if(!Number.isInteger(threshold)||threshold<1||threshold>1440||!Number.isInteger(minutes)||minutes<1||minutes>=threshold)
    throw Error('Use a threshold of 1–1440 minutes and a shorter positive break.');
  const rows=structuredClone(card.rows),result=calculateStoredTimecard(card);
  if(!result.valid)throw Error('Correct shifts before applying a break rule.');
  let changed=0;
  for(const line of result.lines){
    const r=rows[line.index];
    if(selected.has(line.index)&&!line.leave&&line.end-line.start>=threshold&&r.meal===''&&!r.mealStart&&!r.mealFold){
      r.meal=String(minutes);changed++;
    }
  }
  if(!changed)throw Error('No eligible shifts. Existing breaks, including explicit zero, are kept.');
  return {rows,changed};
}
export const weekend=date=>[0,6].includes(new Date(dayNumber(date)*86400000).getUTCDay());
export function compareWeeks(card,result){
  if(!result.valid||!result.lines.length)return '';
  const groups=[0,1].map(()=>({worked:0,leave:0,days:new Set()}));
  for(const line of result.lines){
    const date=card.rows[line.index].date,g=groups[Number(dayNumber(date)-dayNumber(card.start)>=7)];
    g.worked+=line.worked||0;g.leave+=line.leaveMinutes||0;
    if(!line.leave)g.days.add(date);
  }
  const delta=(a,b,format)=>b===a?'—':(b>a?'+':'−')+format(Math.abs(b-a));
  const cell=(label,a,b,format)=>'<tr><th scope="row">'+label+'</th><td>'+format(a)+'</td><td>'+format(b)+'</td><td>'+delta(a,b,format)+'</td></tr>';
  const [a,b]=groups;
  const aligned=!card.workweek&&card.weekAt==="00:00"&&card.timeMode==="wall"&&!result.partialWorkweeks?.length&&result.weeks.every(w=>w.index===0||w.index===1)&&
    result.lines.every(l=>l.leave||Math.floor((l.start-result.weeks[0].starts)/10080)+result.weeks[0].index===Number(dayNumber(card.rows[l.index].date)-dayNumber(card.start)>=7)&&
    Math.floor((l.end-1-result.weeks[0].starts)/10080)===Math.floor((l.start-result.weeks[0].starts)/10080));
  const [x,y]=[0,1].map(i=>result.weeks.find(w=>w.index===i));
  const showPay=aligned&&!card.hideRate&&result.grossCents!=null&&x&&y;
  return '<h3>Week 2 vs. week 1</h3><table><thead><tr><th>By start date</th><th>Week 1</th><th>Week 2</th><th>Change</th></tr></thead><tbody>'+
    cell('Worked',a.worked,b.worked,hhmm)+cell('Days worked',a.days.size,b.days.size,String)+
    (a.leave||b.leave?cell('Paid leave',a.leave,b.leave,hhmm):'')+
    (aligned&&card.federalOvertime?cell('Overtime',x?.overtime||0,y?.overtime||0,hhmm):'')+
    (showPay?cell('Gross estimate',x.gross,y.gross,money):'')+
    '</tbody></table><small>Change compares the second seven days with the first. Overnight shifts stay on their start date. '+(!aligned?'Use the fixed workweek totals for pay and overtime.':'')+'</small>';
}
