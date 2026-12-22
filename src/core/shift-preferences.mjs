import {timecard} from './time.mjs';

export const SHIFT_PREFERENCE_KEY='timekeeping-studio:shift-preset:v1';
export const SHIFT_PRESET_FIELDS=Object.freeze(['in','out','meal','mealStart']);

// A reusable preset is date-independent. Validate on a neutral wall-clock
// weekday, then separately validate against the actual target card on apply.
export function normalizeShiftPreference(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||
    SHIFT_PRESET_FIELDS.some(key=>typeof value[key]!=='string'))
    throw new RangeError('Enter complete shift preset values.');
  const preset=Object.fromEntries(SHIFT_PRESET_FIELDS.map(key=>[key,value[key]]));
  if(!/^\d{2}:\d{2}$/.test(preset.in)||!/^\d{2}:\d{2}$/.test(preset.out)||
    (preset.mealStart!==''&&!/^\d{2}:\d{2}$/.test(preset.mealStart))||!/^\d{1,4}$/.test(preset.meal))
    throw new RangeError('Enter both clock times and whole unpaid meal minutes.');
  const result=timecard([{date:'2026-12-16',kind:'work',...preset}],{weekStart:'2026-12-14',mode:'wall',periodDays:7});
  if(!result.valid||!result.lines.length)throw new RangeError(result.errors[0]?.message||'Enter a complete shift.');
  return preset;
}

export function createShiftPreference(storage){
  return {
    read(){
      const raw=storage.getItem(SHIFT_PREFERENCE_KEY);
      if(raw===null)return null;
      if(typeof raw!=='string'||raw.length>512)throw new RangeError('Saved shift preset is invalid.');
      const data=JSON.parse(raw);
      if(!data||data.version!==1||!data.preset||Object.keys(data).length!==2||
        Object.keys(data.preset).length!==SHIFT_PRESET_FIELDS.length)
        throw new RangeError('Saved shift preset is invalid.');
      return normalizeShiftPreference(data.preset);
    },
    save(fields){
      const preset=normalizeShiftPreference(fields);
      storage.setItem(SHIFT_PREFERENCE_KEY,JSON.stringify({version:1,preset}));
      return preset;
    },
    clear(){storage.removeItem(SHIFT_PREFERENCE_KEY);}
  };
}
