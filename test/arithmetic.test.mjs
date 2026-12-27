import t from 'node:test';
import {longShiftReviewMinutes} from '../src/workbench.mjs';
import {biweeklyPreviewModel} from '../src/biweekly-preview.mjs';
import assert from 'node:assert/strict';
import {timecard, clock, dayNumber, addDays, clockOut, decimalHours, suggestRounding, compareWallPunches, clockLabel, NonexistentWeekAnchorError} from '../src/core/time.mjs';
import {overtimeWorksheet, parsePaydayAdjustments,ptoProjection,ptoOpeningBalance} from '../src/core/forms.mjs';
import {csvFromRows} from '../src/core/export.mjs';
const weekStart='2026-12-13';
const run=(rows,o={})=>timecard(rows,{weekStart,...o});
const shift=(date,from,to,rest={})=>({date,in:from,out:to,rate:'20',...rest});
t('9h lunch, paid breaks not deducted, displayed exact',()=>{
 const x=run([shift(weekStart,'08:00','17:00',{meal:'60',paidBreak:'15',rate:'20.01'})]);
 assert.equal(x.totalMinutes,480);assert.equal(x.grossCents,16008);
 assert.equal(decimalHours(495),'8.25');
});
t('time-only workbench ignores hidden rates on worked, empty and leave rows without changing the source',()=>{
 const rows=[
  shift(weekStart,'09:00','17:00',{meal:'30',rate:'bad-rate'}),
  {date:'2026-12-14',rate:'20.00'},
  {date:'2026-12-15',kind:'leave',leaveMinutes:'120',rate:'bad-rate'},
 ];
 const original=structuredClone(rows);
 const disabled=run(rows,{periodDays:7,federalOvertime:true});
 assert.equal(disabled.valid,false);
 assert.deepEqual(disabled.errors.map(x=>x.index),[0,1,2]);
 const time=run(rows,{periodDays:7,federalOvertime:true,timeOnly:true});
 assert.deepEqual([time.valid,time.totalMinutes,time.leaveMinutes,time.grossCents,time.weeks[0].overtime],[true,450,120,null,0]);
 assert.deepEqual(time.lines.map(x=>[x.index,x.rate]),[[0,null],[2,null]]);
 assert.deepEqual(rows,original);
 assert.equal(run(rows,{periodDays:7,timeOnly:false}).valid,false);
 assert.equal(run([{...rows[0],meal:'480'}],{timeOnly:true}).valid,false,'real invalid shift is still rejected');
 const paid=run([{...rows[0],rate:'20.00'}]);
 assert.deepEqual([paid.valid,paid.totalMinutes,paid.grossCents],[true,450,15000]);
});

t('detached Biweekly time-only preview uses the same filtering but still validates paid view',()=>{
 const controls={anchorDate:'2026-12-13',anchorTime:'00:00',from:'2026-12-13',through:'2026-12-26'};
 const source={mode:'biweekly',timeMode:'elapsed',start:weekStart,zone:'America/New_York',hideRate:true,
  rows:[shift(weekStart,'09:00','17:00',{meal:'30',rate:'bad-rate'}),{date:'2026-12-14',rate:'20'}]};
 const view=biweeklyPreviewModel(source,controls);
 assert.deepEqual(view.weeks.map(x=>[x.worked,Object.hasOwn(x,'gross')]),[[450,false]]);
 assert.throws(()=>biweeklyPreviewModel({...source,hideRate:false},controls),/cannot be used/);
 assert.equal(source.rows[0].rate,'bad-rate');
});

