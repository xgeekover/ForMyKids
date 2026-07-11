/* ===================================================================
   개구리 길 건너기 — 순수 로직 (레벨/차선 생성 · 공정성 규칙)
   -------------------------------------------------------------------
   · DOM/Canvas 의존이 없어 Node 로 단위 테스트 가능(frog-logic.test.mjs)
   · 차선(lane)은 아래(출발) → 위(도착) 순서의 배열.
     grass: 안전 / road: 자동차(피하기) / river: 통나무(올라타기)
   · 공정성(7~8세 배려):
     - 맨 아래·맨 위는 항상 잔디, 위험 차선은 2~3줄마다 잔디로 끊어줌
     - 강(river)은 3레벨부터, 인접 위험 차선은 서로 반대 방향
     - 차 사이 간격·통나무 길이 하한 보장, 속도 상한 캡
   =================================================================== */

export const COLS = 9;                 // 가로 칸 수(홀수 → 가운데 출발)
export const MAX_HAZARD_RUN = 3;       // 잔디 없이 연속되는 위험 차선 최대 수
export const RIVER_FROM_LEVEL = 3;     // 강이 처음 등장하는 레벨
export const SPEED_CAP = { road: 2.6, river: 1.8 };  // 칸/초 상한

export const CAR_EMOJIS = ['🚗', '🚕', '🚙', '🚓', '🛻'];
export const BUS_EMOJIS = ['🚌', '🚒'];              // 2칸짜리 큰 차

function ri(rng, a, b) { return a + Math.floor(rng() * (b - a + 1)); }
function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }

/** 레벨 n 의 차선 수(아래·위 잔디 포함). 7 → 12 로 완만하게 증가 */
export function laneCountFor(n) { return Math.min(7 + Math.max(0, n - 1), 12); }

/**
 * 레벨 n 의 차선 구성을 만든다.
 * @returns {{ level:number, cols:number, lanes:Array<{
 *   type:'grass'|'road'|'river', dir?:1|-1, speed?:number,
 *   len?:number, gap?:number, emoji?:string, count?:number }> }}
 * lanes[0] = 맨 아래(출발 잔디), lanes[last] = 맨 위(도착 잔디)
 */
export function makeLevel(n, rng = Math.random) {
  const total = laneCountFor(n);
  const middle = total - 2;

  // 1) 가운데를 [위험 2~3줄 + 잔디 1줄] 골격으로 먼저 나눈다(placeholder)
  const mid = [];
  while (mid.length < middle) {
    const remain = middle - mid.length;
    if (remain === 1) { mid.push('grass'); break; }
    const run = Math.min(ri(rng, 2, MAX_HAZARD_RUN), remain - 1); // 뒤에 잔디 1줄 자리 남기기
    for (let k = 0; k < run; k++) mid.push('hazard');
    if (mid.length < middle) mid.push('grass');
  }

  // 2) 연속 위험 구간(블록)을 찾아, 레벨 3+ 면 '마지막 2줄 이상 블록'을 강으로 지정
  //    (마지막 블록 = 위쪽 차선 → 강이 항상 후반부에 나와 난이도 흐름이 자연스럽다)
  const blocks = []; // { start, len }
  for (let i = 0; i < mid.length; i++) {
    if (mid[i] !== 'hazard') continue;
    const start = i;
    while (i < mid.length && mid[i] === 'hazard') i++;
    blocks.push({ start, len: i - start });
  }
  let riverBlock = -1;
  if (n >= RIVER_FROM_LEVEL) {
    for (let b = blocks.length - 1; b >= 0; b--) {
      if (blocks[b].len >= 2) { riverBlock = b; break; }
    }
  }

  // 3) 골격을 실제 차선으로 방출(블록 안에서 방향 교대)
  const lanes = [{ type: 'grass' }]; // 출발 잔디
  blocks.forEach((blk, b) => { blk._isRiver = b === riverBlock; });
  let blockIdx = -1;
  let dir = 1;
  for (let i = 0; i < mid.length; i++) {
    if (mid[i] === 'grass') { lanes.push({ type: 'grass' }); continue; }
    const blk = blocks.find((x) => i >= x.start && i < x.start + x.len);
    if (blocks.indexOf(blk) !== blockIdx) { blockIdx = blocks.indexOf(blk); dir = rng() < 0.5 ? 1 : -1; }
    if (blk._isRiver) {
      const speed = Math.min(0.62 + n * 0.07 + rng() * 0.18, SPEED_CAP.river);
      const len = n >= 7 ? 2 : 3;                       // 통나무 길이(칸) — 고레벨에서 짧아짐
      const gap = Math.max(1.5, 2.4 - n * 0.08);        // 통나무 사이 간격(칸)
      lanes.push({ type: 'river', dir, speed, len, gap, emoji: '🪵' });
    } else {
      const speed = Math.min(0.8 + n * 0.11 + rng() * 0.24, SPEED_CAP.road);
      const isBus = rng() < Math.min(0.16 + n * 0.02, 0.3);
      const len = isBus ? 2 : 1;
      const gap = Math.max(2.1, 3.4 - n * 0.12);        // 차 사이 간격(칸)
      lanes.push({ type: 'road', dir, speed, len, gap, emoji: pick(rng, isBus ? BUS_EMOJIS : CAR_EMOJIS) });
    }
    dir = -dir; // 인접 위험 차선은 반대 방향(공정성)
  }

  lanes.push({ type: 'grass' }); // 도착 잔디
  // 각 위험 차선의 이동체 수: 보드 폭 + 여유를 (len+gap) 로 나눠 결정
  for (const l of lanes) {
    if (l.type === 'grass') continue;
    l.count = Math.max(2, Math.ceil((COLS + 4) / (l.len + l.gap)));
  }
  return { level: n, cols: COLS, lanes };
}

/**
 * 파리(보너스 🪰) 배치: 잔디 차선(출발·도착 제외) 위 임의 칸에 1~2마리
 * @returns {Array<{ lane:number, col:number }>}
 */
export function placeFlies(levelDef, rng = Math.random) {
  const spots = [];
  for (let i = 1; i < levelDef.lanes.length - 1; i++) {
    if (levelDef.lanes[i].type === 'grass') spots.push(i);
  }
  const flies = [];
  const want = Math.min(spots.length, ri(rng, 1, 2));
  for (let k = 0; k < want; k++) {
    const lane = spots.splice(Math.floor(rng() * spots.length), 1)[0];
    flies.push({ lane, col: ri(rng, 1, levelDef.cols - 2) });
  }
  return flies;
}

/** 도착 보너스 점수 */
export function goalBonus(n) { return 100 + (n - 1) * 20; }
