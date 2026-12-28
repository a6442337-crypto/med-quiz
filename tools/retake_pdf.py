#!/usr/bin/env python3
"""재시 대비 문제집 PDF: meta.retake_profs 교수님 문항만 모은 별도 PDF (meta extra_pdfs)

  python3 tools/retake_pdf.py <slug> [--html 미리보기.html]

교수님마다 기출 → 형성평가(fa) → 변형 순서로 싣는다. 문항 모양·글꼴 처리는 pdf.py와 같다.
파일 이름은 meta.extra_pdfs에서 label이 '재시 대비 PDF'인 항목의 file.
"""
import argparse, html, pathlib, re, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import pdf as P
from build import load_subject

R, e = P.R, html.escape
LABEL = '재시 대비 PDF'


def render(slug):
    meta, qs = load_subject(slug)
    P.BIG = set(meta.get('pdf_big', [])); P.FINAL25 = bool(meta.get('final25')); P.FIT = {}
    for x in qs:
        x['_slug'] = slug
    by_id = {x['id']: x for x in qs}
    profs = set(meta['retake_profs'])
    chs = [c for c in meta['ch'] if c['prof'] in profs]
    order = {c['id']: i for i, c in enumerate(chs)}
    qs = [x for x in qs if x['ch'] in order]
    past = [x for x in qs if not x.get('v')]
    fa = [x for x in qs if x.get('fa')]
    var = [x for x in qs if x.get('v') and not x.get('fa')]
    title = f"{meta['name']} 재시 대비 기출·변형 문제집"
    out = [f'<h1>{e(title)}</h1><div class="sub">재시 출제 교수님 {len(chs)}분 · 기출 {len(past)}문항({" · ".join(map(str, sorted(meta["years"])))}) · 변형 {len(var)}문항'
           + (f' · 형성평가 {len(fa)}문항' if fa else '') + '</div>',
           '<div class="principle"><b>싣는 순서</b>: 교수님마다 기출을 먼저 싣고, 형성평가와 변형 문항을 이어서 실었습니다. 정답과 해설은 2026년 학습부 검안본 기준이며, '
           '강의 자료에 근거가 없는 문항은 문항마다 표시했습니다. 복원 해설의 답과 다른 문항은 <span class="red">빨간 ※</span>로 표시했습니다.</div>']
    n = lambda L, c: sum(1 for x in L if x['ch'] == c['id'])
    rows = ''.join(f'<tr><td>{e(c["title"])}{f" (형성평가 {n(fa, c)}문항 따로)" if n(fa, c) else ""}</td><td class="p">{e(c["prof"])}</td><td class="n">{n(past, c)} · {n(var, c)}</td></tr>' for c in chs)
    out.append(f'<table class="parts"><tr><th>파트</th><th>교수님</th><th>기출 · 변형</th></tr>{rows}</table>')
    # 사이트 화면을 가리키는 문장(태그·탭)은 PDF에 싣지 않는다
    notes = [re.sub(r"[^.:]*(?:태그를 달았습니다|「재시 대비 PDF」)[^.]*\.\s*", ' ', x) if x.startswith('<b>재시') else x for x in meta.get('notes', []) if x.startswith(('<b>재시 대비', '<b>복원 답과', '<b>그림'))]
    out.append('<div class="band">일러두기</div><ul class="notes">' + ''.join(f'<li>{x}</li>' for x in notes) + '</ul>')
    k = 0
    for c in chs:
        P_, F_, V_ = ([x for x in L if x['ch'] == c['id']] for L in (past, fa, var))
        out.append(f'<section class="ch"><h2>{e(c["title"])}</h2><div class="chsub">{e(c["prof"])} 교수님 · 기출 {len(P_)}문항 · 변형 {len(V_)}문항' + (f' · 형성평가 {len(F_)}문항' if F_ else '') + '</div>')
        # 소단원(강의)끼리 모아 싣는다. 순서는 변형 문항의 강의 번호(lec)를 따른다
        lec = {}
        for x in V_:
            if x.get('lec'):
                lec[x.get('g')] = min(x['lec'], lec.get(x.get('g'), 999))
        for name, L in (('기출', P_), ('형성평가', F_), ('변형', V_)):
            L = sorted(L, key=lambda x: lec.get(x.get('g'), 999))
            g = None
            for x in L:
                band = ''  # 묶음 제목은 첫 문항 안에 넣는다(제목만 있는 쪽이 생기지 않게)
                if x.get('g') != g:
                    g = x.get('g'); band = f'<div class="band">{name} · {e(g or "")}</div>'
                k += 1; out.append(P.q_html(k, x, by_id, band))
        out.append('</section>')
    css = (R / 'src/pdf.css').read_text()
    return title, f'<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>{e(title)}</title><style>{css}</style></head><body>{"".join(out)}</body></html>'


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('slug'); ap.add_argument('--html')
    a = ap.parse_args()
    meta, _ = load_subject(a.slug)
    title, src = render(a.slug)
    if a.html:
        return pathlib.Path(a.html).write_text(src)
    from weasyprint import HTML
    import font_cid
    out = R / a.slug / next(x['file'] for x in meta['extra_pdfs'] if x['label'] == LABEL)
    out.parent.mkdir(exist_ok=True)
    HTML(string=src, base_url=str(R / a.slug)).write_pdf(out)
    font_cid.fix_pdf(out)
    print(out.relative_to(R), f'{out.stat().st_size / 1e6:.1f}MB')


if __name__ == '__main__':
    main()
