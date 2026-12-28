import {addDays,dayNumber,isoDay,rateCents} from './time.mjs';

const int = (v,name,max) => {
  if(!/^\d{1,9}$/.test(String(v??'')) || +v>max) throw new RangeError(name+' must be 0–'+max+'.');
  return +v;
};
const asHundred = (v,name)=> {
  try { const n=rateCents(v); if(n===null) throw 0; return n; } catch {throw new RangeError(name+' needs 0–99,999.99 hours, at most two decimals.');}
};
export function overtimeWorksheet(rows) {
  if(!Array.isArray(rows)||rows.length>100) throw new RangeError('Use at most 100 rows.');
  let scaled=0n,worked=0;
  const lines=[],errors=[];
  for(let i=0;i<rows.length;i++){
    const row=rows[i];
    if(row && [row.date,row.hours,row.minutes,row.rate,row.description].every(x=>x===null||x===undefined||x===''))continue;
    try {
      dayNumber(row.date);
      const mins=int(row.hours||0,'Hours',24)*60+int(row.minutes||0,'Minutes',59);
      if(!mins||mins>1440)throw new RangeError('Enter 1–1,440 minutes for this row.');
      const rate=rateCents(row.rate);
      if(rate===null)throw new RangeError('Enter an hourly rate for this row.');
      if(![10,15,20].includes(+row.multiplier))throw new RangeError('Choose 1×, 1.5× or 2×.');
      const part=BigInt(mins)*BigInt(rate)*BigInt(+row.multiplier);
      const cents=Number((part+300n)/600n);
      scaled+=part; worked+=mins; lines.push({index:i,mins,cents});
    }catch(e){errors.push({index:i,message:e.message});}
  }
  const days=new Map(),warnings=[];
  for(const line of lines){
    const date=rows[line.index].date;
    if(!days.has(date))days.set(date,[]);
    days.get(date).push(line);
  }
  for(const [date,entries] of days){
    const minutes=entries.reduce((sum,line)=>sum+line.mins,0);
    if(minutes>1440){
      for(const {index} of entries)errors.push({index,message:date+' exceeds 24 hours across pay lines. Split overnight time by date and count each minute once.'});
      continue;
    }
    if(minutes>960)warnings.push(date+' exceeds 16 hours. Review lines '+entries.map(x=>x.index+1).join(', ')+'.');
    const seen=new Map();
    for(const {index,mins} of entries){
      const row=rows[index],key=JSON.stringify([mins,rateCents(row.rate),String(row.description??'').trim().toLowerCase()]);
      if(seen.has(key)){
        const other=seen.get(key);
        warnings.push('Lines '+(other+1)+' and '+(index+1)+(+rows[other].multiplier===+row.multiplier?' look identical.':' may count the same time at different rates.')+' Check that these are separate hours.');
      }else seen.set(key,index);
    }
  }
  return {warnings,valid:!errors.length,errors,lines,minutes:errors.length?null:worked,cents:errors.length?null:Number((scaled+300n)/600n)};
}

// The opening snapshot can already include a deficit; later debits still follow the selected policy.
export function ptoOpeningBalance(value,negativePolicy){
  const match=/^(-?)(\d{1,5}(?:\.\d{1,2})?)$/.exec(String(value??''));
  if(!match)throw new RangeError('Enter a current balance from '+(negativePolicy==='warn'?'−99,999.99':'0')+' to 99,999.99 hours, with at most two decimal places.');
  const magnitude=rateCents(match[2]);
  if(match[1]&&magnitude){
    if(negativePolicy!=='warn')throw new RangeError('Choose Show shortfall to start from a negative balance, or enter a nonnegative balance.');
    return -magnitude;
  }
  return magnitude;
}

const daysPeriod={weekly:7,biweekly:14}, count={weekly:52,biweekly:26,semimonthly:24,monthly:12,annual:1,hourly:10000};
const lastOfMonth=(year,month)=>Math.trunc(Date.UTC(year,month,0)/86400000);
export function parsePaydayAdjustments(raw){
  if(typeof raw!=='string'||raw.length>3200)throw new RangeError('Use no more than 100 short payday adjustment lines.');
  const result=[];
  raw.split(/\r?\n/).forEach((record,index)=>{
    const line=record.trim();
    if(!line)return;
    const pair=/^(\d{4}-\d{2}-\d{2})[ \t]+(\d{4}-\d{2}-\d{2})$/.exec(line);
    if(!pair)throw new RangeError('Payday adjustment line '+(index+1)+': enter the scheduled and actual dates separated by a space (YYYY-MM-DD).');
    if(result.length===100)throw new RangeError('Use at most 100 payday adjustments.');
    result.push({scheduledDate:pair[1],actualDate:pair[2]});
  });
  return result;
}

