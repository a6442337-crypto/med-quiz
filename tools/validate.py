#!/usr/bin/env python3
"""데이터 검사: 정답 인덱스, 선지 중복, 필수 필드, 그림 파일, 변형 원본, 요약자료, 관련 개념, 금지어.

  python3 tools/validate.py [slug …]     문제가 있으면 exit 1
"""
CIR = "①②③④⑤⑥⑦"
import json, pathlib, re, sys, unicodedata
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from common import R, OLD_HANGUL_RE

# 사이트·PDF·데이터에 넣지 않는 것: 학생 개인정보(전화번호, '○○ 학우' 같은 이름 표기).
# '학습부'라는 출처 표기는 허용(2026-11-16 사용자 결정).
FORBIDDEN_RE = [(re.compile(r'01[016789]-?\d{3,4}-?\d{4}'), '전화번호'), (re.compile(r'[가-힣]{2,4}\s*학우'), "'○○ 학우' 이름 표기"),
                # 학습부 파일명 형식 'NN번 과목 YYMMDD 교수P 담당학생' — 학생 이름이 들어 있음
                (re.compile(r'\d{2}번[\s_]*[가-힣]+[\s_]*\d{6}[\s_]*[가-힣]{2,4}[Pp][\s_]*[가-힣]{2,4}'), '학습부 파일명(학생 이름)')]
MODES = {'repeat', 'minor', 'major'}
REQ_PAST = ['id', 'keys', 'ch', 'g', 'stem', 'o', 'a', 'A', 'E', 'B', 'N', 'img', 'v', 'y', 'ok']
REQ_VAR = ['id', 'ch', 'base', 'lv', 'stem', 'o', 'a', 'E', 'B', 'N', 'img', 'v', 'ok']


