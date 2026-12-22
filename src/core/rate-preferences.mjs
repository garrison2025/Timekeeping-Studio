import {rateCents,calculateStoredTimecard} from './time.mjs';
export const RATE_PREFERENCE_KEY='timekeeping-studio:hourly-rate:v1';
export function normalizeRate(value){
  if(typeof value!=='string'||value==='')throw new RangeError('Enter an hourly rate.');
  const cents=rateCents(value);
  if(cents===null)throw new RangeError('Enter an hourly rate.');
  return (cents/100).toFixed(2);
}
export function prepareRateFill(card,value){
  if(card.hideRate)throw new RangeError('Show pay before filling rates.');
  const rate=normalizeRate(value);
  const result=calculateStoredTimecard(card);
  if(!result.valid)throw new RangeError('Resolve incomplete or invalid shifts before filling rates.');
  return {rate,indices:result.lines.filter(line=>!line.leave&&card.rows[line.index].rate==='').map(line=>line.index)};
}
export function createRatePreference(storage){
  return {
    read(){
      const raw=storage.getItem(RATE_PREFERENCE_KEY);
      if(raw===null)return null;
      if(typeof raw!=='string'||raw.length>128)throw new RangeError('Saved hourly rate is invalid.');
      const data=JSON.parse(raw);
      if(!data||data.version!==1||Object.keys(data).length!==2)throw new RangeError('Saved hourly rate is invalid.');
      return normalizeRate(data.rate);
    },
    save(value){
      const rate=normalizeRate(value);
      storage.setItem(RATE_PREFERENCE_KEY,JSON.stringify({version:1,rate}));
      return rate;
    },
    clear(){storage.removeItem(RATE_PREFERENCE_KEY);}
  };
}
