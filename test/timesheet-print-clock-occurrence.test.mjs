import {test} from 'node:test';
import assert from 'node:assert/strict';
import {timecard} from '../src/core/time.mjs';
import {createCsv,createPrint} from '../src/workbench.mjs';

const make=(date,row,extra={})=>({mode:'daily',start:date,weekAt:'00:00',timeMode:'elapsed',zone:'America/New_York',
  hideRate:true,showProject:false,signature:'Signed fictional copy',notes:'PRIVATE-NOTE invoice $805.37',rows:[{date,rate:'123.45',...row}],...extra});
const calculate=c=>timecard(c.rows,{weekStart:c.start,weekAt:c.weekAt,mode:c.timeMode,zone:c.zone,periodDays:1,timeOnly:c.hideRate});

test('print disambiguates reversed same-day punches without changing original cells, private fields or meaning',()=>{
 const c=make('2026-11-01',{in:'01:45',out:'01:15',startFold:'earlier',endFold:'later',meal:'0',paidBreak:'0'});
 const result=calculate(c),html=createPrint(c,result);
 const [line]=result.lines;
 assert.deepEqual([result.valid,result.totalMinutes,line.isOvernight,result.grossCents],[true,30,false,null]);
 assert.match(html,/<td>01:45<\/td><td>01:15<\/td>/);
 assert.match(html,/<td>0:30 · 0\.50 h<\/td>/);
 assert.match(html,/<h2>Repeated clock times<\/h2><ul><li><b>Entry 1:<\/b> 2026-11-01 · In 01:45: first occurrence \(UTC-04:00\); Out 01:15: second occurrence \(UTC-05:00\)/);
 assert.match(html,/Supervisor signature: Signed fictional copy/);
 assert.doesNotMatch(html,/PRIVATE-NOTE|123\.45|805\.37|Hourly rate|Estimated gross/);
 assert.match(createCsv(c,result),/"Repeated clock entry 1","2026-11-01 · In 01:45: first occurrence \(UTC-04:00\); Out 01:15: second occurrence \(UTC-05:00\)"/);
});

test('repeated Out and meal print an actual next date; non-hour offsets and entry number include the visible leave row',()=>{
 const overnight=make('2026-10-31',{in:'22:00',out:'01:45',endFold:'later',meal:'15',mealStart:'01:15',mealFold:'later'});
 const html=createPrint(overnight,calculate(overnight));
 assert.match(html,/<td>01:45 \(\+1 day\)<\/td>/);
 assert.match(html,/Out 01:45 on 2026-11-01: second occurrence \(UTC-05:00\); Meal start 01:15 on 2026-11-01: second occurrence \(UTC-05:00\)/);
 const day='2026-04-05';
 const card=make(day,{}, {zone:'Australia/Lord_Howe',hideRate:false,rows:[{date:day},
   {date:day,kind:'leave',leaveMinutes:'30',rate:'12.00'},{date:day,in:'01:45',out:'02:10',startFold:'earlier',meal:'15',mealStart:'01:35',mealFold:'later',rate:'12.00'}]});
 const result=calculate(card), paid=createPrint(card,result);
 assert.deepEqual([result.valid,result.totalMinutes,result.leaveMinutes,result.grossCents],[true,40,30,1400]);
 assert.match(paid,/<b>Entry 2:<\/b> 2026-04-05 · In 01:45: first occurrence \(UTC\+11:00\); Meal start 01:35: second occurrence \(UTC\+10:30\)/);
 assert.match(paid,/Estimated gross, before deductions:<\/b> \$14\.00/);
 assert.doesNotMatch(paid,/Out 02:10:/);
});

test('ordinary elapsed, wall clock, and rejected input do not print a false or stale repeated note',()=>{
 const punches={in:'01:30',out:'02:30',startFold:'earlier',endFold:'later',meal:'0',paidBreak:'0'};
 for(const c of [make('2026-11-02',punches),make('2026-11-01',punches,{timeMode:'wall'}),
   make('2026-11-01',{in:'01:45',out:'01:15',startFold:'earlier'})]){
  const result=calculate(c),html=createPrint(c,result);
  assert.doesNotMatch(html,/Repeated clock times|UTC-04:00|UTC-05:00/);
  if(!result.valid)assert.match(html,/Timesheet not available/);
 }
});
