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
// 검색어 낱말 상한: Cloudflare 무료 플랜 CPU 한도(요청당 10ms) 안에서 색인 조각을 적게 읽도록.
// 질문·선택 구절(q)의 낱말을 먼저, 문항 지문·선지 등(extra)은 남는 자리만큼. 흔한 조사·문제 틀 낱말은 뺀다.
const STOP = new Set(['하는', '있는', '에서', '으로', '하고', '에는', '이다', '한다', '것은', '것이', '되는', '된다', '니다', '습니다', '합니', '있다', '없다', '하여', '에게', '부터', '까지', '이며', '이고',
  '정답', '선지', '해설', '학습', '습부', '근거', '설명', '문항', '다음', '옳은', '가장', '틀린', '알맞', '맞은', '고르', '해줘', '줘.', '나머', '머지', '각각', '이유', '대해', '무엇', '어떤', '정리', '리해', '특징', '종류', '류별', '표로', '알려', '려줘', '명해', '자세', '세히', '요약', '약해', '비교', '교해']);
const MAXT = 22;
function pickTokens(q, extra = '') {
  const seen = new Set(), out = [];
  const add = (s, cap) => { for (const t of tokens(s)) { if (out.length >= cap) return; if (!STOP.has(t) && !seen.has(t)) { seen.add(t); out.push(t); } } };
  add(q, 14); add(extra, MAXT);
  return out;
}

async function search(get, q, { k = 6, lecs = [], span = 0, extra = '' } = {}) {
  const meta = await get('meta.json');
  const qt = pickTokens(q, extra);
  if (!qt.length) return { meta, hits: [] };
  const profLecs = Object.entries(meta.lec).filter(([, v]) => v.prof && (q + extra).includes(v.prof)).map(([n]) => +n);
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
// ── cloudflare/notes.js (build.py가 붙여 넣음) ──
// 마이노트 계정 동기화 (학번 + PIN) — Cloudflare D1 (바인딩 이름 DB)
//   POST /auth   {sid, pin, create?}  → {token, created} | 404 {need_create} | 401
//   GET  /notes?slug=…                → {data, updated}        (Authorization: Bearer <token>)
//   PUT  /notes  {slug, data, base?}  → {updated} | 409 (base = 마지막으로 본 updated. 그사이 다른 기기가 올렸으면 쓰지 않음)
//        slug가 '<과목>run'이면 이어 풀기 진행(src/quiz.html의 RUNS) — 이용 통계에는 넣지 않는다
//   POST /logout                      → {ok}
//   POST /pin    {pin, newPin}        → {ok}
//   POST /admin/reset {h}             → 제작자용 PIN 초기화(같은 STATS_KEY). 기록은 남기고 PIN·로그인만 지움
//   GET  /stats                       → 제작자용 이용 통계 (Authorization: Bearer <STATS_KEY>, 비밀값). 계정을 구분하는 값은 내보내지 않음
// 저장: 학번은 SHA-256 해시(원문 저장 안 함), PIN은 사용자별 salt + PBKDF2, 토큰은 해시만 저장. PIN 실패 잠금은 두지 않음(사용자 결정, 2026-12-02).
// 표는 처음 요청 때 자동으로 만든다(콘솔 작업 불필요).

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS users (sid TEXT PRIMARY KEY, salt TEXT NOT NULL, pin TEXT NOT NULL, created INTEGER, fails INTEGER DEFAULT 0, lock_until INTEGER DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, sid TEXT NOT NULL, created INTEGER, last INTEGER)',
  'CREATE TABLE IF NOT EXISTS notes (sid TEXT NOT NULL, slug TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER, PRIMARY KEY (sid, slug))',
  // 통계용: 과목별 기록 요약(동기화 때 갱신), 날짜별 활동 계정, 날짜별 기능 사용 횟수
  'CREATE TABLE IF NOT EXISTS nsum (sid TEXT NOT NULL, slug TEXT NOT NULL, solved INTEGER, uniq INTEGER, correct INTEGER, wrong INTEGER, bm INTEGER, memo INTEGER, self INTEGER, mock INTEGER, updated INTEGER, PRIMARY KEY (sid, slug))',
  'CREATE TABLE IF NOT EXISTS daily (day TEXT NOT NULL, sid TEXT NOT NULL, PRIMARY KEY (day, sid))',
  'CREATE TABLE IF NOT EXISTS events (day TEXT NOT NULL, kind TEXT NOT NULL, slug TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, kind, slug))',
];
let ready = false;
const TTL = 180 * 864e5;            // 로그인 유지 180일
const MAX = 400 * 1024;             // 과목 하나 기록 최대 400KB
const isRun = slug => slug.length > 3 && slug.endsWith('run');  // 이어 풀기 진행 칸
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

