# AUTOMATION.md — 예약 작업 지침

이 문서만 읽고 처음부터 끝까지 수행할 수 있게 쓴 작업 지침이다. 예약 작업은 매일 한 번(한국 시간 새벽) 새 세션으로 시작한다.
할 일은 시간표상 **시작일이 된 과목 하나**에 대해 다음을 만들어 **Pull Request로 올리는 것**이다.

> 기출 수집 → 문항 데이터 → 문제집 PDF → 퀴즈 페이지 → (변형 출제 교수님 문항은) 변형문제

**절대 규칙**
1. `main`에 직접 커밋·푸시하지 않는다. 결과는 항상 `auto/…` 브랜치 + PR로 올리고, **검사를 통과하면 스스로 머지한다**(3-12). 머지되면 GitHub Pages에 배포된다. 사용자가 매일 사이트를 보다가 오류를 알려 주면 그때 고친다(2026-11-17 사용자 결정).
   - 이 환경에서는 원격 브랜치를 **지울 수 없다**(403). 그래서 브랜치 이름에 날짜·버전을 붙여 매번 새 이름을 쓰고, 이미 있는 브랜치를 다시 쓰지 않는다. 진행 중인지 여부는 브랜치가 아니라 **열린 PR**로 판단한다.
   - 오늘 날짜는 `D=$(TZ=Asia/Seoul date +%Y%m%d)`로 만든다.
2. 근거에 **학습부 출처 표기는 해도 된다**(예: `26 학습부 03번 · 갑상선기능검사`). 단 사이트·PDF·데이터·커밋 메시지·PR 본문 어디에도 **학습부 담당 학생 이름, 전화번호**는 넣지 않는다. 학습부 사진은 올려도 된다(사용자 허용, 2026-11-26). 해설에는 근거 *내용*을 정리해 쓴다.
3. 정답은 복원 해설이 아니라 **2026년(올해) 강의 자료(26 학습부)** 기준으로 판단한다. 강의 자료가 없으면 복원 답을 싣고 `미검증`으로 표시한다.
4. 새 과목 만들기는 하루에 한 과목만 한다. **매일 점검**(2단계 `daily`, 사용자 요청 2026-12-10): 이미 시작했고 아직 시험을 안 본 과목은 법의학을 빼고 **모두** 매일 5단계로 새 학습부(새 강의·초안→검안 등)를 확인해 반영한다. 과목마다 PR 하나. 처리할 것이 없으면 바로 끝낸다.
5. 키·토큰 등 비밀값을 커밋하지 않는다.

---

## 0. 준비 (매번)

```bash
# 저장소: add_repo 도구가 있으면 a6442337-crypto/med-quiz 를 붙이고(access: push) 안내대로 클론한다.
# add_repo 도구가 없으면: cd /home/user && git clone https://github.com/a6442337-crypto/med-quiz.git
cd /home/user/med-quiz            # 클론한 위치
git config user.name  "Claude (auto)"; git config user.email "noreply@anthropic.com"
bash tools/setup_env.sh          # 마지막 줄 "환경 OK"를 확인. 실패하면 exit 1과 함께 원인을 출력한다
mkdir -p /tmp/work
```
- 커넥터 두 개가 필요하다.
  - **Google Drive** (`mcp__Google-Drive__*`, 환경에 따라 `mcp__Google_Drive__*`): 시간표 시트를 xlsx로 받을 때만 쓴다. 학과 드라이브 파일은 이 커넥터로 열 수 없다.
  - **drive-mcp** (`mcp__drive-mcp__search_drive`, `read_drive_file`, `get_hwp_image`): 학과 공유 드라이브(account `dept`)의 기출·학습부를 읽는다.
  - 둘 중 하나라도 없으면 아무것도 바꾸지 말고, 어느 커넥터가 없는지만 보고하고 끝낸다.
- - `git push`가 권한 오류로 실패하면 커밋을 남긴 채 멈추고, 실패 메시지를 6단계 보고에 그대로 적는다.
- `tools/setup_env.sh`가 하는 일: 파이썬 패키지(weasyprint 70·Pillow·pyyaml·openpyxl·pypdf) 검사 → 안 되면 `--break-system-packages`로 설치, 그래도 안 되면 강제 재설치 / pango 라이브러리 / 한글 글꼴(apt → 안 되면 저장소의 `tools/fonts` 예비 글꼴) / 한글 PDF 한 장을 만들어 글꼴이 들어갔는지 확인. **pip·apt를 손으로 다시 돌리지 말고 이 스크립트만 쓴다.** "환경 실패"가 나오면 PDF를 만들지 않고(데이터·페이지 작업은 계속 가능) 출력 내용을 6단계 보고에 적는다.
- `tools/pdf.py`는 한글 글꼴이 PDF에 실제로 들어가지 않으면 기존 PDF를 지우지 않고 중단한다.
- `tools/setup_env.sh`는 HWP 도구(hwp-edit-pdf 스킬의 rhwp 엔진)도 `~/hwp-tool`에 준비한다(사용자 요청 2026-12-10). 사용자가 .hwp/.hwpx를 첨부하거나 드라이브 hwpx가 "HWPX(ZIP) 형식이 아닙니다"로 안 열릴 때(실제로는 HWP 5.0인 파일) `node ~/hwp-tool/hwp_tool.mjs text|dump <파일>`로 읽는다. 'HWP 도구 실패'가 나오면 보고에 적는다.
- Playwright·Chromium은 환경에 이미 있다(`node tools/smoke.js`에서 사용). 다시 설치하지 않는다.

## 1. 시간표 받기 · 버전 기록

1. `mcp__Google-Drive__get_file_metadata(fileId="1xcH1X2AOqbEghejABgNL55EfL8zjOXB7AYVYJZ0IaB4", excludeContentSnippets=true)` → `title` (예: `v262_시간표_GY`).
2. `mcp__Google-Drive__download_file_content(fileId=같은 ID, exportMimeType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")`
   → 결과에 나온 저장 경로의 xlsx를 `/tmp/work/timetable.xlsx`로 복사한다. (CSV는 글자색이 없어 시험·휴일을 알 수 없으므로 반드시 xlsx로 받는다.)
