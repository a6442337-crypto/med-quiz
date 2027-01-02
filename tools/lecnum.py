#!/usr/bin/env python3
"""문제 풀기 설정의 「학습부 번호」(사용자 요청 2027-01-02): 문항의 근거(B)에서 올해 학습부 번호를 읽는다.

    python3 tools/lecnum.py            # 과목마다 번호 개수와 번호 없는 문항
    python3 tools/lecnum.py <slug>     # 번호별 문항 수·강의명까지
    (build.py가 build_subject 때 문항마다 L=["05"]을, meta에 lecs=[{n,t}]를 페이지에만 넣는다. data/의 문항 파일은 바꾸지 않는다)

읽는 법
  - "26 학습부 05번(검안) · …", "26 학습부 12·18번", "26 학습부 07-1번", "강의 03 …"(내분비학), "2026 강의 23 …", "… 강의 33 범위"
  - 근거가 두 학습부면 둘 다 넣는다. 괄호 안의 번호("같은 기출이 02번 학습부에도 실림" 등)는 괄호 밖에 번호가 없을 때만 쓴다.
  - 25 학습부의 작년 번호, 22 학습부 번호는 올해 번호가 아니라서 쓰지 않는다. 변형 문항에 번호가 없으면 원본 기출의 번호를 쓴다.
  - 정할 수 없으면 비워 둔다 → 화면에 「번호 없음」으로 묶인다(추측해서 채우지 않는다).
"""
import collections, json, re, sys
from common import R, jload

NUM = r'\d+(?:-\d)?(?:[·,]\d+(?:-\d)?)*'
REF = re.compile(rf'26\s*(?:학습부|강의안)\s*({NUM})번|(?:2026\s*)?강의\s+({NUM})(?![\d번])')


def refs(t):
    out = []
    for m in REF.finditer(t):
        for n in re.split(r'[·,]', m.group(1) or m.group(2)):
            a, _, b = n.partition('-')
            out.append(a.zfill(2) + ('-' + b if b else ''))
    return list(dict.fromkeys(out))


def nums(B):
    B = B or ''
    return refs(re.sub(r'\([^()]*\)', ' ', B)) or refs(B)


def title_of(B):
    m = re.match(r'(?:26\s*학습부\s*[\d-]+번\([^)]*\)\s*·\s*|(?:2026\s*)?강의\s+\d+\s+)(.+)', B or '')
    return re.split(r'\s+[·/(]|\s*\(|\n', m.group(1))[0].strip() if m else ''


def apply(slug, qs):
    """qs의 문항에 L을 넣고 [{n, t}]를 돌려준다(번호 순)."""
    by = {x['id']: x for x in qs}
    L = {x['id']: nums(x.get('B')) for x in qs}
    for x in qs:
        if not L[x['id']] and x.get('v') and x.get('base') in by:
            L[x['id']] = L[x['base']]
    # '05-1번'처럼 나뉜 번호: 나뉘지 않은 05번도 쓰는 과목이면 05번으로 묶고, 아니면(07-1·07-2가 다른 강의) 그대로 둔다
    plain = {n for v in L.values() for n in v if '-' not in n}
    tt = collections.defaultdict(collections.Counter)
    for x in qs:
        v = list(dict.fromkeys(n.split('-')[0] if n.split('-')[0] in plain else n for n in L[x['id']]))
        if v:
            x['L'] = v
            t = title_of(x.get('B'))
            if t and len(v) == 1:
                tt[v[0]][t] += 1
    ask = {str(a['lec']).zfill(2): a.get('title') for a in jload(f'data/{slug}/ask/lectures.json', [])}
    return [{'n': n, 't': ask.get(n) or (tt[n].most_common(1)[0][0] if tt[n] else '')} for n in sorted({n for x in qs for n in x.get('L', [])})]


def load(slug):
    return [x for f in ('past', 'variants') for x in jload(f'data/{slug}/{f}.json', [])]


def main():
    for s in sys.argv[1:] or sorted(p.parent.name for p in (R / 'data').glob('*/meta.json')):
        qs = load(s)
        lecs = apply(s, qs)
        no = [x['id'] for x in qs if not x.get('L')]
        print(f'{s:9} {len(qs)}문항 · 번호 {len(lecs)}개 · 번호 없음 {len(no)}', ' '.join(no))
        if sys.argv[1:]:
            for l in lecs:
                print(f"   {l['n']:5} {sum(l['n'] in x.get('L', []) for x in qs):4}  {l['t']}")


if __name__ == '__main__':
    main()
