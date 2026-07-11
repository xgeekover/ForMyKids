/* 개구리 길 건너기 순수 로직 단위 테스트 (node games/frog/frog-logic.test.mjs)
   차선 구성 공정성(잔디 경계·연속 상한·방향 교대·속도 캡·강 등장 시점) 검증. */
import assert from 'node:assert/strict'
import {
  COLS, MAX_HAZARD_RUN, RIVER_FROM_LEVEL, SPEED_CAP,
  laneCountFor, makeLevel, placeFlies, goalBonus,
} from './frog-logic.js'

let passed = 0
const ok = (l) => { passed++; console.log('  ✓', l) }

// 차선 수: 7 → 12 완만 증가 후 고정
assert.equal(laneCountFor(1), 7)
assert.equal(laneCountFor(6), 12)
assert.equal(laneCountFor(20), 12)
ok('차선 수 증가 곡선(7→12, 상한 고정)')

for (let n = 1; n <= 12; n++) {
  for (let t = 0; t < 40; t++) {
    const def = makeLevel(n)
    const lanes = def.lanes
    assert.equal(def.cols, COLS)
    assert.equal(lanes.length, laneCountFor(n), `레벨 ${n} 차선 수`)
    assert.equal(lanes[0].type, 'grass', '맨 아래 = 출발 잔디')
    assert.equal(lanes[lanes.length - 1].type, 'grass', '맨 위 = 도착 잔디')

    // 위험 차선 연속 상한 + 인접 위험 차선 방향 교대
    let run = 0
    for (let i = 0; i < lanes.length; i++) {
      const l = lanes[i]
      if (l.type === 'grass') { run = 0; continue }
      run += 1
      assert.ok(run <= MAX_HAZARD_RUN, `레벨 ${n}: 위험 차선 연속 ${MAX_HAZARD_RUN}줄 이하`)
      const prev = lanes[i - 1]
      if (prev && prev.type !== 'grass') assert.equal(l.dir, -prev.dir, '인접 위험 차선 반대 방향')
      // 속도/간격/길이 하한·상한
      assert.ok(l.speed > 0 && l.speed <= SPEED_CAP[l.type] + 1e-9, `${l.type} 속도 캡`)
      assert.ok(l.gap >= (l.type === 'road' ? 2.1 : 1.5) - 1e-9, `${l.type} 간격 하한`)
      assert.ok(l.len >= 1 && l.len <= 3, '이동체 길이 1~3칸')
      assert.ok(l.count >= 2, '이동체 2개 이상(빈 차선 없음)')
      if (l.type === 'river') assert.ok(n >= RIVER_FROM_LEVEL, `강은 레벨 ${RIVER_FROM_LEVEL}+ 부터`)
    }

    // 레벨 3+ 는 강이 실제로 등장한다(차선 5줄 이상 확보되므로)
    if (n >= RIVER_FROM_LEVEL) {
      assert.ok(lanes.some((l) => l.type === 'river'), `레벨 ${n}: 강 블록 존재`)
    }

    // 파리: 중간 잔디 위 1~2마리, 보드 안쪽 칸
    const flies = placeFlies(def)
    assert.ok(flies.length >= 1 && flies.length <= 2)
    for (const f of flies) {
      assert.equal(lanes[f.lane].type, 'grass')
      assert.ok(f.lane > 0 && f.lane < lanes.length - 1, '출발/도착 잔디엔 파리 없음')
      assert.ok(f.col >= 1 && f.col <= COLS - 2)
    }
  }
}
ok('레벨 1~12 × 40회: 잔디 경계/연속 상한/방향 교대/속도 캡/강 시점/파리 배치')

assert.equal(goalBonus(1), 100)
assert.equal(goalBonus(5), 180)
ok('도착 보너스(100 + 20×(레벨-1))')

console.log(`\n✅ frog-logic 테스트 ${passed}개 통과`)
