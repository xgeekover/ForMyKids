/* ===================================================================
   우주선 똥 피하기 v2 (Spaceship Poop Dodge)
   -------------------------------------------------------------------
   · 2D Canvas + requestAnimationFrame, 델타타임 기반 루프(프레임률 독립)
   · 조작: 키보드 ← → · 화면 하단 터치 버튼 · 캔버스 드래그(손가락 따라가기)
   · 위에서 💩 🍌 ☄️ 등이 랜덤하게 떨어지고, 시간이 갈수록 단계적으로 빨라짐
   · 수집: ⭐ 별(콤보 보너스) · 아이템 🛡️보호막 🌈피버 🧲자석 🐌슬로우
   · 이벤트: 💩 똥비(경고 후 일제히 쏟아짐, 안전 통로 보장, 버티면 보너스)
   · 보상: 점수 도달 시 우주선 '진화'(외형 화려)+보호막 보너스, 아슬아슬 회피 보너스
   · 점수/기록/업적은 플랫폼 공통 저장소(shared/fmk-store.js)에 통합 저장

   [안정성 — "게임이 갑자기 사라진다" 버그의 근본 대책]
   · 이모지는 매 프레임 fillText 하지 않고 오프스크린 스프라이트로 1회만 그린 뒤
     drawImage 로 찍는다. 그린 직후 픽셀을 검사해서 안 그려지는 기기(큰 이모지
     폰트 렌더링 실패)에선 작은 폰트로 재시도해 확대한다 → 어떤 기기에서도
     우주선이 '투명'해질 수 없다. (성능도 크게 향상)
   · rAF 를 프레임 '시작'에 예약하고 프레임 본문을 try/catch 로 감싼다 →
     일시적 오류 한 번으로 루프가 영구히 죽어 화면이 멈추는 사고를 방지.
   · resize 가 0/비정상 크기를 받으면 무시(NaN 좌표 전파 차단).
   =================================================================== */
import { recordPlay, getGameStats } from '../../shared/fmk-store.js'
import { installCrashGuard, registerServiceWorker } from '../../shared/fmk-guard.js'
import { installGameGuard } from '../../shared/fmk-screentime.js'
import * as sfx from '../../shared/fmk-sound.js'

installCrashGuard({ homeHref: '../../index.html' }) // 하얀 화면 방지 → 런처 복구
registerServiceWorker('../../sw.js')                // 오프라인 캐싱(운영 빌드)
sfx.armBGM('lively')                                // 첫 제스처에 경쾌한 게임 BGM 루프
installGameGuard({ homeHref: '../../index.html' })  // 스크린 타임: 초과 시 잠금

