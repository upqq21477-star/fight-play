import json,sys,os
d=sys.argv[1]
def load(f):
    try:
        t=open(os.path.join(d,f),encoding='utf-8').read().strip().split('\n')[-1];return json.loads(t)
    except Exception as e: return None
whos=['novice','average','skilled']
rows={}
for w in whos:
    for su in ['gestures','gyro']:
        j=load(f'{w}-{su}.json')
        if not j: continue
        if j.get('fatal'): print('FATAL',w,su,j['fatal'][:200])
        for k,r in (j.get('gestures') or {}).items():
            rows.setdefault(k,{})[w]=r
print('== 手勢辨識率（新手／普通／熟練） ==')
for k,v in rows.items():
    cells=[]
    for w in whos:
        r=v.get(w)
        if not r: cells.append('-');continue
        if 'rate' in r: cells.append(f"{r['rate']}({r['ok']}/{r['n']})")
        else: cells.append(json.dumps({x:r[x] for x in r if x not in('n',)},ensure_ascii=False))
    print(' ',k,' | '.join(cells))
    for w in whos:
        r=v.get(w)
        if r and r.get('fails') and r.get('rate')!='100%': print('      ',w,'失敗時遊戲認成：',json.dumps(r['fails'],ensure_ascii=False)[:230])
print('== 教學課 ==')
for w in whos:
    j=load(f'{w}-lessons.json')
    if not j: print(' ',w,'(無)');continue
    if j.get('fatal'): print('FATAL',w,j['fatal'][:300])
    for k,v in (j.get('lessons') or {}).items():
        print(' ',w,k,'過關',v['pass'],[{x:r[x] for x in ('sec','attacks','tries','recognized','evaded','hit','blocked','wrongDir','holdsOk','holdsBad','fps')} for r in v['runs']])
print('== 對打 ==')
for w in whos:
    j=load(f'{w}-match.json')
    if not j: continue
    if j.get('fatal'): print('FATAL',w,j['fatal'][:300])
    for m in j.get('matches') or []: print(' ',w,json.dumps(m,ensure_ascii=False))