const hasExactKeys=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));

// A confirmed calendar changes individual dates, not the underlying pay slots.
// Keep it entirely separate from recurrence so legacy projections need no migration.
function confirmedPaydays(spec,{first,step,firstIncluded,project,asOf,yearStart}){
  if(!step||first==null)throw new RangeError('Dated pay adjustments require a weekly or biweekly projection with new dates.');
  if(!hasExactKeys(spec,['confirmedThrough','overrides'])||!Array.isArray(spec.overrides)||spec.overrides.length>100)
    throw new RangeError('Provide a confirmed payroll date and at most 100 dated pay adjustments.');
  const through=dayNumber(spec.confirmedThrough);
  if(through<project)throw new RangeError('Confirm the dated pay calendar through the projection date.');
  if(through-asOf>366*10)throw new RangeError('The confirmed pay calendar must be within ten years.');
  const planYear=day=>{
    const year=Number(isoDay(day).slice(0,4));return year-Number(day<yearStart(year));
  };
  const adjustments=new Map();
  for(const item of spec.overrides){
    if(!hasExactKeys(item,['scheduledDate','actualDate']))
      throw new RangeError('Each pay adjustment needs its scheduled date and actual date.');
    const slot=dayNumber(item.scheduledDate), pay=dayNumber(item.actualDate);
    if(slot<firstIncluded||slot>through||pay<firstIncluded||pay>through)
      throw new RangeError('Both pay dates must fall inside the confirmed projection window.');
    if(slot<first||(slot-first)%step!==0)
      throw new RangeError('An adjusted scheduled date must follow the regular payroll cadence.');
    if(adjustments.has(slot))throw new RangeError('A scheduled pay date can be adjusted only once.');
    if(pay===slot)throw new RangeError('Remove a pay adjustment that does not change its date.');
    // There is no separate employer rule for assigning a cross-year pay slot.
    if(planYear(slot)!==planYear(pay))throw new RangeError('A pay adjustment cannot move a credit across the plan-year boundary.');
    adjustments.set(slot,pay);
  }
  const byDate=new Map();
  let previous=-Infinity;
  for(let slot=first;slot<=through;slot+=step){
    const pay=adjustments.get(slot)??slot;
    if(pay<=previous)throw new RangeError('Actual pay dates cannot duplicate or reverse the regular payroll order.');
    byDate.set(pay,slot);previous=pay;
  }
  return byDate;
}

