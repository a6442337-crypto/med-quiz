#!/usr/bin/env python3
"""Gemini 초안 검사 (docs/gemini-draft.md). 모델 없이 코드로만 근거를 대조한다.

  python3 tools/gemini_check.py <초안.json>             오류·주의 출력 (오류가 있으면 exit 1)
  python3 tools/gemini_check.py <초안.json> --review    Claude 검토용: 걸린 것 + 표본(다섯에 하나)을 근거와 함께 출력. 변형문제는 전부
  python3 tools/gemini_check.py <초안.json> --out 파일  사이트에 넣을 모양으로 저장 (요약표 HTML · 변형문제 JSON · concepts.py apply용 연결표)
  python3 tools/gemini_check.py <초안.json> --compare data/<slug>/summary/<이름>.html   이미 있는 요약표와 비교

인용문이 원문에 있어도 해석이 틀릴 수 있다. 이 검사를 통과했다고 내용이 맞다는 뜻은 아니다.
kind: summary(요약표) · variants(변형문제) · concepts(관련 개념 연결) · audit(해설 대조). concepts만 beautifulsoup4·pyyaml이 필요하다.
"""
import argparse, html, json, pathlib, re, sys, unicodedata

R = pathlib.Path(__file__).resolve().parent.parent  # 기본 파이썬만으로 돌게 common.py를 부르지 않는다(Gemini 환경에 패키지가 없을 수 있음)

HEAD = ['분류', '개념', '핵심 내용', '비교 · 예시', '기출 포인트']
COLS = [9, 15, 35, 20, 21]
MAXROWS = 20  # 요약표 줄 수
MEMO = re.compile(r'doubts|skipped|\d{2,3}줄|사이트 (?:답|정답)|(?:초안|검안)본|gemini', re.I)  # 학생에게 보이는 칸에 쓰면 안 되는 내부 메모
LONG = 240  # 한 칸 글자 수가 이보다 길면 주의
NEAR = 2  # 출제 표시는 인용한 줄의 앞뒤 몇 줄까지 근거로 본다(표시만 다음 줄에 있는 경우)
# 22ま · 21,22,23Pま · 18~20ま · 王ま · Pま
MARK = re.compile(r'((?:(?:\d{2}|王)(?:\s*[,.~～·]\s*|(?=王)))*(?:\d{2}|王)?)\s*([Pp]?)[まマ]')
PRIVATE = re.compile(r'01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}|[가-힣]{2,4} ?학우')


def nfc(s):
    return unicodedata.normalize('NFC', str(s))


def flat(s):
    return re.sub(r'\s+', '', nfc(s))


def plain(s):
    return html.unescape(re.sub(r'<[^>]+>', ' ', nfc(s)))


def marks(text):
    """글에 붙은 출제 표시 → {'22ま', '26Pま', '王ま'}. 연도 없는 'ま'·'Pま'는 세지 않는다."""
    out = set()
    for years, p in MARK.findall(nfc(text)):
        p = 'P' if p else ''
        prev, rng = None, False
        for tok in re.findall(r'\d{2}|王|[~～]', years):
            if tok in '~～':
                rng = True
                continue
            if tok == '王':
                out.add(f'王{p}ま')
            elif 10 <= int(tok) <= 26:
                a = prev + 1 if rng and prev else int(tok)
                out |= {f'{y}{p}ま' for y in range(min(a, int(tok)), int(tok) + 1)}
                prev = int(tok)
            rng = False
    return out


def nums(text):
    return set(re.findall(r'\d+(?:\.\d+)?', plain(text)))


def question_text(p):
    return plain(' '.join([p.get('stem', ''), *p.get('o', []), str(p.get('A', '')), p.get('E', ''), p.get('N', '')]))


