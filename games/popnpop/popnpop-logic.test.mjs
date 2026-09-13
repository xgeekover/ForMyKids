/* 풍선 터트리기 순수 로직 단위 테스트 (node games/popnpop/popnpop-logic.test.mjs)
   구구단 모드의 문제 범위/정답 일치, 그리고 "난이도는 속도로만 오른다" 는 규칙을 검증. */
import assert from 'node:assert/strict'
import { MAX_LEVEL, getBalloonContent, getLevelConfig } from './src/constants.js'

let passed = 0
const ok = (l) => { passed++; console.log('  ✓', l) }

// ─── 구구단 문제 ────────────────────────────────────────────────
// 2단~9단, 곱하는 수 1~9. 레벨과 무관하게 **처음부터 끝까지** 구구단만 나온다.
// (전에는 21레벨이 되어서야 구구단이 나왔고 그 전엔 숫자 따라치기·덧셈·뺄셈이었다)
const seen = new Set()
for (const lv of [1, 2, 5, 15, 25, 40, MAX_LEVEL]) {
  for (let t = 0; t < 2000; t++) {
    const { display, answer } = getBalloonContent('math', lv)
    const m = /^(\d+)×(\d+)$/.exec(display)
    assert.ok(m, `레벨 ${lv}: 구구단 형식이어야 한다 (${display})`)
    const a = Number(m[1]); const b = Number(m[2])
    assert.ok(a >= 2 && a <= 9, `레벨 ${lv}: 단은 2~9 (${display})`)
    assert.ok(b >= 1 && b <= 9, `레벨 ${lv}: 곱하는 수는 1~9 (${display})`)
    assert.equal(answer, String(a * b), `정답 일치 (${display})`)
    seen.add(display)
  }
}
ok('구구단: 7개 레벨 × 2000회 — 형식·범위·정답 일치')

// 72가지(2~9단 × 1~9)가 모두 나오는가. 한 단이라도 빠지면 "랜덤" 이 아니다.
assert.equal(seen.size, 72, `2~9단 × 1~9 = 72가지가 모두 나와야 한다 (나온 것: ${seen.size})`)
ok('72가지 문제가 모두 출제된다')

// ─── 난이도 = 속도 ──────────────────────────────────────────────
// 레벨이 오르면 속도도 **반드시** 오른다. 전에는 5단계를 5레벨마다 되풀이해서
// 레벨이 올라도 속도가 제자리로 돌아왔다 — 그게 이 테스트가 막는 것이다.
let prev = -Infinity
for (let lv = 1; lv <= MAX_LEVEL; lv++) {
  const { speed } = getLevelConfig('math', lv)
  assert.ok(speed > prev, `레벨 ${lv}: 속도가 이전 레벨보다 빨라야 한다 (${prev} → ${speed})`)
  prev = speed
}
ok(`속도 단조 증가: 레벨 1 → ${MAX_LEVEL}`)

// 답할 시간 = 105 / speed 초 (풍선이 화면 높이의 %/초로 0 → 105 까지 오른다).
// 시작은 세어 볼 만큼 넉넉하되 **지루하면 안 된다** — 26초로 뒀더니 풍선이 멈춰 있는
// 것처럼 보였다. 끝은 외워야 닿을 만큼 짧아야 한다.
const secondsAt = (lv) => 105 / getLevelConfig('math', lv).speed
assert.ok(secondsAt(1) >= 14, `레벨 1 은 14초 이상이어야 한다 — 세어 볼 시간 (${secondsAt(1).toFixed(1)}초)`)
// 상한을 22초로 둔다. 지금 값(20초)이 경계에 딱 붙어 있으면 소수점 하나 건드릴 때마다
// 테스트가 깨져서, 정작 막아야 할 것(26초처럼 **눈에 띄게** 느려지는 것)과 구분이 안 된다.
assert.ok(secondsAt(1) <= 22, `레벨 1 은 22초 이하여야 한다 — 더 느리면 멈춘 것처럼 보인다 (${secondsAt(1).toFixed(1)}초)`)
assert.ok(secondsAt(MAX_LEVEL) <= 8, `최고 레벨은 8초 이하여야 한다 (${secondsAt(MAX_LEVEL).toFixed(1)}초)`)
assert.ok(secondsAt(MAX_LEVEL) >= 5, '최고 레벨이라도 5초는 줘야 한다 — 입력할 시간이 필요하다')
ok(`답할 시간: ${secondsAt(1).toFixed(0)}초 → ${secondsAt(MAX_LEVEL).toFixed(0)}초`)

// 속도만 올리고 스폰 간격을 그대로 두면 풍선이 빨리 빠져나가 **화면이 비어 버린다.**
// 간격이 체공 시간에 맞춰 줄어야 늘 비슷한 수가 떠 있다.
for (let lv = 1; lv <= MAX_LEVEL; lv++) {
  const { speed, spawnMs } = getLevelConfig('math', lv)
  const onScreen = (105 / speed) * 1000 / spawnMs
  assert.ok(onScreen >= 2.5 && onScreen <= 4.5,
    `레벨 ${lv}: 화면에 2.5~4.5개가 떠 있어야 한다 (${onScreen.toFixed(1)}개)`)
}
ok('동시에 떠 있는 풍선 수가 전 레벨에서 일정하다')

// 구구단 모드를 손보면서 한글/영어를 건드리지 않았는지 — 표시 = 정답 그대로.
for (const lang of ['ko', 'en']) {
  for (const lv of [1, 10, 30, 50]) {
    const { display, answer } = getBalloonContent(lang, lv)
    assert.equal(display, answer, `${lang} 레벨 ${lv}: 표시와 정답이 같아야 한다`)
    assert.ok(display.length > 0, `${lang} 레벨 ${lv}: 빈 단어가 나오면 안 된다`)
  }
}
ok('한글·영어 모드는 그대로 (표시 = 정답)')

console.log(`\n풍선 터트리기 로직 테스트 ${passed}개 통과`)
