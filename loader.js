const statusBox=document.getElementById('loading');
const files=new Map();
async function readSection(key){
  const response=await fetch('data/'+key+'.bin'+(key==='base'?'?v=ohare-1':''));
  if(!response.ok)throw new Error(key+' '+response.status);
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
}
async function loadSection(key){
  statusBox.textContent=key==='municipal-lines'?'Loading municipal boundaries…':key.startsWith('town-')?'Loading municipality…':'Loading district boundaries…';
  statusBox.style.display='flex';
  try{
    if(!files.has(key))files.set(key,readSection(key));
    const value=await files.get(key);
    statusBox.style.display='none';
    return value;
  }catch(err){
    files.delete(key);
    statusBox.innerHTML='Unable to load this view. <button onclick="location.reload()">Reload map</button>';
    console.error(err);
  }
}
Promise.all([readSection('base'), readSection('local-results')]).then(([[data,towns,direct],local])=>{
  window.localResults=local;
  window.returnsData=data;
  window.illinoisTowns=towns;
  window.townData={areas:{},direct};
  const script=document.createElement('script');
  script.src='map.js?v=county-panel-1';
  script.onerror=()=>statusBox.textContent='Map unavailable. Reload to retry.';
  document.body.append(script);
}).catch(err=>{
  statusBox.textContent=window.DecompressionStream?'Unable to load results. Check your connection and reload.':'Please open the map in a current browser.';
  console.error(err);
});
new ResizeObserver(([entry])=>{
  document.documentElement.style.setProperty('--results-height',entry.target.offsetHeight+'px');
}).observe(document.getElementById('results'));