t('strict malformed dates and clocks, equal times require explicit choice, overnight 8.5',()=>{
 assert.throws(()=>clock('23:60'));assert.throws(()=>dayNumber('2026-02-29'));
 assert.equal(addDays('2028-02-28',1),'2028-02-29');
 assert.equal(run([shift(weekStart,'22:00','06:30')]).totalMinutes,510);
 assert.equal(run([shift(weekStart,'08:00','08:00')]).valid,false);
 assert.equal(run([shift(weekStart,'08:00','08:00',{overnight:true})]).totalMinutes,1440);
 assert.equal(run([shift(weekStart,'08:00','17:00',{meal:'540'})]).totalMinutes,null);
});
t('overnight overlapping next-day shift flagged on both, adjacent clean',()=>{
 const first=shift('2026-12-13','22:00','06:00');
 assert.deepEqual(run([first,shift('2026-12-14','04:00','08:00')]).errors.map(e=>e.index),[0,1]);
 assert.equal(run([first,shift('2026-12-14','06:00','08:00')]).totalMinutes,600);
});
t('T10 reports exact positive overlap and counterpart without changing invalid totals',()=>{
 const date='2026-12-14', first=shift(date,'09:00','12:00');
 const collision=run([first,shift(date,'11:55','14:00')],{weekStart:date,periodDays:7});
 assert.deepEqual([collision.valid,collision.totalMinutes,collision.grossCents],[false,null,null]);
 assert.deepEqual(collision.errors,[
  {index:0,message:'Overlaps shift 2 by 5 minutes (wall clock).'},
  {index:1,message:'Overlaps shift 1 by 5 minutes (wall clock).'}
 ]);
 const nested=run([first,shift(date,'11:55','11:58')],{weekStart:date,periodDays:7});
 assert.match(nested.errors[0].message,/by 3 minutes/);
 const one=run([first,shift(date,'11:59','14:00')],{weekStart:date,periodDays:7});
 assert.match(one.errors[0].message,/by 1 minute \(wall clock\)/);
 const contiguous=run([first,shift(date,'12:00','14:00')],{weekStart:date,periodDays:7});
 assert.deepEqual([contiguous.valid,contiguous.totalMinutes,contiguous.errors],[true,300,[]]);
});
t('overlap duration follows elapsed versus wall time across DST and does not invent an overlap from an invalid clock',()=>{
 const date='2026-03-08';
 const rows=[shift(date,'01:30','03:10'),shift(date,'01:55','03:30')];
 const elapsed={weekStart:date,periodDays:7,mode:'elapsed',zone:'America/New_York'};
 assert.match(run(rows,elapsed).errors[0].message,/by 15 minutes \(elapsed time\)/);
 assert.match(run(rows,{...elapsed,mode:'wall'}).errors[0].message,/by 75 minutes \(wall clock\)/);
 const impossible=run([rows[0],shift(date,'02:15','03:30')],elapsed);
 assert.ok(impossible.errors.some(e=>e.message.includes('does not exist')));
 assert.ok(impossible.errors.every(e=>!e.message.startsWith('Overlaps')));
 const fall='2026-11-01', earlier=shift(fall,'00:45','01:55',{endFold:'earlier'});
 const second=shift(fall,'01:50','02:10',{startFold:'earlier'});
 const repeated=run([earlier,second],{...elapsed,weekStart:fall});
 assert.match(repeated.errors[1].message,/by 5 minutes \(elapsed time\)/);
 const separate=run([earlier,{...second,startFold:'later'}],{...elapsed,weekStart:fall});
 assert.deepEqual([separate.valid,separate.totalMinutes,separate.errors],[true,90,[]]);
});
t('45+35 hours, independent federal overtime and paid leave not worked',()=>{
 const rows = Array.from({length:10},(_,i)=>shift(addDays(weekStart,(i<5?i:7+i-5)), '08:00',i<5?'17:00':'15:00'));
 rows.push({date:addDays(weekStart,13),kind:'leave',leaveMinutes:480,rate:'20'});
 const x=run(rows,{federalOvertime:true});
 assert.equal(x.totalMinutes,4800); assert.equal(x.leaveMinutes,480);
 assert.deepEqual(x.weeks.map(w=>[w.worked,w.overtime,w.gross]),[[2700,300,95000],[2100,0,86000]]);
});
t('weighted regular rate, round once per fixed week, unspecified pay not zero',()=>{
 const rows = Array.from({length:5},(_,i)=>shift(addDays(weekStart,i),'08:00',i<4?'18:00':'13:00',{rate:i<2?'20':'30'}));
 const x=run(rows,{federalOvertime:true}).weeks[0];assert.equal(x.regular,2556);assert.equal(x.premiumCents,6389);assert.equal(x.gross,121389);
 assert.equal(run([shift(weekStart,'08:00','09:00',{rate:''})]).grossCents,null);
 const c=run([shift(weekStart,'08:00','08:01',{rate:'0.01'}),shift(weekStart,'08:01','08:31',{rate:'0.01'})]);
 assert.equal(c.grossCents,1);
});
t('fixed week splits night shift and attributed meal, unknown meal placement blocks',()=>{
 const first=shift('2026-12-19','22:00','06:00');
 assert.deepEqual(run([first]).weeks.map(w=>[w.index,w.worked]),[[0,120],[1,360]]);
 assert.equal(run([{...first,meal:'60'}]).valid,false);
 assert.deepEqual(run([{...first,meal:'60',mealStart:'23:30'}]).weeks.map(w=>w.worked),[90,330]);
 assert.deepEqual(run([first],{weekAt:'02:00'}).weeks.map(w=>w.worked),[240,240]);
});
t('New York DST transitions, impossible times and duplicate hour explicitly handled',()=>{
 const opts={mode:'elapsed',zone:'America/New_York',weekStart:'2026-03-07'};
 const spring=shift('2026-03-07','22:00','06:00');
 assert.equal(run([spring],opts).totalMinutes,420);assert.equal(run([spring],{weekStart:'2026-03-07'}).totalMinutes,480);
 assert.equal(run([shift('2026-03-08','02:30','05:00')],opts).valid,false);
 const fold=shift('2026-11-01','01:30','03:30');const fall={...opts,weekStart:'2026-11-01'};
 assert.equal(run([fold],fall).valid,false);assert.equal(run([{...fold,startFold:'earlier'}],fall).totalMinutes,180);
 assert.equal(run([{...fold,startFold:'later'}],fall).totalMinutes,120);
 const season=run([shift('2026-03-15','00:30','02:00')],{...opts,weekStart:'2026-03-08'});
 assert.equal(season.weeks[0].index,0);assert.equal(season.weeks[1].startClock,'01:00');
});
t('a nonexistent elapsed weekly boundary is classified separately without changing valid or ambiguous anchor choice',()=>{
 const opts={mode:'elapsed',zone:'America/New_York',weekStart:'2026-03-08',periodDays:7};
 const shiftOnGapDate=shift('2026-03-08','08:00','10:00');
 assert.throws(()=>run([shiftOnGapDate],{...opts,weekAt:'02:15'}),NonexistentWeekAnchorError);
 assert.equal(run([shiftOnGapDate],{...opts,mode:'wall',weekAt:'02:15'}).totalMinutes,120);
 assert.equal(run([shiftOnGapDate],{...opts,weekAt:'03:15'}).totalMinutes,120);
 const fall={...opts,weekStart:'2026-11-01',weekAt:'01:30'};
 const resolved=run([shift('2026-11-01','08:00','10:00')],fall);
 assert.equal(resolved.totalMinutes,120);
 assert.equal(new Date(resolved.weeks[0].starts*60000).toISOString(),'2026-11-01T05:30:00.000Z','the existing earlier fold is unchanged');
});
t('Clock out wall calculation, day rollover, exact minutes remain original',()=>{
 assert.deepEqual(clockOut({start:'22:00',targetHours:'8',targetMinutes:'0',mealMinutes:'30'}),
  {time:'06:30',nextDay:true,minutes:1830,mode:'wall',targetMet:false,remainingPaid:480,remainingMeal:30});
 assert.equal(clockOut({start:'08:00',targetHours:'8',targetMinutes:'0',mealMinutes:'30'}).time,'16:30');
 assert.throws(()=>clockOut({start:'12:00',targetHours:'24',targetMinutes:'1'}));
 assert.deepEqual(suggestRounding(495,6),{rounded:498,delta:3});
});
t('Clock Out subtracts completed paid minutes and counts only unpaid breaks still ahead',()=>{
 const goal={targetHours:'8',targetMinutes:'0',completedMinutes:'240'};
 const beforeLunch=clockOut({...goal,start:'12:00',mealMinutes:'30'});
 assert.deepEqual(beforeLunch,{time:'16:30',nextDay:false,minutes:990,mode:'wall',targetMet:false,remainingPaid:240,remainingMeal:30});
 const afterLunch=clockOut({...goal,start:'12:30',mealMinutes:'0'});
 assert.deepEqual(afterLunch,{...beforeLunch,remainingMeal:0});
 const overnight=clockOut({...goal,start:'23:45',completedMinutes:'450',mealMinutes:'0'});
 assert.deepEqual([overnight.time,overnight.nextDay,overnight.remainingPaid],['00:15',true,30]);
});
t('Clock Out never sends a completed target backward or adds an already-irrelevant future break',()=>{
 const goal={start:'16:30',targetHours:'8',targetMinutes:'0',mealMinutes:'30'};
 for(const completedMinutes of ['480','500']){
  const met=clockOut({...goal,completedMinutes});
  assert.deepEqual([met.targetMet,met.time,met.remainingPaid,met.remainingMeal],[true,'16:30',0,0]);
 }
 assert.throws(()=>clockOut({...goal,completedMinutes:'-1'}),/Paid minutes already worked/);
 assert.throws(()=>clockOut({...goal,completedMinutes:'1.5'}),/Paid minutes already worked/);
 assert.throws(()=>clockOut({start:'08:00',targetHours:'24',targetMinutes:'0',completedMinutes:'1',mealMinutes:'2'}),/cannot exceed 24 hours/);
 assert.throws(()=>clockOut({...goal,start:'24:00',completedMinutes:'480'}),/real 24-hour time/);
});
t('wall-clock simulation compares punches, preserves exact breaks and leaves wage results untouched',()=>{
 const r=timecard([{date:'2026-12-20',in:'09:04',out:'17:11',meal:'30',mealStart:'12:05',paidBreak:'10',rate:'20.00'}],
  {weekStart:'2026-12-20',periodDays:7,federalOvertime:true});
 assert.equal(r.valid,true);
 const before=structuredClone(r), comparison=compareWallPunches(r.lines,15);
 assert.deepEqual([comparison.kind,comparison.exact,comparison.rounded,comparison.delta],['comparison',457,465,8]);
 const row=comparison.rows[0];
 assert.deepEqual([row.start,row.end,row.roundedStart,row.roundedEnd].map(clockLabel),['09:04','17:11','09:00','17:15']);
 assert.equal(r.grossCents,15233);
 assert.deepEqual(r,before);
});
t('wall-clock ties round forward even before 1970; multiple shifts compare independently',()=>{
 const r=timecard([{date:'1969-12-31',in:'09:03',out:'12:03'},{date:'1969-12-31',in:'13:04',out:'16:08'}],
  {weekStart:'1969-12-31',periodDays:7});
 assert.equal(r.valid,true);
 const six=compareWallPunches(r.lines,6);
 assert.deepEqual(six.rows.map(row=>[clockLabel(row.roundedStart),clockLabel(row.roundedEnd),row.delta]),
  [['09:06','12:06',0],['13:06','16:06',-4]]);
 assert.deepEqual([six.exact,six.rounded,six.delta],[364,360,-4]);
 const five=compareWallPunches(r.lines,5);
 assert.deepEqual(five.rows.map(row=>[clockLabel(row.roundedStart),clockLabel(row.roundedEnd),row.delta]),
  [['09:05','12:05',0],['13:05','16:10',1]]);
 const adjacent=timecard([{date:'2026-12-20',in:'08:57',out:'09:01'},{date:'2026-12-20',in:'09:02',out:'09:07'}],
  {weekStart:'2026-12-20',periodDays:7});
 assert.equal(adjacent.valid,true);
 const touching=compareWallPunches(adjacent.lines,5).rows;
 assert.ok(touching[0].end<touching[1].start);
 assert.equal(touching[0].roundedEnd,touching[1].roundedStart);
 assert.equal(clockLabel(touching[0].roundedEnd),'09:00');
});
t('punch comparison handles midnight, incompatible meals, and refuses elapsed-time assumptions',()=>{
 const night=timecard([{date:'2026-12-20',in:'23:58',out:'00:07'}],{weekStart:'2026-12-20'});
 const nightRound=compareWallPunches(night.lines,15), row=nightRound.rows[0];
 assert.equal(row.roundedStart,dayNumber('2026-12-21')*1440);
 assert.equal(row.roundedEnd,row.roundedStart);
 assert.deepEqual([nightRound.exact,nightRound.rounded,nightRound.delta],[9,0,-9]);
 const meal=timecard([{date:'2026-12-20',in:'09:01',out:'09:04',meal:'2'}],{weekStart:'2026-12-20'});
 assert.equal(meal.totalMinutes,1);
 assert.deepEqual(compareWallPunches(meal.lines,15),{kind:'meal-span',index:0});
 const elapsed=timecard([{date:'2026-03-08',in:'01:30',out:'03:30'}],
  {weekStart:'2026-03-08',mode:'elapsed',zone:'America/New_York'});
 assert.equal(elapsed.totalMinutes,60);
 assert.deepEqual(compareWallPunches(elapsed.lines,15,'elapsed'),{kind:'elapsed'});
 assert.deepEqual(compareWallPunches([{index:0,leave:true,leaveMinutes:60}],15),{kind:'empty'});
});
t('manual premium statuses are isolated and one total is rounded',()=>{
 const rows=[{date:weekStart,hours:3,minutes:0,rate:'20.00',multiplier:10},{date:weekStart,hours:2,minutes:0,rate:'20.00',multiplier:15},{date:weekStart,hours:1,minutes:0,rate:'20.00',multiplier:20}];
 assert.equal(overtimeWorksheet(rows).cents,16000);
 assert.equal(overtimeWorksheet([{...rows[0],multiplier:12}]).valid,false);
});
t('PTO separate carryover/max, signaled shortfall, weekly alignment',()=>{
 const in0={hireDate:'2026-01-01',balanceDate:'2026-12-31',projectDate:'2027-01-31',annual:120,balance:25,used:4,max:30,carry:8,frequency:'monthly'};
 const x=ptoProjection(in0);assert.equal(x.hundredths,1400);assert.equal(x.carryLost,1700);assert.equal(x.accrued,1000);
 const y=ptoProjection({...in0,balance:25,carry:'',max:30,used:0});assert.equal(y.hundredths,3000);assert.equal(y.capLost,500);
 assert.throws(()=>ptoProjection({...in0,projectDate:in0.balanceDate,used:30}),/end of that date/);
 assert.equal(ptoProjection({...in0,projectDate:'2027-01-02',used:30}).shortfall,true);
 assert.throws(()=>ptoProjection({...in0,frequency:'weekly',nextPayDate:'2027-02-01'}));
 assert.equal(ptoProjection({...in0,frequency:'biweekly',annual:104,used:0,nextPayDate:'2027-01-08'}).accrued,800);
});
const datedPtoBase={hireDate:'2026-01-01',balanceDate:'2026-12-01',projectDate:'2026-12-31',annual:96,balance:78,used:8,max:80,frequency:'monthly'};
t('a dated PTO use frees capacity before later credit, and same-day credit comes before use',()=>{
 const earlier=ptoProjection({...datedPtoBase,usedDate:'2026-12-15'});
 assert.deepEqual([earlier.hundredths,earlier.accrued,earlier.capLost],[7800,800,0]);
 assert.deepEqual(earlier.datedUse,{date:'2026-12-15',used:800,before:7800,after:7000,belowZero:false});
 const payday=ptoProjection({...datedPtoBase,usedDate:'2026-12-31'});
 assert.deepEqual([payday.hundredths,payday.accrued,payday.capLost],[7200,200,600]);
 assert.deepEqual(payday.datedUse,{date:'2026-12-31',used:800,before:8000,after:7200,belowZero:false});
 const undated=ptoProjection({...datedPtoBase,usedDate:''});
 assert.deepEqual([undated.hundredths,undated.accrued,undated.capLost,undated.undatedUsed,undated.datedUse],[7200,200,600,800,null]);
});
t('on a January boundary, carryover comes first, then the scheduled credit, then PTO use',()=>{
 const jan=ptoProjection({...datedPtoBase,balanceDate:'2026-12-31',projectDate:'2027-01-01',annual:416,carry:40,
  frequency:'weekly',nextPayDate:'2027-01-01',usedDate:'2027-01-01'});
 assert.deepEqual([jan.carryLost,jan.accrued,jan.capLost,jan.hundredths],[3800,800,0,4000]);
 assert.deepEqual(jan.datedUse,{date:'2027-01-01',used:800,before:4800,after:4000,belowZero:false});
});
t('PTO dated use validates the end-of-day snapshot window and surfaces transient shortfalls',()=>{
 assert.throws(()=>ptoProjection({...datedPtoBase,usedDate:'2026-11-30'}),/before the opening balance/);
 assert.throws(()=>ptoProjection({...datedPtoBase,usedDate:'2026-12-01'}),/opening balance is for the end of that date/);
 assert.throws(()=>ptoProjection({...datedPtoBase,usedDate:'2027-01-01'}),/after the projection date/);
 assert.throws(()=>ptoProjection({...datedPtoBase,used:0,usedDate:'2026-12-15'}),/Enter the hours used/);
 const recovered=ptoProjection({...datedPtoBase,balance:2,usedDate:'2026-12-15'});
 assert.deepEqual([recovered.hundredths,recovered.shortfall,recovered.datedUse.after,recovered.datedUse.belowZero],[200,false,-600,true]);
});
t('a valid right-hand workweek spill stays exact while only the following workweek is marked partial',()=>{
 const shift={date:'2026-12-20',in:'22:00',out:'06:00',meal:'30',mealStart:'23:45',rate:'20'};
 const plan={weekStart:'2026-12-14',periodDays:7,federalOvertime:true};
 const r=timecard([shift],plan);
 assert.deepEqual([r.valid,r.totalMinutes,r.grossCents],[true,450,15000]);
 assert.deepEqual(r.weeks.map(w=>[w.index,w.worked,w.overtime,w.gross]),[[0,105,0,3500],[1,345,0,11500]]);
 assert.deepEqual(r.partialWorkweeks,[{index:1,startDate:'2026-12-21',startClock:'00:00',beforeCard:false,afterCard:true}]);
 assert.deepEqual(timecard([shift],{...plan,federalOvertime:false}).partialWorkweeks,[]);
 const invalid=timecard([{...shift,mealStart:''}],plan);
 assert.equal(invalid.valid,false);assert.equal(invalid.grossCents,null);assert.match(invalid.errors[0].message,/Enter the unpaid meal start/);
});
t('a 06:00 anchor identifies boundary coverage at both ends without changing pay',()=>{
 const plan={weekStart:'2026-12-14',weekAt:'06:00',periodDays:7,federalOvertime:true};
 const r=timecard([{date:'2026-12-14',in:'04:00',out:'08:00',rate:'20'}],plan);
 assert.deepEqual([r.totalMinutes,r.grossCents],[240,8000]);
 assert.deepEqual(r.partialWorkweeks,[{index:-1,startDate:'2026-12-07',startClock:'06:00',beforeCard:true,afterCard:false},
  {index:0,startDate:'2026-12-14',startClock:'06:00',beforeCard:false,afterCard:true}]);
 const biweeklyInside=timecard([{date:'2026-12-20',in:'22:00',out:'06:00',meal:'30',mealStart:'23:45',rate:'20'}],{...plan,weekAt:'00:00',periodDays:14});
 assert.equal(biweeklyInside.grossCents,15000);
 assert.deepEqual(biweeklyInside.partialWorkweeks,[],'the same split is fully contained in a biweekly card');
});
t('a contained midnight workweek produces no boundary warning; exact elapsed DST math remains intact',()=>{
 const sameWeek=timecard([{date:'2026-12-20',in:'09:00',out:'17:00',meal:'30',rate:'20'}],
  {weekStart:'2026-12-14',periodDays:7,federalOvertime:true});
 assert.deepEqual([sameWeek.totalMinutes,sameWeek.grossCents,sameWeek.partialWorkweeks],[450,15000,[]]);
 const dst=timecard([{date:'2026-03-08',in:'01:30',out:'03:30',rate:'20'}],
  {weekStart:'2026-03-08',periodDays:7,federalOvertime:true,mode:'elapsed',zone:'America/New_York'});
 assert.deepEqual([dst.totalMinutes,dst.grossCents],[60,2000]);
 assert.equal(dst.partialWorkweeks[0].afterCard,true);
});
t('CSV BOM, quoted punctuation/Chinese and formula starters',()=>{
 const csv=csvFromRows([['Bill, Inc.','中文\n姓名','  =SUM(1,1)','+2','-3','@cmd','safe "q"','42']]);
 assert.equal(csv,'\uFEFF"Bill, Inc.","中文\n姓名","\'  =SUM(1,1)","\'+2","\'-3","\'@cmd","safe ""q""","42"\r\n');
});
t('a card refuses shifts dated outside its period but real overnight can spill to the following workweek',()=>{
 const rejected=run([shift('2026-12-20','08:00','10:00')],{periodDays:7});
 assert.equal(rejected.valid,false);assert.match(rejected.errors[0].message,/inside/);
 const real=run([shift('2026-12-19','22:00','06:30')],{periodDays:7});
 assert.equal(real.totalMinutes,510);assert.equal(real.weeks[1].index,1);
});
const policy={hireDate:'2025-01-01',balanceDate:'2026-03-31',projectDate:'2026-04-02',balance:'78',annual:'48',max:'80',carry:'40',used:'8',usedDate:'2026-04-01',frequency:'annual',resetMonth:'4'};
t('custom year applies carry, grant, ceiling and use in order',()=>{
 const p=ptoProjection(policy);
 assert.deepEqual(p.ledger,[{date:'2026-04-01',event:'Carryover + Annual grant + Leave',opening:7800,expired:3800,added:4000,skipped:800,used:800,closing:7200}]);
 assert.equal(p.days,9);
});
t('PTO can resume an allowed negative opening without replaying older use or losing carryover expiry',()=>{
 const b={hireDate:'2025-01-01',balanceDate:'2026-12-14',balance:'2',projectDate:'2026-12-16',usedDate:'2026-12-15',used:'4',
  negative:'warn',frequency:'monthly',annual:'96',max:'10',carry:'5',resetMonth:'1'};
 const snapshot=ptoProjection(b);assert.equal(snapshot.hundredths,-200);assert.equal(snapshot.shortfall,true);
 const uninterrupted=ptoProjection({...b,projectDate:'2027-01-01'});
 const restart={...b,balanceDate:'2026-12-16',balance:'-2.00',projectDate:'2027-01-01',used:'0',usedDate:''};
 const resumed=ptoProjection(restart);
 assert.deepEqual(resumed.ledger,uninterrupted.ledger.slice(1));
 assert.deepEqual(resumed.ledger.map(r=>[r.date,r.opening,r.added,r.expired,r.used,r.closing]),
  [['2026-12-31',-200,800,0,0,600],['2027-01-01',600,0,100,0,500]]);
 assert.deepEqual([resumed.hundredths,resumed.carryLost,resumed.shortfall,resumed.undatedUsed],[500,100,false,0]);
 assert.throws(()=>ptoProjection({...restart,negative:'block'}),/Choose Show shortfall/);
 assert.throws(()=>ptoProjection({...restart,negative:undefined}),/Choose Show shortfall/);
 assert.throws(()=>ptoProjection({...b,negative:'block'}),/exceeds the available balance on 2026-12-15/);
 assert.equal(ptoProjection({...restart,balance:'0'}).ledger[0].closing,800);
 assert.equal(ptoProjection({...restart,balance:'2'}).ledger[0].closing,1000);
});
t('only the opening balance accepts explicit bounded signed hundredths in Show shortfall',()=>{
 for(const v of [undefined,null,'','-','NaN','Infinity',Infinity,'-100000','100000','-1.001','1e3','-1e3','+2','--2',' 1'])
  assert.throws(()=>ptoOpeningBalance(v,'warn'),/Enter a current balance/);
 assert.equal(ptoOpeningBalance('-99999.99','warn'),-9999999);
 assert.equal(ptoOpeningBalance('99999.99','block'),9999999);
 assert.equal(ptoOpeningBalance('-0.00','block'),0);
 assert.equal(ptoOpeningBalance('-0.01','warn'),-1);
 assert.throws(()=>ptoOpeningBalance('-0.01','block'),/Choose Show shortfall/);
 assert.throws(()=>ptoProjection({...policy,annual:'-1'}),/Annual allowance/);
 assert.throws(()=>ptoProjection({...policy,used:'-1'}),/Additional PTO used/);
 assert.throws(()=>ptoProjection({...policy,carry:'-1'}),/Annual carryover/);
});
t('hourly accrual keeps fractional credits, observes waiting days and refuses duplicate work dates',()=>{
 const x={...policy,balance:'0',used:'0',usedDate:'',hireDate:'2026-03-31',waitDays:'2',frequency:'hourly',hourlyRate:'4',workLog:'2026-04-01 8\n2026-04-02 7.50'};
 assert.equal(ptoProjection(x).hundredths,30);
 assert.throws(()=>ptoProjection({...x,workLog:x.workLog+'\n2026-04-02 7'}),/unique/);
 assert.throws(()=>ptoProjection({...x,used:1,negative:'block'}),/exceeds/);
});
t('hourly PTO accepts a same-day end-of-day balance without inventing worked hours',()=>{
 const day='2026-12-20',next='2026-12-21';
 const input={hireDate:'2025-01-01',balanceDate:day,projectDate:day,balance:'12.50',frequency:'hourly',
  hourlyRate:'5.00',negative:'block',workLog:'',dayHours:'8'};
 const snapshot=ptoProjection(input);
 assert.deepEqual([snapshot.hundredths,snapshot.accrued,snapshot.credits,snapshot.ledger],[1250,0,0,[]]);
 assert.deepEqual(ptoProjection({...input,workLog:'  '+String.fromCharCode(10)+' '}),snapshot);
 assert.throws(()=>ptoProjection({...input,used:'2.25'}),/end of that date/);
 assert.throws(()=>ptoProjection({...input,used:'2.25',usedDate:day}),/end of that date/);
 for(const workLog of [day+' 8',next+' 8'])assert.throws(()=>ptoProjection({...input,workLog}),/one unique date after the opening date/);
 assert.throws(()=>ptoProjection({...input,projectDate:next}),/Use one date and actual hours per line/);
 const actual=ptoProjection({...input,projectDate:next,workLog:next+' 8'});
 assert.deepEqual([actual.hundredths,actual.accrued,actual.credits],[1290,40,1]);
});