async function pinHash(pin, salt) {
  const k = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  // 무료 플랜 CPU 한도(10ms) 때문에 반복 수는 작게
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 5000 }, k, 256));
}

const kday = (t = Date.now()) => new Date(t + 9 * 36e5).toISOString().slice(0, 10);  // 한국 날짜

// 마이노트 JSON → 숫자 요약 (hist: {문항: [푼 횟수, 맞힌 횟수]}, exam_hist: [{t:'실전 모의시험'|'셀프 시험'}])
function summarize(d) {
  const o = x => (x && typeof x === 'object' ? x : {});
  const h = Object.values(o(d.hist)).filter(Array.isArray);
  const ex = Array.isArray(d.exam_hist) ? d.exam_hist : [];
  const mock = ex.filter(x => x && x.t === '실전 모의시험').length;
  return {
    solved: h.reduce((a, v) => a + (+v[0] || 0), 0), uniq: h.filter(v => +v[0] > 0).length, correct: h.reduce((a, v) => a + (+v[1] || 0), 0),
    wrong: (Array.isArray(d.wrong) ? d.wrong.length : 0) + Object.keys(o(d.wrong_dyn)).length,
    bm: Array.isArray(d.bm) ? d.bm.length : 0, memo: Object.values(o(d.memo)).filter(v => String(v || '').trim()).length,
    self: ex.length - mock, mock,
  };
}
function putSum(db, sid, slug, d, t) {
  const m = summarize(d);
  return db.prepare('INSERT OR REPLACE INTO nsum (sid, slug, solved, uniq, correct, wrong, bm, memo, self, mock, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(sid, slug, m.solved, m.uniq, m.correct, m.wrong, m.bm, m.memo, m.self, m.mock, t);
}

// 기능 사용 횟수 세기(ask·login·signup·sync). 실패해도 본 기능에는 영향 없음
async function track(env, kind, slug = '') {
  if (!env.DB) return;
  try {
    await init(env.DB);
    await env.DB.prepare('INSERT INTO events (day, kind, slug, n) VALUES (?, ?, ?, 1) ON CONFLICT(day, kind, slug) DO UPDATE SET n = n + 1').bind(kday(), kind, slug).run();
  } catch { /* 통계는 최선 노력 */ }
}

// GoatCounter(방문 통계) — 토큰은 Worker 비밀값 GC_TOKEN에만. 5분 캐시
let gcCache = null;
async function goat(env) {
  if (!env.GC_TOKEN) return { error: 'GC_TOKEN 비밀값이 없어 방문 통계를 건너뜀' };
  if (gcCache && Date.now() - gcCache.t < 3e5) return gcCache.v;
  const base = (env.GC_SITE || 'https://chase785.goatcounter.com').replace(/\/$/, '') + '/api/v0';
  const start = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10), q = `start=${start}`;
  const get = async u => {
    const r = await fetch(base + u, { headers: { authorization: 'Bearer ' + env.GC_TOKEN, 'content-type': 'application/json' } });
    if (!r.ok) throw new Error(`GoatCounter ${u.split('?')[0]} ${r.status}`);
    return r.json();
  };
  try {
    const [tot, hits, sizes] = await Promise.all([get(`/stats/total?${q}`), get(`/stats/hits?${q}&limit=40`), get(`/stats/sizes?${q}&limit=10`)]);
    const v = {
      total: tot.total || 0, days: (tot.stats || []).map(x => ({ day: x.day, n: x.daily || 0 })),
      paths: (hits.hits || []).map(x => ({ path: x.path, title: x.title || '', n: x.count || 0 })),
      sizes: (sizes.stats || []).map(x => ({ name: x.name, n: x.count || 0 })),
    };
    gcCache = { t: Date.now(), v };
    return v;
  } catch (e) { return { error: String(e.message || e) }; }
}

