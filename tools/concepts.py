"""문항별 「관련 개념」: 요약표(교수님 정리표) 행 발췌 + 개념 노트.

data/<slug>/concepts.json (사람이 검수해 두는 원본)
  {"q": {"<문항 id>": {"r": ["<표 파일 stem>#<행 키>", ...], "n": "개념 노트(선택)", "nb": "노트 근거(선택)"}}}
  - r: 요약표 행 참조. 행 키 = 그 행 '질환·항목' 칸(td.name)의 첫 줄 글자(<small> 앞). 한 문항에 0~3개.
  - n: 표에 없거나 표만으로 부족한 개념을 보충하는 짧은 정리(줄마다 '- '로 시작). 학습부 기준, 없으면 교과서.
  - nb: 노트 근거(예: "26 학습부 05번 · 눈꺼풀 및 안와 질환", "교과서(Fitzpatrick)").

build가 부르는 build(slug) → <slug>/concepts.json (페이지가 해설을 열 때 불러옴)
  {"rows": {"<ref>": {"t": 표 제목, "p": 교수, "h": [열 이름], "c": [칸 HTML(rowspan 펼침)], "k": 행 키, "i": 이름 칸 번호}},
   "q": {"<id>": {"r": [...], "n": "...", "nb": "..."}}}

명령
  python3 tools/concepts.py rows <slug>              표 행 키 목록
  python3 tools/concepts.py suggest <slug> [--all]   행 참조 자동 추천(아직 없는 문항만, --all이면 전부) → data/<slug>/work/concepts_suggest.json
  python3 tools/concepts.py check <slug>             참조가 실제 행을 가리키는지·빠진 문항 검사(validate.py도 부름)
"""
import json, math, re, sys, collections
from bs4 import BeautifulSoup
from common import R

STOP = set(  # 추천 점수에서 뺄 흔한 낱말
    'the and for with are was not that this from into than over 있다 없다 가장 옳은 옳지 것은 설명 다음 중 환자 내원 하였다 보인다 소견 검사 질환 경우 위해 대한 관련 가능 알맞은 적절한'.split())


def _key(td):
    """행 키: name 칸에서 <small> 앞 글자."""
    t = BeautifulSoup(str(td), 'html.parser').td
    for s in t.find_all('small') + t.find_all(class_='wtag'):
        s.decompose()
    return re.sub(r'\s+', ' ', t.get_text(' ')).strip()


def parse_table(path):
    """표 하나 → (열 이름 목록, 행 목록[{key, cells(html, rowspan 펼침), text}])"""
    soup = BeautifulSoup(path.read_text(), 'html.parser')
    tb = soup.find('table')
    head = [re.sub(r'\s+', ' ', th.get_text(' ')).strip() for th in tb.find('thead').find_all('th')] if tb.find('thead') else []
    ncol = len(head)
    carry = {}  # 열 번호 → [남은 행 수, 칸 html]
    rows = []
    for tr in (tb.find('tbody') or tb).find_all('tr', recursive=False):
        if tr.find('th') and not tr.find('td'):
            continue
        tds = tr.find_all('td', recursive=False)
        cells, it, col, ni = [], iter(tds), 0, 0
        while True:
            if col in carry and carry[col][0] > 0:
                cells.append(carry[col][1]); carry[col][0] -= 1; col += 1
                continue
            td = next(it, None)
            if td is None:
                break
            span = int(td.get('rowspan', 1) or 1)
            inner = td.decode_contents()
            if 'name' in (td.get('class') or []):
                ni = len(cells)
            if span > 1:
                carry[col] = [span - 1, inner]
            cells.append(inner)
            for _ in range(int(td.get('colspan', 1) or 1) - 1):
                col += 1; cells.append('')
            col += 1
        name = tr.find('td', class_='name')
        if not name:
            continue
        rows.append({'key': _key(name), 'cells': cells, 'ni': ni,
                     'text': re.sub(r'\s+', ' ', BeautifulSoup(' '.join(cells), 'html.parser').get_text(' '))})
    return head, rows


def tables(slug):
    """요약표 전체 → {stem: {t, p, html, head, rows}}"""
    sm = json.loads((R / 'data' / slug / 'summary.json').read_text())
    out = {}
    for p in sm.get('profs', []):
        for it in p.get('items', []):
            if not it.get('html'):
                continue
            path = R / 'data' / slug / it['html']
            head, rows = parse_table(path)
            out[path.stem] = {'t': it['title'], 'p': p['prof'], 'html': it['html'], 'head': head, 'rows': rows}
    return out


def row_index(slug):
    idx = {}
    for stem, tb in tables(slug).items():
        for r in tb['rows']:
            idx.setdefault(f"{stem}#{r['key']}", (stem, tb, r))
    return idx


def load_q(slug):
    d = R / 'data' / slug
    qs = json.loads((d / 'past.json').read_text())
    if (d / 'variants.json').exists():
        qs += json.loads((d / 'variants.json').read_text())
    return qs


