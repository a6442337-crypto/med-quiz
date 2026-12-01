// 자동 생성(tools/build.py) — 대시보드에 붙여 넣는 한 파일 버전. 고칠 때는 ask-worker.js·src/ask-core.js를 고친다.
// 학습부 Q&A Worker (Cloudflare Workers 무료 플랜)
// POST /ask {slug, q, sel?, ctx?, lecs?[]} → {answer, provider, hits[]}
//   1) 사이트(SITE)의 <slug>/ask/ 색인에서 관련 구절을 찾고  2) Gemini → Groq → OpenRouter 순으로 답을 만든다.
// 비밀값(wrangler secret put): GEMINI_KEY (필수), GROQ_KEY · OPENROUTER_KEY (선택, 예비)
// 배포 방법은 cloudflare/README.md
// ── src/ask-core.js (build.py가 붙여 넣음) ──
// 학습부 색인 검색 (브라우저 assets/ask.js와 cloudflare/ask-worker.js가 함께 쓴다)
// 색인 형식·토큰 규칙은 tools/ask_index.py와 같아야 한다.
//   meta.json {n,S,G,avgdl,dl[],lec{번호:{title,prof,ver}}} · t/NN.json {토큰:[조각,빈도,…]} · c/NN.json [[강의,소제목,본문],…]

function tokens(s) {
  s = s.normalize('NFC').toLowerCase();
  const out = [];
  for (const m of s.matchAll(/[가-힣]+|[a-z0-9]+/g)) {
    const w = m[0];
    if (w[0] <= 'z') { if (w.length >= 2) out.push(w); }
    else for (let i = 0; i < w.length - 1; i++) out.push(w.slice(i, i + 2));
  }
  return out;
}

function shard(t, S) {
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
  return h % S;
}

const pad = n => String(n).padStart(2, '0');

// get(상대경로) → JSON.
//   lecs: 우선할 강의 번호(현재 문항의 근거 강의) → 점수 1.3배
//   질문에 교수님 이름이 있으면 그 교수님 강의 → 점수 1.8배
//   span: 1이면 각 결과에 같은 강의의 앞뒤 조각을 붙여 문맥을 넓힌다(AI에게 줄 때)
async function search(get, q, { k = 6, lecs = [], span = 0 } = {}) {
  const meta = await get('meta.json');
  const qt = [...new Set(tokens(q))].slice(0, 160);
  if (!qt.length) return { meta, hits: [] };
  const profLecs = Object.entries(meta.lec).filter(([, v]) => v.prof && q.includes(v.prof)).map(([n]) => +n);
  const shards = [...new Set(qt.map(t => shard(t, meta.S)))];
  const T = Object.assign({}, ...(await Promise.all(shards.map(s => get(`t/${pad(s)}.json`)))));
  const score = new Map(), k1 = 1.2, b = 0.75, N = meta.n;
  for (const t of qt) {
    const p = T[t]; if (!p) continue;
    const df = p.length / 2, idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
    for (let i = 0; i < p.length; i += 2) {
      const d = p[i], f = p[i + 1];
      score.set(d, (score.get(d) || 0) + idf * f * (k1 + 1) / (f + k1 * (1 - b + b * meta.dl[d] / meta.avgdl)));
    }
  }
  // 우선 강의·교수님 강의 가중치는 상위를 자르기 전에 준다(meta.rng: 강의별 조각 번호 범위)
  const boost = new Map();
  for (const [n, [a, z]] of Object.entries(meta.rng || {})) {
    const w = (lecs.includes(+n) ? 1.5 : 1) * (profLecs.includes(+n) ? 1.8 : 1);
    if (w !== 1) for (let d = a; d <= z; d++) boost.set(d, w);
  }
  for (const [d, v] of score) score.set(d, v * (boost.get(d) || 1));
  const C = {};
  const load = async ids => {
    const gs = [...new Set(ids.map(d => Math.floor(d / meta.G)))].filter(g => !C[g]);
    (await Promise.all(gs.map(g => get(`c/${pad(g)}.json`)))).forEach((c, i) => { C[gs[i]] = c; });
  };
  const row = d => C[Math.floor(d / meta.G)]?.[d % meta.G];
  const top = [...score].sort((a, b) => b[1] - a[1]).slice(0, k);
  await load(top.map(([d]) => d));
  const hits = top.map(([d, s]) => ({ d, lec: row(d)[0], s }));
  if (span) {
    const want = hits.flatMap(h => [h.d - 1, h.d + 1]).filter(d => d >= 0 && d < N);
    await load(want);
  }
  const used = new Set();
  const out = [];
  for (const { d, lec, s } of hits) {
    if (used.has(d)) continue;
    let ids = [d];
    if (span) ids = [d - 1, d, d + 1].filter(x => x >= 0 && x < N && !used.has(x) && row(x) && row(x)[0] === lec);
    ids.forEach(x => used.add(x));
    const [, h] = row(d);
    const text = ids.map(x => { const [, hh, t] = row(x); return (x !== d && hh && hh !== h ? hh + ' ' : '') + t; }).join(' ');
    out.push({ id: d, lec, h, text, s, ...(meta.lec[lec] || {}) });
  }
  return { meta, hits: out };
}
// ── 끝 ──