3. 버전 기록은 `auto/timetable-<버전>` 브랜치 PR로 한다(과목 PR과 충돌하지 않게 시간표 파일은 이 PR에서만 바꾼다).
   ```bash
   git fetch origin
   # 시간표 PR도 만든 뒤 3-12대로 바로 머지한다. 머지 못 한 옛 시간표 PR이 열려 있으면 그것부터 머지하거나 닫는다
   gh api "repos/a6442337-crypto/med-quiz/pulls?state=open&per_page=100" --jq '.[] | select(.head.ref|startswith("auto/timetable-")) | .head.ref'
   git checkout -B auto/timetable-<vNNN> origin/main     # <vNNN>: title 앞의 버전 (예: v263). 위 목록에 같은 이름이 있으면 이 단계 전체를 건너뛴다
   python3 tools/timetable.py parse /tmp/work/timetable.xlsx --title "<1에서 받은 title>"
   ```
   - 출력이 `버전 변경 기록:`이면 `python3 tools/build.py`로 홈과 과목 페이지를 다시 만든 뒤 `state/timetable.json logs/timetable.log index.html timetable.json`과 **build가 바꾼 `*/index.html`·`*/lectures.json`**(과목 페이지의 모의시험 수업 시간·시간표 탭 반영 단계가 시간표에서 나온다)만 커밋·푸시한다(`git add state/timetable.json logs/timetable.log index.html timetable.json $(git diff --name-only -- '*/index.html' '*/lectures.json')`). 3-11과 같은 REST 방식으로 PR을 만든다(제목 `시간표 버전 기록 (vNNN)`, 본문에 logs 마지막 줄).
     2026-12-11 v281에서 이 두 가지를 빼고 커밋해, 근골격학 페이지가 옛 시간표(강의 24개)의 모의시험 배분으로 남았다.
   - `⚠ 강의 목록 변경: <과목> …`이 나오면(강의 번호마다 강의명·교수가 달라짐) 그 과목이 done이고 시험 전이면 **시간표 PR을 머지한 뒤** 그 과목의 강의 번호를 새 시간표로 옮긴다. 옮기지 않으면 문항 근거(B)·요약표·홍렌AI 색인의 강의 번호가 다른 강의를 가리키고, 5단계 재검증이 새 학습부(새 번호)를 엉뚱한 문항에 맞춘다.
     1. `git checkout -B auto/<slug>-renumber-$D origin/main` 후 옛 번호 → 새 번호 대응을 강의명·교수로 정한다(경고 줄에 바뀐 번호가 모두 나온다). 강의가 합쳐지거나 이름이 바뀌면 같은 교수님의 가장 가까운 주제로 옮기고, 학습부 번호가 없어진 강의는 이름으로 적는다(`21:근골격계 종양학`).
     2. `python3 tools/renumber_lectures.py <slug> --map "8:17,9:3,…" --dry`로 확인한 뒤 `--dry` 없이 실행한다(B·chapters·summary src·홍렌AI 색인 번호와 파일·trends 강의 번호를 바꾼다).
     3. meta.json `notes`와 trends.json 문장 중 강의 수·강의 번호를 말하는 곳을 손으로 고치고 `updated`를 오늘로, build → validate → smoke → PR(제목 `<과목명> 강의 번호를 시간표 vNNN에 맞춤`, 본문에 대응표) → 3-12 머지. 리포트에 "강의 번호 변경 (날짜)" 절을 더한다. 예: 2026-12-11 근골격학(v281).
     4. 6단계 보고에 경고 줄과 대응을 적는다.
   - `버전 그대로:`이면 커밋하지 않는다.
   - `⚠ config/subjects.yaml에 없는 접두어`가 나오면, 그 접두어가 새 과목이면 6단계 보고에 적는다(설정을 마음대로 추가하지 않는다).
4. `git checkout main && git pull` 후 같은 parse 명령을 한 번 더 실행해 작업 트리에 최신 `state/timetable.json`을 둔다. 이 파일과 `logs/timetable.log`, `index.html`, `timetable.json`은 과목 PR에 넣지 않는다(커밋 전에 `git checkout -- state/timetable.json logs/timetable.log index.html timetable.json`).

## 2. 오늘 할 일 정하기

```bash
python3 tools/state.py due                       # 예약 실행
python3 tools/state.py due --subject 신경계학     # 수동 실행 (프롬프트에 "과목: OOO"가 있을 때)
```
결과 `action`에 따라 다음 단계로 간다.
- `none`이고 `daily`가 비어 있으면: 할 일이 없다. 1단계 결과만 짧게 보고하고 **끝낸다**.
- `new`: 새 과목 처리 → 3단계. `waiting`에 다른 과목이 있으면 내일로 넘어간다는 사실만 보고한다. 끝나면 아래 `daily`도 한다.
- `reverify-check`: 새 과목이 없는 날. `daily` 점검으로 간다.
- **`daily`(매일 점검)**: 시작일 ≤ 오늘 ≤ 시험일인 done 과목 전부(시험일 순, `config/subjects.yaml`의 `daily: false`인 법의학 제외, 그 과목의 열린 `auto/<slug>-verify-…` PR이 있으면 제외). **목록의 과목을 하나씩 모두** 5단계로 확인한다. 한 과목에 새 자료가 없으면 "아직 없음"으로 적고 **다음 과목으로 넘어간다**(끝내지 않는다). 새 자료가 있는 과목마다 `auto/<slug>-verify-$D` 브랜치·PR을 따로 만들어 3-12대로 머지한다. 학습부가 많아 한 번에 다 못 하면 시험일이 가까운 과목부터 하고, 남은 과목은 보고에 적는다.

`due`는 다음을 알아서 판단한다.
- 시작일 ≤ 오늘 ≤ 시험일인 과목 가운데 `config/subjects.yaml`에서 `auto: true`인 것
- `state/subjects/<slug>.json`이 done/skipped인 과목은 건너뜀
- 그 과목의 열린 PR(`auto/<slug>-…`)이 있으면 머지되지 못한 작업으로 보고 건너뜀(그 PR을 확인해 3-12로 머지하거나 보고). 머지된 옛 브랜치가 남아 있는 것은 상관없음
- 시작일이 빠른 과목 하나만 고름

## 3. 새 과목 처리 (`action: new`)

작업 폴더는 `W=/tmp/work/<slug>`로 둔다. 브랜치를 만든다: `git checkout -B auto/<slug>-$D origin/main` (원격에 같은 이름이 이미 있으면 `-$D-2`처럼 뒤에 번호를 붙인다)

### 3-1. 올해 강의 목록
```bash
python3 tools/timetable.py lectures <slug>
```
강의 번호, 날짜, 강의명, 교수가 나온다. 강의 번호는 학습부 파일 번호와 같다(`신경18: 초안/검안` = 18번 강의). 이 목록에 있는 교수님이 **2026년 담당 교수**다.

### 3-2. 기출 파일 찾기 (2025 → 2020)
`config/subjects.yaml`의 `drive_names`(예: 신경계학, 신경계)로 **연도마다 따로** 검색한다. 검색 결과는 20개에서 잘리므로 한 번에 몰아서 찾지 않는다.
- `search_drive(query="<연도> <과목명> 복원", account="dept")`, `"<연도> <과목명>"`, `"<두자리연도> <과목명> 복원"`도 시도한다.
- 연도마다 고르는 순서: **복원 해설(hwp) > 복원 해설(pdf) > 복원 수합/문제수합(hwp) > pdf**. 1Q/2Q(1큐/2큐)로 나뉘면 둘 다 고른다. `ver`가 여러 개면 가장 높은 버전을 고른다.
- 파일명에 "학습부·초안·검안"이 붙은 강의별 파일은 기출 원본이 아니다(관련 기출이 섞여 있음). 쓰지 않는다.
- 찾지 못한 연도는 건너뛰고 리포트의 "수집한 기출" 표에 "드라이브에 없음"으로 적는다.
- 이미 읽은 파일인지 확인: `python3 tools/state.py seen <slug> <file_id>` (exit 0이면 이미 읽음 → 같은 내용을 다시 처리하지 않는다).
- 고른 파일은 바로 기록한다: `python3 tools/state.py source <slug> <file_id> --name "<파일명>" --account dept --kind past --year <연도>`

