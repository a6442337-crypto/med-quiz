# 임상표현2 (cp2) — 25 학습부 기준 제작 중간저장 (2026-12-04 20:50)

`과목: 임상표현2 (25 기준)` → AUTOMATION.md 3단계 + 3-13. 이 브랜치(wip/cp2-…)는 중간저장용이며 PR을 열지 않았다.
이어서 할 때는 새 브랜치 `auto/cp2-<날짜>`를 origin/main에서 만들고 이 폴더(data/cp2/work)를 가져가 작업한다.

## 시간표 (v274)
- 2026-12-28 ~ 12-31, 시험 2027-01-04, 강의 21개(01~10 기침, 11~21 쇼크). `python3 tools/timetable.py lectures cp2`

## 수집한 기출 (학과 드라이브 dept)
| 연도 | 파일 id | 상태 |
|---|---|---|
| 2025 | 복원 해설 hwp `1Vpyl3bjieeEP422a0xJ1wPdaVL0vpaw1` | **읽기 실패**(drive-mcp "Too many subrequests" 3회). PDF `1I_-5msadBdiZTHMZcaqi7nZidmtlydS6`는 73MB로 변환 불가 |
| 2025 | 복원 수합 hwp `18clFdw5KdBp5TRZaEnZT4-tu1qVBr3OV` | 읽음(1부). 문항 40개, **답 없음**, 교수 표기 일부(OOO). 그림 #1~#11 이 파일에서 받기 |
| 2024 | — | 드라이브에 없음 |
| 2023 | 복원해설 hwp `15P2YUOm46RVkksqQ2bN4X8DdzHceu-qu` | 1부 → `x2023p1.json`(1~27번, 11번은 11-1/11-2로 누락 → 손으로 추가, 답 ③ 문성표 '저혈압 원인 감별 bedside 초음파'). 2부(28~45번)는 대화로 들어와 아직 extra.json에 안 옮김 |
| 2022 | 기침균인간 복원해설 ver1.1 hwp `1PzHjDXqHey7CAaHAxxw0EIRUoM9q28M2` | `x2022.json`(1~23, 22·23 한순미 서술형) |
| 2021 | 임상표현기침 복원 ver1.0 hwp `1d6H5lVJ0M5z3YQioBG2V51QVtj9_SYKc` | `x2021.json`(1~24, 9~24 교수 표기는 해설 내용으로 붙임) |
| 2020 | — | 드라이브에서 못 찾음 |

