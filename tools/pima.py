#!/usr/bin/env python3
"""26 학습부에서 '26Pま'(올해 교수님 강조) 표시가 붙은 개념을 뽑고, 그 개념과 이어지는 기출 후보를 붙인다.

탈마 예고 과목(meta.json `talma`, 근골격학 2026-12-16 사용자 요청)에서 검안본을 반영할 때
개념마다 소폭·대폭 변형을 만들 목록을 정하는 데 쓴다(AUTOMATION.md 3-7b, docs/variation-rules.md §3-1).

  python3 tools/pima.py <slug> --lec NN <1부> <2부> …        개념 목록 출력 (+ data/<slug>/work/pima_lecNN.json)
  python3 tools/pima.py <slug> --lec NN --year 26 …          연도 표시(기본 26)
  python3 tools/pima.py <slug> --status                      강의마다 개념 수·변형 수(pm 문항) 표

입력 파일은 read_drive_file 결과를 저장한 파일(JSON [{"type":"text","text":…}] 또는 그냥 텍스트) 또는
data/<slug>/ask/lecNN.txt. 여러 부를 순서대로 넘긴다.

표시 읽기: "26Pま", "26pま", "25,26Pま", "23ま25Pま26Pま", "26 피마"처럼 그 줄의 Pま 표시에 26이 들어 있으면 강조 줄로 본다.
"26pf)"(교수님 말씀 보충)·"26검"은 강조 표시가 아니다. 맨 앞 수정 내역 줄("8p. … 26Pま 추가, 22p. …")은 뺀다.
개념 = 강조 줄이 속한 가장 가까운 제목(“3. 인대”, “1) 맥머레이 검사”, “(2) Lachman test”). 제목 자체에 표시가 있으면 그 제목.
우선순위 = 기출 표시(“22,23ま”, “王”)가 함께 있는 개념 > 강조 줄이 많은 개념 > 학습부 순서.
"""
import argparse, collections, json, re, sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from common import R

ROMAN = re.compile(r'^\s*(?:[IVX]{1,4}|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]{1,2})\.\s*\S')
H1 = re.compile(r'^\s*\d{1,2}(?:-\d{1,2})?\.\s*(?!\d)\S')       # 3. 인대 / 2-3. Ectropion
H2 = re.compile(r'^\s*(?:[1-9]|1[0-2])\)\s*\S')                  # 1) 맥머레이 검사 ("25) …"는 연도 주석이라 제외)
H3 = re.compile(r'^\s*\((?:[1-9]|1[0-2])\)\s*\S')                # (2) Lachman test
CHANGELOG = re.compile(r'\d+\s*p\.\s*\S')


def mark_re(year):
    y = str(year)
    # "25,26Pま" "22,23Pま25pま26Pま" "26 P ま" "26피마" — 표시 덩어리 안에 해당 연도가 있으면
    return re.compile(rf'(?<!\d){y}\s*(?:[Pp]\s*ま|피마)|(?<!\d)(?:\d\d\s*,\s*)+{y}\s*(?:[Pp]\s*ま|피마)')


def read_parts(paths):
    out = []
    for p in paths:
        t = pathlib.Path(p).read_text()
        s = t.lstrip()
        if s.startswith('['):
            try:
                t = ''.join(x.get('text', '') for x in json.loads(s) if isinstance(x, dict))
            except json.JSONDecodeError:
                pass
        out.append(t)
    return '\n'.join(out)


def clean(s):
    return re.sub(r'\s+', ' ', s).strip()


def heading_name(s):
    s = clean(s)
    s = re.sub(r'(?:\d\d[,\s]*)*(?:[Pp王]?\s*ま|피마)', '', s)          # 표시 지우기
    s = re.sub(r'^\(?\d{1,2}(?:-\d{1,2})?[.)]\s*|^[IVXⅠ-Ⅹ]+\.\s*', '', s).strip(' :-')
    return s[:60]


def concepts(text, year=26):
    mk = mark_re(year)
    stack = {0: None, 1: None, 2: None, 3: None}
    found = collections.OrderedDict()
    lines = text.split('\n')
    for i, raw in enumerate(lines):
        line = clean(raw)
        if not line:
            continue
        lvl = 0 if ROMAN.match(raw) else 1 if H1.match(raw) else 2 if H2.match(raw) else 3 if H3.match(raw) else None
        head_txt = re.split(r'\s*:\s', line, maxsplit=1)[0]                    # "(2) Lachman test 23ま: 가장 먼저 함" → 제목 부분
        if lvl is not None and len(head_txt) <= 70:
            stack[lvl] = heading_name(head_txt)
            for k in range(lvl + 1, 4):
                stack[k] = None
        if not mk.search(line):
            continue
        if len(CHANGELOG.findall(line)) >= 2 or '초안자' in line or '검안자' in line:
            continue
        head = next((stack[k] for k in (3, 2, 1) if stack[k]), None) or stack[0] or '(서론)'
        sec = stack[0] or ''
        key = f'{sec} › {head}' if sec and sec != head else head
        c = found.setdefault(key, {'concept': head, 'section': sec, 'lines': [], 'past_mark': False, 'first': i})
        c['lines'].append(line[:220])
        if re.search(r'\d\d\s*ま|王', mk.sub('', line)):
            c['past_mark'] = True
    out = list(found.values())
    out.sort(key=lambda c: (not c['past_mark'], -len(c['lines']), c['first']))
    return out


