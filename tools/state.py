#!/usr/bin/env python3
"""과목별 처리 상태와 읽은 드라이브 파일 기록.

상태 파일 (과목마다 파일 하나 → 동시에 열린 PR끼리 충돌하지 않음)
  state/subjects/<slug>.json  {status, verified, years, missing_years, pr, updated, note}
     status: done(PR까지 올림) | skipped(만들지 않음)
     verified: true(모든 문항을 올해 강의 자료로 검증) | false(미검증 문항이 있음)
     level: 검안(모든 문항을 검안으로 검증) | 초안(초안으로 검증한 문항이 있음) | null
     → verified가 false이거나 level이 초안이거나 25학습부 검증 문항이 남아 있으면 시험일까지 매일 재검증 후보(검안본·새 강의 자료 확인)
  state/sources/<slug>.json   {file_id: {name, account, kind, year, read}}
     kind: past(기출 복원) | guide(26 학습부) | other

진행 중인 작업은 상태 파일이 아니라 **열린 PR**로 판단한다(머리 브랜치 auto/<slug>-YYYYMMDD 새 과목 ·
auto/<slug>-verify-YYYYMMDD 재검증). 이 환경에서는 원격 브랜치를 지울 수 없어 머지된 브랜치가 남으므로
브랜치 존재 여부로는 판단하지 않는다. PR이 머지되기 전까지 main의 상태 파일은
바뀌지 않으므로, 브랜치가 있으면 '진행 중(검토 대기)'으로 보고 다시 만들지 않는다.

사용법
  python3 tools/state.py due [--today YYYY-MM-DD] [--subject 신경계학]
        오늘 할 일을 JSON으로 출력: {"action": "new"|"reverify"|"none", "slug": …, "waiting": […]}
  python3 tools/state.py show
  python3 tools/state.py set <slug> --status done --verified false --years 2025,2023 --missing 2024 --pr URL
  python3 tools/state.py source <slug> <file_id> --name "파일명" --account dept --kind past --year 2025
  python3 tools/state.py sources <slug>          이미 읽은 파일 목록
  python3 tools/state.py seen <slug> <file_id>   읽은 파일이면 exit 0, 아니면 1
"""
import argparse, json, re, subprocess, sys
from common import R, load_config, subject, jload, jsave, today_kst



def load_states():
    return {p.stem: json.loads(p.read_text()) for p in sorted((R / 'state/subjects').glob('*.json'))}


def load_sources(slug):
    return jload(f'state/sources/{slug}.json', {})


def open_pr_heads():
    """열린 PR의 머리 브랜치 이름 집합 (gh api, REST)."""
    url = subprocess.run(['git', '-C', str(R), 'remote', 'get-url', 'origin'], capture_output=True, text=True).stdout.strip()
    m = re.search(r'github\.com[/:]([^/]+/[^/.]+)', url)
    if not m:
        sys.exit(f'origin 원격 주소를 알 수 없습니다: {url!r}')
    r = subprocess.run(['gh', 'api', f'repos/{m.group(1)}/pulls?state=open&per_page=100', '--jq', '.[].head.ref'],
                       capture_output=True, text=True, timeout=60)
    if r.returncode:
        sys.exit(f'열린 PR 목록을 가져오지 못했습니다: {r.stderr.strip()}')
    return set(r.stdout.split())


def pending_25(slug):
    """25 학습부로 검증한 문항이 남아 있으면 True (26 학습부가 올라오면 재검증, AUTOMATION 3-13)."""
    for f in ('past.json', 'variants.json'):
        d = jload(f'data/{slug}/{f}', [])
        L = d if isinstance(d, list) else d.get('q', [])
        if any(q.get('vb') == '25학습부' for q in L if isinstance(q, dict)):
            return True
    return False


def busy_for(heads, slug, verify=False):
    pre = f'auto/{slug}-verify' if verify else f'auto/{slug}'
    return any(h == pre or (h.startswith(pre + '-') and (verify or '-verify' not in h)) for h in heads)


def _due(today, forced=None):
    cfg = load_config()
    tt = jload('state/timetable.json', None)
    if not tt:
        sys.exit('state/timetable.json이 없습니다. 먼저 tools/timetable.py parse를 실행하세요.')
    st = load_states()
    heads = open_pr_heads()
    info = tt['subjects']
    if forced:
        s = subject(cfg, forced)
        slug = s['slug']
        if busy_for(heads, slug) or busy_for(heads, slug, True):
            return {'action': 'none', 'reason': f'{slug}의 열린 PR이 있습니다(검토 대기). 머지하거나 닫은 뒤 다시 실행하세요.'}
        sv = st.get(slug, {})
        kind = 'reverify' if sv.get('status') == 'done' and (not sv.get('verified') or sv.get('level') == '초안') else 'new'
        return {'action': kind, 'slug': slug, 'name': s['name'], **(info.get(slug) or {}), 'manual': True}
    cands = []
    for s in cfg['subjects']:
        i = info.get(s['slug']) or {}
        if not s.get('auto') or not i.get('start'):
            continue
        if i['start'] < cfg['go_live'] or i['start'] > today:
            continue
        if st.get(s['slug'], {}).get('status') in ('done', 'skipped') or busy_for(heads, s['slug']):
            continue
        if i.get('exam') and i['exam'] < today:
            continue  # 시험이 이미 지난 과목은 만들지 않음
        cands.append((i['start'], cfg['subjects'].index(s), s, i))
    cands.sort(key=lambda x: (x[0], x[1]))
    if cands:
        _, _, s, i = cands[0]
        return {'action': 'new', 'slug': s['slug'], 'name': s['name'], **i,
                'waiting': [c[2]['slug'] for c in cands[1:]]}
    # 새 과목이 없으면 매일 점검(due()가 daily_list로 채움)
    return {'action': 'none', 'reason': '오늘 시작하는 과목도, 재검증할 과목도 없습니다.'}


