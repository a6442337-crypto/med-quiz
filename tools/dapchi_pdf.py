#!/usr/bin/env python3
"""답치기 PDF: 기출 반복이 많은 교수님들의 직전 3개 시험 문항을 교수님·강의별로 모은 문제집.

  python3 tools/dapchi_pdf.py <slug> [--html 미리보기.html]

설정: data/<slug>/extra_dapchi.json
  {title, file(<slug>/ 아래 경로), notes[], profs:[{ch, years[], lectures, trend, ref?{ids[], items[], who}}]}  (ref.items = 사이트에 없는 참고 문항: keys·stem·o·a·E)
문항·답·해설은 data/<slug>/past.json(사이트와 같은 26 학습부 기준 답)에서 가져온다.
같은 문항(연도 태그가 여러 개)은 한 번만 싣고, 지문이 비슷한데 선지가 바뀐 짝은 ≈ 표시로 적는다.
PDF는 headless Chrome(google-chrome)으로 만든다(신경계학 답치기 PDF와 같은 방식). Chrome이 없으면 weasyprint로 만든다.
meta.json extra_pdfs에 {label:'답치기 PDF', file}을 넣으면 build가 과목 페이지 탭에 링크를 단다.
"""
import argparse, difflib, html, json, pathlib, re, shutil, subprocess, sys, tempfile

R = pathlib.Path(__file__).resolve().parent.parent
CIR = '①②③④⑤⑥⑦'
e = html.escape


def clean(s):
    return re.sub(r'<[^>]+>|\s|[①-⑦.,()·]', '', s or '')


def sim(a, b):
    return difflib.SequenceMatcher(None, a, b).ratio()


def one_line(E, limit=150):
    """해설 첫 문장(너무 길면 자름)."""
    s = re.sub(r'^26년 강의\([^)]*\):\s*', '', (E or '').strip())
    m = re.match(r'(.+?(?:다|음|함|임)\.)(\s|$)', s)
    s = m.group(1) if m else s
    return s if len(s) <= limit else s[:limit].rstrip() + '…'


def key_label(k):
    return re.sub(r'-(1|s)$', '', k) if k.count('-') > 1 else k  # 25-12, 23-2Q-07 등 사이트 표기(번호가 겹쳐 붙인 -1·주관식 -s는 뺌)


def lecture_of(q):
    B = q.get('B', '')
    m = re.search(r'강의 (\d+)', B) or re.search(r'학습부 (\d+)번', B)
    return int(m.group(1)) if m else 99


def alike(a, b, cs):
    """지문이 거의 같은 짝. 지문이 짧으면(발문만 있는 문항) 선지도 절반 이상 겹쳐야 같은 문항으로 본다."""
    if sim(cs[a['id']], cs[b['id']]) < 0.75:
        return False
    if min(len(cs[a['id']]), len(cs[b['id']])) >= 40:
        return True
    return sim(''.join(map(clean, a.get('o', []))), ''.join(map(clean, b.get('o', [])))) >= 0.5


def ans_of(q):
    return q['A'] if q.get('A') else CIR[q['a']]


def ans_text(q):
    a = q.get('a')
    return clean(q['o'][a]) if isinstance(a, int) and 0 <= a < len(q.get('o', [])) else ''


