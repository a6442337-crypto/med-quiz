"""요약표 HTML 조각 → 받기용 PDF(A4 가로)·JPEG — 브라우저 없이 WeasyPrint로 만든다.
tools/summary_render.js(Playwright Chrome)와 같은 틀(제목·출처·표 CSS)을 쓴다. Chrome이 없는 환경용.
  python3 tools/summary_render_weasy.py <slug> name1 name2 …
  (data/<slug>/summary/<name>.html → <slug>/summary/<name>.pdf·.jpg)
JPEG는 PDF와 같은 내용을 한 장짜리 긴 쪽으로 만든 뒤 pdftoppm으로 그림(폭 3816px, Chrome 3배 렌더와 같은 폭)으로 바꾼다."""
import json, re, subprocess, sys, tempfile
from pathlib import Path
from weasyprint import HTML
import font_cid

R = Path(__file__).resolve().parent.parent
CSS = '\n'.join(l.replace(':is(#smv,#zv) ', '') for l in (R / 'src/summary.js').read_text().split('\n') if l.startswith(':is(#smv,#zv)'))
W = 1272  # summary_render.js의 화면 폭


def wrap_dots(f):
    return ''.join(p if p.startswith('<') else re.sub(r'(?<=\S)·(?=\S)', '·<wbr>', p) for p in re.split(r'(<[^>]*>)', f))


def page(slug, it, frag, page_css):
    esc = lambda s: s.replace('&', '&amp;').replace('<', '&lt;')
    head = (it.get('prof') + ' 교수님 · ' if it.get('prof') else '') + it.get('title', '')
    return f'''<!doctype html><html><head><meta charset="utf-8"><style>
{page_css}
:root{{--mute:#667085;--ink:#1d2433;--line:#d8dce4}}
body{{margin:0;font-family:'Noto Sans KR','Noto Sans CJK KR','Malgun Gothic',sans-serif;color:#1d2433;background:#fff}}
.wrap{{padding:14px 16px;width:{W - 32}px}}
h1{{font-size:19px;margin:0 0 3px;color:#2f4a6d}}.s{{font-size:12px;color:#667085;margin:0 0 8px}}
.sheet .note{{background:#f4f6fa;border:1px solid #d8dce4;border-radius:6px;margin-bottom:8px}}
.sheet figure img{{display:block;width:100%;height:auto;border:1px solid #d8dce4;border-radius:4px}}
.sheet figcaption{{font-size:11px;color:#667085}}
{CSS}
.sheet th{{position:static}}
.sheet tr{{break-inside:avoid}}
</style></head><body><div class="wrap"><h1>{esc(head)}</h1><div class="s">{esc(it.get('src', ''))}</div><div class="sheet">{frag}</div></div></body></html>'''


def main(slug, names):
    sm = json.loads((R / 'data' / slug / 'summary.json').read_text())
    items = [dict(i, prof=p['prof']) for p in sm.get('profs', []) for i in p['items']] + sm.get('total', [])
    outd = R / slug / 'summary'
    outd.mkdir(parents=True, exist_ok=True)
    base = str(R / slug) + '/'
    for n in names:
        it = next((i for i in items if i.get('html') == f'summary/{n}.html'), {'title': n, 'src': ''})
        frag = wrap_dots((R / 'data' / slug / 'summary' / f'{n}.html').read_text())
        # PDF: A4 가로 — 1272px 폭 쪽을 zoom으로 297mm(1123px)에 맞춰 줄이고, 길면 여러 장
        a4 = f'@page{{size:{W}px {W * 210 / 297:.1f}px;margin:0}}'
        HTML(string=page(slug, it, frag, a4), base_url=base).write_pdf(outd / f'{n}.pdf', zoom=1123 / W)
        font_cid.fix_pdf(outd / f'{n}.pdf')  # 한글 글꼴 번호 바로잡기
        # JPEG: 폭 1272px 한 장짜리 긴 쪽 → 높이 재서 다시 → 그림
        doc = HTML(string=page(slug, it, frag, f'@page{{size:{W}px 30000px;margin:0}}'), base_url=base).render()
        def find(b):
            if getattr(b, 'element', None) is not None and 'wrap' in (b.element.get('class') or '').split():
                return b
            for c in getattr(b, 'children', []):
                r = find(c)
                if r is not None:
                    return r
        wrap = find(doc.pages[0]._page_box)
        h = int(wrap.position_y + wrap.margin_height()) + 4
        with tempfile.TemporaryDirectory() as td:
            pdf = Path(td) / 'one.pdf'
            HTML(string=page(slug, it, frag, f'@page{{size:{W}px {h}px;margin:0}}'), base_url=base).write_pdf(pdf)
            subprocess.run(['pdftoppm', '-jpeg', '-jpegopt', 'quality=82', '-r', '288', '-singlefile', str(pdf), str(Path(td) / 'one')], check=True)
            (outd / f'{n}.jpg').write_bytes((Path(td) / 'one.jpg').read_bytes())
        print('렌더', slug, n, f'{h}px', f'PDF {len(HTML(string=page(slug, it, frag, a4), base_url=base).render().pages)}쪽')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
