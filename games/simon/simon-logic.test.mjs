/* 순서 기억 순수 로직 단위 테스트 (node games/simon/simon-logic.test.mjs)
   수열 확장(앞부분 유지·3연속 금지·범위) · 속도 곡선 하한 · 점수/별점 검증. */
import assert from 'node:assert/strict'
import {
  PADS, START_LEN, MAX_HEARTS,
  makeSequence, extendSequence, playbackSpeed, scoreFor, starsFor,
} from './simon-logic.js'

let passed = 0
const ok = (l) => { passed++; console.log('  ✓', l) }

// 패드 카탈로그: 4개 · 필수 필드 · 주파수 상행(음계)
assert.equal(PADS.length, 4)
assert.ok(PADS.every((p) => p.emoji && p.name && p.freq > 0 && p.c1 && p.c2))
for (let i = 1; i < PADS.length; i++) assert.ok(PADS[i].freq > PADS[i - 1].freq, '주파수 상행')
assert.equal(MAX_HEARTS, 3)
ok('패드 4개(이모지·이름·상행 음계) + 하트 3개')

// 수열 확장: 앞부분 유지 + 1개 추가, id 범위, 같은 패드 3연속 금지
for (let t = 0; t < 300; t++) {
  let seq = makeSequence()
  assert.equal(seq.length, START_LEN)
  for (let step = 0; step < 20; step++) {
    const prev = [...seq]
    seq = extendSequence(seq)
    assert.deepEqual(seq.slice(0, prev.length), prev, '앞부분 유지(클래식 사이먼)')
    assert.equal(seq.length, prev.length + 1)
    assert.ok(seq[seq.length - 1] >= 0 && seq[seq.length - 1] < PADS.length, 'id 범위')
  }
  for (let i = 2; i < seq.length; i++) {
    assert.ok(!(seq[i] === seq[i - 1] && seq[i] === seq[i - 2]), '같은 패드 3연속 금지')
  }
}
ok('수열: 앞부분 유지/길이+1/범위/3연속 금지(300회 × 20단계)')

// 속도 곡선: 레벨이 오르면 빨라지되 하한 보장
{
  const s1 = playbackSpeed(1), s5 = playbackSpeed(5), s99 = playbackSpeed(99)
  assert.ok(s1.on > s5.on && s5.on > s99.on)
  assert.ok(s99.on >= 0.32 && s99.gap >= 0.14, '아이가 눈으로 따라갈 하한')
}
ok('재생 속도 곡선(감소 + 하한)')

// 점수/별점
assert.equal(scoreFor(1), 20)
assert.equal(scoreFor(7), 140)
assert.equal(starsFor(1), 1); assert.equal(starsFor(5), 2); assert.equal(starsFor(8), 3)
ok('점수(레벨 × 20)·별점(5/8 레벨 경계)')

console.log(`\n✅ simon-logic 테스트 ${passed}개 통과`)
