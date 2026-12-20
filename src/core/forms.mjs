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
  return {valid:!errors.length,errors,lines,minutes:errors.length?null:worked,cents:errors.length?null:Number((scaled+300n)/600n)};
}

const daysPeriod={weekly:7,biweekly:14}, count={weekly:52,biweekly:26,semimonthly:24,monthly:12};
const yearDay = y=>dayNumber(String(y)+'-01-01');
const lastOfMonth=(year,month)=>Math.trunc(Date.UTC(year,month,0)/86400000);
export function ptoProjection(input) {
  const hire=dayNumber(input.hireDate),asOf=dayNumber(input.balanceDate),project=dayNumber(input.projectDate);
  if(asOf<hire)throw new RangeError('Balance date cannot be before hire.');
  if(project<asOf||project-asOf>366*10)throw new RangeError('Projection must be on or after the balance date and within ten years.');
  const frequency=input.frequency;
  if(!Object.hasOwn(count,frequency))throw new RangeError('Choose a supported pay frequency.');
  const annual=asHundred(input.annual,'Annual allowance'), start=asHundred(input.balance,'Current balance'), used=asHundred(input.used||'0','Additional PTO used');
  const useDay=input.usedDate===''||input.usedDate==null?null:dayNumber(input.usedDate);
  if(useDay!=null){
    if(useDay<asOf)throw new RangeError('This use date is before the opening balance. Earlier use should already be included in that balance.');
    if(useDay===asOf)throw new RangeError('The opening balance is for the end of that date. Include that day’s use in the opening balance and project additional use from the next day.');
    if(useDay>project)throw new RangeError('PTO use cannot be after the projection date.');
    if(!used)throw new RangeError('Enter the hours used on the selected PTO use date.');
  }
  const max=input.max===''||input.max==null?null:asHundred(input.max,'Maximum balance');
  const carry=input.carry===''||input.carry==null?null:asHundred(input.carry,'Annual carryover');
  if(max!=null && start>max)throw new RangeError('Current balance exceeds the maximum balance. Check the policy input rather than dropping existing hours.');
  const maxScaled=max==null?Infinity:max*count[frequency],carryScaled=carry==null?Infinity:carry*count[frequency];
  const periods=daysPeriod[frequency];
  const first=periods?dayNumber(input.nextPayDate):null;
  if(first!=null&&(first<=asOf||first-asOf>periods))throw new RangeError('Enter the first pay date after your balance date (within one pay period).');
  let bal=start*count[frequency], earned=0, lostCarry=0, discarded=0, credits=0;
  const calendarYears=[];
  let yearLedger={year:+isoDay(asOf).slice(0,4),scheduled:0,credited:0,carryLost:0};
  const round=x=>Math.round(x/count[frequency]);
  let datedUse=null;
  for(let day=asOf+1;day<=project;day++){
    const iso=isoDay(day),y=+iso.slice(0,4),m=+iso.slice(5,7),d=+iso.slice(8);
    if(day===yearDay(y)){
      const lost=Math.max(0,bal-carryScaled); bal-=lost; lostCarry+=lost;
      calendarYears.push(yearLedger); yearLedger={year:y,scheduled:0,credited:0,carryLost:lost};
    }
    const payday=periods?(day>=first&&(day-first)%periods===0):day===lastOfMonth(y,m)||(frequency==='semimonthly'&&d===15);
    if(payday&&day>=hire){
      const scheduled=Math.min(annual,annual*count[frequency]-yearLedger.scheduled);
      if(scheduled>0){
        const credit=Math.min(scheduled,Math.max(0,maxScaled-bal));
        yearLedger.scheduled+=scheduled; yearLedger.credited+=credit;
        bal+=credit;earned+=credit;discarded+=scheduled-credit;credits++;
      }
    }
    // Each date applies any carryover cutoff, then any new credit and cap,
    // then any PTO used on that date.
    if(day===useDay){
      const before=bal;
      bal-=used*count[frequency];
      datedUse={date:iso,used,before:round(before),after:round(bal),belowZero:bal<0};
    }
  }
  calendarYears.push(yearLedger);
  const result=useDay===null?bal-used*count[frequency]:bal;
  return {hundredths:round(result),accrued:round(earned),carryLost:round(lostCarry),capLost:round(discarded),credits,shortfall:result<0,
    datedUse,undatedUsed:useDay===null?used:0,
    calendarYears:calendarYears.map(y=>({...y,credited:round(y.credited),scheduled:round(y.scheduled),carryLost:round(y.carryLost)}))};
}