async function ownerCheck(req, env, out) {
  const key = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!env.STATS_KEY) return out({ error: 'Worker에 STATS_KEY 비밀값이 아직 없어요.' }, 503);
  if (!key || await sha('st:' + key) !== await sha('st:' + env.STATS_KEY)) return out({ error: '통계 키가 맞지 않아요.' }, 401);
  return null;
}

async function stats(req, env, out) {
  const bad = await ownerCheck(req, env, out); if (bad) return bad;
  const db = env.DB;
  // 예전 기록(요약 표가 생기기 전 동기화분)을 조금씩 채운다 — 무료 플랜 CPU 한도 때문에 한 번에 8개
  const todo = (await db.prepare("SELECT n.sid, n.slug, n.data, n.updated FROM notes n LEFT JOIN nsum s ON s.sid = n.sid AND s.slug = n.slug WHERE s.sid IS NULL AND n.slug NOT LIKE '%run' LIMIT 8").all()).results;
  if (todo.length) await db.batch(todo.map(r => { let d = {}; try { d = JSON.parse(r.data); } catch {} return putSum(db, r.sid, r.slug, d, r.updated); }));
  const now = Date.now(), t = d => now - d * 864e5, day = d => kday(t(d));
  const act = d => db.prepare('SELECT COUNT(*) n FROM (SELECT sid FROM sessions WHERE last >= ?1 UNION SELECT sid FROM notes WHERE updated >= ?1 UNION SELECT sid FROM daily WHERE day >= ?2)').bind(t(d), day(d - 1));
  const r = await db.batch([
    db.prepare('SELECT created FROM users'),
    act(1), act(7), act(30),
    db.prepare('SELECT day, COUNT(*) n FROM daily WHERE day >= ? GROUP BY day').bind(day(29)),
    db.prepare(`SELECT slug, COUNT(*) users, SUM(solved) solved, SUM(uniq) uniq, SUM(correct) correct, SUM(wrong) wrong, SUM(bm) bm, SUM(memo) memo, SUM(self) self, SUM(mock) mock,
      SUM(solved > 0) u_solved, SUM(wrong > 0) u_wrong, SUM(bm > 0) u_bm, SUM(memo > 0) u_memo, SUM(self > 0) u_self, SUM(mock > 0) u_mock FROM nsum GROUP BY slug`),
    db.prepare(`SELECT COUNT(DISTINCT sid) users, COUNT(DISTINCT CASE WHEN solved > 0 THEN sid END) u_solved, COUNT(DISTINCT CASE WHEN wrong > 0 THEN sid END) u_wrong,
      COUNT(DISTINCT CASE WHEN bm > 0 THEN sid END) u_bm, COUNT(DISTINCT CASE WHEN memo > 0 THEN sid END) u_memo, COUNT(DISTINCT CASE WHEN self > 0 THEN sid END) u_self,
      COUNT(DISTINCT CASE WHEN mock > 0 THEN sid END) u_mock FROM nsum`),
    db.prepare('SELECT SUM(solved) s, COUNT(*) subj FROM nsum GROUP BY sid'),
    db.prepare('SELECT kind, slug, SUM(n) total, SUM(CASE WHEN day >= ? THEN n ELSE 0 END) d7 FROM events GROUP BY kind, slug').bind(day(6)),
    db.prepare('SELECT day, kind, SUM(n) n FROM events WHERE day >= ? GROUP BY day, kind').bind(day(29)),
    db.prepare("SELECT COUNT(*) n FROM notes n LEFT JOIN nsum s ON s.sid = n.sid AND s.slug = n.slug WHERE s.sid IS NULL AND n.slug NOT LIKE '%run'"),
    // 계정 리스트(가입 순). 해시는 내보내지 않고 순번만 붙인다
    db.prepare(`SELECT u.sid h, (u.pin = '') reset, u.created, (SELECT MAX(last) FROM sessions s WHERE s.sid = u.sid) last, (SELECT MAX(day) FROM daily d WHERE d.sid = u.sid) lday,
      (SELECT COUNT(*) FROM daily d WHERE d.sid = u.sid AND d.day >= ?) d30, (SELECT MAX(updated) FROM notes n WHERE n.sid = u.sid) nupd,
      group_concat(m.slug) slugs, SUM(m.solved) solved, SUM(m.uniq) uniq, SUM(m.correct) correct, SUM(m.wrong) wrong, SUM(m.bm) bm, SUM(m.memo) memo, SUM(m.self) self, SUM(m.mock) mock
      FROM users u LEFT JOIN nsum m ON m.sid = u.sid GROUP BY u.sid ORDER BY u.created`).bind(day(29)),
  ]);
  const rows = i => r[i].results, one = i => (r[i].results[0] || {});
  return out({
    at: now, today: kday(now),
    signups: rows(0).map(x => x.created).filter(Boolean).sort(),
    active: { d1: one(1).n || 0, d7: one(2).n || 0, d30: one(3).n || 0 },
    daily: rows(4), subjects: rows(5), features: one(6), perUser: rows(7).map(x => ({ s: x.s || 0, subj: x.subj })),
    events: rows(8), eventsDaily: rows(9), pending: one(10).n || 0,
    pepper: !!env.SID_PEPPER,
    accounts: rows(11).map((x, i) => ({ no: i + 1, h: x.h, reset: !!x.reset, created: x.created || 0, last: Math.max(x.last || 0, x.nupd || 0, x.lday ? Date.parse(x.lday + 'T00:00:00+09:00') : 0),
      d30: x.d30 || 0, slugs: x.slugs ? x.slugs.split(',') : [], solved: x.solved || 0, uniq: x.uniq || 0, correct: x.correct || 0,
      wrong: x.wrong || 0, bm: x.bm || 0, memo: x.memo || 0, self: x.self || 0, mock: x.mock || 0 })),
    visits: await goat(env),
  });
}

