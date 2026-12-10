#!/usr/bin/env node
// hwp_tool.mjs — HWP/HWPX 편집·서식·변환 도구 (rhwp @rhwp/core WASM 엔진 기반)
// 사용법 (페이지 번호는 1부터. 길이는 "10pt"/"5mm"/"1cm"/"0.5in" 문자열 권장 — 엔진 단위로 자동 변환. 숫자는 엔진 원값 그대로):
//  읽기   info | text [--pages 1-3] | search <말> | fonts | styles | inspect [선택자] [--limit N]
//         props <in> --find <말>            (첫 일치 위치의 글자·문단 속성)
//  편집   edit <in> <out> --replace "옛=>새" [--replace ..] [--json edits.json] [--once]
//  서식   format <in> <out> --props '{"bold":true,"textColor":"#ff0000","fontSize":"11pt"}' [선택자]
//         para   <in> <out> --props '{"alignment":"justify","lineSpacing":160,"indent":"-10pt"}' [선택자]
//         font   <in> <out> --from 휴먼명조 --to "맑은 고딕" [--lang all|hangul|latin|hanja|japanese|other|symbol|user]  (문서 전체 글꼴 표 교체)
//         style  <in> <out> --name 본문 [--char '{..}'] [--para '{..}'] [--rename 새이름]
//         apply-style <in> <out> --style 본문 [선택자]
//         page   <in> <out> --props '{"marginLeft":"20mm","landscape":false}' [--section N]
//  범용   api [키워드]                       (엔진 전체 메서드 목록·설명)
//         call <in> [out] --op '{"method":"insertTableRow","args":[0,4,0,1,true]}' [--op ..] [--ops ops.json] [--full]
//  검안   dump <in> [out.txt] (⟦회색⟧·~~취소선~~ 표시) | apply <in> <out.hwpx> --spec edits.json [--dry] | compare <원본> <수정본>
//  변환   convert <in> <out.hwpx> | pdf <in> <out.pdf> [--pages] | preview <in> <dir> [--pages] [--zoom 1]
//  ※ 저장은 항상 .hwpx(KS X 6101). .hwp로 지정해도 .hwpx로 바뀐다(rhwp의 .hwp는 한글에서 열리지 않음).
// 선택자: --find 말 | --regex 패턴 | --where '{"fontFamily":"휴먼명조","fontSize":1500,"bold":false}'
//         --style 스타일이름 | --in body|cells|all (기본 all) | 아무것도 없으면 문서 전체
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createCanvas } = require('@napi-rs/canvas');
const rhwpDir = path.dirname(require.resolve('@rhwp/core/package.json'));
const { default: init, HwpDocument } = await import(path.join(rhwpDir, 'rhwp.js'));

const ctx = createCanvas(10, 10).getContext('2d');
let lastFont = '';
globalThis.measureTextWidth = (font, text) => {
  if (font !== lastFont) { ctx.font = font; lastFont = font; }
  return ctx.measureText(text).width;
};
await init({ module_or_path: fs.readFileSync(path.join(rhwpDir, 'rhwp_bg.wasm')) });

// ── 인자 처리 ──────────────────────────────────────────────
const args = process.argv.slice(2);
const cmd = args.shift();
const opt = (name) => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const optAll = (name) => { const out = []; let v; while ((v = opt(name)) !== null) out.push(v); return out; };
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const J = JSON.stringify;
const P = (s) => { try { return JSON.parse(s); } catch { return s; } };
const readJsonArg = (v) => (v == null ? null : fs.existsSync(v) ? JSON.parse(fs.readFileSync(v, 'utf8')) : JSON.parse(v));

// ── 단위 변환: "10pt" "5mm" "1cm" "0.5in" → HWPUNIT ─────────
const UNIT = { pt: 100, mm: 7200 / 25.4, cm: 72000 / 25.4, in: 7200, hu: 1 };
const UNIT_KEYS = new Set(['fontSize', 'marginLeft', 'marginRight', 'indent', 'spacingBefore', 'spacingAfter',
  'width', 'height', 'marginTop', 'marginBottom', 'marginHeader', 'marginFooter', 'marginGutter']);
const toUnit = (v) => {
  if (typeof v !== 'string') return v;
  const m = v.trim().match(/^(-?[\d.]+)\s*(pt|mm|cm|in|hu)?$/);
  return m ? Math.round(parseFloat(m[1]) * UNIT[m[2] || 'hu']) : v;
};
// 문단 여백·들여쓰기·고정 줄간격은 엔진 내부에서 HWPUNIT의 2배로 저장된다(실측). 단위 문자열("10pt")일 때만 자동 보정.
const PARA_X2 = new Set(['marginLeft', 'marginRight', 'indent']);
const normProps = (p, kind = 'plain') => {
  const o = { ...p };
  for (const k of Object.keys(o)) {
    if (!UNIT_KEYS.has(k) || typeof o[k] !== 'string') continue;
    o[k] = toUnit(o[k]) * (kind === 'para' && PARA_X2.has(k) ? 2 : 1);
  }
  if (typeof o.lineSpacing === 'string') {
    if (o.lineSpacing.trim().endsWith('%')) { o.lineSpacing = parseFloat(o.lineSpacing); o.lineSpacingType ??= 'Percent'; }
    else { o.lineSpacing = toUnit(o.lineSpacing) * 2; o.lineSpacingType ??= 'Fixed'; }
  }
  return o;
};
const px2pt = (v) => (typeof v === 'number' ? Math.round(v * 0.75 * 10) / 10 : v); // 조회값(px, 96dpi) → pt
const LANGS = { hangul: 0, latin: 1, hanja: 2, japanese: 3, other: 4, symbol: 5, user: 6 };

