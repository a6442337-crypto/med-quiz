// 요약표 HTML 조각 → 받기용 PDF(A4 가로, 한 장에 맞춤)·JPEG
// node tools/summary_render.js <slug> <name>   (data/<slug>/summary/<name>.html → <slug>/summary/<name>.pdf·.jpg)
// 여러 개: node tools/summary_render.js <slug> name1 name2 …
const {chromium} = require('playwright');
const fs = require('fs'), path = require('path');
const {execFileSync} = require('child_process');
const R = path.resolve(__dirname, '..');
const css = fs.readFileSync(path.join(R, 'src/summary.js'), 'utf8')
  .split('\n').filter(l => l.startsWith(':is(#smv,#zv)')).map(l => l.replace(/:is\(#smv,#zv\) /g, '')).join('\n');
// 글자 사이 가운뎃점 뒤에 <wbr> (tools/build.py wrap_dots와 같은 규칙, 태그 안은 그대로)
const wrapDots = f => f.split(/(<[^>]*>)/).map(p => p.startsWith('<') ? p : p.replace(/(?<=\S)·(?=\S)/g, '·<wbr>')).join('');
(async () => {
  const [slug, ...names] = process.argv.slice(2);
  const sm = JSON.parse(fs.readFileSync(path.join(R, 'data', slug, 'summary.json'), 'utf8'));
  const items = [...(sm.profs || []).flatMap(p => p.items.map(i => ({...i, prof: p.prof}))), ...(sm.total || [])];
  const b = await chromium.launch();
  const pg = await b.newPage({deviceScaleFactor: 3});
  for (const n of names) {
    const it = items.find(i => i.html === `summary/${n}.html`) || {title: n, src: ''};
    const frag = wrapDots(fs.readFileSync(path.join(R, 'data', slug, 'summary', n + '.html'), 'utf8'));
    const html = `<!doctype html><html><head><meta charset="utf-8"><base href="file://${path.join(R, slug)}/"><style>
:root{--mute:#667085;--ink:#1d2433;--line:#d8dce4}
body{margin:0;font-family:'Noto Sans KR','Noto Sans CJK KR','Malgun Gothic',sans-serif;color:#1d2433;background:#fff}
.wrap{padding:14px 16px;width:1240px}
h1{font-size:19px;margin:0 0 3px;color:#2f4a6d}.s{font-size:12px;color:#667085;margin:0 0 8px}
.sheet .note{background:#f4f6fa;border:1px solid #d8dce4;border-radius:6px;margin-bottom:8px}
.sheet figure img{display:block;width:100%;height:auto;border:1px solid #d8dce4;border-radius:4px}
.sheet figcaption{font-size:11px;color:#667085}
${css}
.sheet th{position:static}
</style></head><body><div class="wrap"><h1>${it.prof ? it.prof + ' 교수님 · ' : ''}${it.title}</h1><div class="s">${it.src || ''}</div><div class="sheet">${frag}</div></div></body></html>`;
    const tmp = path.join('/tmp', `sm-${slug}-${n}.html`);
    fs.writeFileSync(tmp, html);
    await pg.setViewportSize({width: 1272, height: 900});
    await pg.goto('file://' + tmp, {waitUntil: 'load'});
    // loading="lazy" 그림은 화면 밖이면 안 불러오므로 모두 즉시 불러오고 다 뜰 때까지 기다린다
    await pg.evaluate(() => Promise.all([...document.images].map(i => { i.loading = 'eager'; return i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; }); })));
    await pg.waitForTimeout(150);
    const h = await pg.evaluate(() => document.querySelector('.wrap').getBoundingClientRect().height);
    const outd = path.join(R, slug, 'summary'); fs.mkdirSync(outd, {recursive: true});
    // JPEG: 크롬은 아주 긴 화면을 한 번에 찍으면 아래가 비므로(타일 한도) 높이 SEG씩 나눠 찍고 Pillow로 잇는다
    const H = Math.ceil(h) + 4, SEG = 1500, parts = [];
    for (let y = 0; y < H; y += SEG) {
      const f = path.join('/tmp', `sm-${slug}-${n}-${parts.length}.png`);
      await pg.screenshot({path: f, type: 'png', fullPage: true, clip: {x: 0, y, width: 1272, height: Math.min(SEG, H - y)}});
      parts.push(f);
    }
    execFileSync('python3', ['-c', `import sys
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
ims = [Image.open(f).convert('RGB') for f in sys.argv[2:]]
out = Image.new('RGB', (ims[0].width, sum(i.height for i in ims)), 'white')
y = 0
for i in ims:
    out.paste(i, (0, y)); y += i.height
out.save(sys.argv[1], 'JPEG', quality=82)`, path.join(outd, n + '.jpg'), ...parts]);
    parts.forEach(f => fs.unlinkSync(f));
    // PDF: A4 가로(297×210mm = 1123×794px), 폭에 맞춰 줄이고 길면 여러 장
    const scale = Math.min(1, 1123 / 1272);
    await pg.pdf({path: path.join(outd, n + '.pdf'), width: '297mm', height: '210mm', scale, printBackground: true, margin: {top: '0', bottom: '0', left: '0', right: '0'}});
    console.log('렌더', slug, n, Math.round(h) + 'px');
  }
  await b.close();
})();
