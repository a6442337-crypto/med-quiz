"""공통 함수: 설정·상태 파일 읽기/쓰기, 한국 날짜."""
import datetime as dt, json, pathlib, re
import yaml

R = pathlib.Path(__file__).resolve().parent.parent
KST = dt.timezone(dt.timedelta(hours=9))


# 옛한글(첫가끝 조합) 깨짐: 한글 문서에서 'ㅏ'가 아래아(ᆞ)로 입력된 글자(ᄍᆞᆨ→짝, ᄁᆞ→까),
# 가운뎃점 자리의 아래아(운영자ᆞ강사), 홀로 쓰인 첫소리(ᄀ·ᄂ 글머리)가 그대로 옮겨지면 웹에서 옛한글로 보인다.
# 학습부·복원 기출에서 글자를 가져오는 모든 곳(ask_index.clean, assemble, short)이 이 함수를 거치고,
# validate.py가 남은 조합형 자모(U+1100–11FF, A960–A97F, D7B0–D7FF)를 오류로 잡는다(2026-12-20).
_OLD_WORDS = {'어\u1104\u1160\u11ab': '어떤', '오\u115f\u119e\u11bb': '왔'}
_CHO_COMPAT = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
OLD_HANGUL_RE = re.compile('[\u1100-\u11ff\ua960-\ua97f\ud7b0-\ud7ff]')


def fix_old_hangul(text):
    import unicodedata
    if not OLD_HANGUL_RE.search(text):
        return text
    for a, b in _OLD_WORDS.items():
        text = text.replace(a, b)
    # 첫소리 + 아래아(+ 받침) → 첫소리 + ㅏ(+ 받침)
    text = re.sub('([\u1100-\u1112])\u119e', lambda m: m.group(1) + '\u1161', text)
    text = text.replace('\u119e', '·')  # 남은 아래아는 가운뎃점
    text = unicodedata.normalize('NFC', text)
    # 홀로 남은 현대 첫소리 → 호환 자모(ㄱ, ㄴ…)
    text = re.sub('[\u1100-\u1112](?![\u1161-\u11a7])', lambda m: _CHO_COMPAT[ord(m.group()) - 0x1100], text)
    return unicodedata.normalize('NFC', text)


def today_kst():
    return dt.datetime.now(KST).date()


def load_config():
    cfg = yaml.safe_load((R / 'config/subjects.yaml').read_text())
    cfg['go_live'] = str(cfg['go_live'])
    return cfg


def subject(cfg, key):
    """slug 또는 과목명/접두어/드라이브 표기로 과목 찾기."""
    for s in cfg['subjects']:
        if key in (s['slug'], s['name'], s['prefix'], *s['drive_names']):
            return s
    raise SystemExit(f'config/subjects.yaml에 없는 과목: {key}')


def in_subject(l, s):
    """시간표 칸 l이 과목 s의 기간 안인지. 학기(term)가 같고, 과목에 from·until이 있으면 그 날짜 안이어야 한다.
    1학기의 임상표현과진료(4월)와 임상표현1(8월)처럼 접두어(임표)와 학기가 모두 같은 과목을 나눈다(2026-12-29)."""
    return (l['term'] == s['term'] and str(s.get('from') or '') <= l['date']
            and l['date'] <= str(s.get('until') or '9999'))


def subject_keys(l, s):
    """시간표 칸 l에서 과목 s의 학습부 키 목록(시험 칸은 빈 목록)."""
    if l['red'] or not in_subject(l, s):
        return []
    return [k for k in l['keys'] if k['prefix'] == s['prefix']]


def lecture_prof(l, k, s):
    """강의 담당 교수. 시트에 이름이 읽히지 않는 칸은 config 과목의 profs(강의 번호 → 이름)로 채운다."""
    return l.get('prof') or (s.get('profs') or {}).get(k['num'])


def jload(path, default):
    p = R / path
    return json.loads(p.read_text()) if p.exists() else default


def jsave(path, obj):
    p = R / path
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, ensure_ascii=False, indent=1) + '\n')


_TIME_IN_TITLE = re.compile(r'\s*\(?\d{1,2}\s*:\s*\d{2}(?:\s*[~\-–]\s*\d{1,2}\s*:\s*\d{2})?\)?\s*')


def strip_time(title):
    """강의명에 붙은 수업 시간("… 13:30 ~ 15:30")을 뗀다(시간표 칸 글자가 그대로 들어온 경우, 사용자 요청 2026-12-18)"""
    t = _TIME_IN_TITLE.sub(' ', title or '')
    return re.sub(r'\s+', ' ', t).strip() or (title or '')
