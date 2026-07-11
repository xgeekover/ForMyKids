import { useState } from 'react';
import { motion } from 'framer-motion';
import { START_HEALTH } from '../constants';
import * as sfx from '../../../../shared/fmk-sound.js';

const Heart = ({ filled }) => (
  <svg
    viewBox="0 0 24 24"
    className={`w-5 h-5 sm:w-8 sm:h-8 transition-colors ${filled ? 'text-pink-500' : 'text-gray-300'}`}
  >
    <path
      fill="currentColor"
      d="M12 21s-7-4.35-9.5-8.5C.5 8.5 3.5 4 7.5 4c2 0 3.5 1 4.5 2.5C13 5 14.5 4 16.5 4c4 0 7 4.5 5 8.5C19 16.65 12 21 12 21z"
    />
  </svg>
);

// 상단 HUD: 레벨 / 점수 / 하트
const Hud = ({ level, score, health, language }) => {
  const [muted, setMuted] = useState(() => { try { return sfx.isMuted(); } catch (e) { return false; } });
  const labels =
    language === 'en'
      ? { level: 'Level', score: 'Score' }
      : { level: '레벨', score: '점수' };

  // pl-16 sm:pl-24: 좌상단에 떠 있는 플랫폼 '🏠 홈으로' 버튼과 '레벨' 표시가 겹치지 않도록 왼쪽 여백 확보
  return (
    <div className="fmk-safe-top flex items-center justify-between pl-16 sm:pl-24 pr-6 py-3 bg-white/60 backdrop-blur border-b-4 border-white shadow-sm">
      <div className="flex items-center gap-2">
        <span className="hidden sm:inline text-lg md:text-xl font-black text-sky-700">
          {labels.level}
        </span>
        <span className="sm:hidden text-lg" aria-hidden="true">🎯</span>
        <motion.span
          key={level}
          initial={{ scale: 0.5, rotate: -8 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: 'spring', stiffness: 260, damping: 14 }}
          className="text-lg sm:text-2xl md:text-3xl font-black text-sky-600 bg-white rounded-2xl px-2 sm:px-4 py-1 shadow-md"
        >
          {level}
        </motion.span>
      </div>

      <div className="flex items-center gap-2">
        <span className="hidden sm:inline text-lg md:text-xl font-black text-amber-700">
          {labels.score}
        </span>
        <span className="sm:hidden text-lg" aria-hidden="true">⭐</span>
        <motion.span
          key={score}
          initial={{ scale: 1.3 }}
          animate={{ scale: 1 }}
          transition={{ type: 'spring', stiffness: 300, damping: 16 }}
          className="text-lg sm:text-2xl md:text-3xl font-black text-amber-500 bg-white rounded-2xl px-2 sm:px-4 py-1 shadow-md"
        >
          {score}
        </motion.span>
      </div>

      <div className="flex items-center gap-1">
        {Array.from({ length: START_HEALTH }).map((_, i) => (
          <motion.div
            key={i}
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ delay: i * 0.05 }}
          >
            <Heart filled={i < health} />
          </motion.div>
        ))}
        {/* 소리 켜기/끄기 — 플랫폼 공통 UX */}
        <button
          type="button"
          onClick={() => { try { setMuted(sfx.toggleMute()); } catch (e) {} }}
          aria-label={muted ? '소리 켜기' : '소리 끄기'}
          className="ml-1 sm:ml-2 w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white shadow-md text-lg sm:text-xl grid place-items-center active:scale-90 transition-transform"
        >
          {muted ? '🔇' : '🔊'}
        </button>
      </div>
    </div>
  );
};

export default Hud;