// ── 문서 열기/저장 ─────────────────────────────────────────
const open = (p) => new HwpDocument(new Uint8Array(fs.readFileSync(p)));
const pageList = (doc, spec) => {
  const n = doc.pageCount();
  if (!spec) return [...Array(n).keys()];
  const out = [];
  for (const part of String(spec).split(',')) {
    const [a, b] = part.split('-').map(Number);
    for (let p = a; p <= (b || a); p++) if (p >= 1 && p <= n) out.push(p - 1);
  }
  return out;
};
const save = (doc, out) => {
  let ext = path.extname(out).toLowerCase();
  // rhwp의 .hwp 출력은 한글에서 열리지 않는다(압축 스트림 꼬리·컨테이너 차이, 실측). 기본은 .hwpx(KS X 6101)로 저장.
  if (ext === '.hwp' && !process.env.HWP_ALLOW_HWP) { out = out.slice(0, -4) + '.hwpx'; ext = '.hwpx'; console.error('ℹ .hwp 대신 .hwpx(KS X 6101)로 저장합니다 → ' + out); }
  const rep = ext === '.hwpx' ? doc.exportHwpxWithReport() : ext === '.hwp' ? doc.exportHwpWithReport() : null;
  if (!rep) throw new Error('출력 확장자는 .hwp 또는 .hwpx 여야 합니다');
  const loss = rep.contentLoss();
  if (!rep.hasBytes()) throw new Error('저장 차단됨(데이터 손실 방지): ' + loss);
  fs.writeFileSync(out, rep.takeBytes());
  let lossCount = 0; try { lossCount = JSON.parse(loss).count || 0; } catch { lossCount = loss ? 1 : 0; }
  if (lossCount) console.error('⚠ 저장 시 보존되지 않은 요소:', loss);
  const re = open(out);
  console.log(`저장: ${out} (${re.pageCount()}쪽, 재열기 OK)`);
};
const okOrThrow = (r, what) => {
  const v = P(r);
  if (v && typeof v === 'object' && v.ok === false) throw new Error(`${what} 실패: ${typeof r === 'string' ? r : J(v)}`);
  return v;
};

// ── 문서 순회: 본문 문단 + 표 셀(중첩 포함) + 글상자 문단 ──────
// unit = { sec, para, path|null }  (path = [{controlIndex,cellIndex,cellParaIndex}, ...])
const tryv = (f) => { try { return f(); } catch { return undefined; } };
function containersOf(doc, s, p, prefix, c) {
  const dims = tryv(() => P(doc.getTableDimensionsByPath(s, p, J([...prefix, { controlIndex: c }]))));
  if (dims && dims.cellCount > 0) return [...Array(dims.cellCount).keys()];
  const n = tryv(() => doc.getCellParagraphCountByPath(s, p, J([...prefix, { controlIndex: c, cellIndex: 0, cellParaIndex: 0 }])));
  return typeof n === 'number' && n > 0 ? [0] : null; // 글상자
}
function* controlsOf(doc, s, p, prefix) {
  const count = prefix.length ? 32 : (P(doc.getControlTextPositions(s, p)) || []).length;
  let misses = 0;
  for (let c = 0; c < count; c++) {
    const cells = containersOf(doc, s, p, prefix, c);
    if (!cells) { if (prefix.length && ++misses >= 4) break; continue; }
    misses = 0;
    for (const ci of cells) {
      const n = tryv(() => doc.getCellParagraphCountByPath(s, p, J([...prefix, { controlIndex: c, cellIndex: ci, cellParaIndex: 0 }]))) || 0;
      for (let cp = 0; cp < n; cp++) {
        const pathArr = [...prefix, { controlIndex: c, cellIndex: ci, cellParaIndex: cp }];
        yield { sec: s, para: p, path: pathArr };
        yield* controlsOf(doc, s, p, pathArr);
      }
    }
  }
}
function* units(doc, scope = 'all') {
  for (let s = 0; s < doc.getSectionCount(); s++) {
    for (let p = 0; p < doc.getParagraphCount(s); p++) {
      if (scope !== 'cells') yield { sec: s, para: p, path: null };
      if (scope !== 'body') yield* controlsOf(doc, s, p, []);
    }
  }
}
const U = {
  len: (d, u) => (u.path ? d.getCellParagraphLengthByPath(u.sec, u.para, J(u.path)) : d.getParagraphLength(u.sec, u.para)),
  text: (d, u) => { const n = U.len(d, u); if (!n) return ''; return u.path ? d.getTextInCellByPath(u.sec, u.para, J(u.path), 0, n) : d.getTextRange(u.sec, u.para, 0, n); },
  runs: (d, u) => { const n = U.len(d, u); if (!n) return []; return P(u.path ? d.getCharShapeRunsInCellByPath(u.sec, u.para, J(u.path), 0, n) : d.getCharShapeRuns(u.sec, u.para, 0, n)) || []; },
  charAt: (d, u, off) => P(u.path ? d.getCellCharPropertiesAtByPath(u.sec, u.para, J(u.path), off) : d.getCharPropertiesAt(u.sec, u.para, off)),
  paraProps: (d, u) => P(u.path ? d.getCellParaPropertiesAtByPath(u.sec, u.para, J(u.path)) : d.getParaPropertiesAt(u.sec, u.para)),
  applyChar: (d, u, a, b, json) => okOrThrow(u.path ? d.applyCharFormatInCellByPath(u.sec, u.para, J(u.path), a, b, json) : d.applyCharFormat(u.sec, u.para, a, b, json), 'applyCharFormat'),
  applyPara: (d, u, json) => okOrThrow(u.path ? d.applyParaFormatInCellByPath(u.sec, u.para, J(u.path), json) : d.applyParaFormat(u.sec, u.para, json), 'applyParaFormat'),
  styleName: (d, u) => {
    let r;
    if (!u.path) r = tryv(() => d.getStyleAt(u.sec, u.para));
    else if (u.path.length === 1) { const t = u.path[0]; r = tryv(() => d.getCellStyleAt(u.sec, u.para, t.controlIndex, t.cellIndex, t.cellParaIndex)); }
    const v = P(r); return v && typeof v === 'object' ? (v.name ?? v.styleName ?? v.id) : v;
  },
  applyStyle: (d, u, id) => {
    if (!u.path) return okOrThrow(d.applyStyle(u.sec, u.para, id), 'applyStyle');
    if (u.path.length === 1) { const t = u.path[0]; return okOrThrow(d.applyCellStyle(u.sec, u.para, t.controlIndex, t.cellIndex, t.cellParaIndex, id), 'applyCellStyle'); }
    throw new Error('중첩 표 안 문단에는 스타일 적용 미지원');
  },
  label: (u) => `${u.sec}:${u.para}` + (u.path ? '/' + u.path.map((x) => `c${x.controlIndex}.${x.cellIndex}.${x.cellParaIndex}`).join('/') : ''),
};

// 글자 모양 캐시(charShapeId → 속성)
const propCache = new Map();
const runProps = (d, u, run) => {
  if (!propCache.has(run.charShapeId)) propCache.set(run.charShapeId, U.charAt(d, u, run.startOffset));
  return propCache.get(run.charShapeId);
};
const matchWhere = (props, where) => !where || Object.entries(where).every(([k, v]) => {
  if (k === 'fontFamily' || k === 'fontName') return props.fontFamily === v || (props.fontFamilies || []).includes(v);
  if (UNIT_KEYS.has(k)) return props[k] === toUnit(v);
  return props[k] === v;
});

