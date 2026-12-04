#!/usr/bin/env python3
"""assemble/short 뒤에 실행: 그림 연결, 25-123 → 25-23-2, 정답·해설·근거(25 학습부) 덮어쓰기(verify_cp2.json)"""
import json, pathlib, re
R = pathlib.Path('/home/claude/med-quiz'); P = R / 'data/cp2/past.json'
past = json.loads(P.read_text())
figs = sorted(p.name for p in (R / 'cp2/figs').glob('*.jpg'))
MISS = '<div class="small" style="color:#b07a12">[그림 누락: 원본 복원 파일의 그림을 아직 넣지 못했습니다]</div>'
C = '①②③④⑤'
V = json.loads(pathlib.Path('/tmp/work/cp2/verify_cp2.json').read_text()) if pathlib.Path('/tmp/work/cp2/verify_cp2.json').exists() else {}
for x in past:
    if x['id'] == '25-123':
        x['id'] = '25-23-2'; x['keys'] = ['25-23-2']
    im = [f'figs/{f}' for f in figs if re.fullmatch(re.escape(x['id']) + r'[a-z]?\.jpg', f)]
    if im:
        x['img'] = im; x['stem'] = x['stem'].replace(MISS, '')
    v = V.get(x['id'])
    if v:
        if 'a' in v and x.get('t') != 's':
            x['a'] = v['a']; x['A'] = C[v['a']]
        for k in ('E', 'B', 'N', 'A', 'acc', 'stem', 'o', 'g'):
            if k in v: x[k] = v[k]
        x['ok'] = v.get('ok', True)
        if x['ok']: x['vb'] = v.get('vb', '25학습부')
        else: x.pop('vb', None)
P.write_text(json.dumps(past, ensure_ascii=False, indent=0))
print('그림 붙은 문항', sum(1 for x in past if x['img']), '· 누락', sum(1 for x in past if MISS in x['stem']), '· 검증', sum(1 for x in past if x.get('ok')), '/', len(past))
