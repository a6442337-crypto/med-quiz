#!/usr/bin/env python3
"""data/<slug>/ → <slug>/index.html (과목 퀴즈) + index.html (과목 선택 홈)

  python3 tools/build.py            모든 과목 빌드 + 검사
  python3 tools/build.py --pdf neuro   PDF도 다시 생성 (tools/pdf.py)

빌드 전에 tools/validate.py 검사를 돌리고, 문제가 있으면 멈춘다.
"""
import re, argparse, hashlib, html, json, pathlib, subprocess, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from common import R, load_config, jload
import mock as mockplan
import ask_index
import concepts as cpt
import style as ptag
import lecture_status
import lecnum

GEN_STUB = '/* 이 과목은 자동 생성 문항이 없습니다 */'


def subjects():
    return sorted(p.parent.name for p in (R / 'data').glob('*/meta.json'))


def load_subject(slug):
    d = R / 'data' / slug
    meta = json.loads((d / 'meta.json').read_text())
    qs = json.loads((d / 'past.json').read_text())
    if (d / 'variants.json').exists():
        qs += json.loads((d / 'variants.json').read_text())
    return meta, qs


def verify_status(qs, final25=None):
    """문항들의 검증 상태 → (라벨, 개수). 라벨은 가장 약한 쪽을 따른다.
    미검증(ok=false) / 초안 검증(vb='초안') / 검안 검증(vb='검안') / 교과서(vb='교과서', 강의 근거 없음) / 강의안(vb='강의안', 학습부가 나오지 않는 강의) / 피드백(vb='피드백', 교수님 문제 피드백 강의로 확정) / 검증(vb 없음, 옛 데이터)
    final25(meta.final25: 올해 새 학습부가 나오지 않아 25 학습부가 최종 자료인 강의 설명)가 있으면 과목 표시는 '25 학습부 검증' 대신 '검안 검증'으로 한다(25 학습부도 작년 검안본, 사용자 요청 2026-12-24. 문항 배지는 그대로)."""
    c = {'미검증': 0, '초안': 0, '검안': 0, '교과서': 0, '25학습부': 0, '강의안': 0, '검증': 0}
    for x in qs:
        k = '미검증' if x.get('ok') is False else (x.get('vb') or '검증')
        c[k] = c.get(k, 0) + 1  # '피드백'은 있는 과목에만 생긴다
    n = len(qs)
    if c['미검증'] == n: label = '미검증'
    elif c['미검증']: label = '일부 검증'
    elif c['초안']: label = '초안 검증'
    elif c['25학습부']: label = '검안 검증' if final25 else '25 학습부 검증'
    elif c['검증']: label = '검증'
    else: label = '검안 검증'
    return label, c


MISSING = '[그림 누락'


def missing_figs(qs):
    """그림 누락 문항 → {학습부 번호: [문항 키…]}. 번호는 근거(B)의 '학습부 NN번' 또는 '강의 NN'에서 읽는다(없으면 '?')."""
    out = {}
    for x in qs:
        if MISSING not in x.get('stem', ''):
            continue
        nums = re.findall(r'학습부 (\d+)번', x.get('B', '')) or re.findall(r'강의 (\d+)', x.get('B', '')) or ['?']
        for n in dict.fromkeys(nums):
            out.setdefault(n, []).append(x['keys'][0] if x.get('keys') else x['id'])
    return dict(sorted(out.items(), key=lambda kv: (kv[0] == '?', int(kv[0]) if kv[0].isdigit() else 0)))


def foot_html(qs):
    """페이지 맨 아래 안내: 몇 번 학습부 사진(그림)을 읽어오지 못했는지"""
    mf = missing_figs(qs)
    if not mf:
        return ''
    k = lambda key: f"20{key[:2]} #{key[3:]}"
    rows = ''.join(f'<li><b>{"학습부 " + n.zfill(2) + "번" if n != "?" else "학습부 번호 미상"}</b> 사진 누락 — '
                   f'{len(v)}문항 ({", ".join(html.escape(k(x)) for x in v)})</li>' for n, v in mf.items())
    total = len({x for v in mf.values() for x in v})
    nums = ', '.join(n.zfill(2) + '번' for n in mf if n != '?')
    return (f'<footer class="miss"><details><summary><b>그림 누락 안내</b> · {total}문항 (학습부 {nums or "번호 미상"})</summary>'
            f'원본 복원 파일에서 그림을 읽어오지 못한 문항입니다. 해당 학습부(검안본) 파일을 받으면 그림을 채웁니다.<ul>{rows}</ul></details></footer>')