### 3-3. 읽기와 추출
- `read_drive_file(file_id, account="dept", part=N)`로 **마지막 부까지** 모두 읽는다. 결과가 크면 "Output has been saved to <경로>"로 파일에 저장된다. 그 파일을 `$W/<연도><a|b>_<N>.txt`로 복사하고, 부를 순서대로 이어 붙여 `$W/<연도><a|b>.txt`를 만든다.
- 작은 부는 결과가 대화에 그대로 들어온다. 이때는 필요한 문항만 `$W/extra.json`에 손으로 옮긴다(형식은 아래). 마지막 부에 2026년 담당이 아닌 교수 문항이나 주관식만 남았다면 읽지 않아도 된다(첫 부의 "복원순서/출제교수님" 표로 판단).
- "Too many subrequests" 오류가 나면 1분 뒤 한 번만 다시 시도한다. 그래도 안 되면 그 파일을 건너뛰고 리포트에 적는다.
- 복원 해설(문항마다 `답:` 바로 뒤에 `# 홍길동 교수님`/`# 홍길동p`가 있는 형식)은 도구로 추출한다.
  ```bash
  python3 tools/extract_haeseol.py $W/all.json $W/2025a.txt 2025 $W/2023a.txt 2023 $W/2023b.txt 2023 …
  ```
  - 출력 문항 수를 첫 부의 "복원순서" 표(교수님별 객관식 번호 범위)와 맞춰 본다. 빠진 번호가 객관식이면 원문을 grep으로 찾아 `extra.json`에 보충한다.
  - 각 본 문항의 `rel`에는 그 해설에 실린 "관련 기출"(예: `<2021 기출>` 아래 문항)이 연도와 함께 들어간다. 교수 표기가 없는 옛 연도(문제수합)는 이 `rel`을 통해 그 교수님 문항으로 수록한다(3-5의 `--rel-years`).
- 교수 표기가 없는 형식(문제수합·옛 복원)만 있는 연도는 다음 순서로 처리한다.
  ① 그 연도 문항이 최근 해설의 `rel`에 들어 있으면 그것을 쓴다.
  ② 아니면 첫 부의 "복원순서" 표나 총평으로 번호 범위별 교수를 정하고, 같은 형식으로 `extra.json`에 넣는다.
  ③ 둘 다 안 되면 그 연도는 "교수 표기 없음 → 미수록"으로 리포트에 남긴다.
- `extra.json` 형식 (all.json과 같음):
  ```json
  [{"year":2023,"num":62,"prof":"안성환","stem":["지문 줄"],"opts":["①…","②…","③…","④…","⑤…"],
    "imgs":[],"ans":"4","a":3,"ex":["해설 문장"],"rel":[],"note":"비고(선택)"}]
  ```
- **그림**: 지문에 `[그림 #N]`이 있는 문항은 `get_hwp_image(file_id, account, image_id=N)`로 받는다(.hwp·.hwpx 모두). 2026-11-24 서버 수정 뒤로는 결과 끝에 채움 줄이 붙어(`as_file` 기본값) **항상 파일로 저장**되고, 압축 안 한 JPEG·PNG도 받을 수 있다.
  - 저장된 파일에서 `data:image/(png|jpeg|gif);base64,([A-Za-z0-9+/=]+)`만 정규식으로 읽어 디코드하고 `<slug>/figs/<yy>-<nn>.<확장자>`로 저장한 뒤 extra/all의 그 문항에 `"img_files":["figs/25-01.jpg"]`를 넣는다. base64를 손으로 옮겨 적지 않는다.
  - 결과가 파일이 아니라 대화에 바로 들어오면 서버가 옛 버전이다 → 그 그림은 받지 않고 6단계 보고에 "drive-mcp 배포 필요"를 적는다.
  - 오류가 나면 `list_hwp_images(file_id, account)`로 그림 번호·형식·압축 설정을 확인하고 한 번만 다시 시도한다. WMF/EMF(벡터)나 계속 실패하는 그림은 받지 않는다 → 그 문항은 assemble이 지문에 "그림 누락"을 표시하고, 페이지 맨 아래 안내와 보고에 학습부 번호가 남는다.
  - 큰 BMP에서 서버 오류(CPU 한도)가 나면 `max_size=800`으로 다시 요청한다.
  - 퀴즈 문항에는 그 문항의 시험 그림을 넣는다(학습부의 다른 사진도 올려도 되지만 문항 그림으로 쓰지는 않는다).
  - **그림 누락 안내**: 읽어오지 못한 그림은 지문의 "그림 누락" 표시로 남긴다(지우지 않는다). 빌드가 이 표시가 있는 문항을 모아 퀴즈 페이지 **맨 아래**에 "학습부 NN번 사진 누락 — n문항 (2025 #12, …)"으로 적는다. 학습부 번호는 문항의 근거(B)의 `학습부 NN번` 또는 `관련 강의: 강의 NN`에서 읽으므로, 그림 누락 문항에도 B를 꼭 채운다. 6단계 보고에도 누락된 학습부 번호를 적는다(`card.json`의 `missing_figs`).
  - 사용자가 학습부(검안본) PDF를 첨부하면 그 안의 **기출 문항 그림**만 `pdfimages -png -f P -l P`로 꺼내 `<slug>/figs/<key>.jpg`로 넣고, 그 문항의 `img`를 채우고 "그림 누락" 표시를 지운다(이론 그림은 쓰지 않는다).

### 3-3b. 주관식
- 복원 해설의 주관식(선지 없이 `답:`만 있는 본 문항)도 싣는다. 3-5 조립(assemble.py)은 객관식만 만들고 기존 주관식은 건드리지 않는다. 조립 **뒤에** 실행한다.
  ```bash
  python3 tools/short.py <slug> $W $W/x2025.json 2025 1 $W/x2023a.json 2023 1 $W/x2023b.json 2023 2 …   # 마지막 숫자 = 1큐/2큐
  ```
  - 2큐(2Q) 문항의 key는 `YY-2Q-NN`이다(1큐와 번호가 겹침). 화면에는 `2023 #2Q-07`로 보인다.
  - 작은 부로 대화에 들어온 주관식은 `$W/short_extra.json`(x.json 문항 형식 + `"q":1|2`, `"opts":[]`)에 손으로 옮긴다.
  - 손볼 것은 `$W/short_fix.json`에 적는다(형식은 tools/short.py 머리말): 자동 채점 인정 답(`acc`: 영어·한글·약어·흔한 철자), 여러 항목을 써야 하는 문항(`self` → 스스로 채점), 소단원(`g`), 같은 문항 묶기(`merge`), 검안본으로 확인한 문항(`verify`), 그림(`img`). 예시: `data/neuro/work/`.
  - 2026 학습부(검안본)에 같은 기출과 답이 있으면 `verify`로 검증 표시한다. 없으면 미검증(ok:false)으로 둔다.