def cite(x, lines, past, e, w, other=None):
    """근거 하나를 원문과 대조 → (종류, 줄 번호 또는 문항, 근거 글) 또는 None. 오류·주의는 e·w에 더한다."""
    q = str(x.get('q', ''))
    if len(flat(q)) < 8:
        e.append(f'인용이 너무 짧음: "{q}"')
    elif 'past' in x:
        p = past.get(x['past'])
        if not p:
            e.append(f"없는 문항 {x['past']}")
        elif flat(q) not in flat(question_text(p)):
            e.append(f"문항 {x['past']}에 없는 인용: \"{q[:50]}\"")
        else:
            return 'past', p, question_text(p) + ' ' + str(x['past'])
    else:
        l = x.get('l')
        if 'lec' in x:  # 같은 과목의 다른 강의 본문(audit만)
            lines = other.get(x['lec']) if other else None
            if not lines:
                e.append(f"다른 강의 근거를 쓸 수 없음: {x['lec']}강")
                return None
        if not isinstance(l, int) or not 1 <= l < len(lines):
            e.append(f'줄 번호가 잘못됨: {l}')
        elif flat(q) in flat(lines[l]):
            return 'line', l, lines[l]
        else:
            at = [i for i, s in enumerate(lines) if flat(q) in flat(s)]
            if at:
                w.append(f'줄 번호가 다름: L{l} → L{at[0]}')
                return 'line', at[0], lines[at[0]]
            e.append(f'원문에 없는 인용(L{l}): "{q[:50]}"')
    return None


def load(path):
    d = json.loads(pathlib.Path(path).read_text(encoding='utf-8'))
    if not re.fullmatch(r'[a-z0-9]+', str(d.get('slug', ''))) or not isinstance(d.get('lec'), int):
        sys.exit('오류: slug 또는 lec 형식이 잘못됨')
    lec = R / 'data' / d['slug'] / 'ask' / f"lec{d['lec']:02d}.txt"
    if not lec.exists():
        sys.exit(f'오류: 강의 본문이 없음 {lec.relative_to(R)}')
    lines = [''] + nfc(lec.read_text(encoding='utf-8')).split('\n')  # 1부터 세기
    pf = R / 'data' / d['slug'] / 'past.json'
    past = {q['id']: q for q in json.loads(pf.read_text(encoding='utf-8'))} if pf.exists() else {}
    return d, lines, past


QID = re.compile(r'(?<![\d-])(\d\d-(?:2Q-)?\d+)(?![\d])')
ANS = re.compile(r'(?:정|사이트 |복원 )?답 ?([①-⑤])')


def answers_in(cells):
    """칸에 적힌 기출 답 → [(문항 id, 답)]. 줄(<br>)마다 문항 id 뒤에서 다음 id 앞까지의 첫 '답 ③'·'정답 ③'을 그 문항 답으로 본다.
    초안은 만든 때의 답을 적으므로, 그 뒤 사용자가 바꾼 답(work/confirmed.json → past.json)과 다르면 여기서 걸린다(2026-12-30 임상표현2 23-37)."""
    out = []
    for c in cells:
        for seg in re.split(r'<br\s*/?>', nfc(c)):
            t = plain(seg)
            ms = list(QID.finditer(t))
            for i, m in enumerate(ms):
                a = ANS.search(t[m.end():ms[i + 1].start() if i + 1 < len(ms) else len(t)])
                if a:
                    out.append((m.group(1), a.group(1)))
    return out


