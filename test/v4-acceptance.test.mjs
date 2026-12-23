import test from 'node:test';
import assert from 'node:assert/strict';
import {addDays,calculateStoredTimecard as calculate,clockOut,decimalHours} from '../src/core/time.mjs';
import {ptoProjection} from '../src/core/forms.mjs';
import {renderWorkweekPayBreakdown as detail,createCsv,createPrint,wordReport} from '../src/workbench.mjs';
import {filledTimesheetXlsx} from '../src/core/xlsx.mjs';
import {unpackXlsx} from '../scripts/xlsx-witness.mjs';

const start='2026-12-14';
const work=(day,from,to,extra={})=>({date:addDays(start,day),kind:'work',in:from,out:to,rate:'20',...extra});
const card=(rows,extra={})=>({rows,start,mode:'weekly',weekAt:'00:00',timeMode:'wall',zone:'America/New_York',
  federalOvertime:true,hideRate:false,showProject:false,company:'',employee:'',department:'',signature:'',notes:'',...extra});
const days=(n,end,offset=0,rate='20')=>Array.from({length:n},(_,i)=>work(i+offset,'08:00',end,{rate}));
const snapshot={hireDate:'2026-01-01',balanceDate:'2026-12-01',projectDate:'2026-12-31',frequency:'monthly',annual:96,used:0};

test('T01 overnight paid rest stays in worked time',()=>{
 const r=calculate(card([work(0,'22:00','06:30',{paidBreak:'15'})]));
 assert.deepEqual([r.totalMinutes,decimalHours(r.totalMinutes)],[510,'8.50']);
});
test('T02 split a meal at Monday midnight',()=>{
 const r=calculate(card([work(6,'22:00','06:00',{meal:'30',mealStart:'23:45'})],{mode:'biweekly'}));
 assert.deepEqual(r.weeks.map(w=>w.worked),[105,345]);
});
test('T03 separate 45h and 35h workweeks',()=>{
 const r=calculate(card([...days(5,'17:00'),...days(5,'15:00',7)],{mode:'biweekly'}));
 assert.deepEqual(r.weeks.map(w=>[w.overtime,w.gross]),[[300,95000],[0,70000]]);
 assert.equal(r.grossCents,165000);
});
test('T04 weighted rate and overtime premium are visible only on paid cards',()=>{
 for(const mode of ['weekly','biweekly']){
  const c=card([...days(3,'18:00'),...days(2,'15:30',3,'26')],{mode});
  const r=calculate(c),[w]=r.weeks;
  assert.deepEqual([w.straightCents,w.regular,w.premiumCents,r.grossCents],[99000,2200,5500,104500]);
  assert.match(detail(c,r),/Weighted regular rate: \$22\.00\/h.*45:00 worked.*5:00 of overtime/);
  assert.equal(detail({...c,hideRate:true},r),'');
  assert.doesNotMatch(detail({...c,federalOvertime:false},r),/Weighted regular rate/);
 }
});
test('T05 paid leave is separate from the overtime threshold',()=>{
 const c=card([...days(4,'16:00'),work(4,'08:00','14:00'),{date:addDays(start,5),kind:'leave',leaveMinutes:'480',rate:'20'}]);
 const r=calculate(c);
 assert.deepEqual([r.totalMinutes,r.leaveMinutes,r.weeks[0].overtime],[2280,480,0]);
 assert.doesNotMatch(detail(c,r),/Weighted regular rate/);
});
test('T06 New York spring forward separates clock and elapsed minutes',()=>{
 const date='2026-03-08';
 for(const [timeMode,expected] of [['wall',120],['elapsed',60]])
  assert.equal(calculate(card([work(0,'01:30','03:30',{date})],{start:date,timeMode})).totalMinutes,expected);
});
test('T07 snapshot already includes prior use',()=>{
 // 56 hours before 16 used. Only future activity belongs in the projection.
 const r=ptoProjection({...snapshot,balance:56-16});
 assert.deepEqual([r.accrued,r.hundredths],[800,4800]);
});
test('T08 distinguish skipped accrual from expired carryover',()=>{
 const r=ptoProjection({...snapshot,balance:78,max:80,carry:40,projectDate:'2027-01-01'});
 assert.deepEqual(r.ledger.map(x=>[x.date,x.skipped,x.expired,x.closing]),[['2026-12-31',600,0,8000],['2027-01-01',0,4000,4000]]);
 assert.deepEqual([r.capLost,r.carryLost,r.hundredths],[600,4000,4000]);
});
test('T09 clock out after eight hours and lunch',()=>{
 assert.equal(clockOut({start:'08:00',targetHours:8,targetMinutes:0,mealMinutes:30}).time,'16:30');
});
test('T10 five-minute overlap blocks totals',()=>{
 const r=calculate(card([work(0,'09:00','12:00'),work(0,'11:55','14:00')]));
 assert.deepEqual([r.valid,r.totalMinutes,r.grossCents],[false,null,null]);
 assert.match(r.errors[0].message,/5 minutes/);
});
test('T11 three 20-minute shifts earn ten dollars, without row rounding',()=>{
 const r=calculate(card(['09','10','11'].map(h=>work(0,h+':00',h+':20',{rate:'10'}))));
 assert.deepEqual([r.totalMinutes,r.grossCents],[60,1000]);
});
test('T12 hours-only exports retain sign-off and remove system pay and private notes',()=>{
 const c=card([work(0,'09:00','17:00',{rate:'123.45'})],{signature:'QA-SIGN',notes:'PRIVATE-NOTE',hideRate:true});
 const r=calculate(c);
 assert.equal(r.grossCents,null);
 const book=unpackXlsx(filledTimesheetXlsx(c,r));
 const csv=createCsv(c,r),print=createPrint(c,r);
 for(const text of [csv,print,book.text])assert.match(text,/QA-SIGN/);
 for(const text of [csv,print,book.text,wordReport(c,r)])assert.doesNotMatch(text,/PRIVATE-NOTE|123\.45|987\.60|Hourly rate|Estimated gross|Weighted regular rate|<f[ >]/i);
 assert.match(csv,/8:00/);assert.match(print,/8:00/);assert.match(book.sheet,/<v>480<\/v>/);
});