async function init(db) {
  if (ready) return;
  await db.batch(SCHEMA.map(s => db.prepare(s)));
  ready = true;
}

async function who(req, env) {
  const t = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!/^[0-9a-f]{64}$/.test(t)) return null;
  const th = await sha('tok:' + t);
  const r = await env.DB.prepare('SELECT sid, last FROM sessions WHERE token = ?').bind(th).first();
  if (!r || Date.now() - r.last > TTL) return null;
  await env.DB.prepare('INSERT OR IGNORE INTO daily (day, sid) VALUES (?, ?)').bind(kday(), r.sid).run();
  if (Date.now() - r.last > 864e5) await env.DB.prepare('UPDATE sessions SET last = ? WHERE token = ?').bind(Date.now(), th).run();
  return { sid: r.sid, th };
}

// 반환값이 null이면 이 모듈이 다루지 않는 경로
async function notes(req, env, out) {
  const url = new URL(req.url), p = url.pathname;
  if (!['/auth', '/notes', '/logout', '/pin', '/stats', '/admin/reset'].includes(p)) return null;
  if (!env.DB) return out({ error: '계정 동기화 준비 중이에요(서버에 저장소가 아직 연결되지 않음).' }, 503);
  await init(env.DB);
  if (p === '/stats') return req.method === 'GET' ? stats(req, env, out) : out({ error: 'GET만 받아요' }, 405);
  const body = async () => { try { return await req.json(); } catch { return {}; } };
  if (p === '/admin/reset') {
    if (req.method !== 'POST') return out({ error: 'POST만 받아요' }, 405);
    const bad = await ownerCheck(req, env, out); if (bad) return bad;
    const h = String((await body()).h || '');
    if (!/^[0-9a-f]{64}$/.test(h)) return out({ error: '잘못된 계정' }, 400);
    const r = await env.DB.batch([
      env.DB.prepare("UPDATE users SET pin = '', salt = '' WHERE sid = ?").bind(h),
      env.DB.prepare('DELETE FROM sessions WHERE sid = ?').bind(h),
    ]);
    if (!r[0].meta || !r[0].meta.changes) return out({ error: '그 학번으로 만든 계정이 없어요.' }, 404);
    return out({ ok: true });
  }

  if (p === '/auth' && req.method === 'POST') {
    const b = await body();
    const sid = String(b.sid || '').replace(/\D/g, ''), pin = String(b.pin || '');
    if (!/^\d{6,12}$/.test(sid)) return out({ error: '학번은 숫자 6~12자리로 입력해 주세요.' }, 400);
    if (!/^\d{4,8}$/.test(pin)) return out({ error: 'PIN은 숫자 4~8자리예요.' }, 400);
    const sh = await sha('mq-sid:' + sid + ':' + (env.SID_PEPPER || ''));
    const u = await env.DB.prepare('SELECT * FROM users WHERE sid = ?').bind(sh).first();
    const now = Date.now();
    let created = false;
    if (!u) {
      if (!b.create) return out({ need_create: true }, 404);
      const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
      await env.DB.prepare('INSERT INTO users (sid, salt, pin, created) VALUES (?, ?, ?, ?)').bind(sh, salt, await pinHash(pin, salt), now).run();
      created = true;
    } else if (!u.pin) {  // 제작자가 PIN을 초기화한 계정: 새 PIN을 정하면 기록은 그대로 이어짐
      if (!b.create) return out({ need_create: true, reset: true }, 404);
      const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
      await env.DB.prepare('UPDATE users SET salt = ?, pin = ? WHERE sid = ?').bind(salt, await pinHash(pin, salt), sh).run();
    } else {
      if (await pinHash(pin, u.salt) !== u.pin) return out({ error: 'PIN이 맞지 않아요.' }, 401);
    }
    const tok = hex(crypto.getRandomValues(new Uint8Array(32)));
    await env.DB.batch([
      env.DB.prepare('INSERT INTO sessions (token, sid, created, last) VALUES (?, ?, ?, ?)').bind(await sha('tok:' + tok), sh, now, now),
      env.DB.prepare('INSERT OR IGNORE INTO daily (day, sid) VALUES (?, ?)').bind(kday(now), sh),
    ]);
    await track(env, created ? 'signup' : 'login');
    return out({ token: tok, created });
  }

  const me = await who(req, env);
  if (!me) return out({ error: '다시 로그인해 주세요.', relogin: true }, 401);

  if (p === '/notes' && req.method === 'GET') {
    const slug = url.searchParams.get('slug') || '';
    if (!/^[a-z0-9]{2,20}$/.test(slug)) return out({ error: '과목이 잘못됐어요.' }, 400);
    const r = await env.DB.prepare('SELECT data, updated FROM notes WHERE sid = ? AND slug = ?').bind(me.sid, slug).first();
    return out(r ? { data: JSON.parse(r.data), updated: r.updated } : { data: null, updated: 0 });
  }
  if (p === '/notes' && req.method === 'PUT') {
    const b = await body();
    const slug = String(b.slug || '');
    if (!/^[a-z0-9]{2,20}$/.test(slug) || typeof b.data !== 'object' || !b.data) return out({ error: '잘못된 요청' }, 400);
    const s = JSON.stringify(b.data);
    if (s.length > MAX) return out({ error: '기록이 너무 커요.' }, 413);
    const now = Date.now();
    if (isRun(slug)) {
      const base = Number.isFinite(b.base) ? b.base : Number.MAX_SAFE_INTEGER, t = Number.isFinite(b.base) ? Math.max(now, b.base + 1) : now;
      const w = await env.DB.prepare('INSERT INTO notes (sid, slug, data, updated) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(sid, slug) DO UPDATE SET data = excluded.data, updated = excluded.updated WHERE notes.updated <= ?5').bind(me.sid, slug, s, t, base).run();
      return w.meta && w.meta.changes === 0 ? out({ error: '다른 기기에서 먼저 저장했어요.' }, 409) : out({ updated: t });
    }
    await env.DB.batch([
      env.DB.prepare('INSERT INTO notes (sid, slug, data, updated) VALUES (?, ?, ?, ?) ON CONFLICT(sid, slug) DO UPDATE SET data = excluded.data, updated = excluded.updated').bind(me.sid, slug, s, now),
      putSum(env.DB, me.sid, slug, b.data, now),
    ]);
    await track(env, 'sync', slug);
    return out({ updated: now });
  }
  if (p === '/logout' && req.method === 'POST') {
    await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(me.th).run();
    return out({ ok: true });
  }
  if (p === '/pin' && req.method === 'POST') {
    const b = await body();
    const u = await env.DB.prepare('SELECT * FROM users WHERE sid = ?').bind(me.sid).first();
    if (!u || await pinHash(String(b.pin || ''), u.salt) !== u.pin) return out({ error: '지금 PIN이 맞지 않아요.' }, 401);
    if (!/^\d{4,8}$/.test(String(b.newPin || ''))) return out({ error: '새 PIN은 숫자 4~8자리예요.' }, 400);
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    await env.DB.prepare('UPDATE users SET salt = ?, pin = ? WHERE sid = ?').bind(salt, await pinHash(String(b.newPin), salt), me.sid).run();
    return out({ ok: true });
  }
  return out({ error: '지원하지 않는 요청' }, 405);
}
// ── 끝 ──

