#!/usr/bin/env python3
"""Gemini 초안 받기(fetch). 일 목록은 2026-12-30부터 쓰지 않는다: gemini-runner 커넥터로 바로 맡긴다(docs/gemini-handoff.md).

아래는 옛 방식(매시간 자동화)의 설명이다. 원격 브랜치 gemini-queue의 jobs/<id>.json 하나가 일 하나다(main과 이어지지 않는 별도 브랜치라 사이트를 다시 배포하지 않는다).

  python3 tools/gemini_queue.py add --kind summary --slug forensic --lec 4 [--lec 5 …] [--ids 25-21,23-25] [--n 6] [--note "…"] [--blind]
  python3 tools/gemini_queue.py list            상태: 대기 / 초안 도착 / 끝남
  python3 tools/gemini_queue.py next            (Gemini용) 다음에 할 일 하나를 JSON으로 출력. 없으면 "할 일 없음"
  python3 tools/gemini_queue.py fetch <id>      (Claude용) 도착한 초안을 /tmp/gemini/<id>.json으로 저장하고 다른 파일을 건드렸는지 확인
  python3 tools/gemini_queue.py done <id> [--result "…"]   (Claude용) 끝난 일로 표시

일마다 초안 브랜치는 gemini/<id>, 초안 파일은 drafts/<id>.json. 목록은 Claude만 고친다. 기본 파이썬과 git만 쓴다.
"""
import argparse, datetime as dt, json, os, pathlib, re, subprocess, sys, tempfile

R = pathlib.Path(__file__).resolve().parent.parent
BR = 'gemini-queue'
KINDS = ('summary', 'variants', 'concepts', 'audit')
KST = dt.timezone(dt.timedelta(hours=9))


def git(*a, env=None, inp=None, ok=False):
    p = subprocess.run(['git', *a], cwd=R, capture_output=True, text=True, encoding='utf-8', input=inp, env={**os.environ, **(env or {})})
    if p.returncode and not ok:
        sys.exit(f"git {' '.join(a[:3])} 실패: {p.stderr.strip()}")
    return p.stdout.strip() if not p.returncode else None


def remote():
    """원격 브랜치 이름 → 커밋"""
    out = git('ls-remote', '--heads', 'origin', BR, 'gemini/*')
    return {l.split('\t')[1][len('refs/heads/'):]: l.split('\t')[0] for l in out.split('\n') if l}


def jobs():
    """(목록 커밋 또는 None, {id: 일})"""
    rem = remote()
    if BR not in rem:
        return None, {}, rem
    git('fetch', '-q', 'origin', f'refs/heads/{BR}')
    c = rem[BR]
    out = {}
    for f in (git('ls-tree', '-r', '--name-only', c, 'jobs/') or '').split('\n'):
        if f.endswith('.json'):
            j = json.loads(git('show', f'{c}:{f}'))
            out[j['id']] = j
    return c, out, rem


def save(change, msg):
    """change(jobs) → 고친 일 목록. 다른 세션이 먼저 올렸으면 새로 받아 다시 한다."""
    who = {k: v for r in ('AUTHOR', 'COMMITTER') for k, v in ((f'GIT_{r}_NAME', 'Claude (auto)'), (f'GIT_{r}_EMAIL', 'noreply@anthropic.com'))}
    for _ in range(4):
        parent, js, _rem = jobs()
        new = change(js)
        with tempfile.TemporaryDirectory() as t:
            env = {'GIT_INDEX_FILE': str(pathlib.Path(t) / 'index')}
            git('read-tree', *([parent] if parent else ['--empty']), env=env)
            for j in new:
                b = git('hash-object', '-w', '--stdin', inp=json.dumps(j, ensure_ascii=False, indent=1) + '\n')
                git('update-index', '--add', '--cacheinfo', f"100644,{b},jobs/{j['id']}.json", env=env)
            tree = git('write-tree', env=env)
        c = git('commit-tree', tree, *(['-p', parent] if parent else []), '-m', msg, env=who)
        if git('push', '-q', 'origin', f'{c}:refs/heads/{BR}', ok=True) is not None:
            return new
    sys.exit('목록을 올리지 못함: 다른 세션과 겹쳤거나 푸시 권한이 없음')


def state(j, rem):
    return '끝남' if j.get('done') else '초안 도착' if f"gemini/{j['id']}" in rem else '대기'


