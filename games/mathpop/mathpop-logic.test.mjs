/* 숫자 풍선 사냥 순수 로직 단위 테스트 (node games/mathpop/mathpop-logic.test.mjs)
   문제 범위/음수 없음/텍스트-정답 일치/보기 무결성/별점·점수 매핑 검증. */
import assert from 'node:assert/strict'
import {
  LEVELS, PROBLEMS_PER_ROUND, CHOICES_PER_PROBLEM,
  makeProblem, makeChoices, starsFor, scoreFor,
} from './mathpop-logic.js'

let passed = 0
const ok = (l) => { passed++; console.log('  ✓', l) }

// 단계 카탈로그
assert.deepEqual(LEVELS.map((l) => l.id), [1, 2, 3, 4, 5])
assert.ok(LEVELS.every((l) => l.icon && l.label && l.kind), '단계 메타 완전성')
assert.equal(PROBLEMS_PER_ROUND, 10)
assert.equal(CHOICES_PER_PROBLEM, 4)
ok('단계 5개 + 라운드/보기 상수')

// 텍스트('3 + 4' / '12 − 5' / '2 + 6 − 3')를 직접 계산해 answer 와 대조
function evalText(text) {
  const tokens = text.replace(/−/g, '-').split(' ')
  let v = Number(tokens[0])
  for (let i = 1; i < tokens.length; i += 2) {
    const n = Number(tokens[i + 1])
    v = tokens[i] === '+' ? v + n : v - n
  }
  return v
}

// 모든 단계 × 500회: 정답 0 이상 · 텍스트-정답 일치 · 단계별 범위 준수
for (const lv of LEVELS) {
  for (let t = 0; t < 500; t++) {
    const p = makeProblem(lv.id)
    assert.ok(Number.isInteger(p.answer) && p.answer >= 0, `${lv.label}: 정답 0 이상 정수`)
    assert.equal(evalText(p.text), p.answer, `${lv.label}: 텍스트-정답 일치 (${p.text})`)
    const nums = p.text.replace(/−/g, '-').match(/\d+/g).map(Number)
    if (lv.kind === 'addSmall') { assert.ok(p.answer <= 9); assert.ok(nums.every((n) => n >= 1 && n <= 8)) }
    if (lv.kind === 'addCarry') { assert.ok(p.answer >= 11 && p.answer <= 18, `받아올림 합 11~18 (${p.text})`) }
    if (lv.kind === 'sub') { assert.ok(nums[0] <= 10 && p.answer >= 0 && p.answer < nums[0]) }
    if (lv.kind === 'mix') { assert.ok(p.answer <= 20 && nums[0] <= 20) }
    if (lv.kind === 'triple') { assert.equal(nums.length, 3); assert.ok(nums[0] + nums[1] <= 20) }
  }
}
ok('문제 생성: 5단계 × 500회 범위/일치성 통과')

// 보기: 정답 포함 · 중복 없음 · 전부 0 이상 · 개수 정확
for (let t = 0; t < 800; t++) {
  const answer = Math.floor(Math.random() * 19)
  const c = makeChoices(answer)
  assert.equal(c.length, CHOICES_PER_PROBLEM)
  assert.ok(c.includes(answer), '정답 포함')
  assert.equal(new Set(c).size, c.length, '중복 없음')
  assert.ok(c.every((v) => Number.isInteger(v) && v >= 0), '0 이상 정수')
}
// answer=0 처럼 한쪽 방향 후보가 막혀도 무한루프 없이 채워진다
assert.equal(makeChoices(0).length, CHOICES_PER_PROBLEM)
ok('보기 생성: 정답 포함/중복 없음/0 이상(800회 + answer=0 경계)')

// 별점/점수 매핑
assert.equal(starsFor(0), 3); assert.equal(starsFor(1), 2); assert.equal(starsFor(2), 2); assert.equal(starsFor(3), 1)
assert.equal(scoreFor(1), 100)   // 첫 정답
assert.equal(scoreFor(2), 120)   // 2연속
assert.equal(scoreFor(7), 200)   // 보너스 상한(+100)
assert.equal(scoreFor(0), 100)   // 방어적: 스트릭 0 도 기본 점수
ok('별점(0/≤2/그 외)·점수(기본 100 + 콤보 ≤ +100) 매핑')

console.log(`\n✅ mathpop-logic 테스트 ${passed}개 통과`)