def check_summary(d, lines, past):
    """→ (표 전체 오류, 표 전체 주의, 줄마다 [오류, 주의])"""
    errs, warns, per = [], [], []
    if d.get('head') != HEAD:
        errs.append(f'head는 {HEAD}이어야 함')
    if not str(d.get('title', '')).strip():
        errs.append('title 없음')
    rows = d.get('rows') or []
    if not rows:
        errs.append('rows 없음')
    used, names, groups = set(), set(), []
    for r in rows:
        e, w = [], []
        per.append((e, w))
        name, cells, ev = str(r.get('name', '')).strip(), r.get('cells'), r.get('ev') or []
        if not name:
            e.append('name 없음')
        if flat(name) in names:
            e.append('같은 name이 또 있음')
        names.add(flat(name))
        g = str(r.get('group', '')).strip()
        if not g:
            e.append('group 없음')
        elif not groups or groups[-1] != g:
            if g in groups:
                e.append('같은 group이 떨어져 있음')
            groups.append(g)
        if not (isinstance(cells, list) and len(cells) == 3 and all(isinstance(c, str) for c in cells)):
            e.append('cells는 글 세 칸이어야 함')
            cells = []
        elif not plain(cells[0]).strip():
            e.append('핵심 내용이 비어 있음')
        body = ' '.join([name, str(r.get('sub', '')), *cells])
        bad = [t for t in re.findall(r'<[^>]*>', body) if t not in ('<b>', '</b>', '<br>')]
        if bad:
            e.append(f'쓸 수 없는 태그 {bad[:3]}')
        if body.count('<b>') != body.count('</b>'):
            e.append('<b>가 닫히지 않음')
        if not ev:
            e.append('근거(ev) 없음')
        near, cited, proof = '', '', ''
        for x in ev:
            c = cite(x, lines, past, e, w)
            if not c:
                continue
            proof += ' ' + c[2]
            if c[0] == 'past':
                near += ' ' + ' '.join(f'{int(v) % 100:02d}ま' for v in c[1].get('y', []))
            else:
                used.add(c[1])
                cited += ' ' + c[2]
                near += ' ' + ' '.join(lines[max(1, c[1] - NEAR):c[1] + NEAR + 1])
        for qid, ans in answers_in(cells):
            if qid in past and ans not in str(past[qid].get('A', '')):
                e.append(f"{qid} 정답은 {past[qid].get('A')}인데 {ans}로 적음")
        memo = MEMO.search(plain(body))
        if memo:
            e.append(f'내부 메모가 칸에 들어감: "{memo[0]}"')
        if any(len(plain(c)) > LONG for c in cells):
            w.append(f'한 칸이 {LONG}자를 넘음(개념을 나눌 것)')
        given = r.get('marks') if isinstance(r.get('marks'), list) else []
        got = marks(' '.join(map(str, given)))
        odd = [m for m in given if marks(str(m)) != {nfc(m)}]
        if odd:
            e.append(f'출제 표시 형식이 잘못됨: {odd[:4]}')
        if got - marks(near):
            e.append(f"근거에 없는 출제 표시: {' '.join(sorted(got - marks(near)))}")
        if marks(cited) - got:
            w.append(f"빠진 출제 표시: {' '.join(sorted(marks(cited) - got))}")
        lost = nums(' '.join(cells)) - nums(proof)
        if lost:
            w.append(f"근거 줄에 없는 숫자: {' '.join(sorted(lost))}")
    if len(rows) > MAXROWS:
        errs.append(f'줄이 {len(rows)}개로 너무 많음(최대 {MAXROWS}줄, 출제 표시와 기출이 없는 내용부터 뺄 것)')
    bare = [r.get('name') for r in rows if not r.get('marks') and isinstance(r.get('cells'), list) and not plain(str((r['cells'] + [''] * 3)[2])).strip()]
    if len(bare) > len(rows) / 4:
        warns.append(f'출제 표시도 기출도 없는 줄이 {len(bare)}개: {bare[:6]}')
    skipped = {x.get('l') for x in d.get('skipped') or [] if str(x.get('why', '')).strip()}
    for i, s in enumerate(lines):
        if '26Pま' in marks(s) and i not in skipped and not any(abs(i - u) <= NEAR for u in used):
            warns.append(f'표에 없는 26Pま 줄 L{i}: {s.strip()[:60]}')
    return errs, warns, per


def bank(slug, lec=None):
    """과목의 모든 문항 {id: 문항}. lec을 주면 근거(B)나 lec이 그 강의인 것만."""
    out = {}
    for f in ('past', 'variants'):
        p = R / 'data' / slug / f'{f}.json'
        for q in json.loads(p.read_text(encoding='utf-8')) if p.exists() else []:
            m = re.search(r'(\d+)번', q.get('B') or '')
            if not q.get('dyn') and (lec is None or (q.get('lec') or (int(m[1]) if m else 0)) == lec):
                out[q['id']] = q
    return out


