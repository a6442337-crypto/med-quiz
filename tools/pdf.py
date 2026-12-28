#!/usr/bin/env python3
"""data/<slug>/ → <slug>/<과목>_기출문제집.pdf  (WeasyPrint)

  python3 tools/pdf.py <slug> [--html 미리보기.html]

필요: bash tools/setup_env.sh (weasyprint 70 · 한글 글꼴 Noto Sans CJK KR 준비와 검사)
"""
import argparse, html, json, pathlib, re, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from common import R
from build import load_subject, pdf_name, verify_status
import font_cid

CIR = '①②③④⑤⑥⑦'
MODE = {'repeat': '반복 출제', 'minor': '소폭 변형', 'major': '대폭 변형'}
LV = {'minor': '소폭', 'major': '대폭'}
e = html.escape
BIG = set()
FIT = {}  # 문항 번호 → 그림 줄이는 단계(1~5). 한 쪽을 넘어 문제와 정답이 갈리는 문항만 one_page()가 채운다
FINAL25 = False  # meta.final25 → 25 학습부가 최종 자료인 강의(올해 새 학습부가 나오지 않음)
RESOLVED = False  # meta.answer_basis == '교과서' → 미검증 문항도 복원 답이 아니라 교과서로 다시 푼 답


def ytag(k):
    return f'<span class="tag">20{k[:2]} #{re.sub(r"(?<=\d)-1$", "", k[3:])}</span>'


def q_html(n, x, by_id, band=''):
    tags = ''
    if x.get('v'):
        b = by_id.get(x.get('base'))
        tags += '<span class="tag v">형성평가</span>' if x.get('fa') else f'<span class="tag v">{"예상 주관식" if x.get("t") == "s" else "예상 문제"}</span>' if x.get('pred') else f'<span class="tag v">변형 · {LV.get(x.get("lv"), "")}</span>'
        if b:
            tags += '<span class="tag o">원본 ' + ', '.join(f'20{k[:2]} #{re.sub(r"(?<=\d)-1$", "", k[3:])}' for k in b['keys']) + '</span>'
    else:
        tags += ''.join(ytag(k) for k in x['keys'])
    if x.get('ok') is False:
        tags += '<span class="tag u">미검증</span>'
    elif x.get('vb'):
        tags += f'<span class="tag {"k1" if x["vb"] in ("초안", "25학습부") else "k2"}">{"25 학습부" if x["vb"] == "25학습부" else "피드백 강의" if x["vb"] == "피드백" else x["vb"]} 검증</span>'
    big = ' big' if x['id'] in BIG else ''  # meta.pdf_big: 심전도 여러 장을 세로로 붙인 그림처럼 크게 실을 문항
    imgs = ''.join(f'<div class="img{big}"><img src="{(R / x["_slug"] / s).as_uri()}"></div>' for s in x.get('img', []))
    if imgs:
        imgs = f'<div class="imgs">{imgs}</div>'
    if x.get('t') == 's':  # 주관식: 선지 대신 답 쓰는 칸
        tags += '<span class="tag s">주관식</span>'
        opts = '<div class="blank">답: </div>'
        A = x['A']
    else:
        opts = '<ol class="opts">' + ''.join(f'<li><span class="c">{CIR[i]}</span>{e(o)}</li>' for i, o in enumerate(x['o'])) + '</ol>'
        A = x.get('A') if not x.get('v') and x.get('A') else (''.join(CIR[i] for i in x['a']) if x.get('t') == 'm' else CIR[x['a']])
        if x.get('t') == 'm':
            tags += '<span class="tag s">복수 정답</span>'
    if x.get('low'):
        tags += '<span class="tag lo">정답률 낮음</span>'
    extra = ''
    if x.get('ok') is False and x.get('pred'):
        extra += '<div class="note">※ 미검증: 동기 정리본·교과서 기준 답이며 26 학습부와 대조하지 않았습니다.</div>'
    elif x.get('ok') is False and RESOLVED:
        extra += '<div class="note">※ 미검증: 복원 답을 그대로 싣지 않고 교과서·일반 의학 지식으로 다시 푼 답입니다. 26 학습부와는 아직 대조하지 않았습니다.</div>'
    elif x.get('ok') is False:
        extra += '<div class="note">※ 미검증: 2026년 강의 자료가 아직 없어 복원 해설의 답을 실었습니다.</div>'
    elif x.get('vb') == '초안':
        extra += '<div class="src">초안으로 검증됨 · 검안본이 올라오면 다시 확인합니다.</div>'
    elif x.get('vb') == '25학습부':
        extra += '<div class="src">' + ('올해 새 학습부에 없는 내용이라 최종 자료인 2025 학습부로 검증함' if FINAL25 else '올해(26) 학습부가 없어 2025 학습부 기준으로 검증함') + '</div>'
    elif x.get('vb') == '강의안':
        extra += '<div class="src">26 학습부가 나오지 않는 강의라 올해(2026) 강의안으로 검증함</div>'
    elif x.get('vb') == '피드백':
        extra += '<div class="src">교수님 문제 피드백 강의로 확인함</div>'
    elif x.get('vb') == '교과서':
        extra += '<div class="src">강의 자료에 근거가 없어 교과서·진료지침으로 확인함</div>'
    elif x.get('vb'):
        extra += '<div class="src">검안으로 검증됨</div>'
    if x.get('N') and (not x.get('v') or (x.get('pred') and not x['N'].startswith(('주관식 예상', '예상 ·')))):
        extra += f'<div class="note">※ {e(x["N"])}</div>'
    if x.get('v') and x.get('vn'):
        extra += f'<div class="lv">{"출제 형식" if x.get("pred") else "변형 내용"}: {e(x["vn"])}</div>'
    src = f'<div class="src">근거: {e(x["B"])}</div>' if x.get('B') else ''
    for r in x.get('cr', []):  # 공개 자료 사진의 출처·라이선스
        src += f'<div class="src">사진: <a href="{e(r["u"])}">{e(r["t"])}</a></div>'
    if x.get('orig'):  # 학과 드라이브 원본(권한이 있는 계정만 열림)
        src += '<div class="src">원본 사진(학과 드라이브): ' + ', '.join(f'<a href="{e(r["u"])}">{e(r["t"])}</a>' for r in x['orig']) + '</div>'
    return (f'<div class="q{f" fit f{FIT[n]}" if n in FIT else ""}" id="q{n}">{band}<div class="qh"><b>{n}.</b>{tags}</div><div class="stem">{x["stem"]}</div>{imgs}'
            f'{opts}<div class="ans"><div class="h">정답 {e(A)}</div>'
            f'<div>{e(x["E"])}</div>{src}{extra}<div id="z{n}"></div></div></div>')