const LIMIT = { win: 10 * 60e3, n: 15, day: 80 };   // IP당 10분 15회 · 하루 80회 (Worker 인스턴스별, 최선 노력)
const seen = new Map();
const files = new Map();                           // 인스턴스 메모리 캐시 (색인 파일)

function limited(ip) {
  const now = Date.now(), a = (seen.get(ip) || []).filter(t => now - t < 864e5);
  if (a.filter(t => now - t < LIMIT.win).length >= LIMIT.n || a.length >= LIMIT.day) return true;
  a.push(now); seen.set(ip, a);
  if (seen.size > 5000) seen.clear();
  return false;
}

async function getter(env, slug) {
  const base = `${env.SITE.replace(/\/$/, '')}/${slug}/ask/`;
  return async p => {
    const u = base + p;
    const c = files.get(u);
    if (c && Date.now() - c.t < 600e3) return c.v;
    const r = await fetch(u, { cf: { cacheTtl: 600, cacheEverything: true } });
    if (!r.ok) throw new Error(`색인 없음 (${r.status})`);
    const v = await r.json();
    if (files.size > 300) files.clear();
    files.set(u, { t: Date.now(), v });
    return v;
  };
}

const SYS = (name) => `너는 의대 본과 2학년 '${name}' 공부를 돕는 친절한 튜터다. 질문마다 동기들이 만든 2026년 강의 정리(26 학습부) 구절이 [자료]로 함께 온다.
답하는 법:
- 먼저 [자료]를 근거로 답하고, 자료에서 온 문장 끝에는 [1], [2]처럼 대괄호 안에 구절 번호만 붙인다(【1†…】 같은 다른 인용 형식은 쓰지 않는다).
- 자료에 없거나 부족한 부분은 네 일반 의학·과학 지식으로 보충해도 된다. 단 그 부분 앞에 "(학습부 외 보충)"이라고 밝힌다. 자료와 다른 내용을 단정하지는 않는다.
- 질문이 자료와 무관하면 "학습부에는 관련 내용이 없어요"라고 한 줄 밝힌 뒤 일반 지식으로 답한다.
- 실제 대화하듯 자연스럽고 구체적으로 답한다. 길이는 질문에 맞게 정하고, 목록·표·**굵게** 같은 마크다운을 써도 된다. 표는 칸 내용을 짧게(한 칸 한두 줄) 쓰고, 긴 설명은 표 아래 목록으로 뺀다.
- '이어서'·'계속' 같은 요청이면 직전 답이 끊긴 곳부터 겹치지 않게 이어서 쓴다.
- 교수님 강조 표시(26Pま·王ま·pf) 등)가 자료에 있으면 "교수님 강조"로 짚어 준다. 기출 정답은 26 학습부 기준이라고 밝힌다.
- 학습부를 쓴 학생 이름 같은 개인정보는 말하지 않는다.`;

// cap: 제공사별 자료 글자 수 한도(Gemini는 넉넉히, Groq·OpenRouter 무료는 분당 토큰이 작아서 줄인다)
function userMsg(hits, b, cap) {
  const src = []; let n = 0;
  for (const [i, h] of hits.entries()) {
    const t = `[${i + 1}] (강의 ${String(h.lec).padStart(2, '0')} ${h.title || ''} · ${h.prof || ''} 교수님 · ${h.ver || ''})\n${h.h ? h.h + '\n' : ''}${h.text}`;
    if (n && n + t.length > cap) break;
    src.push(t.slice(0, cap)); n += t.length;
  }
  let m = `[자료]\n${src.join('\n\n')}\n\n`;
  if (b.ctx) m += `[지금 풀고 있는 문항]\n${b.ctx}\n\n`;
  if (b.sel) m += `[학생이 선택한 구절]\n${b.sel}\n\n`;
  return m + `[질문]\n${b.q}`;
}

// 대화: 이전 문답(hist) + 이번 질문 → [{role:'user'|'assistant', content}]
const turns = (hist, msg) => [...hist.flatMap(t => [{ role: 'user', content: t.q }, { role: 'assistant', content: t.a }]), { role: 'user', content: msg }];

