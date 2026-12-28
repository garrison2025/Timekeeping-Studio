/** Generic clock grammar, duration and display adapted from the owner’s
 * Calculadora-de-Horas-Trabalhadas src/utils/time.ts, blob 1627d8c…
 * Strict validation, timezone, wage and workweek logic are independent. */
export const DAY = 1440, WEEK = 10080;
const fail = message => { throw new RangeError(message); };
const integer = (value, label, max) => {
  if (!/^\d{1,9}$/.test(String(value ?? '')) || Number(value) > max) fail(label + ' must be 0–' + max + '.');
  return Number(value);
};
export function clock(value) {
  const match = /^(\d{2}):(\d{2})$/.exec(String(value ?? ''));
  if (!match || +match[1] > 23 || +match[2] > 59) fail('Use a real 24-hour time (00:00–23:59).');
  return +match[1] * 60 + +match[2];
}
export function dayNumber(value) {
  const v = String(value ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v < '1900-01-01' || v > '2099-12-31') fail('Use a valid date between 1900 and 2099.');
  const d = new Date(v + 'T00:00:00Z');
  if (!Number.isFinite(d.valueOf()) || d.toISOString().slice(0,10) !== v) fail('Enter a valid calendar date.');
  return Math.round(d.valueOf() / 86400000);
}
export const isoDay = d => new Date(d * 86400000).toISOString().slice(0,10);
export const addDays = (date, count) => isoDay(dayNumber(date) + count);
const mod = (n, b) => ((n % b) + b) % b;
const pad = n => String(n).padStart(2,'0');
export const hhmm = min => (min < 0 ? '−' : '') + Math.floor(Math.abs(min)/60) + ':' + pad(Math.abs(min)%60);
export const clockLabel = min => pad(Math.floor(mod(min,DAY)/60)) + ':' + pad(mod(min,60));
export const decimalHours = min => (min/60).toFixed(2);
export const money = cents => cents == null ? '—' : '$' + (cents/100).toFixed(2);
export function rateCents(value) {
  if (value == null || value === '') return null;
  const m = /^(\d{1,5})(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!m) fail('Enter an hourly rate with at most two decimal places ($0–$99,999.99).');
  return Number(m[1])*100 + Number((m[2] ?? '').padEnd(2,'0'));
}
// Named IANA links can contain digits even in a single segment (EST5EDT).
// Keep offset identifiers out; runtime Intl resolves names and aliases.
export const isNamedTimeZoneId=zone=>typeof zone==='string'&&/^[A-Za-z][A-Za-z0-9_+\-]*(?:\/[A-Za-z0-9_+\-]+)*$/.test(zone);
const rates = new Map();
function zoneFormat(zone) {
  if (!isNamedTimeZoneId(zone)) fail('Select a valid time zone.');
  if (!rates.has(zone)) rates.set(zone,new Intl.DateTimeFormat('en-US',{timeZone:zone,calendar:'gregory',numberingSystem:'latn',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}));
  return rates.get(zone);
}
function zonedCivil(epoch, zone) {
  const fields = Object.fromEntries(zoneFormat(zone).formatToParts(epoch*60000).map(x => [x.type,x.value]));
  return Math.trunc(Date.UTC(+fields.year,+fields.month-1,+fields.day,+fields.hour,+fields.minute)/60000);
}
function instantCandidates(civil,zone){
  const offsets = new Set([-2880,-1440,0,1440,2880].map(i=>zonedCivil(civil+i,zone)-(civil+i)));
  return [...offsets].map(offset=>civil-offset).filter(epoch=>zonedCivil(epoch,zone)===civil).sort((a,b)=>a-b);
}
// Report-only label for the occurrence the engine actually resolved.
export function elapsedClockOccurrence(epoch,zone){
  if(!Number.isSafeInteger(epoch))return null;
  const civil=zonedCivil(epoch,zone), candidates=instantCandidates(civil,zone);
  if(candidates.length!==2)return null;
  const index=candidates.indexOf(epoch);
  if(index<0)return null;
  const offset=civil-epoch;
  return {date:isoDay(Math.floor(civil/DAY)),label:(index===0?'first':'second')+' occurrence (UTC'+(offset<0?'-':'+')+clockLabel(Math.abs(offset))+')'};
}
// Report the exact placed unpaid interval used to allocate worked minutes.
// Unplaced meals have no invented start or end; elapsed times use the resolved instants.
export function placedMealLabel(line,mode,zone){
  if(line.breakRanges&&mode==='elapsed'){
    const label=t=>clockLabel(zonedCivil(t,zone))+(elapsedClockOccurrence(t,zone)?.label.startsWith('first')?' (first)':elapsedClockOccurrence(t,zone)?' (second)':'');
    return 'Unpaid breaks: '+line.breakRanges.map(([a,b])=>label(a)+'–'+label(b)).join(', ');
  }
  if(line.breakRanges)return 'Unpaid breaks: '+line.breakRanges.map(([a,b])=>clockLabel(a)+'–'+clockLabel(b)).join(', ');
  if(line.leave||!Number.isSafeInteger(line.mealStart)||!Number.isSafeInteger(line.mealEnd))return '';
  const format=minute=>{
    const civil=mode==='elapsed'?zonedCivil(minute,zone):minute;
    const occurrence=mode==='elapsed'?elapsedClockOccurrence(minute,zone):null;
    return isoDay(Math.floor(civil/DAY))+' '+clockLabel(civil)+(occurrence?' ('+occurrence.label+')':'');
  };
  return 'Unpaid meal: '+format(line.mealStart)+' to '+format(line.mealEnd);
}
const nonexistentClockMessage='This clock time does not exist in the selected time zone (daylight-saving change).';
class NonexistentMealStartError extends RangeError {}
function instant(civil, zone, fold, gapError, foldKey) {
  const candidates=instantCandidates(civil,zone);
  if (!candidates.length) throw gapError ? gapError() : new RangeError(nonexistentClockMessage);
  if (candidates.length > 1 && !explicitFold(fold)) failAt(foldKey,'This hour occurs twice. Choose the first or second occurrence for each affected time.');
  return fold === 'later' ? candidates.at(-1) : candidates[0];
}
const explicitFold=fold=>fold==='earlier'||fold==='later';
function punchDates(row,workDate,begin,stop,mode,zone){
  const startCivil=workDate*DAY+begin, sameDateEnd=workDate*DAY+stop;
  const nextDay=row.overnight===true;
  // A civil-clock reversal (or equal display times) can occur within one
  // dated repeated hour. Resolve that pair before inferring a new day.
  const repeatedPair=mode==='elapsed'&&!nextDay&&(stop<=begin||(explicitFold(row.startFold)&&explicitFold(row.endFold)))&&
    instantCandidates(startCivil,zone).length>1&&instantCandidates(sameDateEnd,zone).length>1;
  const isOvernight=nextDay||(!repeatedPair&&stop<begin);
  return {startCivil,endCivil:sameDateEnd+(isOvernight?DAY:0),repeatedPair,isOvernight};
}
// The earlier/later occurrences are properties of the dated source, not a
// reusable schedule rule. If the wall-clock order depends on this fold, a copy
// with the selectors removed could silently become overnight or invalid.
export function needsSameDayFoldToCopy(row,mode,zone){
  if(mode!=='elapsed'||row.overnight===true||!explicitFold(row.startFold)||!explicitFold(row.endFold))return false;
  const begin=clock(row.in),stop=clock(row.out);
  if(stop>begin)return false;
  const dates=punchDates(row,dayNumber(row.date),begin,stop,mode,zone);
  return dates.repeatedPair&&instant(dates.endCivil,zone,row.endFold)>instant(dates.startCivil,zone,row.startFold);
}
function mealCivilTime(workDate,minute,begin,isOvernight){
  return workDate*DAY+minute+(isOvernight&&minute<begin?DAY:0);
}
function checkFoldOrder(start,end,context=''){
  if(start>=end)fail(context+'The selected Out occurrence must be after In. Select the correct occurrences, or mark Overnight only if Out was on the next day.');
}
// Called only for a fresh editor save; keep backup, legacy read and draft recovery structural.
export function assertDatedElapsedPunchesExist(card){
  if(card.timeMode!=='elapsed')return;
  const entered=value=>{try{return clock(value);}catch{return null;}};
  for(const [index,row] of card.rows.entries()){
    if(row.kind==='leave')continue;
    const begin=entered(row.in),end=entered(row.out);
    const workDate=dayNumber(row.date);
    if(row.breakRanges&&begin!==null&&end!==null)elapsedBreakMinutes(row,card.zone);
    const ensure=(minute,label)=>{
      const candidates=instantCandidates(minute,card.zone);
      if(!candidates.length)
        fail('Shift '+(index+1)+': the '+label+' clock time does not exist in the selected time zone. Correct it before saving, or download an editable JSON copy.');
      return candidates;
    };
    const starts=begin!==null?ensure(workDate*DAY+begin,'In'):null;
    // With no valid start or a contradictory overnight option, the Out date
    // isn't known. Keep an ordinary incomplete draft rather than guessing it.
    if(begin!==null && end!==null && !(row.overnight && end>begin)){
      const dates=punchDates(row,workDate,begin,end,card.timeMode,card.zone);
      const ends=ensure(dates.endCivil,'Out');
      // Unselected occurrences are an incomplete draft; a fully selected
      // reverse pair is definitively invalid and must not overwrite a save.
      if(dates.repeatedPair&&explicitFold(row.startFold)&&explicitFold(row.endFold))
        checkFoldOrder(instant(dates.startCivil,card.zone,row.startFold),instant(dates.endCivil,card.zone,row.endFold),'Shift '+(index+1)+': ');
      // A placed meal uses the same dated shift as the calculation. Leave
      // missing or unresolved punches editable rather than guessing a date.
      const meal=entered(row.mealStart),duration=String(row.meal??'');
      if(meal!==null&&/^\d{1,9}$/.test(duration)&&+duration>0&&+duration<=DAY){
        const selected=(candidates,fold)=>candidates.length===1||explicitFold(fold)?candidates[fold==='later'?candidates.length-1:0]:null;
        const start=selected(starts,row.startFold),stop=selected(ends,row.endFold);
        if(start!==null&&stop!==null&&stop>start&&stop-start<=DAY+120)
          ensure(mealCivilTime(workDate,meal,begin,dates.isOvernight),'Meal start');
      }
    }
  }
}
function boundaryTime(base, mode, zone) { return mode === 'elapsed' ? instant(base,zone,'earlier') : base; }
export class NonexistentWeekAnchorError extends RangeError {
  constructor(){super('The fixed workweek start time does not exist on this date in the selected time zone. Choose a different time.');}
}
function fixedWeekAnchor(firstDate,weekAt,mode,zone){
  const civil=firstDate*DAY+clock(weekAt);
  return mode==='elapsed'?instant(civil,zone,'earlier',()=>new NonexistentWeekAnchorError()):civil;
}
// Fresh editor saves only; preserve structural handling of existing drafts and archives.
export function assertElapsedWeekAnchorExists(card){
  if(card.timeMode==='elapsed')fixedWeekAnchor(dayNumber(card.start),card.weekAt,card.timeMode,card.zone);
}

