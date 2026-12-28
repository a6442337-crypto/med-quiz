#!/usr/bin/env python3
"""시간표 시트(xlsx로 내보낸 파일)를 읽어 강의·시험·휴일·과목 시작일을 뽑는다.

시트는 Google Drive 커넥터의 download_file_content(exportMimeType=xlsx)로 받는다.
xlsx로 받아야 글자색(빨간 글씨=시험, 빨간 날짜=휴일)과 병합 셀이 남는다.

사용법
  python3 tools/timetable.py parse <시간표.xlsx> --title "v262_시간표_GY" [--today 2026-11-16]
      → state/timetable.json 갱신, 버전이 바뀌면 logs/timetable.log에 기록
  python3 tools/timetable.py lectures <slug>      과목 강의 목록(번호·날짜·강의명·교수)
  python3 tools/timetable.py subjects             과목별 시작일·종료일·시험일
"""
import argparse, datetime as dt, json, pathlib, re, sys
import openpyxl
from openpyxl.utils import column_index_from_string

R = pathlib.Path(__file__).resolve().parent.parent
OUT = R / 'state/timetable.json'
LOG = R / 'logs/timetable.log'
PERIODS = ['1', '2', '3', '4', '점심', '5', '6', '7', '8', '저녁']
RED = 'FFFF0000'
# 교시 시작·끝 시각(시트 B열과 같음). 재시 시각 표시에 쓴다
CLOCK = {'1': ('09:00', '09:50'), '2': ('10:00', '10:50'), '3': ('11:00', '11:50'), '4': ('12:00', '12:50'), '점심': ('13:00', '14:00'),
         '5': ('14:00', '14:50'), '6': ('15:00', '15:50'), '7': ('16:00', '16:50'), '8': ('17:00', '17:50'), '저녁': ('18:00', '19:00')}
RETAKE_RE = re.compile(r'(?<!중)재시(?!술)')   # "순환기학 재시"·"재시험" (강의명 "중재시술"은 아님)
sys.path.insert(0, str(R / 'tools'))
from common import load_config, today_kst, strip_time  # noqa: E402


def is_red(cell):
    c = cell.font.color if cell.font else None
    return c is not None and c.type == 'rgb' and str(c.rgb).upper() == RED


class Sheet:
    def __init__(self, ws):
        self.ws = ws
        self.span = {}
        for m in ws.merged_cells.ranges:
            self.span[(m.min_row, m.min_col)] = (m.max_row, m.max_col)

    def date(self, r, c):
        """날짜 셀 값. '=I232+1' 같은 수식은 직접 계산한다."""
        v = self.ws.cell(r, c).value
        if isinstance(v, dt.datetime):
            return v.date()
        if isinstance(v, (int, float)):  # 시트 날짜 serial
            return dt.date(1899, 12, 30) + dt.timedelta(days=int(v))
        if isinstance(v, str) and v.startswith('='):
            m = re.fullmatch(r'=\$?([A-Z]+)\$?(\d+)\s*([+-])\s*(\d+)', v.replace(' ', ''))
            if not m:
                raise ValueError(f'해석할 수 없는 날짜 수식 {v} (R{r}C{c})')
            base = self.date(int(m.group(2)), column_index_from_string(m.group(1)))
            n = int(m.group(4))
            return base + dt.timedelta(days=n if m.group(3) == '+' else -n)
        return None


# "감염3: …"뿐 아니라 한 강의를 둘로 나눈 "감염3-1: …", "감염3-2(기출): …"도 강의 3으로 읽는다(2026-12-15, 1학기 감염·정신·성장 강의가 빠지던 문제)
KEY_RE = re.compile(r'^([가-힣A-Za-z]+?)(\d+)(?:-\(?(\d+)\)?)?(?:\([^)]*\))?\s*:\s*(.*)$')
TIME_RE = re.compile(r'^\(?\d{1,2}:\d{2}(?:\s*[~-]\s*\d{1,2}:\d{2})?\)?$')


