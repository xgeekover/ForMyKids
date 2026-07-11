/* ===================================================================
   개구리 길 건너기 (Froggy Road Crossing)
   -------------------------------------------------------------------
   · 아래 잔디에서 출발해 자동차(🚗) 차선을 피하고 통나무(🪵)에 올라타
     맨 위 집(🏡)까지 폴짝폴짝 — 도착하면 다음 레벨(더 빠르고 김)
   · 차선 구성/공정성 규칙은 ./frog-logic.js (순수·테스트 가능)
   · 조작: 화면 콕(앞으로)/스와이프/가상 D-패드/키보드 ↑↓←→·WASD
   · 하트 3개: 부딪히면 출발점에서 다시(짧은 무적), 다 잃으면 게임 오버
   · 기록: recordPlay('frog', { score, level: 건넌 길 수 }) — 업적/대시보드 연동
   · 안정성: 이모지 스프라이트 캐시(픽셀 검증 폴백) + rAF 우선 예약 +
     프레임 오류 격리 + resize 방어 (dodge v2 와 동일한 강화 패턴)
   =================================================================== */
import { recordPlay, getGameStats, awardPassportStamp } from '../../shared/fmk-store.js'
import { celebrate } from '../../shared/fmk-confetti.js'
import { dropStamp } from '../../shared/fmk-stamp.js'
import { installCrashGuard, registerServiceWorker } from '../../shared/fmk-guard.js'
import { installGameGuard } from '../../shared/fmk-screentime.js'
import * as sfx from '../../shared/fmk-sound.js'
import { COLS, makeLevel, placeFlies, goalBonus } from './frog-logic.js'

installCrashGuard({ homeHref: '../../index.html' }) // 하얀 화면 방지 → 런처 복구
registerServiceWorker('../../sw.js')                // 오프라인 캐싱(운영 빌드)
sfx.armBGM('lively')                                // 첫 제스처에 경쾌한 게임 BGM 루프
installGameGuard({ homeHref: '../../index.html' })  // 스크린 타임: 초과 시 잠금

