"""시간표가 바뀌어 2026 강의 번호가 달라졌을 때 과목 데이터의 강의 번호를 새 번호로 옮긴다.

    python3 tools/renumber_lectures.py <slug> --map "8:17,9:3,10:8,21:근골격계 종양학" [--dry]

--map  옛번호:새번호. 새번호 자리에 글자를 쓰면 '학습부 번호가 없는 강의'로 본다(B는 "2026 <이름>(학습부 번호 미배정)").
       적지 않은 번호는 그대로 둔다. 새 강의명·교수는 지금 state/timetable.json(timetable.py lectures)에서 읽는다.

바꾸는 곳
  data/<slug>/past.json·variants.json  B의 "2026 강의 NN 강의명[ · 강의 NN 강의명] ·" 부분 (작년 학습부 표기 "(작년 …)"는 그대로)
  data/<slug>/chapters.json           groups의 강의 번호
  data/<slug>/summary.json             src의 "— 2026 강의 03·09"
  data/<slug>/ask/lectures.json·lecNN.txt  lec 번호와 파일 이름(글자로 옮긴 강의는 번호를 그대로 둔다 — 시간표에 없는 번호라 시간표 탭에 보이지 않음)
  data/<slug>/trends.json              profs[].lectures "강의 NN·NN"
meta.notes·trends 본문 문장은 손으로 고친다(뜻이 바뀌므로). 끝나면 build → smoke.
"""
import argparse, json, re, sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from timetable import lectures_of, load_config, OUT  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument('slug'); ap.add_argument('--map', required=True); ap.add_argument('--dry', action='store_true')
a = ap.parse_args()
D = pathlib.Path('data') / a.slug
M = {}
for part in a.map.split(','):
    o, n = part.split(':', 1)
    M[int(o)] = int(n) if n.strip().isdigit() else n.strip()
tt = {l['num']: l for l in lectures_of(json.loads(OUT.read_text()), load_config(), a.slug)}
for o, n in M.items():
    if isinstance(n, int) and n not in tt:
        sys.exit(f'새 번호 {n}이 시간표에 없음')
new = lambda o: M.get(o, o)
changed = []


def jl(p): return json.loads(p.read_text())


def jw(p, d):
    changed.append(str(p))
    if not a.dry:
        p.write_text(json.dumps(d, ensure_ascii=False, indent=1) + '\n')


def nums_str(nums):
    out = []
    for o in nums:
        n = new(o)
        if isinstance(n, int) and n not in out:
            out.append(n)
    return '·'.join(f'{n:02d}' for n in sorted(out))


# 1. 문항 B
HEAD = re.compile(r'^2026 강의 (\d+) [^·]+?(?: · 강의 (\d+) [^·]+?)? · ')
for fn in ('past.json', 'variants.json'):
    p = D / fn
    if not p.exists():
        continue
    qs, n_ch = jl(p), 0
    for q in qs:
        m = HEAD.match(q.get('B', ''))
        if not m:
            continue
        olds = [int(x) for x in m.groups() if x]
        parts, seen = [], set()
        for o in olds:
            n = new(o)
            if isinstance(n, int):
                if n not in seen:
                    parts.append(f"강의 {n:02d} {tt[n]['title']}"); seen.add(n)
            elif n not in seen:
                parts.append(f'{n}(학습부 번호 미배정)'); seen.add(n)
        nb = '2026 ' + ' · '.join(parts) + ' · ' + q['B'][m.end():]
        if nb != q['B']:  # 번호가 같아도 시간표의 강의명이 바뀌었으면 고친다
            q['B'] = nb; n_ch += 1
    print(f'{fn}: B {n_ch}문항')
    if n_ch:
        jw(p, qs)

# 2. chapters.json
p = D / 'chapters.json'
if p.exists():
    ch = jl(p)
    for c in ch:
        for g in c['groups']:
            g[2] = sorted({new(o) for o in g[2] if isinstance(new(o), int)})
    jw(p, ch)

# 3. summary.json src
p = D / 'summary.json'
if p.exists():
    s = jl(p)
    REF = re.compile(r'(— 2026 강의 )([\d·]+)')
    for pr in s.get('profs', []):
        for it in pr.get('items', []):
            m = REF.search(it.get('src', ''))
            if m:
                olds = [int(x) for x in m.group(2).split('·')]
                txt = nums_str(olds)
                lost = [new(o) for o in olds if not isinstance(new(o), int)]
                rep = (m.group(1) + txt if txt else '— 2026 ' + lost[0]) + (f' · {lost[0]}' if txt and lost else '')
                it['src'] = it['src'][:m.start()] + rep + it['src'][m.end():]
    jw(p, s)

# 4. 홍렌AI 색인
p = D / 'ask' / 'lectures.json'
if p.exists():
    L = jl(p)
    moves = [(x['lec'], new(x['lec'])) for x in L if isinstance(new(x['lec']), int) and new(x['lec']) != x['lec']]
    tgt = [n for _, n in moves] + [x['lec'] for x in L if not any(x['lec'] == o for o, _ in moves)]
    if len(tgt) != len(set(tgt)):
        sys.exit(f'홍렌AI 색인 번호가 겹침: {sorted(tgt)} — 같은 강의로 합쳐지는 학습부는 손으로 하나를 고른다')
    if not a.dry:
        for o, n in moves:
            (D / 'ask' / f'lec{o:02d}.txt').rename(D / 'ask' / f'tmp{o:02d}.txt')
        for o, n in moves:
            (D / 'ask' / f'tmp{o:02d}.txt').rename(D / 'ask' / f'lec{n:02d}.txt')
    for x in L:
        n = new(x['lec'])
        if isinstance(n, int) and n != x['lec']:
            x['lec'], x['file'] = n, f'lec{n:02d}.txt'
    L.sort(key=lambda x: x['lec'])
    print('홍렌AI 색인 이동:', moves)
    jw(p, L)

# 5. trends.json
p = D / 'trends.json'
if p.exists():
    t = jl(p)
    for pr in t.get('profs', []):
        m = re.fullmatch(r'강의 ([\d·]+)', pr.get('lectures', ''))
        if m:
            olds = [int(x) for x in m.group(1).split('·')]
            txt = nums_str(olds)
            lost = sorted({new(o) for o in olds if not isinstance(new(o), int)})
            pr['lectures'] = ' · '.join(([f'강의 {txt}'] if txt else []) + lost)
    jw(p, t)

print('바꾼 파일:', *changed, sep='\n  ')
if a.dry:
    print('(--dry: 쓰지 않음)')
