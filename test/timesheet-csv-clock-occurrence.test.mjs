import {test} from 'node:test';
import assert from 'node:assert/strict';
import {timecard} from '../src/core/time.mjs';
import {createCsv} from '../src/workbench.mjs';

const make=(mode,zone,start,rows,hideRate=true)=>({mode:'daily',timeMode:mode,zone,start,weekAt:'00:00',rows,hideRate});
const calculate=card=>timecard(card.rows,{weekStart:card.start,weekAt:card.weekAt,mode:card.timeMode,zone:card.zone,periodDays:1});
const ny='America/New_York',fall='2026-11-01';
const dataLine=(csv,date)=>csv.split('\r\n').find(line=>line.startsWith('"'+date+'","Worked"'));
const header=(csv)=>csv.split('\r\n').find(line=>line.startsWith('"Date","Entry type"'));

test('filled no-pay CSV keeps both punch fields and identifies genuine reversed-clock elapsed occurrences',()=>{
 const card=make('elapsed',ny,fall,[{date:fall,in:'01:45',out:'01:15',startFold:'earlier',endFold:'later',rate:'123.45'}]);
 const result=calculate(card),csv=createCsv(card,result);
 assert.deepEqual([result.valid,result.totalMinutes,result.grossCents,result.lines[0].isOvernight],[true,30,6173,false]);
 assert.equal(dataLine(csv,fall),'"2026-11-01","Worked","01:45","01:15","","0","0","0:30","0.50",""');
 assert.equal(header(csv),'"Date","Entry type","In","Out","Next day","Unpaid meal minutes","Paid rest minutes","Worked HH:MM","Worked decimal hours","Paid leave minutes"');
 assert.match(csv,/"Worked total minutes","30"/);
 assert.match(csv,/"Repeated clock entry 1","2026-11-01 · In 01:45: first occurrence \(UTC-04:00\); Out 01:15: second occurrence \(UTC-05:00\)"/);
 assert.doesNotMatch(csv,/123\.45|61\.73|Hourly rate|Estimated gross/);
 assert.equal(csv.charCodeAt(0),0xfeff);
});

test('CSV labels actual non-hour-offset repeated meal and punch, using the exported entry number',()=>{
 const day='2026-04-05';
 const card=make('elapsed','Australia/Lord_Howe',day,[{date:day,in:'01:45',out:'02:10',startFold:'earlier',meal:'15',mealStart:'01:35',mealFold:'later',rate:'12.00'}],false);
 const result=calculate(card),csv=createCsv(card,result);
 assert.deepEqual([result.valid,result.totalMinutes,result.grossCents],[true,40,800]);
 assert.match(csv,/"Repeated clock entry 1","2026-04-05 · In 01:45: first occurrence \(UTC\+11:00\); Meal start 01:35: second occurrence \(UTC\+10:30\)"/);
 assert.match(csv,/"Estimated gross USD","\$8\.00"/);
 assert.doesNotMatch(csv,/Out 02:10:/);
 const indexed={...card,rows:[{date:day},{date:day,kind:'leave',leaveMinutes:'30',rate:'12.00'},...card.rows]};
 const withLeave=calculate(indexed);
 assert.equal(withLeave.valid,true);
 assert.match(createCsv(indexed,withLeave),/"Repeated clock entry 2","2026-04-05/);
});

test('overnight CSV annotation marks the actual date of repeated Out and placed meal start',()=>{
 const day='2026-10-31';
 const card=make('elapsed',ny,day,[{date:day,in:'22:00',out:'01:45',endFold:'later',meal:'15',mealStart:'01:15',mealFold:'later'}]);
 const result=calculate(card),csv=createCsv(card,result);
 assert.deepEqual([result.valid,result.totalMinutes,result.lines[0].isOvernight],[true,270,true]);
 assert.match(dataLine(csv,day),/"22:00","01:45","Yes","15","0","4:30","4.50"/);
 assert.match(csv,/"Repeated clock entry 1","2026-10-31 · Out 01:45 on 2026-11-01: second occurrence \(UTC-05:00\); Meal start 01:15 on 2026-11-01: second occurrence \(UTC-05:00\)"/);
});

test('no CSV annotation for Wall clock or a non-repeated Elapsed time with a stale occurrence choice',()=>{
 const day='2026-11-02',row={date:day,in:'01:30',out:'02:30',startFold:'earlier',endFold:'later'};
 for(const mode of ['wall','elapsed']){
  const card=make(mode,ny,day,[row]);
  const csv=createCsv(card,calculate(card));
  const unselected={...card,rows:[{...row,startFold:'',endFold:''}]};
  assert.equal(csv,createCsv(unselected,calculate(unselected)));
  assert.doesNotMatch(csv,/Repeated clock entry/);
 }
});
