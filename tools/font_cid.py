#!/usr/bin/env python3
"""한글 글꼴의 CID 번호를 글리프 순서와 같게 맞춘다 (PDF에서 한글이 사라지는 문제 방지)

왜: tools/fonts의 부분 글꼴은 글리프를 추려 순서가 바뀌었는데 CID 번호는 원본 그대로였다. WeasyPrint는 글리프 순서를
PDF의 글자 번호로 쓰므로, 규격대로 CID로 읽는 프로그램(Acrobat·Edge·MuPDF 등)에서는 한글이 비거나 다른 글자로 나온다.
Chrome·poppler는 순서로 읽어서 멀쩡해 보인다 → **Chrome이나 pdftoppm으로 본 것만으로는 확인이 안 된다.**

  python3 tools/font_cid.py check [파일.pdf …]   PDF 안 글꼴 검사(파일을 안 주면 저장소의 모든 PDF). 문제가 있으면 exit 1
  python3 tools/font_cid.py fix 파일.pdf …        PDF 안 글꼴의 번호만 바로잡는다(글자·배치는 그대로)
  python3 tools/font_cid.py font 글꼴.otf …       글꼴 파일을 바로잡는다(tools/fonts)
"""
import io, pathlib, sys
from fontTools.cffLib import CFFFontSet
from fontTools.ttLib import TTFont, newTable

R = pathlib.Path(__file__).resolve().parent.parent


def _cff(data):
    """(TTFont 또는 None, CFFFontSet). data는 OTF 또는 CFF 원본"""
    if data[:4] == b'OTTO':
        t = TTFont(io.BytesIO(data), lazy=True)
        raw = t.reader['CFF ']
    else:
        t, raw = None, data
    c = CFFFontSet()
    c.decompile(io.BytesIO(raw), None)
    return t, c


def _index(b, p):
    """CFF INDEX: (항목 [(시작, 끝)…], 다음 위치)"""
    n = int.from_bytes(b[p:p + 2], 'big')
    if not n:
        return [], p + 2
    z = b[p + 2]
    off = [int.from_bytes(b[p + 3 + i * z:p + 3 + (i + 1) * z], 'big') for i in range(n + 1)]
    base = p + 3 + (n + 1) * z - 1
    return list(zip([base + o for o in off], [base + o for o in off[1:]])), base + off[-1]


def mismatch(data):
    """CID 글꼴에서 글리프 순서 ≠ CID인 글리프 수 (이름으로 된 글꼴은 0). 빠르게 charset 표만 읽는다"""
    if data[:4] == b'OTTO':
        for i in range(int.from_bytes(data[4:6], 'big')):
            r = data[12 + 16 * i:28 + 16 * i]
            if r[:4] == b'CFF ':
                o, n = int.from_bytes(r[8:12], 'big'), int.from_bytes(r[12:16], 'big')
                data = data[o:o + n]
                break
    _, p = _index(data, data[2])
    tops, _ = _index(data, p)
    d = data[tops[0][0]:tops[0][1]]
    ops, st, i = {}, [], 0
    while i < len(d):
        c = d[i]
        if c <= 21:
            k = c
            if c == 12:
                i += 1; k = (12, d[i])
            ops[k] = st; st = []; i += 1
        elif c == 28:
            st.append(int.from_bytes(d[i + 1:i + 3], 'big', signed=True)); i += 3
        elif c == 29:
            st.append(int.from_bytes(d[i + 1:i + 5], 'big', signed=True)); i += 5
        elif c == 30:
            i += 1
            while d[i] & 15 != 15 and d[i] >> 4 != 15:
                i += 1
            st.append(0); i += 1
        elif c <= 246:
            st.append(c - 139); i += 1
        elif c <= 250:
            st.append((c - 247) * 256 + d[i + 1] + 108); i += 2
        else:
            st.append(-(c - 251) * 256 - d[i + 1] - 108); i += 2
    if (12, 30) not in ops:
        return 0
    n = int.from_bytes(data[ops[17][0]:ops[17][0] + 2], 'big')  # 글리프 수
    p = ops.get(15, [0])[0]
    if p <= 2:
        return 0
    fmt, p, g, bad = data[p], p + 1, 1, 0
    while g < n:
        first = int.from_bytes(data[p:p + 2], 'big')
        left = 0 if fmt == 0 else data[p + 2] if fmt == 1 else int.from_bytes(data[p + 2:p + 4], 'big')
        p += 2 + fmt
        if first != g:
            bad += min(left + 1, n - g)
        g += left + 1
    return bad


