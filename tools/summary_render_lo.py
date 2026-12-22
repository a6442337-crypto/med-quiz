"""요약표(교수님별 표·총정리표) HTML 조각 → 받기용 PDF(A4 가로)·JPEG — Chrome·WeasyPrint가 모두 없을 때 쓰는 LibreOffice 판.
사이트·Chrome·WeasyPrint 판과 같은 글꼴(Noto Sans CJK KR)과 같은 틀(제목·출처·표 색·묶음 행·출제포인트 칸·그림·王ま·출제예고 표시)로 만든다.
  python3 tools/summary_render_lo.py <slug> total-ent total-eye …
  (data/<slug>/summary/<name>.html → <slug>/summary/<name>.pdf·.jpg)
표를 ODF(.fodt)로 옮겨 `soffice --headless --convert-to pdf`로 바꾼다. 글꼴이 없으면 tools/fonts 부분 글꼴을 ~/.local/share/fonts에 복사한다.
JPEG는 같은 표를 한 장짜리 긴 쪽으로 만든 뒤 pdftoppm으로 폭 3816px 그림으로 바꾼다(다른 렌더러와 같은 폭).
(reportlab 판 summary_render_rl.py는 한글 글꼴로 WenQuanYi(중국 글꼴)를 써서 사이트와 글씨 모양이 달랐다 — 2026-12-14 이 판으로 바꿈)"""
import base64, json, re, shutil, subprocess, sys, tempfile
from html import escape
from html.parser import HTMLParser
from pathlib import Path

R = Path(__file__).resolve().parent.parent
FONT = 'Noto Sans CJK KR'
W_PX = 1272                  # summary_render.js 화면 폭
IMG_H = {}                    # 사진 높이 상한을 따로 준 사진(img data-h)
PT = 842.0 / W_PX            # CSS px → pt (A4 가로 폭에 맞춰 줄임)
PW, PH = 842.0, 595.5        # A4 가로(pt)
MX, MY = 16 * PT, 14 * PT    # .wrap padding
INK, MUTE, LINE = '#1d2433', '#667085', '#c9ced8'
HEAD_BG, GRP_BG, PT_BG, NOTE_BG = '#eef2f8', '#e3e9f3', '#fff8ec', '#f4f6fa'
NAVY, WANG, YG = '#2f4a6d', '#c4161c', '#e8590c'
X = lambda s: escape(s, quote=True)
pt = lambda px: f'{px * PT:.2f}pt'


def ensure_font():
    if FONT in subprocess.run(['fc-list'], capture_output=True, text=True).stdout:
        return
    d = Path.home() / '.local/share/fonts'
    d.mkdir(parents=True, exist_ok=True)
    for f in (R / 'tools/fonts').glob('*.otf'):
        shutil.copy(f, d / f.name)
    subprocess.run(['fc-cache', '-f'], capture_output=True)


def wrap_dots(t):
    """글자 사이 가운뎃점 뒤 줄바꿈 허용(사이트 wrap_dots와 같은 규칙) — 폭 없는 공백."""
    return re.sub(r'(?<=\S)·(?=\S)', '·​', t)


