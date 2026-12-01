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

// get(상대경로) → JSON.  lecs: 우선할 강의 번호(현재 문항의 근거 강의) → 점수 1.3배
export async function search(get, q, { k = 6, lecs = [] } = {}) {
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
