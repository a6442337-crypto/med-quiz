#!/usr/bin/env python3
"""교수님별 출제 스타일 태그(야마 / 선지 변형 / 발문 변형 / 탈마) — 반복·소폭·대폭(mode) 옆에 붙는 세부 태그.

  python3 tools/style.py <slug> [--pairs]     교수님별 판정·개수 출력 (--pairs: 문항 짝까지)

build.py가 빌드 때마다 data/<slug>/past.json으로 다시 계산해 페이지의 meta.ch[]에 tag·tcnt·twhy를 넣는다.
판정 규칙 (docs/variation-rules.md §2-1):
  같은 교수 파트의 기출을 해마다 비교한다. 문항마다 그보다 이른 해의 같은 파트 문항 중 가장 가까운 것과 짝짓는다.
  Y 야마      같은 문항이 다시 나옴(선지·정답 같음, 선지 순서만 바뀐 것 포함)
  S 선지 변형  발문(물음 부분) 유사도 ≥ 0.6, 선지는 바뀜
  B 발문 변형  같은 개념이지만 발문·증례까지 바뀜
  T 탈마      앞선 해에 같은 개념 문항이 없음 (키워드 TF-IDF 코사인 < 0.08 · 발문 유사도 < 0.45 · 선지 일치 < 0.4)
  교수님 태그: mode=repeat → 야마 / 비교 3쌍 미만 → 없음(판단 보류) / Y ≥ 50% → 야마 / T ≥ 50% → 탈마 /
              그 밖 → S와 B 중 많은 쪽(같으면 mode가 minor면 선지 변형, major면 발문 변형)
  직접 확인해 바꾸려면 meta.json ch[]에 "tag"(빈 문자열이면 태그 숨김)와 "tag_why"를 적는다 → 자동 판정보다 우선.
자동 판정은 글자·키워드 비교라 한영 표기가 다른 같은 개념(dysmetria↔겨냥이상)을 탈마로 볼 수 있다. 1차 판정으로 쓴다.
"""
import argparse, collections, difflib, json, math, re, sys, pathlib
TAG = re.compile(r'<[^>]+>')
JOSA = re.compile(r'(으로서|으로써|에서는|에게서|으로|에서|에게|까지|부터|보다|처럼|이며|이고|이다|하는|되는|된|한|은|는|이|가|을|를|의|에|와|과|도|로|만)$')
STOP = set('다음 것은 것을 것이 것으로 설명 설명으로 옳은 맞는 아닌 틀린 옳지 않은 가장 대한 관한 대해 경우 환자 다음과 같은 같다 고르시오 무엇인가 무엇 있는 없는 소견 내용 해당 다음중 적절한 적절하지 바르게 짝지어진 알맞은 모두 아래 보기 시행 결과 관련 해야 하는 이다 있다 없다 가능성 높은 낮은 경우에 위해'.split())
def plain(s): return TAG.sub(' ', s or '')
def toks(s):
    s = plain(s).lower(); out = []
    for w in re.findall(r'[a-z][a-z0-9\-]+|[가-힣]{2,}', s):
        if re.match('[가-힣]', w): w = JOSA.sub('', w)
        if len(w) >= 2 and w not in STOP: out.append(w)
    return out
nz = lambda s: re.sub(r'[\s\.,·()\-~]', '', plain(s)).lower()
def core(stem):
    t = plain(stem); i = t.rfind('?')
    return t[:i + 1] if i > 0 else t
def ssim(a, b): return difflib.SequenceMatcher(None, nz(core(a)), nz(core(b))).ratio()
def oov(a, b):
    A = {nz(x) for x in a}; B = {nz(x) for x in b}; return len(A & B) / max(1, max(len(A), len(B)))

TAGS = ('야마', '선지 변형', '발문 변형', '탈마')
KEY = dict(zip('YSBT', TAGS))


def _vectors(P):
    docs = {x['id']: collections.Counter(toks(x['stem'] + ' ' + ' '.join(x.get('o', [])))) for x in P}
    df = collections.Counter(w for d in docs.values() for w in d); N = len(P); vec = {}
    for k, d in docs.items():
        v = {w: c * math.log((N + 1) / (df[w] + 0.5)) for w, c in d.items()}
        nn = math.sqrt(sum(x * x for x in v.values())) or 1
        vec[k] = {w: x / nn for w, x in v.items()}
    return vec


