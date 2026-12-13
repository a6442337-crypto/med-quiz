"""총정리표 HTML 조각 → 받기용 PDF(A4 가로)·JPEG — Chrome·WeasyPrint가 모두 없을 때 쓰는 reportlab 판.
총정리표(table.total: 묶음 행 grp, 질환 이름 칸 name, 출제포인트 칸 pt, 그림 figure, wang·yg 표시)만 다룬다.
  python3 tools/summary_render_rl.py <slug> total-ent total-eye …
  (data/<slug>/summary/<name>.html → <slug>/summary/<name>.pdf·.jpg)
JPEG는 같은 표를 한 장짜리 긴 쪽 PDF로 만든 뒤 pdftoppm으로 폭 3816px 그림으로 바꾼다(다른 렌더러와 같은 폭).
글꼴: Noto Sans CJK KR이 있으면 그것, 없으면 WenQuanYi Zen Hei."""
import json, re, subprocess, sys, tempfile
from html import escape
from html.parser import HTMLParser
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

R = Path(__file__).resolve().parent.parent
FONTS = ['/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc']
font = next(f for f in FONTS if Path(f).exists())
pdfmetrics.registerFont(TTFont('K', font, subfontIndex=0))
PW, PH = 842.0, 595.5  # A4 가로(pt)
M = 12
INK, MUTE, LINE = '#1d2433', '#667085', '#d8dce4'
WANG, YG = '#c4161c', '#e8590c'
st = lambda **k: ParagraphStyle('s', **{'fontName': 'K', 'wordWrap': 'CJK', 'textColor': colors.HexColor(INK), **k})
CELL = st(fontSize=7.4, leading=10.2)
NAME = st(fontSize=7.6, leading=10.4)
HEAD = st(fontSize=7.8, leading=10.4, textColor=colors.HexColor('#2f4a6d'))
GRP = st(fontSize=8.6, leading=11.5, textColor=colors.HexColor('#2f4a6d'))
CAP = st(fontSize=6.2, leading=8, textColor=colors.HexColor(MUTE))
NOTE = st(fontSize=7.2, leading=10, textColor=colors.HexColor('#344054'))
H1 = st(fontSize=13, leading=17, textColor=colors.HexColor('#2f4a6d'))
SUB = st(fontSize=8, leading=11, textColor=colors.HexColor(MUTE))


class Parse(HTMLParser):
    """표를 행 목록으로: 행 = {'grp': bool, 'cells': [{'cls','span','mk','imgs':[(src,cap)]}]}, 머리줄·열 너비·아래 설명."""

    def __init__(s):
        super().__init__(convert_charrefs=True)
        s.cols, s.head, s.rows, s.note = [], [], [], ''
        s.row = s.cell = None
        s.stack, s.in_note, s.in_cap, s.fig = [], False, False, None

    def out(s, t):
        if s.in_cap and s.fig is not None:
            s.fig[1] += t
        elif s.cell is not None:
            s.cell['mk'] += t
        elif s.in_note:
            s.note += t

    def handle_starttag(s, t, a):
        a = dict(a)
        cls = (a.get('class') or '').split()
        if t == 'col':
            m = re.search(r'width:\s*([\d.]+)%', a.get('style', ''))
            s.cols.append(float(m.group(1)) if m else 0)
        elif t == 'tr':
            s.row = {'grp': 'grp' in cls, 'cells': []}
        elif t in ('td', 'th'):
            s.cell = {'th': t == 'th', 'cls': cls, 'span': int(a.get('colspan', 1)), 'mk': '', 'imgs': []}
        elif t == 'div' and 'note' in cls:
            s.in_note = True
        elif t == 'figure':
            s.fig = [None, '']
        elif t == 'img' and s.fig is not None:
            s.fig[0] = a.get('src')
        elif t == 'figcaption':
            s.in_cap = True
        elif t == 'b':
            s.out('<b>')
        elif t == 'small':
            s.out('<br/><font size="6.6" color="%s">' % MUTE)
        elif t == 'span':
            if 'wang' in cls:
                s.out('<font color="%s"><b>' % WANG)
            elif 'yg' in cls:
                s.out('<font backColor="%s" color="#ffffff"><b> 출제예고 </b></font>' % YG)
                s.stack.append('skip')
                return
            s.stack.append(cls)
        elif t == 'br':
            s.out('<br/>')

    def handle_endtag(s, t):
        if t == 'tr' and s.row is not None:
            (s.head if s.row['cells'] and s.row['cells'][0]['th'] else s.rows).append(s.row)
            s.row = None
        elif t in ('td', 'th') and s.cell is not None:
            s.row['cells'].append(s.cell)
            s.cell = None
        elif t == 'div' and s.in_note:
            s.in_note = False
        elif t == 'figure' and s.fig is not None:
            s.cell['imgs'].append(tuple(s.fig))
            s.fig = None
        elif t == 'figcaption':
            s.in_cap = False
        elif t == 'b':
            s.out('</b>')
        elif t == 'small':
            s.out('</font>')
        elif t == 'span' and s.stack:
            c = s.stack.pop()
            if c == 'skip':
                return
            if 'wang' in c:
                s.out('</b></font>')

    def handle_data(s, d):
        if s.stack and s.stack[-1] == 'skip':
            return
        s.out(escape(d, quote=False))