class Parse(HTMLParser):
    """행 = {'grp', 'head', 'cells':[{'cls','span','paras':[[(text, style)…]…],'imgs':[(src,cap)]}]}"""

    def __init__(s):
        super().__init__(convert_charrefs=True)
        s.cols, s.rows, s.note, s.note_imgs = [], [], [], []
        s.row = s.cell = None
        s.fmt = []            # 열린 글자 꾸밈 스택
        s.in_note = s.in_cap = s.skip = s.note_first = False
        s.fig = None

    def para(s):
        if s.cell is not None:
            return s.cell['paras']
        return s.note

    def add(s, t):
        if s.skip:
            return
        if s.in_cap and s.fig is not None:
            s.fig[1] += t
            return
        tgt = s.para() if (s.cell is not None or s.in_note) else None
        if tgt is None:
            return
        if not tgt:
            tgt.append([])
        st = '+'.join(f for f in s.fmt if f) or ''
        tgt[-1].append((wrap_dots(t), st))

    def newpara(s, cls=''):
        tgt = s.para()
        tgt.append([])
        if cls:
            tgt[-1].append(('', cls))

    def handle_starttag(s, t, a):
        a = dict(a)
        cls = (a.get('class') or '').split()
        if t == 'col':
            m = re.search(r'width:\s*([\d.]+)%', a.get('style', ''))
            s.cols.append(float(m.group(1)) if m else 0)
        elif t == 'tr':
            s.row = {'grp': 'grp' in cls, 'head': False, 'cells': []}
        elif t in ('td', 'th'):
            if t == 'th':
                s.row['head'] = True
            s.cell = {'cls': cls, 'span': int(a.get('colspan', 1)), 'rows': int(a.get('rowspan', 1)), 'paras': [[]], 'imgs': []}
        elif t == 'div' and 'note' in cls:
            s.in_note = True
            s.note_first = s.note_first or not s.rows
            s.note.append([])
        elif t == 'li' and s.in_note:
            s.note.append([('• ', '')])
        elif t == 'figure':
            s.fig = [None, '']
        elif t == 'img' and s.fig is not None:
            s.fig[0] = a.get('src')
            if a.get('data-h', '').isdigit():
                IMG_H[a.get('src')] = int(a['data-h'])   # 표마다 사진 높이 상한(px)을 따로 줄 때
        elif t == 'figcaption':
            s.in_cap = True
        elif t == 'b':
            s.fmt.append('b')
        elif t == 'small':
            s.newpara()
            s.fmt.append('small')
        elif t == 'span':
            if 'yg' in cls:
                s.add_tag('출제예고', 'yg')
                s.skip = True
                s.fmt.append('')
            elif 'wang' in cls:
                s.fmt.append('wang')
            elif 'wtag' in cls:  # 교수님별 표의 26Pま·25ま 배지(앞에 띄우고 빨간 바탕)
                s.para()[-1].append((' ', '')) if s.para() else None
                s.fmt.append('wtag')
            elif 'src' in cls:
                s.fmt.append('small')
            else:
                s.fmt.append('')
        elif t == 'br':
            s.newpara()

    def add_tag(s, text, st):
        tgt = s.para()
        if not tgt:
            tgt.append([])
        tgt[-1].append((' ' + text + ' ', st))
        tgt[-1].append((' ', ''))

    def handle_endtag(s, t):
        if t == 'tr' and s.row is not None:
            s.rows.append(s.row)
            s.row = None
        elif t in ('td', 'th') and s.cell is not None:
            s.row['cells'].append(s.cell)
            s.cell = None
        elif t == 'div' and s.in_note:
            s.in_note = False
        elif t == 'figure' and s.fig is not None:
            (s.cell['imgs'] if s.cell is not None else s.note_imgs).append(tuple(s.fig))
            s.fig = None
        elif t == 'figcaption':
            s.in_cap = False
        elif t in ('b', 'small', 'span') and s.fmt:
            s.fmt.pop()
            if t == 'span':
                s.skip = False

    def handle_data(s, d):
        s.add(d)


# 글자 꾸밈 조합 → 자동 스타일
def tprops(st, base_px, color=INK, bold=False):
    st = set(filter(None, st.split('+')))
    px, col, wt, bg = base_px, color, bold, None
    if 'small' in st:
        px, col, wt = base_px * 0.83, MUTE, False
    if 'b' in st:
        wt = True
    if 'wang' in st:
        col, wt = WANG, True
    if 'yg' in st:
        px, col, wt, bg = 10.5, '#ffffff', True, YG
    if 'wtag' in st:
        px, col, wt, bg = 10.5, '#ffffff', True, WANG
    s = f'fo:font-size="{pt(px)}" style:font-size-asian="{pt(px)}" fo:color="{col}"'
    w = 'bold' if wt else 'normal'
    s += f' fo:font-weight="{w}" style:font-weight-asian="{w}"'
    if bg:
        s += f' fo:background-color="{bg}"'
    return s


