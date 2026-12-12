#!/usr/bin/env python3
"""학습부 Q&A 색인 (사이트의 '홍렌AI'와 cloudflare/ask-worker.js가 쓴다)

  python3 tools/ask_index.py add <slug> --lec 1 --title 진료의사결정시스템 --prof 박건 --ver 검안 <본문.txt …>
      drive-mcp read_drive_file로 받은 학습부 본문(1부, 2부 … 순서대로)을 정리해
      data/<slug>/ask/lecNN.txt 로 저장하고 data/<slug>/ask/lectures.json 에 등록한다.
      같은 강의를 다시 add 하면 덮어쓴다(초안 → 검안 교체).
  python3 tools/ask_index.py scrub <slug …>
      이미 저장된 lecNN.txt에서 학생 이름(names_in)을 다시 찾아 지운다.
  python3 tools/ask_index.py build <slug>
      data/<slug>/ask/ → <slug>/ask/ (meta.json, t/NN.json 역색인, c/NN.json 조각). build.py가 자동으로 부른다.

정리(add): 학생 이름(파일 제목·'검안자 ○○○'·'맡은 ○○○입니다'에서 찾은 이름 전부)·전화번호·링크·인사말·
'○○ 학우 학습부' 표기·쪽 머리글을 지우고, '관련 기출' 덩어리(기출 문항 반복)는 뺀다. 결과 txt를 커밋 전에 훑어볼 것.
검색: 한글 두 글자(bigram)·영문 단어 → BM25. 토큰·샤드 규칙은 src/ask-core.js와 똑같아야 한다.
"""
import argparse, json, pathlib, re, sys, unicodedata
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from common import R

S = 256         # 역색인 샤드 수 (많을수록 질문 하나가 읽는 양이 줄어 Worker CPU 한도에 유리)
G = 40          # 조각 파일 하나에 든 조각 수
TARGET, MAXC = 480, 750

PHONE = re.compile(r'01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}')
URL = re.compile(r'https?://\S+|youtu\.?be\S*|www\.\S+')
PAGEHEAD = re.compile(r'[^\n]{0,40}\(\d{4}/\d{1,2}/\d{1,2}\)\s*-\s*\d+\s*-')
RUNHEAD = re.compile(r'[가-힣A-Za-z0-9]+\s*-\s*[가-힣]{2,4}\s*교수님\s*\d{1,2}번\s*[가-힣]{2,4}')
DROP_LINE = re.compile(r'안녕하세요|문의|연락|카톡|카카오|링크|녹화본|학우|검안자|초안자|수합자\)?\s*[가-힣]{2,4}입니다|맡은|작성한|검안 사항|^\[목차\]$'
                       r'|학과 공유 드라이브\)|부 중 \d+부까지|part=\d')
HEADING = re.compile(r'^([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\.|\d{1,2}\.\s|\d{1,2}\)\s|[①②③④⑤⑥⑦⑧⑨]\s|▶|<[^>]{2,40}>$)')
TOC = re.compile(r'(?:^|\s)(?:\d{1,2}\)|\d{1,2}\.|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\.)\s')
SKIP_START = re.compile(r'^(관련 기출|\d{4}\s*기출문제)')
SKIP_END = re.compile(r'^(문제 해설|관련 이론)')


NOT_NAMES = {'학번', '이전', '작년', '올해', '전년', '신경계', '감각계', '내분비', '근골격', '순환기', '호흡기', '소화기', '작년도', '올해의', '이번년'}


def names_in(text):
    """학생 이름 후보: 파일 제목 '261120 박건P 김태민', '검안자 안성민', '맡은 나민서입니다', '검안을 맡은 박지영입니다'"""
    ns = set(re.findall(r'\d{6}\s*[가-힣]{2,4}\s*[Pp]\s+([가-힣]{3})(?![가-힣])', text))
    ns |= set(re.findall(r'(?:검안자|초안자|작성자|수합자)\s*([가-힣]{3})(?:입니다|\s|$)', text))
    ns |= set(re.findall(r'맡은\s*([가-힣]{3})입니다', text))
    ns |= set(re.findall(r'교수님\s*\d{1,2}번\s*([가-힣]{3})', text))  # 쪽 머리글(뒤 글자와 붙어 나올 수 있음)
    ns |= set(re.findall(r'([가-힣]{3})\s*학우', text))
    ns |= source_names(text)
    return {n for n in ns if not n.endswith('께서') and n not in NOT_NAMES}


