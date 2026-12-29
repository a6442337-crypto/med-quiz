// 학번 + PIN 로그인 → 마이노트(오답·북마크·메모·풀이 기록·시험 기록)를 계정에 동기화
// 서버: cloudflare/notes.js (홍렌AI와 같은 Worker). 로그인하지 않으면 지금처럼 이 브라우저에만 저장.
// quiz.html의 LS.set이 MQS.dirty(키)를 불러 변경을 알려 준다.
(() => {
  const W = ((D.sync && D.sync.worker) || '').replace(/\/$/, '');
  const btn = document.getElementById('loginbtn');
  if (!W || !btn) return;
  btn.hidden = false;
  const KEYS = ['wrong', 'wrong_dyn', 'bm', 'memo', 'dyn_keep', 'hist', 'exam_hist'];
  // 홈(과목 없음)에서는 로그인·로그아웃만, 동기화는 과목 페이지에서
  const slug = (typeof M !== 'undefined' && M.slug) || null, AK = 'mq_auth', MK = 'mq_sync_' + slug;
  const jget = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
  const jset = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { } };
  const auth = () => jget(AK, null), meta = () => jget(MK, {});
  const read = () => Object.fromEntries(KEYS.map(k => [k, jget(slug + '_' + k, null)]).filter(([, v]) => v != null));
  const write = d => KEYS.forEach(k => jset(slug + '_' + k, d[k] ?? null));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  async function api(path, opt = {}) {
    const a = auth();
    const r = await fetch(W + path, { ...opt, headers: { 'content-type': 'application/json', ...(a ? { authorization: 'Bearer ' + a.token } : {}) } });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && j.relogin) { jset(AK, null); paint(); }
    return { ok: r.ok, status: r.status, j };
  }

  // 두 기록 합치기(로그인할 때·밀린 변경이 있을 때): 목록은 합집합, 메모는 이 기기 우선, 풀이 기록은 큰 값
  function merge(srv, loc) {
    const o = { ...srv };
    for (const k of KEYS) {
      const a = srv[k], b = loc[k];
      if (b == null) continue;
      if (a == null) { o[k] = b; continue; }
      if (k === 'wrong' || k === 'bm') o[k] = [...new Set([...a, ...b])];
      else if (k === 'exam_hist') { const s = new Set(a.map(x => JSON.stringify(x))); o[k] = [...a, ...b.filter(x => !s.has(JSON.stringify(x)))].slice(-100); }
      else if (k === 'hist') { o[k] = { ...a }; for (const [id, v] of Object.entries(b)) { const w = o[k][id]; o[k][id] = w ? w.map((x, i) => Math.max(x, v[i] || 0)) : v; } }
      else o[k] = { ...a, ...b };  // wrong_dyn, memo, dyn_keep
    }
    return o;
  }

  let timer = null, busy = false;
  async function push() {
    clearTimeout(timer); timer = null;
    if (!slug || !auth() || busy) return;
    busy = true;
    try {
      const r = await api('/notes', { method: 'PUT', body: JSON.stringify({ slug, data: read() }) });
      if (r.ok) jset(MK, { at: r.j.updated, dirty: false, t: Date.now() });
    } catch { } finally { busy = false; paint(); }
  }
  // 페이지 시작·로그인 직후: 서버와 맞춘다. 이 기기 기록이 바뀌면 화면을 다시 불러온다.
  async function pull(first) {
    if (!slug || !auth()) return;
    let r;
    try { r = await api('/notes?slug=' + slug); } catch { return; }
    if (!r.ok) return paint(r.j.error);
    const loc = read(), m = meta(), srv = r.j.data;
    let next;
    if (!srv) next = loc;
    else if (first || m.dirty) next = merge(srv, loc);
    else if (r.j.updated > (m.at || 0)) next = srv;
    else next = loc;
    if (!same(next, loc)) write(next);
    if (!srv || !same(next, srv)) await push(); else jset(MK, { at: r.j.updated, dirty: false, t: Date.now() });
    if (!same(next, loc)) location.reload();
    paint();
  }
  window.MQS = {
    // 마이노트 모아보기(note.html)용: 로그인 여부, 과목별 서버 기록, 합치기
    authed: () => !!auth(),
    merge,
    async fetchNotes(sl) { try { const r = await api('/notes?slug=' + sl); return r.ok ? r.j : null; } catch { return null; } },
    dirty(k) {
      if (!slug || !auth() || !KEYS.includes(k)) return;
      jset(MK, { ...meta(), dirty: true });
      clearTimeout(timer); timer = setTimeout(push, 1500);
    },
  };
  // 창을 닫거나 다른 앱으로 갈 때 밀린 변경을 보낸다
  const flush = () => {
    if (!slug || !auth() || !meta().dirty) return;
    try { fetch(W + '/notes', { method: 'PUT', keepalive: true, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + auth().token }, body: JSON.stringify({ slug, data: read() }) }); } catch { }
  };
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

  function paint(err) {
    const a = auth();
    btn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span>' + esc(a ? a.label : '로그인') + '</span>';
    btn.setAttribute('aria-label', a ? a.label + ' 계정' : '로그인');
    btn.classList.toggle('on', !!a);
    btn.title = a ? '로그인됨 · 마이노트 동기화' : '학번으로 로그인하면 마이노트가 기기 사이에 동기화돼요';
    const e = document.querySelector('#acct .err'); if (e && err) e.textContent = err;
  }

  const CSS = `#acct{position:fixed;inset:0;z-index:70;background:rgba(23,23,25,.45);display:flex;align-items:flex-start;justify-content:center;padding:90px 16px 16px}
#acct[hidden]{display:none}#acct .acbox{background:var(--cFFFFFF,#fff);border-radius:14px;width:min(380px,100%);padding:20px;box-shadow:0 12px 40px rgba(20,30,60,.2)}
#acct h3{margin:0 0 6px;font-size:18px}#acct p{margin:0 0 12px;font-size:13.5px;color:var(--mute,#5A5D66);line-height:1.55}
#acct label{display:block;font-size:13px;font-weight:700;margin:10px 0 4px;color:var(--sub,#3D4150)}
#acct,#acct input,#acct button{font-family:inherit}#acct input{width:100%;font:inherit;font-size:16px;border:1px solid var(--line2,#E1E4EA);border-radius:10px;padding:10px 12px}#acct input::placeholder{font-family:inherit}
#acct .acrow{display:flex;gap:8px;margin-top:16px}#acct .acrow button{flex:1;display:block;text-align:center;justify-content:center;border-radius:10px;padding:11px;font-weight:700;border:1px solid var(--line2,#E1E4EA);background:var(--cFFFFFF,#fff)}
#acct .acrow .pri{background:var(--pri,#1E5EEB);border-color:var(--pri,#1E5EEB);color:#fff}#acct .err{color:var(--bad,#C2410C);font-size:13px;min-height:18px;margin-top:8px}
#acct .who{font-size:16px;font-weight:800;margin:4px 0 2px}`;

  function modal() {
    let m = document.getElementById('acct');
    if (!m) {
      const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
      m = document.createElement('div'); m.id = 'acct'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
      m.onclick = e => { if (e.target === m) m.hidden = true; };
      m.addEventListener('keydown', e => { if (e.key === 'Escape') m.hidden = true; });
      document.body.appendChild(m);
    }
    const a = auth();
    if (a) {
      const t = meta().t;
      m.innerHTML = `<div class="acbox"><h3>내 계정</h3><div class="who">${esc(a.label)}</div>
<p>오답노트·북마크·메모·풀이 기록이 이 계정에 저장돼 다른 기기에서도 이어서 볼 수 있어요.${t ? `<br>마지막 동기화 ${new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}</p>
<div class="acrow"><button type="button" class="sync">지금 동기화</button><button type="button" class="out">로그아웃</button></div>
<div class="err"></div><p style="margin-top:10px">PIN을 잊으면 제작자 권홍록에게 알려 주세요.</p></div>`;
      m.querySelector('.sync').onclick = async () => { await pull(false); await push(); modal(); };
      m.querySelector('.out').onclick = async () => {
        if (meta().dirty) await push();
        try { await api('/logout', { method: 'POST' }); } catch { }
        jset(AK, null); m.hidden = true; paint();
      };
    } else {
      m.innerHTML = `<form class="acbox"><h3>로그인</h3>
<p>학번과 PIN으로 로그인하면 오답노트·북마크·메모·풀이 기록이 기기 사이에 동기화돼요. 처음이면 사용할 PIN(숫자 4~8자리)을 정하면 계정이 만들어져요.</p>
<label for="ac-sid">학번</label><input id="ac-sid" inputmode="numeric" autocomplete="username" maxlength="12" placeholder="예) 20224165" required>
<label for="ac-pin">PIN</label><input id="ac-pin" type="password" inputmode="numeric" autocomplete="current-password" maxlength="8" placeholder="숫자 4~8자리" required>
<div class="new" hidden><label for="ac-pin2">PIN 확인</label><input id="ac-pin2" type="password" inputmode="numeric" autocomplete="new-password" maxlength="8" placeholder="PIN을 한 번 더"></div>
<div class="err" aria-live="polite"></div>
<div class="acrow"><button type="button" class="cancel">닫기</button><button class="pri acgo">로그인</button></div></form>`;
      const f = m.querySelector('form'), err = m.querySelector('.err'), nw = m.querySelector('.new'), go = m.querySelector('.acgo');
      m.querySelector('.cancel').onclick = () => { m.hidden = true; };
      f.onsubmit = async e => {
        e.preventDefault();
        const sid = m.querySelector('#ac-sid').value.replace(/\D/g, ''), pin = m.querySelector('#ac-pin').value;
        const create = !nw.hidden;
        if (create && pin !== m.querySelector('#ac-pin2').value) { err.textContent = 'PIN 확인이 달라요.'; return; }
        go.disabled = true; err.textContent = '';
        let r;
        try { r = await api('/auth', { method: 'POST', body: JSON.stringify({ sid, pin, create }) }); }
        catch { err.textContent = '서버에 연결하지 못했어요.'; go.disabled = false; return; }
        go.disabled = false;
        if (r.status === 404 && r.j.need_create) {
          nw.hidden = false; go.textContent = '계정 만들기';
          if (r.j.reset) go.textContent = '새 PIN으로 바꾸기';
          err.textContent = r.j.reset ? 'PIN이 초기화된 계정이에요. 방금 넣은 PIN을 한 번 더 입력하면 새 PIN이 돼요(기록은 그대로예요).'
            : '처음 로그인하는 학번이에요. PIN을 한 번 더 입력하면 이 PIN으로 계정을 만들어요.';
          m.querySelector('#ac-pin2').focus(); return;
        }
        if (!r.ok) { err.textContent = r.j.error || '로그인하지 못했어요.'; return; }
        jset(AK, { token: r.j.token, label: sid });
        m.hidden = true; paint();
        await pull(true);
      };
    }
    m.hidden = false;
    const i = m.querySelector('input'); if (i) i.focus();
  }
  btn.onclick = modal;
  paint();
  pull(false);
})();
