import React, { useEffect, useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import appIconB64 from '../assets/icon_b64.txt?raw';

const ICON_SRC = `data:image/png;base64,${appIconB64}`;

/**
 * Nitro-style 20 second startup animation.
 * Stages (total ~20000ms):
 *  0.0s - 3.0s  : icon materializes from scattered particles
 *  3.0s - 9.0s  : charging — pulsing rings, orbiting sparks, nitro progress bar fills
 *  9.0s - 12.5s : ignition — flash, shockwave ring, speed-line burst
 * 12.5s - 17.0s : brand reveal — title + tagline type/slide in over racing streaks
 * 17.0s - 20.0s : hold, then fade out to reveal the app
 */
export default function SplashScreen({ onComplete }) {
  const [stage, setStage] = useState('materialize');
  const [exiting, setExiting] = useState(false);

  const particles = useMemo(
    () =>
      Array.from({ length: 26 }, (_, i) => ({
        id: i,
        angle: (i / 26) * 360,
        distance: 140 + Math.random() * 90,
        delay: Math.random() * 0.4
      })),
    []
  );

  const streaks = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => ({
        id: i,
        top: `${Math.random() * 100}%`,
        delay: Math.random() * 1.2,
        duration: 0.6 + Math.random() * 0.6,
        width: 80 + Math.random() * 160
      })),
    []
  );

  useEffect(() => {
    const timers = [
      setTimeout(() => setStage('charging'), 3000),
      setTimeout(() => setStage('ignition'), 9000),
      setTimeout(() => setStage('reveal'), 12500),
      setTimeout(() => setStage('hold'), 17000),
      setTimeout(() => setExiting(true), 19200),
      setTimeout(() => onComplete?.(), 20000)
    ];
    return () => timers.forEach(clearTimeout);
  }, [onComplete]);

  const skip = () => {
    setExiting(true);
    setTimeout(() => onComplete?.(), 500);
  };

  return (
    <AnimatePresence>
      {!exiting && (
        <motion.div
          className="splash-root"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.05 }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
        >
          {/* Racing speed-line streaks, active from "charging" onward */}
          {(stage === 'charging' || stage === 'ignition' || stage === 'reveal' || stage === 'hold') && (
            <div className="splash-streaks">
              {streaks.map((s) => (
                <motion.span
                  key={s.id}
                  className="streak"
                  style={{ top: s.top, width: s.width }}
                  initial={{ x: '-30vw', opacity: 0 }}
                  animate={{ x: '130vw', opacity: [0, 1, 0] }}
                  transition={{
                    delay: s.delay,
                    duration: s.duration,
                    repeat: Infinity,
                    repeatDelay: Math.random() * 1.5,
                    ease: 'easeIn'
                  }}
                />
              ))}
            </div>
          )}

          <div className="splash-center">
            {/* Converging particles during materialize */}
            {stage === 'materialize' && (
              <div className="particle-field">
                {particles.map((p) => {
                  const rad = (p.angle * Math.PI) / 180;
                  const x = Math.cos(rad) * p.distance;
                  const y = Math.sin(rad) * p.distance;
                  return (
                    <motion.span
                      key={p.id}
                      className="particle"
                      initial={{ x, y, opacity: 0, scale: 0.4 }}
                      animate={{ x: 0, y: 0, opacity: [0, 1, 0], scale: 1 }}
                      transition={{ duration: 1.6, delay: p.delay, ease: 'easeIn' }}
                    />
                  );
                })}
              </div>
            )}

            {/* Pulsing / rotating energy rings during charging + ignition */}
            {(stage === 'charging' || stage === 'ignition') && (
              <>
                <motion.div
                  className="energy-ring ring-1"
                  animate={{ rotate: 360 }}
                  transition={{ repeat: Infinity, duration: 6, ease: 'linear' }}
                />
                <motion.div
                  className="energy-ring ring-2"
                  animate={{ rotate: -360 }}
                  transition={{ repeat: Infinity, duration: 9, ease: 'linear' }}
                />
                <motion.div
                  className="pulse-glow"
                  animate={{ scale: [0.9, 1.25, 0.9], opacity: [0.5, 0.9, 0.5] }}
                  transition={{ repeat: Infinity, duration: 1.4, ease: 'easeInOut' }}
                />
              </>
            )}

            {/* Ignition flash + shockwave */}
            {stage === 'ignition' && (
              <>
                <motion.div
                  className="ignition-flash"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: [0, 1, 0] }}
                  transition={{ duration: 0.5, times: [0, 0.15, 1] }}
                />
                <motion.div
                  className="shockwave"
                  initial={{ scale: 0.2, opacity: 0.9 }}
                  animate={{ scale: 6, opacity: 0 }}
                  transition={{ duration: 1.4, ease: 'easeOut' }}
                />
              </>
            )}

            {/* The icon itself — present through the whole sequence */}
            <motion.img
              src={ICON_SRC}
              alt="App icon"
              className="splash-icon"
              initial={{ opacity: 0, scale: 0.5 }}
              animate={{
                opacity: 1,
                scale: stage === 'ignition' ? [1, 1.35, 1] : 1,
                filter:
                  stage === 'charging' || stage === 'ignition'
                    ? [
                        'drop-shadow(0 0 10px rgba(124,92,255,0.6))',
                        'drop-shadow(0 0 34px rgba(34,211,238,0.9))',
                        'drop-shadow(0 0 10px rgba(124,92,255,0.6))'
                      ]
                    : 'drop-shadow(0 0 18px rgba(124,92,255,0.6))'
              }}
              transition={
                stage === 'ignition'
                  ? { duration: 0.5, ease: 'easeOut' }
                  : stage === 'charging'
                  ? { duration: 1.6, repeat: Infinity, ease: 'easeInOut' }
                  : { duration: 1, ease: [0.22, 1, 0.36, 1] }
              }
            />

            {/* Nitro charge progress bar */}
            {(stage === 'charging' || stage === 'ignition') && (
              <div className="nitro-bar-track">
                <motion.div
                  className="nitro-bar-fill"
                  initial={{ width: '0%' }}
                  animate={{ width: '100%' }}
                  transition={{ duration: 6, ease: 'easeInOut' }}
                />
              </div>
            )}

            {/* Brand reveal */}
            <AnimatePresence>
              {(stage === 'reveal' || stage === 'hold') && (
                <motion.div
                  className="splash-brand"
                  initial={{ opacity: 0, y: 24 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
                >
                  <motion.h1
                    initial={{ letterSpacing: '0.4em', opacity: 0 }}
                    animate={{ letterSpacing: '0.06em', opacity: 1 }}
                    transition={{ duration: 1, ease: 'easeOut' }}
                  >
                    UNIVERSAL VIDEO DOWNLOADER
                  </motion.h1>
                  <motion.p
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: 0.5, duration: 0.6 }}
                  >
                    Igniting your download engine…
                  </motion.p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <button className="splash-skip" onClick={skip}>
            Skip intro →
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