// 무료 모델 이름은 제공사 사정으로 자주 바뀐다(옛 이름은 404·decommissioned).
// 그래서 정한 이름이 없거나 실패하면 제공사의 모델 목록에서 쓸 만한 것을 골라 다시 한 번 시도한다(인스턴스 메모리에 기억).
const picked = {};
// 답이 출력 한도에 걸려 끊겼을 때 덧붙이는 안내(패널에서 '이어서'라고 물으면 이어 답함)
const CUT = '\n\n> ⚠️ 답이 길어서 여기서 끊겼어요. "이어서"라고 물어보면 계속 답해요.';
const gone = (st, body) => st === 404 || /not.?found|decommission|deprecat|no longer|does not exist|is not supported|unavailable|no endpoints/i.test(body);
const short = t => t.replace(/\s+/g, ' ').slice(0, 160);

async function listJSON(url, headers) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(10e3) });
  if (!r.ok) throw new Error(`모델 목록 ${r.status}`);
  return r.json();
}

// 이름 후보들 중 선호 패턴 순서대로 첫 번째
function prefer(ids, pats, bad = /(vision|audio|tts|whisper|guard|embed|image|lite|preview|exp|thinking|search)/i) {
  const ok = ids.filter(i => !bad.test(i));
  for (const p of pats) { const m = ok.filter(i => p.test(i)).sort().reverse(); if (m.length) return m[0]; }
  return ok[0] || ids[0];
}

async function geminiCall(env, model, sys, msgs, think) {
  const g = { temperature: 0.4, maxOutputTokens: 8192 };
  if (think) g.thinkingConfig = { thinkingBudget: 0 };
  return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST', signal: AbortSignal.timeout(25e3),
    headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_KEY },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents: msgs.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })), generationConfig: g }),
  });
}