- 주관식 문항 형식: `t:"s"`, `o:[]`, `a:-1`, `A`=모범 답, `acc`=자동 채점 인정 답 목록(빈 목록이면 스스로 채점). 퀴즈에서는 답을 써서 확인하고, 문제집 PDF에는 답 칸과 모범 답이 들어간다. 변형 문항은 주관식으로 만들지 않는다. 예외: 사용자가 직접 요청한 '예상 주관식'은 variants.json에 `pred:true, t:"s"`로 넣는다(base는 없으면 null, 학습부와 대조 전이면 ok:false). 예: 신경계 P001~P202(동기 주관식 후보 정리 기반, 별도 PDF는 meta `extra_pdfs` → `<slug>/extra/`). 이 주관식 기출+예상 PDF는 `python3 tools/short_pdf.py <slug>`로 다시 만든다(제목·학습부 목록·일러두기·문항 순서는 `data/<slug>/extra_short.json`, 목록에 없는 새 문항은 근거의 학습부 번호 끝에 붙음). 예상 문항 지문·답·그림을 고치면 build 뒤에 함께 돌린다.

### 3-4. 파트 구성 `data/<slug>/chapters.json`
2026년 담당 교수님마다 파트 하나를 만든다. 순서는 3-1 강의 순서를 따른다.
```json
[{"prof":"안지예","title":"Ⅰ. 소아신경 (발달·중추신경계질환·경련·말초신경·근육)",
  "groups":[["소아 경련성 질환",["경련","발작","뇌전증"],[8]],
            ["신경계 발달·소아신경 진단",[],[1]]]}]
```
- `title`은 그 교수님 강의명을 묶은 이름이고, 앞에 로마숫자를 붙인다.
- `groups`는 [소단원, 키워드, 관련 강의 번호]다. 마지막 소단원이 기본값이다. 키워드는 그 강의에서만 나오는 용어로 고른다.
- 2026년에 강의하지 않는 교수님 문항은 넣지 않는다(파트를 만들지 않으면 자동으로 빠진다). 빠진 교수님 이름은 리포트와 `meta.notes`에 적는다.
- 예시: `data/neuro/chapters.json`.

### 3-5. 변형 수준 판단과 조립
```bash
python3 tools/compare_years.py $W --profs "$(python3 -c "import json;print(','.join(c['prof'] for c in json.load(open('data/<slug>/chapters.json'))))")"
python3 tools/assemble.py <slug> $W            # → data/<slug>/past.json, meta.json(ch·years)
```
- `docs/variation-rules.md` §2에 따라 compare_years의 1차 판정을 확인한다. 교수님마다 `modes.json`의 pairs 중 3쌍 이상을 원문(all.json)에서 직접 비교한다. 판정을 바꾸면 chapters.json에 `"mode"`, `"why"`를 넣고 assemble을 다시 돌린다. 세부 태그(야마·선지 변형·발문 변형·탈마)는 build가 자동으로 붙인다 — `python3 tools/style.py <slug> --pairs`로 확인하고, 학습부 코멘트와 다르면 meta.json `ch[].tag`·`tag_why`로 고정(variation-rules §2-1).
- assemble 출력의 교수님별 문항 수가 3-3에서 센 수와 크게 다르면 원인(합치기·제외)을 확인한다. `$W/dropped.json`에 빠진 문항(그림 선지 등)이 남는다.

### 3-6. 2026년 강의 자료로 정답 검증
> **자료 신뢰도 순서 (사용자 결정, 2026-12-07)**: **26 검안 > 26 초안 > 25 학습부(작년 검안2 > 검안 > 초안) > 교과서 > 미검증**. 강의마다 지금 있는 자료 가운데 가장 높은 것을 쓴다. 정답 검증(`vb`)·홍렌AI 색인(`--ver`)·요약표(`src`) 모두 같은 순서를 따르고, 더 높은 자료가 올라오면 5단계 재검증으로 올려 바꾼다(낮은 자료로 되돌리지 않는다). 26 초안이 있으면 25 검안본이 더 다듬어져 있어도 26 초안을 쓴다.
1. 강의 자료를 찾는다: `search_drive("<과목명> 26", dept)`, `search_drive("번 <과목명> 26", dept)`. 파일명 형식은 `NN번 <과목명> 26MMDD <교수>P <담당> (주제) - 초안|검안`이다(26으로 시작하는 6자리 날짜가 올해 자료). 강의 번호마다 **검안 > 초안**, hwp·hwpx > pdf 순으로 고른다(`.hwpx`는 2026-11-24 서버 수정부터 읽힌다. "형식을 변환할 수 없습니다"가 나오면 옛 서버이니 pdf를 쓴다). `state.py source <slug> <file_id> --kind guide --name "강의 NN 검안"`으로 기록한다(파일명에 학생 이름이 있으므로 **파일명은 기록하지 않는다**).
2. 하나도 없으면 검증 없이 진행한다. 모든 문항은 `ok:false`, `meta.verified:false`로 두고, notes에 "미검증판" 문구를 넣는다(neuro 참고).
3. 있으면 강의 번호별로 그 강의의 소단원(chapters.json의 강의 번호) 문항을 검증한다.
   - 강의 자료 기준으로 정답을 다시 판단한다. 복원 답과 다르면 `a`, `A`를 고치고 `N`에 "복원 답 ③과 다름 — 2026년 강의 기준 ⑤"처럼 적는다(`ra`는 복원 답 그대로 둔다).
   - `E`는 강의 내용을 근거로 다시 쓴다. 정답 이유와 주요 오답 이유를 쓰되, 학습부 문장을 그대로 옮기지 말고 요약한다. 학생 이름, "OO 학우" 같은 표현은 넣지 않는다.
   - `B`는 검증에 쓴 자료로 `26 학습부 NN번(검안) · 강의명`처럼 쓴다(미검증 문항은 assemble이 넣는 `관련 강의: 강의 NN 강의명` 그대로). 강의 자료에 근거가 없으면 `B`에 "웹 자료(출처명)"를 덧붙이고 일반 의학 지식으로 판단한다.
   - 검증한 문항은 `ok:true`와 함께 **`vb`에 검증에 쓴 자료 판을 적는다**: 검안으로 검증했으면 `"vb":"검안"`, 초안으로 검증했으면 `"vb":"초안"`. 미검증 문항(`ok:false`)에는 `vb`를 넣지 않는다. 사이트·PDF에 문항마다 '초안 검증'/'검안 검증'/'미검증'이 표시되고, 과목 표시는 가장 약한 쪽을 따른다(하나라도 초안이면 '초안 검증', 미검증이 섞이면 '일부 검증').
   - 같은 강의에 초안과 검안이 둘 다 있으면 반드시 검안으로 검증한다. 초안만 있으면 초안으로 검증하고 `vb:"초안"`으로 둔다.
   - 모든 문항이 `ok:true`가 되면 `meta.verified:true`로 한다. 강의 자료가 일부만 올라왔으면 나머지는 `ok:false`로 둔다.
   - 강의 자료가 없어 사용자가 "일반 지식으로 다시 풀어 달라"고 하면 문항은 `ok:false`로 두고(재검증 대상 유지) 정답·해설만 교과서 기준으로 다시 쓴 뒤 `meta.answer_basis:"교과서"`를 넣는다. 사이트·PDF의 미검증 안내가 '교과서로 다시 푼 답'으로 바뀐다(예: 감각계학 2026-11-30). 재검증 때 강의 자료로 확인하면 평소처럼 `ok:true`, `vb`를 넣는다.
   - 강의 자료를 기록할 때 판을 이름에 넣는다: `state.py source <slug> <file_id> --kind guide --name "강의 NN 검안"` (또는 `"강의 NN 초안"`).