def source_names(text):
    """기출 복원 '[출처] … 15학번 ○○○ 학습부 / 복원자: ○○○ (전화)' 줄의 학생 이름"""
    ns = set()
    for l in text.split('\n'):
        if '[출처]' in l or '복원자' in l:
            for p in (r'복원자\s*:?\s*([가-힣]{3})(?![가-힣])', r'학번\s*([가-힣]{3})\s*학습부',
                      r'(?<![가-힣])([가-힣]{3})\s*\(\s*\)'):
                ns |= {n for n in re.findall(p, l) if not n.endswith('께서') and n not in NOT_NAMES}
    # '… 김효진학습부', '32번 김 면 학습부': 학습부 앞 낱말은 강의 제목일 수도 있어(중이염 학습부) 본문에 안 나오는 것만
    lines = text.split('\n')
    body = ''.join(l for l in lines if '[출처]' not in l and '복원자' not in l).replace(' ', '')
    for l in lines:
        if '[출처]' in l:
            for n in re.findall(r'(?<![가-힣])([가-힣]{3}|[가-힣] ?[가-힣])\s?학습부', l):
                if n not in NOT_NAMES and n.replace(' ', '') not in body:
                    ns.add(n)
    return ns  # 성+이름 세 글자만(두 글자로 지우면 본문 단어가 지워짐)


def clean(raw):
    raw = unicodedata.normalize('NFC', raw)
    names = names_in(raw)
    raw = re.sub(r'<[^>\n]*학습부[^>\n]*>', '', raw)
    raw = PAGEHEAD.sub('\n', raw); raw = RUNHEAD.sub('\n', raw)
    raw = PHONE.sub('', raw); raw = URL.sub('', raw); raw = re.sub(r'\[그림 #\d+\]', '', raw)
    for n in sorted(names, key=len, reverse=True):
        raw = raw.replace(n, '')
    out, skip = [], False
    for l in raw.split('\n'):
        l = re.sub(r'[\t  ]+', ' ', l).strip()
        if not l or l.startswith('# ') or DROP_LINE.search(l):
            continue
        if SKIP_START.match(l):
            skip = True; continue
        if skip:
            if SKIP_END.match(l) or (HEADING.match(l) and not re.match(r'^[①②③④⑤]', l)):
                skip = False
            else:
                continue
        if re.fullmatch(r'(관련 기출 ?)?관련 기출 없습니다\.?|문제 해설|관련 이론|답\s*:?\s*\d번?', l):
            continue
        out.append(l)
    return '\n'.join(out), names


def chunks_of(text):
    """줄 단위로 TARGET자 안팎 조각. 조각마다 가장 가까운 소제목(h)을 붙인다."""
    res, cur, h, ch = [], [], '', ''
    def flush():
        nonlocal cur
        t = ' '.join(cur).strip()
        if len(t) >= 60:
            res.append((ch, t))
        cur = []
    for l in text.split('\n'):
        if HEADING.match(l) and len(l) < 60:
            if sum(map(len, cur)) > TARGET * 0.6:
                flush()
            h = l
        if not cur:
            ch = h
        while len(l) > MAXC:
            cur.append(l[:MAXC]); flush(); ch = h; l = l[MAXC:]
        cur.append(l)
        if sum(map(len, cur)) >= TARGET:
            flush()
    flush()
    return res


def tokens(s):
    """src/ask-core.js tokens()와 같은 규칙"""
    s = unicodedata.normalize('NFC', s).lower()
    out = []
    for m in re.finditer(r'[가-힣]+|[a-z0-9]+', s):
        w = m.group(0)
        if w[0] <= 'z':
            if len(w) >= 2: out.append(w)
        else:
            out += [w[i:i + 2] for i in range(len(w) - 1)]
    return out


def shard(t):
    h = 0
    for c in t:
        h = (h * 31 + ord(c)) & 0xffffffff
    return h % S


def shingles(t):
    t = re.sub(r'\s+', '', t)
    return {t[i:i + 4] for i in range(0, max(1, len(t) - 3))}


def cmd_add(a):
    D = R / 'data' / a.slug / 'ask'; D.mkdir(parents=True, exist_ok=True)
    raw = '\n'.join(pathlib.Path(f).read_text() for f in a.files)
    text, names = clean(raw)
    (D / f'lec{a.lec:02d}.txt').write_text(text + '\n')
    lp = D / 'lectures.json'
    L = json.loads(lp.read_text()) if lp.exists() else []
    L = [x for x in L if x['lec'] != a.lec] + [dict(lec=a.lec, title=a.title, prof=a.prof, ver=a.ver, file=f'lec{a.lec:02d}.txt')]
    lp.write_text(json.dumps(sorted(L, key=lambda x: x['lec']), ensure_ascii=False, indent=1) + '\n')
    print(f'강의 {a.lec:02d} {a.title}: 원문 {len(raw):,}자 → 정리 {len(text):,}자 · 지운 이름 {len(names)}개')


