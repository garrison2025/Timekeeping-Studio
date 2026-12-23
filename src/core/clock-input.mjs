// Bare numbers retain the original minutes-only meaning.
export function workedMinutes(input){
  const text=String(input??'').trim().replace('：',':');
  const duration=/^(\d{1,2}):([0-5]\d)$/.exec(text);
  const hours=/^(\d{1,2})(?:\.(\d{1,2}))?\s?h$/i.exec(text);
  if(hours){
    const hundredths=Number(hours[1])*100+Number((hours[2]??'').padEnd(2,'0'));
    if(hundredths>2400)throw new RangeError('Paid time cannot exceed 24 hours.');
    if(hundredths*60%100)throw new RangeError('Use H:MM or whole minutes. This decimal would require rounding.');
    return hundredths*60/100;
  }
  const minutes=duration?Number(duration[1])*60+Number(duration[2]):
    /^\d{1,4}$/.test(text)?Number(text):NaN;
  if(!Number.isInteger(minutes)||minutes>1440)
    throw new RangeError('Enter paid time as H:MM (4:15), hours with h (4.25h), or total minutes (255), up to 24:00.');
  return minutes;
}
