# usage: grab.py <since_epoch> N:name N:name ...  → decodes newest tool results whose header is '그림 #N'
import re,base64,sys,json,pathlib,os,glob
since=float(sys.argv[1]); want=dict(a.split(':') for a in sys.argv[2:])
D='/home/claude/med-quiz/cp2/figs'; os.makedirs(D,exist_ok=True)
for f in sorted(glob.glob('/tmp/claude-tool-results/*/*'),key=os.path.getmtime):
    if os.path.getmtime(f)<since: continue
    t=open(f).read()
    if f.endswith('.json'):
        try: t=''.join(x.get('text','') for x in json.loads(t))
        except Exception: pass
    h=re.search(r'그림 #(\d+)',t); m=re.search(r'data:image/(png|jpeg|gif);base64,([A-Za-z0-9+/=]+)',t)
    if not h or not m or h.group(1) not in want: continue
    ext={'jpeg':'jpg'}.get(m.group(1),m.group(1)); out=f"{D}/{want[h.group(1)]}.{ext}"
    open(out,'wb').write(base64.b64decode(m.group(2))); print(out, os.path.getsize(out))