def add(a):
    if not a.old:
        sys.exit("이 목록은 2026-12-30부터 쓰지 않음. gemini-runner 커넥터의 start_draft로 맡길 것(docs/gemini-handoff.md). 커넥터가 안 되면 Claude가 직접 한다.")
    for l in a.lec:
        if not (R / 'data' / a.slug / 'ask' / f'lec{l:02d}.txt').exists():
            sys.exit(f'강의 본문 없음: data/{a.slug}/ask/lec{l:02d}.txt (학습부를 먼저 색인에 넣을 것)')
    if a.kind == 'concepts' and not (R / 'data' / a.slug / 'summary.json').exists():
        sys.exit('요약표가 없는 과목은 관련 개념을 이을 수 없음(요약표부터)')
    day = dt.datetime.now(KST).strftime('%Y%m%d')

    def change(js):
        new, ids = [], set(js)
        for l in a.lec:
            base = i = f'{day}-{a.slug}-lec{l:02d}-{a.kind}'
            n = 2
            while i in ids:
                i, n = f'{base}-{n}', n + 1
            ids.add(i)
            j = {'id': i, 'kind': a.kind, 'slug': a.slug, 'lec': l}
            for k, v in (('ids', [x for x in (a.ids or '').split(',') if x]), ('n', a.n), ('mode', a.mode), ('blind', a.blind), ('note', a.note)):
                if v:
                    j[k] = v
            j['added'] = dt.datetime.now(KST).isoformat(timespec='minutes')
            new.append(j)
        return new
    for j in save(change, f'일 추가: {a.slug} {a.kind}'):
        print('추가:', j['id'])


def main():
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest='cmd', required=True)
    p = sp.add_parser('add')
    p.add_argument('--kind', required=True, choices=KINDS)
    p.add_argument('--slug', required=True)
    p.add_argument('--lec', required=True, type=int, action='append')
    p.add_argument('--ids')
    p.add_argument('--n', type=int)
    p.add_argument('--mode', choices=('pm', 'rt'))
    p.add_argument('--note')
    p.add_argument('--blind', action='store_true')
    p.add_argument('--old', action='store_true', help='매시간 자동화를 다시 쓰기로 했을 때만')
    sp.add_parser('list')
    sp.add_parser('next')
    for c in ('fetch', 'done'):
        p = sp.add_parser(c)
        p.add_argument('id')
        if c == 'done':
            p.add_argument('--result', default='')
    a = ap.parse_args()
    if a.cmd == 'add':
        return add(a)
    if a.cmd == 'done':
        def change(js):
            if a.id not in js:
                sys.exit(f'없는 일: {a.id}')
            return [{**js[a.id], 'done': dt.datetime.now(KST).isoformat(timespec='minutes'), 'result': a.result}]
        save(change, f'끝남: {a.id}')
        return print('끝남:', a.id)
    _, js, rem = jobs()
    order = sorted(js.values(), key=lambda j: (j.get('added', ''), j['id']))
    if a.cmd == 'list':
        for j in order:
            print(f"{state(j, rem):6} {j['id']}  {j.get('note', '')}")
        n = [state(j, rem) for j in order]
        print(f"대기 {n.count('대기')} · 초안 도착 {n.count('초안 도착')} · 끝남 {n.count('끝남')}")
    elif a.cmd == 'next':
        j = next((j for j in order if state(j, rem) == '대기'), None)
        print(json.dumps(j, ensure_ascii=False, indent=1) if j else '할 일 없음')
    elif a.cmd == 'fetch':
        if not re.fullmatch(r'[a-z0-9-]+', a.id) or f'gemini/{a.id}' not in rem:
            sys.exit(f'초안이 아직 없음: gemini/{a.id}')
        c = rem[f'gemini/{a.id}']
        git('fetch', '-q', 'origin', f'refs/heads/gemini/{a.id}', 'refs/heads/main:refs/remotes/origin/main')
        want = f'drafts/{a.id}.json'
        body = git('show', f'{c}:{want}', ok=True)
        if body is None:
            sys.exit(f'브랜치에 {want}가 없음')
        base = git('merge-base', 'origin/main', c, ok=True)
        if base:
            other = [f for f in git('diff', '--name-only', base, c).split('\n') if f and f != want]
            if other:
                print('경고: 초안 말고 다른 파일도 바뀜(쓰지 말 것):', *other[:10])
        out = pathlib.Path(tempfile.gettempdir()) / 'gemini' / f'{a.id}.json'
        out.parent.mkdir(exist_ok=True)
        out.write_text(body, encoding='utf-8')
        print(out)


if __name__ == '__main__':
    main()
