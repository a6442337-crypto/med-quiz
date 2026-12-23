// 「홍렌AI」 (학습부 Q&A) 패널·페이지 — 버튼을 누를 때만 불러온다(build.py가 assets/ask.js로 복사)
// D.ask = {worker, n}. worker가 비었거나 실패하면 같은 사이트의 <slug>/ask/ 색인으로 구절만 찾아 보여 준다.
// open(D, {q, sel, ctx, lecs}) — 드래그 선택 질문 등에서 문맥을 넘겨 열 수 있게 열어 둔다.
import { search } from './ask-core.js?v=759c4de9';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// 간단한 마크다운(굵게·기울임·코드·제목·목록·표·인용) — 먼저 이스케이프한 뒤 바꾸므로 HTML이 들어가지 않는다
// 모델이 가끔 LaTeX 수식($\frac{a}{a+c}$)을 섞어 쓴다. 패널에는 수식 엔진이 없으므로 읽을 수 있는 글자로 바꾼다
export function texs(t) {
  const one = e => {
    let x = e, p;
    do { p = x; x = x.replace(/\\(?:text|mathrm|mathbf|textbf|operatorname)\{([^{}]*)\}/g, '$1').replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, (_, a, b) => `${/^\w+$/.test(a) ? a : '(' + a + ')'}/${/^\w+$/.test(b) ? b : '(' + b + ')'}`); } while (x !== p);
    return x.replace(/\\left|\\right/g, '').replace(/\\mid/g, '∣').replace(/\\times/g, '×').replace(/\\cdot/g, '·').replace(/\\(?:le|leq)\b/g, '≤').replace(/\\(?:ge|geq)\b/g, '≥').replace(/\\(?:ne|neq)\b/g, '≠').replace(/\\approx/g, '≈').replace(/\\(?:to|rightarrow)\b/g, '→')
      .replace(/\\%/g, '%').replace(/\\[,;! ]/g, ' ').replace(/\^\{([^{}]*)\}/g, '^$1').replace(/_\{([^{}]*)\}/g, '_$1').replace(/[{}]/g, '').replace(/\\([A-Za-z]+)/g, '$1').replace(/\s+/g, ' ').trim();
  };
  return t.replace(/\$\$([^$]+)\$\$/g, (_, e) => one(e)).replace(/\$([^$\n]*?\\[^$\n]*?)\$/g, (_, e) => one(e))
    .replace(/\$([A-Za-z0-9][A-Za-z0-9+\-*/^_().=, ]{0,40}?)\$/g, (_, e) => one(e));
}
function inline(t) {
  return t.replace(/&lt;br\s*\/?&gt;/gi, '<br>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/\[(\d{1,2})\]/g, '<sup data-i="$1">[$1]</sup>');
}
// 모델마다 인용 표기가 달라서([1], 【1†L3】, [1†④], [1, 3], [2-4]) 모두 [n]으로 맞춘다
export function cites(t) {
  const list = s => s.split(/\s*[,，、]\s*/).flatMap(p => { const m = p.match(/^(\d{1,2})\s*[-–~]\s*(\d{1,2})$/); if (!m) return [p]; const o = []; for (let i = +m[1]; i <= +m[2] && o.length < 8; i++) o.push(i); return o; })
    .map(n => `[${n}]`).join('');
  return t.replace(/【\s*(\d{1,2})(?:\s*†[^】]*)?\s*】/g, '[$1]').replace(/\[(\d{1,2})\s*†[^\]]*\]/g, '[$1]')
    .replace(/[\[【]\s*(\d{1,2}(?:\s*(?:[,，、]|[-–~])\s*\d{1,2})+)\s*[\]】]/g, (_, s) => list(s))
    .replace(/【\s*(\d{1,2})\s*】/g, '[$1]');
}
export function md(src) {
  const L = esc(texs(cites(src))).split('\n'), out = [];
  let list = null, tbl = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } if (tbl) { out.push('</table>'); tbl = null; } };
  for (const raw of L) {
    const l = raw.trimEnd();
    let m;
    if (/^\s*\|.*\|\s*$/.test(l)) {
      if (/^\s*\|[\s:|-]+\|\s*$/.test(l)) continue;
      const cells = l.trim().slice(1, -1).split('|').map(c => inline(c.trim()));
      if (!tbl) { close(); out.push('<table>'); tbl = 1; out.push('<tr>' + cells.map(c => `<th>${c}</th>`).join('') + '</tr>'); }
      else out.push('<tr>' + cells.map(c => `<td>${c}</td>`).join('') + '</tr>');
      continue;
    }
    if ((m = l.match(/^(\s*)[-*•]\s+(.*)$/)) || (m = l.match(/^(\s*)\d+[.)]\s+(.*)$/))) {
      const t = /^\s*\d/.test(l) ? 'ol' : 'ul';
      if (tbl) close();
      if (list !== t) { if (list) out.push(`</${list}>`); out.push(`<${t}>`); list = t; }
      out.push(`<li${m[1].length >= 2 ? ' class="sub"' : ''}>${inline(m[2])}</li>`);
      continue;
    }
    close();
    if (!l.trim() || /^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) continue; // 빈 줄·구분선(---)
    if ((m = l.match(/^#{1,4}\s+(.*)$/))) out.push(`<h4>${inline(m[1])}</h4>`);
    else if ((m = l.match(/^&gt;\s?(.*)$/))) out.push(`<blockquote>${inline(m[1])}</blockquote>`);
    else out.push(`<p>${inline(l)}</p>`);
  }
  close();
  return out.join('');
}

const cache = new Map();
const get = p => { if (!cache.has(p)) cache.set(p, fetch('ask/' + p).then(r => { if (!r.ok) throw new Error('색인 ' + r.status); return r.json(); })); return cache.get(p); };
const KEY = s => 'ask-hist-' + s;
// 대화 기록은 sessionStorage: 새로고침·탭 이동은 유지, 창(탭)을 닫으면 지워진다
const hist = s => { try { return JSON.parse(sessionStorage.getItem(KEY(s)) || '[]'); } catch { return []; } };
const save = (s, h) => { try { sessionStorage.setItem(KEY(s), JSON.stringify(h.slice(-10))); } catch { } };
try { for (const k of Object.keys(localStorage)) if (k.startsWith('ask-hist-')) localStorage.removeItem(k); } catch { }  // 예전(영구 저장) 기록 정리

const CSS = `
#askp{position:fixed;z-index:60;right:16px;bottom:16px;width:min(380px,calc(100vw - 32px));max-height:min(78vh,720px);display:flex;flex-direction:column;background:var(--cFFFFFF,#fff);border:1px solid var(--line2,#E1E4EA);border-radius:14px;box-shadow:0 12px 40px rgba(20,30,60,.18)}
#askp[hidden]{display:none}
#askp.big{left:50%;top:50%;right:auto;bottom:auto;transform:translate(-50%,-50%);width:min(900px,calc(100vw - 32px));height:min(85vh,900px);max-height:none;z-index:62;border-radius:16px}
#askbd{position:fixed;inset:0;z-index:61;background:rgba(23,23,25,.35)}#askbd[hidden]{display:none}
@media(max-width:600px){#askp.big{width:100vw;height:92vh;top:auto;bottom:0;left:0;transform:none;border-radius:14px 14px 0 0}}
@media(max-width:600px){#askp{left:0;right:0;bottom:0;width:auto;max-height:86vh;border-radius:14px 14px 0 0}}
.hrai{--hrf:calc(15px*var(--hrz,1))}
.hrai header{display:flex;align-items:center;gap:8px;padding:10px 12px 10px 14px;border-bottom:1px solid var(--line,#E6E8EE);font-weight:700}
.hrai header .ttl{display:flex;flex-direction:column;line-height:1.3;min-width:0}.hrai header small{font-weight:500;font-size:12px;color:var(--mute,#5A5D66);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hrai header .tools{display:flex;align-items:center;gap:6px;margin-left:auto;flex-shrink:0}
.hrai .hb{height:32px;min-width:34px;padding:0 10px;border:1px solid var(--line2,#E1E4EA);border-radius:8px;background:var(--cFFFFFF,#fff);color:var(--sub,#3D4150);font:inherit;font-size:13px;font-weight:600;line-height:1;cursor:pointer;white-space:nowrap}.hrai .hb:hover:not(:disabled){background:var(--soft,#F7F8FA)}.hrai .hb:disabled{opacity:.4;cursor:default}
.hrai .zg{display:inline-flex}.hrai .zg .hb{padding:0 8px}.hrai .zg .hb:first-child{border-radius:8px 0 0 8px}.hrai .zg .hb:last-child{border-radius:0 8px 8px 0;margin-left:-1px}.hrai .zg .hb b{font-size:15px}.hrai .zg .hb:first-child b{font-size:12px}
.hrai header .full[aria-pressed=true]{background:var(--pri-bg,#EEF3FF);border-color:var(--pri-line,#BFD0F7);color:var(--pri-ink,#1748B8)}
.hrai header .askx{min-width:36px;min-height:36px;border:0;background:none;font-size:20px;line-height:1;padding:2px 6px}
.hrai .log{font-size:var(--hrf);overflow:auto;padding:12px 14px;flex:1;display:flex;flex-direction:column;gap:12px}
.hrai .me{align-self:flex-end;background:var(--pri-bg,#EEF3FF);border-radius:12px;padding:8px 12px;max-width:90%;white-space:pre-wrap}
.hrai .me q{display:block;font-size:.867em;color:var(--sub,#3D4150);border-left:3px solid var(--pri-line,#BFD0F7);padding-left:8px;margin-bottom:4px;quotes:none}
.hrai .ai{line-height:1.7}.hrai .ai p{margin:0 0 8px}.hrai .ai h4{margin:10px 0 4px;font-size:1em}.hrai .ai ul,.hrai .ai ol{margin:0 0 8px;padding-left:20px}.hrai .ai li.sub{margin-left:16px;list-style:circle}.hrai .ai table{border-collapse:collapse;margin:4px 0 10px;font-size:.9em;display:block;overflow-x:auto}.hrai .ai th,.hrai .ai td{border:1px solid var(--line2,#E1E4EA);padding:4px 8px;text-align:left;vertical-align:top}.hrai .ai th{background:var(--soft,#F7F8FA)}.hrai .ai code{background:var(--soft,#F7F8FA);border-radius:4px;padding:0 4px}.hrai .ai blockquote{margin:0 0 8px;padding-left:10px;border-left:3px solid var(--line2,#E1E4EA);color:var(--sub,#3D4150)}.hrai .ai sup{color:var(--pri,#1E5EEB);font-weight:700;cursor:pointer}
.hrai .note{font-size:.867em;color:var(--warn,#8A5300);background:var(--warnbg,#FFF1E0);border-radius:8px;padding:6px 10px}
.hrai .note .why{margin-top:6px;border-color:var(--warnline,#F2D3A8);background:transparent;font-size:.95em}.hrai .note .why summary{color:inherit}.hrai .note .why div{padding:4px 0;border-top:1px dashed var(--warnline,#F2D3A8);word-break:break-all}.hrai .note .why div:first-of-type{border-top:0}
.hrai details{font-size:.9em;border:1px solid var(--line,#E6E8EE);border-radius:10px;padding:6px 10px}.hrai summary{cursor:pointer;color:var(--sub,#3D4150);font-weight:600}
.hrai .askp{border-top:1px dashed var(--line2,#E1E4EA);padding:8px 0}.hrai .askp:first-of-type{border-top:0}.hrai .askp b{color:var(--pri-ink,#1748B8)}.hrai .askp.hl{background:var(--cFFFBE6,#FFFBE6)}
.hrai form{display:flex;gap:8px;padding:10px 12px;border-top:1px solid var(--line,#E6E8EE)}
.hrai textarea{flex:1;resize:none;font:inherit;font-size:var(--hrf);border:1px solid var(--line2,#E1E4EA);border-radius:10px;padding:8px 10px;min-height:42px;max-height:120px}
.hrai form button{border:0;border-radius:10px;background:var(--pri,#1E5EEB);color:#fff;font-weight:700;padding:0 16px}
.hrai .qlb{display:block;font-size:.8em;color:var(--mute,#5A5D66)}
.hrai .ctxbar{padding:8px 12px 0;font-size:calc(13px*var(--hrz,1));position:relative}.hrai .ctxbar[hidden]{display:none}.hrai .ctxbar .lb{font-size:.923em;color:var(--mute,#5A5D66)}
.hrai .ctxbar q{display:block;border-left:3px solid var(--pri,#1E5EEB);background:var(--pri-bg,#EEF3FF);padding:4px 30px 4px 8px;margin-top:4px;quotes:none;border-radius:0 6px 6px 0}
.hrai .ctxbar .selx{position:absolute;right:14px;top:30px;border:0;background:none;font-size:16px;min-width:28px;min-height:28px}
.hrai .quick{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}.hrai .quick button{border:1px solid var(--pri-line,#BFD0F7);background:var(--cFFFFFF,#fff);color:var(--pri-ink,#1748B8);border-radius:999px;padding:4px 10px;font-size:1em;font-weight:600}
.hrai .dots::after{content:'…';animation:askd 1s steps(3) infinite}@keyframes askd{0%{content:'.'}50%{content:'..'}100%{content:'...'}}.hrai header b{font-size:16px}
.hrai .log{position:relative;overscroll-behavior:contain;min-height:0}.hrai .hello{color:var(--mute,#5A5D66);font-size:.933em;background:var(--soft,#F7F8FA);border-radius:10px;padding:10px 12px}
.hrpage{display:flex;flex-direction:column;height:calc(100dvh - 200px);min-height:420px;max-width:860px;margin:16px auto 24px;border:1px solid var(--line2,#E1E4EA);border-radius:14px;background:var(--cFFFFFF,#fff)}
.hrpage header{flex-wrap:wrap}.hrpage header .tip{flex-basis:100%;order:3;font-size:12.5px;font-weight:400;color:var(--mute,#5A5D66)}
.hrpage .log{padding:16px 20px}.hrpage .me{max-width:75%}
@media(max-width:600px){.hrpage{height:calc(100dvh - 190px);margin:8px 0 0;border-radius:12px}.hrpage .log{padding:12px}}
`;

function passages(hits, open) {
  if (!hits.length) return '';
  return `<details class="askd"${open ? ' open' : ''}><summary>학습부 구절 ${hits.length}개</summary>` + hits.map((h, i) =>
    `<div class="askp" data-i="${i + 1}"><b>[${i + 1}] 강의 ${String(h.lec).padStart(2, '0')} ${esc(h.title || '')}</b> · ${esc(h.prof || '')} · ${esc(h.ver || '')}` +
    (h.h ? `<div><i>${esc(h.h)}</i></div>` : '') + `<div>${esc(h.text)}</div></div>`).join('') + '</details>';
}

// 안내문 뒤 ' [원인: …]'(제공사별 오류, ' · '로 구분)는 길어서 접어 둔다 — 예전에 저장된 기록도 같은 방식으로 보인다
function note(t) {
  const i = t.indexOf(' [원인: ');
  if (i < 0) return `<div class="note">${esc(t)}</div>`;
  const j = t.lastIndexOf(']'), why = t.slice(i + 6, j > i ? j : t.length).trim().split(' · ').filter(Boolean), rest = j > i ? t.slice(j + 1) : '';
  return `<div class="note">${esc(t.slice(0, i) + rest)}<details class="why"><summary>원인 ${why.length}개</summary>${why.map(w => `<div>${esc(w)}</div>`).join('')}</details></div>`;
}

function render(el, D, x) {
  const me = `<div class="me">${x.label ? `<small class="qlb">${esc(x.label)}</small>` : ''}${x.sel ? `<q>${esc(x.sel)}</q>` : ''}${esc(x.q)}</div>`;
  let a = '';
  if (x.pending) a = '<div class="ai dots">학습부를 찾아보는 중</div>';
  else {
    if (x.answer) a += `<div class="ai">${md(x.answer)}</div>`;
    if (x.note) a += note(x.note);
    a += passages(x.hits || [], false);
  }
  el.innerHTML = me + a;
  el.querySelectorAll('sup[data-i]').forEach(s => s.onclick = () => {
    const d = el.querySelector('details.askd'); if (d) d.open = true;
    const p = el.querySelector(`.askp[data-i="${s.dataset.i}"]`); if (p) { p.classList.add('hl'); p.scrollIntoView({ block: 'nearest' }); }
  });
}

async function ask(D, x) {
  const w = (D.ask && D.ask.worker) || '';
  if (w) {
    try {
      const r = await fetch(w.replace(/\/$/, '') + '/ask', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slug: D.meta.slug, name: D.meta.name, q: x.q, sel: x.sel || '', sq: x.sq || '', ctx: x.ctx || '', lecs: x.lecs || [], hist: x.hist || [] }),
      });
      const j = await r.json();
      const why = j.answer ? '' : (Array.isArray(j.detail) ? (j.detail.length ? ' [원인: ' + j.detail.join(' · ') + ']' : ' [원인: Worker에 API 키(GEMINI_KEY·GROQ_KEY·OPENROUTER_KEY)가 없음]') : '');
      if (r.ok && (j.answer || (j.hits && j.hits.length))) return { answer: j.answer, hits: j.hits || [], note: j.answer ? '' : (j.error || '') + why };
      x.note = j.error || ('AI 서버 오류 ' + r.status);
    } catch (e) { x.note = 'AI 서버에 연결하지 못했어요'; }
  }
  const { hits } = await search(get, `${x.q} ${x.sel || ''}`, { k: 6, lecs: x.lecs || [], extra: x.sq || '' });
  return { answer: '', hits, note: (x.note ? x.note + ' — ' : '') + (w ? '학습부 구절만 보여 드려요.' : 'AI 답변은 아직 연결 전이라 관련 학습부 구절만 보여 드려요.') +
    (hits.length ? '' : ' 관련 구절이 없어요. 다른 낱말로 찾아보세요.') };
}