def parse_cell(text):
    """셀 텍스트 → {title, prof, dept, prefix, num, assignees, notes}"""
    lines = [l.strip() for l in text.split('\n') if l.strip()]
    out = {'title': '', 'prof': None, 'dept': None, 'keys': [], 'notes': []}
    rest = []
    for l in lines:
        k = KEY_RE.match(l)
        if k and not l.startswith('('):
            # "그룹장1: 김미현 / 그룹장5: 성민수" 처럼 한 줄에 여러 개가 있을 수 있다
            for part in re.split(r'\s*/\s*(?=[가-힣A-Za-z]+\d+(?:-\(?\d+\)?)?(?:\([^)]*\))?\s*:)', l):
                kk = KEY_RE.match(part)
                if kk:
                    pre, num = kk.group(1), int(kk.group(2))
                    names = [a.strip() for a in kk.group(4).split('/') if a.strip()]
                    old = next((x for x in out['keys'] if x['prefix'] == pre and x['num'] == num), None)
                    if old:  # 3-1·3-2처럼 같은 강의가 여러 줄이면 하나로 합친다
                        old['assignees'] += [a for a in names if a not in old['assignees']]
                    else:
                        out['keys'].append({'prefix': pre, 'num': num, 'assignees': names})
            continue
        if TIME_RE.match(l) and not rest:  # 강의명 앞의 "09:30" 같은 시각 줄은 강의명이 아니다
            continue
        if l.startswith('#'):
            out['notes'].append(l.lstrip('# ').strip())
            continue
        rest.append(l)
    # 교수: ① 한 줄 전체가 "(이름, Dept)"인 줄 ② 줄 끝의 "(이름, Dept)" ③ 닫는 괄호가 빠진 "(이름"
    #       쉼표 뒤가 영문 학과명이 아닌 괄호("외상(두부, 척추)")는 강의명의 일부로 본다.
    for i, l in enumerate(rest):
        m = re.fullmatch(r'\(([가-힣]{2,4}(?:\s*외\s*\d+명)?)(?:\s*,\s*([^)]*))?\)', l)
        if m and '그룹' not in l:
            out['prof'], out['dept'] = m.group(1), (m.group(2) or None)
            rest = rest[:i] + rest[i + 1:]
            break
    else:
        for i, l in enumerate(rest):
            m = (re.search(r'\s*\(([가-힣]{2,4})\s*,\s*([A-Za-z][^)]*)\)\s*$', l)
                 or re.search(r'\s*\(([가-힣]{2,4})\s*$', l))
            if m:
                out['prof'] = m.group(1)
                out['dept'] = m.group(2) if m.lastindex and m.lastindex > 1 else None
                rest[i] = l[:m.start()]
                break
    joined = '\n'.join(rest)
    out['title'] = strip_time(re.sub(r'\s+', ' ', joined.split('\n')[0] if joined else '').strip())
    if not out['title'] and rest:
        out['title'] = rest[0]
    return out


def parse_workbook(path):
    wb = openpyxl.load_workbook(path)
    ws = wb['시간표']
    sh = Sheet(ws)
    heads = [r for r in range(1, ws.max_row + 1)
             if isinstance(ws.cell(r, 1).value, str) and re.fullmatch(r'\d+주', ws.cell(r, 1).value.strip())]
    term = 0
    lectures, exams, holidays, weeks = [], [], [], []
    for r in heads:
        wk = int(ws.cell(r, 1).value.strip()[:-1])
        if wk == 1:
            term += 1
        monday = sh.date(r, 3)
        weeks.append({'term': term, 'week': wk, 'monday': monday.isoformat(), 'row': r})
        for c in range(3, 10):
            day = sh.date(r, c)
            # 날짜 칸이 다른 해로 잘못 적힌 경우(2026 1학기 7주 수~금이 2025로 적힘)는 그 주 월요일 기준으로 계산한다
            if day is None or not (0 <= (day - monday).days <= 6):
                day = monday + dt.timedelta(days=c - 3)
            if is_red(ws.cell(r, c)):
                holidays.append(day.isoformat())
            for i, per in enumerate(PERIODS):
                rr = r + 1 + i
                cell = ws.cell(rr, c)
                v = cell.value
                if not isinstance(v, str) or not v.strip():
                    continue
                end_r = sh.span.get((rr, c), (rr, c))[0]
                pers = PERIODS[i:i + (end_r - rr) + 1]
                info = parse_cell(v)
                rec = {'term': term, 'week': wk, 'date': day.isoformat(), 'periods': pers,
                       'title': info['title'], 'prof': info['prof'], 'keys': info['keys'],
                       'red': is_red(cell), 'raw': v.strip()}
                if rec['red']:
                    exams.append({'term': term, 'date': day.isoformat(), 'text': re.sub(r'\s+', ' ', v.strip())})
                lectures.append(rec)
    return lectures, exams, sorted(set(holidays)), weeks