// 선택자 → [{u, ranges:[[a,b],...]}]
function select(doc, sel) {
  const out = [];
  const re = sel.regex ? new RegExp(sel.regex, 'gu') : null;
  for (const u of units(doc, sel.scope || 'all')) {
    const len = U.len(doc, u);
    if (!len) continue;
    if (sel.style) { const n = U.styleName(doc, u); if (n !== sel.style && String(n) !== String(sel.style)) continue; }
    let ranges = [[0, len]];
    if (sel.find || re) {
      const text = U.text(doc, u);
      ranges = [];
      if (sel.find) { let i = 0; while ((i = text.indexOf(sel.find, i)) >= 0) { ranges.push([i, i + sel.find.length]); i += sel.find.length || 1; } }
      else for (const m of text.matchAll(re)) if (m[0].length) ranges.push([m.index, m.index + m[0].length]);
      if (!ranges.length) continue;
    }
    if (sel.where) {
      const runs = U.runs(doc, u).filter((r) => matchWhere(runProps(doc, u, r), sel.where));
      const cut = [];
      for (const [a, b] of ranges) for (const r of runs) { const x = Math.max(a, r.startOffset), y = Math.min(b, r.endOffset); if (x < y) cut.push([x, y]); }
      ranges = cut;
      if (!ranges.length) continue;
    }
    out.push({ u, ranges });
  }
  return out;
}
const readSel = () => ({ find: opt('--find'), regex: opt('--regex'), where: readJsonArg(opt('--where')), style: opt('--style'), scope: opt('--in') || 'all' });

// 글자 서식 적용 (props.fonts = {hangul:"..",latin:".."} 이면 해당 언어 글꼴만 교체)
const mergeRanges = (rs) => { const a = rs.slice().sort((x, y) => x[0] - y[0]); const o = []; for (const r of a) { const l = o[o.length - 1]; if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else o.push([...r]); } return o; };
function applyCharProps(doc, u, a, b, props) {
  const { fonts, ...rest } = normProps(props);
  if (!fonts) return U.applyChar(doc, u, a, b, J(rest));
  // 구간마다 결과 fontIds 계산 → 같은 값이 이어지는 구간은 한 번에 적용
  const groups = [];
  for (const r of U.runs(doc, u)) {
    const x = Math.max(a, r.startOffset), y = Math.min(b, r.endOffset);
    if (x >= y) continue;
    const fam = (runProps(doc, u, r).fontFamilies || []).slice();
    for (const [lang, name] of Object.entries(fonts)) { if (lang === 'all') fam.fill(name); else if (lang in LANGS) fam[LANGS[lang]] = name; }
    const ids = J(fam.map((n, i) => doc.findOrCreateFontIdForLang(i, n)));
    const g = groups[groups.length - 1];
    if (g && g.ids === ids && g.y === x) g.y = y; else groups.push({ x, y, ids });
  }
  for (const g of groups) U.applyChar(doc, u, g.x, g.y, J({ ...rest, fontIds: JSON.parse(g.ids) }));
}
// 문단 단위 작업을 실패해도 계속 진행 (특수 개체 안 문단 등) — 건너뛴 위치를 모아 보고
const skipped = [];
const safe = (u, f) => { try { f(); return true; } catch (e) { skipped.push(`${U.label(u)}: ${String(e.message || e).slice(0, 80)}`); return false; } };
const reportSkipped = () => { if (skipped.length) console.error(`⚠ 건너뜀 ${skipped.length}곳:\n  ` + skipped.slice(0, 20).join('\n  ') + (skipped.length > 20 ? '\n  …' : '')); };

// HWPX 글꼴 표(header.xml)에서 글꼴 이름 직접 교체 — 문서 전체·스타일 포함, 즉시 처리
const HWPX_LANG = { hangul: 'HANGUL', latin: 'LATIN', hanja: 'HANJA', japanese: 'JAPANESE', other: 'OTHER', symbol: 'SYMBOL', user: 'USER' };
const PY_RENAME = `
import sys, zipfile, re, json, html
src, dst, spec = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
zin = zipfile.ZipFile(src); zout = zipfile.ZipFile(dst, 'w')
count = 0
def fix_block(m):
    global count
    if spec['langs'] and m.group(1) not in spec['langs']: return m.group(0)
    def rep(f):
        global count
        name = html.unescape(f.group(1))
        if spec['from'] is None or name in spec['from']:
            count += 1; return 'face="' + html.escape(spec['to'], quote=True) + '"'
        return f.group(0)
    return re.sub(r'face="([^"]*)"', rep, m.group(0))
for info in zin.infolist():
    data = zin.read(info.filename)
    if info.filename == 'Contents/header.xml':
        data = re.sub(r'<hh:fontface lang="([A-Z]+)"[\\s\\S]*?</hh:fontface>', fix_block, data.decode('utf-8')).encode('utf-8')
    zout.writestr(info, data)
zout.close(); print(count)
`;
// 엔진이 보여주는 글꼴 이름(대체 이름)과 문서에 저장된 원래 이름 대응표
const fontSources = (doc) => {
  const m = new Map();
  for (const r of (P(doc.getDocumentFontSelectionPlan()).requests || [])) for (const n of [r.source, ...(r.primary || [])]) { if (!m.has(n)) m.set(n, new Set()); m.get(n).add(r.source); }
  return m;
};
function renameFontsHwpx(doc, from, to, lang) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hwp-font-'));
  const a = path.join(dir, 'a.hwpx'), b = path.join(dir, 'b.hwpx');
  fs.writeFileSync(a, doc.exportHwpx());
  const langs = lang === 'all' ? null : [HWPX_LANG[lang] || lang.toUpperCase()];
  const froms = from ? [...new Set([from, ...(fontSources(doc).get(from) || [])])] : null;
  const n = Number(execFileSync('python3', ['-c', PY_RENAME, a, b, J({ from: froms, to, langs })]).toString().trim());
  return { doc: open(b), count: n };
}

