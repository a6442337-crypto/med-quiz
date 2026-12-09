# 본과 2학년 기출 퀴즈

과목별 최근 5개년 복원 기출과, 교수님별 출제 경향에 맞춘 예상 변형 문항을 푸는 정적 사이트입니다(GitHub Pages, `main` 브랜치 루트).
새 과목은 시간표상 과목 시작일에 예약 작업이 만들어 Pull Request로 올립니다. 작업 순서는 [AUTOMATION.md](AUTOMATION.md)를 보세요.

- 홈 `index.html`: 과목 선택. 과목 카드는 각 `<slug>/card.json`을 읽어 그립니다.
- 과목 퀴즈 `<slug>/index.html` (UI: 홍렌의 서재): 상단 탭 — 「문제 풀기」(검색·오늘의 문제·교수님/연도/종류/형식 설정, 학습 모드는 선지를 고른 뒤 '정답 확인', 시험 모드 켜면 셀프 시험) · 「시험보기」(실전 모의시험·셀프 시험·나의 시험 기록) · 「마이노트」(오답·북마크·메모, 교수님 필터) · 「경향 분석」 · 요약자료·PDF 링크. 풀이 화면에 선지 소거·북마크·메모, 시험 화면에 답안 번호표·'나중에 다시 보기'·제출 확인. 기록은 브라우저 저장(로그인하면 src/sync.js가 계정과 동기화, `<slug>_wrong`·`_bm`·`_memo`·`_hist`·`_exam_hist`·`_mock_run`)
- 모의시험(선택): `meta.json`에 `"mock": {"total": 92, "per_hour": 2}`가 있으면 과목 페이지 맨 위에 「모의시험」 패널이 생깁니다. 교수님별 문항 수(시간표 수업 시간 × 시간당 문항, total에 맞게 비례 배분)·객관식/주관식 수(교수님별 기출 주관식 비율)·변형 비율(파트 `why`의 연도 비교 쌍, repeat=0)은 `tools/mock.py`가 빌드 때 계산하고(`python3 tools/mock.py <slug>`로 표 확인), 문항은 시작할 때마다 새로 뽑습니다. 푸는 동안 정답을 숨기고 제출하면 교수님별로 채점합니다.
- 문제집 PDF `<slug>/<과목명>_기출문제집.pdf`

## 명령
```bash
python3 tools/validate.py            # 데이터 검사
python3 tools/build.py               # 모든 과목 페이지 + 홈 다시 만들기
bash tools/setup_env.sh              # 처음 한 번: 패키지·한글 글꼴 준비와 검사("환경 OK")
python3 tools/build.py --pdf neuro   # PDF도 다시 만들기 (한글 글꼴이 안 들어가면 중단)
node tools/smoke.js                  # 브라우저로 열어 확인
python3 tools/timetable.py subjects  # 과목별 시작일·시험일
python3 tools/state.py due           # 오늘 처리할 과목
python3 tools/ask_index.py add <slug> --lec 1 --title 강의명 --prof 교수 --ver 검안 본문1.txt …  # 학습부 Q&A 색인에 강의 추가
```

## 데이터 형식

`data/<slug>/meta.json`
```json
{"slug":"neuro","name":"신경계학","title":"신경계학 최근 5개년 기출 문제집","years":[2025,2023,2022,2021,2020],
 "missing_years":[2024],"verified":false,"basis":2026,"exam":"2026-11-30","updated":"2026-11-16",
 "ch":[{"id":0,"title":"Ⅰ. …","prof":"안지예","mode":"minor","why":"판단 근거"}],"notes":["PDF 일러두기"]}
```
`mode`: `repeat`(해마다 거의 그대로 → 변형 없음) · `minor`(보기·수치·발문만 바꿈) · `major`(같은 개념을 다른 증례·형식으로)

`data/<slug>/past.json` (기출)
```json
{"id":"25-29","keys":["25-29","21-22"],"y":[2021,2025],"ch":0,"g":"소단원","stem":"<div>…</div>",
 "o":["…"],"a":4,"A":"⑤","ra":"⑤","E":"해설","B":"관련 강의: 강의 17 소아 말초신경, 근육질환",
 "N":"비고(복원 답과 다름 등)","img":["figs/25-29.png"],"v":false,"ok":true,"vb":"검안"}
```
- `a`: 0부터 세는 정답 인덱스, `A`: 표시용 정답, `ra`: 복원 해설의 답
- `ok`: 2026년 강의 자료로 정답을 확인했으면 true (false면 사이트·PDF에 '미검증' 표시)
- `vb`: 검증에 쓴 자료 판 — `"초안"` 또는 `"검안"` (사이트·PDF에 '초안 검증'/'검안 검증' 표시). 과목 표시는 가장 약한 쪽을 따른다: 전부 검안 → 검안 검증, 초안이 섞이면 초안 검증, 미검증이 섞이면 일부 검증

