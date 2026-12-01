// 학습부 색인 검색 (브라우저 assets/ask.js와 cloudflare/ask-worker.js가 함께 쓴다)
// 색인 형식·토큰 규칙은 tools/ask_index.py와 같아야 한다.
//   meta.json {n,S,G,avgdl,dl[],lec{번호:{title,prof,ver}}} · t/NN.json {토큰:[조각,빈도,…]} · c/NN.json [[강의,소제목,본문],…]

export function tokens(s) {
  s = s.normalize('NFC').toLowerCase();
  const out = [];
  for (const m of s.matchAll(/[가-힣]+|[a-z0-9]+/g)) {
    const w = m[0];
    if (w[0] <= 'z') { if (w.length >= 2) out.push(w); }
    else for (let i = 0; i < w.length - 1; i++) out.push(w.slice(i, i + 2));
  }
  return out;
}

export function shard(t, S) {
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
export function pickTokens(q, extra = '') {
  const seen = new Set(), out = [];
  const add = (s, cap) => { for (const t of tokens(s)) { if (out.length >= cap) return; if (!STOP.has(t) && !seen.has(t)) { seen.add(t); out.push(t); } } };
  add(q, 14); add(extra, MAXT);
  return out;
}

export async function search(get, q, { k = 6, lecs = [], span = 0, extra = '' } = {}) {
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
