import test from 'node:test';
import assert from 'node:assert/strict';
import {fastTime,pasteRows,applyMeal,compareWeeks,weekend} from '../src/core/grid.mjs';
import {calculateStoredTimecard,addDays} from '../src/core/time.mjs';
import {ptoProjection} from '../src/core/forms.mjs';
const start='2026-12-14',blank=i=>({date:addDays(start,i),kind:'work',in:'',out:'',meal:''});
const card={start,mode:'biweekly',timeMode:'wall',weekAt:'00:00',federalOvertime:true,rows:[blank(0),blank(1)]};
test('compact clocks support AM/PM and reject clock ambiguity',()=>{
 assert.deepEqual(['900','830','1730','9am','5:30pm','12am','12pm'].map(fastTime),['09:00','08:30','17:30','09:00','17:30','00:00','12:00']);
 for(const s of ['24:00','2360','8.5','13pm','0am','=1'])assert.throws(()=>fastTime(s));
});
test('paste is atomic and accepts an explicit date and a header',()=>{
 const x=pasteRows('Date\tIn\tOut\tMeal\r\n2026-12-15\t8am\t1630\t30',card.rows,0);
 assert.equal(x[1].out,'16:30');
 assert.throws(()=>pasteRows('830\t1730\n800\t1700',x,0));
 assert.equal(x[0].in,'');
 assert.throws(()=>pasteRows('8am\t5pm\n9am\t=1',card.rows,0));
 assert.equal(card.rows[0].in,'');
 assert.equal(weekend('2026-12-20'),true);
});
test('deductions use gross duration and preserve explicit zero',()=>{
 const rows=pasteRows('22:00\t06:00\n10:00\t16:00\t0',card.rows,0);
 const x=applyMeal({...card,rows},new Set([0,1]),360,30);
 assert.equal(x.changed,1);assert.deepEqual(x.rows.map(r=>r.meal),['30','0']);
 assert.throws(()=>applyMeal({...card,rows:x.rows},new Set([0,1]),360,30));
 assert.equal(rows[0].meal,'');
});
test('comparison keeps boundary shifts out of the pay comparison and honors hidden wages',()=>{
 const data={...card,rows:[0,7].map(i=>({...blank(i),in:'08:00',out:'16:00',rate:'20'}))};
 const render=c=>compareWeeks(c,calculateStoredTimecard(c));
 assert.match(render(data),/Gross estimate/);
 assert.doesNotMatch(render({...data,hideRate:true}),/Gross|\$/);
 data.rows[0]={...data.rows[0],date:addDays(start,6),in:'22:00',out:'06:00'};
 assert.doesNotMatch(render(data),/Gross|Overtime/);
});
const plan={hireDate:'2026-01-01',balanceDate:'2026-12-31',projectDate:'2027-03-31',balance:'8',frequency:'monthly',annual:'120',goalHours:'18'};
test('target uses closing balance after leave and honors cap and opening day',()=>{
 assert.equal(ptoProjection({...plan,used:'4',usedDate:'2027-01-31'}).goalDate,'2027-02-28');
 assert.equal(ptoProjection({...plan,max:'17'}).goalDate,null);
 assert.equal(ptoProjection({...plan,balance:'18'}).goalDate,plan.balanceDate);
 assert.equal(ptoProjection({...plan,balanceDate:'2027-01-01',openingBasis:'plan-year-opening',balance:'20',carry:'8'}).goalDate,'2027-01-31');
});
test('target uses exact fractional credits rather than a rounded display',()=>{
 assert.equal(ptoProjection({...plan,balance:'0',annual:'2',goalHours:'0.17'}).goalDate,'2027-02-28');
});