;(() => {
  'use strict';

  // ---------- DOM ----------
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const scoreEl = document.getElementById('score');
  const scorePill = scoreEl.closest('.hud-pill');
  const comboPill = document.getElementById('comboPill');
  const comboValEl = document.getElementById('comboVal');
  const comboFillEl = document.getElementById('comboFill');
  const stageLabelEl = document.getElementById('stageLabel');
  const stageIconEl = document.getElementById('stageIcon');
  const evoFillEl = document.getElementById('evoFill');
  const shieldPill = document.getElementById('shieldPill');
  const fxPillsEl = document.getElementById('fxPills');
  const feverFrameEl = document.getElementById('feverFrame');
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
  const statStarsEl = document.getElementById('statStars');
  const statComboEl = document.getElementById('statCombo');
  const statStageEl = document.getElementById('statStage');
  const btnStart = document.getElementById('btnStart');
  const btnRetry = document.getElementById('btnRetry');
  const btnResume = document.getElementById('btnResume');
  const btnRestart = document.getElementById('btnRestart');
  const btnPause = document.getElementById('btnPause');
  const btnMute = document.getElementById('btnMute');
  const btnLeft = document.getElementById('btnLeft');
  const btnRight = document.getElementById('btnRight');
  const newAchievesEl = document.getElementById('newAchieves');

  const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- 유틸 ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const choice = (arr) => arr[(Math.random() * arr.length) | 0];
  function vibrate(pattern) { try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) {} }

  // ---------- 화면(논리 픽셀) 크기 & 고해상도 대응 ----------
  let W = 0, H = 0, dpr = 1;
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return; // 비정상 크기 무시(NaN 전파 차단)
    const nd = clamp(window.devicePixelRatio || 1, 1, 3);
    if (nd !== dpr) spriteCache.clear(); // 모니터 이동 등으로 dpr 변경 → 스프라이트 재생성
    dpr = nd; W = w; H = h;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); // 이후 모든 좌표는 CSS 픽셀 기준
    computeSizes();
    makeBgStars();
    if (ship) {
      ship.y = shipCenterY();
      ship.r = (SHIP_SIZE * STAGES[stageIndex].scale) / 2;
      ship.x = clamp(ship.x, ship.r, W - ship.r);
    }
    for (const o of hazards) o.x = clamp(o.x, o.r, W - o.r);
    if (rain) rain.gapX = clamp(rain.gapX, W * 0.18, W * 0.82); // 회전해도 통로 유지
  }

  // ---------- 크기 토큰 ----------
  let SHIP_SIZE = 64;
  function computeSizes() {
    const base = Math.min(W, H);
    SHIP_SIZE = Math.max(48, Math.min(base * 0.16, 100));
  }
  function shipCenterY() {
    // 하단 터치 버튼 '실제 위치' 기준으로 여백 확보(우주선이 버튼 뒤로 숨지 않게)
    let bottomSafe = clamp(H * 0.1, 96, 150);
    try {
      const tb = btnLeft && btnLeft.getBoundingClientRect();
      if (tb && tb.top > 0 && tb.top < H) bottomSafe = Math.max(bottomSafe, H - tb.top + 14);
    } catch (e) {}
    return H - SHIP_SIZE * 0.5 - bottomSafe;
  }

  // ---------- 이모지 스프라이트 캐시 ----------
  // 매 프레임 fillText 대신 1회 렌더한 오프스크린 캔버스를 drawImage.
  // 렌더 직후 픽셀 검사 → 안 그려지면(기기별 큰 이모지 실패) 작은 폰트로 재시도.
  const SPRITE_PAD = 1.3; // 글리프가 em 박스를 살짝 벗어나는 이모지 대비 여백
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
      // 픽셀이 실제로 찍혔는지 확인(투명 우주선 방지)
      try {
        const d = cx.getImageData(0, 0, cw, cw).data;
        let ok = false;
        for (let i = 3; i < d.length; i += 64) { if (d[i] > 10) { ok = true; break; } }
        if (ok) break;
      } catch (e) { break; } // 픽셀 검사 불가 환경이면 첫 렌더를 신뢰
    }
    return c;
  }
  function drawEmoji(emoji, x, y, size, rot, alpha) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !(size > 0)) return;
    const q = Math.max(16, Math.ceil(size / 8) * 8); // 8px 단위 양자화로 캐시 수 제한
    const key = emoji + '@' + q;
    let c = spriteCache.get(key);
    if (!c) { c = makeSprite(emoji, q); spriteCache.set(key, c); }
    const w = size * SPRITE_PAD;
    ctx.save();
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    if (alpha != null) ctx.globalAlpha *= alpha;
    ctx.drawImage(c, -w / 2, -w / 2, w, w);
    ctx.restore();
  }

  // ---------- 떨어지는 물체 종류 (가중치 · 등장 단계) ----------
  const HAZARDS = [
    { emoji: '💩', weight: 5, spin: 0 },
    { emoji: '🍌', weight: 4, spin: 0 },
    { emoji: '☄️', weight: 3, spin: 1 },
    { emoji: '🪨', weight: 2, spin: 1 },
    { emoji: '🧦', weight: 2, spin: 1, minTier: 2 },  // 냄새나는 양말!
    { emoji: '👾', weight: 1, spin: 0, minTier: 1, wobble: 1 },
    { emoji: '👻', weight: 1, spin: 0, minTier: 3, wobble: 1 }, // 흔들흔들 유령
  ];
  function hazardBag() {
    return HAZARDS.filter((h) => (h.minTier || 0) <= tier).flatMap((h) => Array(h.weight).fill(h));
  }

  // ---------- 우주선 진화 단계 ----------
  const STAGES = [
    { threshold: 0,   emoji: '🚀', scale: 1.0,  glow: null,                    label: 'Lv.1' },
    { threshold: 100, emoji: '🚀', scale: 1.08, glow: 'rgba(255,210,90,0.55)', label: 'Lv.2' },
    { threshold: 250, emoji: '🛸', scale: 1.16, glow: 'rgba(150,200,255,0.6)', label: 'Lv.3' },
    { threshold: 450, emoji: '🛸', scale: 1.22, glow: 'rgba(200,150,255,0.7)', label: 'Lv.4', orbit: true },
    { threshold: 700, emoji: '🛸', scale: 1.28, glow: 'rgba(255,170,220,0.7)', label: 'MAX', orbit: true, rainbow: true },
  ];

  // ---------- 아이템 정의 ----------
  const ITEM_DEFS = [
    { kind: 'shield',  emoji: '🛡️', weight: 3, ok: () => !ship.hasShield && !items.some((i) => i.kind === 'shield') },
    { kind: 'rainbow', emoji: '🌈', weight: 2, ok: () => tier >= 1 },
    { kind: 'magnet',  emoji: '🧲', weight: 2, ok: () => true },
    { kind: 'slow',    emoji: '🐌', weight: 2, ok: () => tier >= 1 },
  ];
  const FX_DUR = { fever: 6, magnet: 9, slow: 7 };

  // ---------- 게임 상태 ----------
  let state = 'start';           // 'start' | 'countdown' | 'playing' | 'dying' | 'paused' | 'over'
  let pausedFrom = 'playing';    // 일시정지 직전 상태(countdown 이면 이어서 카운트)
  let ship = null;
  let hazards = [];
  let stars = [];                // ⭐ 수집용 별
  let items = [];                // 아이템(보호막/피버/자석/슬로우)
  let particles = [];
  let floatTexts = [];           // "+25" 같은 떠오르는 점수 텍스트
  let bgStars = [];              // 배경 별(3겹 패럴랙스)
  let shootingStar = null;       // 가끔 지나가는 별똥별
  let score = 0;
  let best = loadBest();
  let elapsed = 0;
  let tier = 0;
  let stageIndex = 0;
  let hazTimer = 0;
  let starTimer = 0;
  let itemTimer = 0;
  let rainTimer = 0;
  let shootTimer = 0;
  let invuln = 0;
  let fever = 0, magnet = 0, slow = 0;   // 아이템 효과 남은 시간(초)
  let combo = 0, comboTimer = 0, maxCombo = 0, starsCollected = 0;
  let nearMissCd = 0;
  let dying = 0;
  let countT = 0;
  let lastCount = '';
  let rain = null;               // { phase:'warn'|'pour', t, gapX, cols, hit }
  let banner = null;
  let shake = { t: 0, dur: 0, mag: 0 };
  let leftPressed = false, rightPressed = false;
  let dragX = null;              // 드래그 조종 목표 x (null = 드래그 아님)
  let lastTime = 0;
  let rafId = 0;
  let frameErrors = 0;
  let fxAcc = 0, lastFxHtml = '';
  let brokeBest = false;         // 이번 판에서 최고 기록을 실시간으로 돌파했는지
  let overOpenedAt = 0;          // 게임오버 화면 오픈 시각(엔터 연타로 연출 스킵 방지)
  const FLAME_COLORS = ['#ffd93b', '#ff9d6c', '#ff6fa3', '#ffe3a3'];
  const RAINBOW = ['#ff8fb1', '#ffd93b', '#9fe3b0', '#a8d8ff', '#d7c3ff'];

  function loadBest() { try { return getGameStats('dodge').bestScore || 0; } catch (e) { return 0; } }

  // ---------- 별 배경 (3겹 패럴랙스 + 별똥별) ----------
  function makeBgStars() {
    const n = Math.round((W * H) / 16000);
    bgStars = [];
    for (let i = 0; i < n; i++) {
      const layer = i % 3; // 0 멀리(작고 느림) ~ 2 가까이(크고 빠름)
      bgStars.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: rand(0.8, 1.6) + layer * 0.7,
        sp: rand(6, 12) * (1 + layer * 1.6),
        tw: Math.random() * Math.PI * 2,
        col: choice(['#ffffff', '#ffe9f6', '#e7f0ff', '#fff6d6']),
      });
    }
  }

  // ---------- 난이도 곡선 ----------
  function hazardFallSpeed() { return H * (0.32 + tier * 0.045); }
  function spawnInterval() { return Math.max(0.38, 0.95 - tier * 0.055); }

  // ---------- 시작/리셋 ----------
  function resetGame() {
    score = 0; elapsed = 0; tier = 0; stageIndex = 0;
    hazards = []; stars = []; items = []; particles = []; floatTexts = [];
    invuln = 0; fever = 0; magnet = 0; slow = 0;
    combo = 0; comboTimer = 0; maxCombo = 0; starsCollected = 0;
    nearMissCd = 0; rain = null; banner = null;
    brokeBest = false;
    shake = { t: 0, dur: 0, mag: 0 };
    hazTimer = 0.6;
    starTimer = rand(2.5, 4);
    itemTimer = rand(9, 13);
    rainTimer = 26;
    leftPressed = rightPressed = false;
    dragX = null;
    fxPillsEl.innerHTML = ''; lastFxHtml = ''; fxAcc = 0;
    ship = { x: W / 2, y: shipCenterY(), r: SHIP_SIZE / 2, hasShield: false, flameAcc: 0, tilt: 0 };
    updateHud();
  }

  function startGame() {
    resetGame();
    state = 'countdown';
    countT = 2.1; // 3 · 2 · 1 · 출발!
    lastCount = '';
    startScreen.classList.remove('is-open');
    overScreen.classList.remove('is-open');
    pauseScreen.classList.remove('is-open');
    countdownEl.classList.remove('is-hidden');
    btnPause.classList.remove('is-hidden');
    feverFrameEl.classList.add('is-hidden');
    lastTime = performance.now();
  }

  function beginPlay() {
    state = 'playing';
    countdownEl.classList.add('is-hidden');
  }

  // ---------- 일시정지 ----------
  function pauseGame() {
    if (state !== 'playing' && state !== 'countdown') return;
    pausedFrom = state;
    state = 'paused';
    leftPressed = rightPressed = false;
    dragX = null;
    btnLeft.classList.remove('is-pressed');
    btnRight.classList.remove('is-pressed');
    countdownEl.classList.add('is-hidden');
    pauseScreen.classList.add('is-open');
  }
  function resumeGame() {
    if (state !== 'paused') return;
    pauseScreen.classList.remove('is-open');
    state = 'countdown'; // 항상 짧은 카운트 후 재개(갑작스런 죽음 방지)
    countT = pausedFrom === 'countdown' ? Math.max(countT, 1.2) : 1.2;
    lastCount = '';
    countdownEl.classList.remove('is-hidden');
    lastTime = performance.now();
  }

  // ---------- 게임 종료 ----------
  function startDying() {
    state = 'dying';
    dying = 0.65;
    combo = 0;
    fever = 0; magnet = 0; slow = 0;
    fxPillsEl.innerHTML = ''; lastFxHtml = '';
    burst(ship.x, ship.y, ['#ff9d6c', '#ff6fa3', '#ffd93b'], REDUCED ? 12 : 34, { speed: 340 });
    triggerShake(7, 0.4);
    vibrate([70, 40, 70]);
    try { sfx.wrong(); } catch (e) {}
    btnPause.classList.add('is-hidden');
    feverFrameEl.classList.add('is-hidden');
    updateHud();
  }

  function gameOver() {
    state = 'over';
    overOpenedAt = performance.now();
    const prevBest = best;
    let res = null;
    // 기록 저장이 실패해도 게임오버 화면은 반드시 뜨도록 방어
    try {
      res = recordPlay('dodge', { score: score, stage: stageIndex });
      best = getGameStats('dodge').bestScore || Math.max(best, score);
    } catch (e) { best = Math.max(best, score); }

    const isRecord = score > 0 && score > prevBest;
    bestScoreEl.textContent = best;
    startBestEl.textContent = best;
    overEmoji.textContent = score >= 450 ? '🏆' : score >= 200 ? '🌟' : '💫';
    overTitleEl.textContent = isRecord ? '우와, 대단해!' : '아차차!';
    newRecordEl.classList.toggle('is-hidden', !isRecord);
    statStarsEl.textContent = starsCollected;
    statComboEl.textContent = 'x' + maxCombo;
    statStageEl.textContent = STAGES[stageIndex].label;
    showNewAchievements(res && res.newlyUnlocked);
    overScreen.classList.add('is-open');
    animateNumber(finalScoreEl, score, 750);
    if (isRecord) { try { sfx.fanfare(); } catch (e) {} }
  }

  // 점수 카운트업(게임오버 화면) — 게임 루프와 독립적인 짧은 자체 rAF
  function animateNumber(el, target, durMs) {
    if (REDUCED || target <= 0) { el.textContent = target; return; }
    const t0 = performance.now();
    const step = (now) => {
      const p = clamp((now - t0) / durMs, 0, 1);
      el.textContent = Math.round(target * (1 - Math.pow(1 - p, 3))); // ease-out
      if (p < 1 && state === 'over') requestAnimationFrame(step);
      else el.textContent = target;
    };
    requestAnimationFrame(step);
  }

  // 이번 판에 새로 딴 '칭찬 도장'(업적)을 게임오버 화면에 보여준다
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

  // ---------- HUD ----------
  let lastScoreShown = -1, lastComboShown = 0;
  function updateHud() {
    if (score !== lastScoreShown) {
      scoreEl.textContent = score;
      if (lastScoreShown >= 0 && score > lastScoreShown && !REDUCED) {
        scorePill.classList.remove('pop');
        void scorePill.offsetWidth; // 애니메이션 재시작
        scorePill.classList.add('pop');
      }
      lastScoreShown = score;
    }
    const st = STAGES[stageIndex];
    stageLabelEl.textContent = st.label;
    stageIconEl.textContent = st.emoji;
    // 다음 진화까지의 진행도
    const next = STAGES[stageIndex + 1];
    evoFillEl.style.width = next
      ? Math.round(clamp((score - st.threshold) / (next.threshold - st.threshold), 0, 1) * 100) + '%'
      : '100%';
    shieldPill.classList.toggle('is-hidden', !(ship && ship.hasShield));
    // 콤보 pill (값이 바뀔 때만 팝)
    if (combo >= 2) {
      comboPill.classList.remove('is-hidden');
      if (combo !== lastComboShown) {
        comboValEl.textContent = 'x' + combo;
        if (!REDUCED) { comboPill.classList.remove('pop'); void comboPill.offsetWidth; comboPill.classList.add('pop'); }
      }
    } else {
      comboPill.classList.add('is-hidden');
    }
    lastComboShown = combo;
  }

  // 아이템 효과 타이머 pill (0.2초마다 갱신)
  function updateFxPills(dt) {
    fxAcc += dt;
    if (fxAcc < 0.2) return;
    fxAcc = 0;
    // 콤보 남은 시간 게이지 — '게이지 다 닳기 전에 다음 별!' 목표가 눈에 보인다
    if (comboFillEl && combo >= 2) comboFillEl.style.width = Math.round(clamp(comboTimer / 6, 0, 1) * 100) + '%';
    let html = '';
    const bar = (t, max, cls) =>
      '<span class="fx-pill ' + cls + '">' +
      (cls === 'fx-pill--fever' ? '🌈' : cls === 'fx-pill--magnet' ? '🧲' : '🐌') +
      '<span class="fx-bar"><span style="width:' + Math.round(clamp(t / max, 0, 1) * 100) + '%"></span></span></span>';
    if (fever > 0) html += bar(fever, FX_DUR.fever, 'fx-pill--fever');
    if (magnet > 0) html += bar(magnet, FX_DUR.magnet, 'fx-pill--magnet');
    if (slow > 0) html += bar(slow, FX_DUR.slow, 'fx-pill--slow');
    if (html !== lastFxHtml) { fxPillsEl.innerHTML = html; lastFxHtml = html; }
  }

  // ---------- 스폰 ----------
  function spawnHazard(fx, fvy) {
    if (hazards.length >= (fx != null ? 60 : 30)) return; // 똥비 기둥은 별도 상한
    const isRain = fx != null;
    const def = isRain ? HAZARDS[0] : choice(hazardBag()); // 똥비는 온통 💩
    const size = SHIP_SIZE * rand(0.62, 0.95);
    hazards.push({
      emoji: def.emoji,
      x: isRain ? fx : rand(size * 0.6, W - size * 0.6),
      y: -size,
      r: size / 2,
      size,
      vy: fvy != null ? fvy : hazardFallSpeed() * rand(0.88, 1.16),
      vx: isRain ? 0 : rand(-W * 0.04, W * 0.04),
      rot: 0,
      spin: def.spin ? rand(-2.5, 2.5) : 0,
      wobble: !!def.wobble && !isRain,
      phase: rand(0, Math.PI * 2),
      isRain,
    });
  }

  function spawnStar() {
    const size = SHIP_SIZE * 0.55;
    const golden = Math.random() < 0.12; // 🌟 레어 황금별 — 가끔 나와서 화면을 계속 보게 만든다
    stars.push({
      x: rand(size, W - size), y: -size, r: size / 2, size: size * (golden ? 1.15 : 1),
      vy: hazardFallSpeed() * (golden ? 0.85 : 0.72), vx: 0,
      phase: rand(0, Math.PI * 2), golden,
    });
  }

  function spawnItem() {
    const pool = ITEM_DEFS.filter((d) => { try { return d.ok(); } catch (e) { return false; } })
      .flatMap((d) => Array(d.weight).fill(d));
    if (!pool.length) return false;
    const def = choice(pool);
    const size = SHIP_SIZE * 0.8;
    items.push({
      kind: def.kind, emoji: def.emoji,
      x: rand(size, W - size), y: -size, r: size / 2, size,
      vy: hazardFallSpeed() * 0.78, bob: 0,
    });
    return true;
  }

  // ---------- 똥비 이벤트 ----------
  function startRain() {
    rain = { phase: 'warn', t: 1.2, gapX: rand(W * 0.18, W * 0.82), hit: false };
    showBanner('💩 똥비가 와요!!');
    try { sfx.pop(); } catch (e) {}
  }
  function pourRain() {
    rain.phase = 'pour';
    rain.t = 1.6;
    const gapHalf = SHIP_SIZE * 1.35; // 안전 통로 보장(우주선 폭의 2.7배)
    const step = SHIP_SIZE * 1.05;
    const vy = hazardFallSpeed() * 1.05;
    for (let x = step * 0.6; x < W; x += step) {
      if (Math.abs(x - rain.gapX) < gapHalf) continue;
      spawnHazard(x, vy * rand(0.96, 1.06));
    }
  }

  // ---------- 파티클 / 텍스트 ----------
  function burst(x, y, colors, count, opts = {}) {
    const n = REDUCED ? Math.min(count, 10) : count;
    const spd = opts.speed || 220;
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2);
      const s = rand(spd * 0.3, spd);
      particles.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - (opts.up || 0),
        life: 0, maxLife: rand(0.4, 0.8),
        size: rand(4, 9),
        col: choice(colors),
        grav: opts.grav != null ? opts.grav : 320,
      });
    }
  }
  function flame(x, y, cols) {
    particles.push({
      x: x + rand(-6, 6), y,
      vx: rand(-20, 20), vy: rand(60, 140),
      life: 0, maxLife: rand(0.25, 0.5),
      size: rand(5, 10), col: choice(cols || FLAME_COLORS), grav: 0,
    });
  }
  function floatText(x, y, text, opts = {}) {
    if (floatTexts.length > 12) floatTexts.shift();
    const size = opts.size || clamp(W * 0.045, 18, 26);
    const half = size * 0.55 * String(text).length / 2; // 대략적 반폭
    floatTexts.push({
      x: clamp(x, half + 8, W - half - 8), y, text,
      col: opts.col || '#8a5cc7',
      size,
      life: 0, maxLife: opts.max || 0.9,
    });
  }

  function showBanner(text) { banner = { text, life: 0, max: 1.3 }; }
  function triggerShake(mag, dur) {
    if (REDUCED) return;
    shake = { t: dur, dur, mag };
  }

  // ---------- 진화 체크 ----------
  function checkEvolve() {
    let ni = stageIndex;
    for (let i = STAGES.length - 1; i >= 0; i--) {
      if (score >= STAGES[i].threshold) { ni = i; break; }
    }
    if (ni > stageIndex) {
      stageIndex = ni;
      const s = STAGES[stageIndex];
      ship.r = (SHIP_SIZE * s.scale) / 2;
      burst(ship.x, ship.y, RAINBOW, 26, { speed: 300, grav: 120 });
      showBanner('진화! ' + s.emoji + '✨');
      try { sfx.win(); } catch (e) {}
      vibrate(30);
      // 진화 보상: 보호막 한 개 선물 (이미 있으면 점수 보너스)
      if (!ship.hasShield) ship.hasShield = true;
      else score += 30;
    }
  }

  function addScore(n) {
    score += n;
    // 플레이 중 최고 기록을 처음 넘는 순간 바로 축하(게임오버까지 기다리지 않음)
    if (!brokeBest && best > 0 && score > best) {
      brokeBest = true;
      showBanner('🏆 최고 기록 돌파!');
      burst(ship.x, ship.y, RAINBOW, REDUCED ? 8 : 24, { speed: 300 });
      try { sfx.fanfare(); } catch (e) {}
    }
    checkEvolve();
    updateHud();
  }

  // ---------- 피격 처리 ----------
  function onHit(o, idx) {
    if (fever > 0) {
      // 피버: 부딪힌 위험물이 팡! 터지며 점수가 됨
      burst(o.x, o.y, RAINBOW, 14, { speed: 260 });
      hazards.splice(idx, 1);
      floatText(o.x, o.y, '+15', { col: '#ff6fa3' });
      addScore(15);
      try { sfx.pop(); } catch (e) {}
      return;
    }
    if (invuln > 0) return;
    if (ship.hasShield) {
      ship.hasShield = false;
      invuln = 0.9;
      combo = 0; comboTimer = 0;
      burst(o.x, o.y, ['#8ee9cf', '#d9fff0', '#a8d8ff'], 20, { speed: 260 });
      hazards.splice(idx, 1);
      floatText(ship.x, ship.y - ship.r, '보호막이 막았다!', { col: '#2f9a78' });
      triggerShake(4, 0.22);
      vibrate(40);
      try { sfx.wrong(); } catch (e) {}
      if (rain) rain.hit = true;
      updateHud();
      return;
    }
    hazards.splice(idx, 1);
    startDying();
  }

  // ---------- 업데이트 ----------
  function update(dt) {
    elapsed += dt;
    const newTier = Math.min(12, Math.floor(elapsed / 10));
    if (newTier > tier) { tier = newTier; showBanner('🚀 빨라진다!'); }

    const tScale = slow > 0 ? 0.5 : 1;  // 🐌 슬로우: 낙하물만 느려짐(우주선은 그대로)

    // ----- 우주선 이동 (버튼/키보드 > 드래그) -----
    let dir = 0;
    if (leftPressed) dir -= 1;
    if (rightPressed) dir += 1;
    const prevX = ship.x;
    if (dir !== 0) {
      ship.x = clamp(ship.x + dir * W * 1.15 * dt, ship.r, W - ship.r);
    } else if (dragX != null) {
      const dx = clamp(dragX, ship.r, W - ship.r) - ship.x;
      const maxStep = W * 2.2 * dt; // 손가락을 빠르게 따라가되 순간이동은 금지
      ship.x += clamp(dx, -maxStep, maxStep);
    }
    // 이동 방향으로 살짝 기울기(부드럽게 따라옴)
    const vx = (ship.x - prevX) / Math.max(dt, 0.001);
    ship.tilt += (clamp(vx / (W * 1.3), -1, 1) * 0.26 - ship.tilt) * Math.min(1, dt * 12);

    if (invuln > 0) invuln -= dt;
    if (nearMissCd > 0) nearMissCd -= dt;

    // ----- 아이템 효과 시간 -----
    if (fever > 0) {
      fever -= dt;
      if (fever <= 0) { fever = 0; feverFrameEl.classList.add('is-hidden'); }
      else if (!REDUCED) {
        // 끝나기 1.2초 전 깜빡깜빡 예고
        const blink = fever < 1.2 && (Math.floor(fever * 6) % 2 === 0);
        feverFrameEl.classList.toggle('is-hidden', blink);
      }
      if (!REDUCED) flame(ship.x + rand(-ship.r * 0.5, ship.r * 0.5), ship.y + ship.r * 0.5, RAINBOW);
    }
    if (magnet > 0) magnet -= dt;
    if (slow > 0) slow -= dt;
    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0 && combo > 0) { combo = 0; updateHud(); }
    }

    // ----- 진화 단계 화염 트레일 -----
    if (stageIndex >= 1 && !REDUCED) {
      ship.flameAcc += dt;
      const step = 0.05;
      while (ship.flameAcc >= step) { ship.flameAcc -= step; flame(ship.x, ship.y + ship.r * 0.7); }
    }

    // ----- 똥비 이벤트 -----
    if (rain) {
      rain.t -= dt;
      if (rain.phase === 'warn' && rain.t <= 0) pourRain();
      else if (rain.phase === 'pour' && rain.t <= 0 && !hazards.some((h) => h.isRain)) {
        if (!rain.hit) {
          floatText(ship.x, ship.y - ship.r * 2, '똥비를 버텼다! +40', { col: '#b0651a', size: clamp(W * 0.05, 20, 30) });
          addScore(40);
          try { sfx.correct(); } catch (e) {}
        }
        rain = null;
        rainTimer = rand(24, 36);
      }
    } else {
      // ----- 일반 스폰 타이머 (똥비 중엔 쉬어감) -----
      hazTimer -= dt;
      if (hazTimer <= 0) {
        spawnHazard();
        if (tier >= 4 && Math.random() < 0.35) spawnHazard();
        hazTimer = spawnInterval() * rand(0.8, 1.2);
      }
      if (tier >= 2) {
        rainTimer -= dt;
        if (rainTimer <= 0) startRain();
      }
    }

    starTimer -= dt;
    if (starTimer <= 0) { spawnStar(); starTimer = rand(3.2, 5.5); }

    itemTimer -= dt;
    if (itemTimer <= 0) itemTimer = spawnItem() ? rand(10, 16) : 3;

    // ----- 위험물 이동 / 충돌 / 점수 -----
    for (let i = hazards.length - 1; i >= 0; i--) {
      const o = hazards[i];
      const prevY = o.y;
      o.y += o.vy * tScale * dt;
      o.x += o.vx * tScale * dt;
      if (o.wobble) { o.phase += dt * 2.6; o.x += Math.sin(o.phase) * W * 0.14 * tScale * dt; }
      if (o.x < o.r) { o.x = o.r; o.vx = Math.abs(o.vx); }
      else if (o.x > W - o.r) { o.x = W - o.r; o.vx = -Math.abs(o.vx); }
      o.rot += o.spin * tScale * dt;

      if (hit(ship, o)) {
        onHit(o, i);
        if (state !== 'playing') return; // 죽는 연출로 전환됐으면 이번 프레임 종료
        continue;
      }

      // 아슬아슬 회피 보너스: 우주선 높이를 스칠 듯 지나가면 +5
      if (prevY < ship.y && o.y >= ship.y && nearMissCd <= 0) {
        const dx = Math.abs(o.x - ship.x);
        const rr = ship.r * 0.62 + o.r * 0.66;
        if (dx > rr && dx < rr + 34) {
          nearMissCd = 0.8;
          floatText(o.x, ship.y - 30, '아슬아슬! +5', { col: '#ff9d2e', size: clamp(W * 0.035, 15, 20) });
          burst((o.x + ship.x) / 2, ship.y, ['#ffe3a3', '#fff'], 6, { speed: 140 });
          addScore(5);
        }
      }

      if (o.y - o.r > H) {
        hazards.splice(i, 1);
        addScore(10);
      }
    }
    if (state !== 'playing') return;

    // ----- ⭐ 별 이동 / 획득 (자석이면 끌려옴) -----
    for (let i = stars.length - 1; i >= 0; i--) {
      const s = stars[i];
      s.phase += dt * 3;
      if (magnet > 0) {
        const dx = ship.x - s.x, dy = ship.y - s.y;
        const d = Math.hypot(dx, dy);
        if (d < 300 && d > 1) {
          const pull = 1100 * dt;
          s.x += (dx / d) * pull;
          s.y += (dy / d) * pull;
        } else s.y += s.vy * tScale * dt;
      } else {
        s.y += s.vy * tScale * dt;
        s.x += Math.sin(s.phase) * (s.golden ? 34 : 14) * dt; // 황금별은 크게 지그재그
      }
      if (hit(ship, s)) {
        stars.splice(i, 1);
        starsCollected++;
        combo++;
        comboTimer = 6;
        if (combo > maxCombo) maxCombo = combo;
        const bonus = (s.golden ? 50 : 20) + Math.min(combo, 6) * 5;
        floatText(s.x, s.y - 10, (s.golden ? '🌟 +' : '+') + bonus, { col: s.golden ? '#d78a00' : '#b0651a' });
        burst(s.x, s.y, ['#ffd93b', '#fff6d6', '#ffb63b'], s.golden ? 20 : 10, { speed: s.golden ? 280 : 200 });
        try { s.golden || (combo > 0 && combo % 5 === 0) ? sfx.star() : sfx.pop(); } catch (e) {}
        addScore(bonus);
        continue;
      }
      if (s.y - s.r > H) stars.splice(i, 1);
    }

    // ----- 아이템 이동 / 획득 -----
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      it.y += it.vy * tScale * dt;
      it.bob += dt;
      if (hit(ship, it)) {
        items.splice(i, 1);
        applyItem(it);
        continue;
      }
      if (it.y - it.r > H) items.splice(i, 1);
    }

    // ----- 파티클 / 텍스트 / 배경 -----
    stepAmbient(dt, tScale);
    updateFxPills(dt);
  }

  function applyItem(it) {
    burst(it.x, it.y, ['#8ee9cf', '#ffffff', '#a8d8ff'], 20, { speed: 240 });
    vibrate(25);
    try { sfx.star(); } catch (e) {}
    if (it.kind === 'shield') {
      if (ship.hasShield) { floatText(it.x, it.y, '+20', { col: '#2f9a78' }); addScore(20); }
      else { ship.hasShield = true; showBanner('보호막 GET! 🛡️'); }
    } else if (it.kind === 'rainbow') {
      fever = FX_DUR.fever;
      showBanner('무지개 피버! 🌈');
      if (!REDUCED) feverFrameEl.classList.remove('is-hidden');
    } else if (it.kind === 'magnet') {
      magnet = FX_DUR.magnet;
      showBanner('별이 따라와요! 🧲');
    } else if (it.kind === 'slow') {
      slow = FX_DUR.slow;
      showBanner('천천히~ 🐌');
    }
    updateHud();
  }

  // 파티클/떠오르는 텍스트/배경 별 — 플레이 외 화면에서도 은은하게 움직임
  function stepAmbient(dt, tScale) {
    const ts = tScale != null ? tScale : 1;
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
      t.y -= 46 * dt;
    }
    for (const s of bgStars) {
      s.y += s.sp * ts * dt;
      s.tw += dt * 3;
      if (s.y > H + 4) { s.y = -4; s.x = Math.random() * W; }
    }
    // 별똥별
    shootTimer -= dt;
    if (shootTimer <= 0 && !shootingStar && !REDUCED) {
      shootingStar = { x: rand(W * 0.2, W * 0.9), y: -10, vx: -rand(180, 300), vy: rand(160, 240), life: 0 };
      shootTimer = rand(7, 14);
    }
    if (shootingStar) {
      shootingStar.x += shootingStar.vx * dt;
      shootingStar.y += shootingStar.vy * dt;
      shootingStar.life += dt;
      if (shootingStar.life > 1.6 || shootingStar.x < -60 || shootingStar.y > H + 60) shootingStar = null;
    }
    if (banner) { banner.life += dt; if (banner.life >= banner.max) banner = null; }
    if (shake.t > 0) shake.t -= dt;
  }

  function hit(a, b) {
    const dx = a.x - b.x, dy = a.y - b.y;
    const rr = a.r * 0.62 + b.r * 0.66;   // 살짝 너그러운 히트박스(아이 친화)
    return dx * dx + dy * dy < rr * rr;
  }

  // ---------- 그리기 ----------
  function drawBgStars() {
    for (const s of bgStars) {
      const a = 0.4 + Math.sin(s.tw) * 0.35;
      ctx.globalAlpha = clamp(a, 0.12, 0.85);
      ctx.fillStyle = s.col;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (shootingStar) {
      const g = ctx.createLinearGradient(shootingStar.x, shootingStar.y,
        shootingStar.x - shootingStar.vx * 0.22, shootingStar.y - shootingStar.vy * 0.22);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(shootingStar.x, shootingStar.y);
      ctx.lineTo(shootingStar.x - shootingStar.vx * 0.22, shootingStar.y - shootingStar.vy * 0.22);
      ctx.stroke();
    }
  }

  function drawRainWarning() {
    if (!rain || rain.phase !== 'warn') return;
    const blinkOn = Math.floor(rain.t * 6) % 2 === 0;
    if (!blinkOn) return;
    const gapHalf = SHIP_SIZE * 1.35;
    const step = SHIP_SIZE * 1.05;
    for (let x = step * 0.6; x < W; x += step) {
      if (Math.abs(x - rain.gapX) < gapHalf) continue;
      drawEmoji('⚠️', x, 46, SHIP_SIZE * 0.42, 0, 0.9);
    }
  }

  function drawShip() {
    if (!ship || state === 'dying') return;
    const st = STAGES[stageIndex];
    const size = SHIP_SIZE * st.scale;
    const t = performance.now() / 1000;

    // 피버: 무지개 오라 / 진화: 단계별 글로우
    const auraCol = fever > 0 ? 'rgba(255,170,220,0.55)' : st.glow;
    if (auraCol) {
      const pulse = 1 + Math.sin(t * 4) * 0.08;
      const R = ship.r * 1.7 * pulse;
      const g = ctx.createRadialGradient(ship.x, ship.y, ship.r * 0.4, ship.x, ship.y, R);
      g.addColorStop(0, auraCol);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(ship.x, ship.y, R, 0, Math.PI * 2);
      ctx.fill();
    }
    // 상급 단계: 궤도를 도는 작은 별
    if (st.orbit) {
      const ot = t * (st.rainbow ? 1.6 : 1.1);
      const n = st.rainbow ? 5 : 3;
      for (let i = 0; i < n; i++) {
        const ang = ot + (i / n) * Math.PI * 2;
        drawEmoji('✨', ship.x + Math.cos(ang) * ship.r * 1.5, ship.y + Math.sin(ang) * ship.r * 1.5, size * 0.28, 0, 0.9);
      }
    }
    // MAX: 무지개 링
    if (st.rainbow) {
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 5;
      for (let i = 0; i < RAINBOW.length; i++) {
        ctx.strokeStyle = RAINBOW[i];
        ctx.beginPath();
        ctx.arc(ship.x, ship.y, ship.r * 1.28 + i * 4, Math.PI * 0.9 + t, Math.PI * 1.7 + t);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 피격 무적 중엔 깜빡임
    const blink = invuln > 0 ? (Math.sin(performance.now() / 60) > 0 ? 0.45 : 1) : 1;

    // 보호막 버블
    if (ship.hasShield) {
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#7fe6c8';
      ctx.fillStyle = 'rgba(160,240,210,0.18)';
      ctx.beginPath();
      ctx.arc(ship.x, ship.y, ship.r * 1.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    drawEmoji(st.emoji, ship.x, ship.y, size, ship.tilt, blink);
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
    const scale = t < 0.2 ? t / 0.2 : 1;        // 팝 인
    const alpha = t > 0.75 ? (1 - t) / 0.25 : 1; // 페이드 아웃
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.translate(W / 2, H * 0.3);
    ctx.scale(scale, scale);
    ctx.font = '700 ' + clamp(W * 0.07, 26, 52) + 'px "Jua","Fredoka",sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.strokeText(banner.text, 0, 0);
    ctx.fillStyle = '#8a5cc7';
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
    drawBgStars();
    drawRainWarning();
    for (const it of items) {
      const yoff = Math.sin(it.bob * 4) * 3;
      ctx.save();
      ctx.globalAlpha = 0.4 + Math.abs(Math.sin(it.bob * 5)) * 0.4;
      ctx.fillStyle = it.kind === 'rainbow' ? 'rgba(255,190,230,0.5)' : 'rgba(150,240,210,0.5)';
      ctx.beginPath();
      ctx.arc(it.x, it.y + yoff, it.r * 1.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      drawEmoji(it.emoji, it.x, it.y + yoff, it.size, 0);
    }
    for (const s of stars) drawEmoji(s.golden ? '🌟' : '⭐', s.x, s.y, s.size, Math.sin(s.phase) * 0.25);
    for (const o of hazards) drawEmoji(o.emoji, o.x, o.y, o.size, o.rot);
    drawParticles();
    drawShip();
    drawFloatTexts();
    drawBanner();
    // 🐌 슬로우 중엔 화면에 은은한 파란 기운
    if (slow > 0) {
      ctx.fillStyle = 'rgba(120,170,255,' + (0.05 + Math.min(slow, 1) * 0.04) + ')';
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }

  // ---------- 카운트다운 ----------
  function updateCountdown(dt) {
    countT -= dt;
    if (countT <= 0) { beginPlay(); return; }
    const label = countT > 1.4 ? '3' : countT > 0.8 ? '2' : countT > 0.35 ? '1' : '출발!';
    if (label !== lastCount) {
      lastCount = label;
      countNumEl.textContent = label;
      countNumEl.classList.toggle('count-num--go', label === '출발!');
      if (!REDUCED) {
        countNumEl.style.animation = 'none';
        void countNumEl.offsetWidth;
        countNumEl.style.animation = '';
      }
      try { sfx.pop(); } catch (e) {}
    }
    stepAmbient(dt);
  }

  // ---------- 메인 루프 ----------
  // rAF 를 프레임 '시작'에 예약 → 프레임 본문에서 예외가 나도 루프가 죽지 않는다.
  function loop(now) {
    rafId = requestAnimationFrame(loop);
    let dt = (now - lastTime) / 1000;
    lastTime = now;
    if (!isFinite(dt) || dt < 0) dt = 0;
    dt = Math.min(dt, 0.05);          // 탭 전환 등으로 인한 큰 점프 방지
    try {
      if (state === 'playing') update(dt);
      else if (state === 'countdown') updateCountdown(dt);
      else if (state === 'dying') {
        dying -= dt;
        stepAmbient(dt);
        for (const o of hazards) { o.y += o.vy * dt; o.rot += o.spin * dt; } // 여운
        if (dying <= 0) gameOver();
      } else {
        stepAmbient(dt); // 시작/일시정지/종료 화면에서도 별이 은은하게 흐름
      }
      draw();
      frameErrors = 0;
    } catch (err) {
      // 일시적 오류 → 비핵심 상태를 정리하고 계속. 반복되면 크래시 가드에 맡긴다.
      frameErrors++;
      particles.length = 0;
      floatTexts.length = 0;
      try { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.globalAlpha = 1; } catch (e2) {} // 컨텍스트 복구
      if (frameErrors > 90) {
        cancelAnimationFrame(rafId);
        rafId = 0;
        throw err;
      }
    }
  }

  // ---------- 입력 ----------
  function onKeyDown(e) {
    if (e.key === 'ArrowLeft' || e.code === 'KeyA') { leftPressed = true; e.preventDefault(); }
    else if (e.key === 'ArrowRight' || e.code === 'KeyD') { rightPressed = true; e.preventDefault(); }
    else if ((e.key === 'p' || e.key === 'P' || e.key === 'Escape')) {
      if (state === 'playing' || state === 'countdown') { e.preventDefault(); pauseGame(); }
      else if (state === 'paused') { e.preventDefault(); resumeGame(); }
    }
    else if ((e.key === 'Enter' || e.key === ' ')) {
      if (state === 'start' || state === 'over') {
        // 게임오버 직후 0.7초는 무시 — 연타로 신기록/도장 연출이 스킵되지 않게
        if (state === 'over' && performance.now() - overOpenedAt < 700) return;
        e.preventDefault(); startGame();
      }
      else if (state === 'paused') { e.preventDefault(); resumeGame(); }
    }
  }
  function onKeyUp(e) {
    if (e.key === 'ArrowLeft' || e.code === 'KeyA') leftPressed = false;
    else if (e.key === 'ArrowRight' || e.code === 'KeyD') rightPressed = false;
  }

  function bindHold(btn, setter) {
    // 버튼별 활성 pointerId 를 기억 — 두 엄지로 좌/우를 번갈아 눌러도 서로 안 풀린다
    let pid = null;
    const press = (e) => { e.preventDefault(); pid = e.pointerId; setter(true); btn.classList.add('is-pressed'); };
    const releaseIf = (e) => {
      if (pid != null && e && e.pointerId != null && e.pointerId !== pid) return; // 다른 손가락 무시
      pid = null;
      setter(false); btn.classList.remove('is-pressed');
    };
    const localRelease = (e) => { if (e) e.preventDefault(); releaseIf(e); };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', localRelease);
    btn.addEventListener('pointerleave', localRelease);
    btn.addEventListener('pointercancel', localRelease);
    // 버튼 밖에서 떼는 경우 — 전역에선 preventDefault 없이 '상태만' 해제
    window.addEventListener('pointerup', (e) => releaseIf(e));
    window.addEventListener('pointercancel', (e) => releaseIf(e));
  }

  // 캔버스 드래그 조종: 손가락(마우스)을 누른 채 움직이면 우주선이 따라온다
  function bindDrag() {
    let dragPid = null;
    canvas.addEventListener('pointerdown', (e) => {
      // 카운트다운 중 미리 눌러둬도 '출발!' 후 바로 따라온다(눌렀는데 무반응 방지)
      if (state !== 'playing' && state !== 'countdown') return;
      e.preventDefault();
      dragPid = e.pointerId;
      dragX = e.clientX;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    });
    canvas.addEventListener('pointermove', (e) => {
      if (dragX == null || e.pointerId !== dragPid) return; // 두 번째 손가락이 가로채지 않게
      dragX = e.clientX;
    });
    const end = (e) => {
      if (dragPid != null && e && e.pointerId != null && e.pointerId !== dragPid) return;
      dragPid = null;
      dragX = null;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    window.addEventListener('pointerup', end);
  }

  // ---------- 소리 토글 ----------
  function refreshMuteIcon() {
    const m = (() => { try { return sfx.isMuted(); } catch (e) { return false; } })();
    btnMute.textContent = m ? '🔇' : '🔊';
    btnMute.setAttribute('aria-label', m ? '소리 켜기' : '소리 끄기');
  }

  // ---------- 초기화 ----------
  function init() {
    resize();
    bestScoreEl.textContent = best;
    startBestEl.textContent = best;
    refreshMuteIcon();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', resize);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    bindHold(btnLeft, (v) => (leftPressed = v));
    bindHold(btnRight, (v) => (rightPressed = v));
    bindDrag();
    btnStart.addEventListener('click', startGame);
    btnRetry.addEventListener('click', () => {
      if (performance.now() - overOpenedAt < 700) return; // 더블탭 연출 스킵 방지
      startGame();
    });
    btnResume.addEventListener('click', resumeGame);
    // 플레이 중 🏠 오탭 → 판이 통째로 날아가지 않게 일시정지 화면(홈 버튼 포함)으로 한 단계
    const homeBtn = document.getElementById('homeBtn');
    if (homeBtn) homeBtn.addEventListener('click', (e) => {
      if (state === 'playing' || state === 'countdown') { e.preventDefault(); pauseGame(); }
    });
    btnRestart.addEventListener('click', startGame);
    btnPause.addEventListener('click', () => { if (state === 'paused') resumeGame(); else pauseGame(); });
    btnMute.addEventListener('click', () => { try { sfx.toggleMute(); } catch (e) {} refreshMuteIcon(); });
    // 탭이 가려지면: 플레이 중이었다면 자동 일시정지 + rAF 정지(배터리 절약).
    // 돌아오면 델타타임 기준을 리셋하고 재개. rafId 로 중복 스케줄을 방지한다.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (state === 'playing' || state === 'countdown') pauseGame();
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        leftPressed = false; rightPressed = false; dragX = null;
        btnLeft.classList.remove('is-pressed'); btnRight.classList.remove('is-pressed');
      } else if (!rafId) {
        lastTime = performance.now();   // 가려진 동안 쌓인 시간 점프 방지
        rafId = requestAnimationFrame(loop);
      }
    });
    // 시작 화면 뒤에 보일 우주선(미리보기)
    ship = { x: W / 2, y: shipCenterY(), r: SHIP_SIZE / 2, hasShield: false, flameAcc: 0, tilt: 0 };
    lastTime = performance.now();
    rafId = requestAnimationFrame(loop);
  }

  init();
})();