const QUICK = [
  ['뜻 설명', '이 구절이 무슨 뜻인지 쉽게 설명해 줘.'],
  ['정답과의 관계', '이 구절이 지금 문항의 정답·오답과 어떻게 관련돼?'],
  ['교수님 강조점', '학습부에서 이 내용에 대해 교수님이 강조한 점(26Pま·王ま 등)은?'],
  ['관련 기출', '이 내용과 관련된 기출 포인트를 정리해 줘.'],
];

// 이어 묻기: 같은 문항(또는 문항 밖) 대화에서 직전 3번의 문답을 함께 보낸다(Worker가 대화로 이어 붙임)
const histOf = p => (p._turns || []).slice(-3).filter(t => t.answer).map(t => ({ q: (t.sel ? `「${t.sel.slice(0, 120)}」 ` : '') + t.q, a: t.answer.length > 1500 ? t.answer.slice(0, 300) + '\n…(중략)…\n' + t.answer.slice(-1200) : t.answer }));

function showSel(p) {
  const c = p.querySelector('.ctxbar'), sel = p._sel || '';
  c.hidden = !sel && !p._ctx.label;
  c.innerHTML = (p._ctx.label ? `<span class="lb">${esc(p._ctx.label)} 맥락 포함</span>` : '') +
    (sel ? `<q>${esc(sel.length > 120 ? sel.slice(0, 120) + '…' : sel)}</q><button type="button" class="selx" aria-label="선택한 구절 빼기">×</button>` : '') +
    (sel ? `<div class="quick">${QUICK.map((x, i) => `<button type="button" data-k="${i}">${x[0]}</button>`).join('')}</div>` : '');
  p.querySelector('textarea').placeholder = sel ? '선택한 구절에 대해 묻기 (또는 위 버튼)' : (p._ctx.label ? '이 문항에 대해 이어서 묻기' : '예) 베이즈 이론의 요지는?');
  const x = c.querySelector('.selx'); if (x) x.onclick = () => { p._sel = ''; showSel(p); };
  c.querySelectorAll('.quick button').forEach(b => b.onclick = () => {
    p.querySelector('textarea').value = QUICK[+b.dataset.k][1]; p.querySelector('form').requestSubmit();
  });
}