def daily_list(today):
    """매일 점검 대상: 이미 시작했고(시작일 ≤ 오늘) 아직 시험을 안 본(오늘 ≤ 시험일) done 과목 전부, 시험일 순.
    config의 daily: false(법의학)는 뺀다. 열린 재검증 PR이 있는 과목도 뺀다(사용자 요청 2026-12-10)."""
    cfg = load_config()
    tt = jload('state/timetable.json', {}) or {}
    info = tt.get('subjects', {})
    st = load_states()
    heads = open_pr_heads()
    out = []
    for s in cfg['subjects']:
        i = info.get(s['slug']) or {}
        if s.get('daily') is False or not i.get('start') or not i.get('exam'):
            continue
        if not (i['start'] <= today <= i['exam']):
            continue
        if st.get(s['slug'], {}).get('status') != 'done':
            continue
        if busy_for(heads, s['slug'], True):
            continue
        out.append((i['exam'], s['slug']))
    return [x[1] for x in sorted(out)]


def due(today, forced=None):
    r = _due(today, forced)
    if forced:
        return r
    d = daily_list(today)
    if r.get('action') == 'none' and d:
        s = d[0]
        r = {'action': 'reverify-check', 'slug': s, 'name': subject(load_config(), s)['name'], **((jload('state/timetable.json', {}) or {}).get('subjects', {}).get(s) or {})}
    r['daily'] = d  # 매일 점검: 이 목록의 과목을 모두 5단계로 확인한다(새 과목 처리 뒤에도)
    return r


def main():
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest='cmd', required=True)
    p = sp.add_parser('due'); p.add_argument('--today'); p.add_argument('--subject')
    sp.add_parser('show')
    p = sp.add_parser('set'); p.add_argument('slug'); p.add_argument('--status')
    p.add_argument('--verified', choices=['true', 'false']); p.add_argument('--level', choices=['초안', '검안', 'none'])
    p.add_argument('--years')
    p.add_argument('--missing'); p.add_argument('--pr'); p.add_argument('--note')
    p = sp.add_parser('source'); p.add_argument('slug'); p.add_argument('file_id')
    p.add_argument('--name', required=True); p.add_argument('--account', default='dept')
    p.add_argument('--kind', default='past', choices=['past', 'guide', 'other']); p.add_argument('--year', type=int)
    p = sp.add_parser('sources'); p.add_argument('slug')
    p = sp.add_parser('seen'); p.add_argument('slug'); p.add_argument('file_id')
    a = ap.parse_args()
    if a.cmd == 'due':
        print(json.dumps(due(a.today or today_kst().isoformat(), a.subject), ensure_ascii=False, indent=1))
    elif a.cmd == 'show':
        print(json.dumps(load_states(), ensure_ascii=False, indent=1))
    elif a.cmd == 'set':
        cfg = load_config(); slug = subject(cfg, a.slug)['slug']
        v = jload(f'state/subjects/{slug}.json', {})
        if a.status: v['status'] = a.status
        if a.verified: v['verified'] = a.verified == 'true'
        if a.level: v['level'] = None if a.level == 'none' else a.level
        if a.years is not None: v['years'] = [int(x) for x in a.years.split(',') if x]
        if a.missing is not None: v['missing_years'] = [int(x) for x in a.missing.split(',') if x]
        if a.pr: v['pr'] = a.pr
        if a.note: v['note'] = a.note
        v['updated'] = today_kst().isoformat()
        jsave(f'state/subjects/{slug}.json', v); print(json.dumps({slug: v}, ensure_ascii=False))
    elif a.cmd == 'source':
        cfg = load_config(); slug = subject(cfg, a.slug)['slug']
        src = load_sources(slug)
        src[a.file_id] = {'name': a.name, 'account': a.account, 'kind': a.kind,
                          'year': a.year, 'read': today_kst().isoformat()}
        jsave(f'state/sources/{slug}.json', src)
    elif a.cmd == 'sources':
        cfg = load_config(); slug = subject(cfg, a.slug)['slug']
        for fid, v in load_sources(slug).items():
            print(f"{v['kind']:5} {v.get('year') or '':4} {fid}  {v['name']}")
    elif a.cmd == 'seen':
        cfg = load_config(); slug = subject(cfg, a.slug)['slug']
        sys.exit(0 if a.file_id in load_sources(slug) else 1)


if __name__ == '__main__':
    main()
