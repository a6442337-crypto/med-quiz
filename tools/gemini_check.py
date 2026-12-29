#!/usr/bin/env python3
"""Gemini 초안 검사 (docs/gemini-draft.md). 모델 없이 코드로만 근거를 대조한다.

  python3 tools/gemini_check.py drafts/<id>.json              오류·주의 출력 (오류가 있으면 exit 1)
  python3 tools/gemini_check.py drafts/<id>.json --review     Claude 검토용: 걸린 줄 + 표본(5줄마다 하나)만 근거와 함께 출력
  python3 tools/gemini_check.py drafts/<id>.json --html 파일  요약표 HTML로 저장(그림 없음)
  python3 tools/gemini_check.py drafts/<id>.json --compare data/<slug>/summary/<이름>.html   이미 있는 표와 비교

오류: 인용문이 원문에 없음, 근거 없는 줄, 근거에 없는 출제 표시, 형식·금지어.
주의: 근거에 없는 숫자, 빠진 출제 표시, 표에 들어가지 않은 올해 강조(26Pま) 줄.
인용문이 맞아도 해석이 틀릴 수 있다. 이 검사를 통과했다고 내용이 맞다는 뜻은 아니다.
"""
import argparse, html, json, pathlib, re, sys, unicodedata

R = pathlib.Path(__file__).resolve().parent.parent  # 기본 파이썬만으로 돌게 common.py를 부르지 않는다(Gemini 환경에 패키지가 없을 수 있음)

HEAD = ['분류', '개념', '핵심 내용', '비교 · 예시', '기출 포인트']
COLS = [9, 15, 35, 20, 21]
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


def check(d, lines, past):
    """→ (표 전체 오류, 표 전체 주의, 줄마다 [오류, 주의])"""
    errs, warns, per = [], [], []
    if d.get('kind') != 'summary':
        errs.append(f"모르는 kind: {d.get('kind')}")
    if d.get('head') != HEAD:
        errs.append(f'head는 {HEAD}이어야 함')
    if not str(d.get('title', '')).strip():
        errs.append('title 없음')
    rows = d.get('rows') or []
    if not rows:
        errs.append('rows 없음')
    if PRIVATE.search(nfc(json.dumps(d, ensure_ascii=False))):
        errs.append('전화번호 또는 "○○ 학우" 표기가 있음')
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
            q = str(x.get('q', ''))
            if len(flat(q)) < 8:
                e.append(f'인용이 너무 짧음: "{q}"')
                continue
            if 'past' in x:
                p = past.get(x['past'])
                if not p:
                    e.append(f"없는 문항 {x['past']}")
                    continue
                src = ' '.join([p.get('stem', ''), *p.get('o', []), str(p.get('A', '')), p.get('E', ''), p.get('N', '')])
                if flat(q) not in flat(plain(src)):
                    e.append(f"문항 {x['past']}에 없는 인용: \"{q[:50]}\"")
                    continue
                y = {f'{int(v) % 100:02d}ま' for v in p.get('y', [])}
                near += ' ' + ' '.join(y)
                proof += ' ' + plain(src) + ' ' + str(x['past'])
                continue
            l = x.get('l')
            if not isinstance(l, int) or not 1 <= l < len(lines):
                e.append(f'줄 번호가 잘못됨: {l}')
                continue
            if flat(q) not in flat(lines[l]):
                at = [i for i, s in enumerate(lines) if flat(q) in flat(s)]
                if not at:
                    e.append(f'원문에 없는 인용(L{l}): "{q[:50]}"')
                    continue
                w.append(f'줄 번호가 다름: L{l} → L{at[0]}')
                l = at[0]
            used.add(l)
            cited += ' ' + lines[l]
            proof += ' ' + lines[l]
            near += ' ' + ' '.join(lines[max(1, l - NEAR):l + NEAR + 1])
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
    skipped = {x.get('l') for x in d.get('skipped') or [] if str(x.get('why', '')).strip()}
    for i, s in enumerate(lines):
        if '26Pま' in marks(s) and i not in skipped and not any(abs(i - u) <= NEAR for u in used):
            warns.append(f'표에 없는 26Pま 줄 L{i}: {s.strip()[:60]}')
    return errs, warns, per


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
    ap.add_argument('--html')
    ap.add_argument('--compare')
    a = ap.parse_args()
    d, lines, past = load(a.draft)
    errs, warns, per = check(d, lines, past)
    ne = len(errs) + sum(len(e) for e, _ in per)
    nw = len(warns) + sum(len(w) for _, w in per)
    for m in errs:
        print('오류:', m)
    for m in warns:
        print('주의:', m)
    for i, (r, (e, w)) in enumerate(zip(d.get('rows') or [], per), 1):
        for m in e:
            print(f"오류: {i}번 줄 「{r.get('name')}」 {m}")
        for m in w:
            print(f"주의: {i}번 줄 「{r.get('name')}」 {m}")
        if a.review and (e or w or i % 5 == 1):
            print(f"--- {i}번 「{r.get('name')}」 {' '.join(map(str, r.get('marks') or []))}" + ('' if e or w else ' (표본)'))
            for c in r.get('cells') or []:
                print('   ·', plain(c))
            for x in r.get('ev') or []:
                print(f"   근거 {x.get('past') or 'L' + str(x.get('l'))}: {x.get('q')}")
    if a.review:
        for x in d.get('doubts') or []:
            print(f"의문 L{x.get('l')}: {x.get('why')}")
    print(f"초안 {d.get('id')} · {len(per)}줄 · 오류 {ne}개 · 주의 {nw}개")
    if a.html and not ne:
        pathlib.Path(a.html).write_text(render(d), encoding='utf-8')
        print('저장:', a.html)
    elif a.html:
        print('오류가 있어 HTML을 저장하지 않음')
    if a.compare and not ne:
        print()
        compare(d, lines, a.compare)
    sys.exit(1 if ne else 0)


if __name__ == '__main__':
    main()