주관식 기출은 같은 파일에 `t:"s"`로 들어갑니다.
```json
{"id":"23-2Q-34","keys":["23-2Q-34"],"y":[2023],"ch":0,"g":"소단원","t":"s","stem":"<div>…</div>","o":[],"a":-1,
 "A":"SMN1","acc":["SMN1"],"E":"해설","B":"26 학습부 17번(검안) · …","N":"","img":[],"v":false,"ok":true,"vb":"검안","ra":"SMN1"}
```
- `A`: 모범 답, `acc`: 자동 채점 인정 답(입력에 하나라도 들어 있으면 맞음, 빈 목록이면 스스로 채점). 퀴즈에서는 답을 써서 확인한 뒤 맞음/틀림을 바꿀 수 있고, '문제 형식'에서 객관식만/주관식만 고를 수 있습니다. 문제집 PDF에는 답 칸과 모범 답이 들어갑니다.
- key의 `2Q-`는 2큐(2Q) 시험 번호입니다. 넣는 방법은 `tools/short.py`(AUTOMATION.md 3-3b).
- 지문에 "그림 누락" 표시가 있는 문항은 빌드 때 모아 퀴즈 페이지 맨 아래에 "학습부 NN번 사진 누락 — n문항"으로 안내합니다(번호는 `B`의 학습부/강의 번호).

`data/<slug>/variants.json` (변형): [docs/variation-rules.md](docs/variation-rules.md) §4

`data/<slug>/summary.json` (선택, 요약자료): 있으면 과목 페이지 맨 위 「문제집 PDF」 옆에 「요약자료」 버튼이 생기고, 과목 페이지 「요약자료」 탭(`<slug>/#summary`, 열 때만 `summary-data.json`을 불러옴)에 교수님별로 접었다 펴는 정리표를 보여 줍니다(교수님 순서는 파트 순서).
```json
{"updated":"2026-11-23","note":"페이지 상단 안내문",
 "profs":[{"prof":"안지예","items":[{"title":"소아 경련성 질환 — 발생시기·임상양상·EEG·치료",
   "html":"summary/ahn-peds-seizure.html","img":"summary/ahn-peds-seizure.jpg","pdf":"summary/ahn-peds-seizure.pdf",
   "src":"26 학습부 08번 · 소아 경련성 질환"}]}]}
```
- `html`: 표 조각(`<table>…</table>`, 스크립트·`data:` 그림 없이). 파일은 `data/<slug>/summary/`에 두고 빌드 때 페이지에 그대로 들어갑니다 → 글자라서 확대해도 선명하고 가볍습니다. 표 안 그림은 `<img src="summary/….jpg" loading="lazy">`로 `<slug>/summary/`의 파일을 참조합니다. 표 서식은 `src/summary.html`의 `.sheet` CSS(열 5개 표는 `class="w5"`·`wide`(900px), 4개는 `w4`(640px)). 화면이 이 너비보다 좁으면 표를 그 너비로 그린 뒤 화면에 맞게 통째로 줄이고, 누르면 전체 화면 '크게 보기'(두 손가락 확대·끌기, −/+/맞춤 버튼)로 연다.
- 교수님별 바깥 링크(선택): 교수 항목에 `links: [{"label": "…", "url": "https://…"}]`를 넣으면 그 교수님 칸의 「전체 표 PDF 받기」 버튼 바로 오른쪽에 새 탭으로 여는 버튼이 생깁니다(https 주소만).
- 합본 PDF: 빌드가 교수님별 표 PDF(`pdf`)를 파트 순서대로(총정리는 맨 뒤) 이어 붙여 `<slug>/summary/all.pdf`를 만들고, 요약자료 페이지 맨 위에 「전체 표 PDF 한 번에 받기」 버튼을 띄웁니다(책갈피: 교수님 › 표 제목). 교수님마다 펼친 칸 맨 위에도 「○○ 교수님 전체 표 PDF 받기」가 생깁니다(표 2개 이상이면 `<slug>/summary/prof-NN.pdf` 합본, NN은 파트 순서 · 1개면 그 표 PDF). 원본 PDF 해시를 `data/<slug>/summary_merged.json`에 적어 두어 원본이 그대로면 다시 만들지 않습니다.
- `img`·`pdf`: 받기 링크로 붙습니다(`html`이 없으면 `img`를 사진으로 보여 줌). 파일은 `<slug>/summary/`에 영문·하이픈 이름으로.
- `prof`는 `meta.ch`의 교수 이름과 같아야 합니다(validate가 교수·파일·표 안 그림·금지어를 검사).

