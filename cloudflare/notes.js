// 마이노트 계정 동기화 (학번 + PIN) — Cloudflare D1 (바인딩 이름 DB)
//   POST /auth   {sid, pin, create?}  → {token, created} | 404 {need_create} | 401 | 423(잠김)
//   GET  /notes?slug=…                → {data, updated}        (Authorization: Bearer <token>)
//   PUT  /notes  {slug, data}         → {updated}
//   POST /logout                      → {ok}
//   POST /pin    {pin, newPin}        → {ok}
// 저장: 학번은 SHA-256 해시(원문 저장 안 함), PIN은 사용자별 salt + PBKDF2, 토큰은 해시만 저장.
// 표는 처음 요청 때 자동으로 만든다(콘솔 작업 불필요).

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS users (sid TEXT PRIMARY KEY, salt TEXT NOT NULL, pin TEXT NOT NULL, created INTEGER, fails INTEGER DEFAULT 0, lock_until INTEGER DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, sid TEXT NOT NULL, created INTEGER, last INTEGER)',
  'CREATE TABLE IF NOT EXISTS notes (sid TEXT NOT NULL, slug TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER, PRIMARY KEY (sid, slug))',
];
let ready = false;
const TTL = 180 * 864e5;            // 로그인 유지 180일
const MAX = 400 * 1024;             // 과목 하나 기록 최대 400KB
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

async function pinHash(pin, salt) {
  const k = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  // 무료 플랜 CPU 한도(10ms) 때문에 반복 수는 작게 — 대신 실패 5회면 15분 잠금
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 5000 }, k, 256));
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
  if (Date.now() - r.last > 864e5) await env.DB.prepare('UPDATE sessions SET last = ? WHERE token = ?').bind(Date.now(), th).run();
  return { sid: r.sid, th };
}

// 반환값이 null이면 이 모듈이 다루지 않는 경로
export async function notes(req, env, out) {
  const url = new URL(req.url), p = url.pathname;
  if (!['/auth', '/notes', '/logout', '/pin'].includes(p)) return null;
  if (!env.DB) return out({ error: '계정 동기화 준비 중이에요(서버에 저장소가 아직 연결되지 않음).' }, 503);
  await init(env.DB);
  const body = async () => { try { return await req.json(); } catch { return {}; } };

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
    } else {
      if (u.lock_until > now) return out({ error: `PIN을 여러 번 틀려 잠겼어요. ${Math.ceil((u.lock_until - now) / 6e4)}분 뒤에 다시 해 주세요.` }, 423);
      if (await pinHash(pin, u.salt) !== u.pin) {
        const f = (u.fails || 0) + 1;
        await env.DB.prepare('UPDATE users SET fails = ?, lock_until = ? WHERE sid = ?').bind(f >= 5 ? 0 : f, f >= 5 ? now + 15 * 6e4 : 0, sh).run();
        return out({ error: f >= 5 ? 'PIN을 5번 틀려 15분 동안 잠겼어요.' : `PIN이 맞지 않아요. (${f}/5)` }, 401);
      }
      if (u.fails) await env.DB.prepare('UPDATE users SET fails = 0 WHERE sid = ?').bind(sh).run();
    }
    const tok = hex(crypto.getRandomValues(new Uint8Array(32)));
    await env.DB.prepare('INSERT INTO sessions (token, sid, created, last) VALUES (?, ?, ?, ?)').bind(await sha('tok:' + tok), sh, now, now).run();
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
    await env.DB.prepare('INSERT INTO notes (sid, slug, data, updated) VALUES (?, ?, ?, ?) ON CONFLICT(sid, slug) DO UPDATE SET data = excluded.data, updated = excluded.updated')
      .bind(me.sid, slug, s, now).run();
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
