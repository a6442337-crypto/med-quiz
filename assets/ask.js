// 「학습부에 묻기」 패널 — 버튼을 누를 때만 불러온다(build.py가 assets/ask.js로 복사)
// D.ask = {worker, n}. worker가 비었거나 실패하면 같은 사이트의 <slug>/ask/ 색인으로 구절만 찾아 보여 준다.
// open(D, {q, sel, ctx, lecs}) — 드래그 선택 질문 등에서 문맥을 넘겨 열 수 있게 열어 둔다.
import { search } from './ask-core.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const cache = new Map();
const get = p => { if (!cache.has(p)) cache.set(p, fetch('ask/' + p).then(r => { if (!r.ok) throw new Error('색인 ' + r.status); return r.json(); })); return cache.get(p); };
const KEY = s => 'ask-hist-' + s;
const hist = s => { try { return JSON.parse(localStorage.getItem(KEY(s)) || '[]'); } catch { return []; } };
const save = (s, h) => { try { localStorage.setItem(KEY(s), JSON.stringify(h.slice(-10))); } catch { } };

const CSS = `
#askp{position:fixed;z-index:60;right:16px;bottom:16px;width:min(440px,calc(100vw - 32px));max-height:min(78vh,720px);display:flex;flex-direction:column;background:#fff;border:1px solid var(--line2,#E1E4EA);border-radius:14px;box-shadow:0 12px 40px rgba(20,30,60,.18)}
#askp[hidden]{display:none}
@media(max-width:600px){#askp{left:0;right:0;bottom:0;width:auto;max-height:86vh;border-radius:14px 14px 0 0}}
#askp header{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid var(--line,#E6E8EE);font-weight:700}
#askp header small{font-weight:500;color:var(--mute,#5A5D66)}#askp header .askx{min-width:40px;min-height:40px;margin-left:auto;border:0;background:none;font-size:20px;line-height:1;padding:2px 6px}
#askp .log{overflow:auto;padding:12px 14px;flex:1;display:flex;flex-direction:column;gap:12px}
#askp .me{align-self:flex-end;background:var(--pri-bg,#EEF3FF);border-radius:12px;padding:8px 12px;max-width:90%;white-space:pre-wrap}
#askp .me q{display:block;font-size:13px;color:var(--sub,#3D4150);border-left:3px solid var(--pri-line,#BFD0F7);padding-left:8px;margin-bottom:4px;quotes:none}
#askp .ai{white-space:pre-wrap;line-height:1.65}#askp .ai sup{color:var(--pri,#1E5EEB);font-weight:700;cursor:pointer}
#askp .note{font-size:13px;color:var(--warn,#8A5300);background:var(--warnbg,#FFF1E0);border-radius:8px;padding:6px 10px}
#askp details{font-size:13.5px;border:1px solid var(--line,#E6E8EE);border-radius:10px;padding:6px 10px}#askp summary{cursor:pointer;color:var(--sub,#3D4150);font-weight:600}
#askp .askp{border-top:1px dashed var(--line2,#E1E4EA);padding:8px 0}#askp .askp:first-of-type{border-top:0}#askp .askp b{color:var(--pri-ink,#1748B8)}#askp .askp.hl{background:#FFFBE6}
#askp form{display:flex;gap:8px;padding:10px 12px;border-top:1px solid var(--line,#E6E8EE)}
#askp textarea{flex:1;resize:none;font:inherit;font-size:15px;border:1px solid var(--line2,#E1E4EA);border-radius:10px;padding:8px 10px;min-height:42px;max-height:120px}
#askp form button{border:0;border-radius:10px;background:var(--pri,#1E5EEB);color:#fff;font-weight:700;padding:0 16px}
#askp .dots::after{content:'…';animation:askd 1s steps(3) infinite}@keyframes askd{0%{content:'.'}50%{content:'..'}100%{content:'...'}}`;

function passages(hits, open) {
  if (!hits.length) return '';
  return `<details${open ? ' open' : ''}><summary>학습부 구절 ${hits.length}개</summary>` + hits.map((h, i) =>
    `<div class="askp" data-i="${i + 1}"><b>[${i + 1}] 강의 ${String(h.lec).padStart(2, '0')} ${esc(h.title || '')}</b> · ${esc(h.prof || '')} · ${esc(h.ver || '')}` +
    (h.h ? `<div><i>${esc(h.h)}</i></div>` : '') + `<div>${esc(h.text)}</div></div>`).join('') + '</details>';
}

