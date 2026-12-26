import test from 'node:test';
import assert from 'node:assert/strict';
import {blankTimesheetXlsx,filledTimesheetXlsx,manualReport,overtimeXlsx} from '../src/core/xlsx.mjs';
import {timecard} from '../src/core/time.mjs';
import {overtimeWorksheet} from '../src/core/forms.mjs';
import {unpackXlsx,numeric} from '../scripts/xlsx-witness.mjs';

test('two blank templates are deterministic, distinct, editable, and hours-only',()=>{
 for(const days of [7,14]){
  const b=blankTimesheetXlsx(days),{sheet,text,styles}=unpackXlsx(b);
  assert.deepEqual(b,blankTimesheetXlsx(days));
  assert.equal((sheet.match(/COUNTA\(/g)||[]).length,days);
  assert.equal((sheet.match(/COUNTIF\(/g)||[]).length,days===7?1:3);
  assert.match(sheet,/dataValidations.*C7.*C11:D/);
  assert.match(sheet,/Period total/);
  assert.match(sheet,/COUNTIF\(H11:H(?:17|24),&quot;CHECK&quot;\)&gt;0,&quot;CHECK&quot;,IF\(COUNT/);
  assert.match(sheet,new RegExp('conditionalFormatting sqref="H11:H'+(days===7?18:27)+'"'));
  assert.match(styles,/<dxfs count="1">/);
  assert.match(sheet,/<cfRule type="expression" dxfId="0" priority="1"><formula>H11=&quot;CHECK&quot;<\/formula>/);
  assert.ok(sheet.indexOf('<conditionalFormatting')<sheet.indexOf('<dataValidations'));

  assert.doesNotMatch(text,/Rate USD|Estimate USD|numFmtId="168"|hypERlink/i);
  assert.match(sheet,/<worksheet xmlns="http:\/\/schemas[.]openxmlformats[.]org\/spreadsheetml\/2006\/main">/);
  assert.match(sheet,/<f>IFERROR\(IF\(AND\(ISNUMBER\(\$C\$7\)/);
  assert.match(styles,/mm\/dd\/yyyy/);
  if(days===14){assert.match(sheet,/COUNTIF\(H11:H17/);assert.match(sheet,/COUNTIF\(H18:H24/);}
 }
 assert.throws(()=>blankTimesheetXlsx(31),/weekly or biweekly/i);
});
test('blank templates check both valid adjacent shifts even across the biweekly divider',()=>{
 const decode=s=>s.replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&quot;','"');
 for(const days of [7,14]){
  const {sheet,text}=unpackXlsx(blankTimesheetXlsx(days));
  const get=(r)=>decode(sheet.match(new RegExp('<c r="H'+r+'"[^>]*><f>([^<]+)</f>'))[1]);
  const first=11,last=10+days;
  for(let row=first;row<=last;row++){
   const formula=get(row);
   assert.ok(formula.length<8192,'Excel cell formula length limit');
   assert.doesNotMatch(formula,/H\d+/,'neighbor checks never depend on net-minute results');
   for(const [a,b] of [[row-1,row],[row,row+1]]){
    const date='B'+a+'+1=B'+b;
    if(a<first||b>last){assert.ok(!formula.includes(date));continue;}
    const other=a===row?b:a;
    assert.ok(formula.includes('IFERROR(AND(NOT(OR(NOT(ISNUMBER(B'+other+')),COUNT(C'+other+':D'+other+')<>2'));
    assert.ok(formula.includes(date+',OR(D'+a+'<C'+a+',AND(D'+a+'=C'+a+',N(F'+a+')=1)),ROUND(C'+b+'*1440,0)<ROUND(D'+a+'*1440,0)),FALSE)'));
   }
  }
  assert.match(text,/including shift overlaps/);
  if(days===14){
   assert.ok(get(17).includes('B17+1=B18'));
   assert.ok(get(18).includes('B17+1=B18'));
  }
 }
});
const iso='2026-12-07', r={date:iso,in:'08:00',out:'17:30',meal:'30',rate:'8123.45',project:'Job & =pilot'};
const fixture={mode:'weekly',start:iso,weekAt:'00:00',timeMode:'wall',zone:'America/New_York',rows:[r],showProject:true,hideRate:false,company:' \t=4+4 中文 🧭 <test> _x0041_ \u0000',employee:'Employee',department:'Dept',signature:'Fictional signer',notes:'PRIVATE-RAW-MANUAL-NOTE',federalOvertime:true,dataId:'PRIVATE-ID-SENTINEL',secret:'PRIVATE-UNRELATED-KEY'};
const work=timecard(fixture.rows,{weekStart:iso,periodDays:7,federalOvertime:true});
test('the filled export takes exact engine totals, types values and cannot convert user prose to formulas',()=>{
 const {sheet,text}=unpackXlsx(filledTimesheetXlsx(fixture,work));
 assert.match(sheet,/>Date</); assert.match(sheet,/<c r="B11" s="5" t="n"><v>46363<\/v>/);
 assert.match(sheet,/<c r="D11" s="6" t="n"><v>0[.]3333333333333333<\/v>/);
 assert.match(sheet,/<c r="N11" s="10" t="n"><v>8123[.]45<\/v>/);
 numeric(sheet,'Pre-tax estimate USD',73111.05);
 assert.match(sheet,/ t="inlineStr"><is><t xml:space="preserve"> \t=4\+4 中文 🧭 &lt;test&gt; _x005F_x0041_ �<\/t>/u);
 assert.doesNotMatch(text,/<f>|PRIVATE-ID-SENTINEL|PRIVATE-UNRELATED-KEY/);
 assert.match(sheet,/Fictional signer|PRIVATE-RAW-MANUAL-NOTE/);
 const bad='Begin\u0001\ud800End\r\n下一行\t中文🧭';
 const safe=unpackXlsx(filledTimesheetXlsx({...fixture,employee:bad},work));
 assert.match(safe.sheet,/>Begin��End&#13;\n下一行\t中文🧭<\/t>/u);
 assert.ok(!safe.sheet.includes('\u0001'));
 assert.doesNotMatch(safe.sheet,/<f>/);
 assert.throws(()=>filledTimesheetXlsx({...fixture,employee:{f:'1+1'}},work),/Unsupported value/);
});
test('time-only workbook is a hard whitelist, not hidden cells and sheets; rejects invalid output',()=>{
 const input={...fixture,hideRate:true}, {sheet,text}=unpackXlsx(filledTimesheetXlsx(input,work));
 assert.match(sheet,/Fictional signer/);
 assert.match(sheet,/Job &amp; =pilot/);
 numeric(sheet,'Worked',540);
 assert.doesNotMatch(text,/<f>|8123[.]45|73111[.]05|Hourly rate|Estimate USD|numFmtId="168"|PRIVATE-|hidden/i);
 assert.throws(()=>filledTimesheetXlsx(input,{...work,valid:false}),/valid shift/);
 assert.throws(()=>filledTimesheetXlsx(input,{...work,lines:[]}),/valid shift/);
});
test('manual worksheet exports only the report projection with no amount math in the XLSX',()=>{
 const rows=[{date:iso,hours:'3',minutes:'0',rate:'20',multiplier:10,description:'@SUM(1,2) 通信'},{date:iso,hours:'2',minutes:'0',rate:'20',multiplier:15,description:'Evening'},{date:iso,hours:'1',minutes:'0',rate:'20',multiplier:20,description:'Offered premium'}];
 const result=overtimeWorksheet(rows);
 assert.equal(result.cents,16000);
 const paid=unpackXlsx(overtimeXlsx(manualReport(rows,result,true)));
 numeric(paid.sheet,'Pre-tax estimate USD',160);
 assert.match(paid.sheet,/ t="inlineStr"><is><t xml:space="preserve">@SUM\(1,2\) 通信/);
 const only=manualReport(rows,result,false),{text,sheet}=unpackXlsx(overtimeXlsx(only));
 assert.deepEqual(Object.keys(only.lines[0]),['date','description','minutes']);
 assert.doesNotMatch(text,/<f>|USD|Multiplier|numFmtId="168"|<v>160<\/v>/i);
 numeric(sheet,'Total worked',360);
 assert.throws(()=>manualReport(rows,{...result,valid:false}),/valid pay line/);
});

import {overtimeCsv,overtimePrint} from '../src/core/overtime-export.mjs';
test('time-only manual reports exclude pay and keep the signature across all formats',()=>{
 const rows=[{date:iso,description:'<task>',hours:'2',minutes:'0',rate:'918.25',multiplier:'20'}];
 const result=overtimeWorksheet(rows);
 const book=unpackXlsx(overtimeXlsx(manualReport(rows,result,false)));
 for(const output of [book.text,overtimeCsv(rows,result,true),overtimePrint(rows,result,true)]){
   assert.match(output,/Supervisor signature/);
   assert.doesNotMatch(output,/918[.]25|1836[.]50|multiplier|USD|Hourly rate/i);
 }
 assert.match(overtimePrint(rows,result,true),/&lt;task&gt;/);
});
test('daily snapshots disclose partial coverage in either pay mode',()=>{
 const daily=timecard([r],{weekStart:iso,periodDays:1,federalOvertime:true});
 for(const hideRate of [true,false]){
  const {sheet}=unpackXlsx(filledTimesheetXlsx({...fixture,mode:'daily',hideRate},daily));
  assert.match(sheet,/Partial workweek coverage/);
  numeric(sheet,'Worked',540);
 }
});

test('100 shifts and 100 manual lines export without leaking hidden rates',()=>{
 const clock=i=>'0'+Math.floor(i/60)+':'+String(i%60).padStart(2,'0');
 const start='2026-12-14';
 const rows=Array.from({length:100},(_,i)=>({date:start,in:clock(i),out:clock(i+1),rate:'87.65'}));
 const result=timecard(rows,{weekStart:start,periodDays:7});
 assert.equal(result.totalMinutes,100);
 const card={start,mode:'weekly',weekAt:'00:00',rows,employee:'=4+4 中文',signature:'Witness',hideRate:true};
 const {text}=unpackXlsx(filledTimesheetXlsx(card,result));
 assert.match(text,/Witness/);
 assert.doesNotMatch(text,/87\.65|USD|gross|<f>|hidden|externalLink/i);
 assert.throws(()=>timecard([...rows,rows[0]],{weekStart:start}),/100/);
 const lines=rows.map((r,i)=>({...r,date:'2026-12-'+(14+Math.floor(i/20)),hours:'1',multiplier:'15',description:'=1+2'}));
 const work=overtimeWorksheet(lines);
 assert.equal(work.minutes,6000);
 assert.doesNotMatch(unpackXlsx(overtimeXlsx(manualReport(lines,work,false))).text,/87\.65|USD|<f>/);
 assert.throws(()=>overtimeWorksheet([...lines,lines[0]]),/100/);
});


test('filled XLSX documents resolved repeated punches without turning dates and punches into text or revealing pay',()=>{
 const date='2026-11-01',zone='America/New_York',mode='elapsed',base={start:date,mode:'daily',timeMode:mode,zone,notes:'PRIVATE-DST-REVIEW',signature:'Synthetic approver',showProject:false};
 const source={date,in:'01:45',out:'01:15',startFold:'earlier',endFold:'later',rate:'20'};
 const check=(rows,opts={})=>{
  const cfg={weekStart:date,periodDays:1,zone,mode,...opts}, result=timecard(rows,cfg);
  return {result,...base,start:cfg.weekStart,timeMode:cfg.mode,rows};
 };
 const row=(sheet,n)=>sheet.match(new RegExp('<row r="'+n+'" [^>]*>(.*?)</row>','s'))[1];
 const fill=(input,hideRate)=>unpackXlsx(filledTimesheetXlsx({...input,hideRate},input.result));
 const first=check([source,{date,in:'22:00',out:'06:00',rate:'20'}]);
 for(const hideRate of [false,true]){
  const {sheet,text}=fill(first,hideRate),fold=row(sheet,11),ordinary=row(sheet,12);
  assert.match(fold,/<c r="B11" s="5" t="n"><v>46327<\/v>/);
  assert.match(fold,/<c r="D11" s="6" t="n"><v>0[.]07291666666666667<\/v>/);
  assert.match(fold,/<c r="E11" s="6" t="n"><v>0[.]052083333333333336<\/v>/);
  assert.doesNotMatch(fold,/<c r="F11"/);
  assert.match(fold,/<c r="L11" s="21" t="inlineStr"><is><t xml:space="preserve">Elapsed\nIn: first\n\(UTC-04:00\)\nOut: second\n\(UTC-05:00\)<\/t>/);
  assert.match(ordinary,/<c r="F12" t="inlineStr"><is><t xml:space="preserve">Yes<\/t>/);
  assert.doesNotMatch(ordinary,/UTC-|first|second/);
  numeric(sheet,'Worked',510);
  assert.match(sheet,/Synthetic approver/);
  if(hideRate)assert.doesNotMatch(text,/USD|numFmtId="168"|PRIVATE-DST-REVIEW/);
  else {numeric(sheet,'Pre-tax estimate USD',170);assert.match(sheet,/PRIVATE-DST-REVIEW/);}
 }
 const sameClock=check([{...source,in:'01:30',out:'01:30'}]);
 assert.equal(sameClock.result.totalMinutes,60);
 assert.match(row(fill(sameClock,true).sheet,11),/In: first[\s\S]*UTC-04:00[\s\S]*Out: second[\s\S]*UTC-05:00/);
 const onlyOut=check([{...source,date:'2026-10-31',in:'22:00',out:'01:15'}],{weekStart:'2026-10-31'});
 assert.equal(onlyOut.result.totalMinutes,255);
 const outRow=row(fill(onlyOut,true).sheet,11);
 assert.match(outRow,/Next day|>Yes</);
 assert.match(outRow,/Out: second[\s\S]*UTC-05:00/);
 assert.doesNotMatch(outRow,/In: first/);
 const onlyIn=check([{...source,in:'01:15',out:'02:15',startFold:'later'}]);
 assert.equal(onlyIn.result.totalMinutes,60);
 const inRow=row(fill(onlyIn,true).sheet,11);
 assert.match(inRow,/In: second[\s\S]*UTC-05:00/);
 assert.doesNotMatch(inRow,/Out: second/);
 const normal={...source,in:'08:00',out:'10:00'};
 for(const input of [check([normal]),check([normal],{mode:'wall'})]){
  const plain=row(fill(input,true).sheet,11);
  assert.doesNotMatch(plain,/UTC[-+]|In: first|Out: second/);
  assert.match(plain,/>Wall clock<|>Elapsed</);
 }
 const reverse=check([{...source,startFold:'later',endFold:'earlier'}]);
 assert.equal(reverse.result.valid,false);
 assert.throws(()=>fill(reverse,true),/valid shift/);
});

test('repeated paid-card and time-only meal starts record the resolved occurrence',()=>{
 const date='2026-11-01',zone='America/Toronto';
 const rows=[{date,in:'00:30',out:'03:00',meal:'20',mealStart:'01:10',mealFold:'later',rate:'20'}];
 const result=timecard(rows,{weekStart:date,periodDays:7,mode:'elapsed',zone});
 assert.equal(result.totalMinutes,190);
 for(const hideRate of [false,true]){
  const {sheet,text}=unpackXlsx(filledTimesheetXlsx({mode:'weekly',start:date,timeMode:'elapsed',zone,rows,hideRate},result));
  assert.match(sheet,/Meal start: second\s+\(UTC-05:00\)/);
  numeric(sheet,'Worked',190);
  assert.doesNotMatch(sheet,/<f>/);
  if(hideRate)assert.doesNotMatch(text,/Hourly rate|Estimate USD|numFmtId="168"/);
 }
});
