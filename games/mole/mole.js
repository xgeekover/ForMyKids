/* ===================================================================
   두더지 잡기 (Whack-a-Mole) — 혼자 하기 & 같이 하기(대결)
   -------------------------------------------------------------------
   · 60초 동안 🐹 두더지를 콕콕! 👑 황금 두더지 +30, 🦔 고슴도치는 금지(-20)
   · 스케줄은 mole-logic.planRound(시드) 로 '미리' 전부 생성 —
     같이 하기에선 같은 스케줄을 두 보드가 공유 = 완전히 공정한 대결
   · 같이 하기(런처에서 두 명 선택 시 자동): 화면 위/아래 분할,
     위 보드는 180° 회전(마주 앉아 플레이) · 각자 점수 → 승자 발표
   · 기록: 혼자 recordPlay('mole', {score, stars}) /
           대결은 아이별로 각자 점수를 기록(profileIds 지정)
   =================================================================== */
import { recordPlay, getGameStats, getCoopProfiles, awardPassportStamp } from '../../shared/fmk-store.js'
import { celebrate } from '../../shared/fmk-confetti.js'
import { dropStamp } from '../../shared/fmk-stamp.js'
import { installCrashGuard, registerServiceWorker } from '../../shared/fmk-guard.js'
import { installGameGuard } from '../../shared/fmk-screentime.js'
import * as sfx from '../../shared/fmk-sound.js'
import { HOLES, ROUND_SEC, MOLE_TYPES, planRound, scoreFor, starsFor } from './mole-logic.js'

installCrashGuard({ homeHref: '../../index.html' }) // 하얀 화면 방지 → 런처 복구
registerServiceWorker('../../sw.js')                // 오프라인 캐싱(운영 빌드)
sfx.armBGM('lively')                                // 첫 제스처에 경쾌한 게임 BGM 루프
installGameGuard({ homeHref: '../../index.html' })  // 스크린 타임: 초과 시 잠금(같이 하기는 둘 다 보호)