// 대화 화면 하나(떠 있는 패널 #askp 또는 홍렌AI 탭 페이지)를 root 안에 만든다
function build(D, root, head) {
  root.classList.add('hrai');
  root.innerHTML = `<header>${head}</header><div class="log"></div><div class="ctxbar" hidden></div>
<form><textarea rows="1" placeholder="예) 베이즈 이론의 요지는?" maxlength="500"></textarea><button>묻기</button></form>`;
  root._ctx = {}; root._sel = ''; root._turns = []; zoomUI(root);
  const log = root.querySelector('.log'), ta = root.querySelector('textarea');
  ta.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); root.querySelector('form').requestSubmit(); } };
  ta.oninput = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; };
  root.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const q = ta.value.trim(); if (!q) return;
    const x = { q, sel: root._sel || '', sq: root._ctx.sq || '', ctx: root._ctx.ctx || '', hist: histOf(root), lecs: root._ctx.lecs || [], label: root._ctx.label || '', pending: true };
    root._sel = ''; showSel(root); ta.value = ''; ta.style.height = '';
    const d = document.createElement('div'); log.appendChild(d); render(d, D, x); toBottom(log);
    const btn = root.querySelector('form button'); btn.disabled = true; root._busy = true;
    try { Object.assign(x, await ask(D, x)); } catch (err) { x.note = '검색 실패: ' + err.message; x.hits = []; }
    delete x.pending; btn.disabled = false; root._busy = false; render(d, D, x);
    log.scrollTop = Math.max(0, d.offsetTop - 8);  // 새 답은 처음부터 읽히게
    root._turns.push({ q: x.q, sel: x.sel, answer: x.answer });
    const h = hist(D.meta.slug); h.push({ q: x.q, sel: x.sel, label: x.label, answer: x.answer, hits: (x.hits || []).map(t => ({ ...t, text: t.text.slice(0, 600) })), note: x.note }); save(D.meta.slug, h);
    root._n = h.length;
  };
  fill(D, root);
  return root;
}