def build(slug):
    """data/<slug>/ask → <slug>/ask. 색인이 없으면 None, 있으면 조각 수"""
    D = R / 'data' / slug / 'ask'; lp = D / 'lectures.json'
    if not lp.exists():
        return None
    L = json.loads(lp.read_text())
    import hashlib
    src = hashlib.sha1((lp.read_text() + ''.join((D / x['file']).read_text() for x in L) + str(S) + str(G)).encode()).hexdigest()[:12]
    mp = R / slug / 'ask' / 'meta.json'
    if mp.exists():  # 본문이 그대로면 다시 만들지 않는다(중복 제거가 느림)
        old = json.loads(mp.read_text())
        if old.get('src') == src:
            return old['n']
    docs = []
    for x in L:
        seen = []  # 중복 비교는 같은 강의 안에서만(반복은 주로 한 학습부의 '관련 이론'끼리) — 전체 비교는 너무 느림
        for h, t in chunks_of((D / x['file']).read_text()):
            if len(TOC.findall(t)) >= 8 and len(TOC.findall(t)) * 45 > len(t):
                continue  # 목차(번호만 줄줄이) — 검색 상위를 차지하므로 뺀다
            if h and t.startswith(h):
                t = t[len(h):].strip()
            sh = shingles(t)
            if any(len(sh & s) / max(1, len(sh | s)) > 0.6 for s in seen):
                continue  # 같은 이론이 여러 문항 해설에 반복된 경우
            seen.append(sh); docs.append([x['lec'], h, t])
    O = R / slug / 'ask'
    for p in O.rglob('*.json'):
        p.unlink()
    (O / 't').mkdir(parents=True, exist_ok=True); (O / 'c').mkdir(exist_ok=True)
    post = [dict() for _ in range(S)]; dl = []
    for i, (lec, h, t) in enumerate(docs):
        tk = tokens(h + ' ' + t); dl.append(len(tk)); tf = {}
        for w in tk:
            tf[w] = tf.get(w, 0) + 1
        for w, c in tf.items():
            post[shard(w)].setdefault(w, []).extend([i, c])
    for k in range(S):
        (O / 't' / f'{k:02d}.json').write_text(json.dumps(post[k], ensure_ascii=False, separators=(',', ':')))
    for g in range(0, len(docs), G):
        (O / 'c' / f'{g // G:02d}.json').write_text(json.dumps(docs[g:g + G], ensure_ascii=False, separators=(',', ':')))
    rng = {}  # 강의별 조각 번호 범위 [처음, 끝] — 조각은 강의 순서로 들어 있음
    for i, (lec, _, _) in enumerate(docs):
        rng.setdefault(str(lec), [i, i])[1] = i
    meta = dict(v=1, src=src, n=len(docs), S=S, G=G, avgdl=round(sum(dl) / max(1, len(dl)), 1), dl=dl, rng=rng,
                lec={str(x['lec']): dict(title=x['title'], prof=x['prof'], ver=x['ver']) for x in L})
    (O / 'meta.json').write_text(json.dumps(meta, ensure_ascii=False, separators=(',', ':')))
    return len(docs)


def main():
    ap = argparse.ArgumentParser(); sp = ap.add_subparsers(dest='cmd', required=True)
    p = sp.add_parser('add'); p.add_argument('slug'); p.add_argument('--lec', type=int, required=True)
    p.add_argument('--title', required=True); p.add_argument('--prof', required=True)
    p.add_argument('--ver', choices=['초안', '검안', '25검안'], required=True); p.add_argument('files', nargs='+')
    p = sp.add_parser('build'); p.add_argument('slug')
    p = sp.add_parser('scrub'); p.add_argument('slugs', nargs='+')
    a = ap.parse_args()
    if a.cmd == 'add':
        cmd_add(a)
    elif a.cmd == 'scrub':
        for slug in a.slugs:
            for f in sorted((R / 'data' / slug / 'ask').glob('lec*.txt')):
                t = f.read_text(); ns = source_names(t)
                for n in sorted(ns, key=len, reverse=True):
                    t = t.replace(n, '')
                if ns:
                    f.write_text(t); print(f'{slug}/{f.name}: 이름 {len(ns)}개 지움')
    else:
        n = build(a.slug)
        size = sum(f.stat().st_size for f in (R / a.slug / 'ask').rglob('*.json')) if n else 0
        print(f'{a.slug}: 조각 {n} · {size / 1024:.0f}KB' if n else f'{a.slug}: 색인 없음')


if __name__ == '__main__':
    main()