class Doc:
    def __init__(s):
        s.auto, s.names = [], {}

    def style(s, family, props, extra=''):
        key = (family, props, extra)
        if key not in s.names:
            n = f'{family[0].upper()}{len(s.names)}'
            s.names[key] = n
            s.auto.append(f'<style:style style:name="{n}" style:family="{family}" {extra}>{props}</style:style>')
        return s.names[key]

    def span_style(s, st, base_px, color=INK, bold=False):
        return s.style('text', f'<style:text-properties {tprops(st, base_px, color, bold)}/>')

    def p_style(s, bg=None, align='start', mt=0, mb=0):
        bgp = f' fo:background-color="{bg}"' if bg else ''
        return s.style('paragraph', f'<style:paragraph-properties fo:text-align="{align}" fo:margin-top="{mt:.2f}pt" fo:margin-bottom="{mb:.2f}pt" fo:line-height="100%" style:text-autospace="none"{bgp}/>',
                       'style:parent-style-name="Std"')

    def runs(s, runs, base_px, color=INK, bold=False):
        out = []
        for text, st in runs:
            if not text:
                continue
            t = X(text).replace('  ', ' <text:s/>')
            out.append(f'<text:span text:style-name="{s.span_style(st, base_px, color, bold)}">{t}</text:span>')
        return ''.join(out)