def check(slug):
    errs, warns = [], []
    d = R / 'data' / slug
    meta = json.loads((d / 'meta.json').read_text())
    past = json.loads((d / 'past.json').read_text())
    var = json.loads((d / 'variants.json').read_text()) if (d / 'variants.json').exists() else []
    for k in ('slug', 'name', 'title', 'years', 'ch', 'verified'):
        if k not in meta: errs.append(f'meta.{k} 없음')
    chs = {c['id']: c for c in meta.get('ch', [])}
    for c in chs.values():
        if c.get('mode') not in MODES: errs.append(f"ch {c['id']} mode={c.get('mode')}")
        if c.get('tag') not in (None, '', '야마', '선지 변형', '발문 변형', '탈마'): errs.append(f"ch {c['id']} tag={c.get('tag')}")
        for k in ('title', 'prof', 'why'):
            if not c.get(k): errs.append(f"ch {c['id']} {k} 없음")
    ids = set()
    for x in past + var:
        tag = f"{slug}:{x.get('id')}"
        req = ([k for k in REQ_VAR if k != 'lv'] if x.get('fa') else REQ_VAR) if x.get('v') else REQ_PAST
        for k in req:
            if k not in x: errs.append(f'{tag} {k} 없음')
        if x.get('id') in ids: errs.append(f'{tag} id 중복')
        ids.add(x.get('id'))
        o = x.get('o', [])
        if x.get('t') == 's':  # 주관식: o=[], a=-1, A=모범답, acc=자동 채점 인정 답(빈 목록이면 스스로 채점)
            if x.get('v') and not x.get('pred') and not x.get('fa'): errs.append(f'{tag} 변형 문항은 주관식 불가(사용자 요청 예상 주관식은 pred:true)')
            if o or x.get('a') != -1: errs.append(f'{tag} 주관식인데 o/a가 있음')
            if not str(x.get('A', '')).strip(): errs.append(f'{tag} 주관식 답(A) 비어 있음')
            if not isinstance(x.get('acc'), list): errs.append(f'{tag} 주관식 acc 없음')
        elif x.get('t') == 'm':  # 복수 정답: a=정답 선지 번호 목록(2개 이상, 오름차순), A=①③ 꼴
            a = x.get('a')
            if not (isinstance(a, list) and len(a) >= 2 and a == sorted(set(a)) and all(isinstance(i, int) and 0 <= i < len(o) for i in a)): errs.append(f'{tag} 복수 정답 a={a}')
            elif x.get('A') and x['A'] != ''.join(CIR[i] for i in a): errs.append(f"{tag} 복수 정답 A={x['A']}가 a와 다름")
        elif x.get('t') is not None: errs.append(f"{tag} t={x.get('t')} (s·m만 가능)")
        if x.get('t') == 's': pass
        elif not (2 <= len(o) <= 7): errs.append(f'{tag} 선지 수 {len(o)}')
        if len(set(map(str.strip, o))) != len(o):
            # 기출은 복원 원문 그대로 둘 수 있음(경고), 변형 문항은 오류
            (errs if x.get('v') else warns).append(f'{tag} 선지 중복')
        if x.get('t') not in ('s', 'm') and (not isinstance(x.get('a'), int) or not (0 <= x['a'] < len(o))): errs.append(f'{tag} 정답 인덱스 {x.get("a")}')
        if x.get('ch') not in chs: errs.append(f'{tag} ch {x.get("ch")} 없음')
        if not str(x.get('E', '')).strip(): errs.append(f'{tag} 해설 비어 있음')
        if x.get('vb') not in (None, '초안', '검안', '교과서', '25학습부', '강의안', '피드백'): errs.append(f"{tag} vb={x.get('vb')} (초안|검안|강의안|교과서|25학습부|피드백만 가능)")
        if 'low' in x and (x.get('v') or not isinstance(x['low'], list) or not x['low'] or not set(x['low']) <= set(x.get('keys', []))): errs.append(f"{tag} low={x['low']} (정답률이 낮았던 기출 번호를 keys에서 골라 목록으로)")
        if x.get('ok') is False and x.get('vb'): errs.append(f'{tag} 미검증(ok:false)인데 vb가 있음')
        if x.get('ok') is True and not x.get('vb') and slug != 'endo': warns.append(f'{tag} 검증됨인데 vb(초안|검안) 없음')
        for r in x.get('orig', []):  # 「원본 사진 보기」 버튼: 로그인해야 열리는 학과 드라이브 파일만. 쪽이 없는 hwp는 「NN번 문항 사진」
            if not re.fullmatch(r'https://drive\.google\.com/file/d/[\w-]+/view', r.get('u', '')) or not re.search(r'\d+(쪽|번 문항 사진)$', r.get('t', '')): errs.append(f'{tag} orig {r}')
        for r in x.get('cr', []):
            if not r.get('u', '').startswith('https://') or not r.get('t'): errs.append(f'{tag} cr {r}')
        for s in x.get('img', []):
            if not (R / slug / s).exists(): errs.append(f'{tag} 그림 없음 {s}')
        if not x.get('v'):
            for k in x.get('keys', []):
                if not re.fullmatch(r'\d\d-(2Q-)?\d+(-\d+)?', k): errs.append(f'{tag} key 형식 {k}')
            if sorted({2000 + int(k[:2]) for k in x.get('keys', [])}) != x.get('y'): errs.append(f'{tag} y가 keys와 다름')
    pids = {x['id'] for x in past}
    talma = meta.get('talma')  # 탈마 예고 과목: 26Pま 개념 변형(pm) 허용 (AUTOMATION.md 3-7b, 근골격학 2026-12-16)
    rprofs = meta.get('retake_profs') or []  # 재시 출제 교수님 이름 목록 → 과목 페이지에 「재시」 태그
    for p in set(rprofs) - {c.get('prof') for c in chs.values()}: errs.append(f'{slug}: retake_profs의 교수 {p}는 파트에 없음')
    for x in var:
        if x.get('pm'):
            if not talma: errs.append(f"{slug}:{x['id']} pm 문항인데 meta.talma 없음")
            if not isinstance(x.get('lec'), int): errs.append(f"{slug}:{x['id']} pm 문항 lec(강의 번호) 없음")
            if x.get('ok') is not True or x.get('vb') not in ('검안', '초안'): errs.append(f"{slug}:{x['id']} pm 문항은 26 학습부로 확인(ok:true, vb 검안|초안)")
        if x.get('rt'):  # 재시 대비 문항(docs/variation-rules.md §3-2): 재시 출제 교수님(meta.retake_profs)만, 야마(repeat) 파트도 가능
            if chs.get(x.get('ch'), {}).get('prof') not in rprofs: errs.append(f"{slug}:{x['id']} rt 문항인데 meta.retake_profs의 교수님이 아님")
            if not isinstance(x.get('lec'), int): errs.append(f"{slug}:{x['id']} rt 문항 lec(강의 번호) 없음")
            if x.get('ok') is not True or x.get('vb') != '검안': errs.append(f"{slug}:{x['id']} rt 문항은 26 학습부 검안본으로 확인(ok:true, vb 검안)")
        if (x.get('pred') or x.get('fa') or x.get('pm') or x.get('rt')) and x.get('base') is None: pass  # 사용자 요청 예상 문항·형성평가·26Pま 개념 문항·재시 대비 문항은 원본 없이 가능
        elif x.get('base') not in pids: errs.append(f"{slug}:{x['id']} 원본 {x.get('base')} 없음")
        if not x.get('fa') and x.get('lv') not in ('minor', 'major'): errs.append(f"{slug}:{x['id']} lv={x.get('lv')}")
        if chs.get(x.get('ch'), {}).get('mode') == 'repeat' and not x.get('pred') and not x.get('fa') and not (talma and x.get('pm')) and not x.get('rt'): errs.append(f"{slug}:{x['id']} 반복 파트에 변형 문항")
    if var:  # 정답 위치 쏠림 경고 (변형 규칙: 고르게)
        cnt = [sum(1 for x in var if x['a'] == i) for i in range(5)]
        if max(cnt) > 0.4 * len(var) and len(var) >= 10: warns.append(f'{slug}: 변형 정답 위치 쏠림 {cnt}')
    trends = json.loads((d / 'trends.json').read_text()) if (d / 'trends.json').exists() else None
    if trends is not None:
        tprofs = {p.get('prof') for p in trends.get('profs', [])}
        for p in tprofs - {c['prof'] for c in chs.values()}:
            warns.append(f'{slug}: trends.json의 교수 {p}는 파트에 없음(표시 안 됨)')
    summary = json.loads((d / 'summary.json').read_text()) if (d / 'summary.json').exists() else None
    if summary is not None:  # 교수님별 요약자료 → 과목 페이지 요약자료 탭(<slug>/#summary, 데이터 <slug>/summary-data.json)
        sprofs = [p.get('prof') for p in summary.get('profs', [])]
        if len(set(sprofs)) != len(sprofs): errs.append(f'{slug}: summary.json에 같은 교수가 두 번 있음')
        for p in set(sprofs) - {c['prof'] for c in chs.values()}:
            errs.append(f'{slug}: summary.json의 교수 {p}는 파트에 없음(표시 안 됨)')
        for p in summary.get('profs', []) + [{'prof': '총정리', 'items': summary.get('total', [])}]:
            for x in p.get('items', []):
                if not str(x.get('title', '')).strip(): errs.append(f"{slug}: 요약자료({p.get('prof')}) 제목 없음")
                if not x.get('html') and not x.get('img'): errs.append(f"{slug}: 요약자료({x.get('title')}) html·img 둘 다 없음")
                for k in ('img', 'pdf'):
                    if x.get(k) and not (R / slug / x[k]).exists(): errs.append(f"{slug}: 요약자료 파일 없음 {x[k]}")
                if x.get('html'):
                    f = d / x['html']
                    if not f.exists(): errs.append(f"{slug}: 요약자료 표 없음 data/{slug}/{x['html']}"); continue
                    t = f.read_text()
                    if re.search(r'<script|\son\w+=|data:image', t): errs.append(f"{slug}: {x['html']}에 스크립트·이벤트·내장 그림(data:) 사용")
                    for src in re.findall(r'src="([^"]+)"', t):
                        if not (R / slug / src).exists(): errs.append(f"{slug}: {x['html']}의 그림 없음 {src}")
                    for rx, what in FORBIDDEN_RE:
                        m = rx.search(unicodedata.normalize('NFC', t))
                        if m: errs.append(f"{slug}: {x['html']}에 {what} 포함 ({m.group(0)})")
    for f in sorted((d / 'ask').glob('*.txt')):  # 학습부 Q&A 본문(tools/ask_index.py add가 정리한 것)
        t = unicodedata.normalize('NFC', f.read_text())
        for rx, what in FORBIDDEN_RE + [(re.compile(r'https?://|youtu'), '링크')]:
            m = rx.search(t)
            if m: errs.append(f"{slug}: ask/{f.name}에 {what} 포함 ({m.group(0)})")
    # 문항별 관련 개념(data/<slug>/concepts.json): 없는 표 행·없는 문항을 가리키면 오류, 개념이 빠진 문항은 경고
    if (d / 'concepts.json').exists():
        import concepts
        for m in concepts.check(slug):
            (warns if m.endswith('관련 개념 없음') else errs).append(f'{slug}: {m}')
        t = unicodedata.normalize('NFC', (d / 'concepts.json').read_text())
        for rx, what in FORBIDDEN_RE:
            m = rx.search(t)
            if m: errs.append(f'{slug}: concepts.json에 {what} 포함 ({m.group(0)})')
    # 복원 파일에서 온 글자는 자모가 분리된(NFD) 경우가 있어 합쳐서(NFC) 검사한다
    blob = unicodedata.normalize('NFC', json.dumps([meta, past, var, trends, summary], ensure_ascii=False))
    for rx, what in FORBIDDEN_RE:
        m = rx.search(blob)
        if m: errs.append(f'{slug}: {what} 포함 ({m.group(0)})')
    if not meta.get('verified') and any(x.get('ok') for x in past + var):
        warns.append(f'{slug}: meta.verified=false인데 ok=true 문항이 있음')
    return errs, warns