### 2023 2부 본 문항 (extra.json에 넣을 것)
28 전용현 ① 근육 기능 / 29 전용현 ⑤ innervation / 30 최석 ④(옳지 않은 것 고르는 문제로 보임) 기침반사 / 31 최석 ④ cough reflex phase /
32 기영재 ① 폐부종 정수압(그림 #103) / 33 기영재 ④ 이뇨제(그림 #110) / 34 이준형 ③ PPI / 35 복원 실패 /
36 윤성호 촉진 ②·④ 복수 답 / 37 윤성호 ⑤ 좌측 기관편위(그림 #120) / 38 서준원 ① 항생제(사진 없음, 2022 #14 그림 #50) /
39 서준원 ⑤ 대증치료 / 40 최석 ① 정맥 환류(선지 4개) / 41 안영준 주관식 '산소' / 42 안영준 서술 / 43·44·45 한순미 서술

### 2025 문항 교수·잠정 답 (25 학습부로 확인 전)
01 김진화 ② / 02-1(=02-2) 김진화 ① 스테로이드 투여력 / 03 이준형 ③ / 04 이준형 ④ / 05 기영재 ①(그림 #11) / 06 기영재 ② /
07 전용현 ① / 08 전용현 ⑤ / 09 윤성호 ① / 10 윤성호 ④?(그림 #8, 확인 필요) / 11 서준원 ① / 12 서준원 ③ / 13 서준원 ②(그림 #9) / 14 서준원 ③(그림 #10) /
15 선경훈 ④ / 16 선경훈 ⑤ / 17 선경훈? ③ / 18 선경훈 ④ / 19 선경훈 ② / 20 선경훈 ① / 21 오정현 ② / 22 오정현 ③ /
23-1 김비오 ① / 23-2 김비오 ① / 24 김비오 ① / 25 김윤신 ②?(확인) / 26 김윤신 ⑤?(확인) / 27 나용섭 ①(그림 #1) / 28 나용섭 ④(그림 #2) /
29 나용섭 ③ / 30 나용섭 ⑤(그림 #3) / 31 최석 ② / 32 최석 ① / 33 ?(신경성 ⑤, 교수 확인) / 34 문성표? ② 심장성(긴장성 기흉을 심장성으로 분류, 그림 #4·#5) /
35 주관식 anaphylactic(그림 #6) / 36 주관식 hypovolemic(그림 #7) / 37 안영준 서술 / 38~40 한순미 서술
- 복원 답(ra)이 없으므로 N에 "2025 복원 해설을 읽지 못해 25 학습부 기준으로 답을 정함" 표기.

## 교수 매핑 (2026 담당으로 옮겨 싣기 — notes·리포트에 명시)
전용현 → 정윤영(강의 01 해부) · 전제열 → 최석(02 생리) · 나용섭 → 문도식(05 호흡기) · 오정현 → 최지윤(10 상기도) · 정재한 → 선경훈(17 폐쇄성 쇼크)

## 2026 강의 ← 25 학습부 (검안 파일 id)
01 정윤영 해부 ← 기침05 `1kUApYX8r6DUUAnGm6i4DUmZL-Qb2i2hM`
02 최석 생리 ← 기침06 `1Q0UzjkiGaB5OWEo8ac8vHI0tBN3yI9lp`
03 윤성호 신체진찰 ← 기침01 `1EeetOhR6Q7bYadxXO7JYZqZVOBnVZPMI`
04 서준원 기침의 원인 ← 기침08 `1xc0qNWX5-fKDcaNyjkOTC6myNDW6Dbwf`
05 문도식 호흡기 ← 기침07 `1GxnlzcD1cQHXHdqcA9yr1FbBAFaz-yMf` (+ 기침10 PBL `1JVxi9FA4bBvJLngNk1z-3LXzOuULWrB4`)
06 기영재 심혈관 ← 기침04 `12JqK2U6kMtjuiA1bioWFACRnni_35X2q`(hwpx)
07 이준형 소화기 ← 기침02 `154FCZQ49DgF5ilwVopj425p2CJOGZbmj` (pdf `17cMQ3MRhxJ_k--mNlerDa6_zsUKvFAtM`)
08 한순미 ← 기침09 `1vvTKVZIHN6akI09hWyFFPZURbh0AAlaf`
09 문도식 과정형성평가 ← 기침10 PBL(위)
10 최지윤 상기도 ← 기침03 `1Sj5rgNx8y48i0j7NUUIctOr4oWicKsPn`(hwpx)
11 김진화 부신성 ← 저혈압02 `174a8xLd3f_WKD7O6PzQ7udG5tZJKtTbO`
12 최석 순환생리 ← 저혈압04 `1JjYzywcgNuUim_nGoe9NHPxtSaIh0aGU`(hwpx)
13 문성표 쇼크 분류 ← 저혈압07 `1pRz5bbNnpzlwsUCeqj-LLif76-IGEK-X`
14 김윤신 혈압의 인문학 ← 저혈압05 `11KAzRbYmp5RRFYZ_awUYPw9cvpuBOWkh`
15 안영준 프로페셔널리즘 ← 저혈압06 `1rTNd08tk7AV118ptCqDaOGC5R4cpXYdf`
16 서준원 패혈성 ← 저혈압08 `1cM5184gKpDYqqbRF2FIpW7OlS79HJicc`
17·19 선경훈 저혈량·폐쇄·아나필락시스 ← 저혈압09 `1kw1m3Ck09riVdgaJofIEBsChH6S9chvj`
18 기영재 심장성 ← 저혈압01 `1hO8KQEM9CtsA0rLaWxrQel1G6Dq3zCjO`
20 김비오 신경성 ← 저혈압03 `1ZG7l3xDvbPeyPtbniu6QLQMTJO6JTyVz`
21 문성표 심맨 ← 저혈압10 검안2 `1e5srSwsLDlmopGVkU42wXVvA7NB7_7TN`
- 과목설명회: `1SrzN3q7Zzq1Zco0JuecTcijG6U-jonYP`, `1BSzIUzFFWtQcVVXXeb4CHqwPqmR6h9jx`

## 남은 일
1. extra.json(2023 2부·2023 #11·2025 전체) 작성 → 교수 매핑 적용한 all.json
2. chapters.json(2026 교수 16분) → compare_years → assemble → short.py(주관식)
3. 25 학습부 20개 읽고 정답 검증(vb:"25학습부", B 형식은 3-13), 홍렌AI 색인(--ver 25검안), 요약표 21개
4. 그림 받기(2025 수합 #1~#11, 2023·2022·2021 해설 그림)
5. 변형문제, meta·trends·리포트, validate/build/smoke, PR·머지


## 2026-12-05 01:xx 진행 상황 (브랜치 wip/cp2-20261205)
- 2025 복원 해설은 다시 시도해도 같은 서버 오류 → 수합 문항에 25 학습부·이전 기출로 답을 정함(N에 표시).
- extra.json(2023 #11·28~40, 2025 객관식) · short_extra.json(주관식 11개) · chapters.json(교수 15분, 매핑 반영) 작성 → assemble(--rel-years 2020) → short.py → scripts/fix_cp2.py 순서로 data/cp2/past.json 112문항(객관식 102·주관식 10).
- 그림 36장 cp2/figs/*.jpg (누락 0).
- 25 학습부로 검증 완료: 강의 01·02·03·04·05·06·16·18 해당 54문항 (verify_cp2.json). 노트는 work/notes/lecNN.txt(홍렌AI 색인·요약표 재료).
- 남은 25 학습부: 07 이준형(기침02) · 08 한순미(기침09) · 10 최지윤(기침03) · 11 김진화(저혈압02) · 12 최석(저혈압04) · 13·21 문성표(저혈압07·10) · 14 김윤신(저혈압05) · 15 안영준(저혈압06) · 17·19 선경훈(저혈압09) · 20 김비오(저혈압03)
- 다시 돌리는 순서: python3 scripts/extra_cp2.py → (all.json은 x*.json에 교수 매핑 MAP 적용해 합침) → assemble → short.py → scripts/fix_cp2.py
- 그다음: ask_index add(--ver 25검안), 요약표 21개, variants, meta/trends/report, validate·build·smoke, PR·머지

## 2026-12-05 02:xx 진행 상황 (브랜치 wip/cp2-20261205b)
- 남은 25 학습부 11개(07·08·10·11·12·13·14·15·17·19·20·21) 모두 읽고 112문항 전부 25 학습부 검증(verify_cp2.json). 21-19는 ⑤→④(22검 LPRD), 23-04는 순환생리 그룹으로 이동.
- 노트 work/notes/lec01~21 완성(09는 05와 같은 PBL이라 lec05에 포함). 다음: ask_index, 요약표, variants, meta/trends/report, build·PR.

## 2026-12-05 완료 — auto/cp2-20261205 PR로 머지(요약표 21개 포함). 26 학습부가 올라오면 5단계 재검증.