def check_variants(d, lines, past):
    """변형문제 초안. 선지마다 정답 여부와 까닭·근거를 적게 해 앞뒤가 맞는지 본다. 정답이 하나뿐인지는 사람이(Claude가) 봐야 한다."""
    errs, warns, per = [], [], []
    items = d.get('items') or []
    if not items:
        errs.append('items 없음')
    meta = json.loads((R / 'data' / d['slug'] / 'meta.json').read_text(encoding='utf-8'))
    chs = {c['id']: c for c in meta['ch']}
    old, ids, stems = bank(d['slug']), set(), set()
    old_stems = {flat(plain(q.get('stem', ''))): i for i, q in old.items()}
    for x in items:
        e, w = [], []
        per.append((e, w))
        i, o, why, a = str(x.get('id', '')), x.get('o'), x.get('why'), x.get('a')
        if not re.fullmatch(r'G\d{2,3}', i) or i in ids:
            e.append('id는 겹치지 않는 G01 형식이어야 함')
        ids.add(i)
        if x.get('base') is not None and x['base'] not in past:
            e.append(f"원본 {x.get('base')} 없음")
        if x.get('base') is None and d.get('mode') not in ('pm', 'rt'):
            e.append('원본(base) 없음')
        if x.get('lv') not in ('minor', 'major'):
            e.append('lv는 minor 또는 major')
        c = chs.get(x.get('ch'))
        if not c:
            e.append(f"ch {x.get('ch')} 없음")
        elif c.get('mode') == 'repeat' and d.get('mode') not in ('pm', 'rt'):
            e.append('기출을 그대로 내는(repeat) 교수님 파트에는 만들지 않음')
        st = flat(plain(x.get('stem', '')))
        if len(st) < 8:
            e.append('발문 없음')
        if st in stems or st in old_stems:
            w.append(f"발문이 다른 문항과 똑같음({old_stems.get(st, '초안 안')})")
        stems.add(st)
        for k in ('g', 'E', 'vn'):
            if not str(x.get(k, '')).strip():
                e.append(f'{k} 비어 있음')
        body = ' '.join(map(str, [x.get('stem', ''), x.get('E', ''), *(o if isinstance(o, list) else [])]))
        if re.search(r'<(?!/?(?:b|br|div)>)[a-zA-Z/]', body):
            e.append('쓸 수 없는 태그')
        if not isinstance(o, list) or len(o) != 5 or len({flat(plain(s)) for s in o}) != 5:
            e.append('선지는 서로 다른 5개여야 함')
            continue
        if not isinstance(a, int) or not 0 <= a < 5:
            e.append('a는 0~4')
            continue
        if not isinstance(why, list) or len(why) != 5:
            e.append('why는 선지마다 하나씩 5개')
            continue
        if [k for k, y in enumerate(why) if y.get('key') is True] != [a]:
            e.append('why의 key가 true인 선지가 정답(a) 하나와 맞지 않음')
        hard = [k for k, t in enumerate(o) if re.search(r'항상|반드시|절대|언제나|전혀', plain(t))]
        if hard == [a]:
            w.append('정답 선지에만 단정하는 말이 있음')
        if x.get('lv') == 'minor' and x.get('base') in past:
            old_o = {flat(plain(t)) for t in past[x['base']].get('o', [])}
            if len(old_o) >= 4 and not old_o & {flat(plain(t)) for t in o}:
                w.append('선지를 모두 바꿨는데 minor로 적음')
        for k, y in enumerate(why):
            got = [cite(v, lines, past, e, w) for v in y.get('ev') or []]
            if not str(y.get('t', '')).strip():
                e.append(f'{k + 1}번 선지의 까닭이 없음')
            if not any(got):
                (e if k == a else w).append(f'{k + 1}번 선지의 근거가 없음')
    cnt = [sum(x.get('a') == k for x in items) for k in range(5)]
    if len(items) >= 5 and max(cnt) > .4 * len(items):
        warns.append(f'정답 위치가 쏠림 {cnt}')
    return errs, warns, per