def retake_of(lectures, s):
    """과목 재시 칸 "순환기학 재시" → {date, start, end}. 여러 칸이면 가장 이른 것."""
    c = [l for l in lectures if l['term'] == s['term'] and not l['keys'] and RETAKE_RE.search(l['raw'])
         and any(n in l['raw'] for n in s['exam_names'])]
    if not c:
        return None
    l = min(c, key=lambda l: (l['date'], PERIODS.index(l['periods'][0])))
    return {'date': l['date'], 'start': CLOCK[l['periods'][0]][0], 'end': CLOCK[l['periods'][-1]][1]}


def keep_retakes(data, prev, cfg):
    """전에 있던 재시 칸이 새 시트에서 사라지면 그대로 두고 경고한다(사용자가 확인해 준 일정, 2026-12-28).
    시트는 공식 시간표를 자동으로 다시 옮겨 적으므로, 손으로 적은 "재시" 글자가 지워지거나 "순환기학"만 남을 수 있다.
    아직 치르지 않은 재시만 해당하고, 날짜가 바뀐 재시(새 시트에 그 과목 재시 칸이 있음)는 새 시트를 따른다."""
    for s in cfg['subjects']:
        if retake_of(data['lectures'], s):
            continue
        for l in (prev or {}).get('lectures', []):
            if retake_of([l], s) is None or l['date'] < data['fetched']:   # 이미 지난 재시는 남기지 않는다
                continue
            print(f"⚠ 재시 칸이 새 시간표에 없음(전 일정을 그대로 둠): {s['name']} {l['date']} {'·'.join(l['periods'])}교시")
            data['lectures'] = [x for x in data['lectures']
                                if not (x['date'] == l['date'] and x['title'] in s['exam_names'] and set(x['periods']) & set(l['periods']))]
            data['lectures'].append(l)
            if l['red']:
                data['exams'].append({'term': l['term'], 'date': l['date'], 'text': re.sub(r'\s+', ' ', l['raw'])})


def subjects_summary(data, cfg):
    """과목별 시작일(그 과목 강의가 처음 나오는 날) · 마지막 강의일 · 시험일 · 재시(있을 때만)."""
    res = {}
    for s in cfg['subjects']:
        ls = [l for l in data['lectures'] if l['term'] == s['term'] and not l['red']
              and any(k['prefix'] == s['prefix'] for k in l['keys'])]
        ex = [e for e in data['exams'] if e['term'] == s['term']
              and any(n in e['text'] for n in s['exam_names']) and not RETAKE_RE.search(e['text'])]
        res[s['slug']] = {
            'name': s['name'],
            'start': min((l['date'] for l in ls), default=None),
            'last': max((l['date'] for l in ls), default=None),
            'exam': min((e['date'] for e in ex), default=None),
            'lectures': len({k['num'] for l in ls for k in l['keys'] if k['prefix'] == s['prefix']}),
        }
        rt = retake_of(data['lectures'], s)
        if rt:
            res[s['slug']]['retake'] = rt
    return res


def lectures_of(data, cfg, slug):
    s = next(x for x in cfg['subjects'] if x['slug'] == slug)
    out = {}
    for l in data['lectures']:
        if l['term'] != s['term'] or l['red']:
            continue
        for k in l['keys']:
            if k['prefix'] == s['prefix']:
                out.setdefault(k['num'], {'num': k['num'], 'date': l['date'], 'title': strip_time(l['title']), 'prof': l['prof']})
    return [out[k] for k in sorted(out)]


def unknown_prefixes(data, cfg):
    known = {s['prefix'] for s in cfg['subjects']} | set(cfg.get('ignore_prefixes', []))
    cur = max(l['term'] for l in data['lectures'])
    return sorted({k['prefix'] for l in data['lectures'] if l['term'] == cur for k in l['keys']} - known)