;(() => {
  'use strict';

  // ---------- DOM ----------
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const heartsEl = document.getElementById('hearts');
  const heartsPill = heartsEl.closest('.hud-pill');
  const scoreEl = document.getElementById('score');
  const scorePill = scoreEl.closest('.hud-pill');
  const levelLabelEl = document.getElementById('levelLabel');
  const startScreen = document.getElementById('startScreen');
  const pauseScreen = document.getElementById('pauseScreen');
  const overScreen = document.getElementById('overScreen');
  const countdownEl = document.getElementById('countdown');
  const countNumEl = document.getElementById('countNum');
  const finalScoreEl = document.getElementById('finalScore');
  const bestScoreEl = document.getElementById('bestScore');
  const startBestEl = document.getElementById('startBest');
  const newRecordEl = document.getElementById('newRecord');
  const overEmoji = document.getElementById('overEmoji');
  const overTitleEl = document.getElementById('overTitle');
  const statLevelEl = document.getElementById('statLevel');
  const statFliesEl = document.getElementById('statFlies');
  const btnStart = document.getElementById('btnStart');
  const btnRetry = document.getElementById('btnRetry');
  const btnResume = document.getElementById('btnResume');
  const btnRestart = document.getElementById('btnRestart');
  const btnPause = document.getElementById('btnPause');
  const btnMute = document.getElementById('btnMute');
  const btnUp = document.getElementById('btnUp');
  const btnDown = document.getElementById('btnDown');
  const btnLeft = document.getElementById('btnLeft');
  const btnRight = document.getElementById('btnRight');
  const newAchievesEl = document.getElementById('newAchieves');

  const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- 유틸 ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const choice = (arr) => arr[(Math.random() * arr.length) | 0];
  function vibrate(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} }

  // ---------- 화면/보드 좌표 ----------
  let W = 0, H = 0, dpr = 1;
  let tile = 48, boardX = 0, boardY = 0, laneN = 7;

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return; // 비정상 크기 무시
    const nd = clamp(window.devicePixelRatio || 1, 1, 3);
    if (nd !== dpr) spriteCache.clear();
    dpr = nd; W = w; H = h;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    layout();
  }

  function layout() {
    laneN = levelDef ? levelDef.lanes.length : 7;
    const topSafe = clamp(H * 0.13, 84, 132);
    const bottomSafe = W > H ? clamp(H * 0.1, 36, 90) : clamp(H * 0.17, 120, 200); // 가로모드: 보드 크게
    tile = Math.min((W - 12) / COLS, (H - topSafe - bottomSafe) / laneN);
    const boardW = tile * COLS, boardH = tile * laneN;
    boardX = (W - boardW) / 2;
    boardY = topSafe + (H - topSafe - bottomSafe - boardH) / 2;
  }
  const laneTop = (i) => boardY + (laneN - 1 - i) * tile;      // 차선 i 의 위쪽 y
  const colX = (c) => boardX + (c + 0.5) * tile;               // 열 중심 x (c 는 실수 가능)

  // ---------- 이모지 스프라이트 캐시 (dodge v2 와 동일한 안전 패턴) ----------
  const SPRITE_PAD = 1.3;
  const spriteCache = new Map();
  function makeSprite(emoji, q) {
    const phys = Math.min(Math.round(q * dpr), 320);
    const cw = Math.max(8, Math.round(phys * SPRITE_PAD));
    const c = document.createElement('canvas');
    c.width = cw; c.height = cw;
    const cx = c.getContext('2d', { willReadFrequently: true });
    const tries = [phys, 120, 96, 64].filter((fs, i, a) => fs <= phys && a.indexOf(fs) === i);
    if (!tries.length) tries.push(phys);
    for (const fs of tries) {
      cx.clearRect(0, 0, cw, cw);
      cx.save();
      cx.translate(cw / 2, cw / 2);
      cx.scale(phys / fs, phys / fs);
      cx.font = fs + 'px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
      cx.textAlign = 'center';
      cx.textBaseline = 'middle';
      cx.fillText(emoji, 0, 0);
      cx.restore();
      try {
        const d = cx.getImageData(0, 0, cw, cw).data;
        let okPaint = false;
        for (let i = 3; i < d.length; i += 64) { if (d[i] > 10) { okPaint = true; break; } }
        if (okPaint) break;
      } catch (e) { break; }
    }
    return c;
  }
  function drawEmoji(emoji, x, y, size, rot, alpha, flipX) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !(size > 0)) return;
    const q = Math.max(16, Math.ceil(size / 8) * 8);
    const key = emoji + '@' + q;
    let c = spriteCache.get(key);
    if (!c) { c = makeSprite(emoji, q); spriteCache.set(key, c); }
    const w = size * SPRITE_PAD;
    ctx.save();
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    if (flipX) ctx.scale(-1, 1);
    if (alpha != null) ctx.globalAlpha *= alpha;
    ctx.drawImage(c, -w / 2, -w / 2, w, w);
    ctx.restore();
  }

  // ---------- 게임 상태 ----------
  let state = 'start';   // 'start' | 'countdown' | 'playing' | 'clear' | 'dying' | 'paused' | 'over'
  let pausedFrom = 'playing';
  let levelDef = null;   // makeLevel() 결과
  let level = 1;
  let clearedLevels = 0;
  let hearts = 3;
  let score = 0;
  let best = loadBest();
  let fliesEaten = 0;
  let maxLane = 0;       // 이번 레벨에서 도달한 최고 차선(진행 점수용)
  let frog = null;       // { lane, fcol, hop, invuln, squash }
  let flies = [];        // { lane, col, taken, phase }
  let decos = [];        // 잔디 장식 { lane, col, emoji }
  let particles = [];
  let floatTexts = [];
  let banner = null;
  let shake = { t: 0, dur: 0, mag: 0 };
  let queued = null;     // 홉 중 들어온 다음 입력 1개
  let clearT = 0;        // 레벨 클리어 연출 타이머
  let dyingT = 0;
  let countT = 0;
  let lastCount = '';
  let lastTime = 0;
  let rafId = 0;
  let frameErrors = 0;
  let swipe = null;      // { x, y }

  function loadBest() { try { return getGameStats('frog').bestScore || 0; } catch (e) { return 0; } }

  // ---------- 레벨 구성 ----------
  function buildLevel(n) {
    levelDef = makeLevel(n);
    layout();
    // 이동체 초기 배치(타일 단위 — resize 에도 안전)
    for (const l of levelDef.lanes) {
      if (l.type === 'grass') continue;
      l.span = Math.max(l.count * (l.len + l.gap), COLS + 4);
      l.scroll = rand(0, l.span);
      l.units = [...Array(l.count)].map((_, k) => k * (l.len + l.gap));
    }
    flies = placeFlies(levelDef).map((f) => ({ ...f, taken: false, phase: rand(0, Math.PI * 2) }));
    decos = [];
    levelDef.lanes.forEach((l, i) => {
      if (l.type !== 'grass') return;
      const isGoal = i === levelDef.lanes.length - 1;
      for (let c = 0; c < COLS; c++) {
        if (isGoal) { if (c === Math.floor(COLS / 2)) continue; if (Math.random() < 0.4) decos.push({ lane: i, col: c, emoji: choice(['🌳', '🌷', '🌼']) }); }
        else if (Math.random() < 0.22 && !flies.some((f) => f.lane === i && f.col === c)) {
          decos.push({ lane: i, col: c, emoji: choice(['🌼', '🌸', '🍄', '🌿']) });
        }
      }
    });
    maxLane = 0;
    frog = { lane: 0, fcol: Math.floor(COLS / 2), hop: null, invuln: 0, squash: 0 };
    queued = null;
  }

  // 위험 차선 위 이동체들의 '열 중심' 좌표 목록(타일 단위)
  function unitCenters(l) {
    const out = [];
    for (const base of l.units) {
      const v = base + l.dir * l.scroll;
      const w = ((v % l.span) + l.span) % l.span;
      out.push(w - 2 + l.len / 2 - 0.5); // 열 중심 좌표계
    }
    return out;
  }

  // ---------- HUD ----------
  let lastScoreShown = -1;
  function updateHud() {
    heartsEl.textContent = '❤️'.repeat(hearts) + '🤍'.repeat(Math.max(0, 3 - hearts));
    levelLabelEl.textContent = 'Lv.' + level;
    if (score !== lastScoreShown) {
      scoreEl.textContent = score;
      if (lastScoreShown >= 0 && score > lastScoreShown && !REDUCED) {
        scorePill.classList.remove('pop'); void scorePill.offsetWidth; scorePill.classList.add('pop');
      }
      lastScoreShown = score;
    }
  }

  // ---------- 파티클/텍스트/배너 ----------
  function burst(x, y, colors, count, opts = {}) {
    const n = REDUCED ? Math.min(count, 10) : count;
    const spd = opts.speed || 200;
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2);
      const s = rand(spd * 0.3, spd);
      particles.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - (opts.up || 0),
        life: 0, maxLife: rand(0.35, 0.7), size: rand(3.5, 8),
        col: choice(colors), grav: opts.grav != null ? opts.grav : 340,
      });
    }
  }
  function floatText(x, y, text, opts = {}) {
    if (floatTexts.length > 10) floatTexts.shift();
    floatTexts.push({
      x: clamp(x, 44, W - 44), y, text,
      col: opts.col || '#3f9a5f',
      size: opts.size || clamp(W * 0.042, 17, 24),
      life: 0, maxLife: opts.max || 0.9,
    });
  }
  function showBanner(text) { banner = { text, life: 0, max: 1.2 }; }
  function triggerShake(mag, dur) { if (!REDUCED) shake = { t: dur, dur, mag }; }

  // ---------- 시작/일시정지/종료 ----------
  function startGame() {
    level = 1; clearedLevels = 0; hearts = 3; score = 0; fliesEaten = 0;
    lastScoreShown = -1;
    particles = []; floatTexts = []; banner = null;
    buildLevel(level);
    state = 'countdown';
    countT = 2.1; lastCount = '';
    startScreen.classList.remove('is-open');
    overScreen.classList.remove('is-open');
    pauseScreen.classList.remove('is-open');
    countdownEl.classList.remove('is-hidden');
    btnPause.classList.remove('is-hidden');
    updateHud();
    lastTime = performance.now();
  }
  function beginPlay() {
    state = 'playing';
    countdownEl.classList.add('is-hidden');
  }
  function pauseGame() {
    if (state !== 'playing' && state !== 'countdown') return;
    pausedFrom = state;
    state = 'paused';
    queued = null; swipe = null;
    countdownEl.classList.add('is-hidden');
    pauseScreen.classList.add('is-open');
  }
  function resumeGame() {
    if (state !== 'paused') return;
    pauseScreen.classList.remove('is-open');
    state = 'countdown';
    countT = pausedFrom === 'countdown' ? Math.max(countT, 1.2) : 1.2;
    lastCount = '';
    countdownEl.classList.remove('is-hidden');
    lastTime = performance.now();
  }

  function loseHeart(cause) {
    hearts -= 1;
    updateHud();
    heartsPill.classList.remove('lost'); void heartsPill.offsetWidth; heartsPill.classList.add('lost');
    const fx = colX(frog.fcol), fy = laneTop(frog.lane) + tile / 2;
    if (cause === 'water') {
      burst(fx, fy, ['#9fd0ff', '#d5eaff', '#ffffff'], 18, { speed: 220, up: 120, grav: 420 });
      floatText(fx, fy - tile, '풍덩! 💦', { col: '#4a78c2' });
    } else {
      burst(fx, fy, ['#ffd93b', '#ff9d6c', '#ff6fa3'], 18, { speed: 240 });
      floatText(fx, fy - tile, '꽈당! 💫', { col: '#e0678f' });
    }
    triggerShake(6, 0.3);
    vibrate([60, 40, 60]);
    try { sfx.wrong(); } catch (e) {}
    if (hearts <= 0) {
      state = 'dying';
      dyingT = 0.8;
      btnPause.classList.add('is-hidden');
      return;
    }
    // 출발점에서 다시(짧은 무적 + 폴짝 등장)
    frog.lane = 0;
    frog.fcol = Math.floor(COLS / 2);
    frog.hop = null;
    frog.invuln = 1.5;
    frog.squash = 0.25;
    queued = null;
  }

  function levelClear() {
    state = 'clear';
    clearT = 1.5;
    clearedLevels += 1;
    const bonus = goalBonus(level);
    score += bonus;
    updateHud();
    const fx = colX(frog.fcol), fy = laneTop(frog.lane) + tile / 2;
    floatText(fx, fy - tile, '건넜다! +' + bonus, { col: '#b0651a', size: clamp(W * 0.05, 20, 28), max: 1.3 });
    showBanner('🏡 도착! 🎉');
    burst(fx, fy, ['#ffd93b', '#9fe3b0', '#a8d8ff', '#ff8fb1'], 30, { speed: 300, up: 140 });
    try { sfx.win(); } catch (e) {}
    try { celebrate(); } catch (e) {}
    vibrate(40);
    const award = (() => { try { return awardPassportStamp(); } catch (e) { return null; } })();
    if (award) { try { dropStamp(award); } catch (e) {} }
  }

  function gameOver() {
    state = 'over';
    const prevBest = best;
    let res = null;
    try {
      res = recordPlay('frog', { score, level: clearedLevels });
      best = getGameStats('frog').bestScore || Math.max(best, score);
    } catch (e) { best = Math.max(best, score); }
    const isRecord = score > 0 && score > prevBest;
    bestScoreEl.textContent = best;
    startBestEl.textContent = best;
    overEmoji.textContent = clearedLevels >= 3 ? '🏆' : clearedLevels >= 1 ? '🌟' : '💫';
    overTitleEl.textContent = isRecord ? '우와, 대단해!' : '아차차!';
    newRecordEl.classList.toggle('is-hidden', !isRecord);
    statLevelEl.textContent = clearedLevels;
    statFliesEl.textContent = fliesEaten;
    showNewAchievements(res && res.newlyUnlocked);
    overScreen.classList.add('is-open');
    animateNumber(finalScoreEl, score, 750);
    if (isRecord) { try { sfx.fanfare(); } catch (e) {} }
  }

  function animateNumber(el, target, durMs) {
    if (REDUCED || target <= 0) { el.textContent = target; return; }
    const t0 = performance.now();
    const step = (now) => {
      const p = clamp((now - t0) / durMs, 0, 1);
      el.textContent = Math.round(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1 && state === 'over') requestAnimationFrame(step);
      else el.textContent = target;
    };
    requestAnimationFrame(step);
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

  // ---------- 이동(폴짝) ----------
  const HOP_DUR = 0.13;
  function tryHop(dc, dl) {
    if (state !== 'playing') return;
    if (frog.hop) { queued = [dc, dl]; return; } // 홉 중 입력은 1개만 예약
    const c0 = frog.fcol;
    const c1 = clamp(Math.round(c0) + dc, 0, COLS - 1);
    const l1 = clamp(frog.lane + dl, 0, laneN - 1);
    if (c1 === Math.round(c0) && l1 === frog.lane && dl !== 0) return; // 벽에 막힘
    frog.hop = { t: 0, dur: HOP_DUR, c0, c1, l0: frog.lane, l1 };
    try { if (dl > 0) sfx.pop(); } catch (e) {} // 앞으로 갈 때만 작게 '톡'
  }

  function landFrog() {
    const h = frog.hop;
    frog.lane = h.l1;
    frog.fcol = h.c1;
    frog.hop = null;
    frog.squash = 0.16;

    // 진행 점수(새 차선 도달)
    if (frog.lane > maxLane) {
      score += 10 * (frog.lane - maxLane);
      maxLane = frog.lane;
      updateHud();
    }
    // 파리 보너스
    const fl = flies.find((f) => !f.taken && f.lane === frog.lane && f.col === Math.round(frog.fcol));
    if (fl) {
      fl.taken = true;
      fliesEaten += 1;
      score += 30;
      floatText(colX(frog.fcol), laneTop(frog.lane), '냠! +30', { col: '#b0651a' });
      burst(colX(frog.fcol), laneTop(frog.lane) + tile / 2, ['#c8f3e2', '#fff'], 10, { speed: 160 });
      try { sfx.star(); } catch (e) {}
      updateHud();
    }
    // 도착!
    if (frog.lane === laneN - 1) { levelClear(); return; }
    // 강 착지: 통나무 위인지 즉시 확인
    checkRiverFooting(true);
    // 예약된 다음 홉
    if (queued && state === 'playing') { const [dc, dl] = queued; queued = null; tryHop(dc, dl); }
  }

  // 강 차선에서 통나무 위인지 검사. 착지 순간(strict)이 아니면 약간의 여유를 둔다.
  function checkRiverFooting(strict) {
    const l = levelDef.lanes[frog.lane];
    if (!l || l.type !== 'river' || frog.invuln > 0) return;
    const tol = l.len / 2 + (strict ? 0.3 : 0.42);
    const on = unitCenters(l).some((c) => Math.abs(c - frog.fcol) < tol);
    if (!on) loseHeart('water');
  }

  // ---------- 업데이트 ----------
  function update(dt) {
    // 이동체 스크롤
    for (const l of levelDef.lanes) {
      if (l.type === 'grass') continue;
      l.scroll = (l.scroll + l.speed * dt) % l.span;
    }
    if (frog.invuln > 0) frog.invuln -= dt;
    if (frog.squash > 0) frog.squash -= dt;

    // 홉 진행
    if (frog.hop) {
      frog.hop.t += dt;
      if (frog.hop.t >= frog.hop.dur) landFrog();
    } else {
      const l = levelDef.lanes[frog.lane];
      if (l && l.type === 'river') {
        // 통나무 타기: 통나무와 함께 떠내려감
        const centers = unitCenters(l);
        const under = centers.find((c) => Math.abs(c - frog.fcol) < l.len / 2 + 0.42);
        if (under != null) {
          frog.fcol += l.dir * l.speed * dt;
          if (frog.fcol < -0.25 || frog.fcol > COLS - 0.75) { loseHeart('water'); return; } // 보드 밖으로 떠내려감
        } else {
          checkRiverFooting(false);
          if (state !== 'playing') return;
        }
      } else if (l && l.type === 'road') {
        // 자동차 충돌(너그러운 히트박스)
        const hitBox = l.len / 2 + 0.34;
        if (frog.invuln <= 0 && unitCenters(l).some((c) => Math.abs(c - frog.fcol) < hitBox)) {
          loseHeart('car');
          return;
        }
      }
    }
    stepAmbient(dt);
  }

  function stepAmbient(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) { particles.splice(i, 1); continue; }
      p.vy += p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (let i = floatTexts.length - 1; i >= 0; i--) {
      const t = floatTexts[i];
      t.life += dt;
      if (t.life >= t.maxLife) { floatTexts.splice(i, 1); continue; }
      t.y -= 42 * dt;
    }
    for (const f of flies) f.phase += dt * 5;
    if (banner) { banner.life += dt; if (banner.life >= banner.max) banner = null; }
    if (shake.t > 0) shake.t -= dt;
  }

  // ---------- 그리기 ----------
  function roundRectPath(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawBoard(t) {
    const boardW = tile * COLS, boardH = tile * laneN;
    ctx.save();
    roundRectPath(boardX - 6, boardY - 6, boardW + 12, boardH + 12, 18);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fill();
    roundRectPath(boardX, boardY, boardW, boardH, 14);
    ctx.clip();

    levelDef.lanes.forEach((l, i) => {
      const y = laneTop(i);
      if (l.type === 'grass') {
        ctx.fillStyle = i % 2 ? '#d9f2c0' : '#cfeeb4';
        ctx.fillRect(boardX, y, boardW, tile + 0.5);
      } else if (l.type === 'road') {
        ctx.fillStyle = '#e9e6f4';
        ctx.fillRect(boardX, y, boardW, tile + 0.5);
        // 아래 차선도 도로면 점선 중앙선
        const below = levelDef.lanes[i - 1];
        if (below && below.type === 'road') {
          ctx.strokeStyle = 'rgba(255,255,255,0.9)';
          ctx.lineWidth = 3;
          ctx.setLineDash([tile * 0.35, tile * 0.3]);
          ctx.beginPath();
          ctx.moveTo(boardX, y + tile);
          ctx.lineTo(boardX + boardW, y + tile);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      } else {
        ctx.fillStyle = '#c9e7ff';
        ctx.fillRect(boardX, y, boardW, tile + 0.5);
        // 흐르는 물결
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.lineWidth = 2;
        const off = (t * l.dir * l.speed * tile) % (tile * 1.4);
        for (let x = -tile * 1.4; x < boardW + tile; x += tile * 1.4) {
          ctx.beginPath();
          ctx.arc(boardX + x + off, y + tile * 0.55, tile * 0.2, Math.PI * 0.15, Math.PI * 0.85);
          ctx.stroke();
        }
      }
    });

    // 잔디 장식/도착지 집
    for (const d of decos) drawEmoji(d.emoji, colX(d.col), laneTop(d.lane) + tile / 2, tile * 0.5, 0, 0.95);
    drawEmoji('🏡', colX(Math.floor(COLS / 2)), laneTop(laneN - 1) + tile / 2, tile * 0.92);

    // 파리(보너스)
    for (const f of flies) {
      if (f.taken) continue;
      const bob = Math.sin(f.phase) * tile * 0.08;
      drawEmoji('🪰', colX(f.col) + Math.cos(f.phase * 0.7) * tile * 0.08, laneTop(f.lane) + tile / 2 + bob, tile * 0.44);
    }

    // 이동체(차/통나무)
    levelDef.lanes.forEach((l, i) => {
      if (l.type === 'grass') return;
      const y = laneTop(i) + tile / 2;
      for (const c of unitCenters(l)) {
        if (l.type === 'river') {
          // 통나무: len 칸을 이어 그림
          for (let k = 0; k < l.len; k++) {
            drawEmoji('🪵', colX(c - (l.len - 1) / 2 + k), y + tile * 0.06, tile * 0.98);
          }
        } else {
          const size = l.len === 2 ? tile * 1.72 : tile * 1.06;
          drawEmoji(l.emoji, colX(c), y, size, 0, 1, l.dir > 0); // 오른쪽으로 달리면 좌우 반전
        }
      }
    });

    ctx.restore();
  }

  function drawFrog() {
    if (!frog || state === 'dying' || state === 'over') return;
    let fx, fy, lift = 0;
    if (frog.hop) {
      const p = clamp(frog.hop.t / frog.hop.dur, 0, 1);
      fx = colX(frog.hop.c0 + (frog.hop.c1 - frog.hop.c0) * p);
      fy = laneTop(frog.hop.l0) + tile / 2 + (laneTop(frog.hop.l1) - laneTop(frog.hop.l0)) * p;
      lift = Math.sin(p * Math.PI) * tile * 0.42;
    } else {
      fx = colX(frog.fcol);
      fy = laneTop(frog.lane) + tile / 2;
    }
    // 그림자
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#2f5d3a';
    ctx.beginPath();
    ctx.ellipse(fx, fy + tile * 0.34, tile * 0.3 * (1 - lift / (tile * 0.8)), tile * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // 무적 깜빡임 + 착지 스쿼시
    const blink = frog.invuln > 0 ? (Math.sin(performance.now() / 60) > 0 ? 0.45 : 1) : 1;
    const squash = frog.squash > 0 ? 1 - Math.sin((frog.squash / 0.16) * Math.PI) * 0.12 : 1;
    ctx.save();
    ctx.translate(fx, fy - lift);
    ctx.scale(1 / squash, squash);
    ctx.translate(-fx, -(fy - lift));
    drawEmoji('🐸', fx, fy - lift, tile * 0.86, 0, blink);
    ctx.restore();
  }

  function drawParticles() {
    for (const p of particles) {
      ctx.globalAlpha = clamp(1 - p.life / p.maxLife, 0, 1);
      ctx.fillStyle = p.col;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawFloatTexts() {
    for (const t of floatTexts) {
      const p = t.life / t.maxLife;
      ctx.save();
      ctx.globalAlpha = clamp(p < 0.12 ? p / 0.12 : 1 - Math.max(0, (p - 0.6) / 0.4), 0, 1);
      ctx.font = '700 ' + t.size + 'px "Jua","Fredoka",sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.col;
      ctx.fillText(t.text, t.x, t.y);
      ctx.restore();
    }
  }

  function drawBanner() {
    if (!banner) return;
    const t = banner.life / banner.max;
    const scale = t < 0.2 ? t / 0.2 : 1;
    const alpha = t > 0.75 ? (1 - t) / 0.25 : 1;
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.translate(W / 2, H * 0.3);
    ctx.scale(scale, scale);
    ctx.font = '700 ' + clamp(W * 0.07, 26, 50) + 'px "Jua","Fredoka",sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.strokeText(banner.text, 0, 0);
    ctx.fillStyle = '#3f9a5f';
    ctx.fillText(banner.text, 0, 0);
    ctx.restore();
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (shake.t > 0) {
      const k = (shake.t / shake.dur) * shake.mag;
      ctx.translate(rand(-k, k), rand(-k, k));
    }
    const t = performance.now() / 1000;
    if (levelDef) drawBoard(t);
    drawParticles();
    drawFrog();
    drawFloatTexts();
    drawBanner();
    ctx.restore();
  }

  // ---------- 카운트다운 ----------
  function updateCountdown(dt) {
    countT -= dt;
    if (countT <= 0) { beginPlay(); return; }
    const label = countT > 1.4 ? '3' : countT > 0.8 ? '2' : countT > 0.35 ? '1' : '폴짝!';
    if (label !== lastCount) {
      lastCount = label;
      countNumEl.textContent = label;
      countNumEl.classList.toggle('count-num--go', label === '폴짝!');
      if (!REDUCED) {
        countNumEl.style.animation = 'none';
        void countNumEl.offsetWidth;
        countNumEl.style.animation = '';
      }
      try { sfx.pop(); } catch (e) {}
    }
    stepAmbient(dt);
  }

  // ---------- 메인 루프 (rAF 우선 예약 + 프레임 오류 격리) ----------
  function loop(now) {
    rafId = requestAnimationFrame(loop);
    let dt = (now - lastTime) / 1000;
    lastTime = now;
    if (!isFinite(dt) || dt < 0) dt = 0;
    dt = Math.min(dt, 0.05);
    try {
      if (state === 'playing') update(dt);
      else if (state === 'countdown') updateCountdown(dt);
      else if (state === 'clear') {
        stepAmbient(dt);
        for (const l of levelDef.lanes) { if (l.type !== 'grass') l.scroll = (l.scroll + l.speed * dt) % l.span; }
        clearT -= dt;
        if (clearT <= 0) {
          level += 1;
          buildLevel(level);
          updateHud();
          state = 'countdown';
          countT = 1.2; lastCount = '';
          countdownEl.classList.remove('is-hidden');
        }
      } else if (state === 'dying') {
        stepAmbient(dt);
        dyingT -= dt;
        if (dyingT <= 0) gameOver();
      } else {
        stepAmbient(dt);
      }
      draw();
      frameErrors = 0;
    } catch (err) {
      frameErrors++;
      particles.length = 0;
      floatTexts.length = 0;
      if (frameErrors > 90) {
        cancelAnimationFrame(rafId);
        rafId = 0;
        throw err;
      }
    }
  }

  // ---------- 입력 ----------
  function onKeyDown(e) {
    const k = e.key;
    if (k === 'ArrowUp' || k === 'w' || k === 'W') { e.preventDefault(); tryHop(0, +1); }
    else if (k === 'ArrowDown' || k === 's' || k === 'S') { e.preventDefault(); tryHop(0, -1); }
    else if (k === 'ArrowLeft' || k === 'a' || k === 'A') { e.preventDefault(); tryHop(-1, 0); }
    else if (k === 'ArrowRight' || k === 'd' || k === 'D') { e.preventDefault(); tryHop(+1, 0); }
    else if (k === 'p' || k === 'P' || k === 'Escape') {
      if (state === 'playing' || state === 'countdown') { e.preventDefault(); pauseGame(); }
      else if (state === 'paused') { e.preventDefault(); resumeGame(); }
    } else if (k === 'Enter' || k === ' ') {
      const t = e.target;
      if (t && (t.tagName === 'BUTTON' || t.tagName === 'A')) return; // 포커스된 컨트롤 우선(접근성)
      if (state === 'start' || state === 'over') { e.preventDefault(); startGame(); }
      else if (state === 'paused') { e.preventDefault(); resumeGame(); }
    }
  }

  function bindTapHop(btn, dc, dl) {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.classList.add('is-pressed');
      tryHop(dc, dl);
    });
    const off = () => btn.classList.remove('is-pressed');
    btn.addEventListener('pointerup', off);
    btn.addEventListener('pointerleave', off);
    btn.addEventListener('pointercancel', off);
  }

  // 캔버스: 콕 = 앞으로, 스와이프 = 방향 폴짝
  function bindCanvasInput() {
    canvas.addEventListener('pointerdown', (e) => {
      if (state !== 'playing') return;
      if (swipe) return; // 두 번째 손가락 무시(첫 스와이프 추적 유지)
      e.preventDefault();
      swipe = { pid: e.pointerId, x: e.clientX, y: e.clientY };
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    });
    canvas.addEventListener('pointerup', (e) => {
      if (!swipe || e.pointerId !== swipe.pid) return;
      const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
      swipe = null;
      const dist = Math.hypot(dx, dy);
      if (dist < 22) { tryHop(0, +1); return; }              // 콕! = 앞으로
      if (Math.abs(dx) > Math.abs(dy)) tryHop(dx > 0 ? 1 : -1, 0);
      else tryHop(0, dy < 0 ? +1 : -1);
    });
    canvas.addEventListener('pointercancel', () => { swipe = null; });
  }

  // ---------- 소리 토글 ----------
  function refreshMuteIcon() {
    const m = (() => { try { return sfx.isMuted(); } catch (e) { return false; } })();
    btnMute.textContent = m ? '🔇' : '🔊';
    btnMute.setAttribute('aria-label', m ? '소리 켜기' : '소리 끄기');
  }

  // ---------- 초기화 ----------
  function init() {
    buildLevel(1); // 시작 화면 뒤 미리보기 보드
    resize();
    bestScoreEl.textContent = best;
    startBestEl.textContent = best;
    refreshMuteIcon();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', resize);
    window.addEventListener('keydown', onKeyDown);
    bindTapHop(btnUp, 0, +1);
    bindTapHop(btnDown, 0, -1);
    bindTapHop(btnLeft, -1, 0);
    bindTapHop(btnRight, +1, 0);
    bindCanvasInput();
    btnStart.addEventListener('click', startGame);
    btnRetry.addEventListener('click', startGame);
    btnResume.addEventListener('click', resumeGame);
    btnRestart.addEventListener('click', startGame);
    btnPause.addEventListener('click', () => { if (state === 'paused') resumeGame(); else pauseGame(); });
    btnMute.addEventListener('click', () => { try { sfx.toggleMute(); } catch (e) {} refreshMuteIcon(); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (state === 'playing' || state === 'countdown') pauseGame();
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        swipe = null; queued = null;
      } else if (!rafId) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(loop);
      }
    });
    updateHud();
    lastTime = performance.now();
    rafId = requestAnimationFrame(loop);
  }

  init();
})();