### 3-6b. 학습부 Q&A 색인 `data/<slug>/ask/`
3-6에서 읽은 26 학습부(강의마다 검안 > 초안) 본문을 사이트의 「홍렌AI」 색인에 넣는다.
1. `read_drive_file`의 **모든 부(part=1, 2, …)**를 파일로 남긴다. 결과가 크면 tool-results 파일로 저장되니 그 경로를 쓰고, 대화에 바로 나온 부는 Write로 `work/ask/lecNN-pK.txt`에 그대로 옮긴다.
2. `python3 tools/ask_index.py add <slug> --lec NN --title "<강의명>" --prof <교수> --ver 검안|초안 <1부> <2부> …`
   - 학생 이름·전화번호·링크·인사말·'관련 기출' 반복을 지운 `data/<slug>/ask/lecNN.txt`가 생긴다. **커밋 전에 앞 30줄을 열어** 이름·연락처가 남지 않았는지 본다(남았으면 그 줄을 지운다). validate가 전화번호·'○○ 학우'·링크를 막는다.
   - 같은 강의를 다시 add하면 덮어쓴다(초안 → 검안 교체).
3. build.py가 `<slug>/ask/`(역색인·조각)를 만들고 퀴즈 페이지에 「홍렌AI」 버튼을 띄운다. smoke가 구절 검색을 확인한다.

### 3-7. 변형문제
`docs/variation-rules.md` §3을 그대로 따른다.
- `data/<slug>/variants.json`에 쓴다. repeat 파트는 만들지 않는다. 정답 위치를 고르게 하고, `vn`에 바꾼 내용을 적는다.
- 강의 자료로 확인했으면 `ok:true`와 `vb`(초안|검안), 아니면 `ok:false`로 둔다.

### 3-8. meta.json
assemble이 `ch`와 `years`를 채운다. 나머지는 직접 채운다(neuro 참고).
```json
{"slug":"neuro","name":"신경계학","title":"신경계학 최근 5개년 기출 문제집","years":[…],"missing_years":[2024],
 "verified":false,"basis":2026,"exam":"2026-11-30","updated":"2026-11-16","ch":[…],
 "notes":["<b>…</b>: 일러두기 문장", "…"]}
```
- `exam`은 `state/timetable.json`의 `subjects.<slug>.exam`에서 가져온다.
- `notes`는 PDF 첫 장의 "일러두기"에 들어간다. 다음 내용을 쓴다: 미검증 여부, 수록 범위(제외한 교수님, 객관식·주관식 수), 연도별 출처와 빠진 연도, 묶는 기준, 그림 상태, 해설 근거.

### 3-8b. 문항별 관련 개념 `data/<slug>/concepts.json`
요약표를 만든 과목은 문항마다 관련 요약표 행(1~3개)을 이어 둔다: `python3 tools/concepts.py suggest <slug>` → `data/<slug>/work/concepts_suggest.json`의 후보를 문항 해설과 맞춰 검수해 `concepts.json`의 `q.<id>.r`에 넣는다(자동 추천은 다른 교수님 표나 옆 행을 고르기도 하니 그대로 쓰지 않는다). 표가 다루지 않는 개념이면 `n`(학습부 기준 2~4줄)·`nb`(근거)를 쓴다. 형식은 README '관련 개념'.

### 3-9. 빌드와 확인
```bash
python3 tools/validate.py <slug>          # 오류 0개여야 함 (금지어·정답 인덱스·선지 중복·원본 id 확인)
python3 tools/build.py --pdf <slug>       # PDF + 모든 과목 페이지 + card.json
node tools/smoke.js                       # 홈 → 과목마다 첫 문항 풀기, 콘솔 오류 없음
pdftoppm -r 50 -png -f 1 -l 3 "<slug>/<과목명>_기출문제집.pdf" /tmp/work/p   # 표지·첫 파트를 이미지로 열어 눈으로 확인
grep -rlE "01[0-9]-?[0-9]{3,4}-?[0-9]{4}|[가-힣]{2,4} *학우" data/<slug> <slug> reports/<slug>.md && echo "개인정보 있음 → 고칠 것"
```

### 3-10. 리포트 `reports/<slug>.md`
`reports/neuro.md`와 같은 구성으로 쓴다.
1. 처리일, 시간표 버전, 검증 상태
2. **수집한 기출** 표: 연도 | 파일 | 수록 방식 | 문항 수. 빠진 연도는 "드라이브에 없음"으로 적는다.
3. 제외한 문항(교수님·그림 선지), 주관식 수, 그림 상태(누락된 학습부 번호)
4. **교수님별 변형 판단** 표: 교수님 | 판단 | 비교 쌍 수(그대로/소폭/대폭) | 비교한 문항(`2025 #12 ← 2023 #10 (소)` 형식). 판정 방법 한 줄과 직접 확인하고 고친 내용도 적는다.
5. **만든 변형 문항** 표: 번호 | 파트 | 원본 | 수준 | 바꾼 내용, 그리고 정답 위치 분포
6. 다음에 할 일 (예: 강의 자료가 올라오면 재검증, 그림 보충)

### 3-10b. 과목·교수님별 경향 분석 `data/<slug>/trends.json`
퀴즈 페이지 맨 아래 "과목·교수님별 경향 분석"에 보이는 내용이다. 예시는 `data/neuro/trends.json`.
1. 자료 모으기
   - **과목설명회**: `search_drive("과목설명회 <과목명>", dept)` → 가장 최근 것(수정일 기준) 1~2개를 읽는다. 교수님별 "강의 / 시험 / 공부 방향" 표가 있다.
   - **작년(2025) 강의 자료 첫 장**: 강의 번호마다 `NN번 <과목명> 25MMDD …` 파일 중 가장 마지막 검안본(검안2 > 검안 > 초안)을 골라 첫 부만 읽고, 첫 장의 인사말 문단(수업 분위기, "시험에 낸다/몇 문제" 언급, 기출 경향)만 쓴다. 날짜별로 검색하면 빠짐없이 찾을 수 있다(`"<과목명> 2510"` 등). 한 번에 3개 넘게 동시에 읽으면 드라이브가 "Too many subrequests" 오류를 내니 2~3개씩 읽는다.
   - **이 사이트의 연도 비교**: `meta.ch[].mode·why`(3-5 결과)와 복원 해설 총평.
2. 작성 규칙
   - `summary`: 과목 전체 경향 3~4줄(시험 형식, 반복/새 문제 경향, 올해 바뀐 교수님, 공부 순서).
   - `profs[]`: 2026년 담당 교수님마다 `{"prof","lectures":"강의 NN·NN","points":[2~3줄]}`. 강의 성향, 출제 성향(기출 반복·변형 방식·새 문제가 나오는 곳), 공부 팁. 2025년에 다른 교수님이 대신 강의했으면 그 사실과 이전 기출을 우선하라는 말을 적는다.
   - 사실만 쓰고 추측은 "~할 가능성이 높습니다"처럼 구분한다. 교수님에 대한 인상 평가(성격·감정 등)는 쓰지 않는다.
   - 출처는 `sources`에 "과목설명회(2025년 수강 기준), 2025 학습부 첫 장 코멘트, 연도별 기출 비교"처럼 적어도 된다. **학생 이름, 전화번호, 파일명은 쓰지 않는다.** validate.py가 전화번호·'○○ 학우' 표기를 검사한다.
   - 은어(야마·피마·탈마)는 쓰지 않고 "기출 반복 / 수업 중 강조 부분 / 새 문제"로 쓴다.
