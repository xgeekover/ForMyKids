/* ===================================================================
   숫자 풍선 사냥 (Math Balloon Pop)
   -------------------------------------------------------------------
   · 문제("3 + 4 = ?")를 보고 하늘로 떠오르는 풍선 중 정답 풍선을 콕!
   · 문제 생성/보기/별점은 ./mathpop-logic.js (순수·테스트 가능)
   · 시간 제한 없음(틀려도 게임 오버 없음) — 실수 횟수로 별점만 달라짐
   · 같은 문제에서 2번 틀리면 정답 풍선이 은은하게 반짝(살짝 도와주기)
   · 한 판(10문제) 클리어 → recordPlay('mathpop', { score, level, stars })
   · 풍선은 DOM 버튼 + rAF 이동(터치 타깃 크고 접근성 좋음)
   =================================================================== */
import { recordPlay, getGameStats, awardPassportStamp } from '../../shared/fmk-store.js'
import { celebrate, fire } from '../../shared/fmk-confetti.js'
import { dropStamp } from '../../shared/fmk-stamp.js'
import { installCrashGuard, registerServiceWorker } from '../../shared/fmk-guard.js'
import { installGameGuard } from '../../shared/fmk-screentime.js'
import * as sfx from '../../shared/fmk-sound.js'
import {
  LEVELS, PROBLEMS_PER_ROUND, makeProblem, makeChoices, starsFor, scoreFor,
} from './mathpop-logic.js'

installCrashGuard({ homeHref: '../../index.html' }) // 하얀 화면 방지 → 런처 복구
registerServiceWorker('../../sw.js')                // 오프라인 캐싱(운영 빌드)
sfx.armBGM('lively')                                // 첫 제스처에 경쾌한 게임 BGM 루프
installGameGuard({ homeHref: '../../index.html' })  // 스크린 타임: 초과 시 잠금

