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
export async function track(env, kind, slug = '') {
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
export async function notes(req, env, out) {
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