def build_fodt(slug, it, p, page_h=None, repeat_head=True):
    d = Doc()
    base = R / slug
    tw = PW - 2 * MX
    tot = sum(p.cols) or 1
    ws = [tw * c / tot for c in p.cols]
    ncol = len(ws)
    body = []
    title = (it.get('prof') + ' 교수님 · ' if it.get('prof') else '') + it.get('title', '')
    body.append(f'<text:p text:style-name="{d.p_style(mb=3 * PT)}">{d.runs([(title, "")], 19, NAVY, True)}</text:p>')
    body.append(f'<text:p text:style-name="{d.p_style(mb=8 * PT)}">{d.runs([(it.get("src", ""), "")], 12, MUTE)}</text:p>')
    tbl = d.style('table', f'<style:table-properties style:width="{tw:.2f}pt" table:align="left" fo:margin-top="0pt" fo:margin-bottom="{8 * PT:.2f}pt"/>')
    colst = [d.style('table-column', f'<style:table-column-properties style:column-width="{w:.2f}pt"/>') for w in ws]
    rowst = d.style('table-row', '<style:table-row-properties fo:keep-together="always"/>')
    bd = f'{0.75 * PT * 1.0:.2f}pt solid {LINE}'

    def cell_style(bg=None):
        bgp = f' fo:background-color="{bg}"' if bg else ''
        return d.style('table-cell', f'<style:table-cell-properties fo:padding-top="{5 * PT:.2f}pt" fo:padding-bottom="{5 * PT:.2f}pt" fo:padding-left="{7 * PT:.2f}pt" fo:padding-right="{7 * PT:.2f}pt" fo:border="{bd}" style:vertical-align="top"{bgp}/>')

    rows_x, head_x = [], []
    held = {}  # 열 번호 → 위 칸(rowspan)이 아직 차지하는 줄 수
    for r in p.rows:
        cells = []
        if r['grp']:
            c = r['cells'][0]
            txt = ''.join(d.runs(par, 13.5, NAVY, True) for par in c['paras'])
            cells.append(f'<table:table-cell table:style-name="{cell_style(GRP_BG)}" table:number-columns-spanned="{ncol}" office:value-type="string"><text:p text:style-name="{d.p_style()}">{txt}</text:p></table:table-cell>')
            cells += ['<table:covered-table-cell/>'] * (ncol - 1)
        else:
            ci = 0

            def skip_held():
                nonlocal ci
                while held.get(ci):
                    held[ci] -= 1
                    cells.append('<table:covered-table-cell/>')
                    ci += 1
            for c in r['cells']:
                skip_held()
                if r['head']:
                    bg, col, bold, px = HEAD_BG, NAVY, True, 13
                elif 'pt' in c['cls']:
                    bg, col, bold, px = PT_BG, INK, False, 13
                elif 'loc' in c['cls']:
                    bg, col, bold, px = HEAD_BG, INK, True, 13
                else:
                    bg, col, bold, px = None, INK, 'name' in c['cls'], 13
                ps = []
                for par in c['paras']:
                    if not any(t.strip() for t, _ in par):
                        continue
                    ps.append(f'<text:p text:style-name="{d.p_style()}">{d.runs(par, px, col, bold)}</text:p>')
                cw = sum(ws[ci:ci + c['span']]) - 14 * PT
                # 사진이 여러 장인 칸(증례 사진 줄): 같은 높이로 옆으로 나란히 놓고 설명은 줄마다 '왼쪽부터'로 모은다
                imgs = c['imgs']
                if len(imgs) > 1 and c['span'] > 1:
                    from PIL import Image
                    H, gap, lines = 150 * PT, 8 * PT, []
                    for src, cap in imgs:
                        f = base / (src or '')
                        if not (src and f.exists()):
                            continue
                        iw, ih = Image.open(f).size
                        w = min(iw * H / ih, cw)
                        if not lines or sum(x[1] + gap for x in lines[-1]) + w > cw:
                            lines.append([])
                        lines[-1].append((f, w, w * ih / iw, cap.strip()))
                    gst = d.style('graphic', f'<style:graphic-properties style:wrap="none" style:vertical-pos="top" style:vertical-rel="baseline" fo:margin-right="{gap:.2f}pt" fo:border="none" fo:padding="0pt" draw:stroke="none" draw:fill="none"/>')
                    for ln in lines:
                        fr = ''.join(f'<draw:frame draw:style-name="{gst}" text:anchor-type="as-char" svg:width="{w:.2f}pt" svg:height="{h:.2f}pt" draw:z-index="0"><draw:image><office:binary-data>{base64.b64encode(f.read_bytes()).decode()}</office:binary-data></draw:image></draw:frame>' for f, w, h, _ in ln)
                        ps.append(f'<text:p text:style-name="{d.p_style(mt=6 * PT)}">{fr}</text:p>')
                        cap = ('왼쪽부터  ' if len(ln) > 1 else '') + '  /  '.join(x[3] for x in ln if x[3])
                        ps.append(f'<text:p text:style-name="{d.p_style(mt=2 * PT)}">{d.runs([(cap, "")], 11, MUTE)}</text:p>')
                    imgs = []
                for src, cap in imgs:
                    f = base / (src or '')
                    if src and f.exists():
                        from PIL import Image
                        iw, ih = Image.open(f).size
                        sc = min(cw / iw, IMG_H.get(src, 220 if c['span'] > 1 else 110) * PT / ih)
                        gst = d.style('graphic', '<style:graphic-properties style:wrap="none" style:vertical-pos="top" style:vertical-rel="baseline" fo:border="none" fo:padding="0pt" draw:stroke="none" draw:fill="none"/>')
                        ps.append(f'<text:p text:style-name="{d.p_style(mt=6 * PT)}"><draw:frame draw:style-name="{gst}" text:anchor-type="as-char" svg:width="{iw * sc:.2f}pt" svg:height="{ih * sc:.2f}pt" draw:z-index="0"><draw:image><office:binary-data>{base64.b64encode(f.read_bytes()).decode()}</office:binary-data></draw:image></draw:frame></text:p>')
                    if cap.strip():
                        ps.append(f'<text:p text:style-name="{d.p_style(mt=2 * PT)}">{d.runs([(cap.strip(), "")], 10.5, MUTE)}</text:p>')
                if not ps:
                    ps.append(f'<text:p text:style-name="{d.p_style()}"/>')
                attr = f' table:number-columns-spanned="{c["span"]}"' if c['span'] > 1 else ''
                if c['rows'] > 1:
                    attr = f' table:number-columns-spanned="{c["span"]}" table:number-rows-spanned="{c["rows"]}"'
                    held.update({k: c['rows'] - 1 for k in range(ci, ci + c['span'])})
                cells.append(f'<table:table-cell table:style-name="{cell_style(bg)}"{attr} office:value-type="string">{"".join(ps)}</table:table-cell>')
                cells += ['<table:covered-table-cell/>'] * (c['span'] - 1)
                ci += c['span']
            skip_held()
        row = f'<table:table-row table:style-name="{rowst}">{"".join(cells)}</table:table-row>'
        (head_x if r['head'] else rows_x).append(row)
    cols = ''.join(f'<table:table-column table:style-name="{c}"/>' for c in colst)
    hx = f'<table:table-header-rows>{"".join(head_x)}</table:table-header-rows>' if repeat_head else ''.join(head_x)
    # 설명(.note): 표보다 앞에 있으면 표 위, 아니면 표 아래
    note_x = []
    nst = d.style('paragraph', f'<style:paragraph-properties fo:background-color="{NOTE_BG}" fo:padding="{8 * PT:.2f}pt" fo:border="{0.75 * PT:.2f}pt solid #d8dce4" fo:line-height="105%" style:text-autospace="none"/>',
                  'style:parent-style-name="Std"')
    for par in p.note:
        if any(t.strip() for t, _ in par):
            note_x.append(f'<text:p text:style-name="{nst}">{d.runs(par, 13.5, INK)}</text:p>')
    for src, cap in p.note_imgs:      # 설명 칸에 넣은 사진 — 설명 아래에 한 장씩
        f = base / (src or '')
        if src and f.exists():
            from PIL import Image
            iw, ih = Image.open(f).size
            sc = min(tw * .6 / iw, 220 * PT / ih)
            gst = d.style('graphic', '<style:graphic-properties style:wrap="none" style:vertical-pos="top" style:vertical-rel="baseline" fo:border="none" fo:padding="0pt" draw:stroke="none" draw:fill="none"/>')
            note_x.append(f'<text:p text:style-name="{d.p_style(mt=6 * PT)}"><draw:frame draw:style-name="{gst}" text:anchor-type="as-char" svg:width="{iw * sc:.2f}pt" svg:height="{ih * sc:.2f}pt" draw:z-index="0"><draw:image><office:binary-data>{base64.b64encode(f.read_bytes()).decode()}</office:binary-data></draw:image></draw:frame></text:p>')
            if cap.strip():
                note_x.append(f'<text:p text:style-name="{d.p_style(mt=2 * PT)}">{d.runs([(cap.strip(), "")], 11, MUTE)}</text:p>')
    tbl_x = [f'<table:table table:name="T" table:style-name="{tbl}">{cols}{hx}{"".join(rows_x)}</table:table>']
    body += note_x + tbl_x if p.note_first else tbl_x + note_x
    ph = page_h or PH
    return f'''<?xml version="1.0" encoding="UTF-8"?>
<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
 xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
 xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"
 xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"
 xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0"
 office:version="1.3" office:mimetype="application/vnd.oasis.opendocument.text">
<office:meta><dc:title>{X(title)}</dc:title></office:meta>
<office:font-face-decls><style:font-face style:name="{FONT}" svg:font-family="'{FONT}'"/></office:font-face-decls>
<office:styles>
<style:default-style style:family="paragraph"><style:paragraph-properties fo:hyphenation-ladder-count="no-limit" style:line-break="strict" style:text-autospace="none" style:punctuation-wrap="hanging"/>
<style:text-properties style:font-name="{FONT}" style:font-name-asian="{FONT}" style:font-name-complex="{FONT}" fo:font-size="{pt(13)}" style:font-size-asian="{pt(13)}"
 fo:language="en" fo:country="US" style:language-asian="ko" style:country-asian="KR" fo:color="{INK}" fo:hyphenate="false"/></style:default-style>
<style:style style:name="Std" style:family="paragraph"><style:paragraph-properties fo:margin-top="0pt" fo:margin-bottom="0pt"/></style:style>
</office:styles>
<office:automatic-styles>
<style:page-layout style:name="PL"><style:page-layout-properties fo:page-width="{PW}pt" fo:page-height="{ph:.1f}pt" style:print-orientation="landscape"
 fo:margin-top="{MY:.2f}pt" fo:margin-bottom="{MY:.2f}pt" fo:margin-left="{MX:.2f}pt" fo:margin-right="{MX:.2f}pt"/></style:page-layout>
{"".join(d.auto)}
</office:automatic-styles>
<office:master-styles><style:master-page style:name="Standard" style:page-layout-name="PL"/></office:master-styles>
<office:body><office:text>{"".join(body)}</office:text></office:body></office:document>'''


