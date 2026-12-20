// Single-sheet OOXML, stored ZIP entries. No dependency, external links or shared string cache.
const encode=s=>new TextEncoder().encode(s);
const xml=s=>String(s??'').replace(/[^\x09\x0a\x0d\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,'')
  .replace(/_x[0-9a-f]{4}_/gi,m=>'_x005F_'+m.slice(1))
  .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const word=n=>[n&255,(n>>>8)&255];
const long=n=>[...word(n),...word(n>>>16)];
function zip(files){
  const body=[],directory=[];
  for(const [path,text] of Object.entries(files)){
    const name=encode(path), bytes=encode(text), offset=body.length;
    let crc=-1;
    for(const byte of bytes){
      crc^=byte;
      for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
    const common=[...word(20),0,0,0,0,0,0,33,0,...long(~crc),...long(bytes.length),...long(bytes.length),...word(name.length),0,0];
    body.push(80,75,3,4,...common,...name);
    for(const b of bytes)body.push(b);
    directory.push(80,75,1,2,20,0,...common,...Array(10).fill(0),...long(offset),...name);
  }
  const count=word(Object.keys(files).length);
  return Uint8Array.from([...body,...directory,80,75,5,6,0,0,0,0,...count,...count,...long(directory.length),...long(body.length),0,0]);
}
const ns='http://schemas.openxmlformats.org/';
const sheet=ns+'spreadsheetml/2006/main', rel=ns+'officeDocument/2006/relationships';
const relationship=(type,target)=>'<Relationships xmlns="'+ns+'package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+type+'" Target="'+target+'"/></Relationships>';
const formula=Symbol('internal');
export const xlsxMime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export function workbook(rows){
  const cells=rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((value,j)=>{
    const ref=String.fromCharCode(65+j)+(i+1);
    if(value==null||value==="")return "";
    if(value?.[formula])return '<c r="'+ref+'"><f>'+xml(value[formula])+'</f></c>';
    if(Number.isFinite(value))return '<c r="'+ref+'"><v>'+value+'</v></c>';
    return '<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>';
  }).join('')+'</row>').join('');
  return zip({
    '[Content_Types].xml':'<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels':relationship('officeDocument','xl/workbook.xml'),
    'xl/workbook.xml':'<workbook xmlns="'+sheet+'" xmlns:r="'+rel+'"><sheets><sheet name="Timesheet" sheetId="1" r:id="rId1"/></sheets><calcPr calcMode="auto" fullCalcOnLoad="1"/></workbook>',
    'xl/_rels/workbook.xml.rels':relationship('worksheet','worksheets/sheet1.xml'),
    'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+sheet+'"><cols><col min="1" max="2" width="34" customWidth="1"/><col min="3" max="12" width="24" customWidth="1"/></cols><sheetData>'+cells+'</sheetData><pageSetup orientation="landscape" fitToWidth="1"/></worksheet>'
  });
}
export function blankTemplate(days){
  const rows=[[days===7?'Weekly timesheet':'Biweekly timesheet','Employee','','Company','','Department'],
    ['Wall clock only','Enter times as 09:00','Next day: 1 or blank','Unpaid meal in minutes','Review any Check cells'],
    ['Date','In','Out','Next day (1)','Meal minutes','Net minutes','Decimal hours']];
  for(let n=4;n<4+days;n++){
    const span=`ROUND((C${n}-B${n}+N(D${n}))*1440,0)`;
    const valid=`AND(COUNT(B${n}:C${n})=2,MIN(B${n}:C${n})>=0,MAX(B${n}:C${n})<1,OR(D${n}="",D${n}=0,D${n}=1),OR(E${n}="",AND(ISNUMBER(E${n}),E${n}>=0,INT(E${n})=E${n})),${span}>N(E${n}),${span}<=1440)`;
    rows.push(['','','','','',{[formula]:`IF(COUNTA(B${n}:E${n})=0,"",IFERROR(IF(${valid},${span}-N(E${n}),"Check"),"Check"))`},
      {[formula]:`IF(ISNUMBER(F${n}),ROUND(F${n}/60,2),"")`}]);
  }
  const end=days+3,range='F4:F'+end;
  rows.push(['Total','','','','',{[formula]:`IF(COUNTIF(${range},"Check"),"Check",SUM(${range}))`},
    {[formula]:`IF(ISNUMBER(F${end+1}),ROUND(F${end+1}/60,2),"Check")`}],['Supervisor signature','','Date']);
  return workbook(rows);
}