// ── 그 외 도우미 ───────────────────────────────────────────
const replaceFirst = (doc, find, rep) => {
  const hit = JSON.parse(doc.searchAllText(find, true, true))[0];
  if (!hit) return { ok: false, count: 0 };
  const c = hit.cellContext;
  if (!c || c.path || c.cellPath) return JSON.parse(doc.replaceOne(find, rep, true));
  doc.deleteTextInCell(hit.sec, c.parentPara, c.ctrlIdx, c.cellIdx, c.cellPara, hit.charOffset, hit.length);
  if (rep) doc.insertTextInCell(hit.sec, c.parentPara, c.ctrlIdx, c.cellIdx, c.cellPara, hit.charOffset, rep);
  return { ok: true, count: 1 };
};
const findStyle = (doc, name) => {
  const list = P(doc.getStyleList());
  const s = list.find((x) => x.name === name || x.englishName === name || String(x.id) === String(name));
  if (!s) throw new Error(`스타일 "${name}" 없음. 목록: ${list.map((x) => x.name).join(', ')}`);
  return s;
};
// rsvg(pango)가 긴 font-family 목록에서 마침표·숫자를 잘못 그리는 문제 회피용 글꼴 단순화
const SANS = process.env.HWP_SANS || 'Noto Sans CJK KR';
const SERIF = process.env.HWP_SERIF || 'Noto Serif CJK KR';
const fixFonts = (svg) => svg.replace(/font-family="([^"]*)"/g, (_, fam) => {
  const t = fam.trim();
  const serif = /(^|,)\s*serif$/.test(t) || (/serif$/.test(t) && !/sans-serif$/.test(t));
  return `font-family="${serif ? SERIF : SANS}"`;
});
const renderSvgs = (doc, pages) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hwp-svg-'));
  return pages.map((p) => { const f = path.join(dir, `p${String(p + 1).padStart(4, '0')}.svg`); fs.writeFileSync(f, fixFonts(doc.renderPageSvg(p))); return f; });
};
// 범용 호출 인자 변환: 객체/배열 → JSON 문자열, {"$file":경로} → Uint8Array, {"$raw":값} → 그대로
const convArg = (a, method = '', idx = 0) => {
  if (a && typeof a === 'object' && !Array.isArray(a)) {
    if ('$file' in a) return new Uint8Array(fs.readFileSync(a.$file));
    if ('$raw' in a) return a.$raw;
    const kind = /ParaFormat/.test(method) || (method === 'updateStyleShapes' && idx === 2) ? 'para' : 'plain';
    return J(normProps(a, kind));
  }
  if (Array.isArray(a)) return J(a);
  return a;
};
const apiDocs = () => {
  const s = fs.readFileSync(path.join(rhwpDir, 'rhwp.d.ts'), 'utf8');
  const body = s.slice(s.indexOf('export class HwpDocument'), s.indexOf('export class HwpViewer'));
  const out = [];
  const re = /(?:\/\*\*((?:(?!\*\/)[\s\S])*?)\*\/\s*)?\n\s+((?:static )?([a-zA-Z_]\w*)\([^)]*\)[^;]*;)/g;
  let m; while ((m = re.exec(body))) out.push({ name: m[3], sig: m[2].trim(), doc: (m[1] || '').replace(/\s*\*\s?/g, ' ').trim() });
  return out;
};

// ── 검안 도우미: 회색(올해 강의 미언급) 구간 보호, 글자만 수정 ─────────
const GRAY_DEFAULT = '#a6a6a6,#808080,#bfbfbf,#999999,#7f7f7f,#b2b2b2,#aeaeae';
const grayOf = (doc, u, GRAY) => { const t = U.text(doc, u); const m = new Array(t.length).fill(false); const st = new Array(t.length).fill(false);
  for (const r of U.runs(doc, u)) { const c = runProps(doc, u, r); for (let i = r.startOffset; i < r.endOffset && i < t.length; i++) { m[i] = GRAY.has(c.textColor); st[i] = !!c.strikethrough; } } return [t, m, st]; };
const dumpUnits = (doc, GRAY) => { const lines = [];
  for (const u of units(doc)) { const [t, m, st] = grayOf(doc, u, GRAY); if (!t.trim()) continue; let o = '', g = false, k = false;
    for (let i = 0; i < t.length; i++) { if (m[i] !== g) { o += m[i] ? '⟦' : '⟧'; g = m[i]; } if (st[i] !== k) { o += '~~'; k = st[i]; } o += t[i]; }
    if (k) o += '~~'; if (g) o += '⟧'; lines.push(U.label(u) + '\t' + o.replace(/[\r\n]+/g, ' ')); }
  return lines; };
const fontStats = (doc) => { const stat = {}; for (const u of units(doc)) for (const r of U.runs(doc, u)) { const pr = runProps(doc, u, r);
  const key = `${pr.fontFamilies?.[0] ?? pr.fontFamily}/${pr.fontFamilies?.[1] ?? ''} ${pr.fontSize / 100}pt${pr.bold ? ' 굵게' : ''}${pr.italic ? ' 기울임' : ''}${pr.underline ? ' 밑줄' : ''}${pr.strikethrough ? ' 취소선' : ''} ${pr.textColor}`;
  stat[key] = (stat[key] || 0) + (r.endOffset - r.startOffset); } return stat; };