`data/<slug>/concepts.json` (선택, 문항별 관련 개념): 있으면 문제 풀기 화면에서 해설 아래에 「관련 개념」(접었다 펴는 칸, 처음엔 펼침)이 생깁니다. 해설을 열 때만 빌드가 만든 `<slug>/concepts.json`을 불러오고, 시험 중에는 나오지 않습니다(제출 뒤 해설에는 나옴).
```json
{"q":{"25-65":{"r":["na-mycosis-ntm#몸백선"]},
      "20-01":{"r":[],"n":"- 귀의 감각신경: …\n- …","nb":"26 학습부 07번(검안) · 강의명"}}}
```
- `r`: 요약표 행 참조 `"<표 html 파일 이름(확장자 없이)>#<행 키>"`(0~3개). 행 키는 그 행 질환·항목 칸(`td.name`)의 글자에서 `<small>`·`wtag`를 뺀 것 — `python3 tools/concepts.py rows <slug>`로 목록을 봅니다. 화면에는 그 행을 교수님·분류·항목 이름과 열 이름: 내용 목록으로 그대로 옮겨 보여 줍니다(표 안 기출 그림 포함).
- `n`·`nb`: 표에 없는 개념을 보충하는 짧은 정리(줄마다 `- `)와 그 근거. 학습부 기준, 강의 자료에 없으면 교과서·진료지침이라고 적습니다.
- 같은 행을 가리키는 다른 문항이 있으면 「같은 개념 문제 N개 풀기」 버튼이 생깁니다. 그 문제들(과 이 문항의 「변형문제 풀기」)을 푸는 동안 상단에 「← 원래 풀던 문제로 돌아가기」가, 다 풀면 결과 화면에 같은 버튼이 있어 원래 문항(답·해설 그대로)으로 돌아갑니다.
- 만들기: `python3 tools/concepts.py suggest <slug>`가 문항(지문·선지·해설)과 그 교수님 표 행을 맞춰 후보를 `data/<slug>/work/concepts_suggest.json`에 적고, 이를 검수해 `concepts.json`에 넣습니다. 표가 다루지 않는 문항만 `n`을 씁니다. validate가 없는 행·없는 문항을 오류로, 개념이 빠진 문항을 경고로 알립니다(`python3 tools/concepts.py check <slug>`).
- 요약표를 고쳐 행 이름(질환·항목 칸)이 바뀌면 그 행을 가리키던 참조도 함께 고칩니다(빌드 전 validate가 잡음).

`data/<slug>/gen.js` (선택): 시작할 때마다 수치·선지를 새로 만드는 문항 생성기 (현재 내분비학만)

## 저장소 이름
옛 `endo-quiz`(내분비학 한 과목)를 여러 과목용으로 옮긴 저장소입니다. 내분비학은 `/endo/`에 있습니다.

## 홍렌AI (학습부 Q&A)
- 색인: `data/<slug>/ask/lectures.json`(강의 번호·제목·교수·판)과 `lecNN.txt`(정리본) → build가 `<slug>/ask/meta.json · t/NN.json(역색인, 한글 두 글자·영문 단어 BM25) · c/NN.json(조각 [강의, 소제목, 본문])`을 만든다.
- 페이지: 색인이 있는 과목만 상단 메뉴 「홍렌AI」 탭(#ai, 큰 화면 대화)과 오른쪽 아래 「홍렌AI」 버튼(시험 중에는 숨김). 누를 때 `assets/ask.js`를 불러온다.
- AI 답변: `config/ask.json`의 `worker`가 있으면 `POST <worker>/ask {slug,name,q,sel,ctx,lecs}` → Worker가 같은 색인으로 구절을 찾아 Gemini → Groq → OpenRouter 순으로 답한다. 없거나 실패하면 구절만 보여 준다. 배포: `cloudflare/README.md`.
