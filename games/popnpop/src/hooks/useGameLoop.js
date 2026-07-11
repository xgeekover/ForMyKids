import { useCallback, useEffect, useRef, useState } from 'react';
import { BALLOON_COLORS, getBalloonContent, getLevelConfig } from '../constants';

// 고유 ID 생성기 (모듈 스코프, 리렌더와 무관하게 증가)
let balloonIdCounter = 0;

const pickColor = () => BALLOON_COLORS[Math.floor(Math.random() * BALLOON_COLORS.length)];

// 풍선 생성/이동/이탈을 담당하는 게임 루프 훅.
// - playing:          게임이 진행 중인지
// - level, language:  현재 레벨/언어에 맞춰 단어를 뽑음
// - onBalloonEscape:  풍선이 화면 위로 빠져나갔을 때 호출 (하트 감소용)
//
// 반환값
// - balloons:       현재 화면 위의 풍선 목록
// - popBalloons:    조건에 맞는 풍선을 "popping" 상태로 바꿈
// - removeBalloon:  특정 풍선을 목록에서 제거 (애니메이션 끝난 뒤)
// - clearBalloons:  화면의 모든 풍선 초기화 (레벨업 시 사용)
export const useGameLoop = ({ playing, level, language, onBalloonEscape }) => {
  const [balloons, setBalloons] = useState([]);

  const rafRef = useRef(null);
  const lastTickRef = useRef(null);
  const lastSpawnRef = useRef(0);

  // 루프/판정의 '진실의 원천'은 ref — setState updater 안에서 부수효과를 내지 않기 위해
  // (StrictMode 의 updater 이중 실행에도 하트가 중복으로 깎이지 않는다)
  const balloonsRef = useRef([]);
  const commit = useCallback((next) => {
    balloonsRef.current = next;
    setBalloons(next);
  }, []);

  // 최신 값을 루프 안에서 참조하기 위한 ref 미러
  const levelRef = useRef(level);
  const languageRef = useRef(language);
  const playingRef = useRef(playing);
  const onEscapeRef = useRef(onBalloonEscape);

  useEffect(() => { levelRef.current = level; }, [level]);
  useEffect(() => { languageRef.current = language; }, [language]);
  useEffect(() => { playingRef.current = playing; }, [playing]);
  useEffect(() => { onEscapeRef.current = onBalloonEscape; }, [onBalloonEscape]);

  useEffect(() => {
    if (!playing) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      lastTickRef.current = null;
      lastSpawnRef.current = 0;
      return undefined;
    }

    const tick = (now) => {
      if (!playingRef.current) return;

      if (lastTickRef.current == null) {
        lastTickRef.current = now;
        lastSpawnRef.current = now;
      }
      // 탭 전환/화면 잠금 복귀 시 거대한 dt 로 풍선이 한꺼번에 이탈하지 않도록 클램프
      const rawDt = (now - lastTickRef.current) / 1000;
      lastTickRef.current = now;
      if (rawDt > 1) lastSpawnRef.current = now; // 복귀 직후 스폰 폭주도 방지
      const dt = Math.min(Math.max(rawDt, 0), 0.1);

      const config = getLevelConfig(languageRef.current, levelRef.current);

      // 1) 스폰 타이밍
      let spawned = null;
      if (now - lastSpawnRef.current >= config.spawnMs) {
        lastSpawnRef.current = now;
        const content = getBalloonContent(languageRef.current, levelRef.current);
        spawned = {
          id: ++balloonIdCounter,
          display: content.display,         // 풍선에 보이는 문구 (ex. "3+5")
          answer: content.answer,           // 입력해서 맞춰야 하는 정답 (ex. "8")
          color: pickColor(),
          golden: Math.random() < 0.08,    // ✨ 황금 풍선(점수 보너스 + 하트 회복)
          x: 12 + Math.random() * 76,      // 가로 위치(%) — 가장자리 잘림 완화
          y: 0,                            // 아래에서부터 몇 % 올라왔는지
          swayPhase: Math.random() * Math.PI * 2,
          popping: false,
        };
      }

      // 2) 이동 & 이탈 처리 — updater 밖에서 계산하고 한 번에 commit(부수효과 분리)
      let escaped = 0;
      const next = [];
      for (const b of balloonsRef.current) {
        if (b.popping) {
          next.push(b);
          continue;
        }
        const ny = b.y + config.speed * dt;
        if (ny >= 105) {
          escaped += 1;
        } else {
          next.push({
            ...b,
            y: ny,
            swayPhase: b.swayPhase + dt * 1.6,
          });
        }
      }
      if (spawned) next.push(spawned);
      commit(next);
      if (escaped > 0 && onEscapeRef.current) {
        onEscapeRef.current(escaped);
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      lastTickRef.current = null;
    };
  }, [playing]);

  // 조건에 맞는 풍선들을 팡! 터뜨림 — 터진 풍선 '목록'을 동기 반환(황금 풍선 판별용)
  const popBalloons = useCallback((predicate) => {
    const hit = balloonsRef.current.filter((b) => !b.popping && predicate(b));
    if (hit.length === 0) return [];
    const ids = new Set(hit.map((b) => b.id));
    commit(balloonsRef.current.map((b) => (ids.has(b.id) ? { ...b, popping: true } : b)));
    return hit;
  }, [commit]);

  const removeBalloon = useCallback((id) => {
    commit(balloonsRef.current.filter((b) => b.id !== id));
  }, [commit]);

  const clearBalloons = useCallback(() => {
    commit([]);
    lastSpawnRef.current = 0;
  }, [commit]);

  return { balloons, popBalloons, removeBalloon, clearBalloons };
};
