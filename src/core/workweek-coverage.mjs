export const weekHasPartialCoverage=(result,index)=>result.partialWorkweeks?.some(w=>w.index===index)??false;
export function coverageWarning(result){
  const list=result.partialWorkweeks;
  if(!list?.length)return '';
  const dates=list.map(w=>w.startDate+' '+w.startClock).join(', ');
  const context=list.some(w=>w.unverified)?'Full coverage could not be verified for workweeks beginning ':
    'This card does not cover the full workweeks beginning ';
  return 'Partial workweek coverage. '+context+dates+'. Only recorded shifts are included. Other hours are unknown; review the full workweek records before relying on the overtime estimate.';
}
