import React from 'react';
import { motion } from 'framer-motion';

export default function CircularProgress({ percent = 0, size = 190, stroke = 12 }) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div style={{ position: 'relative', width: size, height: size }}>
      {/* Ambient glow pulse behind the ring */}
      <motion.div
        style={{
          position: 'absolute',
          inset: -20,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(124,92,255,0.35), transparent 70%)',
          filter: 'blur(18px)',
          zIndex: 0
        }}
        animate={{ opacity: [0.4, 0.85, 0.4], scale: [0.94, 1.05, 0.94] }}
        transition={{ repeat: Infinity, duration: 2.4, ease: 'easeInOut' }}
      />

      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ position: 'relative', zIndex: 1 }}>
        <defs>
          <linearGradient id="progressGradient" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#7c5cff" />
            <stop offset="55%" stopColor="#22d3ee" />
            <stop offset="100%" stopColor="#ff5c93" />
          </linearGradient>
        </defs>

        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="rgba(255,255,255,0.08)"
          strokeWidth={stroke}
          fill="none"
        />

        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="url(#progressGradient)"
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: offset }}
          transition={{ type: 'spring', stiffness: 55, damping: 15 }}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ filter: 'drop-shadow(0 0 8px rgba(124,92,255,0.7))' }}
        />

        {/* Orbiting spark that travels the ring while downloading */}
        {clamped > 0 && clamped < 100 && (
          <motion.circle
            r={4}
            fill="#fff"
            style={{ filter: 'drop-shadow(0 0 6px #fff)' }}
            animate={{
              cx: [
                size / 2 + radius * Math.cos((clamped / 100) * 2 * Math.PI - Math.PI / 2)
              ],
              cy: [
                size / 2 + radius * Math.sin((clamped / 100) * 2 * Math.PI - Math.PI / 2)
              ]
            }}
            transition={{ type: 'spring', stiffness: 55, damping: 15 }}
          />
        )}

        <text x="50%" y="52%" textAnchor="middle" className="progress-percent">
          {Math.round(clamped)}%
        </text>
      </svg>
    </div>
  );
}