def render(slug):
    global RESOLVED, BIG, FINAL25
    meta, qs = load_subject(slug)
    BIG = set(meta.get('pdf_big', []))
    RESOLVED = meta.get('answer_basis') == '교과서'
    FINAL25 = bool(meta.get('final25'))
    for x in qs:
        x['_slug'] = slug
    by_id = {x['id']: x for x in qs}
    past = [x for x in qs if not x.get('v')]
    var = [x for x in qs if x.get('v') and not x.get('rt')]  # 재시 대비 문항(rt)은 별도 PDF(tools/retake_pdf.py)에만 싣는다
    cnt = {c['id']: sum(1 for x in past if x['ch'] == c['id']) for c in meta['ch']}
    years = sorted(meta.get('years', []))
    exam = meta.get('exam')
    exam_s = f" · {meta['pdf_for']}" if meta.get('pdf_for') else f" · {meta.get('basis', 2026)} 총괄평가({int(exam[5:7])}/{int(exam[8:])}) 대비" if exam else ''
    sub = f"{' · '.join(map(str, years))} 복원 기출 · 총 {len(past)}문항{exam_s}"
    if var:
        nf = sum(1 for x in var if x.get('fa'))  # 형성평가는 변형과 따로 셈
        sub += (f" · 예상 변형 {len(var) - nf}문항" if len(var) > nf else '') + (f" · 형성평가 {nf}문항" if nf else '')
    rows = ''.join(f'<tr><td>{e(c["title"])}</td><td class="p">{e(c["prof"])}</td><td class="n">{cnt[c["id"]]}</td></tr>'
                   for c in meta['ch'])
    notes = ''.join(f'<li>{n}</li>' for n in meta.get('notes', []))
    out = [f'<h1>{e(meta["title"])}</h1><div class="sub">{e(sub)}</div>']
    label, vc = verify_status(qs, meta.get('final25'))
    if label != '미검증':
        lv = {'검안 검증': ' 모든 문항을 <b>검안</b>으로 검증했습니다' + (f"(26 검안 {vc['검안']} · 25 학습부 {vc['25학습부']}문항, 문항마다 표시). {meta.get('final25', '')}" if vc.get('25학습부') else '.') + (f" 다만 강의 자료에 근거가 없는 {vc['교과서']}문항은 교과서·진료지침으로 확인했습니다(문항마다 표시)." if vc.get('교과서') else ''),
              '초안 검증': f" <b>초안으로 검증됨</b>(초안 {vc['초안']} · 검안 {vc['검안']}문항) — 검안본이 올라오면 다시 확인해 새 판을 올립니다.",
              '25 학습부 검증': f" 올해(26) 학습부가 없는 강의는 <b>2025년 학습부</b> 기준으로 검증했습니다(26 검안 {vc['검안']} · 25 학습부 {vc['25학습부']}문항, 문항마다 표시).",
              '일부 검증': f" <b>일부 검증</b> — 검안 {vc['검안']} · 초안 {vc['초안']} · 미검증 {vc['미검증']}문항(문항마다 표시). 강의 자료가 올라오는 대로 새 판을 올립니다.",
              '검증': ''}[label]
        if vc.get('강의안'):
            lv += f" 26 학습부가 나오지 않는 강의의 {vc['강의안']}문항은 <b>올해 강의안</b> 기준입니다(문항마다 표시)."
        if vc.get('피드백'):
            lv += f" 강의 자료에 근거가 없는 {vc['피드백']}문항은 교수님 <b>문제 피드백 강의</b>로 확인했습니다."
        out.append('<div class="principle"><b>정답 표기 원칙</b>: 복원 해설의 답을 그대로 따르지 않고, 2026년 강의 내용으로 다시 풀어 정답을 정했습니다. 복원 해설의 답과 다른 문항은 <span class="red">빨간 ※</span>로 표시했습니다.' + lv + '</div>')
    else:
        out.append('<div class="principle"><b>정답 표기 원칙</b>: <span class="red">미검증판</span> — ' + ('2026년 강의 자료가 아직 없어, 복원 해설의 답을 그대로 따르지 않고 교과서·일반 의학 지식으로 모든 문항을 다시 풀어 정답과 해설을 정했습니다. 복원 해설의 답과 다른 문항은 <span class="red">빨간 ※</span>로 표시했습니다' if RESOLVED else '2026년 강의 자료가 아직 없어 복원 해설의 답을 실었습니다') + '(문항마다 <b>미검증</b> 표시). 강의 자료가 올라오면 다시 검증해 새 판을 올립니다.</div>')
    out.append(f'<table class="parts"><tr><th>파트</th><th>2026 담당</th><th>문항</th></tr>{rows}</table>')
    if notes:
        out.append(f'<div class="band">일러두기</div><ul class="notes">{notes}</ul>')
    n = 0
    for c in meta['ch']:
        xs = [x for x in past if x['ch'] == c['id']]
        if not xs:
            continue
        out.append(f'<section class="ch"><h2>{e(c["title"])}</h2><div class="chsub">2026 담당: {e(c["prof"])} 교수님 · {len(xs)}문항 · {MODE.get(c["mode"], c["mode"])}</div>')
        g = None
        for x in xs:
            band = ''  # 묶음 제목은 첫 문항 안에 넣는다(따로 두면 그림이 큰 문항 앞에서 제목만 있는 쪽이 생김)
            if x.get('g') != g:
                g = x.get('g'); band = f'<div class="band">{e(g or "")}</div>'
            n += 1; out.append(q_html(n, x, by_id, band))
        out.append('</section>')
    if var:
        out.append('<section class="ch"><h2>예상 변형 문항</h2><div class="chsub">교수님별 변형 수준(소폭: 보기·수치·발문 변경 / 대폭: 같은 개념을 다른 증례·형식으로)에 맞춰 만든 예상 문제입니다.</div>')
        for c in meta['ch']:
            xs = [x for x in var if x['ch'] == c['id']]
            if not xs:
                continue
            out.append(f'<div class="band">{e(c["title"])} · {e(c["prof"])}</div>')
            for x in xs:
                n += 1; out.append(q_html(n, x, by_id))
        out.append('</section>')
    css = (R / 'src/pdf.css').read_text()
    return f'<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><style>{css}</style></head><body>{"".join(out)}</body></html>'