def table(p, base, width):
    ws = [width * c / sum(p.cols) for c in p.cols]
    data, style = [], [
        ('FONTNAME', (0, 0), (-1, -1), 'K'),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor(LINE)),
        ('LEFTPADDING', (0, 0), (-1, -1), 3.5), ('RIGHTPADDING', (0, 0), (-1, -1), 3.5),
        ('TOPPADDING', (0, 0), (-1, -1), 2.5), ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#eef2f8')),
    ]
    for h in p.head:
        data.append([Paragraph('<b>%s</b>' % c['mk'], HEAD) for c in h['cells']])
    for r in p.rows:
        i = len(data)
        if r['grp']:
            data.append([Paragraph('<b>%s</b>' % r['cells'][0]['mk'], GRP)] + [''] * (len(ws) - 1))
            style += [('SPAN', (0, i), (-1, i)), ('BACKGROUND', (0, i), (-1, i), colors.HexColor('#e3e9f3'))]
            continue
        row, ci = [], 0
        for c in r['cells']:
            w = sum(ws[ci:ci + c['span']]) - 7
            fl = [Paragraph(('<b>%s</b>' % c['mk']) if 'name' in c['cls'] else c['mk'], NAME if 'name' in c['cls'] else CELL)]
            for src, cap in c['imgs']:
                f = base / src
                if f.exists():
                    im = Image(str(f))
                    sc = min(w / im.imageWidth, 73.0 / im.imageHeight, 1.0)
                    im.drawWidth, im.drawHeight = im.imageWidth * sc, im.imageHeight * sc
                    im.hAlign = 'LEFT'
                    fl += [Spacer(1, 3), im]
                if cap.strip():
                    fl.append(Paragraph(cap.strip(), CAP))
            row.append(fl)
            if c['span'] > 1:
                style.append(('SPAN', (ci, i), (ci + c['span'] - 1, i)))
                row += [''] * (c['span'] - 1)
            if 'pt' in c['cls']:
                style.append(('BACKGROUND', (ci, i), (ci + c['span'] - 1, i), colors.HexColor('#fff8ec')))
            ci += c['span']
        data.append(row)
    t = Table(data, colWidths=ws, repeatRows=len(p.head))
    t.setStyle(TableStyle(style))
    return t


def story(p, it, base, width):
    return [Paragraph(escape(it.get('title', '')), H1), Paragraph(escape(it.get('src', '')), SUB), Spacer(1, 5),
            table(p, base, width), Spacer(1, 5), Paragraph(p.note.strip(), NOTE)]


def main(slug, names):
    sm = json.loads((R / 'data' / slug / 'summary.json').read_text())
    items = [dict(i, prof=p['prof']) for p in sm.get('profs', []) for i in p['items']] + sm.get('total', [])
    outd = R / slug / 'summary'
    base = R / slug
    for n in names:
        it = next((i for i in items if i.get('html') == f'summary/{n}.html'), {'title': n, 'src': ''})
        p = Parse()
        p.feed((R / 'data' / slug / 'summary' / f'{n}.html').read_text())
        width = PW - 2 * M
        doc = SimpleDocTemplate(str(outd / f'{n}.pdf'), pagesize=(PW, PH), leftMargin=M, rightMargin=M, topMargin=M, bottomMargin=M,
                                title=it.get('title', n))
        doc.build(story(p, it, base, width))
        # JPEG: 한 장짜리 긴 쪽
        fl = story(p, it, base, width)
        h = sum(f.wrap(width, 1e6)[1] + getattr(f, 'spaceBefore', 0) + getattr(f, 'spaceAfter', 0) for f in fl) + 2 * M + 10
        with tempfile.TemporaryDirectory() as td:
            one = Path(td) / 'one.pdf'
            SimpleDocTemplate(str(one), pagesize=(PW, h), leftMargin=M, rightMargin=M, topMargin=M, bottomMargin=M).build(story(p, it, base, width))
            subprocess.run(['pdftoppm', '-jpeg', '-jpegopt', 'quality=82', '-scale-to-x', '3816', '-scale-to-y', '-1', '-singlefile', str(one), str(Path(td) / 'one')], check=True)
            (outd / f'{n}.jpg').write_bytes((Path(td) / 'one.jpg').read_bytes())
        from pypdf import PdfReader
        print('렌더', slug, n, f'{int(h)}pt', f'PDF {len(PdfReader(str(outd / f"{n}.pdf")).pages)}쪽')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
