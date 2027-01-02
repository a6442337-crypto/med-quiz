#!/usr/bin/env python3
"""모의시험 출제 계획(교수님별 문항 수·객관식/주관식·변형 비율)을 만든다.

meta.json에 {"mock": {"total": 92, "per_hour": 2}} 이 있으면 build.py가 이 계획을 페이지에 넣고,
퀴즈 페이지 맨 위에 「모의시험」 패널이 생긴다. 실제 문항 뽑기는 브라우저가 시작할 때마다 새로 한다.

  python3 tools/mock.py neuro      계획 표 출력

계획 규칙
- 수업 시간: state/timetable.json에서 과목 접두어(config/subjects.yaml prefix)가 붙은 강의의 교시 수(빨간 글씨=시험 제외).
- 문항 수: 기본 시간당 per_hour 문항. total과 맞지 않으면 total을 수업 시간에 비례해 나누고(최대 나머지 방식),
  남는 문항은 나머지가 큰 교수님(동률이면 수업이 많은 교수님)께 1문항씩.
- 주관식 수: 그 교수님 기출 중 주관식 비율(주관식이 출제된 해만 셈, 같은 문항이 여러 해 나오면 해마다 셈) × 문항 수, 반올림.
  그 교수님 기출이 없으면 과목 전체 비율.
- 변형 비율: 파트 why의 연도 비교 쌍(거의 그대로 a, 보기·수치·발문만 변경 b, 다른 증례·형식 c) → (b+c)/(a+b+c).
  repeat 파트는 0(변형 문항을 넣지 않음). 쌍이 없으면 minor 0.5 · major 0.8.
- 예상 문제: meta.mock.pred = {"교수": 문항 수}가 있으면 그 수만큼 예상 문제(pred)를 먼저 뽑고 나머지를 변형·기출로 채운다.
  설정이 없으면 예상 문제는 변형 문항과 함께 뽑힌다(전과 같음).
- 올해 수업이 없는 교수님: meta.mock.add = {"교수": 문항 수}가 있으면 그 수만큼 먼저 떼어 놓고 나머지를 수업 시간으로 나눈다.
  total은 그대로다(임상표현2 최석 교수님 2문항, 사용자 결정 2027-01-02).
"""
import collections, json, re, sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from common import R, load_config, jload, subject_keys, lecture_prof

WHY = re.compile(r'거의 그대로 (\d+).*?발문만 변경 (\d+).*?형식으로 (\d+)')
DEFAULT_V = {'repeat': 0.0, 'minor': 0.5, 'major': 0.8}


def lecture_hours(slug):
    """교수 → {'hours': 교시 수, 'lectures': [강의 번호…]}"""
    cfg = load_config()
    s = next(x for x in cfg['subjects'] if x['slug'] == slug)
    tt = jload('state/timetable.json', {})
    per, prof = collections.defaultdict(set), {}
    for l in tt.get('lectures', []):
        for k in subject_keys(l, s):
            per[k['num']].update((l['date'], p) for p in l['periods'])
            prof[k['num']] = lecture_prof(l, k, s)
    # 한 칸에 강의 둘이 함께 적힌 경우(정신4·정신5가 같은 2시간)는 같은 시간을 두 번 세지 않는다(2026-12-15)
    out, slots = {}, collections.defaultdict(set)
    for n in sorted(per):
        o = out.setdefault(prof[n], {'hours': 0, 'lectures': []})
        slots[prof[n]] |= per[n]; o['hours'] = len(slots[prof[n]]); o['lectures'].append(n)
    # 학습부 번호가 없는 같은 과목 수업(보강, "5근골격계 종양학(조용진) 13:30~15:30" 같은 칸)도 그 교수님 시간에 더한다
    # (2026-12-11 근골격학 v281). 조건: 과목 강의 기간 안 · 이 과목 강의가 있는 교수 · 강의명에 과목 표기(drive_names)가 있음.
    days = [l['date'] for l in tt.get('lectures', []) if subject_keys(l, s)]
    for l in tt.get('lectures', []):
        if l['term'] != s['term'] or l['red'] or l['keys'] or not days or not (min(days) <= l['date'] <= max(days)):
            continue
        p = l['prof'] or (re.search(r'\(([가-힣]{2,4})\)', l['title']) or [None, None])[1]
        if p not in out or not any(d in l['title'] for d in s['drive_names']):
            continue
        label = '보강' if '보강' in l['title'] else re.sub(r'^\d+|\(.*$', '', l['title']).strip()
        out[p]['hours'] += len([x for x in l['periods'] if x != '점심']); out[p]['lectures'].append(label)
    return out, tt.get('title') or tt.get('version')


