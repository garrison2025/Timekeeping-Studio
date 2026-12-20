import test from 'node:test';
import assert from 'node:assert/strict';
import {blankTemplate,workbook} from '../src/core/xlsx.mjs';
import {reportRows} from '../src/workbench.mjs';
import {timecard} from '../src/core/time.mjs';
import {safeCsvCell} from '../src/core/export.mjs';
import {overtimeWorksheet} from '../src/core/forms.mjs';
import {overtimeRows} from '../src/core/overtime-export.mjs';
const text=bytes=>Buffer.from(bytes).toString();
test('blank templates use whole minutes and block totals for incomplete shifts',()=>{
  for(const days of [7,14]){
    const xml=text(blankTemplate(days));
    assert.equal(xml.match(/<f>/g).length,2*(days+1));
    assert.ok(xml.includes('COUNTIF(F4:F'+(days+3)+',"Check")'));
    assert.ok(xml.includes('SUM(F4:F'+(days+3)+')'));
  }
});
test('100 shifts retain minutes and signature with no recoverable system pay fields',()=>{
  const clock=i=>'0'+Math.floor(i/60)+':'+String(i%60).padStart(2,'0');
  const start='2026-12-14';
  const rows=Array.from({length:100},(_,i)=>({date:start,in:clock(i),out:clock(i+1),rate:'87.65'}));
  const result=timecard(rows,{weekStart:start,periodDays:7});
  assert.equal(result.totalMinutes,100);
  const card={start,mode:'weekly',rows,employee:'=4+4 中文 & <x>',signature:'Witness',hideRate:true};
  const xml=text(workbook(reportRows(card,result)));
  assert.match(xml,/Witness/);
  assert.match(xml,/=4\+4 中文 &amp; &lt;x&gt;/);
  assert.doesNotMatch(xml,/87\.65|USD|gross|<f>|hidden|externalLink/i);
  assert.match(text(workbook(reportRows({...card,hideRate:false},result))),/87\.65/);
  assert.throws(()=>timecard([...rows,rows[0]],{weekStart:start}),/100/);
});
test('100 overtime lines keep numeric totals and literal descriptions',()=>{
  const rows=Array.from({length:100},()=>({date:'2026-12-14',hours:'1',rate:'20',multiplier:'15',description:'=1+2'}));
  const work=overtimeWorksheet(rows);
  const xml=text(workbook(overtimeRows(rows,work)));
  assert.match(xml,/<v>3000<\/v>/);
  assert.doesNotMatch(xml,/<f>/);
  assert.throws(()=>overtimeWorksheet([...rows,rows[0]]),/100/);
  assert.equal(safeCsvCell(-3),'"-3"');
  assert.ok(safeCsvCell('\u200e =2').startsWith('"\''));
});