const planOpeningPto={openingBasis:'plan-year-opening',hireDate:'2027-01-01',balanceDate:'2027-01-01',
 projectDate:'2027-01-01',annual:'80',balance:'0',used:'8',usedDate:'2027-01-01',
 frequency:'annual',negative:'block',waitDays:'0',resetMonth:'1',dayHours:'8',carry:'40',max:'80'};
t('plan-year opening processes a new hire’s annual grant and same-day use once',()=>{
 const x=ptoProjection(planOpeningPto);
 assert.deepEqual([x.hundredths,x.accrued,x.credits,x.undatedUsed],[7200,8000,1,0]);
 assert.deepEqual(x.datedUse,{date:'2027-01-01',used:800,before:8000,after:7200,belowZero:false});
 assert.deepEqual(x.ledger,[{date:'2027-01-01',event:'Carryover + Annual grant + Leave',opening:0,expired:0,
  added:8000,skipped:0,used:800,closing:7200}]);
 assert.deepEqual(x.calendarYears,[{year:2027,scheduled:8000,credited:8000,carryLost:0}]);
 const undated=ptoProjection({...planOpeningPto,usedDate:''});
 assert.deepEqual(undated.ledger,x.ledger);
 assert.equal(undated.undatedUsed,800);
 const extending=ptoProjection({...planOpeningPto,projectDate:'2027-01-02'});
 assert.deepEqual(extending.ledger,x.ledger);
 const nextYear=ptoProjection({...planOpeningPto,projectDate:'2028-01-01'});
 assert.deepEqual(nextYear.calendarYears.map(y=>y.year),[2027,2028]);
 assert.deepEqual(nextYear.ledger.map(y=>y.date),['2027-01-01','2028-01-01']);
 assert.equal(nextYear.hundredths,8000);
 const {openingBasis,...snapshot}=planOpeningPto;
 assert.throws(()=>ptoProjection(snapshot),/opening balance is for the end/);
 assert.throws(()=>ptoProjection({...snapshot,openingBasis:'snapshot'}),/opening balance is for the end/);
 assert.equal(ptoProjection({...snapshot,used:'0',usedDate:''}).credits,0);
});
t('non-January plan-year opening orders carryover, grant, cap, then leave',()=>{
 const x={...planOpeningPto,balanceDate:'2027-04-01',usedDate:'2027-04-01',projectDate:'2027-04-01',
  resetMonth:'4',balance:'78',annual:'96'};
 const y=ptoProjection(x);
 assert.deepEqual([y.carryLost,y.accrued,y.capLost,y.hundredths],[3800,4000,5600,7200]);
 assert.deepEqual(y.ledger.map(r=>[r.date,r.opening,r.expired,r.added,r.skipped,r.used,r.closing]),
  [['2027-04-01',7800,3800,4000,5600,800,7200]]);
 assert.throws(()=>ptoProjection({...x,hireDate:'2027-04-02'}),/before hire/);
 assert.throws(()=>ptoProjection({...x,usedDate:'2027-03-31'}),/before the opening balance/);
 assert.throws(()=>ptoProjection({...x,balanceDate:'2027-03-31'}),/first day of the selected plan year/);
 assert.throws(()=>ptoProjection({...x,openingBasis:'unknown'}),/Choose whether/);
 const waiting=ptoProjection({...planOpeningPto,waitDays:'1',used:'0',usedDate:''});
 assert.equal(waiting.accrued,0);
 assert.match(waiting.ledger[0].event,/Waiting period/);
});
t('plan-year hourly and payroll schedules can include, but never assume, day-one credit',()=>{
 const hourly={...planOpeningPto,used:'0.05',frequency:'hourly',hourlyRate:'4.00',workLog:'2027-01-01 8'};
 const h=ptoProjection(hourly);
 assert.deepEqual([h.hundredths,h.accrued,h.credits],[27,32,1]);
 assert.throws(()=>ptoProjection({...hourly,workLog:''}),/Use one date and actual hours per line/);
 assert.throws(()=>ptoProjection({...hourly,workLog:'2026-12-31 8'}),/on or after the plan-year opening/);
 assert.throws(()=>ptoProjection({...hourly,workLog:'2027-01-01 8\n2027-01-01 0'}),/unique work date/);
 const week={...planOpeningPto,used:'0',usedDate:'',annual:'416',frequency:'weekly',nextPayDate:'2027-01-01'};
 assert.deepEqual([ptoProjection(week).accrued,ptoProjection({...week,nextPayDate:'2027-01-07'}).accrued],[800,0]);
 for(const nextPayDate of ['2026-12-31','2027-01-08'])assert.throws(()=>ptoProjection({...week,nextPayDate}),/first pay date on or after/);
 assert.equal(ptoProjection({...week,openingBasis:'snapshot'}).accrued,0);
});