def check_concepts(d, lines, past):
    """문항 ↔ 요약표 행 연결 초안."""
    sys.path.insert(0, str(R / 'tools'))
    import concepts
    errs, warns, per = [], [], []
    idx = concepts.row_index(d['slug'])
    find = concepts.resolver(idx)
    qs, seen = bank(d['slug']), set()
    src = R / 'data' / d['slug'] / 'concepts.json'
    have = set(json.loads(src.read_text(encoding='utf-8')).get('q', {})) if src.exists() else set()
    want = set(d.get('ids') or []) or set(bank(d['slug'], d['lec'])) - have
    word = lambda s: {t[k:k + 2] for t in re.findall(r'[가-힣]{2,}', s) for k in range(len(t) - 1)} | set(re.findall(r'[a-z]{3,}', s.lower()))
    for x in d.get('links') or []:
        e, w = [], []
        per.append((e, w))
        i, r = x.get('q'), x.get('r')
        if i not in qs or i in seen:
            e.append(f'없는 문항이거나 두 번 나옴: {i}')
            continue
        seen.add(i)
        if not isinstance(r, list) or not 1 <= len(r) <= 3:
            e.append('행은 1~3개')
            continue
        bad = [y for y in r if not find(str(y))]
        if bad:
            e.append(f'없는 요약표 행 {bad}')
        if not str(x.get('why', '')).strip():
            e.append('why 없음')
        for y in r:
            if find(str(y)) and len(word(idx[find(y)][2]['text']) & word(question_text(qs[i]))) < 4:
                w.append(f'문항과 겹치는 낱말이 거의 없음: {y}')
    seen |= {x.get('q') for x in d.get('none') or [] if str(x.get('why', '')).strip()}
    if want - seen:
        errs.append(f'빠진 문항 {len(want - seen)}개: {sorted(want - seen)[:10]}')
    return errs, warns, per


def check_audit(d, lines, past):
    """이미 있는 해설을 강의 본문과 대조한 결과."""
    other = {int(f.stem[3:]): [''] + nfc(f.read_text(encoding='utf-8')).split('\n') for f in (R / 'data' / d['slug'] / 'ask').glob('lec[0-9][0-9].txt')}
    errs, warns, per = [], [], []
    qs, seen = bank(d['slug']), set()
    want = set(d.get('ids') or []) or set(bank(d['slug'], d['lec']))
    for x in d.get('items') or []:
        e, w = [], []
        per.append((e, w))
        i, v = x.get('q'), x.get('verdict')
        if i not in qs or i in seen:
            e.append(f'없는 문항이거나 두 번 나옴: {i}')
            continue
        seen.add(i)
        if v not in ('맞음', '다름', '근거없음'):
            e.append('verdict는 맞음 · 다름 · 근거없음')
        got = [cite(y, lines, past, e, w, other) for y in x.get('ev') or []]
        if v in ('맞음', '다름') and not any(g and g[0] == 'line' for g in got):
            e.append('강의 본문 근거가 없음')
        if v in ('다름', '근거없음'):
            if not str(x.get('note', '')).strip():
                e.append('note 없음')
            if len(flat(x.get('claim', ''))) < 4 or flat(x['claim']) not in flat(question_text(qs[i])):
                e.append('claim이 그 문항에 없는 글임')
    if want - seen:
        errs.append(f'빠진 문항 {len(want - seen)}개: {sorted(want - seen)[:10]}')
    return errs, warns, per


CHECK = {'summary': check_summary, 'variants': check_variants, 'concepts': check_concepts, 'audit': check_audit}
ROWS = {'summary': 'rows', 'variants': 'items', 'concepts': 'links', 'audit': 'items'}


