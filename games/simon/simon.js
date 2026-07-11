/* ===================================================================
   반짝반짝 순서 기억 (Simon) — 기억력 놀이
   -------------------------------------------------------------------
   · 동물 패드 4개가 반짝이는 순서를 보고 똑같이 따라 누른다
   · 성공할 때마다 수열이 1개씩 길어짐(앞부분 유지 — 클래식 사이먼)
   · 하트 3개: 틀리면 정답 패드를 살짝 보여주고 같은 수열을 다시 재생
   · 패드마다 고유 음(도·미·솔·도) — 소리로도 순서를 기억하게 돕는다
   · 수열/속도/점수는 ./simon-logic.js (순수·테스트 가능)
   · 기록: recordPlay('simon', { score, level: 성공한 단계 수 })
   =================================================================== */
import { recordPlay, getGameStats, awardPassportStamp } from '../../shared/fmk-store.js'
import { celebrate } from '../../shared/fmk-confetti.js'
import { dropStamp } from '../../shared/fmk-stamp.js'
import { installCrashGuard, registerServiceWorker } from '../../shared/fmk-guard.js'
import { installGameGuard } from '../../shared/fmk-screentime.js'
import * as sfx from '../../shared/fmk-sound.js'
import { PADS, START_LEN, MAX_HEARTS, makeSequence, extendSequence, playbackSpeed, scoreFor, starsFor } from './simon-logic.js'

installCrashGuard({ homeHref: '../../index.html' }) // 하얀 화면 방지 → 런처 복구
registerServiceWorker('../../sw.js')                // 오프라인 캐싱(운영 빌드)
sfx.armBGM('calm')                                  // 집중하는 게임 → 잔잔한 BGM
installGameGuard({ homeHref: '../../index.html' })  // 스크린 타임: 초과 시 잠금

