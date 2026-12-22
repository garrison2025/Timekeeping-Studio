export const HEADER_PREFERENCE_KEY='timekeeping-studio:header:v1';
export const HEADER_FIELDS=Object.freeze(['company','employee','department']);
export function normalizeHeader(fields){
  if(!fields||typeof fields!=='object'||Array.isArray(fields))throw new RangeError('Enter company, employee or department.');
  const header=Object.fromEntries(HEADER_FIELDS.map(key=>{
    const value=fields[key];
    if(typeof value!=='string'||value.length>150||/[\u0000-\u001f\u007f]/.test(value))throw new RangeError('Each saved detail must be text of up to 150 characters.');
    return [key,value];
  }));
  if(!HEADER_FIELDS.some(key=>header[key].trim()))throw new RangeError('Enter at least one non-empty detail.');
  return header;
}
export function headerFill(current,profile){
  const validated=normalizeHeader(profile);
  return Object.fromEntries(HEADER_FIELDS.filter(k=>current[k]===''&&validated[k]!=='').map(k=>[k,validated[k]]));
}
export function createHeaderPreference(storage){
  return {
    read(){
      const raw=storage.getItem(HEADER_PREFERENCE_KEY);
      if(raw===null)return null;
      if(typeof raw!=='string'||raw.length>4000)throw new RangeError('Saved details are invalid.');
      const data=JSON.parse(raw);
      if(!data||data.version!==1||Object.keys(data).length!==2||!data.header||Object.keys(data.header).length!==HEADER_FIELDS.length)throw new RangeError('Saved details are invalid.');
      return normalizeHeader(data.header);
    },
    save(fields){
      const header=normalizeHeader(fields);
      storage.setItem(HEADER_PREFERENCE_KEY,JSON.stringify({version:1,header}));
      return header;
    },
    clear(){storage.removeItem(HEADER_PREFERENCE_KEY);}
  };
}