// 저장된 대화로 다시 채우고 맨 아래(최근 대화)로 (다른 화면에서 나눈 대화도 반영)
function fill(D, root) {
  if (root._busy) return;
  const h = hist(D.meta.slug);
  if (root._n === h.length && root._filled) { toBottom(root.querySelector('.log')); return; }
  const log = root.querySelector('.log'); log.innerHTML = '';
  if (!h.length) log.innerHTML = `<div class="hello">${esc(D.meta.name)} 26 학습부 ${D.ask.n}구절을 찾아 답해요. 문제를 풀다가 글자를 드래그해서 바로 물어볼 수도 있어요.</div>`;
  for (const x of h) { const d = document.createElement('div'); render(d, D, x); log.appendChild(d); }
  root._n = h.length; root._filled = true;
  toBottom(log);
}
const toBottom = log => { log.scrollTop = log.scrollHeight; requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; }); };

function setCtx(root, ctx) {
  // 다른 문항으로 넘어가면 이어 묻기 기록을 비운다
  if ((ctx.label || '') !== (root._ctx.label || '') || (ctx.ctx || '') !== (root._ctx.ctx || '')) root._turns = [];
  root._ctx = ctx; root._sel = ctx.sel || '';
  showSel(root);
  const ta = root.querySelector('textarea');
  if (ctx.q) ta.value = ctx.q;
  if (ctx.auto && ctx.q && !root._busy) { root.querySelector('form').requestSubmit(); return; }
  if (!matchMedia('(pointer:coarse)').matches || !root._sel) ta.focus({ preventScroll: true });
}