def pdf_name(meta):
    return f"{meta['name']}_기출문제집.pdf"


def wrap_dots(frag):
    """요약표 조각: 글자 사이 가운뎃점(약 이름 나열 등) 뒤에 <wbr>을 넣어 긴 영문 나열도 칸 안에서 줄바꿈되게 한다(태그 안은 건드리지 않음).
    tools/summary_render.js의 wrapDots와 같은 규칙."""
    return ''.join(p if p.startswith('<') else re.sub(r'(?<=\S)·(?=\S)', '·<wbr>', p) for p in re.split(r'(<[^>]*>)', frag))


def img_size(path):
    """JPEG·PNG 머리글에서 (너비, 높이). 읽지 못하면 None"""
    b = path.read_bytes() if path.is_file() else b''
    if b[:8] == b'\x89PNG\r\n\x1a\n':
        return int.from_bytes(b[16:20], 'big'), int.from_bytes(b[20:24], 'big')
    if b[:2] != b'\xff\xd8':
        return None
    i = 2
    while i + 9 < len(b):
        if b[i] != 0xFF:
            return None
        m = b[i + 1]
        if m == 0xFF:  # 채움 바이트
            i += 1
        elif 0xC0 <= m <= 0xCF and m not in (0xC4, 0xC8, 0xCC):
            return int.from_bytes(b[i + 7:i + 9], 'big'), int.from_bytes(b[i + 5:i + 7], 'big')
        elif m == 0x01 or 0xD0 <= m <= 0xD8:
            i += 2
        else:
            i += 2 + int.from_bytes(b[i + 2:i + 4], 'big')
    return None


def size_imgs(slug, frag):
    """요약표 조각의 <img>에 원래 크기(width·height와 --iw·--ar)를 넣는다. 그림이 늦게 떠도 표 높이가 바뀌지 않아
    스크롤이 튀지 않는다(2026-12-23). 조각 원본(data/)은 그대로 두고 summary-data.json에만 들어간다."""
    def one(m):
        tag = m.group(0)
        src = re.search(r'\ssrc="([^"]+)"', tag)
        wh = img_size(R / slug / html.unescape(src.group(1))) if src and not re.search(r'\swidth=', tag) else None
        if not wh or not all(wh):
            return tag
        v = f'--iw:{wh[0]};--ar:{wh[0] / wh[1]:.4f}'
        tag = re.sub(r'\sstyle="', f' style="{v};', tag, count=1) if ' style="' in tag else tag.replace('<img', f'<img style="{v}"', 1)
        return tag.replace('<img', f'<img width="{wh[0]}" height="{wh[1]}"', 1)
    return re.sub(r'<img\b[^>]*>', one, frag)


