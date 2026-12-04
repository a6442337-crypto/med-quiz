import re,base64,sys,json,pathlib
# usage: dec.py <saved result path> <out path without ext>
t=open(sys.argv[1]).read()
try:
    d=json.loads(t); t=''.join(x.get('text','') for x in d)
except Exception: pass
m=re.search(r'data:image/(png|jpeg|gif);base64,([A-Za-z0-9+/=]+)',t)
ext={'jpeg':'jpg'}.get(m.group(1),m.group(1))
out=pathlib.Path(sys.argv[2]+'.'+ext); out.parent.mkdir(parents=True,exist_ok=True)
out.write_bytes(base64.b64decode(m.group(2))); print(out, out.stat().st_size)