def convert(d, past):
    """사이트에 넣을 모양으로. 변형문제는 ok:false로 두고 Claude가 확인한 뒤 ok·vb·id를 정한다."""
    if d['kind'] == 'summary':
        return render(d)
    if d['kind'] == 'concepts':
        import concepts
        rev, find = {v: k for k, v in concepts.codes(d['slug']).items()}, concepts.resolver(concepts.row_index(d['slug']))
        return ''.join(f"{x['q']} {' '.join(rev[find(r)] for r in x['r'])}\n" for x in d['links'])  # concepts.py apply가 읽는 연결표
    if d['kind'] == 'variants':
        lec = json.loads((R / 'data' / d['slug'] / 'ask' / 'lectures.json').read_text(encoding='utf-8'))
        lec = lec.get('lectures', lec) if isinstance(lec, dict) else lec
        t = next((l for l in (lec.values() if isinstance(lec, dict) else lec) if int(l.get('lec', l.get('n', 0))) == d['lec']), {})
        out = []
        for x in d['items']:
            b = x.get('base')
            n = f"20{b[:2]}년 {b.split('-', 1)[1]}번 변형" if b else '기출 없음'
            stem = nfc(x['stem'])
            y = {'id': x['id'], 'ch': x['ch'], 'g': x['g'], 'base': b, 'lv': x['lv'], 'stem': stem if stem.startswith('<div>') else f'<div>{stem}</div>',
                 'o': x['o'], 'a': x['a'], 'E': x['E'], 'B': f"26 학습부 {d['lec']:02d}번({t.get('ver', '')}) · {t.get('title', '')}", 'N': n, 'vn': x['vn'],
                 'img': [], 'v': True, 'ok': False, 'y': []}
            if d.get('mode'):
                y['lec'] = d['lec']
            out.append(y)
        return json.dumps(out, ensure_ascii=False, indent=1) + '\n'
    sys.exit('audit은 바꿀 모양이 없음(--review로 볼 것)')


def show(kind, i, r):
    """검토용 출력"""
    ev = lambda xs, pad='   ': [print(f"{pad}근거 {x.get('past') or (str(x['lec']) + '강 ' if 'lec' in x else '') + 'L' + str(x.get('l'))}: {x.get('q')}") for x in xs or []]
    if kind == 'summary':
        print(f"--- {i}번 「{r.get('name')}」 {' '.join(map(str, r.get('marks') or []))}")
        for c in r.get('cells') or []:
            print('   ·', plain(c))
        ev(r.get('ev'))
    elif kind == 'variants':
        print(f"--- {r.get('id')} (원본 {r.get('base')}, {r.get('lv')}) {plain(r.get('stem', ''))}")
        for k, (o, y) in enumerate(zip(r.get('o') or [], r.get('why') or [])):
            print(f"   {'★' if k == r.get('a') else ' '}{k + 1}) {plain(o)} — {y.get('t')}")
            ev(y.get('ev'), '        ')
        print('   해설:', plain(r.get('E', '')), '\n   바꾼 점:', r.get('vn'))
    elif kind == 'concepts':
        print(f"--- {r.get('q')} → {r.get('r')}  {r.get('why')}")
    else:
        print(f"--- {r.get('q')} {r.get('verdict')}: “{r.get('claim', '')}” {r.get('note', '')}")
        ev(r.get('ev'))


def render(d):
    """사이트 요약표(data/<slug>/summary/*.html)와 같은 모양. 그림과 '보는 법' 안내는 Claude가 넣는다."""
    out = ['<table class="w5 wide"><colgroup>' + ''.join(f'<col style="width:{c}%">' for c in COLS) + '</colgroup><thead><tr>'
           + ''.join(f'<th>{h}</th>' for h in HEAD) + '</tr></thead><tbody>']
    rows = d['rows']
    esc = lambda s: re.sub(r'&lt;(/?b|br)&gt;', r'<\1>', html.escape(html.unescape(nfc(s)), quote=False))
    for i, r in enumerate(rows):
        loc = ''
        if i == 0 or rows[i - 1]['group'] != r['group']:
            n = next((k for k in range(i, len(rows)) if rows[k]['group'] != r['group']), len(rows)) - i
            loc = f'<td class="loc" rowspan="{n}">{esc(r["group"])}</td>'
        tag = ''.join(f'<span class="wtag">{esc(m)}</span>' for m in r.get('marks') or [])
        sub = f'<small>{esc(r["sub"])}</small>' if r.get('sub') else ''
        a, b, c = map(esc, r['cells'])
        out.append(f'<tr>{loc}<td class="name">{esc(r["name"])}{tag}{sub}</td><td>{a}</td><td>{b}</td><td class="pt">{c}</td></tr>')
    return '\n'.join(out) + '\n</tbody></table>\n'