function overlap(a,b,c,d){return Math.max(0,Math.min(b,d)-Math.max(a,c));}
const roundRatio = (n,d) => Number((2n*n+d)/(2n*d)); // nonnegative, half up, exact BigInt ratio.
export function suggestRounding(minutes, interval) {
  if (![1,5,6,15].includes(+interval) || !Number.isInteger(minutes)) fail('Choose a supported comparison interval.');
  const size = Number(interval);
  const rounded = Math.sign(minutes)*Math.floor((Math.abs(minutes)*2+size)/(2*size))*size;
  return {rounded,delta:rounded-minutes};
}
// Optional display comparison only. It must not feed timecard(), payroll, or exports.
export function compareWallPunches(lines,interval,mode='wall') {
  const size=Number(interval);
  if(![1,5,6,15].includes(size))fail('Choose a supported comparison interval.');
  if(mode==='elapsed')return {kind:'elapsed'};
  if(mode!=='wall')fail('Choose clock or elapsed time.');
  const roundedPunch=minutes=>{
    const position=mod(minutes,size);
    return minutes-position+(2*position<size?0:size);
  };
  const rows=[];
  let exact=0,rounded=0;
  for(const line of lines){
    if(line.leave)continue;
    const {index,start,end,meal}=line;
    const roundedStart=roundedPunch(start),roundedEnd=roundedPunch(end);
    const rawNet=end-start-meal,roundNet=roundedEnd-roundedStart-meal;
    // Meal uses an exact duration, with an optional placement (not a separate end punch).
    // An incompatible rounded span has no meaningful extrapolated net value.
    if(roundNet<0)return {kind:'meal-span',index};
    rows.push({index,start,end,roundedStart,roundedEnd,delta:roundNet-rawNet});
    exact+=rawNet;rounded+=roundNet;
  }
  return rows.length?{kind:'comparison',exact,rounded,delta:rounded-exact,rows}:{kind:'empty'};
}
// Navigation hints are separate from the error's validation scope.
function failAt(focusKey,message){
  throw Object.assign(new RangeError(message),{focusKey});
}
function atInput(key,read){
  try{return read();}
  catch(error){if(error instanceof RangeError)error.focusKey??=key;throw error;}
}
export function workedInWeek(line,base){
  const span=overlap(line.start,line.end,base,base+WEEK);
  if(!span)return 0;
  const meal=line.breakRanges?breakOverlap(line,base,base+WEEK):line.mealStart==null?line.meal:overlap(line.mealStart,line.mealEnd,base,base+WEEK);
  return span-meal;
}
function breakOverlap(line,a,b){
  return line.breakRanges.reduce((n,[from,to])=>n+overlap(a,b,from,to),0);
}
// Resolve both endpoints before subtracting. A repeated hour can reverse
// the displayed clock order while elapsed time still increases.
function resolveBreaks(row,mode,zone,workDate,begin,isOvernight,start,end){
  let cursor=start,total=0;
  const ranges=row.breakRanges.split(',').map((pair,i)=>{
    const endpoint=(token,side)=>{
      const match=/^(\d\d:\d\d)([ab]?)$/.exec(token);
      if(!match)fail('Enter the start and end of break '+(i+1)+'.');
      const civil=mealCivilTime(workDate,clock(match[1]),begin,isOvernight);
      if(mode!=='elapsed'){
        if(match[2])fail('Remove repeated-hour choices before using wall time.');
        return civil;
      }
      // During fall-back a smaller clock can still be later on the same day.
      // Keep both occurrences for the chosen day so ambiguity stays explicit.
      const firstDay=workDate*DAY+clock(match[1]);
      const days=isOvernight?[firstDay,firstDay+DAY]:[firstDay];
      const inferred=instantCandidates(civil,zone);
      const choices=days.map(day=>day===civil?inferred:instantCandidates(day,zone))
        .filter(times=>times.some(t=>t>start&&t<end));
      const candidates=(match[2]&&choices.find(times=>times.length>1))||
        choices.find(times=>times===inferred)||
        choices[0]||inferred;
      const label='Break '+(i+1)+' '+side+' ('+match[1]+')';
      if(!candidates.length)fail(label+' does not exist in '+zone+'.');
      if(candidates.length>1&&!match[2])fail(label+' occurs twice. Choose First or Second.');
      if(candidates.length===1&&match[2])fail(label+' is not repeated. Choose Auto.');
      return match[2]==='b'?candidates.at(-1):candidates[0];
    };
    const [a,b,...rest]=pair.split('-'),from=endpoint(a,'start'),to=endpoint(b,'end');
    if(rest.length||from<=cursor||to<=from||to>=end)failAt('meal','Check break '+(i+1)+'. Keep breaks inside the shift and in order with work between them.');
    cursor=to;total+=to-from;
    return [from,to];
  });
  return {ranges,total};
}
export function elapsedBreakMinutes(row,zone){
  const base=normalization({...row,meal:'',mealStart:'',paidBreak:'',rate:'',breakRanges:''},{mode:'elapsed',zone});
  return resolveBreaks(row,'elapsed',zone,dayNumber(row.date),clock(row.in),base.isOvernight,base.start,base.end).total;
}
function normalization(row, config) {
  if(row.breakRanges&&(row.kind==='leave'||row.mealStart))
    failAt('meal','Use a worked shift with no separate meal start, or clear multiple breaks first.');
  const workDate = dayNumber(row.date);
  const leave = row.kind === 'leave';
  if (leave) {
    const leaveMinutes=atInput('leaveMinutes',()=>integer(row.leaveMinutes,'Paid non-worked minutes',DAY));
    if (!leaveMinutes) fail('Enter at least one minute for paid non-worked time.');
    let start=workDate*DAY;
    if(config.mode==='elapsed'){
      // This date-only credit has no clock punch. Group it at the first
      // instant of its date, but never move it to another date.
      if(!config.leaveStarts.has(workDate)){
        const epoch=previewCalendarBoundary(workDate,config.zone);
        config.leaveStarts.set(workDate,Math.floor(zonedCivil(epoch,config.zone)/DAY)===workDate?epoch:null);
      }
      start=config.leaveStarts.get(workDate);
      if(start===null)fail('This paid leave date does not exist in the selected time zone.');
    }
    return {index:row.index,leave:true,start,leaveMinutes,rate:atInput('rate',()=>rateCents(row.rate))};
  }
  if (!row.in || !row.out) fail('Enter both In and Out, or clear the shift completely.');
  const begin = clock(row.in), stop = clock(row.out);
  if (stop > begin && row.overnight) failAt('overnight','Overnight end must be no later than its start on the clock (maximum one day).');
  const {startCivil,endCivil,isOvernight,repeatedPair}=punchDates(row,workDate,begin,stop,config.mode,config.zone);
  if (begin === stop && !isOvernight && !repeatedPair) failAt('out','Equal times have no duration. Check Overnight only for a real 24-hour shift.');
  const conv = (v,key,gapError) => config.mode === "elapsed" ? instant(v,config.zone,row[key],gapError,key) : v;
  const start=atInput('in',()=>conv(startCivil,'startFold')), end=atInput('out',()=>conv(endCivil,'endFold'));
  if(repeatedPair)checkFoldOrder(start,end);
  if (start >= end || end-start>DAY+120) fail('Check the overnight or daylight-saving time selection.');
  const meal=atInput('meal',()=>integer(row.meal === '' || row.meal==null ? 0 : row.meal,'Unpaid meal minutes',DAY));
  const paidBreak=atInput('paidBreak',()=>integer(row.paidBreak === '' || row.paidBreak==null ? 0 : row.paidBreak,'Paid rest minutes',DAY));
  if (meal >= end-start || paidBreak > end-start-meal) failAt(meal>=end-start?'meal':'paidBreak','Unpaid meal and paid rest cannot exceed the shift; keep at least one worked minute.');
  let mealStart=null,mealEnd=null;
  if (row.mealStart && !meal) failAt('meal','Add unpaid meal minutes or clear its start time.');
  if (meal && row.mealStart) {
    const civil=mealCivilTime(workDate,clock(row.mealStart),begin,isOvernight);
    mealStart=conv(civil,'mealFold',()=>new NonexistentMealStartError(nonexistentClockMessage)); mealEnd=mealStart+meal;
    if (mealStart<start || mealEnd>end) failAt('mealStart','The unpaid meal must lie within this shift.');
  }
  let breakRanges;
  if(row.breakRanges){
    const {ranges,total}=resolveBreaks(row,config.mode,config.zone,workDate,begin,isOvernight,start,end);
    breakRanges=ranges;
    if(total!==meal)failAt('meal','Update the deduction using Multiple breaks.');
  }
  return {index:row.index,...(breakRanges?{breakRanges}:{}),start,end,meal,mealStart,mealEnd,paidBreak,rate:atInput('rate',()=>rateCents(row.rate)),isOvernight,worked:end-start-meal};
}
function calcWage(week, enabled) {
  const {worked,unrated,leaveUnrated,straightNumerator,leaveNumerator} = week;
  const overtime=enabled ? Math.max(0,worked-2400) : 0;
  const regular=worked && !unrated ? roundRatio(straightNumerator,BigInt(worked)) : null;
  const straightCents=unrated?null:roundRatio(straightNumerator,60n);
  const leaveCents=leaveUnrated?null:roundRatio(leaveNumerator,60n);
  const premiumCents=unrated?null:(!overtime?0:roundRatio(straightNumerator*BigInt(overtime), BigInt(worked)*120n));
  const gross=unrated||leaveUnrated?null:(!overtime?roundRatio(straightNumerator+leaveNumerator,60n):roundRatio((straightNumerator+leaveNumerator)*2n*BigInt(worked)+straightNumerator*BigInt(overtime),120n*BigInt(worked)));
  return {overtime,regular,straightCents,leaveCents,premiumCents,gross};
}
function isBlank(row) {
  return !row.breakRanges && row.kind !== 'leave' && ![row.in,row.out,row.mealStart,row.rate,row.project].some(Boolean) && ![row.meal,row.paidBreak].some(x=>Number(x)!==0 && x != null && x!=='');
}
// Qualification only: compare the existing anchored, fixed 168-hour groups with
// the selected card's first through last calendar dates. Never adjust amounts.
function partialWorkweekCoverage(weeks,firstDate,periodDays,mode,zone){
  if(periodDays==null||!weeks.length)return [];
  let from,to;
  try{
    from=boundaryTime(firstDate*DAY,mode,zone);
    to=boundaryTime((firstDate+periodDays)*DAY,mode,zone);
  }catch{
    // If the calendar limit itself cannot be converted, don't guess coverage.
    return weeks.map(({index,startDate,startClock})=>({index,startDate,startClock,unverified:true}));
  }
  return weeks.flatMap(({index,starts,startDate,startClock})=>{
    const beforeCard=starts<from,afterCard=starts+WEEK>to;
    return beforeCard||afterCard?[{index,startDate,startClock,beforeCard,afterCard}]:[];
  });
}
export class PolicyAnchorOccurrenceError extends RangeError {}
function reviewedPolicyAnchor(policy,mode,zone,periodDays){
  if(!policy||Array.isArray(policy)||typeof policy!=='object'||mode!=='elapsed'||policy.zone!==zone||periodDays===null)
    fail('An independent anchor requires an already-Elapsed source in the same IANA zone and a fixed recorded range.');
  const candidates=instantCandidates(dayNumber(policy.date)*DAY+clock(policy.time),zone);
  if(!candidates.length)throw new NonexistentWeekAnchorError();
  if(candidates.length>1&&!explicitFold(policy.occurrence))throw new PolicyAnchorOccurrenceError('Choose the first or second occurrence for the fixed workweek anchor.');
  if(candidates.length===1&&policy.occurrence!=null)throw new PolicyAnchorOccurrenceError('This fixed workweek anchor occurs only once; clear the occurrence choice.');
  return policy.occurrence==='later'?candidates.at(-1):candidates[0];
}
// Keep validation error records serializable as {index,message}; archive copy
// needs to distinguish confirmed overlap from an editable ambiguous hour.
const overlapIssues=new WeakSet(), unplacedCrossWeekMealIssues=new WeakSet();
export const isUnplacedCrossWeekMealError=issue=>unplacedCrossWeekMealIssues.has(issue);
export const isShiftOverlapError=issue=>overlapIssues.has(issue);
export function timecard(rows, {weekStart,weekAt='00:00', mode='wall', zone='America/New_York', federalOvertime=false,periodDays=null,policyAnchor=undefined,timeOnly=false}={}) {
  if (!Array.isArray(rows) || rows.length>100) fail('Use at most 100 shifts in one card.');
  if (!['wall','elapsed'].includes(mode)) fail('Choose clock or elapsed time.');
  const firstDate=dayNumber(weekStart);
  if(periodDays!==null&&![1,7,14].includes(periodDays))fail('Unsupported card length.');
  const anchor = policyAnchor===undefined?fixedWeekAnchor(firstDate,weekAt,mode,zone):reviewedPolicyAnchor(policyAnchor,mode,zone,periodDays);
  const cfg={mode,zone,leaveStarts:new Map()}, errors=[], lines=[];
  rows.forEach((source,index)=>{
    if (!source || typeof source !== 'object') {errors.push({index,message:'Invalid shift row.'});return;}
    // A time-only calculation does not validate or count a hidden pay field,
    // including a rate on an otherwise empty date. Leave source data intact.
    const row=timeOnly===true?{...source,rate:''}:source;
    if (isBlank(row)) return;
    try {
      const rowDate=atInput('date',()=>dayNumber(row.date));
      if(periodDays!==null&&(rowDate<firstDate||rowDate>=firstDate+periodDays))failAt('date','Shift start date must be inside this card’s pay period.');
      lines.push(normalization({...row,index},cfg));
    } catch(e) {
      errors.push({index,message:e.message,...(e.focusKey?{focusKey:e.focusKey}:{}),...(e instanceof NonexistentMealStartError?{field:'mealStart'}:{})});
    }
  });
  const list = lines.filter(x=>!x.leave).sort((a,b)=>a.start-b.start || a.end-b.end);
  let prior;
  for (const item of list){
    if (prior && prior.end>item.start) {
      const minutes=overlap(prior.start,prior.end,item.start,item.end);
      const unit=mode==='elapsed'?'elapsed time':'wall clock';
      const withShift=other=>'Overlaps shift '+(other.index+1)+' by '+minutes+' '+(minutes===1?'minute':'minutes')+' ('+unit+').';
      const overlapPair=[{index:prior.index,message:withShift(item)},{index:item.index,message:withShift(prior)}];
      overlapPair.forEach(issue=>overlapIssues.add(issue));
      errors.push(...overlapPair);
    }
    if (!prior || item.end>prior.end) prior=item;
  }
  // Date-only leave has no clock punches. Validate it independently of worked overlaps.
  const leaveDays=new Map(),leaveReviews=[];
  for(const line of lines.filter(x=>x.leave)){
    const date=rows[line.index].date;
    if(!leaveDays.has(date))leaveDays.set(date,[]);
    leaveDays.get(date).push(line);
  }
  for(const [date,entries] of leaveDays){
    const paid=entries.reduce((n,x)=>n+x.leaveMinutes,0);
    if(paid>DAY){
      for(const x of entries)errors.push({index:x.index,focusKey:'leaveMinutes',
        message:date+' has '+hhmm(paid)+' of paid leave. Reduce or remove entries to stay within 24 hours per date.'});
      continue;
    }
    const seen=new Map();
    for(const x of entries){
      const prior=seen.get(x.leaveMinutes);
      if(prior)leaveReviews.push(date+': shifts '+(prior.index+1)+' and '+(x.index+1)+' each include '+hhmm(x.leaveMinutes)+' of paid leave. Check for duplicate entries.');
      else seen.set(x.leaveMinutes,x);
    }
    const day=dayNumber(date);
    const boundary=d=>mode==='elapsed'?previewCalendarBoundary(d,zone):d*DAY;
    const from=boundary(day),to=boundary(day+1);
    let worked=0,uncertain=false;
    for(const x of list){
      const span=overlap(from,to,x.start,x.end);
      if(!span)continue;
      if(x.meal&&!x.breakRanges&&x.mealStart==null&&span<x.end-x.start)uncertain=true;
      worked+=span-(x.breakRanges?breakOverlap(x,from,to):x.mealStart==null?Math.min(span,x.meal):overlap(from,to,x.mealStart,x.mealEnd));
    }
    if(worked+paid>DAY)leaveReviews.push(date+': work and paid leave together reach at least '+hhmm(worked+paid)+'. Check the dates and amounts.');
    else if(uncertain&&list.reduce((n,x)=>n+overlap(from,to,x.start,x.end),0)+paid>DAY)
      leaveReviews.push(date+': a meal on an overnight shift has no start time. Check how the break affects work and leave on this date.');
  }
  const weekGroups=new Map();
  function group(index){
    if(!weekGroups.has(index)){
      const starts=anchor+index*WEEK;
      const wall=mode==='elapsed'?zonedCivil(starts,zone):starts;
      weekGroups.set(index,{index,starts,startDate:isoDay(Math.floor(wall/DAY)),startClock:clockLabel(wall),worked:0,leave:0,straightNumerator:0n,leaveNumerator:0n,unrated:false,leaveUnrated:false});
    }
    return weekGroups.get(index);
  }
  for(const line of lines){
    const w1=Math.floor((line.start-anchor)/WEEK);
    if(line.leave){
      const g=group(w1);g.leave+=line.leaveMinutes;
      if(line.rate==null)g.leaveUnrated=true;else g.leaveNumerator+=BigInt(line.leaveMinutes)*BigInt(line.rate);
      continue;
    }
    const w2=Math.floor((line.end-1-anchor)/WEEK);
    if(w1!==w2 && line.meal && !line.breakRanges && line.mealStart==null){
      const issue={index:line.index,message:'This shift crosses a workweek. Enter the unpaid meal start to split it accurately.'};
      unplacedCrossWeekMealIssues.add(issue);
      errors.push(issue);
      continue;
    }
    for(let w=w1;w<=w2;w++){
      const base=anchor+w*WEEK;
      const mins=workedInWeek(line,base);
      if(!mins)continue;
      const g=group(w);g.worked+=mins;
      if(line.rate==null)g.unrated=true;else g.straightNumerator+=BigInt(mins)*BigInt(line.rate);
    }
  }
  const weeks=[...weekGroups.values()].sort((a,b)=>a.index-b.index).map(({straightNumerator,leaveNumerator,...week})=>({...week,...calcWage({...week,straightNumerator,leaveNumerator},federalOvertime)}));
  if(errors.length) return {valid:false,errors,lines,weeks:[],totalMinutes:null,leaveMinutes:null,grossCents:null};
  const partialWorkweeks=federalOvertime?partialWorkweekCoverage(weeks,firstDate,periodDays,mode,zone):[];
  return {valid:true,errors,lines,weeks,...(leaveReviews.length?{leaveReviews}:{}),partialWorkweeks,totalMinutes:weeks.reduce((n,w)=>n+w.worked,0),leaveMinutes:weeks.reduce((n,w)=>n+w.leave,0),grossCents:weeks.some(w=>w.gross==null)?null:weeks.reduce((n,w)=>n+w.gross,0)};
}
export function clockOut({start,targetHours,targetMinutes,mealMinutes=0,completedMinutes=0}) {
  const target=integer(targetHours,'Target hours',24)*60+integer(targetMinutes,'Target minutes',59);
  const completed=integer(completedMinutes,'Paid minutes already worked',DAY);
  const meal=integer(mealMinutes,'Unpaid break minutes still ahead',DAY);
  if(target<1 || target>DAY) fail('The paid target must be 1–1,440 minutes.');
  const reference=clock(start);
  const remainingPaid=Math.max(0,target-completed);
  const targetMet=remainingPaid===0;
  const remainingMeal=targetMet?0:meal;
  if(remainingPaid+remainingMeal>DAY) fail('Remaining paid time plus upcoming unpaid breaks cannot exceed 24 hours.');
  const result=reference+remainingPaid+remainingMeal;
  return {time:clockLabel(result),nextDay:result>=DAY,minutes:result,mode:'wall',targetMet,remainingPaid,remainingMeal};
}

