import test from 'node:test';
import assert from 'node:assert/strict';
import {wordReport,createCsv,createPrint,planMondayFill} from '../src/workbench.mjs';
import {copyPlan} from '../src/core/store.mjs';
import {filledTimesheetXlsx} from '../src/core/xlsx.mjs';
import {addDays,calculateStoredTimecard} from '../src/core/time.mjs';
import {unpackXlsx} from '../scripts/xlsx-witness.mjs';

function reports(card){
  const result=calculateStoredTimecard(card);
  assert.equal(result.valid,true,JSON.stringify(result.errors));
  const order=result.lines.map(x=>x.index);
  const files=[wordReport(card,result),createCsv(card,result),createPrint(card,result),
    unpackXlsx(filledTimesheetXlsx(card,result)).sheet];
  assert.deepEqual(result.lines.map(x=>x.index),order);
  return files;
}
const start='2026-12-07';
const base={start,mode:'weekly',weekAt:'00:00',timeMode:'wall',zone:'America/New_York',showProject:true,hideRate:false};
const shift=(date,a,b,project)=>({date,kind:'work',in:a,out:b,project,rate:'20'});
test('all four reports group split shifts by work date and resolved start without changing input order',()=>{
  const rows=[shift('2026-12-08','09:00','10:00','job-C'),shift(start,'13:00','17:00','job-B'),shift(start,'09:00','12:00','job-A')];
  const before=structuredClone(rows);
  for(const hideRate of [false,true])for(const file of reports({...base,hideRate,rows}))
    assert.deepEqual(file.match(/job-[ABC]/g),['job-A','job-B','job-C']);
  assert.deepEqual(rows,before);
});
test('first 01:40 precedes second 01:10 during fall back in every report',()=>{
  const date='2026-11-01',rows=[
    {...shift(date,'01:10','01:20','job-B'),startFold:'later',endFold:'later'},
    {...shift(date,'01:40','01:50','job-A'),startFold:'earlier',endFold:'earlier'}];
  for(const file of reports({...base,timeMode:'elapsed',start:date,rows}))
    assert.deepEqual(file.match(/job-[AB]/g),['job-A','job-B']);
});
for(const days of [7,14])test('next period retains all split shifts and '+days+' consecutive calendar slots',()=>{
  const card={...base,mode:days===7?'weekly':'biweekly',rows:Array.from({length:days},(_,i)=>({date:addDays(start,i),kind:'work'}))};
  card.rows[0]=shift(start,'13:00','17:00','job-B');
  card.rows.push(shift(start,'09:00','12:00','job-A'));
  card.rows=planMondayFill(card,'both').rows;
  const {candidate,shifts}=copyPlan(card,'next-period',true);
  assert.equal(shifts.length,10);
  assert.deepEqual(candidate.rows.slice(0,days).map(r=>r.date),Array.from({length:days},(_,i)=>addDays(start,days+i)));
  assert.equal(candidate.rows[0].in,'09:00');
  assert.equal(candidate.rows[days].in,'13:00');
  assert.equal(calculateStoredTimecard(candidate).grossCents,70000);
});
test('a full 100-shift card never drops paid work to make space for calendar placeholders',()=>{
  const clock=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
  const rows=Array.from({length:100},(_,i)=>shift(start,clock(i*5),clock(i*5+5),''));
  const {candidate}=copyPlan({...base,rows},'full');
  assert.equal(candidate.rows.length,100);
  assert.equal(calculateStoredTimecard(candidate).totalMinutes,500);
});