t('payday adjustment text accepts only bounded scheduled and actual date pairs',()=>{
 assert.deepEqual(parsePaydayAdjustments(' 2027-03-05 2027-03-04\r\n\r\n2027-03-12\t2027-03-13 '),[
  {scheduledDate:'2027-03-05',actualDate:'2027-03-04'},{scheduledDate:'2027-03-12',actualDate:'2027-03-13'},
 ]);
 assert.deepEqual(parsePaydayAdjustments('  \n  '),[]);
 for(const line of ['03/05/2027 03/04/2027','2027-03-05','2027-03-05,2027-03-04','2027-03-05 2027-03-04 8'])
  assert.throws(()=>parsePaydayAdjustments('\n'+line),/line 2.*YYYY-MM-DD/);
 assert.throws(()=>parsePaydayAdjustments('2027-03-05 2027-03-04\n'.repeat(101)),/at most 100/);
 assert.throws(()=>parsePaydayAdjustments(' '.repeat(3201)),/no more than 100/);
});
const weeklyPtoCalendar={hireDate:'2026-09-01',balanceDate:'2027-03-03',projectDate:'2027-03-11',
 balance:'0',annual:'416',frequency:'weekly',negative:'block',resetMonth:'1',waitDays:'0',dayHours:'8',
 used:'0',usedDate:'',nextPayDate:'2027-03-05'};
