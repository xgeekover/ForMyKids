/* ===================================================================
   숫자 풍선 사냥 — 순수 로직 (문제 생성 · 보기 생성 · 별점/점수)
   -------------------------------------------------------------------
   · DOM/Canvas 의존이 없어 Node 로 단위 테스트 가능(mathpop-logic.test.mjs)
   · 7~8세(초1~2) 수학 교육과정에 맞춘 5단계:
     1) 9까지 더하기(받아올림 없음)   2) 큰 더하기(받아올림, 합 18까지)
     3) 한 자리 빼기(음수 없음)       4) 더하기·빼기 섞어(20까지)
     5) 세 수 계산(a + b − c)
   =================================================================== */

export const PROBLEMS_PER_ROUND = 10; // 한 판 = 문제 10개
export const CHOICES_PER_PROBLEM = 4; // 풍선 4개(정답 1 + 오답 3)

export const LEVELS = [
  { id: 1, icon: '🐣', label: '9까지 더하기',   desc: '작은 수 더하기',        kind: 'addSmall' },
  { id: 2, icon: '🐥', label: '큰 더하기',      desc: '받아올림 도전!',        kind: 'addCarry' },
  { id: 3, icon: '🦊', label: '빼기 놀이',      desc: '한 자리 빼기',          kind: 'sub' },
  { id: 4, icon: '👑', label: '섞어 계산',      desc: '20까지 더하고 빼기',    kind: 'mix' },
  { id: 5, icon: '🌟', label: '세 수 계산',     desc: '더하고 빼고 한 번에!',  kind: 'triple' },
];

// rng: 0 ≤ r < 1 (테스트에서 고정 주입 가능)
function ri(rng, a, b) { return a + Math.floor(rng() * (b - a + 1)); } // a..b 정수

/**
 * 단계별 문제 생성.
 * @returns {{ text: string, answer: number }}  text 예: '3 + 4', '12 − 5', '2 + 6 − 3'
 */
export function makeProblem(levelId, rng = Math.random) {
  const kind = (LEVELS.find((l) => l.id === levelId) || LEVELS[0]).kind;
  if (kind === 'addSmall') {
    // 합이 9 이하(받아올림 없음), 두 수 모두 1 이상
    const a = ri(rng, 1, 8);
    const b = ri(rng, 1, 9 - a);
    return { text: a + ' + ' + b, answer: a + b };
  }
  if (kind === 'addCarry') {
    // 한 자리 + 한 자리, 합 11~18(받아올림 연습)
    const a = ri(rng, 2, 9);
    const b = ri(rng, Math.max(2, 11 - a), 9);
    return { text: a + ' + ' + b, answer: a + b };
  }
  if (kind === 'sub') {
    // 한 자리(또는 10)에서 빼기, 결과 0 이상
    const a = ri(rng, 2, 10);
    const b = ri(rng, 1, a - 1);
    return { text: a + ' − ' + b, answer: a - b };
  }
  if (kind === 'mix') {
    // 20까지 더하기 또는 받아내림 있는 빼기
    if (rng() < 0.5) {
      const a = ri(rng, 3, 15);
      const b = ri(rng, 2, 20 - a);
      return { text: a + ' + ' + b, answer: a + b };
    }
    const a = ri(rng, 11, 20);
    const b = ri(rng, 2, 9);
    return { text: a + ' − ' + b, answer: a - b };
  }
  // triple: a + b − c (중간합 20 이하, 결과 0 이상)
  const a = ri(rng, 2, 9);
  const b = ri(rng, 1, Math.min(9, 20 - a));
  const c = ri(rng, 1, a + b);
  return { text: a + ' + ' + b + ' − ' + c, answer: a + b - c };
}

/**
 * 정답 주변의 그럴듯한 오답으로 보기(풍선 숫자) 목록을 만든다.
 * 모두 0 이상·서로 다름·정답 포함, 순서는 섞여서 반환.
 */
export function makeChoices(answer, count = CHOICES_PER_PROBLEM, rng = Math.random) {
  const set = new Set([answer]);
  let span = 1;
  while (set.size < count) {
    // 정답 ±1..±(3+α) 근처에서 고른다 → 어림짐작으로는 못 맞히게, 그래도 헷갈리게
    const delta = (rng() < 0.5 ? -1 : 1) * ri(rng, 1, 3 + span);
    const v = answer + delta;
    if (v >= 0) set.add(v);
    span++; // 후보가 계속 겹치면 범위를 넓혀 무한루프 방지
  }
  const arr = [...set];
  for (let i = arr.length - 1; i > 0; i--) { // Fisher–Yates
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** 한 판 별점: 실수 0번 = ⭐⭐⭐, 2번 이하 = ⭐⭐, 그 외 = ⭐ */
export function starsFor(mistakes) {
  if (mistakes <= 0) return 3;
  if (mistakes <= 2) return 2;
  return 1;
}

/** 문제 1개 점수: 기본 100 + 연속 정답(콤보) 보너스(최대 +100) */
export function scoreFor(streak) {
  return 100 + Math.min(Math.max(streak - 1, 0), 5) * 20;
}