def main():
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest='cmd', required=True)
    p = sp.add_parser('parse'); p.add_argument('xlsx'); p.add_argument('--title', required=True)
    p.add_argument('--today')
    p = sp.add_parser('lectures'); p.add_argument('slug')
    sp.add_parser('subjects')
    a = ap.parse_args()
    cfg = load_config()
    if a.cmd == 'parse':
        lectures, exams, holidays, weeks = parse_workbook(a.xlsx)
        m = re.match(r'v(\d+)', a.title)
        data = {'title': a.title, 'version': int(m.group(1)) if m else None,
                'fetched': a.today or today_kst().isoformat(),
                'weeks': weeks, 'holidays': holidays, 'exams': exams, 'lectures': lectures}
        prev = json.loads(OUT.read_text()) if OUT.exists() else None
        keep_retakes(data, prev, cfg)
        data['subjects'] = subjects_summary(data, cfg)
        # 제목(버전)은 그대로인데 재시 칸만 바뀌는 일이 있다(2026-12-28 v295) → 이때도 기록·커밋한다
        rts = lambda d: {k: v['retake'] for k, v in (d or {}).get('subjects', {}).items() if v.get('retake')}
        rt_changed = bool(prev) and rts(prev) != rts(data)
        OUT.parent.mkdir(exist_ok=True); LOG.parent.mkdir(exist_ok=True)
        OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1))
        if not prev or prev.get('title') != data['title'] or rt_changed:
            changes = []
            if prev:
                for k, v in data['subjects'].items():
                    o = prev.get('subjects', {}).get(k)
                    if o and (o['start'], o['exam']) != (v['start'], v['exam']):
                        changes.append(f"{v['name']} 시작 {o['start']}→{v['start']} 시험 {o['exam']}→{v['exam']}")
            if rt_changed:
                f = lambda r: f"{r['date']} {r['start']}" if r else '없음'
                a_, b_ = rts(prev), rts(data)
                changes += [f"{data['subjects'][k]['name']} 재시 {f(a_.get(k))}→{f(b_.get(k))}" for k in data['subjects'] if a_.get(k) != b_.get(k)]
            # 강의 목록(번호 → 강의명·교수)이 바뀐 과목: 사이트 데이터의 강의 번호를 옮겨야 할 수 있다(2026-12-11 근골격학 v281)
            relist = []
            if prev:
                for sc in cfg['subjects']:
                    o = {l['num']: (l['title'], l['prof']) for l in lectures_of(prev, cfg, sc['slug'])}
                    n = {l['num']: (l['title'], l['prof']) for l in lectures_of(data, cfg, sc['slug'])}
                    if o and o != n:
                        diff = [f"{k:02d} {o.get(k, ('없음',))[0]}→{n.get(k, ('없음',))[0]}"
                                for k in sorted(set(o) | set(n)) if o.get(k) != n.get(k)]
                        relist.append(sc['name'])
                        print(f"⚠ 강의 목록 변경: {sc['name']} ({sc['slug']}) 강의 {len(o)}→{len(n)}개 · " + ', '.join(diff))
                if relist:
                    changes.append('강의 목록 변경 ' + '·'.join(relist))
            line = f"{data['fetched']}  {prev['title'] if prev else '(처음)'} → {data['title']}"
            if changes:
                line += '  | ' + '; '.join(changes)
            with LOG.open('a') as f:
                f.write(line + '\n')
            print('버전 변경 기록:', line)
        else:
            print('버전 그대로:', data['title'])
        unk = unknown_prefixes(data, cfg)
        if unk:
            print('⚠ config/subjects.yaml에 없는 접두어:', ', '.join(unk))
        print(f"강의 {len(lectures)}개 · 시험 {len(exams)}개 · 휴일 {len(holidays)}일")
    elif a.cmd == 'subjects':
        data = json.loads(OUT.read_text())
        for k, v in subjects_summary(data, cfg).items():
            print(f"{k:9} {v['name']:12} 시작 {v['start']}  마지막강의 {v['last']}  시험 {v['exam']}  강의 {v['lectures']}개"
                  + (f"  재시 {v['retake']['date']} {v['retake']['start']}" if v.get('retake') else ''))
    elif a.cmd == 'lectures':
        data = json.loads(OUT.read_text())
        for l in lectures_of(data, cfg, a.slug):
            print(f"{l['num']:02d}  {l['date']}  {l['title']}  ({l['prof']})")


if __name__ == '__main__':
    main()