async function geminiModels(env) {
  const j = await listJSON('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { 'x-goog-api-key': env.GEMINI_KEY });
  const ids = (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace(/^models\//, ''));
  return prefer(ids, [/^gemini-flash-latest$/, /^gemini-[\d.]+-flash$/, /^gemini-.*flash/, /^gemini-/]);
}

async function gemini(env, sys, msg) {  // msg = turns
  let model = env.GEMINI_MODEL || picked.gemini || 'gemini-flash-latest', tried = false;
  for (;;) {
    let r = await geminiCall(env, model, sys, msg, true);
    let body = r.ok ? '' : await r.text();
    if (!r.ok && r.status === 400 && /thinking/i.test(body)) { r = await geminiCall(env, model, sys, msg, false); body = r.ok ? '' : await r.text(); }
    if (r.ok) {
      const c = (await r.json()).candidates?.[0];
      let t = (c?.content?.parts || []).map(p => p.text || '').join('').trim();
      if (t && c?.finishReason === 'MAX_TOKENS') t += CUT;
      if (!t) throw new Error(`gemini(${model}) 빈 답`);
      picked.gemini = model; return t;
    }
    if (tried || !gone(r.status, body)) throw new Error(`gemini(${model}) ${r.status} ${short(body)}`);
    tried = true; model = await geminiModels(env);
  }
}

const OAI = {
  groq: { url: 'https://api.groq.com/openai/v1', key: e => e.GROQ_KEY, model: e => e.GROQ_MODEL, def: 'llama-3.3-70b-versatile',
    pick: ids => prefer(ids, [/llama-3\.3-70b/, /llama.*70b/, /gpt-oss-120b/, /qwen.*3/, /llama/, /gpt-oss/]) },
  openrouter: { url: 'https://openrouter.ai/api/v1', key: e => e.OPENROUTER_KEY, model: e => e.OPENROUTER_MODEL, def: 'meta-llama/llama-3.3-70b-instruct:free',
    extra: { 'X-Title': 'med-quiz ask' },
    pick: ids => prefer(ids.filter(i => i.endsWith(':free')), [/llama-3\.3-70b/, /gpt-oss-120b/, /deepseek/, /qwen/, /gemma/, /llama/]) },
};

async function openaiLike(id, env, sys, msg) {
  const P = OAI[id], key = P.key(env);
  let model = P.model(env) || picked[id] || P.def, tried = false;
  for (;;) {
    const r = await fetch(`${P.url}/chat/completions`, {
      method: 'POST', signal: AbortSignal.timeout(25e3),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, ...(P.extra || {}) },
      body: JSON.stringify({ model, temperature: 0.4, max_tokens: 4096, messages: [{ role: 'system', content: sys }, ...msg] }),
    });
    if (r.ok) {
      const c = (await r.json()).choices?.[0];
      let t = c?.message?.content?.trim();
      if (t && c?.finish_reason === 'length') t += CUT;
      if (!t) throw new Error(`${id}(${model}) 빈 답`);
      picked[id] = model; return t;
    }
    const body = await r.text();
    if (tried || !gone(r.status, body)) throw new Error(`${id}(${model}) ${r.status} ${short(body)}`);
    tried = true;
    const j = await listJSON(`${P.url}/models`, { authorization: `Bearer ${key}` });
    model = P.pick((j.data || []).map(m => m.id));
    if (!model) throw new Error(`${id} 쓸 수 있는 모델 없음`);
  }
}

// [id, 키 있음?, 호출, 자료 글자 한도]
const PROVIDERS = [
  ['gemini', e => e.GEMINI_KEY, (e, s, m) => gemini(e, s, m), 14000],
  ['groq', e => e.GROQ_KEY, (e, s, m) => openaiLike('groq', e, s, m), 5000],
  ['openrouter', e => e.OPENROUTER_KEY, (e, s, m) => openaiLike('openrouter', e, s, m), 7000],
];

export default {
  async fetch(req, env) {
    const origin = req.headers.get('origin') || '';
    const allow = (env.ALLOW_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
    const ok = !allow.length || allow.includes(origin);
    const H = { 'access-control-allow-origin': ok ? (origin || '*') : allow[0], 'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type', 'content-type': 'application/json; charset=utf-8', vary: 'origin' };
    const out = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: H });
    if (req.method === 'OPTIONS') return new Response(null, { headers: H });
    if (req.method === 'GET' && new URL(req.url).pathname === '/health')
      return out({ ok: true, site: env.SITE || null, allow: env.ALLOW_ORIGIN || null, keys: Object.fromEntries(PROVIDERS.map(([id, has]) => [id, !!has(env)])), models: picked });
    if (req.method !== 'POST' || new URL(req.url).pathname !== '/ask') return out({ error: 'POST /ask 만 받습니다' }, 404);
    if (!ok) return out({ error: '허용되지 않은 사이트' }, 403);
    if (limited(req.headers.get('cf-connecting-ip') || '?')) return out({ error: '질문이 너무 많아요. 잠시 뒤에 다시 해 주세요.' }, 429);
    let b;
    try { b = await req.json(); } catch { return out({ error: '잘못된 요청' }, 400); }
    const slug = String(b.slug || '');
    const q = String(b.q || '').trim().slice(0, 500), sel = String(b.sel || '').trim().slice(0, 400), ctx = String(b.ctx || '').trim().slice(0, 800);
    if (!/^[a-z0-9]{2,20}$/.test(slug) || !q) return out({ error: '과목이나 질문이 비었습니다' }, 400);
    const lecs = (Array.isArray(b.lecs) ? b.lecs : []).map(Number).filter(Number.isInteger).slice(0, 5);
    const hist = (Array.isArray(b.hist) ? b.hist : []).slice(-3).map(t => ({ q: String(t.q || '').slice(0, 500), a: (s => s.length > 1600 ? s.slice(0, 300) + '…' + s.slice(-1300) : s)(String(t.a || '')) })).filter(t => t.q && t.a);
    // "더 자세히" 같은 짧은 이어 묻기는 직전 질문 낱말로도 찾는다
    // 검색어: 질문 + 선택 구절 + 지금 문항의 지문·선지(sq). 'AI 해설'처럼 질문이 틀에 박힌 문장이면 sq가 검색을 이끈다
    const qsq = String(b.sq || '').trim().slice(0, 400);
    const sq = `${q} ${sel} ${qsq} ${q.length < 25 && hist.length ? hist[hist.length - 1].q : ''}`;
    let hits, meta;
    try { ({ hits, meta } = await search(await getter(env, slug), sq, { k: 10, lecs, span: 1 })); }
    catch (e) { return out({ error: String(e.message || e) }, 502); }
    const name = b.name ? String(b.name).slice(0, 20) : slug;
    if (!hits.length) return out({ answer: '학습부에서 관련 구절을 찾지 못했어요. 다른 낱말로 물어봐 주세요.', provider: null, hits: [] });
    const sys = SYS(name);
    const errs = [];
    for (const [id, has, call, cap] of PROVIDERS) {
      if (!has(env)) continue;
      try { return out({ answer: await call(env, sys, turns(hist, userMsg(hits, { q, sel, ctx }, cap))), provider: id, hits }); }
      catch (e) { errs.push(String(e.message || e)); }
    }
    return out({ answer: null, provider: null, hits, error: 'AI 답변을 만들지 못했어요(무료 한도 초과일 수 있음). 아래 학습부 구절을 참고하세요.', detail: errs }, 200);
  },
};
