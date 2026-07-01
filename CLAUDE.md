# CLAUDE.md

Guidance for AI assistants (Claude Code) working in this repository.

## What this is

**ForMyKids** (우리 아이 추억 놀이터) is an **offline-first PWA game platform for 7–8 year old kids**, in Korean. It bundles a launcher (main screen) and six mini-games into **one Vite multi-page app (MPA)**: a single `npm run build` produces the whole platform, and games share common code (React, theme, sound, record store) via automatic code-splitting.

- **Frontend**: Vanilla JS + React 18 games, one shared `localStorage` record store, a hand-rolled service worker for offline/airplane-mode use.
- **Backend**: a tiny optional Express + MariaDB "cloud sync" API (`/api/sync`). The app works fully offline without it.
- **Current version**: v1.11.0 (see git log; version bumps are the primary changelog — the README lags behind).

> **The README is outdated** (describes v1.0–1.3 with only 3 games and no backend/PWA). Trust the code and this file over the README. If you make user-facing changes, prefer updating this file; only touch README if asked.

## Language & tone convention

**All code comments, commit messages, and UI strings are in Korean.** Match this. Commit messages follow `feat(vX.Y.Z): <한 줄 요약>` (Conventional-Commits-ish, Korean summary). Bump the version on meaningful feature work and keep it consistent across `package.json`, `docker-compose.yml` header, and the commit prefix.

## Commands

```bash
npm install            # first time only
npm run dev            # Vite dev server + HMR (all pages hot-reload). Default :5173
npm run build          # single build → dist/ (launcher + all 6 games)
npm run preview        # serve dist/ at http://localhost:8080

# Unit tests — plain Node, no test runner, each file is executable via node
npm test               # runs ALL unit tests (shared/* + per-game *-logic tests)
npm run test:store     # individual suites: :store :sound :syncqueue :dashboard
npm run test:coop      #   :passport :pwa :maze :spot :puzzle :memory
npm run test:e2e       # Playwright E2E (auto-starts `vite --port 5173`)
npm run test:e2e:ui    # Playwright UI mode

npm run deploy         # bash deploy.sh — local docker build → save|ssh load → remote compose up
```

React games need a static server (ES modules) — open via `preview`/`dev`, **not** `file://`. On macOS, double-clicking `serve.command` builds then opens the browser.

## Architecture

### MPA build (`vite.config.js`)
`collectPages()` auto-registers every `games/<id>/index.html` as a build input (plus the root `index.html` launcher). **Adding a game folder requires no vite config change.** `base: './'` → relative asset paths so the build runs from any subpath or static host.

### Shared record store — `shared/fmk-store.js` (the core, ~65KB)
Single source of truth, persisted to `localStorage` key **`fmk:v1`** as one JSON blob (schema v2, **multi-profile**). Falls back to in-memory storage when `localStorage` is unavailable (private mode / `file://`) so it never crashes. Holds: per-child **profiles** (name/avatar/themeColor), per-game **records** (`plays`, `bestScore` max / `bestTimeMs` min, `meta`), **achievements** (칭찬 도장), **passport** stamps, **screen-time** limits, **coop** state, and cloud-sync metadata.

Games' one required integration is:
```js
import { recordPlay } from '../../shared/fmk-store.js'
recordPlay('<id>', { score, timeMs, level, stars, stage, mode })  // updates bests + judges achievements
```
Other API: profiles (`getProfiles/createProfile/updateProfile/deleteProfile/setActiveProfile`), `getDashboard/getGameStats/getAchievements`, passport (`awardPassportStamp/prestigePassport/getPassport`), screen time (`setDailyLimit/addUsageToday/isOverLimit/getScreenInfo`), coop (`setCoop/getCoopProfileIds/isCoop`), sync (`initSync/getSyncStatus/exportState/importState`), and `selfHeal()` (data self-repair used by crash guards).

### Other shared modules — `shared/`
All are **Node/SSR-safe** (browser APIs are guarded so tests can import them):
- `fmk-sound.js` — procedural WebAudio SFX/BGM (no mp3 files); mute shared via `localStorage('fmk-muted')`. Import via `fmk-audio.js` (`import * as audio`), a stable re-export facade (TTS was removed in v1.9.0).
- `fmk-confetti.js` — dependency-free canvas confetti (`celebrate()`, `fire()`), reduced-motion aware.
- `fmk-stamp.js` — passport-stamp "쾅!" slam animation (`dropStamp`).
- `fmk-guard.js` — global crash guard (traps `onerror`/`unhandledrejection` → `selfHeal()` → cute fallback UI) + `registerServiceWorker()` (PROD only). Called at the top of the launcher and each game.
- `ErrorBoundary.jsx` — React counterpart to fmk-guard, used by the React games.
- `fmk-screentime.js` — `installGameGuard()`: healthy-playtime timer + lock overlay when the daily limit is hit (coop locks if either child is over).
- `fmk-photos.js` / `fmk-photoinput.js` — IndexedDB photo storage + canvas compression (custom puzzle image, memory photos); keeps large Base64 out of the sync payload (store keeps only a `photoId`).
- `fmk-syncqueue.js` — IndexedDB offline sync queue ("travel mode"); whole-payload Last-Writer-Wins, drained when back online.
- `theme.css` — shared "Storybook" pastel design system (tokens like `--fmk-primary`, set per active profile). Vanilla games `<link>` it; React games `import` it in `main.jsx`.

