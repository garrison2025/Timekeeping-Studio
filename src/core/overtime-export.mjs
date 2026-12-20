import {csvFromRows} from './export.mjs';
import {hhmm,money,rateCents} from './time.mjs';

export const canExportOvertime=work=>Boolean(work?.valid&&work.lines.length);
const estimateNote='This manual estimate uses only the multipliers entered. It does not determine eligibility, add another premium, or calculate taxes.';
const roundingNote='The total is rounded once from unrounded amounts, so it can differ from the sum of displayed line estimates.';
const moneyCell=cents=>(cents/100).toFixed(2);
const esc=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const description=value=>String(value??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,'');
const csvDescription=value=>/^[\p{Cc}\p{Cf}\s]*[=+\-@＝＋－＠]/u.test(value)?"'"+value:value;
const lines=(rows,work)=>work.lines.map(({index,mins,cents})=>{
  const r=rows[index];return {date:r.date,description:description(r.description),mins,cents,rate:rateCents(r.rate),multiplier:Number(r.multiplier)/10};
});

export function overtimeCsv(rows,work){
  return csvFromRows(overtimeRows(rows,work,true));
}

export function overtimeRows(rows,work,csv=false){
  if(!canExportOvertime(work))throw new RangeError('A valid manual worksheet is required.');
  const amount=csv?moneyCell:cents=>cents/100;
  return [
    ['Date','Description','Worked minutes','Hourly rate USD','Manual multiplier','Line estimate USD'],
    ...lines(rows,work).map(line=>[line.date,csv?csvDescription(line.description):line.description,line.mins,amount(line.rate),line.multiplier,amount(line.cents)]),
    ['','Total estimate before deductions',work.minutes,'','',amount(work.cents)],
    ['','Rounding',roundingNote,'','',''],['','Scope',estimateNote,'','','']
  ];
}

export function overtimePrint(rows,work){
  if(!canExportOvertime(work))return '<h1>Worksheet not ready to print</h1><p>Complete at least one valid pay line and correct any flagged entries.</p>';
  const header=['Date','Description','Worked','Hourly rate','Multiplier','Line estimate'];
  const body=lines(rows,work).map(line=>[line.date,line.description,hhmm(line.mins),money(line.rate),line.multiplier+'×',money(line.cents)]);
  return '<h1>Manual overtime worksheet</h1><p>'+esc(estimateNote)+'</p><table><thead><tr>'+
    header.map(label=>'<th scope="col">'+esc(label)+'</th>').join('')+'</tr></thead><tbody>'+
    body.map(row=>'<tr>'+row.map(cell=>'<td>'+esc(cell)+'</td>').join('')+'</tr>').join('')+'</tbody></table>'+
    '<section class="print-totals"><h2>Worksheet total</h2><p>Worked: '+esc(hhmm(work.minutes))+' · Estimated before deductions: '+esc(money(work.cents))+'</p><p>'+esc(roundingNote)+'</p></section>';
}