;(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function vibrate(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} }

  // ---------- 모드(혼자/같이) ----------
  const coopProfiles = (() => { try { return getCoopProfiles() || []; } catch (e) { return []; } })();
  const isCoop = coopProfiles.length === 2;

  // ---------- DOM ----------
  const hud = $('hud');
  const timeVal = $('timeVal'), timeFill = $('timeFill');
  const timePill = timeVal ? timeVal.closest('.hud-pill') : null;
  const scoreEl = $('score'), scorePill = scoreEl ? scoreEl.closest('.hud-pill') : null;
  const comboPill = $('comboPill'), comboValEl = $('comboVal');
  const soloZone = $('soloZone'), coopZone = $('coopZone');
  const coopDivider = document.querySelector('.coop-divider');
  const coopTime1 = $('coopTime1'), coopTime2 = $('coopTime2'), coopTimeFill = $('coopTimeFill');
  const startScreen = $('startScreen'), pauseScreen = $('pauseScreen');
  const endSolo = $('endSolo'), endCoop = $('endCoop');
  const countdownEl = $('countdown'), countNumEl = $('countNum');
  const btnStart = $('btnStart'), btnRetry = $('btnRetry'), btnRetryCoop = $('btnRetryCoop');
  const btnResume = $('btnResume'), btnRestart = $('btnRestart');
  const btnPause = $('btnPause'), btnMute = $('btnMute');

  // ---------- 상태 ----------
  let state = 'start';   // 'start' | 'countdown' | 'playing' | 'paused' | 'end'
  let pausedFrom = 'playing';
  let events = [];
  let elapsed = 0;
  let countT = 0, lastCount = '';
  let lastTime = 0, rafId = 0, frameErrors = 0;
  let best = loadBest();
  let boards = [];       // 보드 1개(혼자) 또는 2개(대결: [P1아래, P2위])

  function loadBest() { try { return getGameStats('mole').bestScore || 0; } catch (e) { return 0; } }

  // ---------- 보드 ----------
  function makeBoard(rootEl, chip) {
    const b = {
      el: rootEl,
      holes: [],
      active: new Map(),   // hole → { idx, ev, bonked }
      next: 0,
      score: 0, combo: 0, maxCombo: 0, hits: 0, gold: 0,
      chip,                // { root, scoreEl, comboEl } | null(혼자는 상단 HUD 사용)
    };
    rootEl.innerHTML = '';
    for (let h = 0; h < HOLES; h++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hole';
      btn.setAttribute('aria-label', '두더지 구멍 ' + (h + 1));
      btn.innerHTML = '<span class="mole-el" aria-hidden="true"></span>';
      btn.addEventListener('pointerdown', (e) => { e.preventDefault(); whack(b, h); });
      rootEl.appendChild(btn);
      b.holes.push(btn);
    }
    return b;
  }

  function resetBoard(b) {
    b.active.clear();
    b.next = 0;
    b.score = 0; b.combo = 0; b.maxCombo = 0; b.hits = 0; b.gold = 0;
    for (const hEl of b.holes) {
      hEl.classList.remove('is-up', 'is-gold', 'is-bonk', 'is-ouch');
      hEl.querySelector('.mole-el').textContent = '';
    }
  }

  function popUp(b, ev, idx) {
    const hEl = b.holes[ev.hole];
    hEl.querySelector('.mole-el').textContent = MOLE_TYPES[ev.kind].emoji;
    hEl.classList.remove('is-bonk', 'is-ouch');
    hEl.classList.toggle('is-gold', ev.kind === 'golden');
    hEl.classList.add('is-up');
    b.active.set(ev.hole, { idx, ev, bonked: false });
  }

  function goDown(b, hole) {
    const hEl = b.holes[hole];
    hEl.classList.remove('is-up');
    b.active.delete(hole);
    // 내려간 뒤 금장식 정리(내려가는 트랜지션 끝날 즈음)
    setTimeout(() => { if (!b.active.has(hole)) hEl.classList.remove('is-gold'); }, 180);
  }

  // 점수 플로트(+10 / -20) — 회전된 보드(P2) 안에서도 방향이 맞도록 보드에 붙인다
  function scoreFloat(b, hole, text, color) {
    const hEl = b.holes[hole];
    const span = document.createElement('span');
    span.className = 'score-float';
    span.textContent = text;
    span.style.color = color;
    span.style.left = (hEl.offsetLeft + hEl.offsetWidth / 2) + 'px';
    span.style.top = (hEl.offsetTop + hEl.offsetHeight * 0.2) + 'px';
    b.el.style.position = 'relative';
    b.el.appendChild(span);
    span.addEventListener('animationend', () => span.remove());
    setTimeout(() => span.remove(), 1200); // 애니메이션 미지원 환경 폴백
  }

  function whack(b, hole) {
    if (state !== 'playing') return;
    const a = b.active.get(hole);
    if (!a || a.bonked) {
      // 빈 구멍: 살짝 '콕' 피드백(고장으로 오해하지 않게)
      const hEl = b.holes[hole];
      hEl.classList.remove('is-poke'); void hEl.offsetWidth; hEl.classList.add('is-poke');
      try { sfx.note(180, 0.05, 0.035); } catch (e) {}
      return;
    }
    a.bonked = true;
    const hEl = b.holes[hole];

    if (a.ev.kind === 'spiky') {
      // 고슴도치! 아야 — 점수 깎이고 콤보 끊김(0 밑으론 안 내려감)
      b.score = Math.max(0, b.score + scoreFor('spiky', 0));
      b.combo = 0;
      hEl.classList.add('is-ouch');
      hEl.classList.remove('is-up');
      b.active.delete(hole);
      setTimeout(() => hEl.classList.remove('is-ouch', 'is-gold'), 420);
      scoreFloat(b, hole, '아야! -20', '#e0678f');
      try { sfx.wrong(); } catch (e) {}
      vibrate(60);
    } else {
      b.combo += 1;
      if (b.combo > b.maxCombo) b.maxCombo = b.combo;
      const pts = scoreFor(a.ev.kind, b.combo);
      b.score += pts;
      b.hits += 1;
      if (a.ev.kind === 'golden') b.gold += 1;
      hEl.classList.add('is-bonk');
      b.active.delete(hole);
      setTimeout(() => { hEl.classList.remove('is-up', 'is-bonk'); }, 120);
      setTimeout(() => hEl.classList.remove('is-gold'), 320);
      scoreFloat(b, hole, '+' + pts, a.ev.kind === 'golden' ? '#d78a00' : '#3f9a5f');
      try { a.ev.kind === 'golden' ? sfx.star() : sfx.pop(); } catch (e) {}
      vibrate(15);
    }
    updateScoreUi(b);
  }

  // 이벤트 활성/만료를 시간에 맞춰 반영
  function stepBoard(b) {
    while (b.next < events.length && events[b.next].t <= elapsed) {
      const ev = events[b.next];
      if (elapsed < ev.t + ev.uptime && !b.active.has(ev.hole)) popUp(b, ev, b.next);
      b.next++;
    }
    for (const [hole, a] of b.active) {
      if (elapsed >= a.ev.t + a.ev.uptime) {
        if (!a.bonked) { // 놓침 → 콤보만 조용히 리셋
          b.combo = 0;
          updateScoreUi(b, true);
        }
        goDown(b, hole);
      }
    }
  }

  // ---------- 점수/시간 UI ----------
  let lastSoloScore = -1, lastSoloCombo = 0;
  function updateScoreUi(b, silent) {
    if (b.chip) {
      b.chip.scoreEl.textContent = b.score;
      if (!silent && !REDUCED) { b.chip.root.classList.remove('pop'); void b.chip.root.offsetWidth; b.chip.root.classList.add('pop'); }
      if (b.combo >= 2) { b.chip.comboEl.classList.remove('is-hidden'); b.chip.comboEl.textContent = '🔥x' + b.combo; }
      else b.chip.comboEl.classList.add('is-hidden');
    } else {
      if (b.score !== lastSoloScore) {
        scoreEl.textContent = b.score;
        if (lastSoloScore >= 0 && b.score > lastSoloScore && !REDUCED) {
          scorePill.classList.remove('pop'); void scorePill.offsetWidth; scorePill.classList.add('pop');
        }
        lastSoloScore = b.score;
      }
      if (b.combo >= 2) {
        comboPill.classList.remove('is-hidden');
        if (b.combo !== lastSoloCombo) {
          comboValEl.textContent = 'x' + b.combo;
          if (!REDUCED) { comboPill.classList.remove('pop'); void comboPill.offsetWidth; comboPill.classList.add('pop'); }
        }
      } else comboPill.classList.add('is-hidden');
      lastSoloCombo = b.combo;
    }
  }

  function updateTimeUi() {
    const remain = Math.max(0, ROUND_SEC - elapsed);
    const sec = Math.ceil(remain);
    const pct = Math.round((remain / ROUND_SEC) * 100) + '%';
    if (isCoop) {
      coopTime1.textContent = sec;
      coopTime2.textContent = sec;
      coopTimeFill.style.width = pct;
      coopDivider.classList.toggle('hurry', remain <= 10);
    } else {
      timeVal.textContent = sec;
      timeFill.style.width = pct;
      timePill.classList.toggle('hurry', remain <= 10);
    }
  }

  // ---------- 라운드 시작/일시정지/종료 ----------
  function startRound() {
    const seed = (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0;
    events = planRound(seed);
    elapsed = 0;
    lastSoloScore = -1; lastSoloCombo = 0;
    for (const b of boards) { resetBoard(b); updateScoreUi(b, true); }
    startScreen.classList.remove('is-open');
    endSolo.classList.remove('is-open');
    endCoop.classList.remove('is-open');
    pauseScreen.classList.remove('is-open');
    btnPause.classList.remove('is-hidden');
    (isCoop ? coopZone : soloZone).classList.remove('is-hidden');
    if (!isCoop) { hud.classList.remove('is-hidden'); hud.setAttribute('aria-hidden', 'false'); }
    updateTimeUi();
    state = 'countdown';
    countT = 2.1; lastCount = '';
    countdownEl.classList.remove('is-hidden');
    lastTime = performance.now();
  }

  function pauseGame() {
    if (state !== 'playing' && state !== 'countdown') return;
    pausedFrom = state;
    state = 'paused';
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

  function finishRound() {
    state = 'end';
    btnPause.classList.add('is-hidden');
    for (const b of boards) for (const [hole] of b.active) goDown(b, hole);
    try { sfx.win(); } catch (e) {}
    if (isCoop) finishCoop();
    else finishSolo();
  }

  function finishSolo() {
    const b = boards[0];
    const stars = starsFor(b.score);
    const prevBest = best;
    let res = null;
    try {
      res = recordPlay('mole', { score: b.score, stars });
      best = getGameStats('mole').bestScore || Math.max(best, b.score);
    } catch (e) { best = Math.max(best, b.score); }

    $('soloEmoji').textContent = stars >= 3 ? '🏆' : stars >= 2 ? '🌟' : '💪';
    $('bestScore').textContent = best;
    $('startBest').textContent = best;
    $('newRecord').classList.toggle('is-hidden', !(b.score > 0 && b.score > prevBest));
    $('statHits').textContent = b.hits;
    $('statGold').textContent = b.gold;
    $('statCombo').textContent = 'x' + b.maxCombo;
    showAchievesInto($('newAchieves'), res && res.newlyUnlocked);

    const starEls = $('clearStars').querySelectorAll('.cstar');
    starEls.forEach((el) => el.classList.remove('on'));
    for (let i = 0; i < stars; i++) {
      setTimeout(() => { starEls[i].classList.add('on'); try { sfx.pop(); } catch (e) {} }, 350 + i * 320);
    }
    endSolo.classList.add('is-open');
    animateNumber($('finalScore'), b.score, 700);
    if (b.score > prevBest && b.score > 0) { try { sfx.fanfare(); } catch (e) {} }
    if (stars >= 2) { try { celebrate(); } catch (e) {} }
    if (stars >= 2) {
      const award = (() => { try { return awardPassportStamp(); } catch (e) { return null; } })();
      if (award) { try { dropStamp(award); } catch (e) {} }
    }
  }

  function finishCoop() {
    const [b1, b2] = boards; // b1 = 아래(P1) · b2 = 위(P2)
    const [pA, pB] = coopProfiles;
    // 각자 자기 점수로 기록(최고 점수·업적이 아이별로 정확히 쌓이게)
    const unlocked = [];
    try {
      const r1 = recordPlay('mole', { score: b1.score, stars: starsFor(b1.score) }, { profileIds: [pA.id] });
      if (r1 && r1.newlyUnlocked) unlocked.push(...r1.newlyUnlocked.map((a) => ({ ...a, title: pA.name + ' · ' + a.title })));
    } catch (e) {}
    try {
      const r2 = recordPlay('mole', { score: b2.score, stars: starsFor(b2.score) }, { profileIds: [pB.id] });
      if (r2 && r2.newlyUnlocked) unlocked.push(...r2.newlyUnlocked.map((a) => ({ ...a, title: pB.name + ' · ' + a.title })));
    } catch (e) {}

    $('crAAvatar').textContent = pA.avatar; $('crAName').textContent = pA.name;
    $('crBAvatar').textContent = pB.avatar; $('crBName').textContent = pB.name;
    animateNumber($('crAScore'), b1.score, 700);
    animateNumber($('crBScore'), b2.score, 700);
    const crA = $('crA'), crB = $('crB');
    crA.classList.remove('is-winner'); crB.classList.remove('is-winner');
    if (b1.score === b2.score) {
      $('winnerEmoji').textContent = '🤝';
      $('coopEndTitle').textContent = '비겼어요! 둘 다 최고!';
    } else {
      const winner = b1.score > b2.score ? pA : pB;
      (b1.score > b2.score ? crA : crB).classList.add('is-winner');
      $('winnerEmoji').textContent = '🏆';
      $('coopEndTitle').textContent = winner.name + ' 승리!';
      try { celebrate(); } catch (e) {}
    }
    showAchievesInto($('coopAchieves'), unlocked);
    endCoop.classList.add('is-open');
    const award = (() => { try { return awardPassportStamp(); } catch (e) { return null; } })();
    if (award) { try { dropStamp(award); } catch (e) {} }
  }

  function showAchievesInto(el, list) {
    if (!el) return;
    if (!list || !list.length) { el.innerHTML = ''; el.classList.add('is-hidden'); return; }
    el.classList.remove('is-hidden');
    el.innerHTML =
      '<div class="na-title">새 칭찬 도장! 🎉</div>' +
      list.map((a) =>
        '<div class="na-item"><span class="na-icon">' + a.icon + '</span><span class="na-name">' + a.title + '</span></div>'
      ).join('');
  }

  function animateNumber(el, target, durMs) {
    if (REDUCED || target <= 0) { el.textContent = target; return; }
    const t0 = performance.now();
    const step = (now) => {
      const p = clamp((now - t0) / durMs, 0, 1);
      el.textContent = Math.round(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1 && state === 'end') requestAnimationFrame(step);
      else el.textContent = target;
    };
    requestAnimationFrame(step);
  }

  // ---------- 카운트다운 ----------
  function updateCountdown(dt) {
    countT -= dt;
    if (countT <= 0) {
      state = 'playing';
      countdownEl.classList.add('is-hidden');
      return;
    }
    const label = countT > 1.4 ? '3' : countT > 0.8 ? '2' : countT > 0.35 ? '1' : '쾅!';
    if (label !== lastCount) {
      lastCount = label;
      countNumEl.textContent = label;
      countNumEl.classList.toggle('count-num--go', label === '쾅!');
      if (!REDUCED) {
        countNumEl.style.animation = 'none';
        void countNumEl.offsetWidth;
        countNumEl.style.animation = '';
      }
      try { sfx.pop(); } catch (e) {}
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
      if (state === 'playing') {
        elapsed += dt;
        for (const b of boards) stepBoard(b);
        updateTimeUi();
        if (elapsed >= ROUND_SEC) finishRound();
      } else if (state === 'countdown') {
        updateCountdown(dt);
      }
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
    if (isCoop) {
      document.body.classList.add('is-coop'); // 버튼 배치 등 대결 전용 레이아웃
      const [pA, pB] = coopProfiles;
      boards = [
        makeBoard($('boardP1'), { root: $('p1Chip'), scoreEl: $('p1Score'), comboEl: $('p1Combo') }),
        makeBoard($('boardP2'), { root: $('p2Chip'), scoreEl: $('p2Score'), comboEl: $('p2Combo') }),
      ];
      $('p1Avatar').textContent = pA.avatar; $('p1Name').textContent = pA.name;
      $('p2Avatar').textContent = pB.avatar; $('p2Name').textContent = pB.name;
      $('coopBadge').classList.remove('is-hidden');
      $('coopBadgeA').textContent = pA.avatar + ' ' + pA.name;
      $('coopBadgeB').textContent = pB.avatar + ' ' + pB.name;
      $('startBestWrap').classList.add('is-hidden'); // 대결에선 개인 최고점 대신 승부!
    } else {
      boards = [makeBoard($('boardSolo'), null)];
      $('howCoop').querySelector('.how-text').textContent = '60초 동안 최대한 많이 잡아요!';
    }
    $('startBest').textContent = best;
    $('bestScore') && ($('bestScore').textContent = best);
    refreshMuteIcon();
    btnStart.addEventListener('click', startRound);
    btnRetry.addEventListener('click', startRound);
    btnRetryCoop.addEventListener('click', startRound);
    btnResume.addEventListener('click', resumeGame);
    btnRestart.addEventListener('click', startRound);
    btnPause.addEventListener('click', () => { if (state === 'paused') resumeGame(); else pauseGame(); });
    btnMute.addEventListener('click', () => { try { sfx.toggleMute(); } catch (e) {} refreshMuteIcon(); });
    // 플레이 중 🏠 오탭 → 판이 날아가지 않게 일시정지 화면으로 한 단계
    const homeBtn = document.querySelector('.fmk-home-btn');
    if (homeBtn) homeBtn.addEventListener('click', (e) => {
      if (state === 'playing' || state === 'countdown') { e.preventDefault(); pauseGame(); }
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
        if (state === 'playing' || state === 'countdown') { e.preventDefault(); pauseGame(); }
        else if (state === 'paused') { e.preventDefault(); resumeGame(); }
      } else if ((e.key === 'Enter' || e.key === ' ') && (state === 'start' || state === 'end')) {
        const t = e.target;
        if (t && (t.tagName === 'BUTTON' || t.tagName === 'A')) return; // 포커스된 컨트롤 우선
        e.preventDefault(); startRound();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (state === 'playing' || state === 'countdown') pauseGame();
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      } else if (!rafId) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(loop);
      }
    });
    lastTime = performance.now();
    rafId = requestAnimationFrame(loop);
  }

  init();
})();
