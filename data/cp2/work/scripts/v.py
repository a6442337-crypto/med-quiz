# helper: python3 v.py  (reads stdin JSON-lines: {"id":..,"lec":NN,"prev":"기침 05번","ptitle":"..",...fields})
import json,sys,pathlib,subprocess
sys.path.insert(0,'/home/claude/med-quiz/tools')
from common import load_config, jload
from timetable import lectures_of
import os; os.chdir('/home/claude/med-quiz')
LEC={l['num']:l['title'] for l in lectures_of(jload('state/timetable.json',{}),load_config(),'cp2')}
f=pathlib.Path('/tmp/work/cp2/verify_cp2.json'); V=json.loads(f.read_text()) if f.exists() else {}
for line in sys.stdin:
    line=line.strip()
    if not line: continue
    d=json.loads(line); i=d.pop('id'); lec=d.pop('lec',None); prev=d.pop('prev',None); pt=d.pop('ptitle',None)
    if lec: d['B']=f"2026 강의 {lec:02d} {LEC[lec]} · 근거: 25 학습부(작년 {prev} 검안 · {pt})"+(' · '+d.pop('Bx') if 'Bx' in d else '')
    V.setdefault(i,{}).update(d)
f.write_text(json.dumps(V,ensure_ascii=False,indent=0)); print(len(V))