def q_html(n, q, slug, pairs, ref_who=None):
    keys = [k for k in q['keys']]
    lab = ' · '.join(key_label(k) for k in keys) + (' 동일' if len(keys) > 1 else '')
    if ref_who:
        lab += f' ({ref_who}) 참고'
    stem = q['stem']
    imgs = ''.join(f'<div class="img"><img src="{(R / slug / s).as_uri()}"></div>' for s in q.get('img', []))
    if q.get('t') == 's':
        opts = '<div class="blank"></div>'
    else:
        opts = '<ol class="opts">' + ''.join(f'<li><span class="c">{CIR[i]}</span>{e(o)}</li>' for i, o in enumerate(q['o'])) + '</ol>'
    A = ans_of(q)
    note = ''
    if q.get('ra') and q['ra'] != A:
        note += f' <span class="ra">(복원 답 {e(q["ra"])} → 26 학습부 기준 {e(A)})</span>'
    sims = ''
    for o, same in pairs:
        sims += f'<div class="sim">≈ {e(key_label(o["keys"][0]))}: 지문 거의 같음 · {"정답 내용 같음" if same else "정답 바뀜"}(그때 답 {e(ans_of(o))} {e(o["o"][o["a"]] if isinstance(o.get("a"), int) and o.get("o") else "")})</div>'
    cls = 'q ref' if ref_who else 'q'
    return (f'<div class="{cls}"><div class="qh"><span class="n">{n}</span><span class="k">{e(lab)}</span></div>'
            f'<div class="stem">{stem}</div>{imgs}{opts}'
            f'<div class="ans"><b>답 {e(A)}</b> {e(one_line(q.get("E")))}{note}</div>{sims}</div>')


CSS = """
@page{size:A4;margin:14mm 13mm 15mm}
body{font-family:'Noto Sans CJK KR','Noto Sans KR',sans-serif;font-size:9.6pt;line-height:1.5;color:#222}
h1{font-size:20pt;margin:0 0 4px;font-weight:900}
.sub{color:#555;margin-bottom:10px}
ul.notes{padding-left:16px;margin:0 0 12px;font-size:8.8pt;color:#333}
table{border-collapse:collapse;width:100%;font-size:8.8pt}
th,td{border-top:1px solid #ccc;padding:5px 6px;vertical-align:top;text-align:left}
th{background:#f2f4f7;white-space:nowrap}
td.p{white-space:nowrap;font-weight:700}
td.l{width:26%}
td.c{text-align:center;white-space:nowrap}
.prof{break-before:page}
.prof h2{font-size:15pt;margin:0 0 2px;font-weight:900}
.prof h2 small{font-size:9pt;color:#666;font-weight:400;margin-left:6px}
.trend{background:#f6f7fb;border-left:3px solid #4a6cf7;padding:6px 8px;margin:4px 0 10px;font-size:8.8pt}
h3{font-size:11.5pt;margin:14px 0 6px;border-bottom:1.5px solid #222;padding-bottom:2px}
.q{break-inside:avoid;margin:0 0 11px}
.q.ref{border:1px dashed #999;padding:6px 8px;border-radius:4px;background:#fcfcfc}
.qh{margin-bottom:2px}.qh .n{display:inline-block;min-width:20px;font-weight:900}
.qh .k{font-size:8.3pt;color:#4a6cf7;font-weight:700}
.stem div{margin:0}
.opts{list-style:none;padding-left:10px;margin:3px 0}
.opts li{margin:1px 0}.opts .c{margin-right:4px}
.img img{max-width:62%;max-height:190px;margin:4px 0}
.blank{height:28px}
.ans{color:#c62828;font-size:9pt;margin-top:2px}
.ans .ra{color:#8d6e63;font-size:8.3pt}
.sim{color:#555;font-size:8.2pt;margin-top:1px}
"""


