// Turnout is election-wide, even when a particular office is selected.
function turnoutLine([registered,ballots,estimated] = [], scope="") {
  if (!(registered>0) || ballots>registered) return '<div class="turnout">'+scope+'Turnout unavailable</div>';
  return '<div class="turnout">'+scope+(estimated?'Estimated turnout':'Turnout')+' <b>'+
    (100*ballots/registered).toFixed(2)+'%</b> · '+Math.round(ballots).toLocaleString('en-US')+
    ' ballots / '+Math.round(registered).toLocaleString('en-US')+' registered</div>';
}
function aggregateTurnout(records, shares) {
  let reg=0, cast=0, estimated=false;
  for (const [key,share] of Object.entries(shares)) {
    // District pieces repeat their parent precinct's participation.
    if (key.split('|').length>2 || !share) continue;
    const pair=records[key];
    if (!pair) return [];
    reg+=pair[0]*share;
    cast+=pair[1]*share;
    estimated ||= share<1;
  }
  return [reg,cast,estimated];
}
function localVotes(race,shares) {
  const votes=race.cands.map(()=>0);
  let estimated=false;
  for(const [key,fraction] of Object.entries(shares)){
    const row=race.rows[key];
    if(!row)continue;
    estimated ||= fraction<1;
    votes.forEach((_,i)=>votes[i]+=row[i+1]*fraction);
  }
  return {votes:votes.map(Math.round),estimated};
}
function insideTown(point,geometry) {
  function insideRing(ring) {
    let inside=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const [x,y]=ring[i], [u,v]=ring[j];
      if((y>point.lat)!==(v>point.lat) && point.lng<(u-x)*(point.lat-y)/(v-y)+x)inside=!inside;
    }
    return inside;
  }
  const polygons=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates;
  return polygons.some(rings=>insideRing(rings[0]) && !rings.slice(1).some(insideRing));
}