def build(slug):
    """build.py에서 부름. concepts.json이 없으면 None."""
    src = R / 'data' / slug / 'concepts.json'
    if not src.exists():
        return None
    cq = json.loads(src.read_text()).get('q', {})
    idx = row_index(slug)
    rows = {}
    for v in cq.values():
        for ref in v.get('r', []):
            if ref in idx and ref not in rows:
                stem, tb, r = idx[ref]
                rows[ref] = {'t': tb['t'], 'p': tb['p'], 'h': tb['head'][:len(r['cells'])], 'c': r['cells'], 'k': r['key'], 'i': r['ni']}
    out = {'rows': rows, 'q': {k: {kk: vv for kk, vv in v.items() if kk in ('r', 'n', 'nb')} for k, v in cq.items()}}
    s = json.dumps(out, ensure_ascii=False, separators=(',', ':'))
    (R / slug / 'concepts.json').write_text(s)
    import hashlib
    return hashlib.sha1(s.encode()).hexdigest()[:8]


def check(slug):
    """문제 목록(문자열) 반환. 없으면 []"""
    src = R / 'data' / slug / 'concepts.json'
    if not src.exists():
        return []
    cq = json.loads(src.read_text()).get('q', {})
    idx = row_index(slug)
    ids = {x['id'] for x in load_q(slug) if not x.get('dyn')}
    errs = []
    keys = collections.Counter(k for k in idx)
    for qid, v in cq.items():
        if qid not in ids:
            errs.append(f'concepts: 없는 문항 {qid}')
        for ref in v.get('r', []):
            if ref not in idx:
                errs.append(f'concepts: {qid} → 없는 요약표 행 {ref}')
        if not v.get('r') and not v.get('n'):
            errs.append(f'concepts: {qid} 행 참조도 노트도 없음')
    for qid in sorted(ids - set(cq)):
        errs.append(f'concepts: {qid} 관련 개념 없음')
    return errs


# ---- 자동 추천 (검수 전 초안) ----
def toks(s):
    s = re.sub(r'<[^>]+>', ' ', s or '').lower()
    out = [w for w in re.findall(r'[a-z][a-z0-9\-]{2,}', s) if w not in STOP]
    for w in re.findall(r'[가-힣]{2,}', s):
        if w in STOP:
            continue
        out += [w[i:i + 2] for i in range(len(w) - 1)]
    return out


def suggest(slug, every=False):
    meta = json.loads((R / 'data' / slug / 'meta.json').read_text())
    prof = {c['id']: c['prof'] for c in meta['ch']}
    tbs = tables(slug)
    docs = [(f"{s}#{r['key']}", tb['p'], collections.Counter(toks(r['text']) + toks(r['key']) * 3)) for s, tb in tbs.items() for r in tb['rows']]
    df = collections.Counter(t for _, _, c in docs for t in c)
    N = len(docs)
    idf = {t: math.log(N / (1 + n)) + 1 for t, n in df.items()}
    src = R / 'data' / slug / 'concepts.json'
    have = json.loads(src.read_text()).get('q', {}) if src.exists() else {}
    res = {}
    for x in load_q(slug):
        if x.get('dyn') or (x['id'] in have and not every):
            continue
        qc = collections.Counter(toks(x.get('stem', '')) + toks(' '.join(x.get('o', []))) + toks(x.get('E', '')) * 2 + toks(x.get('g', '')) * 2)
        p = prof.get(x.get('ch'))
        sc = []
        for ref, rp, dc in docs:
            s = sum(min(qc[t], 3) * min(dc[t], 3) * idf[t] ** 2 for t in qc if t in dc)
            norm = math.sqrt(sum((min(v, 3) * idf[t]) ** 2 for t, v in dc.items())) or 1
            s = s / norm * (1.0 if rp == p else 0.35)
            sc.append((round(s, 2), ref))
        sc.sort(reverse=True)
        res[x['id']] = {'g': x.get('g', ''), 'q': re.sub(r'<[^>]+>', '', x.get('stem', ''))[:120], 'E': x.get('E', '')[:160], 'cand': sc[:4]}
    out = R / 'data' / slug / 'work' / 'concepts_suggest.json'
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(res, ensure_ascii=False, indent=1))
    print(f'{len(res)}문항 → {out.relative_to(R)}')


if __name__ == '__main__':
    cmd, slug = sys.argv[1], sys.argv[2]
    if cmd == 'rows':
        for s, tb in tables(slug).items():
            ks = [r['key'] for r in tb['rows']]
            dup = [k for k, n in collections.Counter(ks).items() if n > 1]
            print(f"## {s} ({tb['p']}) {len(ks)}행" + (f' 중복 키: {dup}' if dup else ''))
            print('  ' + ' | '.join(ks))
    elif cmd == 'suggest':
        suggest(slug, '--all' in sys.argv)
    elif cmd == 'check':
        e = check(slug)
        print('\n'.join(e) or 'OK')
        sys.exit(1 if e else 0)