def merge_summary_pdfs(slug, meta, summary):
    """요약자료 PDF 합치기: 과목 전체(파트 순서 교수님 → 총정리)를 <slug>/summary/all.pdf 한 파일로,
    교수님마다(표가 2개 이상일 때) <slug>/summary/prof-NN.pdf (NN: 파트 순서). 표가 1개면 그 표 PDF를 그대로 쓴다.
    총정리표가 2개 이상이면 그것만 모은 <slug>/summary/total.pdf도 만든다.
    PDF마다 책갈피(교수님 › 표 제목)를 단다. 원본 PDF가 그대로면 다시 만들지 않는다(커밋마다 바이트가 바뀌지 않게
    data/<slug>/summary_merged.json에 원본 해시를 적어 둔다). 반환: {'all': 경로, 'profs': {교수: 경로}, 'total': 경로(있을 때)}"""
    from pypdf import PdfReader, PdfWriter
    order = list(dict.fromkeys(c['prof'] for c in meta['ch']))
    byp = {p['prof']: [i for i in p.get('items', []) if i.get('pdf') and (R / slug / i['pdf']).exists()] for p in summary.get('profs', [])}
    groups = [(p, byp[p]) for p in order if byp.get(p)]
    total = [i for i in summary.get('total', []) if i.get('pdf') and (R / slug / i['pdf']).exists()]
    out = {'all': None, 'profs': {}}
    if not groups and not total:
        return out
    targets = {f'summary/prof-{n + 1:02d}.pdf': [(p, its)] for n, (p, its) in enumerate(groups) if len(its) > 1}
    for n, (p, its) in enumerate(groups):
        out['profs'][p] = f'summary/prof-{n + 1:02d}.pdf' if len(its) > 1 else its[0]['pdf']
    if len(total) > 1:  # 총정리표만 모은 한 파일 (총정리 요약자료의 한 번에 받기 버튼)
        targets['summary/total.pdf'] = [('총정리', total)]
        out['total'] = 'summary/total.pdf'
    targets['summary/all.pdf'] = groups + ([('총정리', total)] if total else [])
    if sum(len(its) for _, its in targets['summary/all.pdf']) < 2:
        del targets['summary/all.pdf']
    else:
        out['all'] = 'summary/all.pdf'
    mf = R / 'data' / slug / 'summary_merged.json'
    old = json.loads(mf.read_text()) if mf.exists() else {}
    new = {}
    for dst, gs in targets.items():
        key = hashlib.sha1(json.dumps([(p, [(i['title'], i['pdf'], hashlib.sha1((R / slug / i['pdf']).read_bytes()).hexdigest()) for i in its]) for p, its in gs],
                                      ensure_ascii=False).encode()).hexdigest()
        new[dst] = key
        if old.get(dst) == key and (R / slug / dst).exists():
            continue
        w = PdfWriter()
        for p, its in gs:
            top = None
            for i in its:
                start = len(w.pages)
                for pg in PdfReader(str(R / slug / i['pdf'])).pages:
                    w.add_page(pg)
                if top is None:
                    top = w.add_outline_item(p if p == '총정리' else f'{p} 교수님', start)
                w.add_outline_item(i['title'], start, parent=top)
        sub = '' if dst.endswith('all.pdf') else ' — 총정리' if dst.endswith('total.pdf') else f' — {gs[0][0]} 교수님'
        w.add_metadata({'/Title': f"{meta['name']} 요약자료{sub}", '/Producer': '홍렌의 서재'})
        w.compress_identical_objects()  # 표들이 같이 쓰는 글꼴 등 중복 제거
        w._ID = None
        with open(R / slug / dst, 'wb') as f:
            w.write(f)
    for dst in set(old) - set(new):  # 쓰지 않게 된 합본은 지운다
        (R / slug / dst).unlink(missing_ok=True)
    if new != old:
        mf.write_text(json.dumps(new, ensure_ascii=False, indent=1) + '\n')
    return out