def classify(meta, past):
    P = [x for x in past if not x.get('v') and x.get('t') != 's' and len(x.get('o', [])) >= 4 and x.get('y')]
    vec = _vectors(P)
    cos = lambda a, b: sum(x * vec[b].get(w, 0) for w, x in vec[a].items())
    at = lambda q: nz(q['o'][q['a']]) if isinstance(q.get('a'), int) and 0 <= q['a'] < len(q['o']) else None
    profs = {}
    for c in meta['ch']:
        profs.setdefault(c['prof'], set()).add(c['id'])
    res = {}
    for p, ids in profs.items():
        xs = [x for x in P if x['ch'] in ids]; pairs = []
        if xs:
            y0 = min(min(x['y']) for x in xs)
            for x in xs:
                ys = sorted(x['y'])
                for y in ys[1:]:  # 같은 문항(선지·정답 동일)이 다시 나온 해
                    pairs.append(dict(c='Y', y=y, n=x['id'], r=x['id']))
                if ys[0] == y0:
                    continue
                cands = [r for r in xs if min(r['y']) < ys[0]]
                sc = [(cos(x['id'], r['id']), ssim(x['stem'], r['stem']), oov(x['o'], r['o']), r) for r in cands]
                cv, s, o, r = max(sc, key=lambda t: (max(t[1], t[2]) >= 0.6, t[0] + 0.5 * max(t[1], t[2])))
                if cv < 0.08 and s < 0.45 and o < 0.4: k = 'T'
                elif s > 0.85 and o >= 0.8 and at(x) == at(r): k = 'Y'
                elif s >= 0.6: k = 'S'
                else: k = 'B'
                pairs.append(dict(c=k, y=ys[0], n=x['id'], r=r['id'], cos=round(cv, 2), s=round(s, 2), o=round(o, 2)))
        cnt = collections.Counter(x['c'] for x in pairs); t = len(pairs)
        mode = next(c['mode'] for c in meta['ch'] if c['prof'] == p)
        if mode == 'repeat': tag = '야마'
        elif t < 3: tag = None
        elif cnt['Y'] >= 0.5 * t: tag = '야마'
        else:
            if cnt['T'] >= 0.5 * t: tag = '탈마'
            elif cnt['S'] == cnt['B']: tag = '선지 변형' if mode == 'minor' else '발문 변형'
            else: tag = '선지 변형' if cnt['S'] > cnt['B'] else '발문 변형'
        res[p] = dict(tag=tag, cnt={k: cnt.get(k, 0) for k in 'YSBT'}, pairs=pairs)
    return res


KO = {'Y': '야마', 'S': '선지 변형', 'B': '발문 변형', 'T': '탈마'}


def apply(meta, past):
    """meta['ch'][]에 tag·tcnt·twhy를 채운다(수동 tag가 있으면 그대로)."""
    res = classify(meta, past)
    for c in meta['ch']:
        r = res.get(c['prof'], {'tag': None, 'cnt': {}})
        cnt = r['cnt']; t = sum(cnt.values())
        auto = (f"이전 연도와 비교 {t}건: " + ' · '.join(f"{KO[k]} {cnt.get(k, 0)}" for k in 'YSBT')) if t else '비교할 이전 연도 문항 없음'
        if 'tag' in c:
            c['twhy'] = c.get('tag_why') or auto
        else:
            c['tag'] = r['tag'] or ''
            c['twhy'] = auto + ('' if r['tag'] else ' → 판단 보류') + (' (반복 출제 교수님이라 야마)' if c['mode'] == 'repeat' else '')
        c['tcnt'] = cnt
    return meta


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('slug'); ap.add_argument('--pairs', action='store_true')
    a = ap.parse_args()
    d = pathlib.Path(__file__).resolve().parent.parent / 'data' / a.slug
    meta = json.loads((d / 'meta.json').read_text()); past = json.loads((d / 'past.json').read_text())
    res = classify(meta, past)
    manual = {c['prof']: c['tag'] for c in meta['ch'] if 'tag' in c}
    for p, r in res.items():
        tag = manual.get(p, r['tag']) or '(판단 보류)'
        print(f"{p:5} {tag:6}{' (수동)' if p in manual else ''}  " + ' · '.join(f"{KO[k]} {r['cnt'][k]}" for k in 'YSBT'))
        if a.pairs:
            for x in r['pairs']:
                print(f"    {KO[x['c']]:5} {x['n']} ← {x['r']}  cos={x.get('cos', '-')} s={x.get('s', '-')} o={x.get('o', '-')}")


if __name__ == '__main__':
    main()
