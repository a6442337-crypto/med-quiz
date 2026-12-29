// 홈 「마이노트」: 과목별 오답·북마크·메모를 한곳에 모아 보기 (note.html)
// 기록: 이 기기의 localStorage(<slug>_wrong·_wrong_dyn·_bm·_memo·_dyn_keep). 로그인했으면 과목마다 계정 기록을 받아 최신 것을 보여 준다.
// 문항 내용: 과목별 <slug>/qbank.json (build.py가 만든다)
(async () => {
  const $ = id => document.getElementById(id);
  const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const CIR = '①②③④⑤⑥⑦';
  const jget = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
  const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } };
  const KEYS = ['wrong', 'wrong_dyn', 'bm', 'memo', 'dyn_keep', 'hist', 'exam_hist'];
  const local = slug => Object.fromEntries(KEYS.map(k => [k, jget(slug + '_' + k, null)]).filter(([, v]) => v != null));
  const S = window.MQS;
  const authed = !!(S && S.authed && S.authed());
  $('where').textContent = authed ? '· 내 계정 기록 · 과목 페이지에서 고친 내용이 여기에 모여요' : '· 이 기기에 저장된 기록 · 로그인하면 다른 기기 기록도 함께 보여요';

  const cards = (await Promise.all(D.subjects.map(s => fetch(`${s.slug}/card.json`, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null)))).filter(Boolean);
  // 과목별 기록 정하기: 로그인했으면 계정 기록(이 기기에 밀린 변경이 있으면 합침)
  const recs = await Promise.all(cards.map(async c => {
    let d = local(c.slug);
    if (authed) {
      const r = await S.fetchNotes(c.slug);
      if (r && r.data) {
        const m = jget('mq_sync_' + c.slug, {});
        if (m.dirty) d = S.merge(r.data, d);
        else if (r.updated > (m.at || 0)) {
          d = r.data;
          for (const k of KEYS) { if (d[k] != null) jset(c.slug + '_' + k, d[k]); else try { localStorage.removeItem(c.slug + '_' + k); } catch { } }
          jset('mq_sync_' + c.slug, { at: r.updated, dirty: false, t: Date.now() });
        }
      }
    }
    const w = new Set(d.wrong || []), wd = d.wrong_dyn || {}, dk = d.dyn_keep || {}, bm = new Set(d.bm || []), memo = d.memo || {};
    const ids = new Set([...w, ...bm, ...Object.keys(memo)]);
    return { c, w, wd, dk, bm, memo, ids, n: { w: w.size + Object.keys(wd).length, bm: bm.size, m: Object.keys(memo).length } };
  }));
  const have = recs.filter(r => r.ids.size || Object.keys(r.wd).length);
  if (!have.length) {
    $('sum').innerHTML = '';
    $('list').innerHTML = `<div class="empty">아직 모인 문제가 없어요.<br>과목 페이지에서 문제를 풀면 틀린 문제가, 북마크·메모를 하면 그 문항이 여기에 모여요.${authed ? '' : '<br>다른 기기에서 쓴 기록은 로그인하면 보여요.'}</div>`;
    return;
  }
  $('sum').innerHTML = `<div class="sum">${have.map(r => `<a href="${r.c.slug}/#note"><strong>${esc(r.c.name)}</strong>
