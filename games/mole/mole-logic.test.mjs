/* 두더지 잡기 순수 로직 단위 테스트 (node games/mole/mole-logic.test.mjs)
   시드 결정성(같이 하기 공정성) · 구멍 겹침 없음 · 난이도 곡선 · 점수/별점 검증. */
import assert from 'node:assert/strict'
import {
  HOLES, ROUND_SEC, MOLE_TYPES,
  makeRng, difficulty, planRound, scoreFor, starsFor,
} from './mole-logic.js'

let passed = 0
const ok = (l) => { passed++; console.log('  ✓', l) }

// 시드 RNG: 같은 시드 = 같은 수열(같이 하기 두 보드 공정성의 근거), 0 ≤ r < 1
{
  const a = makeRng(12345), b = makeRng(12345), c = makeRng(54321)
  const sa = [...Array(50)].map(() => a()), sb = [...Array(50)].map(() => b()), sc = [...Array(50)].map(() => c())
  assert.deepEqual(sa, sb, '같은 시드 → 같은 수열')
  assert.notDeepEqual(sa, sc, '다른 시드 → 다른 수열')
  assert.ok(sa.every((v) => v >= 0 && v < 1))
}
ok('시드 RNG 결정성 + 범위')

// 라운드 스케줄: 결정성 · 시간 증가 · 라운드 안 · 같은 구멍 시간 겹침 없음
{
  const e1 = planRound(777), e2 = planRound(777), e3 = planRound(778)
  assert.deepEqual(e1, e2, '같은 시드 → 같은 스케줄')
  assert.notDeepEqual(e1.slice(0, 10), e3.slice(0, 10), '다른 시드 → 다른 스케줄')
  assert.ok(e1.length >= 45, `이벤트 충분(60초에 ${e1.length}개)`)
  for (let i = 1; i < e1.length; i++) assert.ok(e1[i].t >= e1[i - 1].t, '시간 오름차순')
  for (const ev of e1) {
    assert.ok(ev.t >= 0 && ev.t + ev.uptime <= ROUND_SEC, '라운드 범위 안')
    assert.ok(ev.hole >= 0 && ev.hole < HOLES)
    assert.ok(MOLE_TYPES[ev.kind], '알려진 종류')
    assert.ok(ev.uptime > 0.5 && ev.uptime < 2, '머무는 시간 상식 범위')
  }
  // 같은 구멍 이벤트끼리 시간 겹침 없음(연출 충돌 방지)
  for (let h = 0; h < HOLES; h++) {
    const hs = e1.filter((e) => e.hole === h)
    for (let i = 1; i < hs.length; i++) {
      assert.ok(hs[i].t >= hs[i - 1].t + hs[i - 1].uptime, `구멍 ${h} 겹침 없음`)
    }
  }
  // 종류 분포: 고슴도치가 과반이면 아이가 억울하다
  const spiky = e1.filter((e) => e.kind === 'spiky').length
  assert.ok(spiky / e1.length < 0.3, '고슴도치 30% 미만')
  assert.ok(e1.some((e) => e.kind === 'golden'), '황금 두더지 등장')
}
ok('라운드 스케줄: 결정성/겹침 없음/분포(여러 시드)')

// 여러 시드로 반복 안정성
for (let s = 1; s <= 30; s++) {
  const es = planRound(s * 1000 + 7)
  assert.ok(es.length >= 40, `시드 ${s}: 이벤트 수`)
}
ok('시드 30개 반복 생성 안정성')

// 난이도 곡선: 시간이 갈수록 간격/머무는 시간 감소, 하한 보장
{
  const d0 = difficulty(0), dHalf = difficulty(ROUND_SEC / 2), dEnd = difficulty(ROUND_SEC)
  assert.ok(d0.interval > dHalf.interval && dHalf.interval > dEnd.interval)
  assert.ok(d0.uptime > dEnd.uptime)
  assert.ok(dEnd.interval >= 0.55 && dEnd.uptime >= 0.85, '끝까지 사람이 반응 가능')
  assert.deepEqual(difficulty(999), dEnd, '범위 밖은 최종 난이도로 고정')
}
ok('난이도 곡선(감소 + 하한)')

// 점수/별점
assert.equal(scoreFor('mole', 1), 10)
assert.equal(scoreFor('mole', 3), 14)     // 콤보 +2×2
assert.equal(scoreFor('mole', 99), 30)    // 콤보 보너스 상한 +20
assert.equal(scoreFor('golden', 1), 30)
assert.equal(scoreFor('spiky', 5), -20)   // 고슴도치는 콤보 보너스 없음
assert.equal(starsFor(0), 1); assert.equal(starsFor(300), 2); assert.equal(starsFor(500), 3)
ok('점수(콤보 상한)·별점 매핑')

console.log(`\n✅ mole-logic 테스트 ${passed}개 통과`)