def build_subject(slug):
    meta, qs = load_subject(slug)
    past = [x for x in qs if not x.get('v')]
    ptag.apply(meta, past)  # 교수님별 세부 태그(야마·선지 변형·발문 변형·탈마) → meta.ch[].tag·tcnt·twhy
    dp = R / 'data' / slug / 'extra_dapchi.json'  # 답치기 PDF 대상 교수님 → 경향 분석 탭에 「답치기」 태그
    if dp.exists():
        cfg, prof = json.loads(dp.read_text()), {c['id']: c['prof'] for c in meta['ch']}
        meta['dapchi'] = [{'prof': prof[p['ch']], 'why': p.get('trend', '')} for p in cfg.get('profs', []) if p.get('ch') in prof]
    var = [x for x in qs if x.get('v')]
    years = sorted(meta.get('years', []))
    yr = f"{years[0]}–{years[-1]}" if years else ''
    ns = sum(1 for x in past if x.get('t') == 's')
    nf = sum(1 for x in var if x.get('fa'))  # 형성평가는 변형과 따로 셈
    sub = f"{yr} 복원 기출 {len(past)}문항" + (f"(주관식 {ns})" if ns else '') + (f" + 예상 변형 {len(var) - nf}문항" if len(var) > nf else '') + (f" + 형성평가 {nf}문항" if nf else '')
    if (R / 'data' / slug / 'gen.js').exists():
        sub += '(일부는 매번 새로 생성)'
    label, vc = verify_status(qs, meta.get('final25'))
    sub += {'미검증': ' · <b>미검증</b>(' + ('복원 답 대신 교과서·일반 의학 지식으로 다시 풀어 정함' if meta.get('answer_basis') == '교과서' else '복원 해설 기준') + ', 강의 자료가 올라오면 재검증)',
            '일부 검증': f" · <b>일부 검증</b>(검안 {vc['검안']} · 초안 {vc['초안']}" + (f" · 25 학습부 {vc['25학습부']}" if vc['25학습부'] else '') + f" · 미검증 {vc['미검증']}문항" + (f" · 교과서 {vc['교과서']}" if vc['교과서'] else '') + ")",
            '초안 검증': ' · 정답·해설은 2026년 강의 기준 · <b>초안으로 검증됨</b>(검안본이 올라오면 다시 확인)' + (f" · 25 학습부 기준 {vc['25학습부']}문항" if vc['25학습부'] else ''),
            '25 학습부 검증': ' · <b>25 학습부로 검증됨</b>' + (f"(26 검안 {vc['검안']} · 25 학습부 {vc['25학습부']}문항)" if vc['검안'] else '(올해 학습부가 없어 2025년 학습부 기준)'),
            '검안 검증': ' · 정답·해설은 2026년 강의 기준 · <b>검안으로 검증됨</b>' + (f"(26 검안 {vc['검안']} · 25 학습부 {vc['25학습부']}" + (f" · 교과서 {vc['교과서']}" if vc['교과서'] else '') + '문항)' if vc['25학습부'] else f"(강의 근거가 없는 {vc['교과서']}문항은 교과서·진료지침으로 확인)" if vc['교과서'] else ''),
            '검증': ' · 정답·해설은 2026년 강의 기준'}[label]
    if vc['강의안']: sub += f" · 올해 강의안 기준 {vc['강의안']}문항"
    if vc.get('피드백'): sub += f" · 문제 피드백 강의로 확인 {vc['피드백']}문항"
    pdf = R / slug / pdf_name(meta)
    pdf_link = f'<a class="pdf" href="{html.escape(pdf.name)}" download>문제집 PDF</a>' if pdf.exists() else ''
    sm = R / 'data' / slug / 'summary.json'  # 교수님별 요약자료 (선택, 과목 페이지 「요약자료」 탭 #summary)
    summary = json.loads(sm.read_text()) if sm.exists() else None
    sver = None  # 요약자료 캐시 버전: 표 내용(그림 크기 포함)·화면 코드(src/summary.js)가 바뀌면 바뀐다
    if summary:
        sh = hashlib.sha1(sm.read_bytes() + (R / 'src/summary.js').read_bytes())
        # 표 조각(HTML)은 data/<slug>/summary/에 두고 페이지에 그대로 넣는다 (교수님별 items + 총정리 total)
        for it in [i for pr in summary.get('profs', []) for i in pr.get('items', [])] + summary.get('total', []):
            if it.get('html'):
                it['body'] = size_imgs(slug, wrap_dots((R / 'data' / slug / it['html']).read_text()))
                sh.update(it['body'].encode())
        sver = sh.hexdigest()[:8]
    if summary and (any(p.get('items') for p in summary.get('profs', [])) or summary.get('total')):
        pdf_link = '<a href="#summary" data-v="summary">요약자료</a>' + pdf_link  # 요약자료 탭(#summary, 열 때 summary-data.json을 불러옴)
    for ex in meta.get('extra_pdfs', []):  # 추가 PDF(예: 주관식 예상 문제집) — <slug>/extra/ 에 둔다(pdf.py가 <slug>/*.pdf를 지우므로)
        if (R / slug / ex['file']).exists():
            pdf_link += f'<a class="pdf" href="{html.escape(ex["file"])}" download>{html.escape(ex["label"])}</a>'
    # 링크는 과목 페이지 상단 탭 줄(nav.tabs)에 그대로 들어간다
    gen = R / 'data' / slug / 'gen.js'
    tr = R / 'data' / slug / 'trends.json'  # 과목·교수님별 경향 분석 (선택, 페이지 맨 아래에 표시)
    trends = json.loads(tr.read_text()) if tr.exists() else None
    mock = mockplan.plan(slug, meta, qs)  # meta.mock이 있으면 모의시험 출제 계획(tools/mock.py)
    na = ask_index.build(slug)  # 학습부 Q&A 색인(data/<slug>/ask/ → <slug>/ask/), 없으면 None
    cver = cpt.build(slug)  # 문항별 관련 개념(data/<slug>/concepts.json → <slug>/concepts.json), 없으면 None
    if not cver and (R / slug / 'concepts.json').exists():
        (R / slug / 'concepts.json').unlink()
    ask = {'worker': jload('config/ask.json', {}).get('worker', ''), 'n': na, 'v': ask_ver()} if na else None
    # 재시 일정은 시간표에서만 온다(state/timetable.json subjects.<slug>.retake) → 과목 페이지는 시간표 PR에서 함께 바뀐다
    retake = (jload('state/timetable.json', {}).get('subjects', {}).get(slug) or {}).get('retake')
    lecs = lecnum.apply(slug, qs)  # 문항마다 학습부 번호 L(페이지에만 들어감), 번호·강의명 목록은 meta.lecs
    data = json.dumps({'meta': {**{k: v for k, v in meta.items() if k != 'notes'}, **({'retake': retake} if retake else {}), 'lecs': lecs}, 'q': qs, 'trends': trends, 'mock': mock, 'ask': ask, 'summary': sver, 'concepts': cver, 'sync': {'worker': jload('config/ask.json', {}).get('worker', '')}},
                      ensure_ascii=False).replace('</', '<\\/')
    page = ((R / 'src/quiz.html').read_text()
            .replace('__NAME__', html.escape(meta['name'])).replace('__SUB__', sub).replace('__PDF__', pdf_link).replace('__FOOT__', foot_html(past))
            .replace('__SYNCV__', hashlib.sha1((R / 'src/sync.js').read_bytes()).hexdigest()[:8]).replace('__GEN__', gen.read_text() if gen.exists() else GEN_STUB).replace('__DATA__', data))
    if meta.get('mock', {}).get('hero'):  # 시험 안내가 아니라 지난 시험 구성으로 짠 모의시험(신경계학 2026-12-22)은 홍보 문구를 바꾼다
        page = page.replace('시험 안내 배점대로 짠', html.escape(meta['mock']['hero']))
    (R / slug).mkdir(exist_ok=True)
    (R / slug / 'index.html').write_text(theme(page))
    sp = R / slug / 'summary.html'
    if summary:
        summary['merged'] = merge_summary_pdfs(slug, meta, summary)  # 표 PDF 합본(전체·교수님별) 받기 버튼
        sdata = json.dumps({'meta': {'name': meta['name'], 'ch': meta['ch'], 'exam': meta.get('exam')}, 'summary': summary}, ensure_ascii=False)
        (R / slug / 'summary-data.json').write_text(sdata)
        # 예전 주소(<slug>/summary.html)는 과목 페이지의 요약자료 탭으로 보낸다
        sp.write_text('<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow,noarchive,noimageindex"><meta http-equiv="refresh" content="0;url=./#summary">'
                      '<title>요약자료</title><script>location.replace("./#summary")</script></head><body><a href="./#summary">요약자료로 이동</a></body></html>\n')
    else:
        for f in (sp, R / slug / 'summary-data.json'):
            if f.exists():
                f.unlink()
    # 홈 「마이노트」(note.html)에서 과목을 넘나들며 볼 때 쓰는 문항 묶음 (그림 경로는 사이트 루트 기준)
    prof = {c['id']: c['prof'] for c in meta['ch']}
    qbank = [{'id': x['id'], 'k': (x.get('keys') or [None])[0], 'y': x.get('y'), 'v': bool(x.get('v')), 'fa': bool(x.get('fa')), 't': x.get('t'),
              'p': prof.get(x.get('ch'), ''), 'g': x.get('g', ''), 'stem': x['stem'], 'o': x.get('o', []), 'a': x.get('a'), 'A': x.get('A', ''),
              'E': x.get('E', ''), 'img': [f'{slug}/{i}' for i in x.get('img', [])]} for x in qs]
    (R / slug / 'qbank.json').write_text(json.dumps(qbank, ensure_ascii=False, separators=(',', ':')))
    card = {'slug': slug, 'name': meta['name'], 'past': len(past), 'var': len(var), 'years': years,
            'verified': bool(meta.get('verified')), 'vlabel': label, 'vcount': vc, 'exam': meta.get('exam'), 'updated': meta.get('updated'),
            'pdf': f'{slug}/{pdf.name}' if pdf.exists() else None,
            'short': ns, 'missing_figs': {n: len(v) for n, v in missing_figs(past).items()},
            'summary': f'{slug}/#summary' if summary else None, 'mock': mock['total'] if mock else None, 'ask': na,
            'modes': {m: sum(1 for c in meta['ch'] if c['mode'] == m) for m in ('repeat', 'minor', 'major')}}
    # 홈 화면은 과목별 card.json을 읽는다 → 과목 PR끼리 index.html을 두고 충돌하지 않음
    (R / slug / 'card.json').write_text(json.dumps(card, ensure_ascii=False) + '\n')
    # 시간표 탭: 시간표 강의마다 이 사이트에 반영된 학습부 단계(검안/초안/25) — 과목 PR끼리 충돌하지 않게 과목 폴더에 둔다
    (R / slug / 'lectures.json').write_text(json.dumps(lecture_status.payload(slug), ensure_ascii=False) + '\n')
    return card


