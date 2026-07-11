/* ===================================================================
   반짝반짝 순서 기억 — 순수 로직 (수열 생성 · 속도 곡선 · 점수)
   -------------------------------------------------------------------
   · DOM 의존이 없어 Node 로 단위 테스트 가능(simon-logic.test.mjs)
   · 클래식 사이먼 규칙: 수열은 매 레벨 '앞부분 유지 + 한 개 추가'
     → 아이가 외운 부분이 헛수고가 되지 않는다(기억 훈련의 핵심)
   · 아이 배려: 같은 패드가 3번 연속 나오지 않게(헷갈림 방지),
     재생 속도는 서서히 빨라지되 하한 보장
   =================================================================== */

export const PADS = [
  { id: 0, emoji: '🐤', name: '병아리', freq: 523.25, c1: '#fff3b0', c2: '#ffd93b' }, // 도(C5)
  { id: 1, emoji: '🐸', name: '개구리', freq: 659.25, c1: '#c8f3c0', c2: '#5fcf9f' }, // 미(E5)
  { id: 2, emoji: '🐙', name: '문어',   freq: 783.99, c1: '#ffd0e0', c2: '#ff8fb1' }, // 솔(G5)
  { id: 3, emoji: '🐳', name: '고래',   freq: 1046.5, c1: '#c9e6ff', c2: '#7aa8ff' }, // 도(C6)
];

export const START_LEN = 2;   // 첫 레벨의 수열 길이(1개는 시시하니까 2부터)
export const MAX_HEARTS = 3;  // 틀려도 3번까지 다시 도전

/** 수열에 패드 1개를 추가(앞부분 유지). 같은 패드 3연속 금지. */
export function extendSequence(seq, rng = Math.random) {
  const last = seq[seq.length - 1];
  const last2 = seq[seq.length - 2];
  let candidates = PADS.map((p) => p.id);
  if (last != null && last === last2) candidates = candidates.filter((id) => id !== last);
  return [...seq, candidates[Math.floor(rng() * candidates.length)]];
}

/** 레벨 1의 시작 수열(길이 START_LEN) */
export function makeSequence(rng = Math.random) {
  let seq = [];
  for (let i = 0; i < START_LEN; i++) seq = extendSequence(seq, rng);
  return seq;
}

/** 레벨(=수열 길이 기준 단계)에 따른 재생 템포. 빨라지되 아이가 따라갈 하한 보장 */
export function playbackSpeed(level) {
  const on = Math.max(0.32, 0.6 - (level - 1) * 0.03);   // 패드가 켜져 있는 시간(초)
  const gap = Math.max(0.14, 0.24 - (level - 1) * 0.012); // 패드 사이 쉼(초)
  return { on, gap };
}

/** 레벨 클리어 점수: 길이가 길수록 가치가 커진다 */
export function scoreFor(level) { return level * 20; }

/** 끝 화면 별점: 도달한 레벨 기준(수열 길이 = START_LEN + level - 1) */
export function starsFor(level) {
  if (level >= 8) return 3;   // 9개 수열까지 외웠다면 대단해요
  if (level >= 5) return 2;
  return 1;
}
