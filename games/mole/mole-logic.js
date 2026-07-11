/* ===================================================================
   두더지 잡기 — 순수 로직 (시드 RNG · 라운드 스케줄 · 점수/별점)
   -------------------------------------------------------------------
   · DOM 의존이 없어 Node 로 단위 테스트 가능(mole-logic.test.mjs)
   · 핵심 아이디어: 한 라운드(60초)의 등장 이벤트를 '미리' 전부 생성한다.
     - 같이 하기(대결)에서 두 보드가 같은 시드 → 완전히 같은 순서로 등장 = 공정
     - 훅 잡기(whack)는 각자 보드에서 이벤트를 일찍 지울 뿐, 스케줄은 불변
   · 등장 종류: 🐹 두더지(+10) · 👑 황금 두더지(+30, 짧게) · 🦔 고슴도치(누르면 -20)
   =================================================================== */

export const HOLES = 9;          // 3×3
export const ROUND_SEC = 60;     // 한 라운드 길이(초)

export const MOLE_TYPES = {
  mole:   { emoji: '🐹', points: 10,  weight: 70, uptimeMul: 1.0 },
  golden: { emoji: '🐹', points: 30,  weight: 12, uptimeMul: 0.72 }, // 반짝임은 CSS(왕관/글로우)
  spiky:  { emoji: '🦔', points: -20, weight: 18, uptimeMul: 1.1 },  // 누르면 아야!
};

/** mulberry32 — 가볍고 결정적인 시드 RNG (같이 하기 공정성의 핵심) */
export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 경과 시간(초)에 따른 난이도: 등장 간격/머무는 시간이 서서히 짧아짐 */
export function difficulty(elapsed) {
  const p = Math.min(1, Math.max(0, elapsed / ROUND_SEC));
  return {
    interval: 1.15 - p * 0.55,   // 다음 등장까지: 1.15s → 0.6s
    uptime: 1.5 - p * 0.6,       // 머무는 시간:   1.5s → 0.9s
  };
}

function pickType(rng) {
  const entries = Object.entries(MOLE_TYPES);
  const total = entries.reduce((s, [, t]) => s + t.weight, 0);
  let r = rng() * total;
  for (const [kind, t] of entries) {
    r -= t.weight;
    if (r <= 0) return kind;
  }
  return 'mole';
}

/**
 * 한 라운드의 등장 이벤트 전체를 생성한다.
 * 같은 구멍이 시간상 겹쳐 쓰이지 않도록 스케줄 단계에서 보장.
 * @returns {Array<{ t:number, hole:number, kind:string, uptime:number }>}
 */
export function planRound(seed, duration = ROUND_SEC) {
  const rng = makeRng(seed);
  const events = [];
  const busyUntil = new Array(HOLES).fill(0); // 구멍별 점유 종료 시각
  let t = 0.9; // 첫 등장은 살짝 숨 고르고
  while (true) {
    const d = difficulty(t);
    const uptime = d.uptime * (0.9 + rng() * 0.25);
    if (t + uptime > duration - 0.1) break; // 라운드 안에 완전히 끝나는 이벤트만
    // 이 시간 창에 비어 있는 구멍 중에서 고른다
    const free = [];
    for (let h = 0; h < HOLES; h++) if (busyUntil[h] <= t) free.push(h);
    if (!free.length) { t += 0.15; continue; }
    const hole = free[Math.floor(rng() * free.length)];
    const kind = pickType(rng);
    events.push({ t: Number(t.toFixed(3)), hole, kind, uptime: Number(uptime.toFixed(3)) });
    busyUntil[hole] = t + uptime + 0.25; // 같은 구멍 연속 사용 금지(연출 겹침 방지)
    t += d.interval * (0.85 + rng() * 0.35);
  }
  return events;
}

/** 잡았을 때 점수: 기본 점수 + 콤보 보너스(두더지류만, 최대 +20) */
export function scoreFor(kind, combo) {
  const base = (MOLE_TYPES[kind] || MOLE_TYPES.mole).points;
  if (base < 0) return base; // 고슴도치는 콤보 보너스 없음
  return base + Math.min(Math.max(combo - 1, 0), 10) * 2;
}

/** 라운드 별점(혼자 하기): 점수 기준 */
export function starsFor(score) {
  if (score >= 500) return 3;
  if (score >= 300) return 2;
  return 1;
}