def theme(page):
    """다크 모드: src/theme.css + 깜빡임 없이 먼저 적용하는 스크립트를 <head>에, 머리글 오른쪽 끝에 전환 버튼"""
    css = (R / 'src/theme.css').read_text()
    js = (R / 'src/theme.js').read_text().strip()
    btn = ('<button type="button" id="themebtn" aria-pressed="false" title="다크 모드로" aria-label="다크 모드로">'
           '<svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>'
           '<svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></button>')
    return page.replace('<!--THEME-->', f'<style id="theme">{css}</style><script>{js}</script>').replace('<!--THEMEBTN-->', btn)


def build_home():
    """홈은 설정·시간표에만 의존한다(과목이 추가돼도 index.html은 바뀌지 않음).
    과목 카드는 브라우저가 <slug>/card.json을 읽어 그리고, 없으면 '준비 중'으로 보여준다."""
    cfg = load_config()
    tt = jload('state/timetable.json', {}).get('subjects', {})
    subs = [{'slug': s['slug'], 'name': s['name'], 'start': tt.get(s['slug'], {}).get('start'),
             'exam': tt.get(s['slug'], {}).get('exam'), 'auto': bool(s.get('auto')),
             **({'retake': tt[s['slug']]['retake']} if tt.get(s['slug'], {}).get('retake') else {})}
            for s in cfg['subjects']]
    data = json.dumps({'subjects': subs, 'sync': {'worker': jload('config/ask.json', {}).get('worker', '')}}, ensure_ascii=False).replace('</', '<\\/')
    sv = hashlib.sha1((R / 'src/sync.js').read_bytes() + (R / 'src/note.js').read_bytes()).hexdigest()[:8]
    home = (R / 'src/home.html').read_text()
    (R / 'index.html').write_text(theme(home.replace('__DATA__', data).replace('__SYNCV__', sv)))
    # 마이노트 모아보기·사이트 안내: 홈과 같은 스타일·머리글을 쓰는 별도 페이지
    style = re.search(r'<style>(.*?)</style>', home, re.S).group(1)
    header = re.search(r'<header class="gh">.*?</header>', home, re.S).group(0).replace(' class="on"', '')
    # 시간표 탭: 이름 없는 시간표(timetable.json)는 시간표 PR에서만 바뀜, 반영 상태는 <slug>/lectures.json
    (R / 'timetable.json').write_text(json.dumps(lecture_status.export_timetable(), ensure_ascii=False, separators=(',', ':')) + '\n')
    for name, href in (('note.html', 'note.html'), ('guide.html', 'guide.html'), ('timetable.html', 'timetable.html')):
        h = header.replace(f'<a href="{href}">', f'<a href="{href}" class="on">')
        (R / name).write_text(theme((R / 'src' / name).read_text().replace('__STYLE__', style).replace('__HEADER__', h)
                                    .replace('__DATA__', data).replace('__SYNCV__', sv)))
    # 제작자 전용 이용 통계(어디에도 링크하지 않음, Worker /stats + 비밀 키)
    (R / 'stats.html').write_text(theme((R / 'src/stats.html').read_text().replace('__STYLE__', style).replace('__DATA__', data)))