export function ptoProjection(input) {
  const hire=dayNumber(input.hireDate),asOf=dayNumber(input.balanceDate),project=dayNumber(input.projectDate);
  if(asOf<hire)throw new RangeError('Balance date cannot be before hire.');
  if(project<asOf||project-asOf>366*10)throw new RangeError('Projection must be on or after the balance date and within ten years.');
  const basis=input.openingBasis??'snapshot';
  if(!['snapshot','plan-year-opening'].includes(basis))throw new RangeError('Choose whether your opening balance is end of day or before plan-year events.');
  const planOpening=basis==='plan-year-opening', firstIncluded=asOf+(planOpening?0:1);
  const frequency=input.frequency;
  if(!Object.hasOwn(count,frequency))throw new RangeError('Choose a supported pay frequency.');
  const annual=frequency==='hourly'?asHundred(input.hourlyRate,'PTO per 100 hours'):input.accrualBasis==='period'&&frequency!=='annual'?asHundred(input.perPeriod,'PTO per pay period')*count[frequency]:asHundred(input.annual,'Annual allowance'), start=ptoOpeningBalance(input.balance,input.negative), used=asHundred(input.used||'0','Additional PTO used');
  const useDay=input.usedDate===''||input.usedDate==null?null:dayNumber(input.usedDate);
  if(useDay!=null){
    if(useDay<asOf)throw new RangeError('This use date is before the opening balance. Earlier use should already be included in that balance.');
    if(!planOpening&&useDay===asOf)throw new RangeError('The opening balance is for the end of that date. Include that day’s use in the opening balance and project additional use from the next day.');
    if(useDay>project)throw new RangeError('PTO use cannot be after the projection date.');
    if(!used)throw new RangeError('Enter the hours used on the selected PTO use date.');
  }
  if(!planOpening&&asOf===project&&used)
    throw new RangeError('The opening balance is for the end of that date. Set additional use to zero or project to a later date.');
  // Multiple dated debits are an alternative to the legacy single-use fields.
  // Sort through calendar iteration, not the order in which lines were entered.
  const leaveByDay=new Map(), datedUses=[];
  const leaveLog=input.leaveLog??'';
  if(typeof leaveLog!=='string'||leaveLog.length>3200)throw new RangeError('Use at most 100 short dated PTO use lines.');
  if(leaveLog.trim()){
    if(used||useDay!==null)throw new RangeError('Use either the single PTO amount and date or the dated PTO list, not both.');
    for(const [index,line] of leaveLog.split(/\r?\n/).entries()){
      if(!line.trim())continue;
      const match=/^(\d{4}-\d{2}-\d{2})[ \t]+(\d{1,5}(?:\.\d{1,2})?)$/.exec(line.trim());
      if(!match)throw new RangeError('PTO use line '+(index+1)+': enter a date and positive hours (YYYY-MM-DD 4.50).');
      let day;
      try{day=dayNumber(match[1]);}catch(error){throw new RangeError('PTO use line '+(index+1)+': '+error.message);}
      const amount=asHundred(match[2],'PTO use line '+(index+1)+' hours');
      if(day<firstIncluded||day>project)throw new RangeError('PTO use line '+(index+1)+': date must be inside the projection, excluding an end-of-day opening date.');
      if(!amount)throw new RangeError('PTO use line '+(index+1)+': enter positive hours.');
      if(leaveByDay.has(day))throw new RangeError('PTO use line '+(index+1)+': Combine PTO use on the same date into one entry.');
      if(leaveByDay.size===100)throw new RangeError('Use at most 100 dated PTO use entries.');
      leaveByDay.set(day,amount);
    }
  }
  const max=input.max===''||input.max==null?null:asHundred(input.max,'Maximum balance');
  const carry=input.carry===''||input.carry==null?null:asHundred(input.carry,'Annual carryover');
  if(max!=null && start>max)throw new RangeError('Current balance exceeds the maximum balance. Check the policy input rather than dropping existing hours.');
  const eligible=hire+int(input.waitDays||0,'Waiting days',3650);
  const reset=int(input.resetMonth||1,'Start month',12);
  if(!reset)throw new RangeError('Choose a start month from 1 to 12.');
  const yearStart=year=>Date.UTC(year,reset-1,1)/86400000;
  const openingYear=Number(isoDay(asOf).slice(0,4));
  if(planOpening&&asOf!==yearStart(openingYear))throw new RangeError('For a plan-year opening, enter the first day of the selected plan year.');
  const scale=count[frequency],ledger=[],worked=new Map();
  const dayHours=asHundred(input.dayHours||8,'Hours per day');
  if(!dayHours||dayHours>2400)throw new RangeError('Enter more than 0 and at most 24 hours per day.');
  if(frequency==='hourly'){
    const log=String(input.workLog||'').trim();
    // A same-day snapshot has no new work to include, but a plan-year opening
    // includes that first date. Validate any supplied log in either mode.
    const lines=(log!==''||project>=firstIncluded)?log.split(/\r?\n/):[];
    for(const line of lines){
      const [date,hours,extra]=line.trim().split(/\s+/);
      if(!date||!hours||extra)throw new RangeError('Use one date and actual hours per line, for example 2026-12-14 8.');
      const day=dayNumber(date),amount=asHundred(hours,'Hours worked');
      if(day<firstIncluded||day>project||worked.has(day)||amount>2400)throw new RangeError(planOpening?
        'Enter one unique work date on or after the plan-year opening through the projection date, with 0–24 hours worked.':
        'Enter one unique date after the opening date through the projection date, with 0–24 hours worked.');
      worked.set(day,amount);
    }
  }
  const maxScaled=max==null?Infinity:max*scale,carryScaled=carry==null?Infinity:carry*scale;
  const periods=daysPeriod[frequency];
  // A regular pay date may land on day one only in before-events mode.
  const first=periods&&project>=firstIncluded?dayNumber(input.nextPayDate):null;
  if(first!=null&&(first<firstIncluded||first-firstIncluded>=periods))throw new RangeError(planOpening?
    'Enter the first pay date on or after the plan-year opening (within one pay period).':
    'Enter the first pay date after your balance date (within one pay period).');
  const actualPaySlots=input.actualPaydays===undefined?null:
    confirmedPaydays(input.actualPaydays,{first,step:periods,firstIncluded,project,asOf,yearStart});
  let bal=start*count[frequency], earned=0, lostCarry=0, discarded=0, credits=0, scheduledCredits=0;
  const calendarYears=[];
  let yearLedger={year:openingYear-Number(asOf<yearStart(openingYear)),scheduled:0,credited:0,carryLost:0};
  const round=x=>Math.round(x/count[frequency]);
  const goal=input.goalHours?asHundred(input.goalHours,'Target hours'):null;
  if(goal===0)throw Error('Enter a positive PTO target.');
  let reached=goal!==null&&!planOpening&&bal>=goal*scale?isoDay(asOf):null;
  let datedUse=null;
  for(let day=firstIncluded;day<=project;day++){
    const iso=isoDay(day),y=+iso.slice(0,4),m=+iso.slice(5,7),d=+iso.slice(8);
    const opening=bal;
    let expired=0,added=0,skipped=0,event='';
    if(day===yearStart(y)){
      const lost=Math.max(0,bal-carryScaled); bal-=lost; lostCarry+=lost;expired=lost;event='Carryover';
      if(day!==asOf)calendarYears.push(yearLedger);
      yearLedger={year:y,scheduled:0,credited:0,carryLost:lost};
    }
    // Explicit zero dates are valid entries, but never earn or log a credit.
    const scheduledSlot=periods?(actualPaySlots?actualPaySlots.get(day):
      day>=first&&(day-first)%periods===0?day:undefined):undefined;
    const payday=frequency==='annual'?day===yearStart(y):frequency==='hourly'?(worked.get(day)??0)>0:
      periods?scheduledSlot!==undefined:day===lastOfMonth(y,m)||(frequency==='semimonthly'&&d===15);
    if(payday){
      let scheduled=frequency==='hourly'?annual*worked.get(day):annual;
      let label=frequency==='hourly'?'Hours worked':frequency==='annual'?'Annual grant':'Pay date';
      if(day<eligible){scheduled=0;label='Waiting period';}
      else if(periods){
        // Count earlier pay dates even when a projection starts mid-year.
        const origin=Math.max(yearStart(yearLedger.year),eligible);
        // A moved date changes eligibility, balance and use chronology, but
        // not the original slot's 27th/53rd status within this plan year.
        if(Math.floor((scheduledSlot-origin)/periods)>=scale){
          if(!['skip','credit'].includes(input.extraPay))throw new RangeError('Choose how to handle an extra pay date on '+iso+'.');
          if(input.extraPay==='skip'){scheduled=0;label='Extra date skipped';}
          else label='Extra credit';
        }
      }
      event+=(event?' + ':'')+label;
      added=Math.min(scheduled,Math.max(0,maxScaled-bal));
      skipped=scheduled-added;
      yearLedger.scheduled+=scheduled;yearLedger.credited+=added;
      bal+=added;earned+=added;discarded+=skipped;
      if(scheduled)scheduledCredits++;
      if(added>0)credits++;
    }
    // Each date applies any carryover cutoff, then any new credit and cap,
    // then any PTO used on that date.
    const debit=leaveByDay.get(day)??(day===(useDay??project)?used:0);
    if(debit){
      event+=(event?' + ':'')+'Leave';
      const before=bal;
      bal-=debit*scale;
      if(bal<0&&input.negative==='block')throw new RangeError('PTO use exceeds the available balance on '+iso+'.');
      const entry={date:iso,used:debit,before:round(before),after:round(bal),belowZero:bal<0};
      if(leaveByDay.has(day))datedUses.push(entry);
      else if(useDay!==null)datedUse=entry;
    }
    if(goal!==null&&!reached&&bal>=goal*scale)reached=iso;
    if(event||debit){
      // Show the deltas between rounded stages, so the visible ledger adds up.
      // Accrual and cap calculations above keep full precision.
      const before=round(opening), afterExpiry=round(opening-expired), closing=round(bal);
      ledger.push({date:iso,event,opening:before,expired:before-afterExpiry,
        added:closing+debit-afterExpiry,skipped:round(skipped),used:debit,closing,
        ...(scheduledSlot!==undefined&&scheduledSlot!==day?{scheduledPayDate:isoDay(scheduledSlot)}:{})});
    }
  }
  calendarYears.push(yearLedger);
  const result=bal;
  return {...(goal===null?{}:{goalDate:reached}),ledger,days:result/scale/dayHours,hundredths:round(result),accrued:round(earned),carryLost:round(lostCarry),capLost:round(discarded),credits,scheduledCredits,shortfall:result<0,
    datedUse,undatedUsed:useDay===null?used:0,
    ...(leaveByDay.size?{datedUses}:{}),
    calendarYears:calendarYears.map(y=>({...y,credited:round(y.credited),scheduled:round(y.scheduled),carryLost:round(y.carryLost)}))};
}