const sub = D => { const t = `26 학습부 ${D.ask.n}구절${D.ask.worker ? '' : ' · 구절 검색만'}`; return `<small title="${t}">${t}</small>`; };
const title = D => `<span class="ttl"><b>홍렌AI</b>${sub(D)}</span>`;
const zoomBtns = '<span class="zg" role="group" aria-label="글씨 크기"><button type="button" class="hb zm" data-d="-1"><b>가</b>−</button><button type="button" class="hb zm" data-d="1"><b>가</b>+</button></span>';

// 글씨 크기: 대화 내용·입력줄만 배율(--hrz)로 키운다. 기기(브라우저)마다 따로 기억, 패널·탭이 같은 값을 쓴다
const ZS = [0.9, 1, 1.15, 1.3, 1.5], ZK = 'hrai-zoom';
const getZ = () => { let z = 1; try { z = +localStorage.getItem(ZK) || 1; } catch { } return ZS.includes(z) ? z : 1; };
function setZ(z, keep = true) {
  // 바꾸기 전 화면 맨 위에 보이던 대화를 기억했다가 그 자리로 다시 맞춘다(줄바꿈이 바뀌어 스크롤이 튀지 않게)
  const marks = [...document.querySelectorAll('.hrai .log')].map(log => {
    const el = [...log.children].find(c => c.offsetTop + c.offsetHeight > log.scrollTop);
    return el && { log, el, r: (log.scrollTop - el.offsetTop) / Math.max(1, el.offsetHeight) };
  }).filter(Boolean);
  document.documentElement.style.setProperty('--hrz', z);
  for (const m of marks) m.log.scrollTop = m.el.offsetTop + m.r * m.el.offsetHeight;
  if (keep) try { localStorage.setItem(ZK, z); } catch { }
  const pc = Math.round(z * 100) + '%';
  document.querySelectorAll('.hrai .zm').forEach(b => {
    const dn = b.dataset.d < 0;
    b.disabled = dn ? z <= ZS[0] : z >= ZS[ZS.length - 1];
    b.title = `글씨 ${dn ? '작게' : '크게'} (지금 ${pc})`; b.setAttribute('aria-label', b.title);
  });
}
function zoomUI(root) {
  root.querySelectorAll('.zm').forEach(b => b.onclick = () => {
    const i = ZS.indexOf(getZ()) + (+b.dataset.d);
    setZ(ZS[Math.max(0, Math.min(ZS.length - 1, i))]);
  });
  setZ(getZ(), false);
}
function style() {
  if (document.getElementById('hrai-css')) return;
  const st = document.createElement('style'); st.id = 'hrai-css'; st.textContent = CSS; document.head.appendChild(st);
  setZ(getZ(), false);
  addEventListener('storage', e => { if (e.key === ZK) setZ(getZ(), false); });  // 다른 탭에서 바꾼 크기도 맞춘다
}

