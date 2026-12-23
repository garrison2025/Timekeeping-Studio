import {clock,isNamedTimeZoneId,calculateStoredTimecard} from './time.mjs';
export const TIME_PREFERENCE_KEY='timekeeping-studio:time-settings:v1';
const FIELDS=['timeMode','zone','weekAt','interval'];
const SHIFT_FIELDS=['in','out','meal','mealStart','paidBreak','rate','project','startFold','endFold','mealFold','leaveMinutes'];
export function normalizeTimeSettings(value){
  if(!value||typeof value!=='object'||Array.isArray(value))throw new RangeError('Invalid time settings.');
  const {timeMode,zone,weekAt,interval}=value;
  if(!['wall','elapsed'].includes(timeMode)||!isNamedTimeZoneId(zone)||zone.length>80||typeof weekAt!=='string'||![1,5,6,15].includes(interval))throw new RangeError('Invalid time settings.');
  clock(weekAt);
  try{new Intl.DateTimeFormat('en',{timeZone:zone});}catch{throw new RangeError('Unknown time zone.');}
  return {timeMode,zone,weekAt,interval};
}
export function prepareTimeSettings(card,value){
  if(card.workweek)throw new RangeError('Remove the saved fixed workweek before changing time settings.');
  if(card.rows.some(r=>r.kind!=='work'||r.overnight===true||SHIFT_FIELDS.some(key=>r[key]!=null&&r[key]!=='')))throw new RangeError('Use a card with no entered shifts, rates, or projects.');
  const settings=normalizeTimeSettings(value);
  const result=calculateStoredTimecard({...card,...settings});
  if(!result.valid)throw new RangeError('These settings do not fit this period.');
  return settings;
}
export function createTimePreference(storage){
  return {
    read(){
      const raw=storage.getItem(TIME_PREFERENCE_KEY);
      if(raw===null)return null;
      if(typeof raw!=='string'||raw.length>512)throw new RangeError('Invalid saved time settings.');
      const data=JSON.parse(raw);
      if(!data||data.version!==1||Object.keys(data).length!==2||!data.settings||Object.keys(data.settings).length!==FIELDS.length)throw new RangeError('Invalid saved time settings.');
      return normalizeTimeSettings(data.settings);
    },
    save(value){
      const settings=normalizeTimeSettings(value);
      storage.setItem(TIME_PREFERENCE_KEY,JSON.stringify({version:1,settings}));
      return settings;
    },
    clear(){storage.removeItem(TIME_PREFERENCE_KEY);}
  };
}