function render(el, D, x) {
  const me = `<div class="me">${x.sel ? `<q>${esc(x.sel)}</q>` : ''}${esc(x.q)}</div>`;
  let a = '';
  if (x.pending) a = '<div class="ai dots">학습부를 찾아보는 중</div>';
  else {
    if (x.answer) a += `<div class="ai">${esc(x.answer).replace(/\[(\d)\]/g, '<sup data-i="$1">[$1]</sup>')}</div>`;
    if (x.note) a += `<div class="note">${esc(x.note)}</div>`;
    a += passages(x.hits || [], !x.answer);
  }
  el.innerHTML = me + a;
  el.querySelectorAll('sup[data-i]').forEach(s => s.onclick = () => {
    const d = el.querySelector('details'); if (d) d.open = true;
    const p = el.querySelector(`.askp[data-i="${s.dataset.i}"]`); if (p) { p.classList.add('hl'); p.scrollIntoView({ block: 'nearest' }); }
  });
}

async function ask(D, x) {
  const w = (D.ask && D.ask.worker) || '';
  if (w) {
    try {
      const r = await fetch(w.replace(/\/$/, '') + '/ask', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slug: D.meta.slug, name: D.meta.name, q: x.q, sel: x.sel || '', ctx: x.ctx || '', lecs: x.lecs || [] }),
      });
      const j = await r.json();
      if (r.ok && (j.answer || (j.hits && j.hits.length))) return { answer: j.answer, hits: j.hits || [], note: j.answer ? '' : (j.error || '') };
      x.note = j.error || ('AI 서버 오류 ' + r.status);
    } catch (e) { x.note = 'AI 서버에 연결하지 못했어요'; }
  }
  const { hits } = await search(get, `${x.q} ${x.sel || ''}`, { k: 6, lecs: x.lecs || [] });
  return { answer: '', hits, note: (x.note ? x.note + ' — ' : '') + (w ? '학습부 구절만 보여 드려요.' : 'AI 답변은 아직 연결 전이라 관련 학습부 구절만 보여 드려요.') +
    (hits.length ? '' : ' 관련 구절이 없어요. 다른 낱말로 찾아보세요.') };
}

export function open(D, ctx = {}) {
  let p = document.getElementById('askp');
  if (!p) {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    p = document.createElement('section'); p.id = 'askp'; p.setAttribute('aria-label', '학습부에 묻기');
    p.innerHTML = `<header>학습부에 묻기 <small>26 학습부 ${D.ask.n}구절</small><button type="button" class="askx" aria-label="닫기">×</button></header>
<div class="log"></div><form><textarea rows="1" placeholder="예) 베이즈 이론의 요지는?" maxlength="500"></textarea><button>묻기</button></form>`;
    document.body.appendChild(p);
    p.querySelector('.askx').onclick = () => { p.hidden = true; };
    p.addEventListener('keydown', e => { if (e.key === 'Escape') p.hidden = true; });
    const log = p.querySelector('.log');
    for (const x of hist(D.meta.slug)) { const d = document.createElement('div'); render(d, D, x); log.appendChild(d); }
    const ta = p.querySelector('textarea');
    ta.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); p.querySelector('form').requestSubmit(); } };
    p.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      const q = ta.value.trim(); if (!q) return;
      const x = { q, sel: p._ctx.sel || '', ctx: p._ctx.ctx || '', lecs: p._ctx.lecs || [], pending: true };
      p._ctx = {}; ta.value = '';
      const d = document.createElement('div'); log.appendChild(d); render(d, D, x); d.scrollIntoView({ block: 'end' });
      const btn = p.querySelector('form button'); btn.disabled = true;
      try { Object.assign(x, await ask(D, x)); } catch (err) { x.note = '검색 실패: ' + err.message; x.hits = []; }
      delete x.pending; btn.disabled = false; render(d, D, x); d.scrollIntoView({ block: 'end' });
      const h = hist(D.meta.slug); h.push({ q: x.q, sel: x.sel, answer: x.answer, hits: x.hits, note: x.note }); save(D.meta.slug, h);
    };
  }
  p.hidden = false; p._ctx = ctx;
  const ta = p.querySelector('textarea');
  if (ctx.q) ta.value = ctx.q;
  ta.focus();
  return p;
}