def build(slug):
    cfg = json.loads((R / 'data' / slug / 'extra_dapchi.json').read_text())
    meta = json.loads((R / 'data' / slug / 'meta.json').read_text())
    past = json.loads((R / 'data' / slug / 'past.json').read_text())
    by_id = {q['id']: q for q in past}
    prof = {c['id']: c for c in meta['ch']}
    rows, bodies, total = [], [], 0
    for p in cfg['profs']:
        c = prof[p['ch']]
        ys = set(p['years'])
        qs = [q for q in past if q['ch'] == p['ch'] and set(q['y']) & ys and not q.get('v')]
        qs.sort(key=lambda q: (lecture_of(q), -max(q['y']), q['id']))
        cs = {q['id']: clean(q['stem']) for q in qs}
        # 지문이 비슷한 문항끼리 붙여 싣는다(최근 문항 바로 뒤에 예전 변형)
        order, used = [], set()
        for q in qs:
            if q['id'] in used:
                continue
            order.append(q); used.add(q['id'])
            for o in qs:
                if o['id'] not in used and lecture_of(o) == lecture_of(q) and alike(q, o, cs):
                    order.append(o); used.add(o['id'])
        qs = order
        body, lec, n = [], None, 0
        for q in qs:
            L = lecture_of(q)
            if L != lec:
                lec = L
                body.append(f'<h3>{e(q["g"])}</h3>')
            pairs = []
            for o in qs:
                if o is q or max(o['y']) >= max(q['y']) or q.get('t') == 's' or o.get('t') == 's':
                    continue
                if alike(q, o, cs):
                    pairs.append((o, sim(ans_text(q), ans_text(o)) >= 0.85))
            n += 1
            body.append(q_html(n, q, slug, pairs[:2]))
        ref = p.get('ref')
        if ref:
            body.append(f'<h3>참고 · 같은 강의의 {e(ref["who"])} 출제분</h3>')
            for q in [by_id[i] for i in ref.get('ids', [])] + ref.get('items', []):
                n += 1
                body.append(q_html(n, q, slug, [], ref['who']))
        total += n
        ylab = '·'.join(str(y)[2:] for y in sorted(ys, reverse=True))
        rows.append(f'<tr><td class="p">{e(c["prof"])}</td><td class="l">{e(p["lectures"])}</td><td class="c">{n}</td><td class="c">{ylab}</td><td>{e(p["trend"])}</td></tr>')
        bodies.append(f'<section class="prof"><h2>{e(c["prof"])} 교수님<small>{e(p["lectures"])} · {ylab}년</small></h2>'
                      f'<div class="trend">{e(p["trend"])}</div>{"".join(body)}</section>')
    names = ' · '.join(prof[p['ch']]['prof'] for p in cfg['profs'])
    cover = (f'<h1>{e(meta["name"])} 답치기 기출문제집</h1><div class="sub">{e(names)} 교수님 | 직전 3개 시험 | 총 {total}문항</div>'
             '<ul class="notes">' + ''.join(f'<li>{e(x)}</li>' for x in cfg['notes']) + '</ul>'
             '<table><tr><th>교수님</th><th>강의</th><th>문항</th><th>연도</th><th>출제 경향</th></tr>' + ''.join(rows) + '</table>')
    return cfg, f'<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>{e(cfg["title"])}</title><style>{CSS}</style></head><body>{cover}{"".join(bodies)}</body></html>', total


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('slug')
    ap.add_argument('--html')
    a = ap.parse_args()
    cfg, page, total = build(a.slug)
    if a.html:
        pathlib.Path(a.html).write_text(page)
    out = R / a.slug / cfg['file']
    out.parent.mkdir(parents=True, exist_ok=True)
    if not shutil.which('google-chrome'):
        # Chrome이 없는 환경(클라우드 세션 등): weasyprint로 만든다(tools/setup_env.sh가 준비)
        from weasyprint import HTML
        HTML(string=page, base_url=str(R / a.slug) + '/').write_pdf(str(out))
        import font_cid; font_cid.fix_pdf(out)  # 한글 글꼴 번호 바로잡기
        print(f'{out.relative_to(R)} · {total}문항 (weasyprint)')
        return
    with tempfile.TemporaryDirectory() as td:
        h = pathlib.Path(td) / 'book.html'
        h.write_text(page)
        subprocess.run(['google-chrome', '--headless', '--no-sandbox', '--disable-gpu', '--allow-file-access-from-files',
                        '--no-pdf-header-footer', f'--print-to-pdf={out}', h.as_uri()], check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print(f'{out.relative_to(R)} · {total}문항')


if __name__ == '__main__':
    sys.exit(main())