3. **기출 비교로 본 판단(analysis)** — 자료 요약과 별개로, 이 사이트의 최근 5개년 기출을 서로 비교한 판단을 쓴다.
   - `python3 tools/trend_stats.py <slug>`(교수님별 연도별 문항 수·여러 해 동일 문항·소단원별 출제 연도)와 `python3 tools/trend_stats.py <slug> --pairs`(최신 연도 문항마다 이전 연도의 가장 비슷한 문항: 동일/유사/신규)를 본다.
   - `analysis`(과목, 3~4줄): 최신 연도 문항 중 이전 기출과 같거나 비슷한 비율, 반복형/새 문항형 교수님 구분, 단원 고정 여부, 문항 수 추세.
   - `profs[].analysis`(교수님, 2~3줄): 숫자(연도별 문항 수, 그대로/비슷/신규), 해마다 나오는 개념, 바꾸는 방식(선지 교체·질문만 교체·새 증례), 마지막 줄에 `판단: …` 2026년 예상과 공부법. 과목설명회 의견과 다르면 기출 비교 결과를 근거로 그대로 적는다.
   - 사이트에는 「기출 비교로 본 판단」 상자로 따로 보인다.
4. 재검증(5단계) 때 올해 강의 자료 첫 장에 새 정보(시험 범위·문항 수 언급 등)가 있으면 `trends.json`도 고치고 `updated`를 바꾼다.

### 3-11. 상태 기록 · 커밋 · PR
```bash
python3 tools/state.py set <slug> --status done --verified <true|false> --level <검안|초안|none> --years 2025,2023,… --missing 2024
# --level: 모든 문항이 검안 검증이면 검안, 초안 검증 문항이 하나라도 있으면 초안, 검증된 문항이 없으면 none
git checkout -- state/timetable.json logs/timetable.log index.html timetable.json 2>/dev/null
git add data/<slug> <slug> reports/<slug>.md state/subjects/<slug>.json state/sources/<slug>.json
git status --short          # 위 경로 말고 다른 파일이 들어가지 않았는지 확인
git commit -m "<과목명> 기출 퀴즈 추가 (기출 N·변형 M, 검증|미검증)"
git -c push.negotiate=true push -u origin auto/<slug>-$D
python3 -c "import json;print(json.dumps({'title':'<과목명> 기출 퀴즈 추가','head':'auto/<slug>-$D','base':'main','body':open('/tmp/work/pr.md').read()}))" > /tmp/work/pr.json
gh api repos/a6442337-crypto/med-quiz/pulls --input /tmp/work/pr.json --jq '.html_url,.number'
```
- `gh pr create`는 이 환경에서 GraphQL이 막혀 실패한다. PR은 항상 위처럼 REST(`gh api …/pulls`)로 만든다.
- 같은 브랜치의 열린 PR이 있는지: `gh api "repos/a6442337-crypto/med-quiz/pulls?state=open&head=a6442337-crypto:auto/<slug>-$D" --jq '.[].html_url'`
PR 본문(`/tmp/work/pr.md`):
- 요약 3줄: 문항 수, 연도, 검증 여부
- 교수님별 변형 판단 요약(반복/소폭/대폭 교수님 이름)
- 빠진 연도와 미수록 사항
- 리뷰할 곳: 리포트 링크, PDF 경로, 그리고 정답을 바꾼 문항 목록(`N`에 기록한 것)
- 마지막 줄: `🤖 Generated with [Claude Code](https://claude.com/claude-code)`

### 3-12. 머지
PR을 만든 뒤 바로 머지한다. 시간표 버전 PR(1단계), 새 과목 PR(3단계), 재검증 PR(5단계) 모두 같다.
1. 머지 직전에 PR 브랜치에서 `python3 tools/validate.py`(오류 0개)와 `node tools/smoke.js`(smoke OK)를 다시 확인한다. 하나라도 실패하면 **머지하지 않고** PR 본문 맨 위에 실패 내용을 적은 뒤 6단계 보고에 남긴다.
2. 머지: `gh api -X PUT repos/a6442337-crypto/med-quiz/pulls/<번호>/merge -f merge_method=merge --jq .merged` → `true`여야 한다.
3. 머지가 충돌 등으로 실패하면(`405`/`409`) `git fetch origin main && git merge origin/main`으로 충돌을 풀고 다시 빌드·검사한 뒤 푸시하고 한 번 더 머지한다. 그래도 안 되면 PR을 열어 둔 채 보고한다.
4. 머지 후 `git checkout main && git pull`을 해서 다음 작업이 최신 main에서 시작되게 한다.

### 3-13. 25 학습부 기준 과목 (사용자 요청, 2026-12-04)
사이트에 아직 없던 과목(혈액종양학·순환기학·호흡기학·생식의학·알레르기-류마티스학·근골격학·임상표현2)은 **2025년 학습부(작년 검안본)** 를 기준으로 만든다. 3단계를 그대로 하되 다음만 다르다.
- **정답 검증(3-6 대신)**: 2026 강의마다 같은 주제의 2025 학습부를 찾는다(`search_drive("<과목명> 25MMDD", dept)`처럼 날짜로 검색, 검안2 > 검안 > 초안, hwp > pdf). 교수님이 바뀐 강의도 주제가 같으면 그 학습부를 쓴다. 문항은 `ok:true, vb:"25학습부"`, `B`는 `2026 강의 NN <강의명> · 근거: 25 학습부(작년 MM번 검안 · <작년 강의명>)` 형식(‘학습부 NN번’ 형식을 쓰지 않는다 — 그림 누락 안내가 B에서 학습부 번호를 읽으므로 2026 강의 번호가 잡히게 한다). 근거가 없으면 3-6 규칙대로 교과서 확인(`vb:"교과서"`) 또는 미검증. 사이트·PDF·홈에 '25 학습부 검증'으로 표시된다. 26 학습부가 아직 없는 진행 중 과목의 남은 강의도 같은 방식(예: 감각계학 강의 15~28). **과목을 만들 때 이미 26 학습부(초안이라도)가 있는 강의는 25 학습부가 아니라 3-6대로 26 학습부를 쓴다**(3-6 신뢰도 순서).
- **홍렌AI 색인(3-6b)**: `--ver 25검안`으로 넣는다. 그 강의의 26 초안이 올라오면 `--ver 초안`으로, 26 검안이 오면 `--ver 검안`으로 다시 add해 덮어쓴다(5단계 4b). 작년 학습부의 옛 작성자 이름(‘○○○ 학습부’, ‘○○P ○○○’, 복원자) 줄이 남지 않았는지 `grep -E "[가-힣]{3} 학습부|복원자"`로 확인해 지운다.
- **요약자료(학습부당 표 하나)**: 2026 강의(학습부)마다 정리표 하나를 만들어 `data/<slug>/summary/<영문이름>.html`로 넣고(형식은 README '요약자료', 예시 `data/neuro/summary/`), `summary.json`의 교수님 `items`에 `{title, html, img, pdf, src}`를 추가한다. `src`는 `25 학습부 MM번(검안) · <작년 강의명>`. 내용은 그 학습부의 Pま(교수님 강조)·기출 포인트 위주의 질환 비교표(열 4~5개)로, 표 안 그림은 기출 그림을 `<slug>/summary/`의 JPEG로 참조한다. 받기용 JPEG·PDF는 `node tools/summary_render.js <slug> <이름1> <이름2> …`로 만든다(A4 가로). build가 합본 PDF를 만든다.
- 26 학습부가 나중에 올라오면(근골격학·임상표현2·감각계학 강의 15~28 등) 5단계 재검증으로 `vb`를 초안/검안으로 바꾸고, 요약표는 5단계 4c대로 26 학습부 기준으로 **다시 만든다**(`src`만 고치지 않는다).
- `meta.notes` 첫 줄에 "2025년 학습부 기준" 판임과 교수님이 바뀐 강의를 적는다.

