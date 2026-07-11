/* ===================================================================
   동화책 미로 탈출 (Storybook Maze Escape)
   -------------------------------------------------------------------
   · 좌상단 출발(🐱) → 우하단 도착(🐟) 으로 이동하면 탈출 성공.
   · 난이도 6단계: 🐣3×3 / 🐥5×5 / 🦄7×7 / 👑9×9 / 🌋13×13 / 🌌17×17 (level 1~6)
   · 미로 생성/난이도/별 배치는 ./maze-logic.js (순수·테스트 가능)
   · 조작: 키보드 ↑↓←→ / 스와이프 / 가상 D-패드. 셀 사이를 Lerp 로 부드럽게 글라이드.
   · 이동 중 입력은 큐에 쌓여 자연스럽게 연결됨(연속 이동/방향 전환).
   · 도착 시 recordPlay('maze', { timeMs, level, stars }) 를 정확히 1회 호출.
   =================================================================== */
import { recordPlay, getGameStats, awardPassportStamp } from '../../shared/fmk-store.js'
import { celebrate } from '../../shared/fmk-confetti.js'
import { dropStamp } from '../../shared/fmk-stamp.js' // 여권 스탬프 '쾅!' 획득 연출
import { installCrashGuard, registerServiceWorker } from '../../shared/fmk-guard.js'
import { installGameGuard } from '../../shared/fmk-screentime.js'
import { N, E, S, W, DX, DY, LEVELS, buildMaze, placeStars } from './maze-logic.js'
import * as sfx from '../../shared/fmk-sound.js'

installCrashGuard({ homeHref: '../../index.html' }) // 하얀 화면 방지 → 런처 복구
registerServiceWorker('../../sw.js')                // 오프라인 캐싱(운영 빌드)
sfx.armBGM('lively')                                // 첫 제스처에 경쾌한 게임 BGM 루프
installGameGuard({ homeHref: '../../index.html' })  // 스크린 타임: 초과 시 잠금

