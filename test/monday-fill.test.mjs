import test from 'node:test';
import assert from 'node:assert/strict';
import {planMondayFill,createCsv} from '../src/workbench.mjs';
import {addDays,calculateStoredTimecard} from '../src/core/time.mjs';

function blank(start='2026-12-07'){
  return {start,mode:'biweekly',timeMode:'wall',weekAt:'00:00',federalOvertime:true,
    rows:Array.from({length:14},(_,i)=>({date:addDays(start,i),kind:'work'}))};
}
function split(card,index){
  Object.assign(card.rows[index],{in:'09:00',out:'12:00',rate:'20',project:'A'});
  card.rows.push({...card.rows[index],in:'13:00',out:'17:00',project:'B'});
}

test('second Monday fills both punches per day, including pay and projects, exactly once',()=>{
  const card=blank();
  split(card,7);
  card.showProject=true;
  const saved=structuredClone(card);
  const {rows}=planMondayFill(card,'both');
  assert.deepEqual(card,saved);
  assert.equal(rows.length,19);
  for(let i=7;i<12;i++)assert.deepEqual(rows.filter(r=>r.date===rows[i].date).map(r=>r.project),['A','B']);
  const filled={...card,rows};
  const result=calculateStoredTimecard(filled);
  assert.equal(result.totalMinutes,2100);
  assert.equal(result.grossCents,70000);
  assert.match(createCsv(filled,result),/\$700\.00/);
  assert.equal(planMondayFill(filled,'both').rows,undefined);
});
test('first and second Monday stay independent and existing details or leave protect the entire day',()=>{
  const card=blank();
  split(card,0);
  split(card,7);
  card.rows[1].meal='0';
  card.rows[2]={date:card.rows[2].date,kind:'leave',leaveMinutes:'480',rate:'20'};
  card.rows.push({...card.rows[3]});
  const {rows}=planMondayFill(card,'0');
  assert.deepEqual(rows.slice(1,3),card.rows.slice(1,3));
  assert.equal(rows.length,card.rows.length+1);
  assert.equal(rows[8].in,undefined);
  assert.equal(rows[3].in,'09:00');
  assert.equal(rows[16].in,'13:00');
});
test('non-Monday period copies only following in-period weekdays, even across the year boundary',()=>{
  const card=blank('2026-12-23');
  split(card,5);
  split(card,12);
  const {rows}=planMondayFill(card,'1');
  assert.equal(rows[6].in,undefined);
  assert.equal(rows[13].date,'2027-01-05');
  assert.equal(rows[13].in,'09:00');
  assert.equal(rows.at(-1).date,'2027-01-05');
  assert.equal(rows.length,17);
});
test('an incomplete or overlapping second shift or insufficient space prevents a partial fill',()=>{
  for(const [change,expected] of [
    [c=>{c.rows.at(-1).out='';},/finish both punches/],
    [c=>{c.rows.at(-1).in='11:55';},/Overlaps/],
    [c=>{while(c.rows.length<98)c.rows.push({...c.rows[13]});},/100 shifts/]
  ]){
    const card=blank();
    split(card,0);
    split(card,7);
    change(card);
    const saved=structuredClone(card);
    assert.throws(()=>planMondayFill(card,'both'),expected);
    assert.deepEqual(card,saved);
  }
});