## 4. 수동 실행

예약 작업 프롬프트나 사용자가 다음처럼 지시할 수 있다.
- `과목: 감각계학` → `due --subject 감각계학` 결과에 따라 3단계 또는 5단계를 수행한다. 이미 done인 과목이면 "다시 만들기"로 보고 3단계를 처음부터 한다(브랜치는 새 날짜 이름).
- `재검증: 신경계학` → 5단계.
- `과목: 혈액종양학 (25 기준)` → 3단계를 3-13 규칙으로 한다(이미 skipped여도 새로 만든다).
- `재판단: 내분비학` → 3-3~3-5를 다시 해 교수님별 판단만 3단계로 갱신하고 리포트와 PR을 만든다.

## 5. 재검증 (`action: reverify-check` 또는 `재검증: …`)

대상: 2단계 `daily` 목록의 과목 전부(이미 시작했고 시험 전, 법의학 제외 — 사용자 요청 2026-12-10). 미검증·초안·25 학습부 문항이 남은 과목뿐 아니라 모두 검안인 과목도 **새 강의 학습부**가 올라왔는지 확인한다. 시험일이 지나면 하지 않는다.

1. `search_drive`로 그 과목의 2026년 강의 자료(3-6의 1)를 찾는다. 할 일이 생기는 경우는 다음 다섯이다(이미 읽은 파일은 `state.py seen`/`sources`로 확인).
   - **새 강의 자료**: 미검증 문항(`ok:false`)이 있는 강의의 초안 또는 검안이 새로 올라옴
   - **검안본 도착**: 초안으로 검증한(`vb:"초안"`) 문항이 있는 강의의 검안이 새로 올라옴
   - **검증 누락**: 이미 검안본을 읽은 강의에 미검증 문항(`ok:false`)이 남아 있음 — 그 강의를 검증한 **뒤에** 문항이 추가된 경우(예: 주관식을 3-3b로 나중에 넣음)다. `B`의 강의 번호마다 검안본이 `sources`에 있는데 `ok:false`인 문항을 찾아, 새 자료가 없어도 그 검안본으로 검증한다(2026-11-27 신경계 주관식 62문항이 이렇게 빠졌다).
   - **25 학습부 교체**: 25 학습부로 검증한(`vb:"25학습부"`) 문항이 있는 강의의 26 학습부(초안 또는 검안)가 새로 올라옴 → 그 강의 문항을 26 학습부로 다시 풀고 `vb`를 초안/검안으로, `B`를 `26 학습부 NN번(초안|검안) · 강의명`으로 바꾼다(정답이 바뀌면 `N`에 "25 학습부 기준 ③ → 26 학습부 기준 ⑤"). **초안을 보고 25 학습부로 남긴 문항도 그 강의의 검안이 올라오면 다시 찾는다**(검안은 초안에 없던 기출을 더하기도 한다 — 2026-12-12 감각계학 25-77이 27번 검안에 있었는데 초안 문항만 올려 놓쳤다).
   - **요약표 갱신 필요**: `data/<slug>/summary.json`에서 `src`가 `25 학습부 …`이거나 `(초안)`인 표가 있는데, 그 표의 2026 강의(`timetable.py lectures <slug>`로 주제·교수를 맞춰 찾음)의 26 학습부 검안(또는 25 학습부 표라면 26 초안)이 이미 `sources`에 있거나 새로 올라옴 → 4c로 표를 갱신한다(사용자 요청, 2026-12-07).
   - **새 강의 파트**: 과목에 아직 없는 2026 강의(교수님 파트)의 학습부가 올라옴 — 그 강의 문항(관련 기출·강의 범위 기출)을 검증하고, 발열처럼 학습부 첨부 기출로 만드는 과목은 3단계 방식으로 파트를 더한다.
   - 강의 번호가 갈라진 파일(예: `03-1번`, `03-2번`)도 같은 강의로 본다. 학습부 강의 번호와 문항 `B`의 강의 번호가 다를 수 있으니(작년 번호) 강의명·교수로 맞춘다.
   모두 없으면 그 과목은 "아직 없음"으로 적고 `daily`의 **다음 과목으로 넘어간다**.
   - 미검증 문항은 `B`의 강의 하나만 보지 말고 **같은 교수님의 다른 강의 검안본과 기출 정리**도 찾는다(예: 강의 19로 달린 감각·기억 문항이 강의 12 검안본에, 강의 07로 달린 보조검사 문항이 강의 03 검안본에 있었다). 찾으면 `B`를 실제 강의로 고치고, 교수 파트가 바뀌면 `ch`·`g`도 맞춘다.
   - **'근거 없음' 판단 전**: 강의 본문뿐 아니라 그 교수님의 모든 26 검안본(검안2 포함)의 **기출 부분**(「○○ 기출」, 「기출문제-2025」 같은 블록)에서 같은 문항을 찾는다. 같은 문항·답이 실려 있으면 강의 본문에 내용이 없어도 그 검안본으로 검증하고(`vb:"검안"`, `B`는 그 학습부 번호), 강의에서 다루지 않았다는 학습부 해설을 `N`에 적는다. 해마다 강의 순서가 바뀌므로 작년 강의 번호(`B`)만 보지 않는다(2026-12-13 감각계학 21-2Q-09: 수면무호흡이 17번에서 11번으로 옮겨졌고 11번 검안 기출 부분에 있었는데 본문만 보고 25 학습부로 남겼다). 문항을 25 학습부 기준으로 남기는 것은 그 강의의 26 학습부가 아직 없을 때뿐이다.
   - 모든 검안본을 확인해도 근거가 없는 문항은 교과서·진료지침(StatPearls, 학회 지침 등)으로 확인해 해설에 근거를 적고 `ok:true`, `vb:"교과서"`, `B`에 출처를 쓴다(사용자 요청, 2026-11-27). 복원 답과 다르거나 논란이 있으면 `N`에 적는다. 이 문항은 '검안 검증'으로 세지 않고 사이트·PDF에 '교과서 확인'으로 따로 표시된다.
   - 검안으로 확인한 주관식은 `work/short_fix.json`의 `verify`에도 넣는다(short.py를 다시 돌려도 미검증으로 돌아가지 않게).
   - **사용자 확정 정답**(사용자 요청 2026-12-12): `data/<slug>/work/confirmed.json`에 있는 문항은 정답(`a`·`A`)을 바꾸지 않고 `N`에 논란 표시를 넣지 않는다. 새 학습부(검안 포함)가 다른 답을 적어도 `vb`·`B`만 올리고, 다른 답은 리포트와 6단계 보고에 "확정 답과 다름"으로 적어 사용자에게 알린다.