;(() => {
  'use strict';

  // ---------- DOM ----------
  const field = document.getElementById('field');
  const hud = document.getElementById('hud');
  const progLabel = document.getElementById('progLabel');
  const scoreEl = document.getElementById('score');
  const scorePill = scoreEl.closest('.hud-pill');
  const comboPill = document.getElementById('comboPill');
  const comboValEl = document.getElementById('comboVal');
  const problemCard = document.getElementById('problemCard');
  const problemText = document.getElementById('problemText');
  const startScreen = document.getElementById('startScreen');
  const clearScreen = document.getElementById('clearScreen');
  const clearEmoji = document.getElementById('clearEmoji');
  const clearStarsEl = document.getElementById('clearStars');
  const finalScoreEl = document.getElementById('finalScore');
  const bestScoreEl = document.getElementById('bestScore');
  const startBestEl = document.getElementById('startBest');
  const statComboEl = document.getElementById('statCombo');
  const statMissEl = document.getElementById('statMiss');
  const newAchievesEl = document.getElementById('newAchieves');
  const levelGrid = document.getElementById('levelGrid');
  const btnRetry = document.getElementById('btnRetry');
  const btnNext = document.getElementById('btnNext');
  const btnLevels = document.getElementById('btnLevels');
  const btnMute = document.getElementById('btnMute');

  const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  function vibrate(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} }

  // 파스텔 풍선 색(테마 톤) — 문제마다 4색을 섞어서 배정
  const BALLOON_COLORS = [
    ['#ffc4dd', '#ff8fb1'], // 핑크
    ['#bfe0ff', '#7aa8ff'], // 블루
    ['#c8f3e2', '#5fcf9f'], // 민트
    ['#ffedb0', '#ffc84a'], // 옐로우
    ['#e3d4ff', '#b18cff'], // 라일락
    ['#ffd9c0', '#ff9d6c'], // 피치
  ];

  // ---------- 상태 ----------
  let state = 'start';       // 'start' | 'playing' | 'between' | 'clear'
  let level = 1;
  let problemIndex = 0;      // 0-based
  let problem = null;        // { text, answer }
  let balloons = [];         // { el, numEl, value, x, y, vy, phase, sway, w, h, popped }
  let score = 0;
  let streak = 0;            // 현재 연속 정답
  let maxStreak = 0;
  let mistakes = 0;          // 이번 판 전체 실수
  let wrongHere = 0;         // 현재 문제에서의 실수(2번이면 힌트)
  let best = loadBest();
  let lastTime = 0;
  let rafId = 0;
  let frameErrors = 0;
  let W = 0, H = 0;

  function loadBest() { try { return getGameStats('mathpop').bestScore || 0; } catch (e) { return 0; } }

  function measure() {
    const w = window.innerWidth, h = window.innerHeight;
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return;
    W = w; H = h;
  }

  function balloonWidth() { return clamp(Math.min(W, H) * 0.21, 84, 132); }

  // ---------- HUD ----------
  let lastScoreShown = -1, lastComboShown = 0;
  function updateHud() {
    progLabel.textContent = Math.min(problemIndex + 1, PROBLEMS_PER_ROUND) + '/' + PROBLEMS_PER_ROUND;
    if (score !== lastScoreShown) {
      scoreEl.textContent = score;
      if (lastScoreShown >= 0 && score > lastScoreShown && !REDUCED) {
        scorePill.classList.remove('pop'); void scorePill.offsetWidth; scorePill.classList.add('pop');
      }
      lastScoreShown = score;
    }
    if (streak >= 2) {
      comboPill.classList.remove('is-hidden');
      if (streak !== lastComboShown) {
        comboValEl.textContent = 'x' + streak;
        if (!REDUCED) { comboPill.classList.remove('pop'); void comboPill.offsetWidth; comboPill.classList.add('pop'); }
      }
    } else comboPill.classList.add('is-hidden');
    lastComboShown = streak;
  }

  // ---------- 풍선 ----------
  function clearBalloons() {
    for (const b of balloons) b.el.remove();
    balloons = [];
  }

  function makeBalloonEl(value, colors, w) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'balloon';
    el.setAttribute('aria-label', '숫자 ' + value + ' 풍선');
    el.style.setProperty('--bw', w + 'px');
    el.style.setProperty('--c1', colors[0]);
    el.style.setProperty('--c2', colors[1]);
    el.innerHTML =
      '<span class="body"><span class="num">' + value + '</span></span>' +
      '<span class="knot" aria-hidden="true"></span>' +
      '<span class="string" aria-hidden="true"></span>';
    return el;
  }

  // 새 문제의 풍선 4개를 아래에서 띄운다(레인 분산 + 시차 등장)
  function spawnBalloons(choices) {
    clearBalloons();
    const w = balloonWidth();
    const h = w * 1.75; // 끈 포함 높이
    const n = choices.length;
    // 레인: 화면 가로를 n 등분해 겹침 방지, 순서는 섞기
    const laneIdx = [...Array(n).keys()];
    for (let i = laneIdx.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [laneIdx[i], laneIdx[j]] = [laneIdx[j], laneIdx[i]]; }
    const colorIdx = [...Array(BALLOON_COLORS.length).keys()];
    for (let i = colorIdx.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [colorIdx[i], colorIdx[j]] = [colorIdx[j], colorIdx[i]]; }

    choices.forEach((value, i) => {
      const laneW = W / n;
      const lane = laneIdx[i];
      const margin = Math.max(6, (laneW - w) / 2);
      const x = clamp(lane * laneW + rand(margin * 0.4, margin * 1.6), 4, W - w - 4);
      const el = makeBalloonEl(value, BALLOON_COLORS[colorIdx[i % colorIdx.length]], w);
      const b = {
        el, value, w, h,
        x,
        y: H + rand(6, 30) + i * h * 0.32,       // 시차를 두고 금방금방 등장
        vy: (H / rand(8.5, 11)) * (REDUCED ? 0.8 : 1), // 위로 떠오르는 속도(px/s)
        phase: rand(0, Math.PI * 2),
        sway: rand(10, 20),
        popped: false,
      };
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); onBalloonTap(b); });
      el.addEventListener('click', (e) => { if (e.detail === 0) onBalloonTap(b); }); // 키보드/스위치 접근
      field.appendChild(el);
      balloons.push(b);
      place(b, 0);
    });
  }

  function place(b, dt) {
    b.phase += dt * 1.6;
    const sx = Math.sin(b.phase) * b.sway;
    b.el.style.transform = 'translate3d(' + (b.x + sx) + 'px,' + b.y + 'px,0)';
  }

  function stepBalloons(dt) {
    for (const b of balloons) {
      if (b.popped) continue;
      b.y -= b.vy * dt * (state === 'between' ? 2.2 : 1); // 정답 후엔 남은 풍선이 빠르게 퇴장
      // 꼭대기를 완전히 벗어나면 아래에서 다시 등장(같은 숫자 유지 — 놓쳐도 다시 기회)
      if (b.y < -b.h - 40) {
        if (state === 'between') { b.popped = true; b.el.remove(); continue; }
        b.y = H + rand(20, 120);
        b.x = clamp(b.x, 4, W - b.w - 4); // 레인 유지 — 다른 풍선을 덮지 않게
      }
      place(b, dt);
    }
  }

  // ---------- 문제 진행 ----------
  function nextProblem() {
    problem = makeProblem(level);
    wrongHere = 0;
    problemText.textContent = problem.text + ' = ?';
    problemCard.classList.remove('solved');
    spawnBalloons(makeChoices(problem.answer));
    state = 'playing';
    updateHud();
  }

  function onBalloonTap(b) {
    if (state !== 'playing' || b.popped) return;
    if (b.value === problem.answer) {
      // 정답! 팡 + 종이 조각 + 완성된 식 보여주기
      b.popped = true;
      b.el.classList.add('popped');
      const r = b.el.getBoundingClientRect();
      try { fire({ x: r.left + r.width / 2, y: r.top + r.height / 2, count: 34, power: 9 }); } catch (e) {}
      try { sfx.correct(); } catch (e) {}
      vibrate(25);
      setTimeout(() => b.el.remove(), 400);
      streak += 1;
      if (streak > maxStreak) maxStreak = streak;
      score += scoreFor(streak);
      problemText.textContent = problem.text + ' = ' + problem.answer + ' 🎉';
      problemCard.classList.remove('wrongshake');
      problemCard.classList.add('solved');
      state = 'between';
      updateHud();
      setTimeout(() => {
        if (state !== 'between') return;
        problemIndex += 1;
        if (problemIndex >= PROBLEMS_PER_ROUND) finishRound();
        else nextProblem();
      }, 950);
    } else {
      // 오답: 도리도리 + 콤보 끊김 (풍선은 그대로 → 다시 도전)
      try { sfx.wrong(); } catch (e) {}
      vibrate(60);
      b.el.classList.remove('no'); void b.el.offsetWidth; b.el.classList.add('no');
      problemCard.classList.remove('wrongshake'); void problemCard.offsetWidth; problemCard.classList.add('wrongshake');
      streak = 0;
      mistakes += 1;
      wrongHere += 1;
      if (wrongHere >= 2) {
        const target = balloons.find((x) => x.value === problem.answer && !x.popped);
        if (target) target.el.classList.add('hint'); // 살짝 도와주기
      }
      updateHud();
    }
  }

  // ---------- 라운드 시작/종료 ----------
  function startRound(lv) {
    level = lv;
    problemIndex = 0;
    score = 0;
    streak = 0; maxStreak = 0;
    mistakes = 0;
    lastScoreShown = -1; lastComboShown = 0;
    startScreen.classList.remove('is-open');
    clearScreen.classList.remove('is-open');
    hud.classList.remove('is-hidden'); hud.setAttribute('aria-hidden', 'false');
    problemCard.classList.remove('is-hidden');
    nextProblem();
  }

  function finishRound() {
    state = 'clear';
    clearBalloons();
    hud.classList.add('is-hidden'); hud.setAttribute('aria-hidden', 'true');
    problemCard.classList.add('is-hidden');

    const stars = starsFor(mistakes);
    const prevBest = best;
    let res = null;
    try {
      res = recordPlay('mathpop', { score, level, stars });
      best = getGameStats('mathpop').bestScore || Math.max(best, score);
    } catch (e) { best = Math.max(best, score); }

    clearEmoji.textContent = stars >= 3 ? '🏆' : stars >= 2 ? '🌟' : '💪';
    bestScoreEl.textContent = best;
    startBestEl.textContent = best;
    statComboEl.textContent = 'x' + maxStreak;
    statMissEl.textContent = mistakes;
    btnNext.classList.toggle('is-hidden', level >= LEVELS.length);
    showNewAchievements(res && res.newlyUnlocked);

    // 별이 하나씩 쿵! 쿵! 쿵! 박히는 연출
    const starEls = clearStarsEl.querySelectorAll('.cstar');
    starEls.forEach((el) => el.classList.remove('on'));
    for (let i = 0; i < stars; i++) {
      setTimeout(() => {
        starEls[i].classList.add('on');
        try { sfx.pop(); } catch (e) {}
      }, 350 + i * 320);
    }

    clearScreen.classList.add('is-open');
    animateNumber(finalScoreEl, score, 700);
    try { stars >= 3 ? sfx.fanfare() : sfx.win(); } catch (e) {}
    if (stars >= 3 || score > prevBest) { try { celebrate(); } catch (e) {} }
    const award = (() => { try { return awardPassportStamp(); } catch (e) { return null; } })();
    if (award) { try { dropStamp(award); } catch (e) {} }
  }

  function animateNumber(el, target, durMs) {
    if (REDUCED || target <= 0) { el.textContent = target; return; }
    const t0 = performance.now();
    const step = (now) => {
      const p = clamp((now - t0) / durMs, 0, 1);
      el.textContent = Math.round(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1 && state === 'clear') requestAnimationFrame(step);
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

  // ---------- 시작 화면(단계 선택) ----------
  function buildLevelButtons() {
    levelGrid.innerHTML = '';
    for (const lv of LEVELS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'level-btn';
      btn.innerHTML =
        '<span class="lv-icon" aria-hidden="true">' + lv.icon + '</span>' +
        '<span><span class="lv-label">' + lv.label + '</span><br/><span class="lv-desc">' + lv.desc + '</span></span>';
      btn.addEventListener('click', () => startRound(lv.id));
      levelGrid.appendChild(btn);
    }
  }

  // ---------- 메인 루프 (rAF 우선 예약 + 프레임 오류 격리) ----------
  function loop(now) {
    rafId = requestAnimationFrame(loop);
    let dt = (now - lastTime) / 1000;
    lastTime = now;
    if (!isFinite(dt) || dt < 0) dt = 0;
    dt = Math.min(dt, 0.05);
    try {
      if (state === 'playing' || state === 'between') stepBalloons(dt);
      frameErrors = 0;
    } catch (err) {
      if (++frameErrors > 90) { cancelAnimationFrame(rafId); rafId = 0; throw err; }
    }
  }

  // ---------- 소리 토글 ----------
  function refreshMuteIcon() {
    const m = (() => { try { return sfx.isMuted(); } catch (e) { return false; } })();
    btnMute.textContent = m ? '🔇' : '🔊';
    btnMute.setAttribute('aria-label', m ? '소리 켜기' : '소리 끄기');
  }

  // ---------- 초기화 ----------
  function init() {
    measure();
    buildLevelButtons();
    startBestEl.textContent = best;
    refreshMuteIcon();
    window.addEventListener('resize', () => {
      measure();
      for (const b of balloons) {
        b.x = clamp(b.x, 4, W - b.w - 4);
        if (b.y > H + b.h + 40) b.y = H + rand(10, 60); // 회전 후 '빈 하늘' 방지
      }
    });
    btnRetry.addEventListener('click', () => startRound(level));
    btnNext.addEventListener('click', () => startRound(Math.min(level + 1, LEVELS.length)));
    btnLevels.addEventListener('click', () => {
      clearScreen.classList.remove('is-open');
      startScreen.classList.add('is-open');
      state = 'start';
    });
    btnMute.addEventListener('click', () => { try { sfx.toggleMute(); } catch (e) {} refreshMuteIcon(); });
    lastTime = performance.now();
    rafId = requestAnimationFrame(loop);
  }

  init();
})();