// Date-only preview boundaries start at the first real minute on or after
// local midnight. A clock explicitly entered as an anchor is still strict.
function previewCalendarBoundary(day,zone){
  const midnight=day*DAY;
  for(let minute=0;minute<=DAY;minute++){
    const epochs=instantCandidates(midnight+minute,zone);
    if(epochs.length)return epochs[0];
  }
  fail('Could not resolve a local start for this viewing date.');
}
// Preview-only display bounds; the calculator retains its recorded-period bounds.
export function previewDayWindow(firstDay,lastDay,zone){
  const from=previewCalendarBoundary(firstDay,zone),to=previewCalendarBoundary(lastDay+1,zone);
  if(to<=from)fail('Viewing days do not form a valid elapsed range in this time zone.');
  return {from,to};
}

// Keep editor indices intact. In elapsed mode the resolved start distinguishes
// two occurrences of the same local clock time during the fall transition.
export function reportLines(result){
  return result.lines.slice().sort((a,b)=>a.start-b.start||a.index-b.index);
}

const modeDays={daily:1,weekly:7,biweekly:14};
export function calculateStoredTimecard(card){
  const policy=card.workweek;
  const result=timecard(card.rows,{weekStart:card.start,weekAt:card.weekAt,mode:card.timeMode,zone:card.zone,
    federalOvertime:card.federalOvertime&&card.mode!=='daily',periodDays:modeDays[card.mode],timeOnly:card.hideRate,
    ...(policy?{policyAnchor:policy.anchor}:{})});
  if(!policy||!result.valid)return result;
  const a=policy.anchor,occ=a.occurrence==='earlier'?' · first occurrence':a.occurrence==='later'?' · second occurrence':'';
  return {...result,workweekReport:{anchor:a.date+' '+a.time+' · '+a.zone+occ,payday:policy.payday}};
}