const actualPto=(pairs,confirmedThrough='2027-03-19')=>({confirmedThrough,
 overrides:pairs.map(([scheduledDate,actualDate])=>({scheduledDate,actualDate}))});
t('one early or late PTO pay date does not move another slot',()=>{
 const in0=weeklyPtoCalendar;
 const actualPaydays=Object.freeze(actualPto([['2027-03-05','2027-03-04']]));
 const result=ptoProjection({...in0,actualPaydays});
 assert.deepEqual(result.ledger.map(x=>[x.date,x.scheduledPayDate,x.added,x.closing]),[['2027-03-04','2027-03-05',800,800]]);
 assert.throws(()=>ptoProjection({...in0,actualPaydays,used:'12',usedDate:'2027-03-11'}),/exceeds.*2027-03-11/);
 const next=ptoProjection({...in0,projectDate:'2027-03-12',actualPaydays,used:'12',usedDate:'2027-03-12'});
 assert.deepEqual(next.ledger.map(x=>[x.date,x.added,x.used,x.closing]),[
  ['2027-03-04',800,0,800],['2027-03-12',800,1200,400],
 ]);
 const delayed=ptoProjection({...in0,projectDate:'2027-03-12',actualPaydays:actualPto([['2027-03-12','2027-03-13']])});
 assert.deepEqual(delayed.ledger.map(x=>x.date),['2027-03-05']);
 const delayedAndLater=ptoProjection({...in0,projectDate:'2027-03-19',actualPaydays:actualPto([['2027-03-12','2027-03-13']])});
 assert.deepEqual(delayedAndLater.ledger.map(x=>x.date),['2027-03-05','2027-03-13','2027-03-19']);
 assert.deepEqual(ptoProjection({...in0,actualPaydays:actualPto([])}),ptoProjection(in0));
 assert.deepEqual(actualPaydays,actualPto([['2027-03-05','2027-03-04']]));
});
t('dated PTO pay validation rejects unsupported, unconfirmed, off-cadence, duplicate, cross-year and reversed entries',()=>{
 const run=(pairs,confirmedThrough)=>ptoProjection({...weeklyPtoCalendar,actualPaydays:actualPto(pairs,confirmedThrough)});
 assert.throws(()=>run([], '2027-03-10'),/through the projection date/);
 assert.throws(()=>run([], '2037-04-10'),/within ten years/);
 assert.throws(()=>run([['2027-03-06','2027-03-07']]),/regular payroll cadence/);
 assert.throws(()=>run([['2027-03-05','2027-03-04'],['2027-03-05','2027-03-06']]),/only once/);
 assert.throws(()=>run([['2027-03-05','2027-03-05']]),/does not change/);
 assert.throws(()=>run([['2027-03-05','2027-03-03']]),/inside the confirmed/);
 assert.throws(()=>run([['2027-03-12','2027-03-20']]),/inside the confirmed/);
 assert.throws(()=>run([['2027-03-19','2027-03-18']], '2027-03-18'),/inside the confirmed/);
 assert.throws(()=>run([['2027-03-05','2027-03-12']]),/duplicate or reverse/);
 assert.throws(()=>run([['2027-03-05','2027-03-13']]),/duplicate or reverse/);
 assert.throws(()=>ptoProjection({...weeklyPtoCalendar,frequency:'monthly',actualPaydays:actualPto([])}),/weekly or biweekly/);
 assert.throws(()=>ptoProjection({...weeklyPtoCalendar,actualPaydays:null}),/confirmed payroll date/);
 assert.throws(()=>ptoProjection({...weeklyPtoCalendar,actualPaydays:{confirmedThrough:'2027-03-19',overrides:[{scheduledDate:'2027-03-05',actualDate:'2027-03-04',amount:0}]}}),/scheduled date and actual date/);
 assert.throws(()=>ptoProjection({...weeklyPtoCalendar,balanceDate:'2026-12-28',projectDate:'2027-01-08',nextPayDate:'2027-01-01',
  actualPaydays:actualPto([['2027-01-01','2026-12-31']],'2027-01-08')}),/across the plan-year boundary/);
});
t('moved PTO pay dates preserve 27th/53rd elections while actual eligibility and caps stay chronological',()=>{
 for(const [frequency,annual,credited] of [['weekly','416',800],['biweekly','104',400]]){
  const x={...weeklyPtoCalendar,frequency,annual,hireDate:'2026-01-01',balanceDate:'2026-12-27',projectDate:'2026-12-31',nextPayDate:'2026-12-31',
   actualPaydays:actualPto([['2026-12-31','2026-12-30']],'2026-12-31')};
  assert.throws(()=>ptoProjection(x),/extra pay date on 2026-12-30/);
  const skip=ptoProjection({...x,extraPay:'skip'});
  assert.deepEqual(skip.ledger.map(row=>[row.date,row.event,row.added]),[['2026-12-30','Extra date skipped',0]]);
  assert.equal(ptoProjection({...x,extraPay:'credit'}).accrued,credited);
 }
 const moved=actualPto([['2027-03-05','2027-03-04']]);
 const wait=ptoProjection({...weeklyPtoCalendar,hireDate:'2027-03-03',waitDays:'2',projectDate:'2027-03-12',actualPaydays:moved});
 assert.deepEqual(wait.ledger.map(x=>[x.date,x.event,x.added]),[['2027-03-04','Waiting period',0],['2027-03-12','Pay date',800]]);
 const year=ptoProjection({...weeklyPtoCalendar,hireDate:'2026-09-01',resetMonth:'4',openingBasis:'plan-year-opening',
  balanceDate:'2027-04-01',projectDate:'2027-04-02',nextPayDate:'2027-04-02',balance:'44',carry:'40',max:'45',
  used:'8',usedDate:'2027-04-01',actualPaydays:actualPto([['2027-04-02','2027-04-01']],'2027-04-02')});
 assert.deepEqual(year.ledger.map(x=>[x.date,x.opening,x.expired,x.added,x.skipped,x.used,x.closing]),
  [['2027-04-01',4400,400,500,300,800,3700]]);
});

