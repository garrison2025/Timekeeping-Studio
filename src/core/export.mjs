export function safeCsvCell(value) {
  if(typeof value==="number"&&Number.isFinite(value))return '"'+value+'"';
  let text=String(value??'');
  if(/^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]/u.test(text) || /^[\t\r\n]/.test(text)) text="'"+text;
  return '"' + text.replaceAll('"','""') + '"';
}
export const csvFromRows = rows => '\uFEFF'+rows.map(row=>row.map(safeCsvCell).join(',')).join('\r\n')+'\r\n';
export function saveDownload(content, filename, mime) {
  const bytes=content instanceof Blob?content:new Blob([content],{type:mime});
  if(bytes.size===0) throw new Error('The export is empty.');
  const blob=URL.createObjectURL(bytes), a=document.createElement('a');
  a.href=blob; a.download=filename;
  try{ document.body.append(a); a.click(); }finally{ a.remove();window.setTimeout(()=>URL.revokeObjectURL(blob),30000);}
}