const LIMIT = { win: 10 * 60e3, n: 15, day: 80 };   // IP당 10분 15회 · 하루 80회 (Worker 인스턴스별, 최선 노력)
const seen = new Map();
const files = new Map();                           // 인스턴스 메모리 캐시 (색인 파일)

function limited(ip, n = LIMIT.n) {
  const now = Date.now(), a = (seen.get(ip) || []).filter(t => now - t < 864e5);
  if (a.filter(t => now - t < LIMIT.win).length >= n || a.length >= Math.max(LIMIT.day, n * 20)) return true;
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
  async fetch(req, env, ec) {
    const origin = req.headers.get('origin') || '';
    const allow = (env.ALLOW_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
    const ok = !allow.length || allow.includes(origin);
    const H = { 'access-control-allow-origin': ok ? (origin || '*') : allow[0], 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
      'access-control-allow-headers': 'content-type, authorization', 'content-type': 'application/json; charset=utf-8', vary: 'origin' };
    const out = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: H });
    if (req.method === 'OPTIONS') return new Response(null, { headers: H });
    if (req.method === 'GET' && new URL(req.url).pathname === '/health')
      return out({ ok: true, site: env.SITE || null, allow: env.ALLOW_ORIGIN || null, keys: Object.fromEntries(PROVIDERS.map(([id, has]) => [id, !!has(env)])), models: picked });
    if (new URL(req.url).pathname !== '/ask') {  // 마이노트 계정 동기화 (cloudflare/notes.js)
      if (!ok) return out({ error: '허용되지 않은 사이트' }, 403);
      if (limited('n:' + (req.headers.get('cf-connecting-ip') || '?'), 60)) return out({ error: '요청이 너무 많아요. 잠시 뒤에 다시 해 주세요.' }, 429);
      return (await notes(req, env, out)) || out({ error: '없는 경로' }, 404);
    }
    if (req.method !== 'POST') return out({ error: 'POST /ask 만 받습니다' }, 404);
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
    const sq = `${q} ${sel}`, extra = `${q.length < 25 && hist.length ? hist[hist.length - 1].q : ''} ${qsq}`;
    let hits, meta;
    try { ({ hits, meta } = await search(await getter(env, slug), sq, { k: 10, lecs, span: 1, extra })); }
    catch (e) { return out({ error: String(e.message || e) }, 502); }
    if (ec && ec.waitUntil) ec.waitUntil(track(env, 'ask', slug));  // 홍렌AI 질문 수(통계 페이지)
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