function applySpec(doc, spec, o) {
  const GRAY = o.GRAY, log = [], dry = o.dry; const all = [...units(doc)]; const byLabel = new Map(all.map((u) => [U.label(u), u]));
  const del = (u, off, n) => okOrThrow(u.path ? doc.deleteTextInCellByPath(u.sec, u.para, J(u.path), off, n) : doc.deleteText(u.sec, u.para, off, n), 'delete');
  const ins = (u, off, s) => okOrThrow(u.path ? doc.insertTextInCellByPath(u.sec, u.para, J(u.path), off, s) : doc.insertText(u.sec, u.para, off, s), 'insert');
  // 1) 치환: 회색 구간은 건너뜀. 새 글자는 일치 구간 첫 글자 뒤에 넣어 그 글자의 서식을 이어받게 한 뒤 옛 글자 삭제
  for (const [find0, rep0] of spec.replace || []) {
    const atEnd = find0.endsWith('\n'); const find = atEnd ? find0.slice(0, -1) : find0; const rep = atEnd ? rep0.replace(/\n$/, '') : rep0;
    let cnt = 0, skip = 0;
    for (const u of all) { let from = 0;
      for (let guard = 0; guard < 100; guard++) { const [t, m] = grayOf(doc, u, GRAY); const i = t.indexOf(find, from); if (i < 0) break;
        if (atEnd && t.slice(i + find.length).trim() !== '') { from = i + 1; continue; }
        if (m.slice(i, i + find.length).some(Boolean)) { skip++; from = i + 1; continue; }
        if (!dry) { ins(u, i + 1, rep); del(u, i, 1); del(u, i + rep.length, find.length - 1);
          if (U.text(doc, u).slice(i, i + rep.length) !== rep) throw new Error('치환 검증 실패 ' + U.label(u) + ' ' + find); }
        log.push(`${U.label(u)}\t치환\t${find} → ${rep}`); cnt++; from = i + (dry ? find.length : rep.length); } }
    console.log(`[${cnt}건${skip ? ', 회색 건너뜀 ' + skip : ''}] ${find} → ${rep}`);
  }
  // 2) 보충 삽입: 새 문구만 파일 관례 서식(기본: 초록 일반체)
  for (const [label, anchor, text] of spec.insertAfter || []) {
    const u = byLabel.get(label); if (!u) { console.log('!! 라벨 없음', label); continue; }
    const t = U.text(doc, u); const i = t.indexOf(anchor); if (i < 0) { console.log('!! 앵커 없음', label, anchor); continue; }
    const at = i + anchor.length;
    if (!dry) { ins(u, at, text); U.applyChar(doc, u, at, at + text.length, J({ textColor: o.noteColor, bold: false, italic: false, underline: false, strikethrough: false })); }
    log.push(`${label}\t보충\t${text}`); console.log(`[보충] ${label}`);
  }
  // 3) 기출 답 정정: 원래 답에 취소선 + 빨간 "26검)n번" (글꼴은 앞 글자와 같게)
  for (const [label, oldAns, mark] of spec.answers || []) {
    const u = byLabel.get(label); if (!u) { console.log('!! 라벨 없음', label); continue; }
    const t = U.text(doc, u); const i = t.lastIndexOf(oldAns); if (i < 0) { console.log('!! 답 없음', label); continue; }
    if (!dry) { const font = i > 0 ? U.charAt(doc, u, i - 1).fontFamily : undefined; const at = i + oldAns.length;
      ins(u, at, ' ' + mark); U.applyChar(doc, u, at + 1, at + 1 + mark.length, J({ textColor: o.markColor, strikethrough: false, ...(font ? { fontName: font } : {}) }));
      U.applyChar(doc, u, i, at, J({ strikethrough: true })); }
    log.push(`${label}\t답정정\t${oldAns} → ${mark}`); console.log(`[답] ${label}: ~~${oldAns}~~ ${mark}`);
  }
  // 4) 표시 붙이기(25ま 등): 앵커 바로 뒤에, 앵커 마지막 글자 서식(빨강 굵게)을 이어받아 넣는다. 앵커가 없으면 문단 끝.
  for (const [label, anchor, mark] of spec.marks || []) {
    const u = byLabel.get(label); if (!u) { console.log('!! 라벨 없음', label); continue; }
    const t = U.text(doc, u); let at = t.replace(/\s+$/, '').length;
    if (anchor) { const i = t.indexOf(anchor); if (i < 0) { console.log('!! 앵커 없음', label, anchor); continue; } at = i + anchor.length; }
    if (!dry) { const base = at > 0 ? U.charAt(doc, u, at - 1) : {}; ins(u, at, mark);
      U.applyChar(doc, u, at, at + mark.length, J({ textColor: o.yamaColor, bold: true, strikethrough: false, ...(base.fontSize ? { fontSize: base.fontSize } : {}) })); }
    log.push(`${label}\t표시\t${mark}`); console.log(`[표시] ${label} ${mark}`);
  }
  // 5) 색 바꾸기(교수님 말씀 → 파랑 등): [라벨, 시작 문구(null=문단 처음), 색]
  for (const [label, from, color] of spec.recolor || []) {
    const u = byLabel.get(label); if (!u) { console.log('!! 라벨 없음', label); continue; }
    const t = U.text(doc, u); const i = from ? t.indexOf(from) : 0; if (i < 0) { console.log('!! 시작 문구 없음', label, from); continue; }
    if (!dry) U.applyChar(doc, u, i, t.length, J({ textColor: color }));
    log.push(`${label}\t색\t${color}`); console.log(`[색] ${label} ${color}`);
  }
  // 4-1) 제목 통일: [라벨, 스타일 이름]. 스타일을 입히고 글자를 그 스타일의 글꼴·크기·굵기·검정으로 맞춘 뒤,
  //      야마·피마 표시(…ま)만 빨강 굵게(제목 크기)로 되돌린다.
  const MARK_RE = /(?:\d{2}(?:,\d{2})*)?(?:王|P|王P|p)?ま/g;
  for (const [label, stName] of spec.headings || []) {
    const u = byLabel.get(label); if (!u) { console.log('!! 라벨 없음', label); continue; }
    if (!dry) { const st = findStyle(doc, stName); okOrThrow(U.applyStyle(doc, u, st.id), 'applyStyle');
      const det = P(doc.getStyleDetail(st.id)) || {}; const c = det.charProps || {}; const sp = det.paraProps || {}; const t = U.text(doc, u);
      const pt = (v) => (typeof v === 'number' ? `${Math.round(v * 0.75 * 100) / 100}pt` : undefined);
      U.applyPara(doc, u, J(normProps({ alignment: sp.alignment, marginLeft: pt(sp.marginLeft), marginRight: pt(sp.marginRight), indent: pt(sp.indent), spacingBefore: pt(sp.spacingBefore), spacingAfter: pt(sp.spacingAfter), lineSpacing: sp.lineSpacingType === 'Percent' ? `${sp.lineSpacing}%` : pt(sp.lineSpacing) }, 'para')));
      if (t.length) { U.applyChar(doc, u, 0, t.length, J({ fontSize: c.fontSize, bold: !!c.bold, italic: false, textColor: '#000000', ...(c.fontFamily ? { fontName: c.fontFamily } : {}) }));
        for (const m of t.matchAll(MARK_RE)) U.applyChar(doc, u, m.index, m.index + m[0].length, J({ textColor: o.yamaColor, bold: true })); } }
    log.push(`${label}\t제목\t${stName}`); console.log(`[제목] ${label} → ${stName}`);
  }
  // 6) 새 줄(newParas)과 7) 블록 복제(cloneBlocks)는 문단 수를 바꾸므로 마지막에, 문서 뒤쪽 위치부터 한꺼번에 처리한다.
  //  newParas: [라벨, 종류 pf|note|body, 글] — 그 문단 바로 아래 새 문단. pf=파랑, note=보충 색(초록), body=검정. 크기·글꼴은 그 문단 첫 글자.
  //  cloneBlocks: [{from:"0:628", to:"0:631", after:"0:640", fill:{"0/c0.0":["39"], "0/c0.1":["지문",…], "1":"# 김진화 교수님", …}}]
  //    from~to(본문 문단, 끝 포함)를 서식째 복사해 after 문단 바로 아래에 붙인 뒤 fill로 글자를 채운다.
  //    fill 키: "k"=블록 k번째 본문 문단 글, "k/cC.I"=블록 k번째 문단의 컨트롤 C 셀 I(값은 줄 배열 — 셀 문단 수를 그만큼으로 맞춤).
  const colorOf = { pf: o.pfColor, note: o.noteColor, body: '#000000' };
  const key = (l) => l.split(/[:/.c]/).filter(Boolean).map(Number);
  const cmpK = (x, y) => { for (let k = 0; k < Math.max(x.length, y.length); k++) { const d = (x[k] ?? -1) - (y[k] ?? -1); if (d) return d; } return 0; };
  const setText = (u, text) => { const n = U.len(doc, u);
    if (n > 0) { ins(u, 1, text); del(u, 0, 1); const m = U.len(doc, u); if (m > text.length) del(u, text.length, m - text.length); }
    else if (text) ins(u, 0, text); };
  const setCell = (sec, para, ctrl, cell, lines) => {
    const base = { controlIndex: ctrl, cellIndex: cell };
    const cnt = () => doc.getCellParagraphCountByPath(sec, para, J([{ ...base, cellParaIndex: 0 }]));
    while (cnt() < lines.length) { const last = cnt() - 1; const pth = J([{ ...base, cellParaIndex: last }]);
      okOrThrow(doc.splitParagraphInCellByPath(sec, para, pth, doc.getCellParagraphLengthByPath(sec, para, pth)), 'splitCell'); }
    while (cnt() > Math.max(1, lines.length)) { const last = cnt() - 1; const lu = { sec, para, path: [{ ...base, cellParaIndex: last }] };
      if (U.len(doc, lu)) del(lu, 0, U.len(doc, lu)); okOrThrow(doc.mergeParagraphInCellByPath(sec, para, J(lu.path)), 'mergeCell'); }
    lines.forEach((t, k) => setText({ sec, para, path: [{ ...base, cellParaIndex: k }] }, t)); };
  const ops = [...(spec.newParas || []).map((x) => ({ kind: 'para', at: key(x[0]), x })), ...(spec.cloneBlocks || []).map((x) => ({ kind: 'clone', at: key(x.after), x }))]
    .sort((a, b) => cmpK(b.at, a.at));
  const shifts = []; // [구역, 본문 문단 위치, 늘어난 문단 수] — 아래쪽 템플릿 위치 보정용
  const shifted = (sec, p) => p + shifts.filter(([s2, q]) => s2 === sec && q < p).reduce((a, b) => a + b[2], 0);
  for (const op of ops) {
    if (op.kind === 'para') { const [label, kind, text] = op.x;
      const u = byLabel.get(label); if (!u) { console.log('!! 라벨 없음', label); continue; }
      if (!dry) { const t = U.text(doc, u); const end = t.length; const base = U.charAt(doc, u, 0) || {};
        const r = P(u.path ? doc.splitParagraphInCellByPath(u.sec, u.para, J(u.path), end) : doc.splitParagraph(u.sec, u.para, end));
        if (!r || r.ok === false) throw new Error('문단 나누기 실패 ' + label);
        const nu = u.path ? { ...u, path: u.path.map((s2, k) => (k === u.path.length - 1 ? { ...s2, cellParaIndex: r.cellParaIndex } : s2)) } : { ...u, para: r.paraIdx };
        if (!u.path) shifts.push([u.sec, u.para, 1]);
        ins(nu, 0, text); U.applyChar(doc, nu, 0, text.length, J({ textColor: colorOf[kind] || kind, bold: false, italic: false, underline: false, strikethrough: false, ...(base.fontSize ? { fontSize: base.fontSize } : {}), ...(base.fontFamily ? { fontName: base.fontFamily } : {}) })); }
      log.push(`${label}\t새줄(${kind})\t${text}`); console.log(`[새 줄 ${kind}] ${label}`);
    } else { const c = op.x; const a = byLabel.get(c.after), f = byLabel.get(c.from), e = byLabel.get(c.to || c.from);
      if (!a || !f || !e || a.path || f.path || e.path) { console.log('!! 복제 라벨 오류(본문 문단만 가능)', c.from, c.to, c.after); continue; }
      if (!dry) { const sec = a.sec; const before = doc.getParagraphCount(sec);
        okOrThrow(doc.copySelection(sec, shifted(sec, f.para), 0, shifted(sec, e.para) + 1, 0), 'copySelection');
        okOrThrow(doc.pasteInternal(sec, a.para + 1, 0), 'pasteInternal');
        const added = doc.getParagraphCount(sec) - before; shifts.push([sec, a.para, added]);
        for (const [k, v] of Object.entries(c.fill || {})) { const [bi, cs] = k.split('/'); const para = a.para + 1 + Number(bi);
          if (!cs) setText({ sec, para, path: null }, String(v));
          else { const [ctrl, cell] = cs.replace(/^c/, '').split('.').map(Number); setCell(sec, para, ctrl, cell, Array.isArray(v) ? v.map(String) : [String(v)]); } }
        console.log(`[복제] ${c.from}~${c.to || c.from} → ${c.after} 아래 (${added}문단)`); }
      log.push(`${c.after}\t복제\t${c.from}~${c.to || c.from}`);
    }
  }
  return log;
}