def vshare(chs):
    a = b = c = 0
    for ch in chs:
        m = WHY.search(ch.get('why', ''))
        if m:
            a += int(m[1]); b += int(m[2]); c += int(m[3])
    if any(ch['mode'] == 'repeat' for ch in chs):
        return 0.0, None
    if a + b + c:
        return round((b + c) / (a + b + c), 2), (a, b, c)
    return DEFAULT_V.get(chs[0]['mode'], 0.5), None


def plan(slug, meta, qs):
    cfgm = meta.get('mock')
    if not cfgm:
        return None
    total, ph = int(cfgm['total']), float(cfgm.get('per_hour', 2))
    hours, tt_ver = lecture_hours(slug)
    # 한 칸에 두 교수님이 함께 적힌 수업은 시간표에서 한 분만 잡히므로 meta.mock.hours로 정해 준다(의사윤리 2026-12-30).
    hours.update(cfgm.get('hours', {}))
    by_prof = collections.OrderedDict()
    for ch in meta['ch']:
        by_prof.setdefault(ch['prof'], []).append(ch)
    # 최근 기출이 없어 파트를 만들지 않은 강의는 meta.mock.no_exam에 교수님을 적어 뺀다(마취및외과계총론 2026-12-30).
    hours = {p: h for p, h in hours.items() if p not in cfgm.get('no_exam', [])}
    missing = [p for p in hours if p not in by_prof]
    if missing:
        raise SystemExit(f'{slug} 모의시험: 시간표 교수 {missing}가 meta.ch에 없습니다')
    profs = [p for p in by_prof if hours.get(p, {}).get('hours')]
    # 올해 시간표에 없는 교수님도 정해 준 문항 수만큼 낸다(meta.mock.add, 임상표현2 2027-01-02).
    # 시간표에 그 교수님 수업이 다시 생기면 add는 쓰지 않고 수업 시간으로 나눈다.
    add = {p: int(k) for p, k in cfgm.get('add', {}).items() if p not in profs}
    bad = [p for p in add if p not in by_prof]
    if bad:
        raise SystemExit(f'{slug} 모의시험: add 교수 {bad}가 meta.ch에 없습니다')
    share = total - sum(add.values())
    H = sum(hours[p]['hours'] for p in profs)
    if not H:
        raise SystemExit(f'{slug} 모의시험: 시간표에서 강의 시간을 찾지 못했습니다')
    # 문항 수: 기본 시간당 ph, total에 맞게 비례 배분(최대 나머지)
    raw = {p: share * hours[p]['hours'] / H for p in profs}
    n = {p: int(raw[p]) for p in profs}
    left = share - sum(n.values())
    order = sorted(profs, key=lambda p: (-(raw[p] - n[p]), -hours[p]['hours'], profs.index(p)))
    extra = set(order[:left])
    for p in extra:
        n[p] += 1
    if add:
        n.update(add)
        hours.update({p: {'hours': 0, 'lectures': ['올해 강의 없음']} for p in add})
        profs = [p for p in by_prof if p in n]
    # 주관식 비율: 주관식이 출제된 해만
    past = [x for x in qs if not x.get('v')]
    s_years = {y for x in past if x.get('t') == 's' for y in x.get('y', [])}
    chp = {c['id']: c['prof'] for c in meta['ch']}
    cnt = collections.Counter()
    for x in past:
        for y in x.get('y', []):
            if y in s_years:
                cnt[(chp[x['ch']], x.get('t') == 's')] += 1
    tot_s = sum(v for (p, s), v in cnt.items() if s); tot_all = sum(cnt.values())
    subj_ratio = tot_s / tot_all if tot_all else 0
    # 시험 출제 안내로 교수님별 문항 수·주관식 수·배점이 정해졌으면 그대로 쓴다(meta.mock.plan, 근골격학 2026-12-22).
    fixed = {r['prof']: r for r in cfgm.get('plan', [])}
    if fixed:
        miss = [p for p in fixed if p not in by_prof]
        if miss:
            raise SystemExit(f'{slug} 모의시험: plan 교수 {miss}가 meta.ch에 없습니다')
        profs = [p for p in by_prof if p in fixed]
        n = {p: int(fixed[p]['n']) for p in profs}
        extra = set()
        total = sum(n.values())
    rows = []
    for p in profs:
        cs, cm = cnt[(p, True)], cnt[(p, False)]
        ratio = cs / (cs + cm) if cs + cm else subj_ratio
        ns = min(n[p], int(n[p] * ratio + 0.5))
        if p in fixed:
            ns = int(fixed[p].get('ns', 0))
        vs, pairs = vshare(by_prof[p])
        vs = cfgm.get('vshare', {}).get(p, vs)  # 변형 문항이 적은 과목은 meta.mock.vshare로 줄인다(의료정보학 2026-12-23)
        rows.append({'prof': p, 'ch': [c['id'] for c in by_prof[p]], 'mode': by_prof[p][0]['mode'],
                     'hours': hours[p]['hours'], 'lectures': hours[p]['lectures'], 'n': n[p], 'extra': p in extra,
                     'ns': ns, 'nm': n[p] - ns, 'sratio': round(ratio, 2), 'sbase': [cs, cm] if cs + cm else None,
                     'vshare': vs, 'pairs': pairs})
        if cfgm.get('pred', {}).get(p):  # 예상 문제(pred)를 섞을 문항 수 — 변형 비율과 따로 센다(의료정보학 2026-12-23)
            have = sum(1 for x in qs if x.get('pred') and x.get('t') != 's' and chp.get(x['ch']) == p)
            rows[-1]['npred'] = min(int(cfgm['pred'][p]), have, n[p] - ns)
        if p in fixed:
            rows[-1].update({'pts': fixed[p]['pts'], 'how': fixed[p].get('how', '')})
    out = {'total': total, 'per_hour': ph, 'hours': H, 'timetable': tt_ver,
            's_years': sorted(s_years, reverse=True), 'subj_sratio': round(subj_ratio, 2), 'profs': rows}
    if cfgm.get('note'):  # 교수님별 배분이 추정이라는 안내(수업 시간으로 나눈 모의시험 패널에 그대로 보인다)
        out['note'] = cfgm['note']
    if cfgm.get('same'):  # 같은 문항 묶음: 한 시험에 하나만 뽑는다(모자라면 허용)
        ids = {x['id'] for x in qs} | {x['id'] for x in jload(f'data/{slug}/variants.json', [])}
        bad = [i for g in cfgm['same'] for i in g if i not in ids]
        if bad:
            raise SystemExit(f'{slug} 모의시험: same에 없는 문항 {bad}')
        out['same'] = cfgm['same']
    if fixed:
        out.update({'fixed': True, 'points': sum(r['pts'] for r in rows), 'src': cfgm.get('src', ''), 'minutes': cfgm.get('minutes', 0)})
    return out


if __name__ == '__main__':
    slug = sys.argv[1]
    d = R / 'data' / slug
    meta = json.loads((d / 'meta.json').read_text())
    qs = json.loads((d / 'past.json').read_text()) + jload(f'data/{slug}/variants.json', [])
    pl = plan(slug, meta, qs)
    if not pl:
        sys.exit('meta.json에 mock 설정이 없습니다')
    print(f"총 {pl['total']}문항 · 수업 {pl['hours']}시간 · 주관식 비율 기준 연도 {pl['s_years']} · 시간표 {pl['timetable']}")
    for r in pl['profs']:
        print(f"{r['prof']:4} {r['hours']}시간 → {r['n']:2}문항{'(+1)' if r['extra'] else '    '} 객관식 {r['nm']:2} · 주관식 {r['ns']:2} "
              f"(주관식 {r['sratio']:.0%}) · 변형 {r['vshare']:.0%} {r['mode']}" + (f" · 예상 {r['npred']}" if r.get('npred') else ''))
    print('합계', sum(r['n'] for r in pl['profs']), '· 객관식', sum(r['nm'] for r in pl['profs']), '· 주관식', sum(r['ns'] for r in pl['profs']))