def ask_ver():
    """assets/ask.js 캐시 무효화용 버전(패널 코드가 바뀌면 바뀜)"""
    return hashlib.sha1(((R / 'src/ask.js').read_text() + (R / 'src/ask-core.js').read_text()).encode()).hexdigest()[:8]


def build_ask_assets():
    """홍렌AI: 브라우저 모듈을 assets/로, Worker 대시보드용 한 파일 번들을 cloudflare/로"""
    (R / 'assets').mkdir(exist_ok=True)
    core = (R / 'src/ask-core.js').read_text()
    (R / 'assets/ask-core.js').write_text(core)
    (R / 'assets/sync.js').write_text((R / 'src/sync.js').read_text())
    (R / 'assets/note.js').write_text((R / 'src/note.js').read_text())
    (R / 'assets/summary.js').write_text((R / 'src/summary.js').read_text())
    (R / 'assets/ask.js').write_text((R / 'src/ask.js').read_text().replace("from './ask-core.js'", f"from './ask-core.js?v={ask_ver()}'"))
    w = (R / 'cloudflare/ask-worker.js').read_text()
    w = w.replace("import { search } from '../src/ask-core.js';", '// ── src/ask-core.js (build.py가 붙여 넣음) ──\n' + core.replace('export ', '') + '// ── 끝 ──')
    w = w.replace("import { notes, track } from './notes.js';", '// ── cloudflare/notes.js (build.py가 붙여 넣음) ──\n' + (R / 'cloudflare/notes.js').read_text().replace('export async function', 'async function') + '// ── 끝 ──')
    (R / 'cloudflare/ask-worker.bundle.js').write_text('// 자동 생성(tools/build.py) — 대시보드에 붙여 넣는 한 파일 버전. 고칠 때는 ask-worker.js·src/ask-core.js를 고친다.\n' + w)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--pdf', nargs='*', help='PDF를 다시 만들 과목 slug (빈 값이면 전부)')
    a = ap.parse_args()
    r = subprocess.run([sys.executable, str(R / 'tools/validate.py')])
    if r.returncode:
        sys.exit('검사 실패 → 빌드 중단')
    if a.pdf is not None:
        for s in (a.pdf or subjects()):
            subprocess.run([sys.executable, str(R / 'tools/pdf.py'), s], check=True)
    cards = [build_subject(s) for s in subjects()]
    build_home()
    build_ask_assets()
    for c in cards:
        print(f"{c['slug']:8} 기출 {c['past']} · 변형 {c['var']} · {c['vlabel']} · PDF {'있음' if c['pdf'] else '없음'}")


if __name__ == '__main__':
    main()