// 오른쪽 아래 떠 있는 패널
export function open(D, ctx = {}) {
  style();
  let p = document.getElementById('askp');
  if (!p) {
    p = document.createElement('section'); p.id = 'askp'; p.setAttribute('aria-label', '홍렌AI');
    document.body.appendChild(p);
    build(D, p, `${title(D)}<span class="tools">${zoomBtns}<button type="button" class="hb full" aria-pressed="false">크게 보기</button></span><button type="button" class="askx" aria-label="닫기">×</button>`);
    // 「크게 보기」: 페이지를 떠나지 않고 같은 창을 화면 가운데 큰 창으로 펼친다(풀던 문제는 뒤에 그대로)
    const bd = document.createElement('div'); bd.id = 'askbd'; bd.hidden = true; document.body.appendChild(bd);
    const big = on => {
      p.classList.toggle('big', on); bd.hidden = !on || p.hidden;
      const f = p.querySelector('.full'); f.textContent = on ? '작게 보기' : '크게 보기'; f.setAttribute('aria-pressed', on);
      const log = p.querySelector('.log'); log.scrollTop = log.scrollHeight;
    };
    p._big = big;
    p.querySelector('.full').onclick = () => big(!p.classList.contains('big'));
    bd.onclick = () => big(false);
    p.querySelector('.askx').onclick = () => { big(false); p.hidden = true; };
    p.addEventListener('keydown', e => { if (e.key === 'Escape') { if (p.classList.contains('big')) big(false); else p.hidden = true; } });
  }
  p.hidden = false;
  if (p._big && p.classList.contains('big')) p._big(true);
  fill(D, p);
  setCtx(p, ctx);
  return p;
}

// 상단 메뉴 「홍렌AI」 탭: 화면 전체를 쓰는 대화 페이지
export function page(D, host, ctx = {}) {
  style();
  const p = document.getElementById('askp'); if (p) p.hidden = true;
  host.classList.add('hrpage');
  build(D, host, `${title(D)}<span class="tools">${zoomBtns}</span><span class="tip">학습부 근거는 [번호]를 누르면 보여요 · 학습부에 없는 내용은 '학습부 외 보충'으로 표시</span>`);
  setCtx(host, ctx);
  return host;
}
