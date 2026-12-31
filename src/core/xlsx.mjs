import {reportLines,addDays,clock,dayNumber,elapsedClockOccurrence,placedMealLabel,rateCents} from './time.mjs';

export const xlsxMime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const nspace='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const packageRel='http://schemas.openxmlformats.org/package/2006/relationships';
const officeRel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const xmlHead='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const utf8=new TextEncoder();
const xml=x=>String(x).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu,'\ufffd').replace(/_x([0-9A-Fa-f]{4})_/g,'_x005F_x$1_').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll('\r','&#13;');
const localCell=Symbol('worksheet cell');
const data=(v,s=0)=>({[localCell]:true,v,s});
function fx(f,s=0){return {[localCell]:true,f,s};} // Private: only literal app formulas and generated row positions can call this.
const S={base:0,title:1,sub:2,label:3,head:4,date:5,time:6,integer:7,hours:8,duration:9,currency:10,input:11,inputDate:12,inputTime:13,inputInt:14,note:15,total:16,totalHours:17,totalTime:18,totalCurrency:19,line:20,wrap:21};
const column=i=>String.fromCharCode(65+i);
const serial=d=>{const days=dayNumber(d);return days+(days<dayNumber('1900-03-01')?25568:25569);};
const dt=d=>d?data(serial(d),S.date):null;
const tm=v=>v==null||v===''?null:data(clock(v)/1440,S.time);
const m=i=>data(i,S.integer);
const hour=i=>data(i/60,S.hours);
const dur=i=>data(i/1440,S.duration);
const usd=c=>c==null?null:data(c/100,S.currency);
const wrapped=(value,width)=>({...data(value,S.wrap),height:Math.min(409,Math.max(14,String(value??'').split('\n').reduce((n,line)=>n+Math.max(1,Math.ceil([...line].length/width)),0)*14))});
const fmt=(id,code)=>'<numFmt numFmtId="'+id+'" formatCode="'+xml(code)+'"/>';
const font=(size,color,tag='')=>'<font>'+tag+'<sz val="'+size+'"/><color rgb="FF'+color+'"/><name val="Calibri"/><family val="2"/></font>';
const fill=color=>'<fill><patternFill patternType="solid"><fgColor rgb="FF'+color+'"/><bgColor indexed="64"/></patternFill></fill>';
const xf=(fontId=0,fillId=0,border=0,numFmt=0,align='')=>'<xf numFmtId="'+numFmt+'" fontId="'+fontId+'" fillId="'+fillId+'" borderId="'+border+'" xfId="0" applyAlignment="1"'+(numFmt?' applyNumberFormat="1"':'')+'><alignment vertical="center"'+align+'/></xf>';
const right=' horizontal="right"', center=' horizontal="center"', wrap=' wrapText="1"';
const styles=(withPay,checkStyle=false)=>xmlHead+'<styleSheet xmlns="'+nspace+'"><numFmts count="'+(withPay?6:5)+'">'+fmt(164,'mm/dd/yyyy')+fmt(165,'hh:mm')+fmt(166,'[h]:mm')+fmt(167,'0.00')+(withPay?fmt(168,'"$"#,##0.00'):'')+fmt(169,'0')+'</numFmts><fonts count="5">'+font(10,'223343')+font(14,'233B50','<b/>')+font(10,'233B50','<b/>')+font(10,'465B68','<i/>')+font(10,'233B50','<b/>')+'</fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+fill('F2F2F2')+fill('FFF4D8')+fill('E9F0F4')+'</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFBDCED7"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="22">'+[xf(),xf(1,0,1),xf(3),xf(2),xf(4,2,1,0,center),xf(0,0,0,164,right),xf(0,0,0,165,right),xf(0,0,0,169,right),xf(0,0,0,167,right),xf(0,0,0,166,right),(withPay?xf(0,0,0,168,right):xf()),xf(0,3),xf(0,3,0,164,right),xf(0,3,0,165,right),xf(0,3,0,169,right),xf(3,0,0,0,wrap),xf(2,4),xf(2,4,0,167,right),xf(2,4,0,166,right),(withPay?xf(2,4,0,168,right):xf(2,4)),xf(0,0,1),xf(0,0,0,0,wrap)].join('')+'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'+(checkStyle?'<dxfs count="1"><dxf><font><b/><color rgb="FF9C2F28"/></font><fill><patternFill><bgColor rgb="FFFFE9E5"/></patternFill></fill></dxf></dxfs>':'')+'</styleSheet>';
function cell(value,pos){
  if(value==null)return '';
  const desc=value?.[localCell]===true?value:{v:value};
  if(desc.v!=null&&!['string','number'].includes(typeof desc.v))throw new TypeError('Unsupported value in worksheet.');
  const style=desc.s?' s="'+desc.s+'"':'';
  if(desc.f!==undefined)return '<c r="'+pos+'"'+style+'><f>'+xml(desc.f)+'</f><v></v></c>';
  if(desc.v==null)return '<c r="'+pos+'"'+style+'/>';
  if(typeof desc.v==='number'){if(!Number.isFinite(desc.v))throw new Error('Invalid number in worksheet.');return '<c r="'+pos+'"'+style+' t="n"><v>'+desc.v+'</v></c>';}
  return '<c r="'+pos+'"'+style+' t="inlineStr"><is><t xml:space="preserve">'+xml(desc.v)+'</t></is></c>';
}
function sheet({widths,rows,head,validations='',merges=[],checkRange=''}){
  const last=column(widths.length);
  const body=rows.map((row,i)=>row==null?'':'<row r="'+(i+1)+'" ht="'+(i===1?23:Math.max(14,...row.map(c=>c?.height??14)))+'" customHeight="1">'+row.map((val,j)=>cell(val,column(j+1)+(i+1))).join('')+'</row>').join('');
  return xmlHead+'<worksheet xmlns="'+nspace+'"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:'+last+rows.length+'"/><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="'+head+'" topLeftCell="A'+(head+1)+'" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="B'+(head+1)+'" sqref="B'+(head+1)+'"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="14"/><cols>'+[2.83,...widths].map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('')+'</cols><sheetData>'+body+'</sheetData>'+(merges.length?'<mergeCells count="'+merges.length+'">'+merges.map(range=>'<mergeCell ref="'+range+'"/>').join('')+'</mergeCells>':'')+(checkRange?'<conditionalFormatting sqref="'+checkRange+'"><cfRule type="expression" dxfId="0" priority="1"><formula>H11=&quot;CHECK&quot;</formula></cfRule></conditionalFormatting>':'')+validations+'<pageMargins left="0.25" right="0.25" top="0.25" bottom="0.25" header="0" footer="0"/><pageSetup paperSize="1" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>';
}
const rel=(id,type,target)=>'<Relationship Id="'+id+'" Type="'+officeRel+'/'+type+'" Target="'+target+'"/>';
const relDoc=items=>xmlHead+'<Relationships xmlns="'+packageRel+'">'+items+'</Relationships>';
function packageFor(spec){
  const tab='Timesheet';
  const content=xmlHead+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>';
  const workbook=xmlHead+'<workbook xmlns="'+nspace+'" xmlns:r="'+officeRel+'"><workbookPr date1904="0"/><bookViews><workbookView activeTab="0"/></bookViews><sheets><sheet name="'+tab+'" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'+tab+'!$1:$'+spec.head+'</definedName><definedName name="_xlnm.Print_Area" localSheetId="0">'+tab+'!$B$2:$'+column(spec.widths.length)+'$'+spec.rows.length+'</definedName></definedNames><calcPr calcId="191029" calcMode="auto" fullCalcOnLoad="1" forceFullCalc="1" iterate="0"/></workbook>';
  return storedZip({'[Content_Types].xml':content,'_rels/.rels':relDoc(rel('rId1','officeDocument','xl/workbook.xml')),'xl/workbook.xml':workbook,'xl/_rels/workbook.xml.rels':relDoc(rel('rId1','worksheet','worksheets/sheet1.xml')+rel('rId2','styles','styles.xml')),'xl/styles.xml':styles(spec.withPay===true,Boolean(spec.checkRange)),'xl/worksheets/sheet1.xml':sheet(spec)});
}
// Minimal standard STORE-mode ZIP, bounded by six static package parts and 100 rows.
const cTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n;});
function crc32(bytes){let c=0xffffffff;for(const x of bytes)c=cTable[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function storedZip(parts){
  const local=[],directory=[];let location=0,indexSize=0,count=0;
  const make=(length,sig)=>{const b=new Uint8Array(length),d=new DataView(b.buffer),u=(i,v)=>d.setUint16(i,v,true),v=(i,n)=>d.setUint32(i,n,true);v(0,sig);return {b,u,v};};
  for(const [path,content] of Object.entries(parts)){
    const name=utf8.encode(path), bytes=utf8.encode(content), crc=crc32(bytes), length=bytes.length;
    const head=make(30,0x04034b50), idx=make(46,0x02014b50);
    head.u(4,20);head.u(6,0x800);head.u(12,33);head.v(14,crc);head.v(18,length);head.v(22,length);head.u(26,name.length);
    idx.u(4,20);idx.u(6,20);idx.u(8,0x800);idx.u(14,33);idx.v(16,crc);idx.v(20,length);idx.v(24,length);idx.u(28,name.length);idx.v(42,location);
    local.push(head.b,name,bytes);directory.push(idx.b,name);location+=30+name.length+length;indexSize+=46+name.length;count++;
  }
  const end=make(22,0x06054b50);end.u(8,count);end.u(10,count);end.v(12,indexSize);end.v(16,location);
  const out=new Uint8Array(location+indexSize+22);let offset=0;
  for(const buf of [...local,...directory,end.b]){out.set(buf,offset);offset+=buf.length;}return out;
}
const title=(t,w)=>[data(t,S.title),...Array(w-1).fill(data(null,S.line))];
const heads=cols=>cols.map(v=>data(v,S.head));
const label=(t,v)=>[data(t,S.label),v];
const tier=(row,b,e,caption)=>{
  const total='IF(COUNTIF(H'+b+':H'+e+',"CHECK")>0,"CHECK",IF(COUNT(H'+b+':H'+e+')=0,"",SUM(H'+b+':H'+e+')))';
  return [data(caption,S.total),null,null,null,null,null,fx(total,S.integer),fx('IF(ISNUMBER(H'+row+'),H'+row+'/1440,"")',S.totalTime),fx('IF(ISNUMBER(H'+row+'),H'+row+'/60,"")',S.totalHours)];
};
const signup=t=>label(t,data(null,S.input));
export function blankTimesheetXlsx(days){return formulaWorkbook(days,false);}
export function exampleTimesheetXlsx(days){return formulaWorkbook(days,true);}
export function exampleEndMinute(i){
  return i%7>=5?null:i===4?975:i===11?1140:1050;
}
function formulaWorkbook(days,example){
  if(days!==7&&days!==14)throw new RangeError('Choose a weekly or biweekly workbook.');
  const widths=[18,11,11,12,14,16,16,15,14], first=11, last=first+days-1, maxStart=serial('2099-12-31')-days+1;
  const rows=[null,title(days===7?'Weekly timesheet':'Biweekly timesheet',widths.length),[data('Timesheet',S.sub)],null,signup('Company'),signup('Employee'),label('Period start',data(null,S.inputDate)),[data('One shift per day. Enter time as hh:mm, unpaid meal as minutes. Out before In is next day.',S.sub)],[data('Set 24 h shift to 1 only for identical punches. Fix CHECK (including shift overlaps). Hours group by shift start date; no payroll.',S.sub)],heads(['Date','In','Out','Meal min','24 h shift','Project','Net minutes','Worked HH:MM','Decimal hours'])];
  const inOut=k=>'ROUND(MOD(D'+k+'-C'+k+',1)*1440,0)+IF(AND(C'+k+'=D'+k+',N(F'+k+')=1),1440,0)';
  function invalidRow(k){
    const span=inOut(k);
    return 'OR(NOT(ISNUMBER(B'+k+')),COUNT(C'+k+':D'+k+')<>2,MIN(C'+k+':D'+k+')<0,MAX(C'+k+':D'+k+')>=1,ABS(C'+k+'*1440-ROUND(C'+k+'*1440,0))>0.000001,ABS(D'+k+'*1440-ROUND(D'+k+'*1440,0))>0.000001,AND(E'+k+'<>"",NOT(ISNUMBER(E'+k+'))),N(E'+k+')<0,N(E'+k+')<>INT(N(E'+k+')),AND(F'+k+'<>"",NOT(ISNUMBER(F'+k+'))),AND(F'+k+'<>"",F'+k+'<>0,F'+k+'<>1),AND(N(F'+k+')=1,C'+k+'<>D'+k+'),'+span+'<=0,N(E'+k+')>='+span+')';
  }
  // Each row is one calendar date. An overlap can only come from a previous
  // row crossing midnight, including an explicit same-clock 24h shift.
  // Check both rows directly from inputs (no circular dependencies), so a
  // conflict across the biweekly divider suppresses both week totals.
  const overlaps=(a,b,other)=>'IFERROR(AND(NOT('+invalidRow(other)+'),B'+a+'+1=B'+b+
    ',OR(D'+a+'<C'+a+',AND(D'+a+'=C'+a+',N(F'+a+')=1)),ROUND(C'+b+'*1440,0)<ROUND(D'+a+'*1440,0)),FALSE)';
  for(let k=first;k<=last;k++){
    const span=inOut(k), checks=[invalidRow(k)];
    if(k>first)checks.push(overlaps(k-1,k,k-1));
    if(k<last)checks.push(overlaps(k,k+1,k+1));
    rows.push([fx('IFERROR(IF(AND(ISNUMBER($C$7),$C$7=INT($C$7),$C$7>=61,$C$7<='+maxStart+'),$C$7+'+(k-first)+',""),"")',S.date),data(null,S.inputTime),data(null,S.inputTime),data(null,S.inputInt),data(null,S.inputInt),data(null,S.input),fx('IFERROR(IF(COUNTA(C'+k+':G'+k+')=0,"",IF(OR('+checks.join(',')+'),"CHECK",'+span+'-N(E'+k+'))),"CHECK")',S.integer),fx('IF(ISNUMBER(H'+k+'),H'+k+'/1440,"")',S.duration),fx('IF(ISNUMBER(H'+k+'),H'+k+'/60,"")',S.hours)]);
  }
  if(example){
    rows[1]=title('EXAMPLE · '+(days===7?'Weekly':'Biweekly')+' timesheet',widths.length);
    rows[6][1]=data(serial('2027-01-04'),S.inputDate);
    for(let i=0;i<days;i++){
      const end=exampleEndMinute(i);
      if(end===null)continue;
      const row=rows[first-1+i];
      row[1]=data(9/24,S.inputTime);
      row[2]=data(end/1440,S.inputTime);
      row[3]=data(30,S.inputInt);
      row[5]=data('Studio',S.input);
    }
  }
  if(days===14){rows.push(tier(last+1,first,first+6,'Week 1'));rows.push(tier(last+2,first+7,last,'Week 2'));}
  rows.push(tier(rows.length+1,first,last,'Period total'),null,signup('Signature'),label('Sign-off date',data(null,S.inputDate)));
  const validation=(type,sqref,lo,hi)=>'<dataValidation type="'+type+'" operator="between" allowBlank="1" showErrorMessage="1" errorTitle="Check time entry" error="Use the input format described above." sqref="'+sqref+'"><formula1>'+lo+'</formula1><formula2>'+hi+'</formula2></dataValidation>';
  const validations='<dataValidations count="4">'+validation('date','C7',61,maxStart)+validation('decimal','C'+first+':D'+last,0,0.999999999)+validation('whole','E'+first+':E'+last,0,1439)+validation('whole','F'+first+':F'+last,0,1)+'</dataValidations>';
  return packageFor({widths,rows,head:10,validations,checkRange:'H'+first+':H'+(last+(days===14?3:1))});
}
const names={daily:'Daily',weekly:'Weekly',biweekly:'Biweekly'}, periods={daily:1,weekly:7,biweekly:14};
const invalidCard=()=>new Error('Complete a valid shift before creating a workbook.');
// Preserve numeric clock cells and report the resolved DST choice in the existing basis column.
function clockBasisCell(basis,card,row,line){
  if(line.leave)return basis;
  const labels=[];
  if(card.timeMode==='elapsed')for(const [label,choice,epoch] of [
    ['In',row.startFold,line.start],['Out',row.endFold,line.end],['Meal start',row.mealFold,line.mealStart],
  ]){
    if(choice!=='earlier'&&choice!=='later')continue;
    const occurrence=elapsedClockOccurrence(epoch,card.zone);
    if(!occurrence)continue;
    const [ordinal,offset]=occurrence.label.split(' occurrence ');
    labels.push(label+': '+ordinal,offset);
    if(occurrence.date!==row.date)labels.push(occurrence.date);
  }
  const meal=placedMealLabel(line,card.timeMode,card.zone);
  if(meal)labels.push(meal);
  return labels.length?wrapped([basis,...labels].join('\n'),10):basis;
}
export function filledTimesheetXlsx(card,result){
  if(!result?.valid||!result.lines.length||!Object.hasOwn(periods,card.mode))throw invalidCard();
  const showPay=card.hideRate===false, showProject=card.showProject===true;
  const widths=[15,13,10,10,12,13,14,16,14,15,13],cols=['Date','Entry','In','Out','Next day','Meal min','Paid rest min','Worked HH:MM','Decimal hours','Paid leave min','Clock basis'];
  if(showProject){widths.push(27);cols.push('Project / job / client');}
  if(showPay){widths.push(15);cols.push('Hourly rate USD');}
  const basis=card.timeMode==='elapsed'?'Elapsed':'Wall clock';
  const rows=[null,title(names[card.mode]+' timesheet',widths.length),[data('Timesheet',S.sub)],null,label('Company',card.company),label('Employee',card.employee),label('Department',card.department),[data('Period',S.label),dt(card.start),dt(addDays(card.start,periods[card.mode]-1))],label('Time basis',basis+(card.timeMode==='elapsed'?' · '+card.zone:'')),heads(cols)];
  for(const x of reportLines(result)){
    const s=card.rows[x.index];
    // This is an allowlist; e.g. no local IDs, revision, arbitrary keys or pay-dependent notes.
    rows.push([dt(s.date),x.leave?'Paid leave':'Worked',x.leave?null:tm(s.in),x.leave?null:tm(s.out),x.isOvernight?'Yes':null,x.leave?null:m(x.meal),x.leave?null:m(x.paidBreak),x.leave?null:dur(x.worked),x.leave?null:hour(x.worked),x.leave?m(x.leaveMinutes):null,clockBasisCell(basis,card,s,x),...(showProject?[wrapped(s.project,25)]:[]),...(showPay?[usd(x.rate)]:[])]);
  }
  rows.push(null,[data('Totals',S.total),data('Minutes',S.label),data('HH:MM',S.label),data('Decimal hours',S.label)],['Worked',m(result.totalMinutes),dur(result.totalMinutes),hour(result.totalMinutes)],['Paid leave',m(result.leaveMinutes),dur(result.leaveMinutes),hour(result.leaveMinutes)]);
  for(const w of result.weeks){
    const partial=result.partialWorkweeks?.some(p=>p.index===w.index);
    if(partial)rows.push([data('Partial workweek coverage. Only recorded shifts are included. Check other hours before relying on this estimate.',S.sub)]);
    rows.push([partial?'Partial week beginning':'Week beginning',dt(w.startDate),tm(w.startClock),hour(w.worked),...(card.federalOvertime?['OT minutes',m(w.overtime)]:[]),...(showPay&&w.gross!=null?['Estimate USD',usd(w.gross)]:[])]);
  }
  if(showPay&&result.grossCents!=null)rows.push([data('Pre-tax estimate USD',S.label),usd(result.grossCents)]);
  if(result.workweekReport){
    rows.push(label('Fixed workweek anchor', result.workweekReport.anchor));
    if(result.workweekReport.payday)rows.push(label('Pay date',dt(result.workweekReport.payday)));
  }
  rows.push(null,label('Signature',card.signature));
  // A user can write their pay in free-form Notes; the notes are not included in a no-pay workbook.
  const merges=[];
  if(showPay&&card.notes){const row=rows.length+1;merges.push('C'+row+':'+column(widths.length)+row);rows.push(label('Notes',wrapped(card.notes,105)));}
  rows.push([data('Values use the verified on-screen calculation. Edit the source card and export again to change totals.',S.sub)]);
  return packageFor({widths,rows,head:10,withPay:showPay,merges});
}
export function manualReport(source,work,showPay=false){
  if(!work?.valid||!work.lines.length)throw new Error('Complete a valid pay line before creating a report.');
  const cols=['Date','Description','Minutes','Worked HH:MM','Decimal hours'];
  if(showPay)cols.push('Rate USD','Multiplier','Line estimate USD');
  const lines=work.lines.map(x=>{
    const s=source[x.index];
    return {date:s.date,description:s.description,minutes:x.mins,...(showPay?{rate:rateCents(s.rate),multiplier:+s.multiplier/10,cents:x.cents}:{})};
  });
  return {title:showPay?'Overtime estimate worksheet':'Time-only worksheet',cols,lines,minutes:work.minutes,...(showPay?{gross:work.cents}:{})};
}
export function overtimeXlsx(spec){
  const showPay=Object.hasOwn(spec,'gross'), widths=[14,31,13,15,15];
  if(showPay)widths.push(15,14,17);
  const rows=[null,title(spec.title,widths.length),[data('Timesheet',S.sub)],null,[data('Values are a snapshot of this completed worksheet.',S.sub)],heads(spec.cols)];
  for(const x of spec.lines)rows.push([dt(x.date),wrapped(x.description,28),m(x.minutes),dur(x.minutes),hour(x.minutes),...(showPay?[usd(x.rate),data(x.multiplier,S.hours),usd(x.cents)]:[])]);
  rows.push([data('Total worked',S.total),null,m(spec.minutes),dur(spec.minutes),hour(spec.minutes)]);
  if(showPay)rows.push([data('Pre-tax estimate USD',S.label),usd(spec.gross)],[data('Displayed line estimates are rounded. The total is rounded once from the unrounded lines.',S.sub)]);
  rows.push(null,label('Supervisor signature','________________________'));
  return packageFor({widths,rows,head:6,withPay:showPay});
}