def main():
    slugs = sys.argv[1:] or sorted(p.parent.name for p in (R / 'data').glob('*/meta.json'))
    allerr = []
    for s in slugs:
        e, w = check(s)
        for x in w: print('경고:', x)
        allerr += e
    gen = R / 'data'
    for p in list(gen.glob('*/gen.js')) + [R / 'src/quiz.html', R / 'src/home.html', R / 'src/summary.js', R / 'src/note.html', R / 'src/guide.html', R / 'src/timetable.html']:
        # 예외: 시간표 탭 맨 아래 데이터 제공자 표기(<p class="credit">…</p>, 사용자 요청 2026-12-10)
        txt = re.sub(r'<p class="credit">.*?</p>', '', p.read_text(), flags=re.S) if p.exists() else ''
        if p.exists() and any(rx.search(txt) for rx, _ in FORBIDDEN_RE): allerr.append(f'{p.relative_to(R)}: 개인정보 포함')
    # 옛한글(첫가끝 조합형 자모)로 깨진 글자: 과목 원본(data/<slug>) — 페이지·색인은 여기서 만들어진다(2026-12-20)
    for s in slugs:
        for base in (R / 'data' / s,):
            for f in sorted(base.rglob('*')):
                if f.suffix in ('.json', '.txt', '.html', '.js') and f.is_file():
                    t = f.read_text(errors='ignore'); m = OLD_HANGUL_RE.search(t)
                    if m: allerr.append(f'{f.relative_to(R)}: 옛한글로 깨진 글자 ({t[max(0, m.start() - 8):m.end() + 8]!r}) — tools/common.py fix_old_hangul로 고칠 것')
    # PDF 안 한글 글꼴 번호(CID) — 어긋나면 Chrome에서는 멀쩡하지만 Acrobat·Edge 등에서 한글이 사라진다(2026-12-23, tools/font_cid.py)
    import font_cid
    for s in slugs:
        for f in sorted((R / s).rglob('*.pdf')):
            if font_cid.check_pdf(f): allerr.append(f'{f.relative_to(R)}: PDF 글꼴 번호가 어긋나 한글이 사라져 보임 — python3 tools/font_cid.py fix 로 고칠 것')
    for x in allerr: print('오류:', x)
    print(f'검사 {len(slugs)}과목 · 오류 {len(allerr)}개')
    sys.exit(1 if allerr else 0)


if __name__ == '__main__':
    main()