def to_pdf(fodt_text, out_pdf, td):
    src = Path(td) / (out_pdf.stem + '.fodt')
    src.write_text(fodt_text, encoding='utf-8')
    prof = Path(td) / 'lo-profile'
    subprocess.run(['soffice', f'-env:UserInstallation=file://{prof}', '--headless', '--convert-to', 'pdf', '--outdir', td, str(src)],
                   check=True, capture_output=True, timeout=300)
    made = Path(td) / (out_pdf.stem + '.pdf')
    if made.resolve() != out_pdf.resolve():
        shutil.copy(made, out_pdf)


def main(slug, names):
    ensure_font()
    from pypdf import PdfReader
    sm = json.loads((R / 'data' / slug / 'summary.json').read_text())
    items = [dict(i, prof=p['prof']) for p in sm.get('profs', []) for i in p['items']] + sm.get('total', [])
    outd = R / slug / 'summary'
    outd.mkdir(parents=True, exist_ok=True)
    for n in names:
        it = next((i for i in items if i.get('html') == f'summary/{n}.html'), {'title': n, 'src': ''})
        p = Parse()
        p.feed((R / 'data' / slug / 'summary' / f'{n}.html').read_text())
        with tempfile.TemporaryDirectory() as td:
            to_pdf(build_fodt(slug, it, p), outd / f'{n}.pdf', td)
            npg = len(PdfReader(str(outd / f'{n}.pdf')).pages)
            # JPEG: 긴 한 쪽(머리줄 반복 없음). 쪽 높이는 A4 쪽 수만큼 넉넉히 잡고 아래 빈 곳은 잘라낸다.
            tall = Path(td) / 'tall.pdf'
            to_pdf(build_fodt(slug, it, p, page_h=PH * (npg + 1), repeat_head=False), tall, td)
            if len(PdfReader(str(tall)).pages) != 1:
                raise SystemExit(f'{n}: 긴 쪽이 한 장에 안 들어감')
            subprocess.run(['pdftoppm', '-jpeg', '-jpegopt', 'quality=82', '-scale-to-x', '3816', '-scale-to-y', '-1', '-singlefile', str(tall), str(Path(td) / 'one')], check=True)
            from PIL import Image, ImageChops
            Image.MAX_IMAGE_PIXELS = None  # 우리가 만든 긴 표 그림(사진 많은 표는 2억 픽셀이 넘음)
            im = Image.open(Path(td) / 'one.jpg').convert('RGB')
            g = ImageChops.difference(im, Image.new('RGB', im.size, 'white')).convert('L').point(lambda v: 255 if v > 12 else 0)
            box = g.getbbox()
            pad = int(14 * 3)
            im = im.crop((0, 0, im.width, min(im.height, box[3] + pad)))
            im.save(outd / f'{n}.jpg', 'JPEG', quality=82)
        print('렌더', slug, n, f'PDF {npg}쪽', f'JPEG {im.width}×{im.height}')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
