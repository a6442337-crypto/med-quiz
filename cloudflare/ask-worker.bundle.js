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

// get(상대경로) → JSON.  lecs: 우선할 강의 번호(현재 문항의 근거 강의) → 점수 1.3배
async function search(get, q, { k = 6, lecs = [] } = {}) {
  const meta = await get('meta.json');
  const qt = [...new Set(tokens(q))].slice(0, 60);
  if (!qt.length) return { meta, hits: [] };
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
  const top = [...score].sort((a, b) => b[1] - a[1]).slice(0, k * 3);
  const groups = [...new Set(top.map(([d]) => Math.floor(d / meta.G)))];
  const C = {}; (await Promise.all(groups.map(g => get(`c/${pad(g)}.json`)))).forEach((c, i) => { C[groups[i]] = c; });
  const hits = top.map(([d, s]) => {
    const [lec, h, text] = C[Math.floor(d / meta.G)][d % meta.G];
    return { id: d, lec, h, text, s: lecs.includes(lec) ? s * 1.3 : s, ...(meta.lec[lec] || {}) };
  }).sort((a, b) => b.s - a.s).slice(0, k);
  return { meta, hits };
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

const SYS = (name) => `너는 의대 본과 2학년 '${name}' 과목의 학습부(학생들이 만든 강의 정리 자료) 도우미다.
규칙:
- 반드시 아래 [자료] 구절만 근거로 한국어로 답한다. 자료에 없는 내용은 지어내지 말고 "학습부에서 찾지 못했어요"라고 말한다.
- 근거로 쓴 구절 번호를 문장 끝에 [1], [2]처럼 붙인다.
- 짧고 시험공부에 바로 쓰이게: 핵심 3~6줄, 필요하면 목록. 교수님이 강조한 표시(26Pま·王ま 등)가 있으면 알려 준다.
- 정답이 연도마다 다를 수 있는 기출 내용은 2026년 학습부(26) 기준이라고 밝힌다.`;

function userMsg(hits, b) {
  const src = hits.map((h, i) => `[${i + 1}] (강의 ${String(h.lec).padStart(2, '0')} ${h.title || ''} · ${h.prof || ''} 교수님 · ${h.ver || ''})\n${h.h ? h.h + '\n' : ''}${h.text}`).join('\n\n');
  let m = `[자료]\n${src}\n\n`;
  if (b.ctx) m += `[지금 풀고 있는 문항]\n${b.ctx}\n\n`;
  if (b.sel) m += `[학생이 선택한 구절]\n${b.sel}\n\n`;
  return m + `[질문]\n${b.q}`;
}

// 무료 모델 이름은 제공사 사정으로 자주 바뀐다(옛 이름은 404·decommissioned).
// 그래서 정한 이름이 없거나 실패하면 제공사의 모델 목록에서 쓸 만한 것을 골라 다시 한 번 시도한다(인스턴스 메모리에 기억).
const picked = {};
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

async function geminiCall(env, model, sys, msg, think) {
  const g = { temperature: 0.2, maxOutputTokens: 1536 };
  if (think) g.thinkingConfig = { thinkingBudget: 0 };
  return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST', signal: AbortSignal.timeout(25e3),
    headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_KEY },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents: [{ role: 'user', parts: [{ text: msg }] }], generationConfig: g }),
  });
}

async function geminiModels(env) {
  const j = await listJSON('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { 'x-goog-api-key': env.GEMINI_KEY });
  const ids = (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace(/^models\//, ''));
  return prefer(ids, [/^gemini-flash-latest$/, /^gemini-[\d.]+-flash$/, /^gemini-.*flash/, /^gemini-/]);
}

async function gemini(env, sys, msg) {
  let model = env.GEMINI_MODEL || picked.gemini || 'gemini-flash-latest', tried = false;
  for (;;) {
    let r = await geminiCall(env, model, sys, msg, true);
    let body = r.ok ? '' : await r.text();
    if (!r.ok && r.status === 400 && /thinking/i.test(body)) { r = await geminiCall(env, model, sys, msg, false); body = r.ok ? '' : await r.text(); }
    if (r.ok) {
      const t = ((await r.json()).candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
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
      body: JSON.stringify({ model, temperature: 0.2, max_tokens: 1024, messages: [{ role: 'system', content: sys }, { role: 'user', content: msg }] }),
    });
    if (r.ok) {
      const t = (await r.json()).choices?.[0]?.message?.content?.trim();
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

const PROVIDERS = [
  ['gemini', e => e.GEMINI_KEY, (e, s, m) => gemini(e, s, m)],
  ['groq', e => e.GROQ_KEY, (e, s, m) => openaiLike('groq', e, s, m)],
  ['openrouter', e => e.OPENROUTER_KEY, (e, s, m) => openaiLike('openrouter', e, s, m)],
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
    let hits, meta;
    try { ({ hits, meta } = await search(await getter(env, slug), `${q} ${sel}`, { k: 6, lecs })); }
    catch (e) { return out({ error: String(e.message || e) }, 502); }
    const name = b.name ? String(b.name).slice(0, 20) : slug;
    if (!hits.length) return out({ answer: '학습부에서 관련 구절을 찾지 못했어요. 다른 낱말로 물어봐 주세요.', provider: null, hits: [] });
    const sys = SYS(name), msg = userMsg(hits, { q, sel, ctx });
    const errs = [];
    for (const [id, has, call] of PROVIDERS) {
      if (!has(env)) continue;
      try { return out({ answer: await call(env, sys, msg), provider: id, hits }); }
      catch (e) { errs.push(String(e.message || e)); }
    }
    return out({ answer: null, provider: null, hits, error: 'AI 답변을 만들지 못했어요(무료 한도 초과일 수 있음). 아래 학습부 구절을 참고하세요.', detail: errs }, 200);
  },
};