### Games — `games/<id>/`
| id | title | type | logic+test |
|----|-------|------|-----------|
| `memory` | 짝꿍 친구 찾기 | React | `src/gameLogic.js` + `.test.mjs` |
| `popnpop` | 풍선 터트리기 | React (+ framer-motion, Tailwind) | logic in hooks/constants |
| `dodge` | 우주선 똥 피하기 | Vanilla Canvas + rAF | — |
| `maze` | 동화책 미로 탈출 | Vanilla JS | `maze-logic.js` + `.test.mjs` |
| `spot` | 틀린그림찾기 | Vanilla JS | `spot-logic.js` + `.test.mjs` |
| `puzzle` | 조각조각 퍼즐 | Vanilla JS | `puzzle-logic.js` + `.test.mjs` |

**Convention: pure game logic lives in a `*-logic.js` module with a sibling `*-logic.test.mjs`** (Node-runnable, no DOM), keeping the DOM/render code thin and testable. Follow this for new vanilla games.

### Launcher — `src/launcher/main.js`
Builds the main screen from the `src/games.config.js` registry and reads fmk-store. Renders: game cards with per-game stats, growth report, achievements/passport, **Parents' Room (부모님 방)** behind a multiplication gate (dashboard charts, custom-puzzle photo upload, screen-time limits), multi-profile management, coop, and cloud sync/export-import.

### PWA — `public/sw.js` + `public/manifest.json`
Hand-rolled service worker (no Workbox), cache version **`v8`**. On install it precaches all 7 HTML shells **and parses each to cache its hashed `/assets/*.js|css`**, so a never-opened game still runs cold in airplane mode. HTML navigations = stale-while-revalidate; other GETs = cache-first; `/api/` bypasses cache (the sync queue is the offline fallback). **Bump `CACHE_VERSION` in `sw.js` whenever assets change on deploy.**

### Backend — `backend/` (optional)
Express + MariaDB (`mysql2`). Three routes: `GET /api/health`, `GET /api/sync?id=`, `POST /api/sync` (whole-payload upsert; client does Last-Writer-Wins by timestamp). Schema init retries in the background (`fmk_users` table). Not required for the app to work.

### Deploy — `deploy.sh` + `docker-compose.yml`
**Image-based** home-server deploy: build images locally → `docker save | gzip | ssh docker load` → remote `docker compose up -d` (no remote build). Reuses an **existing external `mariadb-server` container** on a shared docker network — it does **not** start its own DB. Secrets live in `.env` (DB, scp'd to remote) and `.env.deploy` (SSH target, local-only, never transferred). Both are gitignored; copy from `.env.example`.

## Adding a new game (the intended extension path)
1. Create `games/<id>/index.html` (React or vanilla). Apply the theme (`../../shared/theme.css` or `import`), add the home button `<a class="fmk-home-btn" href="../../index.html">🏠</a>`, and install the crash guard.
2. (optional) On game end, `recordPlay('<id>', {...})`. For vanilla games, put testable logic in `<id>-logic.js` + a `<id>-logic.test.mjs`.
3. Add one entry to `src/games.config.js` (`id`, `title`, `sub`, `icon`, `floaters`, `c1`/`c2`/`ink` colors, `path`) → the launcher card appears automatically.
4. Add the game's HTML shell to `public/sw.js` precache list and bump `CACHE_VERSION`.
5. Add a `test:<id>` script to `package.json` and include it in the `test` chain.

## Testing conventions
- **Unit tests use plain Node** (`node file.test.mjs`) with `assert` — no Jest/Vitest. Keep them DOM-free so they run headless. Every shared module and every vanilla game's logic has one.
- **E2E** uses Playwright (`tests/e2e/`); desktop Chromium runs all specs, mobile projects run only `@mobile`-tagged specs. The config auto-starts the Vite dev server.
- Run `npm test` before committing logic changes; run `npm run test:e2e` for UI/flow changes.

## Working agreements
- Keep shared modules browser-guarded and offline-safe (no hard dependency on `window`/`localStorage`/network at import time).
- No new runtime CDN dependencies — offline-first is a hard requirement (confetti/sound are deliberately dependency-free).
- Preserve the multi-profile / coop / screen-time invariants in `fmk-store.js`; changes to the `fmk:v1` schema need a version field bump and migration.
- Comments and commit messages in Korean; version-bump commits as described above.
