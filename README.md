# 🎀 ForMyKids — 7~8세를 위한 통합 게임 놀이터

파스텔톤 동화책(Storybook) 테마로 묶은 어린이 게임 플랫폼입니다.
**하나의 Vite 멀티페이지 앱(MPA)** 이라서 `npm run build` 한 번이면 런처와 게임 10종이
함께 빌드되고, PWA로 설치하면 **비행기 모드에서도** 동작합니다.

- 메인 런처에서 큰 카드를 눌러 게임을 고르고, 모든 게임 좌상단 **🏠 홈** 버튼으로 돌아옵니다.
- 점수·최고 기록·칭찬 도장(업적)·여권 스탬프는 **하나의 통합 저장소**(`shared/fmk-store.js`)로 관리됩니다.
- 프로필(아이별), **같이 하기(Co-op)**, 스크린 타임 제한, 부모님 대시보드를 지원합니다.

## 🎮 게임 10종

| | | |
|:---:|:---:|:---:|
| **🐾 짝꿍 친구 찾기**<br/><img src="docs/gifs/memory.gif" width="240" alt="짝꿍 친구 찾기"/> | **🎈 풍선 터트리기**<br/><img src="docs/gifs/popnpop.gif" width="240" alt="풍선 터트리기"/> | **🚀 우주선 똥 피하기**<br/><img src="docs/gifs/dodge.gif" width="240" alt="우주선 똥 피하기"/> |
| **🐱 동화책 미로 탈출**<br/><img src="docs/gifs/maze.gif" width="240" alt="동화책 미로 탈출"/> | **🔍 틀린그림찾기**<br/><img src="docs/gifs/spot.gif" width="240" alt="틀린그림찾기"/> | **🧩 조각조각 퍼즐**<br/><img src="docs/gifs/puzzle.gif" width="240" alt="조각조각 퍼즐"/> |
| **🧮 숫자 풍선 사냥**<br/><img src="docs/gifs/mathpop.gif" width="240" alt="숫자 풍선 사냥"/> | **🐸 개구리 길 건너기**<br/><img src="docs/gifs/frog.gif" width="240" alt="개구리 길 건너기"/> | **🔨 두더지 잡기**<br/><img src="docs/gifs/mole.gif" width="240" alt="두더지 잡기"/> |
| **🧠 반짝반짝 순서 기억**<br/><img src="docs/gifs/simon.gif" width="240" alt="반짝반짝 순서 기억"/> | **🔨🔨 두더지 같이 하기(대결)**<br/><img src="docs/gifs/mole-coop.gif" width="240" alt="두더지 같이 하기"/> | |

| 게임 | 폴더 | 놀이 | 기술 |
|------|------|------|------|
| 🐾 짝꿍 친구 찾기 | `games/memory/` | 같은 카드 찾기 기억력 놀이(6단계) · **같이 하기 턴제** | React |
| 🎈 풍선 터트리기 | `games/popnpop/` | 한글/영어/산수를 따라 입력해 팡! ✨황금 풍선 하트 회복 | React + Tailwind + framer-motion |
| 🚀 우주선 똥 피하기 | `games/dodge/` | 피하고 모으고 진화! 콤보·피버·똥비 이벤트·아이템 4종 | Vanilla Canvas |
| 🐱 동화책 미로 탈출 | `games/maze/` | 미로 6단계(3×3~17×17) · 🐾 발자국 길 · 난이도별 신기록 | Vanilla Canvas |
| 🔍 틀린그림찾기 | `games/spot/` | 다른 곳 찾기 · 따뜻해/차가워 힌트 · 📸 내 사진 모드 | Vanilla Canvas |
| 🧩 조각조각 퍼즐 | `games/puzzle/` | 명화/캐릭터/📸가족 사진 직소(16~80조각) · 응원 마일스톤 | Vanilla DOM |
| 🧮 숫자 풍선 사냥 | `games/mathpop/` | 초1~2 수학 5단계 — 정답 풍선을 콕! 실수해도 게임오버 없음 | Vanilla DOM |
| 🐸 개구리 길 건너기 | `games/frog/` | 차 피하고 통나무 타고 집까지 · 레벨 3+ 강 등장 | Vanilla Canvas |
| 🔨 두더지 잡기 | `games/mole/` | 60초 점수전 · **화면 분할 대결**(같은 스케줄 = 공정) | Vanilla DOM |
| 🧠 반짝반짝 순서 기억 | `games/simon/` | 동물 패드가 반짝인 순서 따라 누르기(도·미·솔·도 음) | Vanilla DOM |

## ▶️ 실행

```bash
npm install        # 최초 1회
npm run dev        # 개발 모드(HMR) — http://localhost:5173
npm run build      # dist/ 에 전체 플랫폼 빌드
npm run preview    # 빌드 결과 미리보기 — http://localhost:8080
```