// Keep unresolved workweek allocation out of the normal pay and export path.
export function confirmedWorkOnly(result){
  if(result.valid||!result.errors.length||!result.errors.every(isUnplacedCrossWeekMealError))return null;
  return result.lines.reduce((sum,line)=>sum+(line.leave?0:line.worked),0);
}

// Aggregate clock spans by local calendar date. Split overnight at local
// midnight, even when a daylight-saving change makes a day shorter or longer.
export function longSplitDays(card,result){
  if(!result.valid)return [];
  const days=new Map();
  for(const line of result.lines){
    if(line.leave)continue;
    const date=card.rows[line.index].date;
    const add=(key,minutes)=>{
      if(!minutes)return;
      const day=days.get(key)??{date:key,minutes:0,shifts:[]};
      day.minutes+=minutes;day.shifts.push(line.index+1);days.set(key,day);
    };
    if(!line.isOvernight){add(date,line.end-line.start);continue;}
    const tomorrow=dayNumber(date)+1;
    const boundary=card.timeMode==='elapsed'?previewCalendarBoundary(tomorrow,card.zone):tomorrow*DAY;
    const split=Math.min(line.end,Math.max(line.start,boundary));
    add(date,split-line.start);
    add(isoDay(tomorrow),line.end-split);
  }
  return [...days.values()].filter(day=>day.shifts.length>1&&day.minutes>16*60);
}
