import test from 'node:test';
import assert from 'node:assert/strict';
import {weeklyPlan,convertBatch,readShifts} from '../src/core/planning.mjs';
import {overtimeWorksheet,ptoProjection} from '../src/core/forms.mjs';
import {canExportOvertime} from '../src/core/overtime-export.mjs';
import {calculateStoredTimecard} from '../src/core/time.mjs';

const row={date:'2026-12-25',hours:'16',minutes:'0',rate:'20',multiplier:'10'};
test('manual mixed lines count once per date across all tiers',()=>{
 const invalid=overtimeWorksheet([row,{...row,multiplier:15}]);
 assert.equal(invalid.cents,null);assert.equal(invalid.minutes,null);
 assert.equal(canExportOvertime(invalid),false);
 assert.deepEqual(invalid.errors.map(x=>x.index),[0,1]);
 const boundary=overtimeWorksheet([row,{...row,hours:8}]);
 assert.equal(boundary.minutes,1440);assert.match(boundary.warnings[0],/16 hours/);
 assert.equal(overtimeWorksheet([row,{...row,hours:8,minutes:1}]).valid,false);
 assert.equal(overtimeWorksheet([row,{...row,date:'2026-12-26'}]).minutes,1920);
});
test('valid split shifts with matching amounts warn without merging',()=>{
 const first={...row,hours:4,description:'Service'};
 const same=overtimeWorksheet([first,{...first,rate:'20.00',description:' service '}]);
 assert.match(same.warnings[0],/identical/);assert.equal(same.cents,16000);
 assert.match(overtimeWorksheet([first,{...first,multiplier:20}]).warnings[0],/different rates/);
});
test('end-of-day snapshot never applies leave a second time',()=>{
 const p={hireDate:'2025-01-01',balanceDate:row.date,projectDate:row.date,balance:'40',annual:'80',frequency:'monthly',used:'8'};
 for(const usedDate of ['',row.date])assert.throws(()=>ptoProjection({...p,usedDate}),/end of that date/);
 assert.equal(ptoProjection({...p,used:'0'}).hundredths,4000);
 assert.equal(ptoProjection({...p,projectDate:'2026-12-26'}).hundredths,3200);
});
const inputs={worked:'36:30',target:'40:00',start:'22:00',meal:'30',rate:'20',goal:'950',premium:true};
test('one workweek, across midnight and single-rate overtime goal',()=>{
 const [target,mark,goal]=weeklyPlan(inputs);
 assert.match(target,/3:30 left · 02:00 next day/);assert.match(mark,/02:00/);
 assert.match(goal,/45:00 total · 8:30 left · 07:00/);
 assert.match(weeklyPlan({...inputs,premium:false})[2],/47:30/);
 assert.match(weeklyPlan({...inputs,goal:'800.01'})[2],/40:01/);
 assert.match(weeklyPlan({...inputs,worked:'41:00'})[1],/1:00 over/);
 assert.throws(()=>weeklyPlan({...inputs,worked:'168:01'}));
 assert.throws(()=>weeklyPlan({...inputs,rate:'0'}));
});
test('batch totals use minutes rather than rounded row hours',()=>{
 const rows=convertBatch('20\n0:20\n20');
 assert.deepEqual(rows.at(-1),['Total','1:00','1.00']);
 assert.throws(()=>convertBatch('20\n8:70'),/Line 2/);
 assert.throws(()=>convertBatch('20\n'.repeat(501)));
});
test('local CSV only accepts typed fields, card rules reject overlaps and out-of-period dates',()=>{
 const prefix='\uFEFF"Date",In,Out,Meal,Rate\r\n';
 const text=prefix+'2026-12-25,22:00,06:30,30,20';
 const card={mode:'weekly',start:'2026-12-21',rows:readShifts(text)};
 assert.equal(calculateStoredTimecard(card).totalMinutes,480);
 assert.equal(calculateStoredTimecard({...card,rows:readShifts(text+'\n2026-12-26,06:00,10:00,0,20')}).valid,false);
 assert.equal(calculateStoredTimecard({...card,start:'2026-12-28'}).valid,false);
 for(const bad of [text.replace('Rate','Out'),text.replace(',20',',=20'),text.replace('22:00','26:00'),text.replace('Meal','Notes')])assert.throws(()=>readShifts(bad));
});

import {confirmedWorkOnly,longSplitDays} from '../src/core/time.mjs';
const cardFor=rows=>({mode:'weekly',start:'2026-12-21',rows});
test('first minute reaching displayed cents, deadline including break and target field feedback',()=>{
 const args={...inputs,worked:'0',goal:'10.20',rate:'20.39',start:'09:00',meal:'0'};
 assert.match(weeklyPlan(args)[2],/0:30 total .*09:30/);
 assert.match(weeklyPlan({...args,available:'0:30',meal:'1'})[2],/not enough/);
 assert.match(weeklyPlan({...inputs,worked:'167:30',target:'168:00',meal:'60'})[0],/not enough/);
 assert.throws(()=>weeklyPlan({...args,goal:'10.222'}),/weekly gross target/);
 assert.match(weeklyPlan({...inputs,rate:'20.39',goal:'815.60'})[2],/40:00 total/);
});
test('decimal batches are opt-in and rounded per duration',()=>{
 assert.deepEqual(convertBatch('8.25\n0.5',true).at(-1),['Total','8:45','8.75']);
 assert.throws(()=>convertBatch('8.25'));
 assert.throws(()=>convertBatch('168.001',true));
 assert.throws(()=>readShifts('\ndate,in,out\n2026-12-21,08:00,09:00'));
});
test('only an unplaced crossing meal allows confirmed work, never wages or other errors',()=>{
 const shift={date:'2026-12-27',in:'22:00',out:'06:00',meal:'30',rate:'20'};
 const result=calculateStoredTimecard(cardFor([shift]));
 assert.equal(confirmedWorkOnly(result),450);
 assert.equal(result.valid,false);assert.equal(result.grossCents,null);
 assert.equal(confirmedWorkOnly(calculateStoredTimecard(cardFor([shift,{...shift,out:''}]))),null);
 assert.equal(confirmedWorkOnly(calculateStoredTimecard(cardFor([shift,shift]))),null);
});
test('daily reviews split night shifts at local midnight, exclude paid leave, threshold is strict',()=>{
 const a={date:'2026-12-21',in:'22:00',out:'06:00'};
 const b={date:'2026-12-22',in:'07:00',out:'19:00'};
 const check=c=>longSplitDays(c,calculateStoredTimecard(c));
 assert.deepEqual(check(cardFor([a,b])),[{date:b.date,minutes:1080,shifts:[1,2]}]);
 assert.deepEqual(check(cardFor([a,{...b,out:'17:00'},{date:b.date,kind:'leave',leaveMinutes:'120'}])),[]);
 const spring={...cardFor([{...a,date:'2026-03-07'},{...b,date:'2026-03-08'}]),start:'2026-03-02',timeMode:'elapsed',zone:'America/New_York'};
 assert.equal(check(spring)[0].minutes,1020);
});
