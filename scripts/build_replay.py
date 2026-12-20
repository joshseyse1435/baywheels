"""Rebuild estimated station bike levels for one day (7am-7pm) for replay.html.

    python3 scripts/build_replay.py data station_information.json 202611-baywheels-tripdata.csv

Each station starts as close to half full as the day's rides allow, then moves with every ride.
"""
import csv,json,sys,collections,bisect
out,sip,csvp=sys.argv[1],sys.argv[2],sys.argv[3]
DAY='2026-11-06'; A,B,STEP=7*3600,19*3600,120
info={s.get('short_name'):s for s in json.load(open(sip))['data']['stations'] if s.get('short_name')}
byname={s['name']:s for s in info.values()}
def t(s): h,m,x=s[11:].split(':'); return int(h)*3600+int(m)*60+int(float(x))
ev=collections.defaultdict(list); meta={}; rides=[]
for r in csv.DictReader(open(csvp)):
    if r['started_at'][:10]!=DAY: continue
    s=t(r['started_at']); e=t(r['ended_at'])+(86400 if r['ended_at'][:10]!=DAY else 0)
    rides.append(s)
    for k,tt,d,la,lo,nm in ((r['start_station_id'],s,-1,r['start_lat'],r['start_lng'],r['start_station_name']),(r['end_station_id'],e,1,r['end_lat'],r['end_lng'],r['end_station_name'])):
        if not k or not (A<=tt<B): continue
        ev[k].append((tt,d)); meta.setdefault(k,(nm,float(la),float(lo)))
frames=list(range(A,B+1,STEP)); stations=[]; levels=[]
for k,es in ev.items():
    es.sort(); nm,la,lo=meta[k]; g=info.get(k) or byname.get(nm)
    if g: cap=g['capacity']; la,lo=g['lat'],g['lon']
    else: cap=max(15,abs(sum(d for _,d in es))+5)
    cum=[];c=0;i=0
    for f in frames:
        while i<len(es) and es[i][0]<=f: c+=es[i][1]; i+=1
        cum.append(c)
    lo_,hi_=max(0,-min(cum)),min(cap,cap-max(cum))
    # start as close to half full as the day's rides allow
    start=min(max(round(cap/2),lo_),hi_) if lo_<=hi_ else (cap if -min(cum)>cap-max(cum) else 0)
    levels.append([max(0,min(cap,start+x)) for x in cum]); stations.append([nm,round(la,5),round(lo,5),cap])
rides.sort()
started=[bisect.bisect_right(rides,f)-bisect.bisect_right(rides,A) for f in frames]
json.dump({'date':DAY,'start':A,'step':STEP,'stations':stations,'levels':levels,'ridesStarted':started},open(f'{out}/replay-{DAY}.json','w'),separators=(',',':'))
for hh in (7,9,12,15,18):
    k=(hh*3600-A)//STEP
    print(f'{hh:>2}:00 empty',sum(l[k]==0 for l in levels),'full',sum(l[k]==s[3] for l,s in zip(levels,stations)))