t('extra biweekly payday requires a choice even when the balance is from December',()=>{
 const x={...policy,frequency:'biweekly',balanceDate:'2026-12-25',projectDate:'2026-12-31',nextPayDate:'2026-12-31',usedDate:'',used:0,balance:0,annual:104,resetMonth:1};
 assert.throws(()=>ptoProjection(x),/extra pay date/);
 assert.equal(ptoProjection({...x,extraPay:'skip'}).accrued,0);
 assert.equal(ptoProjection({...x,extraPay:'credit'}).accrued,400);
});

t('date and explicit fold order disambiguate reversed or equal wall-clock punches without implicit rollover',()=>{
 const day='2026-11-01', opts={weekStart:'2026-10-26',periodDays:7,mode:'elapsed',zone:'America/New_York'};
 const forward={startFold:'earlier',endFold:'later'},reverse={startFold:'later',endFold:'earlier'};
 const min=r=>r.lines.map(x=>[x.isOvernight,new Date(x.start*60000).toISOString(),new Date(x.end*60000).toISOString()]);
 const backwards=run([shift(day,'01:45','01:15',forward)],opts);
 assert.equal(backwards.totalMinutes,30);assert.equal(backwards.grossCents,1000);
 assert.deepEqual(min(backwards),[[false,'2026-11-01T05:45:00.000Z','2026-11-01T06:15:00.000Z']]);
 const equal=run([shift(day,'01:30','01:30',forward)],opts);
 assert.equal(equal.totalMinutes,60);assert.deepEqual(min(equal),[[false,'2026-11-01T05:30:00.000Z','2026-11-01T06:30:00.000Z']]);
 for(const [a,b] of [['01:45','01:15'],['01:30','01:30'],['01:15','01:45']]){
  const wrong=run([shift(day,a,b,reverse)],opts);
  assert.equal(wrong.valid,false);assert.equal(wrong.totalMinutes,null);assert.equal(wrong.grossCents,null);
  assert.match(wrong.errors[0].message,/selected Out occurrence must be after In/);
  const unresolved=run([shift(day,a,b,{startFold:'earlier'})],opts);
  assert.equal(unresolved.valid,false);assert.equal(unresolved.totalMinutes,null);
  assert.match(unresolved.errors[0].message,/hour occurs twice/);
 }
 const meal=run([shift(day,'01:45','01:15',{...forward,meal:'10',mealStart:'01:00',mealFold:'later'})],opts);
 assert.equal(meal.totalMinutes,20);
 const badMeal=run([shift(day,'01:45','01:15',{...forward,meal:'10',mealStart:'01:00',mealFold:'earlier'})],opts);
 assert.equal(badMeal.valid,false);assert.match(badMeal.errors[0].message,/unpaid meal must lie within/i);
 const intentional=run([shift(day,'01:30','01:30',{...forward,overnight:true})],opts);
 assert.equal(intentional.totalMinutes,1500);assert.deepEqual(min(intentional),[[true,'2026-11-01T05:30:00.000Z','2026-11-02T06:30:00.000Z']]);
 const ordinary=run([shift('2026-10-30','22:00','06:00')],opts);
 assert.equal(ordinary.totalMinutes,480);assert.equal(ordinary.lines[0].isOvernight,true);
 const wall=run([shift(day,'01:45','01:15',forward)],{...opts,mode:'wall'});
 assert.equal(wall.totalMinutes,1410);assert.equal(wall.lines[0].isOvernight,true);
 assert.equal(run([shift(day,'01:30','01:30',forward)],{...opts,mode:'wall'}).valid,false);
});