def identity(data):
    """CID = 글리프 순서로 바꾼 글꼴 바이트"""
    t, c = _cff(data)
    top = c.topDictIndex[0]
    old = list(top.charset)
    new = ['.notdef'] + [f'cid{g:05d}' for g in range(1, len(old))]
    cs = top.CharStrings
    idx = cs.charStrings  # 이름 → 글리프 번호(또는 글리프)
    cs.charStrings = {n: idx[o] for o, n in zip(old, new)}
    top.charset = new
    buf = io.BytesIO()

    class _F:  # compile이 묻는 값
        recalcBBoxes = False
        cfg = {}

        def getGlyphOrder(self):
            return new
    c.compile(buf, _F())
    if t is None:
        return buf.getvalue()
    # 다른 표는 원본 바이트 그대로 두고 CFF만 바꾼다
    from fontTools.ttLib.sfnt import SFNTWriter
    out = io.BytesIO()
    tags = t.reader.keys()
    w = SFNTWriter(out, len(tags), t.sfntVersion)
    for tag in tags:
        w[tag] = buf.getvalue() if tag == 'CFF ' else t.reader[tag]
    w.close()
    return out.getvalue()


def _streams(doc):
    """PDF 안 FontFile3 스트림: (글꼴 이름, 스트림)"""
    seen = set()
    for o in _objs(doc):
        if hasattr(o, 'get') and o.get('/Type') == '/FontDescriptor' and '/FontFile3' in o:
            ref = o.raw_get('/FontFile3')
            if ref.idnum not in seen:
                seen.add(ref.idnum)
                yield str(o.get('/FontName')), ref.get_object()


def _objs(doc):
    ids = {i for g in doc.xref.values() for i in g} | set(doc.xref_objStm)  # 없는 번호를 물으면 pypdf가 파일 전체를 뒤져 느리다
    for i in sorted(ids - {0}):
        try:
            yield doc.get_object(i)
        except Exception:
            continue


def check_pdf(path):
    from pypdf import PdfReader
    bad = []
    for name, s in _streams(PdfReader(str(path))):
        if s.get('/Subtype') in ('/OpenType', '/CIDFontType0C'):
            n = mismatch(s.get_data())
            if n:
                bad.append((name, n))
    return bad


def fix_pdf(path):
    from pypdf import PdfReader, PdfWriter
    from pypdf.generic import NameObject, StreamObject
    w = PdfWriter(clone_from=PdfReader(str(path)))
    n = 0
    for o in list(w._objects):
        if hasattr(o, 'get') and o.get('/Type') == '/FontDescriptor' and '/FontFile3' in o:
            ref = o.raw_get('/FontFile3')
            s = ref.get_object()
            if s.get('/Subtype') in ('/OpenType', '/CIDFontType0C') and mismatch(s.get_data()):
                ns = StreamObject()
                ns[NameObject('/Subtype')] = s['/Subtype']
                ns.set_data(identity(s.get_data()))
                w._replace_object(ref, ns.flate_encode())
                n += 1
    if n:
        w.write(str(path))
    return n


def main():
    cmd, files = (sys.argv[1] if len(sys.argv) > 1 else ''), sys.argv[2:]
    if cmd == 'font':
        for f in files:
            p = pathlib.Path(f); b = p.read_bytes()
            if mismatch(b):
                p.write_bytes(identity(b))
            print(f, '남은 어긋남', mismatch(p.read_bytes()))
    elif cmd == 'fix':
        for f in files:
            print(f, '고친 글꼴', fix_pdf(f), '· 남은 문제', check_pdf(f))
    elif cmd == 'check':
        from concurrent.futures import ProcessPoolExecutor
        files = files or sorted(str(p) for p in R.glob('*/**/*.pdf') if '.git' not in p.parts)
        with ProcessPoolExecutor() as ex:
            bad = [(f, b) for f, b in zip(files, ex.map(check_pdf, files, chunksize=4)) if b]
        for f, b in bad:
            print('글꼴 번호 어긋남:', f, b)
        print(f'PDF {len(files)}개 검사 · 문제 {len(bad)}개')
        sys.exit(bool(bad))
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main()