<span class="n">오답 ${r.n.w} · 북마크 ${r.n.bm} · 메모 ${r.n.m}</span><span class="go2">이 과목 마이노트에서 다시 풀기 →</span></a>`).join('')}</div>`;

  // 문항 내용 불러오기
  const banks = Object.fromEntries(await Promise.all(have.map(async r => {
    const b = await fetch(`${r.c.slug}/qbank.json`, { cache: 'no-cache' }).then(x => x.ok ? x.json() : []).catch(() => []);
    return [r.c.slug, Object.fromEntries(b.map(q => [q.id, q]))];
  })));
  const items = [];
  for (const r of have) {
    const B = banks[r.c.slug] || {};
    for (const id of r.ids) {
      // 자동 생성 문항은 문제은행에 없으니 기록에 저장된 내용을 쓴다
      const dy = r.wd[id] || r.dk[id], q = B[id] || (dy && { ...dy, dyn: true, img: [] }); if (!q) continue;
      items.push({ r, q, w: r.w.has(id) || !!r.wd[id], bm: r.bm.has(id), memo: r.memo[id] || '' });
    }
    for (const [id, q] of Object.entries(r.wd)) if (!r.ids.has(id)) items.push({ r, q: { ...q, dyn: true, img: [] }, w: true, bm: false, memo: '' });
  }
  const kinds = [['all', '전체', items.length], ['w', '오답', items.filter(x => x.w).length], ['bm', '북마크', items.filter(x => x.bm).length], ['m', '메모', items.filter(x => x.memo).length]];
  let fk = 'all', fs = 'all', shown = 30;
  const draw = () => {
    $('bar').hidden = false;
    $('fk').innerHTML = kinds.map(([k, l, n]) => `<button type="button" data-k="${k}" class="${fk === k ? 'on' : ''}">${l}<b>${n}</b></button>`).join('');
    $('fs').innerHTML = [['all', '모든 과목']].concat(have.map(r => [r.c.slug, r.c.name])).map(([k, l]) => `<button type="button" data-s="${k}" class="${fs === k ? 'on' : ''}">${esc(l)}</button>`).join('');
    const L = items.filter(x => (fs === 'all' || x.r.c.slug === fs) && (fk === 'all' || (fk === 'w' && x.w) || (fk === 'bm' && x.bm) || (fk === 'm' && x.memo)));
    $('list').innerHTML = L.length ? L.slice(0, shown).map(card).join('') + (L.length > shown ? `<button type="button" class="more" id="more">더 보기 (${L.length - shown}문항 남음)</button>` : '') : '<div class="empty">조건에 맞는 문항이 없어요.</div>';
    $('fk').querySelectorAll('button').forEach(b => b.onclick = () => { fk = b.dataset.k; shown = 30; draw(); });
    $('fs').querySelectorAll('button').forEach(b => b.onclick = () => { fs = b.dataset.s; shown = 30; draw(); });
    const m = $('more'); if (m) m.onclick = () => { shown += 30; draw(); };
  };
  const okA = (q, i) => Array.isArray(q.a) ? q.a.includes(i) : i === q.a;
  const card = x => {
    const q = x.q, isS = q.t === 's' || !(q.o && q.o.length);
    const key = q.k ? `20${q.k.slice(0, 2)} #${q.k.slice(3)}` : (q.dyn ? '자동 생성 문항' : '');
    return `<article class="nq"><div class="hd"><span class="tag ts">${esc(x.r.c.name)}</span>${q.v || q.dyn ? `<span class="tag tv">${q.fa ? '형성평가' : '변형'}</span>` : ''}${Array.isArray(q.a) ? '<span class="tag tv">복수 정답</span>' : ''}${x.w ? '<span class="tag tw">오답</span>' : ''}${x.bm ? '<span class="tag tb">북마크</span>' : ''}${x.memo ? '<span class="tag tm">메모</span>' : ''}
<span>${esc(key)}${q.p ? ' · ' + esc(q.p) + ' 교수님' : ''}${q.g ? ' · ' + esc(q.g) : ''}</span></div>
<div class="stem">${q.stem || ''}</div>${(q.img || []).map(s => `<a class="im" href="${esc(s)}" target="_blank" rel="noopener" title="누르면 원래 크기로 보기"><img src="${esc(s)}" alt="문항 그림" loading="lazy"></a>`).join('')}
${isS ? '' : `<ol>${q.o.map((o, i) => `<li>${CIR[i]} ${esc(o)}</li>`).join('')}</ol>`}
<details><summary>정답·해설 보기</summary>${isS ? `<div class="ex"><b>모범답</b> ${esc(q.A)}</div>` : `<ol class="ans">${q.o.map((o, i) => `<li class="${okA(q, i) ? 'ok' : ''}">${CIR[i]} ${esc(o)}${okA(q, i) ? ' ✓' : ''}</li>`).join('')}</ol>`}
${q.E ? `<div class="ex">${esc(q.E)}</div>` : ''}${[...(q.cr || []).map(r => ['사진 출처: ' + r.t, r.u]), ...(q.orig || []).map(r => ['원본 사진 보기: ' + r.t, r.u])].map(([t, u]) => `<div class="ex"><a href="${esc(u)}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline">${esc(t)}</a></div>`).join('')}</details>
${x.memo ? `<div class="memo">${esc(x.memo)}</div>` : ''}
<div class="lnk"><a href="${x.r.c.slug}/#note">${esc(x.r.c.name)} 마이노트에서 풀기 →</a></div></article>`;
  };
  draw();
})();