t('long shift cue uses a strict 16-hour In-to-Out threshold in the selected time basis',()=>{
 const date='2026-11-01', opts={weekStart:date,zone:'America/New_York',periodDays:7};
 const measure=(row,mode='wall')=>timecard([{date,in:'00:00',out:'16:00',...row}],{...opts,mode});
 const check=(result,worked,warning)=>{
  assert.equal(result.valid,true);assert.equal(result.totalMinutes,worked);
  assert.equal(longShiftReviewMinutes(result.lines[0],result.valid),warning);
 };
 check(measure({}),960,null);
 check(measure({out:'16:01'}),961,961);
 check(measure({},'elapsed'),1020,1020);
 check(measure({out:'17:00',meal:'60'}),960,1020);
 check(measure({kind:'leave',leaveMinutes:'1000'}),0,null);
 const invalid=measure({out:''});assert.equal(invalid.valid,false);
 assert.equal(longShiftReviewMinutes(measure({out:'16:01'}).lines[0],invalid.valid),null);
 assert.equal(longShiftReviewMinutes(undefined,true),null);
});

t('only a nonexistent elapsed meal start is classified as the advanced meal field',()=>{
 const day='2026-03-08',opts={weekStart:day,periodDays:7,mode:'elapsed',zone:'America/New_York'};
 const sample=shift(day,'01:30','03:30',{meal:'15',mealStart:'02:10',rate:'24'});
 const invalid=run([sample],opts);
 assert.deepEqual(invalid.errors.map(({index,field})=>({index,field})),[{index:0,field:'mealStart'}]);
 assert.match(invalid.errors[0].message,/clock time does not exist/);
 assert.deepEqual([invalid.valid,invalid.totalMinutes,invalid.grossCents],[false,null,null]);
 for(const row of [{...sample,out:''},{...sample,out:'02:10'},{...sample,mealStart:'04:00'},{...sample,meal:'0'}]){
  const r=run([row],opts);assert.equal(r.valid,false);assert.equal(r.errors[0].field,undefined);
 }
 const recovered=run([{...sample,mealStart:'03:00'}],opts);
 assert.deepEqual([recovered.valid,recovered.totalMinutes,recovered.grossCents,recovered.errors],[true,45,1800,[]]);
});