- **가장 쉬운 방법(macOS):** `serve.command` 더블클릭 → 빌드 후 브라우저 자동 오픈
- **홈서버 배포:** `.env.deploy` 설정 후 `FMK_PLATFORM=linux/amd64 bash deploy.sh`
  (도커 이미지를 로컬 빌드 → `docker save | ssh docker load` 로 전송 → 원격 `compose up`)
- React 페이지는 ES 모듈을 쓰므로 `file://` 더블클릭이 아닌 **정적 서버**(preview/serve)로 열어야 합니다.

## 🧱 시스템 아키텍처

```
ForMyKids/
├── index.html               # 런처(메인) — 프로필 선택/같이 하기/설정/부모님 방 진입
├── src/
│   ├── games.config.js      # 게임 카드 레지스트리(카드 1줄 추가 = 런처 등록)
│   └── launcher/            # 런처 UI
├── games/<id>/              # 게임 페이지(자동으로 빌드 입력에 수집됨)
│   ├── index.html
│   ├── <id>.css / <id>.js
│   └── <id>-logic.js(.test.mjs)   # 순수 로직 + Node 단위 테스트
├── shared/                  # 플랫폼 공통 모듈
│   ├── fmk-store.js         # 통합 저장소: 프로필/기록/업적/여권/코업/대시보드 (localStorage)
│   ├── fmk-sound.js         # WebAudio 효과음·절차적 BGM(파일 없음) + 전역 음소거
│   ├── fmk-guard.js         # 크래시 가드(하얀 화면 방지 → 런처 복구) + SW 등록
│   ├── fmk-screentime.js    # 스크린 타임: 초과 시 친근한 잠금 오버레이
│   ├── fmk-confetti.js / fmk-stamp.js   # 폭죽·여권 스탬프 연출
│   └── theme.css            # 동화책 파스텔 디자인 토큰(--fmk-*)
├── public/sw.js             # 커스텀 서비스워커 — 게임 10종 통째로 프리캐시(오프라인)
├── backend/ + docker-compose.yml       # 클라우드 동기화 API(선택) + 배포 구성
└── tests/e2e/               # Playwright E2E(데스크톱/모바일 에뮬레이션)
```

### 플랫폼 공통 규칙

- **기록 계약**: 게임은 끝날 때 `recordPlay('<id>', { score|timeMs, level, stars, ... })` 한 번만 호출 —
  최고 기록·플레이 횟수·칭찬 도장(20종)·여권 스탬프·부모님 대시보드가 자동으로 굴러갑니다.
- **같이 하기(Co-op)**: 런처에서 두 아이를 선택하면 게임이 `getCoopProfiles()`로 감지해 UI를 바꿉니다
  (memory=턴제, mole=화면 분할 대결 · 위 보드는 180° 회전해 마주 앉아 플레이).
- **안정성 패턴**(모든 캔버스 게임): 이모지 **스프라이트 캐시**(렌더 후 픽셀 검증 → 실패 시 작은 폰트로
  재시도: 기기별 대형 이모지 렌더 실패 원천 차단) · **rAF 우선 예약 + 프레임 try/catch**(예외 1회로
  루프가 죽지 않음) · resize NaN 방어 · 탭 전환 시 자동 일시정지와 기록 시간 보정.
- **아이 배려 UX**: 모든 조작에 피드백(벽에 막히면 '콩!', 빈 구멍은 '콕'), 터치 타깃 ≥48px,
  `prefers-reduced-motion` 존중, 실패해도 비난 없는 문구, 홈 버튼 오탭 시 일시정지로 한 단계 보호.

### 테스트

```bash
npm test           # 순수 로직 단위 테스트 15개 스위트(store/sound/게임 로직 등)
npm run test:e2e   # Playwright E2E 40개(런처/프로필/코업/모바일 반응형/PWA)
```

여기에 더해 개발 시 **자동 플레이 봇**(Playwright)으로 각 게임을 실제로 완주시키며 검증합니다 —
예: 틀린그림찾기 봇은 두 캔버스의 픽셀 차이를 비교해 '다른 곳'을 스스로 찾아 탭합니다.

## 📜 버전 히스토리(요약)

| 버전 | 내용 |
|------|------|
| v1.16 | 전 게임 재미·UX 개선 + 멀티에이전트 감사 결함 일괄 수정 |
| v1.15 | 🧠 반짝반짝 순서 기억 |
| v1.14 | 🔨 두더지 잡기(혼자/같이 하기 분할 대결) |
| v1.13 | 🧮 숫자 풍선 사냥 + 🐸 개구리 길 건너기 |
| v1.12 | 🚀 똥 피하기 v2 리뉴얼(아이템/콤보/똥비/피버) |
| v1.11 | PWA 앱 패키징 — 비행기 모드 단독 실행 |
| v1.10 | 여권 완성 환생(Prestige) + 추억 사진 로더 |
| v1.9 | 여권 스탬프북 보상 시스템 |
| v1.8 | 같이 하기(Co-op) 모드 |
| v1.7 | 여행 모드(오프라인 동기화 큐) + 부모님 대시보드 |
