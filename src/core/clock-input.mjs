// Bare numbers retain the original minutes-only meaning.
export function workedMinutes(input){
  const text=String(input??'').trim().replace('：',':');
  const duration=/^(\d{1,2}):([0-5]\d)$/.exec(text);
  const minutes=duration?Number(duration[1])*60+Number(duration[2]):
    /^\d{1,4}$/.test(text)?Number(text):NaN;
  if(!Number.isInteger(minutes)||minutes>1440)
    throw new RangeError('Enter paid time as H:MM (4:15) or total minutes (255), up to 24:00.');
  return minutes;
}