t('multiple dated PTO uses free cap space, sort by date and debit after same-day credit',()=>{
 const in0={...datedPtoBase,used:0,leaveLog:'2026-12-31 2\n\n2026-12-15 8'};
 const result=ptoProjection(in0);
 assert.deepEqual([result.hundredths,result.accrued,result.capLost],[7600,800,0]);
 assert.deepEqual(result.datedUses,[
  {date:'2026-12-15',used:800,before:7800,after:7000,belowZero:false},
  {date:'2026-12-31',used:200,before:7800,after:7600,belowZero:false}
 ]);
 assert.deepEqual(result.ledger.map(r=>[r.date,r.event,r.added,r.used,r.closing]),[
  ['2026-12-15','Leave',0,800,7000],['2026-12-31','Pay date + Leave',800,200,7600]
 ]);
 assert.deepEqual(ptoProjection({...in0,leaveLog:'  '}),ptoProjection({...datedPtoBase,used:0}));
});
t('multiple dated PTO uses reject ambiguity, duplicates and dates outside the projection',()=>{
 const run=(leaveLog,other={})=>ptoProjection({...datedPtoBase,used:0,leaveLog,...other});
 assert.throws(()=>run('2026-12-15 4',{used:2}),/not both/);
 assert.throws(()=>run('2026-12-15 4\n2026-12-15 2'),/line 2:.*same date/);
 assert.throws(()=>run('2026-12-15 4\n2026-12-32 2'),/line 2:.*valid calendar date/);
 for(const log of ['2026-12-01 4','2027-01-01 4'])assert.throws(()=>run(log),/inside the projection/);
 for(const log of ['2026-12-15 0','2026-12-15 -1','2026-12-15 1.234'])assert.throws(()=>run(log),/positive hours/);
 const recovered=run('2026-12-15 4\n2026-12-31 2',{balance:2});
 assert.equal(recovered.shortfall,false);assert.equal(recovered.datedUses[0].belowZero,true);
 assert.throws(()=>run('2026-12-15 4\n2026-12-31 2',{balance:2,negative:'block'}),/2026-12-15/);
 const plan=run('2027-01-01 4',{openingBasis:'plan-year-opening',balanceDate:'2027-01-01',projectDate:'2027-01-01',frequency:'annual',annual:8,balance:2});
 assert.equal(plan.hundredths,600);
});

t('review hints locate advanced fields, including repeated local hours, without allowing totals',()=>{
 const date='2026-11-01',options={weekStart:date,periodDays:7,mode:'elapsed',zone:'America/New_York'};
 for(const [patch,key] of [
  [{rate:'20.001'},'rate'],[{meal:'600'},'meal'],[{paidBreak:'600'},'paidBreak'],
  [{meal:'10',mealStart:'12:00'},'mealStart'],[{date:'2026-10-31'},'date'],
  [{in:'01:10'},'startFold'],[{out:'01:20'},'endFold'],[{meal:'10',mealStart:'01:30'},'mealFold']
 ]){
  const result=run([shift(date,'00:30','03:00',patch)],options);
  assert.equal(result.errors[0].focusKey,key);
  assert.equal(result.valid,false);
  assert.equal(result.totalMinutes,null);
 }
});

t('PTO distinguishes scheduled, partially credited and fully blocked events',()=>{
 const plan={hireDate:'2026-01-01',balanceDate:'2026-12-31',projectDate:'2027-02-28',
   balance:'25',max:'30',annual:'120',frequency:'monthly',negative:'warn'};
 const result=ptoProjection(plan);
 assert.deepEqual([result.scheduledCredits,result.credits,result.accrued,result.capLost],[2,1,500,1500]);
 const full=ptoProjection({...plan,balance:'30'});
 assert.deepEqual([full.scheduledCredits,full.credits,full.accrued,full.capLost],[2,0,0,2000]);
});