2. 있으면 `git checkout -B auto/<slug>-verify-$D origin/main`을 하고, 3-6의 3을 **그 강의에 해당하는 문항과 변형문항에만** 수행한다. 변형문항 정답도 확인한다.
   - 검안본 도착이면 그 강의의 `vb:"초안"` 문항을 검안으로 다시 풀어 보고, 바뀐 정답·해설을 고친 뒤 `vb:"검안"`으로 바꾼다. 정답이 그대로여도 `vb`는 검안으로 바꾼다. 초안과 정답이 달라진 문항은 `N`에 "초안 기준 ③ → 검안 기준 ⑤"처럼 적는다.
3. `meta.updated`를 오늘로 바꾸고, 모두 검증되면 `meta.verified:true`로 한다. notes의 "미검증판" 문구는 상태에 맞게 고친다.
4. 3-9 빌드·확인을 하고, 리포트에 "재검증 (날짜)" 절을 추가한다(바뀐 정답 목록 포함). `state.py set <slug> --verified true|false --level 검안|초안|none` (3-11 기준).
4b. 새로 읽은 강의 자료는 3-6b대로 Q&A 색인에도 넣는다(25검안 색인 → 26 초안, 26 초안 → 26 검안으로 그 강의를 다시 add해 덮어쓴다).
4c. **요약자료 갱신** (재검증한 강의마다, 그리고 1의 '요약표 갱신 필요'): 그 강의의 요약표를 **새 학습부 기준으로 다시 만든다**. `src`만 고치지 않는다.
   - 표 HTML(`data/<slug>/summary/<이름>.html`)을 새 학습부(26 검안 > 26 초안)의 26Pま·26pf·26검 보충과 기출 포인트로 다시 쓴다. 형식(열 4~5개 질환 비교표, 표 안 그림은 `<slug>/summary/`의 기출 그림 JPEG)과 파일 이름은 그대로 둔다. 25 학습부와 달라진 내용(치료 지침 변경, 새 Pま, 빠진 주제)을 반영하고, 정답을 바꾼 문항이 있으면 표 내용도 그에 맞춘다.
   - `summary.json` 해당 항목의 `src`를 `26 학습부 NN번(검안|초안) · <강의명> (사진은 … 기출 그림)`으로, 필요하면 `title`도 고친다. 교수님이 작년과 달라 작년 교수님 이름을 적어 둔 경우 그 표기를 지운다.
   - `node tools/summary_render.js <slug> <이름>`으로 받기용 JPEG·PDF를 다시 만들고, build가 다시 만든 합본(`<slug>/summary/all.pdf`·`prof-NN.pdf`·`data/<slug>/summary_merged.json`)을 함께 커밋한다.
   - 초안으로 만든 표는 그 강의 검안본이 오면 다시 4c를 한다(`src`의 `(초안)`이 그 표시다). 리포트 재검증 절에 갱신한 표 목록을 적는다.
   - 그 과목에 `data/<slug>/concepts.json`(문항별 관련 개념)이 있으면 표를 다시 쓴 뒤 `python3 tools/concepts.py check <slug>`로 행 참조가 살아 있는지 보고, 바뀐 행 이름에 맞춰 참조를 고친다. 정답을 바꾼 문항·새로 넣은 문항은 `concepts.py suggest <slug>`로 후보를 받아 검수해 넣는다(README '관련 개념').
5. 커밋하고 PR을 만든 뒤 3-12대로 머지한다(제목 `<과목명> 정답 재검증 (강의 자료 반영)`, 검안본만 반영했으면 `<과목명> 검안본 반영`). PR 본문에 검안·초안·미검증 문항 수를 적는다.

## 6. 마지막 보고 (세션 끝 메시지)

짧게 쓴다.
- 시간표 버전(바뀌었으면 이전 → 새 버전). `⚠ 강의 목록 변경`이 나왔으면 그 과목과 옮긴 강의 번호
- 오늘 처리한 과목과 PR 링크, 머지 여부(머지 못 했으면 이유). 없으면 "처리할 과목 없음"
- 매일 점검(`daily`) 과목마다 결과: 반영한 강의·PR 링크 또는 "아직 없음"
- 내일로 넘긴 과목
- 실패하거나 건너뛴 것(파일 오류, 빠진 연도, 그림 누락 수와 누락된 학습부 번호 — 사이트 맨 아래 안내와 같은 내용)

## 부록 A. 파일 구조

| 경로 | 내용 |
|---|---|
| `config/subjects.yaml` | 과목 매핑: slug ↔ 시간표 접두어 ↔ 드라이브 표기 ↔ 시험 표기, auto 여부, go_live |
| `state/timetable.json`, `logs/timetable.log` | 마지막 시간표 파싱 결과와 버전 기록 (auto/timetable-vNNN PR로만 변경) |
| `state/subjects/<slug>.json` | 과목 처리 상태 (done/skipped, verified, years, missing_years) |
| `state/sources/<slug>.json` | 읽은 드라이브 파일 id 목록 (past/guide) |
| `data/<slug>/meta.json · past.json · variants.json · chapters.json` | 과목 데이터 (형식: README.md) |
| `<slug>/index.html · card.json · figs/ · *_기출문제집.pdf` | 빌드 결과 (사이트) |
| `data/<slug>/ask/lectures.json · lecNN.txt` → `<slug>/ask/` | 학습부 Q&A 본문(정리본)과 색인 (tools/ask_index.py, 3-6b) |
| `src/ask.js · ask-core.js` → `assets/` · `cloudflare/` · `config/ask.json` | 「홍렌AI」 패널 · AI 답변 Worker(배포는 cloudflare/README.md) · Worker 주소 |
| `reports/<slug>.md` | 수집·판단 리포트 |
| `docs/variation-rules.md` | 변형 규칙 |
| `tools/` | timetable.py · renumber_lectures.py(시간표 강의 번호 변경 반영, 1단계) · state.py · extract_haeseol.py · compare_years.py · assemble.py · validate.py · build.py · pdf.py · smoke.js |

## 부록 B. 이번 구조를 만들 때 확인한 사실 (2026-11-16)

- 시간표 시트는 공개 링크로 읽을 수 없다(이 환경의 네트워크가 docs.google.com을 막는다). Google Drive 커넥터의 xlsx 내보내기만 된다. 2학기 블록은 날짜가 수식(`=I232+1`)으로 되어 있는데, timetable.py가 계산한다. 빨간 글씨(`FFFF0000`) 셀은 시험, 빨간 날짜 머리글은 휴일이다.
- 시트의 `레퍼런스` 탭에 과목명↔접두어·시험 키워드 정본이 있다. 새 과목 접두어가 생기면 여기를 보고 `config/subjects.yaml`을 고친다(PR로).
- 학과 드라이브 기출은 연도별 `YYYY 본과 2학년 2학기 <과목> 복원 (해설|수합)` 파일이다. 2024년 파일은 내분비·신경계 모두 없었다.
- `get_hwp_image`는 2025 신경계 해설 파일의 일부 그림에서 "BMP 형식이 아닙니다" 오류를 냈다.
