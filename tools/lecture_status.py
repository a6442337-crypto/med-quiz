#!/usr/bin/env python3
"""시간표 탭용: 과목별로 시간표의 강의(학습부 번호)마다 사이트에 반영된 학습부 단계를 계산한다.

    python3 tools/lecture_status.py <slug>     # 표로 확인
    (build.py가 build_subject 때 <slug>/lectures.json으로 씀 → 홈의 시간표 탭이 읽음)

단계: 검안(26 검안) > 초안(26 초안) > 강의안(26 학습부가 안 나와 올해 강의안으로) > 25(25 학습부로 대체) > 없음.
근거(사이트에 실제로 들어간 것만 본다):
  - data/<slug>/ask/lectures.json   학습부 Q&A 색인의 강의별 ver (검안·초안·강의안·25검안)
  - data/<slug>/past.json·variants.json의 B   "26 학습부 NN번(검안) · 강의명"
  - data/<slug>/summary.json의 src             "26 학습부 NN번(초안) · …", "25 학습부 … — 2026 강의 08·17·18"
학습부 번호는 시간표 번호와 다를 수 있어(의료정보학·발열 등) 강의명으로 먼저 맞추고, 못 찾으면 같은 번호로 둔다.
학생 이름(시간표의 초안자·검안자)은 결과에 넣지 않는다.
"""
import difflib, json, re, sys
from common import R, jload, load_config, subject, strip_time, in_subject, subject_keys, lecture_prof

RANK = {'검안': 4, '초안': 3, '강의안': 2, '25': 1}
_ROMAN = {'Ⅰ': '1', 'Ⅱ': '2', 'Ⅲ': '3', 'III': '3', 'II': '2', 'I': '1'}


def norm(t):
    t = t or ''
    for a, b in _ROMAN.items():
        t = re.sub(rf'(?<![A-Za-z]){a}(?![A-Za-z])', b, t)
    return re.sub(r'[\s·,&/()\-:.\'"“”‘’및의]', '', t)


def sim(a, b):
    a, b = norm(a), norm(b)
    if not a or not b:
        return 0
    if len(a) >= 4 and len(b) >= 4 and (a in b or b in a):
        return .9
    return difflib.SequenceMatcher(None, a, b).ratio()


def generic(title):
    """시간표 칸에 과목명만 적힌 경우(법의학·발열)"""
    return norm(title) in {norm(s['name']) for s in load_config()['subjects']}


def title_fix():
    """config/timetable_titles.json: 학습부 키(예: 의료정보학1) → 시간표 탭에 보일 강의명(사용자 요청 2026-12-10)"""
    return {k: v for k, v in jload('config/timetable_titles.json', {}).items() if k != '_'}


def tt_title(l, cfg=None):
    """표시 이름. 접두어를 여러 과목이 함께 쓰면(임표) 키를 '<slug>:<번호>'로 적어 그 과목 칸만 바꾼다(2026-12-29)."""
    fx = title_fix()
    for k in l['keys']:
        for s in (cfg or load_config())['subjects']:
            if k in subject_keys(l, s) and f"{s['slug']}:{k['num']}" in fx:
                return fx[f"{s['slug']}:{k['num']}"]
        if f"{k['prefix']}{k['num']}" in fx:
            return fx[f"{k['prefix']}{k['num']}"]
    return strip_time(l['title'])


def tt_lectures(slug):
    """시간표에서 그 과목 강의: {번호: {title, prof, dates}} (같은 번호가 여러 칸이면 날짜를 모음)"""
    cfg = load_config(); s = subject(cfg, slug)
    data = jload('state/timetable.json', {})
    out = {}
    for l in data.get('lectures', []):
        for k in subject_keys(l, s):
            e = out.setdefault(k['num'], {'title': tt_title(l, cfg), 'prof': lecture_prof(l, k, s), 'dates': []})
            e['dates'].append(l['date'])
    return out


def put(d, num, lv, title=None, tt=None, prof=None):
    e = d.setdefault(num, {'lv': None, 'title': None, 'tt': set(), 'prof': None})
    if prof and not e['prof']:
        e['prof'] = prof
    if lv and (not e['lv'] or RANK[lv] > RANK[e['lv']]):
        e['lv'] = lv
    if title and not e['title']:
        e['title'] = title
    if tt:
        e['tt'] |= set(tt)


REF26 = re.compile(r'26\s*학습부\s*(\d+)(?:[·,]\s*(\d+))*번\s*\((검안|초안)')
REF25 = re.compile(r'25\s*학습부.*?—\s*2026\s*강의\s*([\d·,\s]+)')


