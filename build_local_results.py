"""Build turnout and municipal hover indexes from Illinois precinct CSVs and the published town data."""
import json,gzip,re,sys,csv,collections
from pathlib import Path
root=Path(sys.argv[1])
def read(p):
    return json.loads(gzip.decompress(Path(p).read_bytes()))
data,towns,direct=read('data/base.bin')
counties={c['id']:c['label'] for c in data[4]['counties']}
def norm(p):
 return re.sub(r'\d+',lambda m:str(int(m[0])),re.sub('[^A-Z0-9]','',p.upper()))
def precinct(n,p,old=False):
 p=p.upper().replace(' TOWNSHIP','')
 if n in 'Cass Cumberland DuPage Fulton Greene Grundy Iroquois Jackson Jasper Johnson Kane Knox Massac McDonough Menard Morgan Peoria Perry Richland Saline Schuyler Scott Warren Washington White Will'.split():
  p=re.sub(r'-(STYLE |FEDCD|FED|F)?\d+$','',p)
 if n=='McHenry':p=' '.join(p.split()[-2:])
 if n=='Rock Island':p=p.replace('SOUTH ','SO ')
 if n=='Jo Daviess':p=re.sub(' (I{1,3})$',lambda m:str(len(m[1])),p)
 if n=='Morgan':p={'LYNNVILLE-MARKHAM':'LYNNVL-MARKM','ALXNDR-PRNTC-SNCLR':'ALEX-PRENT-SINC','ALXNDR-PRNTIC-SNCLR':'ALEX-PRENT-SINC','MURRAY-NORTON':'MURRVL-NORTNVL'}.get(p,p)
 if n=='McDonough':p=p.replace('MACOMB CITY #','MC ')
 if n=='Massac' and p=='LOGAN-12B':p='LOGAN'
 if n=='Fulton' and p=='LEE TWP':p='LEE'
 if n=='Williamson' and p=='CORINTH 1':p='CORINTH'
 if (n,p.split()[0] if p else '') in [('Lee','BROOKLYN'),('Carroll','WYSOX'),('Union','DONGOLA'),('Randolph','COULTERVILLE')]:p=p.split()[0]
 if n=='Brown' and p.startswith(('MISSOURI','RIPLEY')):p='MISSOURI-RIPLEY'
 return norm(p)
def pair():
    return [0,0]
county=collections.defaultdict(pair)
units=collections.defaultdict(pair)
for i,label in re.findall(r'71-(\d+)-(.+?)-2026GE.csv',(root/'ilvotes.html').read_text()):
    cid=norm(label.split('-')[-1]).lower()
    prefix=label.split('-')[0]+' · ' if '-' in label else ''
    with (root/'raw'/f'{i}.csv').open(encoding='cp1252',errors='replace') as fp:
        for r in csv.reader(fp):
            if len(r)!=12 or r[5]!='0':continue
            # Woodford repeats each general-election count under three parties.
            if cid=='woodford' and r[10]!='DEMOCRATIC':continue
            key=cid+'|'+precinct(counties[cid],prefix+r[7])
            for dest in (county[cid],units[key]):
                dest[0]+=int(r[8])
                dest[1]+=int(r[11])
gov=data[4]['contests'][0]
official=json.loads(Path('turnout-counties.json').read_text())
assert county.keys()==official.keys() and len(official)==102
assert list(map(sum,zip(*official.values())))==[8305136,4283581]
assert county['woodford']==official['woodford']
assert not set(gov['rows'])-set(units)
# Never substitute candidate totals for ballots or report an impossible rate.
valid={k:v for k,v in units.items() if v[0] and v[0]>=v[1]>=gov['rows'].get(k,[0])[0]}
print('usable precinct records',len(valid))
wards=collections.defaultdict(list)
for k in gov['rows']:
    match=re.match(r'cook\|CITYOFCHICAGOWARD(\d+)PRECINCT',k)
    if match:wards[int(match[1])].append(k)
print('Chicago',len(wards),sum(map(len,wards.values())),sum(k not in valid for ks in wards.values() for k in ks))
assert len(wards)==50
# Include district pieces in the vote index, but only whole units in turnout.
areas={}
for path in sorted(Path('data').glob('town-*.bin')):
    for name,(geom,weights) in read(path).items():
        areas[name]={k:v[0] for k,v in weights.items()}
for ward,keys in wards.items():
    areas['Chicago Ward '+str(ward)]={k:1 for k in areas['Chicago'] if k.startswith('cook|CITYOFCHICAGOWARD'+str(ward)+'PRECINCT')}
    assert all(k in areas['Chicago Ward '+str(ward)] for k in keys)
for race in data[4]['contests']:
    rows=race['rows']
    assert all(k in areas['Chicago'] for k in rows if k.startswith('cook|CITYOFCHICAGOWARD'))
def save(key,obj):
    Path('data/'+key+'.bin').write_bytes(gzip.compress(json.dumps(obj,separators=(',',':')).encode(),mtime=0))
# Chicago is a separate election jurisdiction. Its total plus suburban Cook
# reconciles to both figures in the state report despite bad precinct allocations.
city=[sum(v[j] for k,v in units.items() if k.startswith('cook|CITYOFCHICAGO')) for j in (0,1)]
assert county['cook']==official['cook'] and city==[1536708,793400]
save('local-results',dict(counties=official,units=valid,areas=areas,city=city))
# A hover can cross town limits without leaving a precinct.
places={n:g for file in sorted(Path('data').glob('town-*.bin')) for n,(g,_) in read(file).items()}
save('local-places',places)