def one_page(slug):
    """문제와 정답이 다른 쪽으로 갈리지 않게 한 문서. 그림을 세로로 쌓아 한 쪽을 넘는 문항은
    그림을 옆으로 나란히 놓고, 그 문항 하나가 한 쪽에 들어갈 때까지 단계를 올려 줄인다."""
    from weasyprint import HTML
    FIT.clear()
    base = str(R / slug)
    for _ in range(3):
        src = render(slug)
        doc = HTML(string=src, base_url=base).render()
        at = {}
        for i, p in enumerate(doc.pages):
            for k in p.anchors:
                at.setdefault(k, i)  # 갈린 문항의 q 표시는 여러 쪽에 나오므로 첫 쪽을 쓴다
        split = [int(k[1:]) for k in at if re.fullmatch(r'q\d+', k) and at.get('z' + k[1:]) != at[k]]
        if not split:
            break
        head = src[:src.index('<body>') + 6]
        for n in split:
            q = src[src.index(f'<div class="q', src.rindex('<div class="q', 0, src.index(f'id="q{n}">'))):]
            q = q[:q.index(f'<div id="z{n}"></div></div></div>')] + '</div></div>'
            for lv in range(FIT.get(n, 0) + 1, 6):
                FIT[n] = lv
                one = re.sub(r'^<div class="q[^"]*"', f'<div class="q fit f{lv}"', q)
                if len(HTML(string=head + one + '</body></html>', base_url=base).render().pages) == 1:
                    break
        print('한 쪽에 맞춘 문항:', {n: FIT[n] for n in split}, flush=True)
    else:
        print('아직 갈린 문항:', split)
    return src, doc


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('slug'); ap.add_argument('--html')
    a = ap.parse_args()
    src, doc = one_page(a.slug)
    if a.html:
        pathlib.Path(a.html).write_text(src)
    from weasyprint import HTML
    meta, _ = load_subject(a.slug)
    (R / a.slug).mkdir(exist_ok=True)
    out = R / a.slug / pdf_name(meta)
    # 먼저 임시 파일로 만들고, 한글 글꼴이 실제로 들어갔는지 확인한 뒤에만 기존 PDF를 바꾼다.
    # (글꼴이 없는 환경에서 만든 PDF는 한글이 □로 나온다 → 그런 PDF는 올리지 않는다)
    tmp = out.with_suffix('.tmp.pdf')
    doc.write_pdf(tmp)
    font_cid.fix_pdf(tmp)  # 한글 글꼴 번호가 어긋난 환경이면 바로잡는다(Acrobat·Edge에서 한글이 사라지는 문제)
    fonts = set(re.findall(rb'/BaseFont\s*/([A-Za-z0-9+\-]+)', HTML(string='<style>' + (R / 'src/pdf.css').read_text() + '</style><p>한글 검사</p>').write_pdf(uncompressed_pdf=True)))
    if not any(b'Noto-Sans-CJK-KR' in f for f in fonts):
        tmp.unlink(missing_ok=True)
        raise SystemExit(f'PDF 중단: 한글 글꼴(Noto Sans CJK KR)이 들어가지 않습니다 (들어간 글꼴 {sorted(fonts)}). '
                         'bash tools/setup_env.sh 를 먼저 실행하세요. 기존 PDF는 그대로 둡니다.')
    for old in (R / a.slug).glob('*.pdf'):
        if old != tmp:
            old.unlink()
    tmp.rename(out)
    print(out.relative_to(R), f'{out.stat().st_size / 1e6:.1f}MB')


if __name__ == '__main__':
    main()
