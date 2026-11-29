#!/usr/bin/env python3
"""assemble.py 뒤에 실행: 복원본이 두 가지인 문항·복수 정답·원본 그림 없음 표시 (2026-11-30)"""
import json, pathlib, re
P = pathlib.Path(__file__).resolve().parents[1] / 'past.json'
D = json.loads(P.read_text())
NOTE = {
 '23-30': '복원본이 두 가지(30-1·30-2)인 문항입니다. 복원 담당자가 실제 출제본으로 본 30-1을 실었습니다(30-2는 같은 증례에서 clarithromycin·minocycline 고르기).',
 '23-31': '복원본이 두 가지(31-1·31-2)인 문항입니다. 31-1을 실었습니다(31-2는 같은 사진에서 편평 황색종과 지질이상의 관련을 묻는 형태, 답 ⑤).',
 '23-2Q-26': '복원본이 두 가지인 문항입니다. 첫 번째 복원본을 실었습니다.',
 '23-2Q-30': '복원본이 두 가지인 문항입니다. 첫 번째 복원본을 실었습니다.',
 '23-2Q-34': '복원본이 두 가지인 문항입니다. 첫 번째 복원본을 실었습니다.',
 '23-2Q-44': '복원본이 두 가지(44-1·44-2)인 문항입니다. 44-1을 실었습니다.',
 '23-2Q-28': '복원 해설에서 ①과 ② 모두 정답으로 보았습니다(답: ①, ②). 여기서는 ①로 채점합니다.',
 '23-2Q-32': '복원본에 선지가 4개만 남아 있습니다.',
 '23-2Q-10': '복원 답은 ②(MAST)입니다. 다만 비만세포에 붙어 있는 IgE를 보는 검사는 피부단자검사(⑤)이고 MAST는 혈청 특이 IgE 검사라 복원 답이 틀렸을 수 있습니다 — 2026 강의 자료로 확인 필요.',
 '21-25': '복원본에 ③·④ 선지가 같은 내용으로 남아 있습니다(원래 선지는 확인 못 함).',
}
MISS = '<div class="small" style="color:#b07a12">[그림 누락: 원본 복원 파일에도 그림이 없습니다]</div>'
PART = re.compile(r'\s*\.\.\.\(\d+부 중 \d+부까지 표시했습니다[^)]*\)\s*#[^—]*—\s*\d+/\d+부\s*')
for q in D:
    for f in ('stem', 'E', 'N'):
        q[f] = PART.sub('', q.get(f, ''))
    q['stem'] = q['stem'].replace('다른 복원자 추가 조건', '다른 복원본의 추가 조건')
    for k in q.get('keys', []):
        if k in NOTE and NOTE[k] not in q.get('N', ''):
            q['N'] = (q['N'] + ' · ' if q.get('N') else '') + NOTE[k]
    if '20-2Q-17' in q.get('keys', []) and '그림 누락' not in q['stem']:
        q['stem'] += MISS
P.write_text(json.dumps(D, ensure_ascii=False, indent=0))
print('post_fix ok')