// ── 명령 실행 ──────────────────────────────────────────────
try {
  const withEdit = (inp, out, fn) => {
    const doc = open(inp);
    doc.beginBatch();
    fn(doc);
    doc.endBatch();
    save(doc, out);
    return doc;
  };
  if (cmd === 'info') {
    console.log(open(args[0]).getDocumentInfo());
  } else if (cmd === 'text') {
    const pages = opt('--pages'); const doc = open(args[0]);
    for (const p of pageList(doc, pages)) { let t = P(doc.getPageText(p)); console.log(`\n===== ${p + 1}쪽 =====\n` + String(t).replace(/\r\n/g, '\n')); }
  } else if (cmd === 'search') {
    const doc = open(args[0]);
    const hits = JSON.parse(doc.searchAllText(args[1], false, true));
    console.log(`"${args[1]}" ${hits.length}건`); console.log(J(hits.slice(0, 50)));
  } else if (cmd === 'fonts') {
    const doc = open(args[0]); const stat = {}; const src = fontSources(doc);
    const nm = (n) => { const ss = [...(src.get(n) || [])].filter((x) => x !== n); return ss.length ? `${n}(저장명 ${ss.join(',')})` : n; };
    for (const u of units(doc)) for (const r of U.runs(doc, u)) {
      const pr = runProps(doc, u, r); const n = r.endOffset - r.startOffset;
      const key = `${nm(pr.fontFamilies?.[0] ?? pr.fontFamily)} / ${nm(pr.fontFamilies?.[1] ?? '')} ${pr.fontSize / 100}pt${pr.bold ? ' 굵게' : ''}${pr.italic ? ' 기울임' : ''}${pr.textColor !== '#000000' ? ' ' + pr.textColor : ''}`;
      stat[key] = (stat[key] || 0) + n;
    }
    console.log('글자 수\t한글 글꼴 / 영문 글꼴 크기 서식');
    for (const [k, v] of Object.entries(stat).sort((a, b) => b[1] - a[1])) console.log(`${v}\t${k}`);
  } else if (cmd === 'styles') {
    const doc = open(args[0]);
    for (const s of P(doc.getStyleList())) {
      const d = P(doc.getStyleDetail(s.id)); const c = d.charProps || {}, p = d.paraProps || {};
      console.log(`${s.id}\t${s.name}\t${c.fontFamily} ${c.fontSize / 100}pt${c.bold ? ' 굵게' : ''}\t정렬 ${p.alignment} 줄간격 ${p.lineSpacingType === 'Percent' ? p.lineSpacing + '%' : px2pt(p.lineSpacing) + 'pt'} 왼쪽여백 ${px2pt(p.marginLeft)}pt 들여쓰기 ${px2pt(p.indent)}pt`);
    }
  } else if (cmd === 'inspect') {
    const limit = Number(opt('--limit') || 200); const sel = readSel(); const doc = open(args[0]); let n = 0;
    for (const { u, ranges } of select(doc, sel)) {
      if (n++ >= limit) { console.log(`… (--limit ${limit})`); break; }
      const text = U.text(doc, u); const pp = U.paraProps(doc, u);
      const runs = U.runs(doc, u).map((r) => { const c = runProps(doc, u, r); return `[${r.startOffset}-${r.endOffset} ${c.fontFamily} ${c.fontSize / 100}pt${c.bold ? ' B' : ''}${c.italic ? ' I' : ''}${c.underline ? ' U' : ''}${c.textColor !== '#000000' ? ' ' + c.textColor : ''}]`; });
      console.log(`${U.label(u)}\t스타일=${U.styleName(doc, u)}\t정렬=${pp.alignment} 줄간격=${pp.lineSpacingType === 'Percent' ? pp.lineSpacing + '%' : px2pt(pp.lineSpacing) + 'pt'} 왼쪽여백=${px2pt(pp.marginLeft)}pt 오른쪽=${px2pt(pp.marginRight)}pt 들여쓰기=${px2pt(pp.indent)}pt 위=${px2pt(pp.spacingBefore)}pt 아래=${px2pt(pp.spacingAfter)}pt\n  "${text.slice(0, 80).replace(/\s+/g, ' ')}"\n  ${runs.join(' ')}${sel.find || sel.regex || sel.where ? '\n  일치 범위 ' + J(ranges) : ''}`);
    }
  } else if (cmd === 'props') {
    const find = opt('--find'); const doc = open(args[0]);
    const hit = select(doc, { find })[0];
    if (!hit) throw new Error(`"${find}" 없음`);
    console.log(J({ at: U.label(hit.u), offset: hit.ranges[0][0], style: U.styleName(doc, hit.u), char: U.charAt(doc, hit.u, hit.ranges[0][0]), para: U.paraProps(doc, hit.u) }, null, 1));
  } else if (cmd === 'edit') {
    const once = flag('--once'); const json = opt('--json'); const reps = optAll('--replace');
    const [inp, out] = args;
    const edits = reps.map((r) => { const [find, replace] = r.split('=>'); return { find, replace: replace ?? '', all: !once }; });
    if (json) edits.push(...JSON.parse(fs.readFileSync(json, 'utf8')));
    if (!edits.length) throw new Error('--replace 또는 --json 으로 편집 내용을 주세요');
    const doc = open(inp);
    for (const e of edits) {
      const r = e.all === false ? replaceFirst(doc, e.find, e.replace) : JSON.parse(doc.replaceAll(e.find, e.replace, true));
      console.log(`"${e.find}" → "${e.replace}": ${r.count ?? (r.ok ? 1 : 0)}건`, r.ok === false ? J(r) : '');
    }
    save(doc, out);
  } else if (cmd === 'format') {
    const props = readJsonArg(opt('--props')); const sel = readSel(); const [inp, out] = args;
    if (!props) throw new Error('--props 필요');
    withEdit(inp, out, (doc) => {
      let n = 0, c = 0;
      for (const { u, ranges } of select(doc, sel)) { n++; for (const [a, b] of mergeRanges(ranges)) { if (safe(u, () => applyCharProps(doc, u, a, b, props))) c++; } }
      console.log(`글자 서식 적용: 문단 ${n}개, 구간 ${c}개`); reportSkipped();
    });
  } else if (cmd === 'para') {
    const props = readJsonArg(opt('--props')); const sel = readSel(); const [inp, out] = args;
    if (!props) throw new Error('--props 필요');
    withEdit(inp, out, (doc) => {
      const hits = select(doc, sel); const json = J(normProps(props, 'para'));
      let c = 0; for (const { u } of hits) if (safe(u, () => U.applyPara(doc, u, json))) c++;
      console.log(`문단 서식 적용: 문단 ${c}개`); reportSkipped();
    });
  } else if (cmd === 'font') {
    const from = opt('--from'); const to = opt('--to'); const lang = opt('--lang') || 'all'; const [inp, out] = args;
    if (!to) throw new Error('--to 필요');
    const { doc, count } = renameFontsHwpx(open(inp), from, to, lang);
    console.log(`글꼴 표 변경: ${from || '(모든 글꼴)'} → ${to} [${lang}] 항목 ${count}개`);
    if (!count) console.error('⚠ 일치하는 글꼴이 없습니다. fonts 명령으로 글꼴 이름을 확인하세요.');
    save(doc, out);
  } else if (cmd === 'style') {
    const name = opt('--name') ?? opt('--id'); const ch = readJsonArg(opt('--char')); const pa = readJsonArg(opt('--para')); const rename = opt('--rename'); const [inp, out] = args;
    withEdit(inp, out, (doc) => {
      const s = findStyle(doc, name);
      if (ch || pa) {
        let c = ch ? normProps(ch) : {};
        if (c.fonts) { const fam = (P(doc.getStyleDetail(s.id)).charProps?.fontFamilies || []).slice(); for (const [l, n] of Object.entries(c.fonts)) { if (l === 'all') fam.fill(n); else fam[LANGS[l]] = n; } c = { ...c, fonts: undefined, fontIds: fam.map((n, i) => doc.findOrCreateFontIdForLang(i, n)) }; delete c.fonts; }
        if (!doc.updateStyleShapes(s.id, J(c), J(pa ? normProps(pa, 'para') : {}))) throw new Error('updateStyleShapes 실패');
      }
      if (rename) doc.updateStyle(s.id, J({ name: rename }));
      console.log(`스타일 ${s.id} "${s.name}" 수정`);
    });
  } else if (cmd === 'apply-style') {
    const st = opt('--style'); const sel = readSel(); const [inp, out] = args;
    withEdit(inp, out, (doc) => {
      const s = findStyle(doc, st); const hits = select(doc, sel);
      let c = 0; for (const { u } of hits) if (safe(u, () => U.applyStyle(doc, u, s.id))) c++;
      console.log(`스타일 "${s.name}" 적용: 문단 ${c}개`); reportSkipped();
    });
  } else if (cmd === 'page') {
    const props = readJsonArg(opt('--props')); const sec = opt('--section'); const [inp, out] = args;
    withEdit(inp, out, (doc) => {
      const secs = sec != null ? [Number(sec)] : [...Array(doc.getSectionCount()).keys()];
      for (const s of secs) { const cur = P(doc.getPageDef(s)); okOrThrow(doc.setPageDef(s, J({ ...cur, ...normProps(props) })), 'setPageDef'); console.log(`구역 ${s}:`, doc.getPageDef(s)); }
    });
  } else if (cmd === 'api') {
    const kw = (args[0] || '').toLowerCase(); const list = apiDocs().filter((x) => !kw || (x.name + x.doc).toLowerCase().includes(kw));
    for (const x of list) console.log(`${x.sig}${x.doc ? '\n    ' + x.doc.slice(0, 400) : ''}`);
    console.log(`\n${list.length}개 메서드`);
  } else if (cmd === 'call') {
    const full = flag('--full'); const ops = []; for (const o of optAll('--op')) ops.push(JSON.parse(o));
    const f = opt('--ops'); if (f) ops.push(...JSON.parse(fs.readFileSync(f, 'utf8')));
    const [inp, out] = args; const doc = inp ? open(inp) : HwpDocument.createEmpty();
    for (const o of ops) {
      if (typeof doc[o.method] !== 'function') throw new Error(`메서드 없음: ${o.method} (node hwp_tool.mjs api ${o.method} 로 확인)`);
      const r = doc[o.method](...(o.args || []).map((a, i) => convArg(a, o.method, i)));
      const show = r instanceof Uint8Array ? `<${r.length} bytes>` : r;
      console.log(`${o.method} →`, !full && typeof show === 'string' && show.length > 2000 ? show.slice(0, 2000) + '… (--full 로 전체 출력)' : show);
      if (o.expectOk) okOrThrow(r, o.method);
    }
    if (out) save(doc, out);
  } else if (cmd === 'dump') {
    const gray = new Set((opt('--gray') || GRAY_DEFAULT).split(',')); const [inp, out] = args;
    const lines = dumpUnits(open(inp), gray); if (out) fs.writeFileSync(out, lines.join('\n')); else console.log(lines.join('\n'));
    if (out) console.log(`${lines.length}개 문단 → ${out}  (⟦회색⟧, ~~취소선~~ 표시)`);
  } else if (cmd === 'apply') {
    const spec = readJsonArg(opt('--spec')); const dry = flag('--dry');
    const o = { dry, GRAY: new Set((opt('--gray') || GRAY_DEFAULT).split(',')), noteColor: opt('--note-color') || '#008000', markColor: opt('--mark-color') || '#ff0000', pfColor: opt('--pf-color') || '#0000ff', yamaColor: opt('--yama-color') || '#ff0000' };
    const [inp, out] = args; const doc = open(inp); doc.beginBatch(); const log = applySpec(doc, spec, o); doc.endBatch();
    if (!dry) { save(doc, out); fs.writeFileSync(out.replace(/\.hwpx?$/i, '') + '.수정목록.tsv', log.join('\n')); }
  } else if (cmd === 'compare') {
    const [a, b] = args; const da = open(a), db = open(b);
    const sa = fontStats(da), sb = fontStats(db);
    const added = Object.keys(sb).filter((k) => !(k in sa)), removed = Object.keys(sa).filter((k) => !(k in sb));
    console.log(`서식 조합 ${Object.keys(sa).length} → ${Object.keys(sb).length}`); for (const k of added) console.log('  + 새 조합', sb[k], k); for (const k of removed) console.log('  - 사라진 조합', sa[k], k);
    const gray = new Set(GRAY_DEFAULT.split(','));
    const la = new Map(dumpUnits(da, gray).map((l) => l.split('\t'))), lb = new Map(dumpUnits(db, gray).map((l) => l.split('\t')));
    const same = [...la.keys()].join() === [...lb.keys()].join(); let n = 0;
    for (const [k, v] of la) if (lb.get(k) !== v) { n++; if (n <= 300) console.log(`${k}\n  - ${v.slice(0, 160)}\n  + ${(lb.get(k) || '').slice(0, 160)}`); }
    console.log(`문단 구조 ${same ? '동일' : '다름!'} · 글자가 바뀐 문단 ${n}개 · 쪽수 ${da.pageCount()} → ${db.pageCount()}`);
  } else if (cmd === 'convert') {
    save(open(args[0]), args[1]);
  } else if (cmd === 'pdf') {
    const pages = opt('--pages'); const [inp, out] = args; const doc = open(inp);
    const svgs = renderSvgs(doc, pageList(doc, pages));
    execFileSync('rsvg-convert', ['-f', 'pdf', '-o', out, ...svgs]);
    console.log(`PDF: ${out} (${svgs.length}쪽)`);
  } else if (cmd === 'preview') {
    const pages = opt('--pages'); const zoom = opt('--zoom') || '1'; const [inp, dir] = args; const doc = open(inp);
    fs.mkdirSync(dir, { recursive: true });
    for (const f of renderSvgs(doc, pageList(doc, pages || '1'))) {
      const png = path.join(dir, path.basename(f, '.svg') + '.png');
      execFileSync('rsvg-convert', ['-f', 'png', '-z', zoom, '-b', 'white', '-o', png, f]); console.log(png);
    }
  } else {
    console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 21).join('\n'));
    process.exit(1);
  }
} catch (e) { console.error('오류:', e.message || e); process.exit(1); }