;(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  function vibrate(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} }

  // ---------- DOM ----------
  const hud = $('hud');
  const levelLabel = $('levelLabel');
  const heartsEl = $('hearts');
  const heartsPill = heartsEl.closest('.hud-pill');
  const scoreEl = $('score');
  const scorePill = scoreEl.closest('.hud-pill');
  const phaseBanner = $('phaseBanner');
  const stage = $('stage');
  const padGrid = $('padGrid');
  const progressDots = $('progressDots');
  const startScreen = $('startScreen');
  const endScreen = $('endScreen');
  const btnStart = $('btnStart'), btnRetry = $('btnRetry'), btnMute = $('btnMute');

  // ---------- 상태 ----------
  let state = 'start';   // 'start' | 'watch' | 'input' | 'between' | 'end'
  let sequence = [];
  let level = 1;         // 지금 도전 중인 단계(1부터)
  let inputPos = 0;
  let hearts = MAX_HEARTS;
  let score = 0;
  let playGen = 0;       // 재생 세대 토큰(재시작/탭 전환 시 이전 재생 중단)
  let padEls = [];
  let bestScore = 0, bestLevel = 0;
  try {
    const g = getGameStats('simon');
    bestScore = g.bestScore || 0;
    bestLevel = (g.meta && g.meta.bestLevel) || 0;
  } catch (e) {}

  // ---------- HUD ----------
  let lastScoreShown = -1;
  function updateHud() {
    levelLabel.textContent = 'Lv.' + level;
    heartsEl.textContent = '❤️'.repeat(hearts) + '🤍'.repeat(Math.max(0, MAX_HEARTS - hearts));
    if (score !== lastScoreShown) {
      scoreEl.textContent = score;
      if (lastScoreShown >= 0 && score > lastScoreShown && !REDUCED) {
        scorePill.classList.remove('pop'); void scorePill.offsetWidth; scorePill.classList.add('pop');
      }
      lastScoreShown = score;
    }
  }

  function setBanner(text, isTurn) {
    phaseBanner.textContent = text;
    phaseBanner.classList.toggle('turn', !!isTurn);
  }

  function renderDots() {
    progressDots.innerHTML = sequence
      .map((_, i) => '<span class="pdot' + (i < inputPos ? ' done' : '') + '"></span>')
      .join('');
  }

  // ---------- 패드 ----------
  function buildPads() {
    padGrid.innerHTML = '';
    padEls = PADS.map((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pad';
      btn.style.setProperty('--c1', p.c1);
      btn.style.setProperty('--c2', p.c2);
      btn.setAttribute('aria-label', p.name + ' 패드');
      btn.innerHTML = '<span class="pad-emoji" aria-hidden="true">' + p.emoji + '</span>';
      btn.addEventListener('pointerdown', (e) => { e.preventDefault(); onPad(p.id); });
      btn.addEventListener('click', (e) => { if (e.detail === 0) onPad(p.id); }); // 키보드/스위치 접근
      padGrid.appendChild(btn);
      return btn;
    });
  }
  // disabled 속성 대신 soft-off — '잘 봐요' 중에도 탭에 작은 반응을 줄 수 있게
  function disablePads(v) { for (const el of padEls) { el.dataset.off = v ? '1' : ''; el.setAttribute('aria-disabled', v ? 'true' : 'false'); } }

  function lightPad(id, secs) {
    const el = padEls[id];
    if (el._offT) clearTimeout(el._offT); // 같은 패드 연속 반짝임이 중간에 꺼지지 않게
    el.classList.remove('is-lit');
    void el.offsetWidth;
    el.classList.add('is-lit');
    try { sfx.note(PADS[id].freq, secs + 0.1); } catch (e) {}
    el._offT = setTimeout(() => { el.classList.remove('is-lit'); el._offT = 0; }, secs * 1000);
  }

  // ---------- 진행 ----------
  async function watchPhase() {
    if (document.hidden) { state = 'between'; return; } // 가려진 동안엔 재생하지 않고, 돌아오면 다시
    state = 'watch';
    inputPos = 0;
    disablePads(true);
    setBanner('잘 봐요! 👀', false);
    updateHud();
    renderDots();
    const gen = ++playGen;
    await delay(750);
    if (gen !== playGen) return;
    const sp = playbackSpeed(level);
    for (const id of sequence) {
      lightPad(id, sp.on);
      await delay((sp.on + sp.gap) * 1000);
      if (gen !== playGen) return;
    }
    state = 'input';
    disablePads(false);
    setBanner('따라 해봐요! 👆', true);
  }

  function onPad(id) {
    if (state !== 'input') {
      // '잘 봐요' 중 성급한 탭 → 아주 작은 '톡'(무반응으로 고장 오해 방지)
      if (state === 'watch' || state === 'between') { try { sfx.note(180, 0.05, 0.035); } catch (e) {} }
      return;
    }
    if (id === sequence[inputPos]) {
      lightPad(id, 0.28);
      inputPos += 1;
      renderDots();
      vibrate(12);
      if (inputPos >= sequence.length) levelCleared();
    } else {
      wrongInput(id);
    }
  }

  function levelCleared() {
    state = 'between';
    playGen++;
    disablePads(true);
    score += scoreFor(level);
    setBanner('딩동댕! 참 잘했어요 ✨', false);
    try { sfx.correct(); } catch (e) {}
    vibrate(25);
    level += 1;
    sequence = extendSequence(sequence);
    updateHud();
    setTimeout(() => { if (state === 'between') watchPhase(); }, 1000);
  }

  function wrongInput(id) {
    state = 'between';
    playGen++;
    disablePads(true);
    hearts -= 1;
    updateHud();
    heartsPill.classList.remove('lost'); void heartsPill.offsetWidth; heartsPill.classList.add('lost');
    const el = padEls[id];
    el.classList.remove('is-wrong'); void el.offsetWidth; el.classList.add('is-wrong');
    try { sfx.wrong(); } catch (e) {}
    vibrate(60);
    if (hearts <= 0) { setTimeout(endGame, 700); return; }
    // 정답 패드를 살짝 보여주고(도와주기) 같은 수열을 다시 재생
    setBanner('괜찮아요! 다시 잘 봐요 👀', false);
    setTimeout(() => { if (state === 'between') lightPad(sequence[inputPos], 0.4); }, 450);
    setTimeout(() => { if (state === 'between') watchPhase(); }, 1400);
  }

  function endGame() {
    state = 'end';
    playGen++;
    const cleared = level - 1;               // 성공적으로 따라 한 단계 수
    const maxLen = cleared > 0 ? START_LEN + cleared - 1 : 0; // 외운 최장 길이
    const stars = starsFor(cleared);
    const prevBestScore = bestScore;
    let res = null;
    try {
      res = recordPlay('simon', { score, level: cleared });
      const g = getGameStats('simon');
      bestScore = g.bestScore || Math.max(bestScore, score);
      bestLevel = (g.meta && g.meta.bestLevel) || Math.max(bestLevel, cleared);
    } catch (e) {
      bestScore = Math.max(bestScore, score);
      bestLevel = Math.max(bestLevel, cleared);
    }

    hud.classList.add('is-hidden'); hud.setAttribute('aria-hidden', 'true');
    phaseBanner.classList.add('is-hidden');
    stage.classList.add('is-hidden');

    $('endEmoji').textContent = stars >= 3 ? '🏆' : stars >= 2 ? '🌟' : '💪';
    $('newRecord').classList.toggle('is-hidden', !(score > 0 && score > prevBestScore));
    $('bestScore').textContent = bestScore;
    $('startBest').textContent = bestScore;
    $('startBestLevel').textContent = 'Lv.' + bestLevel;
    $('statLevel').textContent = 'Lv.' + cleared;
    $('statLen').textContent = maxLen;
    showNewAchievements(res && res.newlyUnlocked);

    const starEls = $('clearStars').querySelectorAll('.cstar');
    starEls.forEach((el) => el.classList.remove('on'));
    for (let i = 0; i < stars; i++) {
      setTimeout(() => { starEls[i].classList.add('on'); try { sfx.pop(); } catch (e) {} }, 350 + i * 320);
    }
    endScreen.classList.add('is-open');
    animateNumber($('finalScore'), score, 700);
    try { score > prevBestScore && score > 0 ? sfx.fanfare() : sfx.win(); } catch (e) {}
    if (stars >= 2) {
      try { celebrate(); } catch (e) {}
      const award = (() => { try { return awardPassportStamp(); } catch (e) { return null; } })();
      if (award) { try { dropStamp(award); } catch (e) {} }
    }
  }

  function startGame() {
    sequence = makeSequence();
    level = 1;
    hearts = MAX_HEARTS;
    score = 0;
    inputPos = 0;
    lastScoreShown = -1;
    startScreen.classList.remove('is-open');
    endScreen.classList.remove('is-open');
    hud.classList.remove('is-hidden'); hud.setAttribute('aria-hidden', 'false');
    phaseBanner.classList.remove('is-hidden');
    stage.classList.remove('is-hidden');
    updateHud();
    watchPhase();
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

  function showNewAchievements(list) {
    const el = $('newAchieves');
    if (!el) return;
    if (!list || !list.length) { el.innerHTML = ''; el.classList.add('is-hidden'); return; }
    el.classList.remove('is-hidden');
    el.innerHTML =
      '<div class="na-title">새 칭찬 도장! 🎉</div>' +
      list.map((a) =>
        '<div class="na-item"><span class="na-icon">' + a.icon + '</span><span class="na-name">' + a.title + '</span></div>'
      ).join('');
  }

  // ---------- 소리 토글 ----------
  function refreshMuteIcon() {
    const m = (() => { try { return sfx.isMuted(); } catch (e) { return false; } })();
    btnMute.textContent = m ? '🔇' : '🔊';
    btnMute.setAttribute('aria-label', m ? '소리 켜기' : '소리 끄기');
  }

  // ---------- 초기화 ----------
  function init() {
    buildPads();
    $('startBest').textContent = bestScore;
    $('startBestLevel').textContent = 'Lv.' + bestLevel;
    $('bestScore').textContent = bestScore;
    refreshMuteIcon();
    btnStart.addEventListener('click', startGame);
    btnRetry.addEventListener('click', startGame);
    btnMute.addEventListener('click', () => { try { sfx.toggleMute(); } catch (e) {} refreshMuteIcon(); });
    window.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && (state === 'start' || state === 'end')) {
        const t = e.target;
        if (t && (t.tagName === 'BUTTON' || t.tagName === 'A')) return; // 포커스된 컨트롤 우선(홈/소리)
        e.preventDefault(); startGame();
      }
    });
    // 탭이 가려지면 진행 중이던 재생을 중단하고, 돌아오면 같은 수열을 처음부터 다시 보여준다
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        playGen++;
        for (const el of padEls) el.classList.remove('is-lit');
        if (state === 'watch' || state === 'input' || state === 'between') state = 'between';
      } else if (state === 'between') {
        watchPhase();
      }
    });
  }

  init();
})();