;(() => {
  'use strict';

  // ---------- DOM ----------
  const canvas = document.getElementById('maze');
  const ctx = canvas.getContext('2d');
  const hud = document.getElementById('hud');
  const dpad = document.getElementById('dpad');
  const lvIcon = document.getElementById('lvIcon');
  const lvLabel = document.getElementById('lvLabel');
  const timeLabel = document.getElementById('timeLabel');
  const starLabel = document.getElementById('starLabel');
  const startScreen = document.getElementById('startScreen');
  const winScreen = document.getElementById('winScreen');
  const winTimeEl = document.getElementById('winTime');
  const winStarsEl = document.getElementById('winStars');
  const newAchievesEl = document.getElementById('newAchieves');
  const btnReplay = document.getElementById('btnReplay');
  const btnChoose = document.getElementById('btnChoose');

  // ---------- 유틸 ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  function fmtTime(ms) {
    const t = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(t / 60);
    const s = t % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  // ---------- 게임 상태 ----------
  let state = 'start';        // 'start' | 'playing' | 'win'
  let level = 2;
  let cols = 5, rows = 5;
  let grid = [];
  let stars = [];
  let starsGot = 0;
  let cat = { cx: 0, cy: 0 };
  let catPix = { x: 0, y: 0 };   // 보간 중인 픽셀 위치
  let catTarget = { x: 0, y: 0 };
  let moving = false;
  let queuedDir = 0;             // 이동 중 들어온 다음 입력(큐)

  let startedAt = 0;
  let elapsedMs = 0;
  let finishedMs = 0;
  let recorded = false;

  const MOVE_DUR = 0.14;         // 한 칸 글라이드 시간(초) — 부드럽게
  const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  let bump = null;               // 벽에 막혔을 때 '콩!' 넛지 { dx, dy, t, max }
  let heldDir = 0;               // D-패드 꾹 누르기(연속 이동)
  let visited = new Set();       // 🐾 지나온 칸(발자국 길)
  let floatTexts = [];           // 캔버스 위 응원 문구
  let pausedTimerMs = -1;        // 탭이 가려진 동안의 경과시간 보존(승리 기록에도 반영)
  const CHEER = ['반짝반짝!', '대단해!', '하나 더!', '멋져요!'];

  // ---------- 화면 크기 / DPR ----------
  let dpr = 1;
  let board = { px: 0, py: 0, size: 0, cell: 0 };

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    const Wp = window.innerWidth;
    const Hp = window.innerHeight;

    // 가로모드: D-패드가 우측에 있으므로 아래 여백 대신 우측 영역을 비워 보드를 크게
    const landscape = Wp > Hp;
    const marginTop = clamp(Hp * 0.09, 64, 110);
    const marginBottom = landscape ? clamp(Hp * 0.06, 16, 48) : clamp(Hp * 0.16, 120, 220);
    const availH = Hp - marginTop - marginBottom;
    const padZone = landscape ? Math.min(Wp * 0.34, 300) : 0; // 우측 D-패드 예약 폭
    const sideM = clamp(Wp * 0.06, 16, 48);
    const availW = Wp - padZone - sideM * 2;

    // 큰 미로(13×13·17×17)도 화면 밖으로 안 나가도록: 가용 영역에 꽉 맞추고 셀을 동적 축소.
    let size = Math.max(1, Math.min(availW, availH));
    // 큰 태블릿/PC 에서 보드가 지나치게 커지지 않도록 상한선(600px). board.px/py 가 중앙 정렬을 유지.
    size = Math.min(size, 600);
    const cell = Math.max(1, Math.floor(size / cols));
    size = cell * cols;

    board.cell = cell;
    board.size = size;
    board.px = Math.round(sideM + (availW - size) / 2); // 세로모드에선 기존과 동일한 중앙 정렬
    board.py = Math.round(marginTop + (availH - size) / 2);

    canvas.width = Math.round(Wp * dpr);
    canvas.height = Math.round(Hp * dpr);
    canvas.style.width = Wp + 'px';
    canvas.style.height = Hp + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (!moving) {
      catPix = cellCenter(cat.cx, cat.cy);
      catTarget = { x: catPix.x, y: catPix.y };
    } else {
      // 리사이즈/회전 중 진행 중인 이동: 좌표계 불일치로 인한 슬라이드 점프 방지 위해
      // 목적지 칸으로 즉시 스냅(고양이는 논리적으로 이미 목적 칸에 있음).
      catTarget = cellCenter(cat.cx, cat.cy);
      catPix = { x: catTarget.x, y: catTarget.y };
      moving = false;
      if (reachedGoal()) win();
      else if (queuedDir) { const d = queuedDir; queuedDir = 0; startMove(d); }
    }
  }

  function cellCenter(cx, cy) {
    return {
      x: board.px + cx * board.cell + board.cell / 2,
      y: board.py + cy * board.cell + board.cell / 2,
    };
  }

  // ---------- 시작 / 리셋 ----------
  function startGame(lv) {
    // 기록되는 level 과 실제 플레이 난이도가 항상 일치하도록 검증을 먼저
    const def = LEVELS[lv] || LEVELS[2];
    level = LEVELS[lv] ? lv : 2;
    cols = rows = def.size;
    lvIcon.textContent = def.icon;
    lvLabel.textContent = def.name;

    grid = buildMaze(cols, rows);
    stars = placeStars(cols, rows, def.stars);
    starsGot = 0;

    cat.cx = 0; cat.cy = 0;
    moving = false;
    queuedDir = 0;
    heldDir = 0;
    bump = null;
    startedAt = 0;
    elapsedMs = 0;
    finishedMs = 0;
    recorded = false;
    pausedTimerMs = -1;
    particles.length = 0;   // 직전 판의 폭죽이 새 보드 위에 남지 않게
    floatTexts.length = 0;
    visited = new Set([0]); // 출발 칸부터 발자국

    resize();
    catPix = cellCenter(0, 0);
    catTarget = { x: catPix.x, y: catPix.y };

    updateHud();

    state = 'playing';
    startScreen.classList.remove('is-open');
    winScreen.classList.remove('is-open');
    hud.classList.remove('is-hidden'); hud.setAttribute('aria-hidden', 'false');
    dpad.classList.remove('is-hidden'); dpad.setAttribute('aria-hidden', 'false');
  }

  function backToChoose() {
    state = 'start';
    queuedDir = 0;
    hud.classList.add('is-hidden'); hud.setAttribute('aria-hidden', 'true');
    dpad.classList.add('is-hidden'); dpad.setAttribute('aria-hidden', 'true');
    winScreen.classList.remove('is-open');
    startScreen.classList.add('is-open');
  }

  // 값이 바뀔 때만 DOM 갱신(매 프레임 textContent 재작성으로 인한 리플로 방지)
  let lastHudTime = '', lastHudStar = '';
  function updateHud() {
    const t = fmtTime(elapsedMs);
    if (t !== lastHudTime) { lastHudTime = t; timeLabel.textContent = t; }
    const s = starsGot + '/' + (stars.length || 0); // 몇 개 남았는지 보여줘 수집 동기 부여
    if (s !== lastHudStar) { lastHudStar = s; starLabel.textContent = s; }
  }

  // ---------- 이동 (Lerp 글라이드 + 입력 큐) ----------
  // 즉시 한 칸 이동 시작(벽/경계 검사 통과 시). 성공하면 true.
  // 벽에 막히면 '콩!' — 고양이 넛지 + 낮은음(무반응 조작 방지: 아이가 고장으로 오해하지 않게)
  function bumpWall(dir) {
    if (bump) return;
    bump = { dx: DX[dir], dy: DY[dir], t: 0.18, max: 0.18 };
    try { sfx.note(170, 0.09, 0.06); } catch (e) {}
  }

  function startMove(dir) {
    if (state !== 'playing') return false;
    const idx = cat.cy * cols + cat.cx;
    if (grid[idx] & dir) { bumpWall(dir); return false; }  // 그 방향에 벽 → 콩!
    const nx = cat.cx + DX[dir];
    const ny = cat.cy + DY[dir];
    if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) { bumpWall(dir); return false; }

    if (startedAt === 0) startedAt = performance.now(); // 첫 이동에 타이머 시작

    cat.cx = nx;
    cat.cy = ny;
    catTarget = cellCenter(nx, ny);
    moving = true;
    visited.add(ny * cols + nx); // 🐾 발자국 길

    for (const s of stars) {
      if (!s.got && s.x === nx && s.y === ny) {
        s.got = true; starsGot++; burst(catTarget.x, catTarget.y);
        try { sfx.star(); } catch (e) {}
        floatText(catTarget.x, catTarget.y - board.cell * 0.55, CHEER[(starsGot - 1) % CHEER.length]);
        // 별을 다 모으면 특별 축하(수집이 '꼭 하고 싶은 것'이 되게)
        if (starsGot === stars.length && stars.length > 0) {
          burst(catTarget.x, catTarget.y);
          floatText(catTarget.x, catTarget.y - board.cell * 1.1, '별 다 모았어요! 🌟');
          try { sfx.correct(); } catch (e) {}
        }
        updateHud();
      }
    }
    return true;
  }

  function floatText(x, y, text) {
    floatTexts.push({ x, y, text, life: 0, maxLife: 1.0 });
    if (floatTexts.length > 6) floatTexts.shift();
  }

  // 입력 진입점: 이동 중이면 큐에 쌓아 자연스럽게 연결, 아니면 즉시 이동.
  function requestMove(dir) {
    if (state !== 'playing') return;
    if (moving) { queuedDir = dir; return; }
    startMove(dir);
  }

  function reachedGoal() {
    return cat.cx === cols - 1 && cat.cy === rows - 1;
  }

  function win() {
    if (state !== 'playing') return;
    state = 'win';
    queuedDir = 0;
    heldDir = 0;
    // 탭이 가려진 채로 끝난 경우에도 가려진 시간이 기록에 포함되지 않도록 보정 적용
    finishedMs = pausedTimerMs >= 0 ? pausedTimerMs : (startedAt ? performance.now() - startedAt : 0);
    elapsedMs = finishedMs;

    // 난이도별 이전 최고 기록(신기록 배지) — 저장하기 '전'에 읽는다
    let prevBest = null;
    try {
      const m = getGameStats('maze').meta || {};
      const v = m.bestTimeByLevel ? Number(m.bestTimeByLevel[String(level)]) : NaN;
      if (Number.isFinite(v) && v > 0) prevBest = v;
    } catch (e) {}
    const isRecord = prevBest != null && finishedMs > 0 && finishedMs < prevBest;

    let res = null;
    if (!recorded) {
      recorded = true;
      try { res = recordPlay('maze', { timeMs: Math.max(1, Math.round(finishedMs)), level: level, stars: starsGot }); } catch (e) {}
    }

    // 최고 난이도·신기록은 웅장한 팡파레, 그 외엔 산뜻한 클리어 징글
    try { (level >= 5 || isRecord) ? sfx.fanfare() : sfx.win(); } catch (e) {}

    winTimeEl.textContent = fmtTime(finishedMs);
    winStarsEl.textContent = '⭐ ' + starsGot + '/' + stars.length + (stars.length && starsGot === stars.length ? ' 🌟' : '');
    const recEl = document.getElementById('winRecord');
    if (recEl) {
      recEl.classList.toggle('is-hidden', !isRecord);
      if (isRecord) recEl.textContent = '🏆 신기록! ' + fmtTime(prevBest) + ' → ' + fmtTime(finishedMs);
    }
    showNewAchievements(res && res.newlyUnlocked);

    confetti();
    if (!REDUCED) { try { celebrate(); } catch (e) {} } // 미로 탈출 성공! 화면 전체 폭죽
    try { const award = awardPassportStamp(); if (award) dropStamp(award); } catch (e) {} // 여권 스탬프 '쾅!'
    hud.classList.add('is-hidden'); hud.setAttribute('aria-hidden', 'true');
    dpad.classList.add('is-hidden'); dpad.setAttribute('aria-hidden', 'true');
    winScreen.classList.add('is-open');
  }

  function showNewAchievements(list) {
    if (!newAchievesEl) return;
    if (!list || !list.length) { newAchievesEl.innerHTML = ''; newAchievesEl.classList.add('is-hidden'); return; }
    newAchievesEl.classList.remove('is-hidden');
    newAchievesEl.innerHTML =
      '<div class="na-title">새 칭찬 도장! 🎉</div>' +
      list.map((a) =>
        '<div class="na-item"><span class="na-icon">' + a.icon + '</span><span class="na-name">' + a.title + '</span></div>'
      ).join('');
  }

  // ---------- 파티클 ----------
  let particles = [];
  const PARTY = ['#ff8fb1', '#ffd93b', '#9fe3b0', '#a8d8ff', '#d7c3ff', '#ffb38a'];
  function burst(x, y) {
    for (let i = 0; i < (REDUCED ? 4 : 14); i++) {
      const a = rand(0, Math.PI * 2);
      const s = rand(60, 200);
      particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0, maxLife: rand(0.4, 0.8), size: rand(3, 7), col: PARTY[(Math.random() * PARTY.length) | 0], grav: 240 });
    }
  }
  function confetti() {
    const g = cellCenter(cols - 1, rows - 1);
    for (let i = 0; i < (REDUCED ? 10 : 40); i++) {
      const a = rand(0, Math.PI * 2);
      const s = rand(80, 320);
      particles.push({ x: g.x, y: g.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 120, life: 0, maxLife: rand(0.6, 1.2), size: rand(4, 9), col: PARTY[(Math.random() * PARTY.length) | 0], grav: 300 });
    }
  }

  // ---------- 그리기 ----------
  function drawEmoji(emoji, x, y, size) {
    ctx.font = size + 'px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji, x, y);
  }

  function drawBoard() {
    const { px, py, size, cell } = board;
    if (!size) return;

    const r = Math.min(22, cell * 0.5);
    ctx.save();
    ctx.shadowColor = 'rgba(150,110,160,0.25)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 10;
    roundRect(px - 6, py - 6, size + 12, size + 12, r + 6);
    ctx.fillStyle = '#fffdf8';
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = 'rgba(159, 230, 176, 0.35)';
    ctx.fillRect(px + (cols - 1) * cell, py + (rows - 1) * cell, cell, cell);
    ctx.fillStyle = 'rgba(255, 195, 221, 0.30)';
    ctx.fillRect(px, py, cell, cell);

    // 🐾 발자국 길 — 지나온 칸을 옅은 라벤더로(큰 미로에서 '가본 길' 구분 → 좌절 대신 탐험)
    ctx.fillStyle = 'rgba(182, 155, 255, 0.10)';
    for (const idx of visited) {
      const vx = idx % cols, vy = (idx / cols) | 0;
      if ((vx === 0 && vy === 0) || (vx === cols - 1 && vy === rows - 1)) continue;
      ctx.fillRect(px + vx * cell, py + vy * cell, cell, cell);
    }

    ctx.strokeStyle = '#b69bff';
    ctx.lineWidth = Math.max(2, cell * 0.07);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const wbits = grid[y * cols + x];
        const x0 = px + x * cell, y0 = py + y * cell, x1 = x0 + cell, y1 = y0 + cell;
        if (wbits & N) { ctx.moveTo(x0, y0); ctx.lineTo(x1, y0); }
        if (wbits & W) { ctx.moveTo(x0, y0); ctx.lineTo(x0, y1); }
        if (wbits & E) { ctx.moveTo(x1, y0); ctx.lineTo(x1, y1); }
        if (wbits & S) { ctx.moveTo(x0, y1); ctx.lineTo(x1, y1); }
      }
    }
    ctx.stroke();

    const es = cell * 0.5;
    for (const s of stars) {
      if (s.got) continue;
      const c = cellCenter(s.x, s.y);
      const bob = REDUCED ? 0 : Math.sin(performance.now() / 400 + s.x + s.y) * cell * 0.05;
      drawEmoji('⭐', c.x, c.y + bob, es);
    }

    const goal = cellCenter(cols - 1, rows - 1);
    const gbob = REDUCED ? 0 : Math.sin(performance.now() / 350) * cell * 0.06;
    drawEmoji('🐟', goal.x, goal.y + gbob, cell * 0.62);

    for (const p of particles) {
      ctx.globalAlpha = clamp(1 - p.life / p.maxLife, 0, 1);
      ctx.fillStyle = p.col;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 응원 문구(별 획득 등) — 위로 떠오르며 사라짐
    for (const t of floatTexts) {
      const p2 = t.life / t.maxLife;
      ctx.globalAlpha = clamp(1 - p2, 0, 1);
      ctx.font = '700 ' + Math.max(14, cell * 0.42) + 'px "Jua","Fredoka",sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.strokeText(t.text, t.x, t.y - p2 * 28);
      ctx.fillStyle = '#8a5cc7';
      ctx.fillText(t.text, t.x, t.y - p2 * 28);
    }
    ctx.globalAlpha = 1;

    // 벽에 막혔을 때 '콩!' 넛지 오프셋
    let cx2 = catPix.x, cy2 = catPix.y;
    if (bump) {
      const k = Math.sin((1 - bump.t / bump.max) * Math.PI) * cell * 0.12;
      cx2 += bump.dx * k;
      cy2 += bump.dy * k;
    }
    drawEmoji('🐱', cx2, cy2, cell * 0.66);
  }

  function roundRect(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // ---------- 메인 루프 ----------
  let lastTime = 0;
  let rafId = 0;            // 진행 중인 rAF 핸들(탭 숨김 시 취소용)
  function loop(now) {
    // rAF 를 먼저 예약 → 프레임 도중 예외가 나도 루프가 영구 정지하지 않는다(dodge v2 패턴)
    rafId = requestAnimationFrame(loop);
    let dt = (now - lastTime) / 1000;
    lastTime = now;
    if (!isFinite(dt) || dt < 0) dt = 0;
    dt = Math.min(dt, 0.05);
    try {

    // D-패드 꾹 누르기: 이동이 끝나면 누르고 있는 방향으로 계속 글라이드
    if (state === 'playing' && !moving && heldDir) startMove(heldDir);

    if (moving) {
      const dx = catTarget.x - catPix.x;
      const dy = catTarget.y - catPix.y;
      const dist = Math.hypot(dx, dy);
      const step = (board.cell / MOVE_DUR) * dt; // 한 칸 = MOVE_DUR 초
      if (dist <= step || dist < 0.5) {
        catPix.x = catTarget.x;
        catPix.y = catTarget.y;
        moving = false;
        if (reachedGoal()) win();
        else if (queuedDir) { const d = queuedDir; queuedDir = 0; startMove(d); } // 큐 입력 연결
      } else {
        catPix.x += (dx / dist) * step;
        catPix.y += (dy / dist) * step;
      }
    }

    if (state === 'playing' && startedAt) {
      elapsedMs = performance.now() - startedAt;
      updateHud();
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) { particles.splice(i, 1); continue; }
      p.vy += p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    if (bump) { bump.t -= dt; if (bump.t <= 0) bump = null; }
    for (let i = floatTexts.length - 1; i >= 0; i--) {
      const t = floatTexts[i];
      t.life += dt;
      if (t.life >= t.maxLife) floatTexts.splice(i, 1);
    }

    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    drawBoard();

    } catch (err) { console.error(err); } // 일시적 프레임 오류로 게임 전체가 죽지 않게
  }

  // ---------- 입력 ----------
  function onKeyDown(e) {
    if (state === 'playing') {
      if (e.key === 'ArrowUp')    { e.preventDefault(); requestMove(N); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); requestMove(E); return; }
      if (e.key === 'ArrowDown')  { e.preventDefault(); requestMove(S); return; }
      if (e.key === 'ArrowLeft')  { e.preventDefault(); requestMove(W); return; }
    }
    // 플레이 중이 아닐 땐 preventDefault 하지 않음 — 오버레이 카드 키보드 스크롤 허용
  }

  let touchStart = null;
  function onTouchStart(e) {
    if (state !== 'playing') return;
    if (touchStart) return; // 두 번째 손가락은 무시(첫 스와이프 추적 유지)
    const t = e.changedTouches[0];
    touchStart = { id: t.identifier, x: t.clientX, y: t.clientY };
  }
  function onTouchEnd(e) {
    if (state !== 'playing' || !touchStart) return;
    let t = null;
    for (const c of e.changedTouches) { if (c.identifier === touchStart.id) { t = c; break; } }
    if (!t) return; // 짝이 다른 손가락이면 무시
    const dx = t.clientX - touchStart.x;
    const dy = t.clientY - touchStart.y;
    touchStart = null;
    const adx = Math.abs(dx), ady = Math.abs(dy);
    if (Math.max(adx, ady) < 24) return;
    if (adx > ady) requestMove(dx > 0 ? E : W);
    else requestMove(dy > 0 ? S : N);
  }

  function bindPad(btn, dir) {
    if (!btn) return;
    // 꾹 누르면 연속 이동(키보드 자동반복과 동일한 감각) — heldDir 은 loop 에서 소비
    const press = (e) => { e.preventDefault(); btn.classList.add('is-pressed'); heldDir = dir; requestMove(dir); };
    const release = () => { btn.classList.remove('is-pressed'); if (heldDir === dir) heldDir = 0; };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointerleave', release);
    btn.addEventListener('pointercancel', release);
    window.addEventListener('pointerup', release); // 버튼 밖에서 떼도 확실히 해제
  }

  // ---------- 초기화 ----------
  function init() {
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', resize);
    window.addEventListener('keydown', onKeyDown);
    canvas.addEventListener('touchstart', onTouchStart, { passive: true });
    canvas.addEventListener('touchend', onTouchEnd, { passive: true });

    bindPad(document.getElementById('btnUp'), N);
    bindPad(document.getElementById('btnRight'), E);
    bindPad(document.getElementById('btnDown'), S);
    bindPad(document.getElementById('btnLeft'), W);

    startScreen.querySelectorAll('.level-btn').forEach((b) => {
      b.addEventListener('click', () => {
        const lv = parseInt(b.getAttribute('data-level'), 10) || 2;
        startGame(lv);
      });
    });

    btnReplay.addEventListener('click', () => startGame(level));
    btnChoose.addEventListener('click', backToChoose);

    // 소리 켜기/끄기(플랫폼 공통 UX — dodge 와 동일한 코너 버튼)
    const btnMute = document.getElementById('btnMute');
    const refreshMuteIcon = () => {
      const m = (() => { try { return sfx.isMuted(); } catch (e) { return false; } })();
      if (btnMute) { btnMute.textContent = m ? '🔇' : '🔊'; btnMute.setAttribute('aria-label', m ? '소리 켜기' : '소리 끄기'); }
    };
    refreshMuteIcon();
    if (btnMute) btnMute.addEventListener('click', () => { try { sfx.toggleMute(); } catch (e) {} refreshMuteIcon(); });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        // 탭이 가려지면 rAF 폭주/긴 dt 점프를 막기 위해 루프 일시정지.
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        // 완주시간(=점수)에 가려진 동안의 벽시계 시간이 포함되지 않도록 경과시간을 보관.
        pausedTimerMs = startedAt ? (performance.now() - startedAt) : -1;
      } else {
        // 가려진 동안 흐른 시간을 빼고 타이머를 멈춘 지점부터 이어가도록 startedAt 재기준.
        if (pausedTimerMs >= 0 && startedAt) { startedAt = performance.now() - pausedTimerMs; }
        pausedTimerMs = -1;
        // 다시 보이면 프레임 시간 기준을 리셋하고 루프 재시작(단일 루프 유지).
        lastTime = performance.now();
        if (!rafId) rafId = requestAnimationFrame(loop);
      }
    });

    lastTime = performance.now();
    rafId = requestAnimationFrame(loop);
  }

  init();
})();