TOK = re.compile(r'[A-Za-z][A-Za-z\-]{2,}|[가-힣]{2,}')
STOP = set('있다 없다 한다 된다 하는 있는 경우 것은 것이 다음 설명 옳은 옳지 않은 가장 환자 내원 하였다 검사 치료 진단'.split())


def toks(s):
    return {t.lower() for t in TOK.findall(re.sub(r'<[^>]+>', ' ', s)) if t not in STOP}


def past_candidates(slug, lec, cs, n=2):
    d = R / 'data' / slug
    past = json.loads((d / 'past.json').read_text())
    pool = [x for x in past if re.search(rf'강의 0?{lec}\b', x.get('B', ''))] or past
    for c in cs:
        ct = toks(c['concept'] + ' ' + ' '.join(c['lines']))
        sc = []
        for x in pool:
            xt = toks(x['stem'] + ' ' + ' '.join(x.get('o', [])) + ' ' + x.get('E', ''))
            if ct and xt:
                sc.append((len(ct & xt) / (len(ct) ** .5 * len(xt) ** .5), x['id']))
        sc.sort(reverse=True)
        c['past'] = [i for s, i in sc[:n] if s >= 0.12]
    return cs


def status(slug):
    """강의마다 26Pま 개념 수, 목표(min(개념 수, concepts_per_lecture) × 소폭·대폭), 만든 pm 문항 수."""
    d = R / 'data' / slug
    meta = json.loads((d / 'meta.json').read_text())
    cpl = (meta.get('talma') or {}).get('concepts_per_lecture', 8)
    var = json.loads((d / 'variants.json').read_text())
    pm = collections.defaultdict(collections.Counter)
    for v in var:
        if v.get('pm'):
            pm[v.get('lec')][v['lv']] += 1
    work = d / 'work'
    lecs = set(k for k in pm if isinstance(k, int))
    if work.exists():
        lecs |= {int(p.stem[len('pima_lec'):]) for p in work.glob('pima_lec*.json')}
    print(f'강의 | 26Pま 개념 | 목표(개념 최대 {cpl} × 소폭·대폭) | 만든 소폭 | 만든 대폭 | 남음')
    left = 0
    for L in sorted(lecs):
        f = work / f'pima_lec{L:02d}.json'
        nc = len(json.loads(f.read_text())['concepts']) if f.exists() else None
        goal = min(nc, cpl) if nc is not None else None
        m, M = pm[L]['minor'], pm[L]['major']
        rest = max(0, goal - m) + max(0, goal - M) if goal is not None else '?'
        left += rest if isinstance(rest, int) else 0
        print(f'{L:02d} | {nc if nc is not None else "-"} | {goal * 2 if goal is not None else "-"} | {m} | {M} | {rest}')
    print(f'남은 pm 문항 {left}' if lecs else 'pm 문항·개념 목록 없음')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('slug')
    ap.add_argument('--lec', type=int)
    ap.add_argument('--year', type=int, default=26)
    ap.add_argument('--status', action='store_true')
    ap.add_argument('files', nargs='*')
    a = ap.parse_args()
    if a.status:
        status(a.slug); sys.exit()
    if not a.lec or not a.files:
        sys.exit('--lec NN 과 학습부 파일이 필요합니다')
    cs = past_candidates(a.slug, a.lec, concepts(read_parts(a.files), a.year))
    out = R / 'data' / a.slug / 'work' / f'pima_lec{a.lec:02d}.json'
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({'lec': a.lec, 'year': a.year, 'concepts': cs}, ensure_ascii=False, indent=1) + '\n')
    print(f'강의 {a.lec:02d}: {a.year}Pま 개념 {len(cs)}개 (강조 줄 {sum(len(c["lines"]) for c in cs)}) → {out.relative_to(R)}')
    for k, c in enumerate(cs, 1):
        print(f'{k:2d}. {"★" if c["past_mark"] else " "} {c["concept"]}  [{len(c["lines"])}줄] 기출 후보 {",".join(c["past"]) or "없음"}')
        print(f'      {c["lines"][0][:110]}')