def compare(d, lines, path):
    """이미 있는 표와 분량·출제 표시·낱말을 견준다. 원문에 없는데 두 표에 똑같은 긴 글이 있으면 베낀 것으로 의심한다."""
    sys.path.insert(0, str(R / 'tools'))
    from concepts import parse_table
    old = parse_table(pathlib.Path(path).resolve())[1]
    word = lambda s: {w for w in re.findall(r'[가-힣]{2,}|[A-Za-z]{3,}', plain(s).lower())}
    new = [(r['name'], ' '.join([r['name'], str(r.get('sub', '')), *r['cells']]), set(r.get('marks') or [])) for r in d['rows']]
    otext = ' '.join(x['text'] for x in old)
    ntext = ' '.join(plain(x[1]) for x in new)
    print(f'줄 수: 기존 {len(old)} · 초안 {len(new)}   글자 수: 기존 {len(otext)} · 초안 {len(ntext)}')
    om, nm = marks(otext), set().union(*(x[2] for x in new)) if new else set()
    print(f"26Pま가 붙은 줄: 기존 {sum('26Pま' in marks(x['text']) for x in old)} · 초안 {sum('26Pま' in x[2] for x in new)}")
    print(f"초안에만 있는 표시 종류: {' '.join(sorted(nm - om)) or '없음'} / 기존에만: {' '.join(sorted(om - nm)) or '없음'}")
    print('\n기존 표의 줄 → 초안에서 가장 비슷한 줄 (겹치는 낱말 비율이 30% 미만이면 빠졌을 수 있음)')
    for x in old:
        ow = word(x['text'])
        sc, nm_ = max(((len(ow & word(t)) / max(1, len(ow)), n) for n, t, _ in new), default=(0, '-'))
        print(f"{'빠짐? ' if sc < .3 else '      '}{sc:4.0%}  {x['key'][:28]} → {nm_[:28]}")
    src, a, b, n = flat(''.join(lines)), flat(otext), flat(ntext), 18
    same = {b[i:i + n] for i in range(len(b) - n + 1)} & {a[i:i + n] for i in range(len(a) - n + 1)}
    same = {s for s in same if s not in src}
    print(f"\n원문에 없는데 두 표가 똑같은 {n}자 토막: {len(same)}개" + (f'  예: {sorted(same)[:3]}' if same else ''))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('draft')
    ap.add_argument('--review', action='store_true')
    ap.add_argument('--out')
    ap.add_argument('--compare')
    a = ap.parse_args()
    d, lines, past = load(a.draft)
    kind = d.get('kind')
    if kind not in CHECK:
        sys.exit(f'오류: 모르는 kind {kind}')
    errs, warns, per = CHECK[kind](d, lines, past)
    if PRIVATE.search(nfc(json.dumps(d, ensure_ascii=False))):
        errs.append('전화번호 또는 "○○ 학우" 표기가 있음')
    ne = len(errs) + sum(len(e) for e, _ in per)
    nw = len(warns) + sum(len(w) for _, w in per)
    for m in errs:
        print('오류:', m)
    for m in warns:
        print('주의:', m)
    for i, (r, (e, w)) in enumerate(zip(d.get(ROWS[kind]) or [], per), 1):
        who = r.get('name') or r.get('id') or r.get('q')
        for m in e:
            print(f'오류: {i}번 「{who}」 {m}')
        for m in w:
            print(f'주의: {i}번 「{who}」 {m}')
        # 변형문제는 전부, 나머지는 걸린 것 + 다섯에 하나
        if a.review and (e or w or i % 5 == 1 or kind == 'variants' or r.get('verdict') in ('다름', '근거없음')):
            show(kind, i, r)
    if a.review:
        for x in d.get('doubts') or []:
            print(f"의문 L{x.get('l')}: {x.get('why')}")
        for x in d.get('none') or []:
            print(f"이을 행 없음 {x.get('q')}: {x.get('why')}")
    print(f"초안 {d.get('id')} ({kind}) · {len(per)}개 · 오류 {ne}개 · 주의 {nw}개")
    if a.out and ne:
        print('오류가 있어 저장하지 않음')
    elif a.out:
        pathlib.Path(a.out).write_text(convert(d, past), encoding='utf-8')
        print('저장:', a.out)
    if a.compare and not ne:
        print()
        compare(d, lines, a.compare)
    sys.exit(1 if ne else 0)


if __name__ == '__main__':
    main()
