# 학습부 Q&A Worker 배포 (무료)

사이트의 「홍렌AI」는 Worker 없이도 **학습부 구절 검색**은 됩니다.
AI 답변을 받으려면 이 Worker를 한 번 배포하고 주소를 `config/ask.json`에 적습니다.

```
브라우저 ──질문──▶ Worker ──색인 읽기──▶ 사이트 <slug>/ask/ (GitHub Pages)
                     └──구절+질문──▶ Gemini → (실패 시) Groq → OpenRouter
```

## 1. 키 받기 (모두 무료)
- **Gemini (필수)**: Google AI Studio → Get API key
- Groq (선택, 예비): console.groq.com → API Keys
- OpenRouter (선택, 예비): openrouter.ai → Keys (`:free` 모델만 쓰므로 요금 없음)

키는 저장소·채팅 어디에도 붙여 넣지 말고 아래 2단계의 **비밀값**으로만 넣습니다.

## 2. Worker 만들기 — 방법 A: 대시보드(설치 없음)
1. dash.cloudflare.com 가입 → Workers & Pages → Create → **Create Worker** → 이름 `med-quiz-ask` → Deploy
2. **Edit code** → 기존 코드를 모두 지우고 `cloudflare/ask-worker.bundle.js` 내용을 통째로 붙여 넣기 → Deploy
3. Worker의 **Settings → Variables and Secrets**
   - Text: `SITE` = `https://a6442337-crypto.github.io/med-quiz`, `ALLOW_ORIGIN` = `https://a6442337-crypto.github.io`
   - Secret: `GEMINI_KEY` (선택: `GROQ_KEY`, `OPENROUTER_KEY`)
4. Worker 주소(예: `https://med-quiz-ask.<계정>.workers.dev`)를 복사

## 2. Worker 만들기 — 방법 B: 명령줄 (Node 설치된 PC)
```bash
cd cloudflare
npx wrangler login
npx wrangler secret put GEMINI_KEY
npx wrangler deploy
```

## 2-C. 자동 배포 (권장): Cloudflare에 GitHub 저장소 연결
한 번 연결해 두면 main에 Worker 코드가 바뀔 때마다 Cloudflare가 알아서 다시 배포합니다(붙여 넣기 불필요).
1. Worker `med-quiz-ask` → **Settings → Build → Connect** (Git repository) → GitHub 계정 연결 → 저장소 `med-quiz` 선택
2. Branch `main`, **Root directory `cloudflare`**, Build command 비움, Deploy command `npx wrangler deploy`
3. 저장. 배포가 되면 GitHub 커밋에 Cloudflare 확인 표시(Workers Builds)가 붙습니다. 비밀값(GEMINI_KEY 등)은 그대로 유지되고, `SITE`·`ALLOW_ORIGIN`은 wrangler.toml 값으로 배포됩니다.

## 3. 사이트에 연결
`config/ask.json`의 `worker`에 주소를 적고 빌드 → PR (Claude에게 "Worker 주소 이거야"라고 알려 주면 됩니다. 주소는 비밀값이 아님).

## 한도·보호
- Cloudflare Workers 무료: 하루 10만 요청. 색인 파일은 10분간 캐시.
- Worker가 IP당 10분 15회·하루 80회로 제한(인스턴스별, 최선 노력). `ALLOW_ORIGIN` 외 사이트에서 온 요청은 거절.
- 모델 이름은 정하지 않아도 된다: 기본 이름이 없어졌으면(404) Worker가 제공사 모델 목록에서 쓸 만한 무료 모델을 골라 다시 시도한다. 고른 모델은 `/health`에 보인다.
- Gemini 무료 한도를 넘기면 Groq → OpenRouter 순으로 넘어가고, 모두 실패하면 학습부 구절만 돌려줍니다.
- 무료 플랜 Gemini는 입력이 학습 개선에 쓰일 수 있으니 개인정보는 넣지 않습니다(색인에는 학생 이름·전화번호를 지워서 넣음).

## 마이노트 계정 동기화 (학번 + PIN)
- 같은 Worker의 `/auth`, `/notes`, `/logout`, `/pin` (cloudflare/notes.js). 저장소는 Cloudflare D1, 바인딩 이름 `DB`.
- 준비: Cloudflare → Storage & Databases → D1 → Create (이름 `med-quiz-notes`) → Database ID를 `wrangler.toml`의 `[[d1_databases]]`에 적어 main에 올리면 자동 배포. 표는 첫 요청 때 자동 생성.
- 저장 내용: 학번 SHA-256 해시, PIN PBKDF2 해시(사용자별 salt), 로그인 토큰 해시, 과목별 마이노트 JSON.
- PIN 초기화: 통계 페이지(stats.html) 맨 아래 「계정 리스트」의 「PIN 초기화」 버튼 또는 학번 입력칸. 기록은 남고 다음 로그인 때 새 PIN을 정한다(학번 해시는 `SHA-256("mq-sid:" + 학번 + ":")`).

## 제작자 이용 통계 (stats.html)
- 주소: `https://a6442337-crypto.github.io/med-quiz/stats.html#k=<STATS_KEY>` — 한 번 열면 그 브라우저가 키를 기억하고 주소에서 키를 지운다. 어디에도 링크하지 않는다.
- Worker 비밀값 `STATS_KEY`: 아무도 못 맞힐 긴 무작위 문자열(Settings → Variables and Secrets → Add → Secret).
- 방문 수(선택): GoatCounter(chase785) → Settings → API → New token, 권한은 통계 읽기만 → Worker 비밀값 `GC_TOKEN`. `GC_SITE`는 wrangler.toml에 있음. 없으면 그 칸만 빠지고 나머지는 보인다.
- D1 표 `nsum`·`daily`·`events`는 첫 요청 때 자동 생성. 기능 횟수·날짜별 활동은 이 기능을 배포한 뒤부터 쌓이고, 과목별 기록 요약은 예전 동기화분도 통계 페이지를 열 때마다 조금씩 채워진다.