def guide_levels(slug):
    """학습부 번호별 반영 단계 {num: {lv, title, tt(시간표 번호로 이미 밝힌 것)}}"""
    d = {}
    for a in jload(f'data/{slug}/ask/lectures.json', []):
        lv = '25' if a.get('ver', '').startswith('25') else a.get('ver')
        if lv in RANK:
            put(d, a['lec'], lv, a.get('title'), prof=a.get('prof'))
    texts = [q.get('B') or '' for f in ('past', 'variants') for q in jload(f'data/{slug}/{f}.json', [])]
    summ = jload(f'data/{slug}/summary.json', {})
    profs = summ if isinstance(summ, list) else summ.get('profs', summ.get('items', []))
    srcs = [i.get('src') or '' for p in profs if isinstance(p, dict) for i in p.get('items', [])]
    for t in texts + srcs:
        for m in REF26.finditer(t):
            nums = [int(x) for x in re.findall(r'\d+', m.group(0).split('번')[0].split('학습부')[1])]
            title = t.split('·', 1)[1].strip() if '·' in t else None
            for n in nums:
                put(d, n, m.group(3), title if len(nums) == 1 else None)
    for t in srcs:  # 25 학습부 표: "… — 2026 강의 08·17·18"이 시간표 번호를 직접 알려 줌
        m = REF25.search(t)
        if m:
            nums = [int(x) for x in re.findall(r'\d+', m.group(1))]
            put(d, ('25', t[:m.start()]), '25', None, nums)
    return d


def match(slug):
    """시간표 번호별 결과 {num: {'lv':…, 'via': 학습부 번호/설명}}"""
    tt = tt_lectures(slug)
    g = guide_levels(slug)
    res = {n: {'lv': None} for n in tt}

    def give(n, lv, via):
        if n in res and lv and (not res[n]['lv'] or RANK[lv] > RANK[res[n]['lv']]):
            res[n] = {'lv': lv, 'via': via}

    for key, e in g.items():
        if e['tt']:                                   # 시간표 번호가 명시됨
            for n in e['tt']:
                give(n, e['lv'], '표')
            continue
        hit = []
        if isinstance(key, int) and key in tt and (not e['title'] or generic(tt[key]['title'])
                                                    or sim(e['title'], tt[key]['title']) >= .5
                                                    or (e.get('prof') and e['prof'] == tt[key]['prof'])):
            hit = [key]                               # 같은 번호가 맞는 강의(제목이 비슷하거나 과목명만 적힌 칸·같은 교수)
        elif e['title']:                              # 번호가 다르면 강의명으로 (부분마다 가장 비슷한 강의 하나)
            for p in [p for p in re.split(r'[·,/]', e['title']) if len(norm(p)) >= 2] or [e['title']]:
                best = max(tt, key=lambda n: sim(p, tt[n]['title']), default=None)
                if best is not None and sim(p, tt[best]['title']) >= .6:
                    hit.append(best)
        for n in hit:
            give(n, e['lv'], key if isinstance(key, int) else '25')
    return res


def payload(slug):
    """<slug>/lectures.json 내용 (이름 없음)"""
    return {'slug': slug, 'lv': {str(n): v['lv'] for n, v in sorted(match(slug).items()) if v['lv']}}


def main():
    slug = sys.argv[1]
    tt = tt_lectures(slug)
    for n, v in sorted(match(slug).items()):
        print(f"{n:3} {tt[n]['dates'][0]} {(v['lv'] or '—'):3} ← {v.get('via', '')}  {tt[n]['title']} ({tt[n]['prof']})")


if __name__ == '__main__':
    main()


def export_timetable():
    """홈 시간표 탭용 timetable.json: 날짜·교시·강의명·교수·과·학습부 키만(초안자·검안자 이름과 raw는 넣지 않음)"""
    data = jload('state/timetable.json', {})
    cfg = load_config()
    # 접두어가 같은 과목이 여럿이면(임표: 임상표현과진료·임상표현1·임상표현2) 학기·기간이 맞는 과목만 잇는다
    slug_of = lambda l, k: next((s['slug'] for s in cfg['subjects'] if s['prefix'] == k['prefix'] and in_subject(l, s)), None)
    pf_of = lambda l: next((p for s in cfg['subjects'] for k in subject_keys(l, s) if (p := lecture_prof(l, k, s))), None) or l.get('prof')
    names = {a for l in data.get('lectures', []) for k in l['keys'] for a in k.get('assignees', [])}
    out = []
    for l in data.get('lectures', []):
        m = re.search(r'\(([^()]*?),\s*([A-Za-z][A-Za-z &/]*)\)', l.get('raw') or '')
        e = {'d': l['date'], 'p': l['periods'], 't': tt_title(l, cfg)}
        if pf_of(l): e['pf'] = pf_of(l)
        if m: e['dp'] = m.group(2).strip()
        if l['red']:
            e['red'] = 1
            extra = [x.strip() for x in (l.get('raw') or '').split('\n')[1:] if x.strip()]
            extra = [x for x in extra if not any(n in x for n in names)]
            if extra: e['x'] = ' '.join(extra)
        ks = [{'s': slug_of(l, k), 'n': k['num'], 'k': f"{k['prefix']}{k['num']}"} for k in l['keys']
              if slug_of(l, k) and k['prefix'] not in cfg.get('ignore_prefixes', [])]
        if ks: e['k'] = ks
        if any(n in e['t'] for n in names) and not l.get('prof') == e['t']: e['t'] = ''   # 이름이 섞인 칸은 제목을 비움(안전장치)
        if e['t'] or ks or l['red']:
            out.append(e)
    return {'version': data.get('version'), 'title': data.get('title'), 'fetched': data.get('fetched'),
            'holidays': data.get('holidays', []), 'weeks': [{'term': w['term'], 'week': w['week'], 'monday': w['monday']} for w in data.get('weeks', [])],
            'subjects': {s['slug']: s['name'] for s in cfg['subjects']}, 'lectures': out}
