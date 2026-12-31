const fs=require('node:fs'), zlib=require('node:zlib'), assert=require('node:assert/strict');
const read=name=>JSON.parse(zlib.gunzipSync(fs.readFileSync('data/'+name+'.bin')));
const [data]=read('base');
const local=read('local-results');
const {localVotes,aggregateTurnout,insideTown}=new Function(fs.readFileSync('local-results.js','utf8')+
  ';return {localVotes,aggregateTurnout,insideTown}')();
const wards=Object.keys(local.areas).filter(n=>n.startsWith('Chicago Ward '));
assert.equal(wards.length,50);
const wardKeys=wards.flatMap(n=>Object.keys(local.areas[n]));
assert.deepEqual(wardKeys.sort(),Object.keys(local.areas.Chicago).sort());
assert.equal(wardKeys.filter(k=>k.split('|').length===2).length,1291);
for(const race of data[4].contests){
  const total=race.cands.map(()=>0);
  for(const name of wards) localVotes(race,local.areas[name]).votes.forEach((v,i)=>total[i]+=v);
  const chicago=race.cands.map(()=>0);
  for(const [key,row] of Object.entries(race.rows)){
    if(key.startsWith('cook|CITYOFCHICAGOWARD'))chicago.forEach((v,i)=>chicago[i]+=row[i+1]);
  }
  assert.deepEqual(total,chicago,race.id);
}
assert.deepEqual(aggregateTurnout(local.counties,Object.fromEntries(Object.keys(local.counties).map(k=>[k,1]))),[8305136,4283581,false]);
assert.deepEqual(aggregateTurnout(local.units,local.areas['Chicago Ward 4']),[30744,18048,false]);
assert.deepEqual(aggregateTurnout(local.units,local.areas['Chicago Ward 1']),[]);
assert.deepEqual(aggregateTurnout(local.units,local.areas['Oak Park']),[43101,26586,false]);
assert.equal(aggregateTurnout(local.units,local.areas.Naperville)[2],true);
const shapes=read('local-places');
assert(insideTown({lat:41.881,lng:-87.848},shapes.Maywood));
assert(!insideTown({lat:41.881,lng:-87.832},shapes.Maywood));
console.log('Checked',data[4].contests.length,'contests, 50 wards, county turnout and municipal estimates.');
